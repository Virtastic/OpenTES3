// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-991: A STACK THAT LEFT THE PACK AND CAME BACK IS NOT A NEW ITEM.
// A declaration (playerstate.ts handleInventory) that leaves a stack out takes its state off the
// record: judgeStaleStates keeps no bucket for a record the pack no longer holds, and the fresh
// path's next peer report drops it. When a later declaration listed the record again, the stack
// was "gained" and judged against a pristine item (stalestates.ts judge(mine, {})), so any
// condition or charge the claim gave stood: a modified client declared a worn sword away and back
// at full condition, or a drained ring back full, with no repair or recharge cause.
//
// The states of the stacks that left (by a declaration, or by a server-executed drop / put /
// sale, server.ts debitInventory) are parked here for PARKED_MS, per character, in memory. A
// stack the count gains with no source the server saw is judged against the parked state it most
// plausibly is (paired by state, like the record's stacks), and that parked state is spent:
//   - a take, a pickup of a placement, a trade receive and a put given back write the doc
//     themselves before the declaration comes, so they are never a gain and keep their own state;
//   - a barter buy is client-side: gold leaving the pack in the same declaration is its tell
//     (itemsource.ts 'purchase_gold_fell'), and the gained stack is then judged as a new item;
//   - a take whose declaration overtook it (OT3-886, takesinflight.ts) was judged against the
//     parked state; when that take lands, the stacks it restored go back to pristine and the
//     take's own row states are laid on them (takeRestored, server.ts valueMoved).
// A stack a server-executed transfer took is parked without its soul: it lies in the world or a
// container now, still holding it, so a redeclared gem must not hold it too (its wear and charge
// still bound the redeclared copy). A parked state is judged by the stale rule on both paths.
// A raise past the parked state then needs the same cause as on the record (a hammer use, a
// smith, a gem used up, the natural recharge), else it keeps the parked figure and is counted as
// the stale/fresh paths count it (observe: nothing is refused, no message is sent).
// Keyed by character, not session: a reconnect inside the window does not reset it.
import type { ItemStateDoc } from '../persist/playerstore';

export const PARKED_MS = 120_000; // the same window a picked-up soul is credited for
const MAX_IDS = 32;               // records parked per character (oldest dropped first)
const MAX_STACKS = 8;             // stacks parked per record (oldest dropped first)
const MAX_CHARS = 5_000;          // characters with anything parked (oldest dropped first)

type Parked = { st: ItemStateDoc; at: number; base?: ItemStateDoc };
interface CharParked { left: Map<string, Parked[]>; restored: Map<string, Parked[]> }
const chars = new Map<string, CharParked>();

export function resetLeftStates(): void { chars.clear(); }

const stateful = (st: ItemStateDoc): boolean => st.condition !== undefined || st.charge !== undefined || st.soul !== undefined;
const size = (st: ItemStateDoc): number => (st.n !== undefined && st.n >= 1 ? st.n : 1);
/** The three state fields and the size: `own` is a per-declaration tag, not part of the stack. */
function copy(st: ItemStateDoc): ItemStateDoc {
  const o: ItemStateDoc = { n: size(st) };
  if (st.condition !== undefined) o.condition = st.condition;
  if (st.charge !== undefined) o.charge = st.charge;
  if (st.soul !== undefined) o.soul = st.soul;
  return o;
}

function of(charId: string, create: boolean): CharParked | undefined {
  let c = chars.get(charId);
  if (!c && create) {
    if (chars.size >= MAX_CHARS) chars.delete(chars.keys().next().value!);
    c = { left: new Map(), restored: new Map() };
    chars.set(charId, c);
  }
  return c;
}

function live(m: Map<string, Parked[]>, k: string, now: number): Parked[] {
  const list = m.get(k);
  if (!list) return [];
  const keep = list.filter((e) => now - e.at <= PARKED_MS);
  if (keep.length === 0) m.delete(k); else if (keep.length !== list.length) m.set(k, keep);
  return keep;
}

function push(m: Map<string, Parked[]>, k: string, sts: readonly ItemStateDoc[], now: number): void {
  const add = sts.filter(stateful).map((st) => ({ st: copy(st), at: now }));
  if (add.length === 0) return;
  const list = live(m, k, now);
  m.delete(k); // re-inserted last: the map's order is oldest-touched first
  if (m.size >= MAX_IDS) m.delete(m.keys().next().value!);
  m.set(k, [...list, ...add].slice(-MAX_STACKS));
}

/** Stacks of `recId` that just left `charId`'s pack (their states as the record held them). */
export function parkLeftStates(charId: string | undefined, recId: string, stacks: readonly ItemStateDoc[], now = Date.now()): void {
  if (!charId || stacks.length === 0 || !stacks.some(stateful)) return;
  push(of(charId, true)!.left, recId.toLowerCase(), stacks, now);
}

/** The parked states of `recId` still inside the window, oldest first (copies). */
export function parkedStates(charId: string | undefined, recId: string, now = Date.now()): ItemStateDoc[] {
  const c = charId ? of(charId, false) : undefined;
  return c ? live(c.left, recId.toLowerCase(), now).map((e) => ({ ...e.st })) : [];
}

/** A declaration judged gained stacks against parked states `used` (indices into parkedStates at
 *  the same `now`) and stored `stored` for them: the parked ones are spent, the stored ones
 *  remembered for a take landing behind that declaration (takeRestored). */
export function spendParked(charId: string | undefined, recId: string, used: readonly { parked: number; stored: ItemStateDoc }[], now = Date.now()): void {
  const c = charId ? of(charId, false) : undefined;
  if (!c || used.length === 0) return;
  const k = recId.toLowerCase();
  const list = live(c.left, k, now);
  const drop = new Set(used.map((u) => u.parked));
  const keep = list.filter((_e, i) => !drop.has(i));
  if (keep.length === 0) c.left.delete(k); else c.left.set(k, keep);
  const r = live(c.restored, k, now);
  c.restored.delete(k);
  if (c.restored.size >= MAX_IDS) c.restored.delete(c.restored.keys().next().value!);
  const add = used.filter((u) => list[u.parked]).map((u) => ({ st: copy(u.stored), at: now, base: list[u.parked]!.st }));
  c.restored.set(k, [...r, ...add].slice(-MAX_STACKS));
}

/** OT3-886 order: a take of `n` of `recId` landed that a declaration had already stored. Returns
 *  (and forgets) the states that declaration stored from parked states, up to `n` units, newest
 *  first: the take is their source, so they are its states, not the parked ones. The parked
 *  states they were judged against are parked again: that stack is still away. */
export function takeRestored(charId: string | undefined, recId: string, n: number, now = Date.now()): ItemStateDoc[] {
  const c = charId ? of(charId, false) : undefined;
  if (!c || n <= 0) return [];
  const k = recId.toLowerCase();
  const list = live(c.restored, k, now);
  const out: ItemStateDoc[] = [];
  let need = n;
  const again: ItemStateDoc[] = [];
  while (need > 0 && list.length > 0) {
    const e = list.pop()!;
    out.push(e.st);
    if (e.base) again.push(e.base);
    need -= size(e.st);
  }
  if (list.length === 0) c.restored.delete(k); else c.restored.set(k, list);
  if (again.length > 0) push(c.left, k, again, now);
  return out;
}

/** The bucket with each of `restored` (matched by state, from the tail) put back to pristine. */
export function unrestore(bucket: readonly ItemStateDoc[], restored: readonly ItemStateDoc[]): ItemStateDoc[] {
  const out = bucket.map((st) => ({ ...st }));
  const same = (a: ItemStateDoc, b: ItemStateDoc): boolean => a.condition === b.condition && a.charge === b.charge
    && (a.soul ?? '').toLowerCase() === (b.soul ?? '').toLowerCase();
  const used = new Set<number>();
  for (const r of restored) {
    for (let i = out.length - 1; i >= 0; i--) {
      if (used.has(i) || !same(out[i]!, r)) continue;
      out[i] = { n: size(out[i]!) };
      used.add(i);
      break;
    }
  }
  return out;
}
