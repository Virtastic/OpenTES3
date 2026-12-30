// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 736): THE PLAYER'S OWN NUMBERS A QUEST LINE RAISES. 154 stages of Morrowind.esm add to the
// character's reputation (the Nerevarine's +5, each Hortator's +4), a skill (Piernette's Mercantile) or an attribute
// (Hlormar's Strength). The line runs on one page. A friend credited with the stage is past the line and never got the
// raise; and the page that ran it tells the stage at once and the numbers a little later, or never when it closed.
//
// The table (phase-quests.json `raises`) says what every line that writes the stage gives. The record takes it with the
// stage, once per line (one line can write several stages; quests.ts creditRaise keeps the ledger):
//  - the page that said the line has it already and declares it as a total. A total that came BEFORE the stage has it in
//    (noteRose), and nothing is added;
//  - a friend's page, or a new page that takes over a closed one's stage, is told to add it (SelfRaise). What it
//    declared before that is the old total, so the raise stays on top until a declaration shows it (crossing).
//
// Finding 1381: a raise told into a line that was dead. The page keeps its own, newer sheet over the record's when it comes
// back (finding 556), so the record names what no declaration has shown (`raises`), and the page adds what it has not had.
//
// Finding 2220: friends who choose the same line in the same moment each have its raise from their own page, and whoever the server heard
// second was told to add it as well. For somebody who is talking it is on the record at once and told a moment later (owedgives.ts
// LINE_HOLD_MS), and not told when a line on their own page has written the stage by then.
import type { Player } from './players';
import { giveName } from './owedgives';

/** 'reputation' | 'attributes:<id>' | 'skills:<id>' -> points. */
export type Raises = Readonly<Record<string, number>>;
type Stats = { reputation?: number; attributes?: Record<string, number>; skills?: Record<string, number> };

export const RAISE_SETTLE_MS = 10_000;
const cap = (key: string): number => (key === 'reputation' ? 255 : 100); // NpcStats; mwscript's Mod<stat> stops at 100

interface State { rose: Map<string, { n: number; at: number }>; owed: Owed[] }
/** `held`: credited with this stage, and the page is not told yet (finding 2220). */
interface Owed { k: string; key: string; want: number; n: number; at: number; held?: string }
/** An entry of PlayerDoc.raises. */
export type ListedRaise = { k: string; add: Record<string, number> };
const states = new WeakMap<Player, State>();
const stateOf = (p: Player): State => {
  let s = states.get(p);
  if (!s) states.set(p, (s = { rose: new Map(), owed: [] }));
  return s;
};

function valueOf(stats: Stats, key: string): number | undefined {
  if (key === 'reputation') return stats.reputation;
  const [field, id] = key.split(':') as ['attributes' | 'skills', string];
  return stats[field]?.[id];
}
function put(stats: Stats, key: string, v: number): void {
  if (key === 'reputation') { stats.reputation = v; return; }
  const [field, id] = key.split(':') as ['attributes' | 'skills', string];
  stats[field] = { ...stats[field], [id]: v };
}

/** A declaration raised `key` by `n` on the record. */
export function noteRose(p: Player, key: string, n: number, now = Date.now()): void {
  if (!(n > 0)) return;
  const rose = stateOf(p).rose, had = rose.get(key);
  rose.set(key, { n: (had && now - had.at < RAISE_SETTLE_MS ? had.n : 0) + n, at: now });
}

/** Adds a stage's raises to the record's numbers. `told`: the page does not have them, and is told what to add. */
export function applyRaises(p: Player, stats: Stats, raises: Raises, told: boolean, now = Date.now(), k = giveName(), held?: string): Record<string, number> {
  const s = stateOf(p), out: Record<string, number> = {};
  for (const [key, n0] of Object.entries(raises)) {
    const have = valueOf(stats, key);
    if (have === undefined) continue; // nothing declared yet: the page's first total has it in
    let n = n0;
    if (!told) {
      const r = s.rose.get(key);
      const came = r && now - r.at < RAISE_SETTLE_MS ? Math.min(r.n, n) : 0;
      if (r) r.n -= came;
      n -= came;
    }
    const next = Math.max(have, Math.min(cap(key), have + n));
    if (next <= have) continue;
    put(stats, key, next);
    out[key] = next - have;
    if (told) s.owed.push({ k, key, want: next, n: next - have, at: now, ...(held !== undefined ? { held } : {}) });
  }
  return out;
}

/** Finding 2220: a line on their own page wrote `stage`: what was held for it is theirs already. What came of it before is on the record twice and
 *  comes off. True when something was held. */
export function raiseSaid(p: Player, stats: Stats, stage: string, now = Date.now()): boolean {
  const s = states.get(p), own = s?.owed.filter((o) => o.held === stage) ?? [];
  if (!s || own.length === 0) return false;
  s.owed = s.owed.filter((o) => o.held !== stage);
  for (const o of own) {
    const r = s.rose.get(o.key), have = valueOf(stats, o.key);
    const came = r && now - r.at < RAISE_SETTLE_MS ? Math.min(r.n, o.n) : 0;
    if (!r || came <= 0 || have === undefined) continue;
    r.n -= came;
    put(stats, o.key, have - came);
  }
  return true;
}
export const raiseHeld = (p: Player, stage: string): boolean => states.get(p)?.owed.some((o) => o.held === stage) === true;
/** The moment is over: what the page is to be told of `k` now, or nothing (its own line had it, or the session ended). */
export function releaseRaise(p: Player, k: string, now = Date.now()): Record<string, number> | undefined {
  const add: Record<string, number> = {};
  for (const o of states.get(p)?.owed ?? []) if (o.k === k && o.held !== undefined) { delete o.held; o.at = now; add[o.key] = o.n; }
  return Object.keys(add).length > 0 ? add : undefined;
}

/** The total a page declares, with the raises on top that it was told to add and has not shown yet. */
export function crossing(p: Player, key: string, declared: number, now = Date.now()): number {
  const s = states.get(p);
  if (!s || s.owed.length === 0) return declared;
  let v = declared;
  s.owed = s.owed.filter((o) => {
    if (o.held === undefined && now - o.at >= RAISE_SETTLE_MS) return false;
    if (o.key !== key) return true;
    if (o.held !== undefined) { v = Math.min(cap(key), v + o.n); o.want = Math.max(o.want, v); return true; } // not told yet: it cannot be in there
    if (declared >= o.want) return false;
    v = Math.min(cap(key), v + o.n);
    return true;
  });
  return v;
}

/** What this page was told to add and has not shown. `heardAt`: when it last said anything; a page heard long enough after
 *  has it (its line is in order). */
export function pendingRaises(p: Player, heardAt = p.peer.heardAt ?? 0): ListedRaise[] {
  const out = new Map<string, Record<string, number>>();
  for (const o of states.get(p)?.owed ?? []) {
    if (o.held === undefined && heardAt - o.at >= RAISE_SETTLE_MS) continue;
    const add = out.get(o.k) ?? {};
    add[o.key] = o.n;
    out.set(o.k, add);
  }
  return [...out].map(([k, add]) => ({ k, add }));
}
/** They are in the record's list now. */
export const forgetRaises = (p: Player): void => { states.delete(p); };
