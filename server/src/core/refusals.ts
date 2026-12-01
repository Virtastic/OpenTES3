// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-278 (movement/false-positives audit F13): ONE SURFACE FOR EVERY REFUSAL. A check that does
// not take a client's claim (or holds part of it back) calls refuse(): it is counted
// (omwmp_refused_total{check}), kept in the account's "last 20 refusals" (staff roster / API,
// /flags), optionally sent to the client as `Refused {what, why, held?}` so a diverged copy can be
// reconciled (the dev HUD logs it), and optionally told to the player ONCE per session per check in
// plain words. A refusal may also raise a staff FLAG: evidence for a human, never a punishment --
// flags expire on their own (FLAG_TTL_MS) and `/flags <player> clear` removes them.
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { metrics } from '../metrics';
import type { Player } from './players';
import type { Msg } from '../l10n';
import { serverLine } from './chat';

export const RECENT_PER_ACCOUNT = 20;
export const FLAG_TTL_MS = 24 * 60 * 60 * 1000;
export const FLAGS_PER_ACCOUNT = 20;
const MAX_ACCOUNTS = 5000;

export interface RefusalEntry { check: string; why: string; held?: boolean; at: number; detail?: Record<string, unknown> }
export interface RefuseOpts {
  /** Part of the claim is held back and will land later (a budget refills). */
  held?: boolean;
  /** Evidence for the log / staff view. */
  detail?: Record<string, unknown>;
  /** Send `Refused` to the client (state it must reconcile). Default true. */
  client?: boolean;
  /** A plain sentence the player sees once per session for this check (OT3-721: a coded message). */
  tell?: Msg;
  /** Raise a staff flag (auto-expiring). */
  flag?: boolean;
  now?: number;
}

export class Refusals {
  private recentBy = new Map<string, RefusalEntry[]>();
  private flagsBy = new Map<string, RefusalEntry[]>();
  private told = new WeakMap<Player, Set<string>>();

  reset(): void { this.recentBy.clear(); this.flagsBy.clear(); }

  refuse(player: Player, check: string, why: string, opts: RefuseOpts = {}): void {
    const now = opts.now ?? Date.now();
    metrics.refused.inc({ check });
    const e: RefusalEntry = { check, why, at: now, ...(opts.held ? { held: true } : {}), ...(opts.detail ? { detail: opts.detail } : {}) };
    if (player.system !== true) {
      push(this.recentBy, player.accountKey, e, RECENT_PER_ACCOUNT);
      if (opts.flag) push(this.flagsBy, player.accountKey, e, FLAGS_PER_ACCOUNT);
    }
    if (opts.client !== false) {
      player.peer.sendEvent('Refused', { what: check, why, ...(opts.held ? { held: true } : {}) });
    }
    if (opts.tell) {
      let s = this.told.get(player);
      if (!s) this.told.set(player, (s = new Set()));
      if (!s.has(check)) {
        s.add(check);
        player.peer.sendEvent('ChatMessage', serverLine(opts.tell));
      }
    }
  }

  recent(accountKey: string): RefusalEntry[] { return [...(this.recentBy.get(accountKey) ?? [])]; }

  flags(accountKey: string, now = Date.now()): RefusalEntry[] {
    const f = this.flagsBy.get(accountKey);
    if (!f) return [];
    const live = f.filter((e) => now - e.at < FLAG_TTL_MS);
    if (live.length === 0) this.flagsBy.delete(accountKey);
    else if (live.length !== f.length) this.flagsBy.set(accountKey, live);
    return [...live];
  }

  clearFlags(accountKey: string): number {
    const n = this.flagsBy.get(accountKey)?.length ?? 0;
    this.flagsBy.delete(accountKey);
    return n;
  }

  // OT3-556: ACROSS A GRACEFUL RESTART. Flags are a day of evidence for a human, and both lists
  // were memory only: every deploy wiped what staff had not read yet (the release-night deploy
  // before a playtest would wipe the playtest's first flags at the next one). Like resume tickets
  // (server.ts close), the live flags and the recent lists go to a file at shutdown and the next
  // boot reads it once. A crash writes nothing.
  save(path: string, now = Date.now()): number {
    const flags: [string, RefusalEntry[]][] = [];
    for (const k of this.flagsBy.keys()) { const live = this.flags(k, now); if (live.length) flags.push([k, live]); }
    const recent = [...this.recentBy].filter(([, l]) => l.length > 0);
    if (flags.length === 0 && recent.length === 0) { try { unlinkSync(path); } catch { /* none */ } return 0; }
    writeFileSync(path, JSON.stringify({ v: 1, flags, recent }), { mode: 0o600 });
    return flags.reduce((n, [, l]) => n + l.length, 0);
  }

  /** Read once and delete. Returns the flags restored. */
  load(path: string, now = Date.now()): number {
    if (!existsSync(path)) return 0;
    let raw: unknown;
    try { raw = JSON.parse(readFileSync(path, 'utf8')); } catch { raw = null; }
    try { unlinkSync(path); } catch { /* already gone */ }
    const r = raw as { v?: unknown; flags?: unknown; recent?: unknown } | null;
    if (r?.v !== 1) return 0;
    let n = 0;
    const take = (rows: unknown, m: Map<string, RefusalEntry[]>, cap: number, live: (e: RefusalEntry) => boolean): void => {
      if (!Array.isArray(rows)) return;
      for (const row of rows.slice(-MAX_ACCOUNTS)) {
        if (!Array.isArray(row) || typeof row[0] !== 'string' || row[0] === '' || !Array.isArray(row[1])) continue;
        for (const e of (row[1] as unknown[]).slice(-cap)) {
          const x = e as RefusalEntry;
          if (!x || typeof x.check !== 'string' || typeof x.why !== 'string' || !Number.isFinite(x.at) || !live(x)) continue;
          // Already held (a second server in the same process, as in the test suite): once.
          if (m.get(row[0])?.some((h) => h.at === x.at && h.check === x.check && h.why === x.why)) continue;
          push(m, row[0], { check: x.check, why: x.why, at: x.at, ...(x.held === true ? { held: true } : {}),
            ...(x.detail && typeof x.detail === 'object' && !Array.isArray(x.detail) ? { detail: x.detail } : {}) }, cap);
          if (m === this.flagsBy) n++;
        }
      }
    };
    take(r.flags, this.flagsBy, FLAGS_PER_ACCOUNT, (e) => now - e.at < FLAG_TTL_MS);
    take(r.recent, this.recentBy, RECENT_PER_ACCOUNT, () => true);
    return n;
  }
}

function push(m: Map<string, RefusalEntry[]>, key: string, e: RefusalEntry, cap: number): void {
  let list = m.get(key);
  if (!list) {
    if (m.size >= MAX_ACCOUNTS) m.delete(m.keys().next().value!);
    m.set(key, (list = []));
  }
  list.push(e);
  if (list.length > cap) list.splice(0, list.length - cap);
}

/** The process's one refusal surface (like `metrics`). */
export const refusals = new Refusals();
