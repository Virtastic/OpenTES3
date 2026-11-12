// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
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

import { log } from '../log';
import { metrics } from '../metrics';
import type { Peer } from './players';

export interface InboundSession { id: number; account: string; name: string; label: string }

/** The human session whose inbound frame is being handled right now (undefined otherwise). */
export const inbound: { current?: InboundSession } = {};

export interface QuarantineSettings {
  enabled: boolean;
  ringSize: number;
  inflightMs: number;
  windowMs: number;
  strikes: number;
  now?: () => number;
}

export interface RingRow { at: number; id: number; account: string; name: string; inbound: string; sent: string }

export class PeerQuarantine {
  private readonly rings = new Map<string, RingRow[]>();
  private readonly strikes = new Map<string, number[]>();
  private readonly now: () => number;

  constructor(private readonly s: QuarantineSettings) {
    this.now = s.now ?? Date.now;
  }

  /** Wrap a peer session's outbound so client-originated sends are recorded under `key`. */
  wrap(key: string, peer: Peer): Peer {
    const rec = (sent: string): void => {
      const cur = inbound.current;
      if (cur) this.record(key, { at: this.now(), id: cur.id, account: cur.account, name: cur.name, inbound: cur.label, sent });
    };
    const sendEvent = peer.sendEvent.bind(peer);
    const sendBinary = peer.sendBinary.bind(peer);
    const sendBinaryFrame = peer.sendBinaryFrame.bind(peer);
    peer.sendEvent = (name, body) => { rec(name); sendEvent(name, body); };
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

  /** The peer under `key` crashed. Returns the accounts to disconnect (empty when off). */
  onCrash(key: string): { implicated: string[]; quarantine: { account: string; evidence: RingRow[] }[] } {
    const now = this.now();
    const ring = this.rings.get(key) ?? [];
    this.rings.delete(key); // a fresh peer starts a fresh ring
    const inflight = ring.filter((r) => now - r.at <= this.s.inflightMs);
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
    return { implicated, quarantine };
  }

  /** Test/staff seam. */
  ring(key: string): readonly RingRow[] { return this.rings.get(key) ?? []; }
}
