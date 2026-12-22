// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-278: PEER CRASH QUARANTINE. The sim peer parses data that clients influence (cell names,
// appearance and equipment ids, hit bodies, facts), one peer crash stops the world for everyone,
// and recovery retries every 60-300 s. A client that can crash it on demand would crash-loop
// the world. So the server keeps, per peer, a small ring of the last client-originated messages
// it forwarded (who, which message, when); when that peer crashes, the sessions whose messages
// were in flight (forwarded within inflightMs before the crash was seen) are noted, and an
// account implicated in `strikes` crashes within windowMs is disconnected and flagged for staff
// (a moderation anomaly, plus `peer.quarantine` with the evidence: the ring rows that named it).
//
// "Client-originated" = sent to the peer while the server is handling one inbound frame of a
// human session (Connection.onMessage sets `inbound.current` around the synchronous dispatch).
// Work deferred past that frame (timers, awaits, the 66 ms pose batches) carries no session and
// is not recorded: poses are fixed-size numbers, the event paths are what parse strings.
// One crash implicates every session in flight (the innocent bystanders too), hence two strikes.
//
// OT3-391: POISON MESSAGES. Kicking the session does not stop a crash loop on its own: the kicked
// account comes back, or another player sends the same input (a cell, an appearance id, a record
// a mod broke). So each client-originated event also carries a SIGNATURE: its name plus the
// strings it carries (ids, cell names: the strings are what the peer parses; the numbers are
// bounded on the way in). A signature in flight at `strikes` crashes inside windowMs is POISON
// for poisonTtlMs, whoever sends it next, across every peer restart:
//   observe (the default, DECISIONS-V2 OT3-421) = forwarded, counted and logged;
//   enforce = never forwarded again (dropped, counted, logged);
//   off     = no signatures at all.
// opentes3_peer_poison_total{mode} counts the sends that matched; peer.poison logs a new one.
//
// OT3-862: ONLY A FAULT IS EVIDENCE. A player alone on a peer is in flight at EVERY crash, so two
// unrelated deaths in the window kicked them. A peer killed from outside (SIGKILL: the kernel or a
// cgroup OOM killer, an operator, a harness; SIGTERM/SIGINT/SIGHUP: a stop; a spawn that never
// ran) did not die of what it parsed, so it strikes no account and no signature (peer.crash_unattributed
// logs who was in flight). A fault exit (SIGSEGV/SIGABRT/SIGBUS/SIGFPE/SIGILL, a non-zero code) is
// what a crash-the-peer input produces, and keeps the two-strike rule above. Known gap, accepted
// (DECISIONS-V2 OT3-862): an input that makes the peer allocate until the OOM killer fires is not
// attributed; the supervisor's crash-loop backoff and the bounded inbound schemas still apply.

import { log } from '../log';
import { metrics } from '../metrics';
import type { Peer } from './players';

export interface InboundSession { id: number; account: string; name: string; label: string }

/** The human session whose inbound frame is being handled right now (undefined otherwise). */
export const inbound: { current?: InboundSession } = {};

export type PoisonMode = 'off' | 'observe' | 'enforce';

/** OT3-862: how a supervised peer died (SimPeerSupervisor.crashed's `why`). */
export interface PeerExit { code?: number; signal?: string; error?: string }

/** Signals that come from outside the process: never the peer's own fault on an input. */
const EXTERNAL_SIGNALS = new Set(['SIGKILL', 'SIGTERM', 'SIGINT', 'SIGHUP']);

/**
 * OT3-862: 'external' = the peer was killed or never ran (no input can be blamed); 'fault' = it
 * died on its own (a fatal signal, a non-zero exit). Unknown (no exit given) = 'fault', as before.
 * 137/143 are a shell wrapper's report of its child's SIGKILL/SIGTERM (128 + n).
 */
export function crashCause(exit?: PeerExit): 'fault' | 'external' {
  if (!exit) return 'fault';
  if (exit.error !== undefined) return 'external';
  if (exit.signal && EXTERNAL_SIGNALS.has(exit.signal)) return 'external';
  if (!exit.signal && (exit.code === 137 || exit.code === 143)) return 'external';
  return 'fault';
}

export interface QuarantineSettings {
  enabled: boolean;
  ringSize: number;
  inflightMs: number;
  windowMs: number;
  strikes: number;
  /** OT3-391: what a poison signature does (default 'observe'). */
  poison?: PoisonMode;
  /** OT3-391: how long a signature stays poison after its last strike (default 24 h). */
  poisonTtlMs?: number;
  now?: () => number;
}

export interface RingRow { at: number; id: number; account: string; name: string; inbound: string; sent: string; sig?: string }

const SIG_STRINGS = 8;
const SIG_STRING_LEN = 64;
const SIG_NODES = 200;
const POISON_MAX = 1000;

/**
 * OT3-391: the signature of an event bound for the peer: its name and the first few strings of
 * its body in traversal order (each cut to 64 chars), keys included only as the path to them.
 * Numbers and booleans are left out: two honest sends differ in them all the time. Bounded work.
 */
export function eventSignature(name: string, body: unknown): string {
  const strs: string[] = [];
  let nodes = 0;
  const walk = (v: unknown, path: string): void => {
    if (strs.length >= SIG_STRINGS || ++nodes > SIG_NODES) return;
    if (typeof v === 'string') { strs.push(`${path}=${v.slice(0, SIG_STRING_LEN)}`); return; }
    if (v === null || typeof v !== 'object') return;
    if (v instanceof Map) { for (const [k, x] of v) walk(x, `${path}.${String(k).slice(0, 32)}`); return; }
    if (Array.isArray(v)) { v.forEach((x, i) => walk(x, `${path}[${i}]`)); return; }
    for (const k of Object.keys(v as object)) walk((v as Record<string, unknown>)[k], `${path}.${k.slice(0, 32)}`);
  };
  walk(body, '');
  return `${name}|${strs.join('|')}`;
}

export class PeerQuarantine {
  private readonly rings = new Map<string, RingRow[]>();
  private readonly strikes = new Map<string, number[]>();
  /** OT3-391: signature -> crash times it was in flight at (inside windowMs). */
  private readonly sigStrikes = new Map<string, number[]>();
  /** OT3-391: poison signature -> until (ms). */
  private readonly poison = new Map<string, number>();
  private readonly poisonSaid = new Map<string, number>();
  private readonly now: () => number;
  private readonly poisonMode: PoisonMode;
  private readonly poisonTtlMs: number;

  constructor(private readonly s: QuarantineSettings) {
    this.now = s.now ?? Date.now;
    this.poisonMode = s.poison ?? 'observe';
    this.poisonTtlMs = s.poisonTtlMs ?? 24 * 3600_000;
  }

  /** OT3-391: is this signature poison right now? (An expired one is forgotten here.) */
  isPoison(sig: string): boolean {
    const until = this.poison.get(sig);
    if (until === undefined) return false;
    if (until <= this.now()) { this.poison.delete(sig); return false; }
    return true;
  }

  /** OT3-391: the live poison signatures (staff/test seam). */
  poisoned(): string[] { return [...this.poison.keys()].filter((k) => this.isPoison(k)); }

  /** Wrap a peer session's outbound so client-originated sends are recorded under `key`. */
  wrap(key: string, peer: Peer): Peer {
    const rec = (sent: string, sig?: string): void => {
      const cur = inbound.current;
      if (cur) this.record(key, { at: this.now(), id: cur.id, account: cur.account, name: cur.name, inbound: cur.label, sent, ...(sig ? { sig } : {}) });
    };
    const sendEvent = peer.sendEvent.bind(peer);
    const sendBinary = peer.sendBinary.bind(peer);
    const sendBinaryFrame = peer.sendBinaryFrame.bind(peer);
    peer.sendEvent = (name, body) => {
      const cur = inbound.current;
      const sig = cur && this.poisonMode !== 'off' ? eventSignature(name, body) : undefined;
      if (sig && this.isPoison(sig)) {
        metrics.peerPoison.inc({ mode: this.poisonMode });
        const t = this.now();
        if ((this.poisonSaid.get(sig) ?? -Infinity) + 60_000 <= t) {
          this.poisonSaid.set(sig, t);
          log('warn', 'peer.poison_sent', { key, account: cur!.account, sig, mode: this.poisonMode, dropped: this.poisonMode === 'enforce' });
        }
        if (this.poisonMode === 'enforce') return; // never forwarded again
      }
      rec(name, sig);
      sendEvent(name, body);
    };
    peer.sendBinary = (type, payload) => { rec(`bin:${type}`); return sendBinary(type, payload); };
    peer.sendBinaryFrame = (type, frame) => { rec(`bin:${type}`); return sendBinaryFrame(type, frame); };
    return peer;
  }

  record(key: string, row: RingRow): void {
    let ring = this.rings.get(key);
    if (!ring) this.rings.set(key, (ring = []));
    ring.push(row);
    if (ring.length > this.s.ringSize) ring.splice(0, ring.length - this.s.ringSize);
  }

  /**
   * The peer under `key` crashed. Returns the accounts to disconnect (empty when off, and for an
   * external kill: OT3-862). `implicated` = the accounts that got a strike.
   */
  onCrash(key: string, exit?: PeerExit): { implicated: string[]; quarantine: { account: string; evidence: RingRow[] }[]; poisoned: string[]; cause: 'fault' | 'external' } {
    const now = this.now();
    const ring = this.rings.get(key) ?? [];
    this.rings.delete(key); // a fresh peer starts a fresh ring
    const inflight = ring.filter((r) => now - r.at <= this.s.inflightMs);
    const cause = crashCause(exit);
    if (cause === 'external') {
      log('info', 'peer.crash_unattributed', { key, ...(exit ?? {}), inflight: [...new Set(inflight.map((r) => r.account))] });
      return { implicated: [], quarantine: [], poisoned: [], cause };
    }
    const implicated = [...new Set(inflight.map((r) => r.account))];
    const quarantine: { account: string; evidence: RingRow[] }[] = [];
    for (const account of implicated) {
      metrics.peerCrashImplicated.inc();
      const hits = (this.strikes.get(account) ?? []).filter((t) => now - t <= this.s.windowMs);
      hits.push(now);
      this.strikes.set(account, hits);
      const evidence = inflight.filter((r) => r.account === account);
      log('warn', 'peer.crash_implicated', { key, account, strikes: hits.length, messages: evidence.map((r) => `${r.inbound}->${r.sent}`) });
      if (this.s.enabled && hits.length >= this.s.strikes) {
        this.strikes.delete(account);
        quarantine.push({ account, evidence });
        metrics.peerQuarantined.inc();
        log('error', 'peer.quarantine', { key, account, name: evidence[0]?.name, crashes: hits.length, windowMs: this.s.windowMs, evidence });
      }
    }
    if (this.strikes.size > 10_000) this.strikes.clear();
    const poisoned = this.poisonMode === 'off' ? [] : this.strikeSignatures(key, now, inflight);
    return { implicated, quarantine, poisoned, cause };
  }

  /** OT3-391: one strike for each distinct signature in flight; `strikes` inside the window = poison. */
  private strikeSignatures(key: string, now: number, inflight: RingRow[]): string[] {
    const out: string[] = [];
    for (const sig of new Set(inflight.map((r) => r.sig).filter((x): x is string => !!x))) {
      const hits = (this.sigStrikes.get(sig) ?? []).filter((t) => now - t <= this.s.windowMs);
      hits.push(now);
      this.sigStrikes.set(sig, hits);
      if (hits.length < this.s.strikes) continue;
      this.sigStrikes.delete(sig);
      if (this.poison.size >= POISON_MAX) this.poison.delete(this.poison.keys().next().value!);
      this.poison.set(sig, now + this.poisonTtlMs);
      out.push(sig);
      const accounts = [...new Set(inflight.filter((r) => r.sig === sig).map((r) => r.account))];
      log('error', 'peer.poison', { key, sig, crashes: hits.length, windowMs: this.s.windowMs, mode: this.poisonMode,
        untilMs: now + this.poisonTtlMs, accounts });
    }
    if (this.sigStrikes.size > 10_000) this.sigStrikes.clear();
    return out;
  }

  /** Test/staff seam. */
  ring(key: string): readonly RingRow[] { return this.rings.get(key) ?? []; }
}
