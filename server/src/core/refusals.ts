// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-278 (movement/false-positives audit F13): ONE SURFACE FOR EVERY REFUSAL. A check that does
// not take a client's claim (or holds part of it back) calls refuse(): it is counted
// (omwmp_refused_total{check}), kept in the account's "last 20 refusals" (staff roster / API,
// /flags), optionally sent to the client as `Refused {what, why, held?}` so a diverged copy can be
// reconciled (the dev HUD logs it), and optionally told to the player ONCE per session per check in
// plain words. A refusal may also raise a staff FLAG: evidence for a human, never a punishment --
// flags expire on their own (FLAG_TTL_MS) and `/flags <player> clear` removes them.
import { metrics } from '../metrics';
import type { Player } from './players';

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
  /** A plain sentence the player sees once per session for this check. */
  tell?: string;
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
        player.peer.sendEvent('ChatMessage', { channel: 'server', text: opts.tell });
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
