// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// IS THIS PLAYER'S CASTING PLAUSIBLE? OBSERVE ONLY.
//
// Casting is the client's own word: cast chance and magicka cost are rolled on the caster's
// engine, the avatar never casts, and the server only checks that a spell hit follows a declared
// CombatCast of a known spell (combat.ts). A modified client can cast every spell at 100 % for
// free. The server cannot roll the cast (it does not load skills against the content table's
// spell costs), so this only WATCHES two things and counts them:
//   unpaid   a CombatCast of a spell that costs something (not a power, not Eye of Night) with no magicka spend (a PlayerStatsDynamic
//            claim whose `mp.d` is negative) within UNPAID_WINDOW_MS either side of it.
//   rate     more than RATE_MAX casts inside RATE_WINDOW_MS (the cast animation alone is ~1 s).
// HONEST PATHS THAT LOOK LIKE "unpaid": pressing cast with too little magicka (the client still
// says CombatCast; nothing is spent and nothing hits), and a spend claim folded into one that
// is late by more than the window. So nothing is refused: [limits] castCheck = "observe" counts
// (omwmp_cast_check_total{kind}) and logs at most one line per player per LOG_EVERY_MS; "off"
// does nothing.
import { log } from '../log';
import { metrics } from '../metrics';
import type { Player } from './players';

export type CastCheckMode = 'observe' | 'off';
export const UNPAID_WINDOW_MS = 3_000;
export const RATE_WINDOW_MS = 10_000;
export const RATE_MAX = 15;
const LOG_EVERY_MS = 10_000;

interface State {
  pending: { id: string; at: number }[]; // casts not yet judged
  spends: number[]; // when magicka was spent, recent
  casts: number[]; // when it cast, inside RATE_WINDOW_MS
  rateFlaggedAt?: number;
  loggedAt?: number;
}
const states = new WeakMap<Player, State>();
const stateOf = (p: Player): State => {
  let s = states.get(p);
  if (!s) states.set(p, (s = { pending: [], spends: [], casts: [] }));
  return s;
};

export const castCheck = {
  mode: 'observe' as CastCheckMode,
  /** Costs nothing to cast (ContentTable.castsFree: powers, Eye of Night); unknown = treated as a spell that does. */
  isFree: (_id: string): boolean => false,

  noteCast(p: Player, spellId: string, now = Date.now()): void {
    if (this.mode === 'off' || p.system === true) return;
    const s = stateOf(p);
    this.judge(p, s, now);
    s.casts.push(now);
    while (s.casts.length > 0 && now - s.casts[0]! > RATE_WINDOW_MS) s.casts.shift();
    if (s.casts.length > RATE_MAX && (s.rateFlaggedAt === undefined || now - s.rateFlaggedAt > RATE_WINDOW_MS)) {
      s.rateFlaggedAt = now;
      this.flag(p, s, 'rate', { casts: s.casts.length, windowMs: RATE_WINDOW_MS }, now);
    }
    const id = spellId.toLowerCase();
    if (!this.isFree(id) && s.pending.length < 64) s.pending.push({ id, at: now });
  },

  /** A magicka spend the client claimed (playerstate.ts spend, `mp.d` < 0). */
  noteSpend(p: Player, now = Date.now()): void {
    if (this.mode === 'off' || p.system === true) return;
    const s = stateOf(p);
    s.spends.push(now);
    if (s.spends.length > 64) s.spends.shift();
    this.judge(p, s, now);
  },

  /** Judge every cast whose window has closed (also call it on a timer to catch the last ones). */
  sweep(p: Player, now = Date.now()): void {
    if (this.mode === 'off') return;
    const s = states.get(p);
    if (s) this.judge(p, s, now);
  },

  judge(p: Player, s: State, now: number): void {
    while (s.pending.length > 0 && now - s.pending[0]!.at > UNPAID_WINDOW_MS) {
      const c = s.pending.shift()!;
      const paid = s.spends.some((t) => Math.abs(t - c.at) <= UNPAID_WINDOW_MS);
      if (paid) metrics.castCheck.inc({ kind: 'paid' });
      else this.flag(p, s, 'unpaid', { spellId: c.id }, now);
    }
    while (s.spends.length > 0 && now - s.spends[0]! > 2 * UNPAID_WINDOW_MS + RATE_WINDOW_MS) s.spends.shift();
  },

  flag(p: Player, s: State, kind: 'unpaid' | 'rate', what: Record<string, unknown>, now: number): void {
    metrics.castCheck.inc({ kind });
    if (s.loggedAt !== undefined && now - s.loggedAt < LOG_EVERY_MS) return;
    s.loggedAt = now;
    log('info', 'combat.cast_implausible', { player: p.name, kind, ...what, mode: this.mode });
  },
};
