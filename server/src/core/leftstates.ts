// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-991: A STACK THAT LEFT THE PACK AND CAME BACK IS NOT A NEW ITEM.
// A declaration (playerstate.ts handleInventory) that leaves a stack out takes its state off the
// record: judgeStaleStates keeps no bucket for a record the pack no longer holds, on the stale
// path and (OT3-1022) the fresh one. When a later declaration listed the record again, the stack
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
//
// OT3-992: THE DROP OR PUT A DECLARATION OVERTOOK. A declaration that already reflects a drop or
// a put (OT3-591: it lands first, the record's stack and its state are gone by the time the op
// comes) parked that stack here, tagged `declared`. The op is funded from what the declaration
// took (playerstate.ts spendLeft), so it is that stack leaving: the drop's placement is judged
// against the declared-away states (server.ts dropState) and the put's container row takes them
// (server.ts debitInventory), instead of the client's claim or a pristine copy. They are spent
// there (spendDeclaredLeft) and parked again without the soul and untagged, as the debit parks a
// stack it took off the record itself: the stack lies in the world or a chest now.
import type { ItemStateDoc } from '../persist/playerstore';

export const PARKED_MS = 120_000; // the same window a picked-up soul is credited for
const MAX_IDS = 32;               // records parked per character (oldest dropped first)
const MAX_STACKS = 8;             // stacks parked per record (oldest dropped first)
const MAX_CHARS = 5_000;          // characters with anything parked (oldest dropped first)

/** `declared`: a declaration took it off the pack (not a server-executed op): what a drop or put
 *  that declaration overtook is funded from (OT3-992). */
type Parked = { st: ItemStateDoc; at: number; base?: ItemStateDoc; declared?: boolean; baseDeclared?: boolean };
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

function push(m: Map<string, Parked[]>, k: string, sts: readonly ItemStateDoc[], now: number, declared = false): void {
  const add: Parked[] = sts.filter(stateful).map((st) => ({ st: copy(st), at: now, ...(declared ? { declared } : {}) }));
  if (add.length === 0) return;
  const list = live(m, k, now);
  m.delete(k); // re-inserted last: the map's order is oldest-touched first
  if (m.size >= MAX_IDS) m.delete(m.keys().next().value!);
  m.set(k, [...list, ...add].slice(-MAX_STACKS));
}

/** Stacks of `recId` that just left `charId`'s pack (their states as the record held them).
 *  `declared`: a declaration left them out (OT3-992: a drop or put it overtook draws on them). */
export function parkLeftStates(charId: string | undefined, recId: string, stacks: readonly ItemStateDoc[], now = Date.now(), declared = false): void {
  if (!charId || stacks.length === 0 || !stacks.some(stateful)) return;
  push(of(charId, true)!.left, recId.toLowerCase(), stacks, now, declared);
}

/** OT3-992: the parked states of `recId` a DECLARATION took off the pack, inside the window,
 *  oldest first (copies): the stacks a drop or put that declaration overtook can be. */
export function declaredLeftStates(charId: string | undefined, recId: string, now = Date.now()): ItemStateDoc[] {
  const c = charId ? of(charId, false) : undefined;
  return c ? live(c.left, recId.toLowerCase(), now).filter((e) => e.declared).map((e) => ({ ...e.st })) : [];
}

const sameState = (a: ItemStateDoc, b: ItemStateDoc): boolean => a.condition === b.condition && a.charge === b.charge
  && (a.soul ?? '').toLowerCase() === (b.soul ?? '').toLowerCase();

/** OT3-992: a drop or put that a declaration overtook took `gone` (states from declaredLeftStates)
 *  out of the world's sight of the pack: those declared-away states are spent (newest matching
 *  first, by state) and parked again untagged and without the soul, as the debit parks a stack it
 *  takes off the record (the stack is in the world or a chest now, still holding its soul). */
export function spendDeclaredLeft(charId: string | undefined, recId: string, gone: readonly ItemStateDoc[], now = Date.now()): void {
  const c = charId ? of(charId, false) : undefined;
  if (!c) return;
  const k = recId.toLowerCase();
  const list = live(c.left, k, now).map((e) => ({ ...e, st: { ...e.st } }));
  const spent: ItemStateDoc[] = [];
  for (const g of gone) {
    if (!stateful(g)) continue;
    let need = size(g);
    for (let i = list.length - 1; i >= 0 && need > 0; i--) {
      const e = list[i]!;
      if (!e.declared || !sameState(e.st, g)) continue;
      const s = size(e.st);
      const k2 = Math.min(s, need);
      spent.push({ ...e.st, n: k2 });
      need -= k2;
      if (s > k2) e.st.n = s - k2; else list.splice(i, 1);
    }
  }
  if (spent.length === 0) return;
  if (list.length === 0) c.left.delete(k); else c.left.set(k, list);
  push(c.left, k, spent.map(({ soul: _soul, ...st }) => st), now);
}

/** The parked states of `recId` still inside the window, oldest first (copies). */
export function parkedStates(charId: string | undefined, recId: string, now = Date.now()): ItemStateDoc[] {
  const c = charId ? of(charId, false) : undefined;
  return c ? live(c.left, recId.toLowerCase(), now).map((e) => ({ ...e.st })) : [];
}

/** OT3-3843: the soul of parked state `i` (an index into parkedStates at the same `now`) is spent another way: only its wear and charge stay. */
export function forgetParkedSoul(charId: string | undefined, recId: string, i: number, now = Date.now()): void {
  const c = charId ? of(charId, false) : undefined, e = c && live(c.left, recId.toLowerCase(), now)[i];
  if (e) { const { soul: _soul, ...st } = e.st; e.st = st; }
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
  const add = used.filter((u) => list[u.parked]).map((u) => ({ st: copy(u.stored), at: now, base: list[u.parked]!.st,
    ...(list[u.parked]!.declared ? { baseDeclared: true } : {}) }));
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
  const againDeclared: ItemStateDoc[] = [];
  while (need > 0 && list.length > 0) {
    const e = list.pop()!;
    out.push(e.st);
    if (e.base) (e.baseDeclared ? againDeclared : again).push(e.base);
    need -= size(e.st);
  }
  if (list.length === 0) c.restored.delete(k); else c.restored.set(k, list);
  if (again.length > 0) push(c.left, k, again, now);
  if (againDeclared.length > 0) push(c.left, k, againDeclared, now, true);
  return out;
}

/** The bucket with each of `restored` (matched by state, from the tail) put back to pristine. */
export function unrestore(bucket: readonly ItemStateDoc[], restored: readonly ItemStateDoc[]): ItemStateDoc[] {
  const out = bucket.map((st) => ({ ...st }));
  const same = sameState;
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
