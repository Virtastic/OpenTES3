// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-969: AN ITEM'S STATE TRAVELS THROUGH A CONTAINER.
// A container row held a record id and a count per entry, nothing else. A character's record
// holds each stack's wear, enchantment charge and soul (persist/playerstore.ts itemStates), so a
// filled soul gem put into a chest left its soul nowhere (the put's debit took the state off the
// record and the row had no place for it), and a gem looted from a chest or a corpse reached the
// taker's record empty -- and since OT3-965 the honest drop of that gem afterwards was counted
// drop_soul_forged. The same for a worn sword (put away worn, taken back at full condition while
// the peer reports the avatar) and a part-charged ring.
//
// The row now carries the stateful stacks of an entry, `st`, the same shape as the record's
// bucket (one entry per stack, each with its size `n`): units of the entry the list does not
// cover are fresh (no state). The state is always the SERVER's: a put moves the stacks the
// putter's record loses in the debit (server.ts debitInventory), a take hands the stacks the row
// loses to the taker's record (valueMoved). The client's word never fills it: a ContainerOpRequest
// names no state, and the engine copy of the chest is not read.
//
// Rules here are copy-on-write: an `st` list is never changed in place, only replaced, because a
// character's view of a row is a shallow copy of the shared entries (worldstate.ts containerView).
//
// Content containers seeded from the game files hold no state: an ESM container's CNTO is an id
// and a count only, and the holder's seed is its counts (objects.lua countsToItems).
import type { ItemStateDoc } from '../persist/playerstore';

/** One container entry (persist/cellstore.ts ContainerItems): an id, a count, its stateful stacks. */
export type StatedEntry = { id: string; n: number; st?: ItemStateDoc[] };

/** A stack that holds something a fresh copy of the record does not. */
export function isStateful(st: ItemStateDoc): boolean {
  return st.condition !== undefined || st.charge !== undefined || st.soul !== undefined;
}

const size = (st: ItemStateDoc): number => (st.n !== undefined && st.n >= 1 ? st.n : 1);
const unitsOf = (list: readonly ItemStateDoc[] | undefined): number => (list ?? []).reduce((s, st) => s + size(st), 0);

/** The stateful part of a list of stacks, each a copy with its size and only the three fields
 *  (`own` is the client's per-declaration claim about who wears it, never a property of a stack
 *  lying in a chest). */
export function statefulStacks(list: readonly ItemStateDoc[] | undefined): ItemStateDoc[] {
  const out: ItemStateDoc[] = [];
  for (const st of list ?? []) {
    if (!isStateful(st)) continue;
    const one: ItemStateDoc = { n: size(st) };
    if (st.condition !== undefined) one.condition = st.condition;
    if (st.charge !== undefined) one.charge = st.charge;
    if (st.soul !== undefined) one.soul = st.soul;
    out.push(one);
  }
  return out;
}

/** The entry's states trimmed to its count: the oldest stacks go first (a put appends). */
function fitted(list: ItemStateDoc[], n: number): ItemStateDoc[] {
  let over = unitsOf(list) - Math.max(0, n);
  if (over <= 0) return list;
  const out = list.map((st) => ({ ...st }));
  while (over > 0 && out.length > 0) {
    const head = out[0]!;
    const s = size(head);
    if (s > over) { head.n = s - over; break; }
    out.shift();
    over -= s;
  }
  return out;
}

function setStates(e: StatedEntry, list: ItemStateDoc[]): void {
  if (list.length > 0) e.st = list; else delete e.st;
}

/** Bring `e.st` back within `e.n` (after a count went down by some other path). */
export function fitStates(e: StatedEntry): void {
  if (e.st) setStates(e, fitted(e.st, e.n));
}

/** A put landed in `e` (its count already raised): the stacks the putter's record gave up. */
export function addStates(e: StatedEntry, moved: readonly ItemStateDoc[] | undefined): void {
  const add = statefulStacks(moved);
  if (add.length === 0) return;
  setStates(e, fitted([...(e.st ?? []), ...add], e.n));
}

/** A take of `n` units leaves `e` (its count not lowered yet): the stacks that go with it, the
 *  newest first (what was put in last comes out first; a fresh unit is taken only once no
 *  stateful one is left). Removed from `e.st`. */
export function takeStates(e: StatedEntry, n: number): ItemStateDoc[] {
  if (!e.st || e.st.length === 0 || n <= 0) return [];
  const left = e.st.map((st) => ({ ...st }));
  const moved: ItemStateDoc[] = [];
  let want = n;
  while (want > 0 && left.length > 0) {
    const tail = left[left.length - 1]!;
    const s = size(tail);
    if (s > want) { moved.unshift({ ...tail, n: want }); tail.n = s - want; want = 0; break; }
    moved.unshift(left.pop()!);
    want -= s;
  }
  setStates(e, fitted(left, e.n - n));
  return moved;
}

/** Container entries for the wire: id and count, as the client has always read them. */
export function wireItems(items: readonly StatedEntry[]): { id: string; n: number }[] {
  return items.map((i) => ({ id: i.id, n: i.n }));
}

/** A canonical text of one entry, its states included (for multiset comparisons of rows), and
 *  any other field an entry carries, in key order. */
export function entryKey(i: StatedEntry, withCount = true): string {
  const { id, n, st, ...rest } = i as StatedEntry & Record<string, unknown>;
  const states = (st ?? []).map((s) => [size(s), s.condition ?? null, s.charge ?? null, s.soul?.toLowerCase() ?? null]);
  const other = Object.keys(rest).sort().map((k) => [k, rest[k]]);
  return JSON.stringify([String(id).toLowerCase(), withCount ? n : null, states, other]);
}

/** The record's bucket for a record id gains the stacks a take brought (server.ts valueMoved).
 *  `before` is how many of the record the pack held before this take, `add` how many units the
 *  take adds to it now. The bucket is positional (one entry per stack, in the client's inventory
 *  order, a new stack last):
 *  - a bucket that does not describe the new units yet gets them at its tail, padded first with a
 *    fresh stack when it covers fewer units than the pack held, so the state lands where the
 *    engine puts the new stack and not on one the pack already had; units of the take the row
 *    held no state for follow as a fresh stack (the walk stays aligned);
 *  - a bucket that already does (a declaration overtook the take: OT3-736 deferred its count,
 *    OT3-886 stored it ahead; either way the client's new stack is in the bucket, stateless as far
 *    as the record knows, since its soul is never taken while the peer reports the avatar) has
 *    each moved state laid on its newest stack of that size holding none, else (no such stack)
 *    at the tail as above.
 *  Returns the new bucket (the input is not changed). */
export function creditStates(bucket: readonly ItemStateDoc[], moved: readonly ItemStateDoc[], before: number, add: number): ItemStateDoc[] {
  const stacks = statefulStacks(moved);
  const out = bucket.map((st) => ({ ...st }));
  if (stacks.length === 0) return out;
  const have = unitsOf(out);
  let rest = stacks;
  if (have >= before + add) {
    rest = [];
    const used = new Set<number>();
    for (const st of stacks) {
      let laid = false;
      for (let i = out.length - 1; i >= 0 && !laid; i--) {
        const b = out[i]!;
        if (used.has(i) || isStateful(b) || size(b) !== size(st)) continue;
        out[i] = { ...st };
        used.add(i);
        laid = true;
      }
      // No stack to lay it on (the declaration that stored the take ahead came before the item
      // left and came back: OT3-886's count is the pack's, the bucket's stack is gone): the tail.
      if (!laid) rest.push(st);
    }
    if (rest.length === 0) return out;
  }
  if (before > have) out.push({ n: before - have });
  out.push(...rest);
  const fresh = add - unitsOf(rest);
  if (rest === stacks && fresh > 0) out.push({ n: fresh });
  return out;
}
