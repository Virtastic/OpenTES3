// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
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
// loses to the taker's record (valueMoved). The client's word never fills it: a ContainerOpRequest's
// named stacks (OT3-972, below) only choose among stacks the server already holds.
//
// Rules here are copy-on-write: an `st` list is never changed in place, only replaced, because a
// character's view of a row is a shallow copy of the shared entries (worldstate.ts containerView).
//
// Content containers seeded from the game files hold no state: an ESM container's CNTO is an id
// and a count only, and the holder's seed is its counts (objects.lua countsToItems).
//
// OT3-972: WHICH STACK MOVED, AND WHAT THE CLIENT'S CHEST SHOWS.
// A ContainerOpRequest named a record and a count, so with a filled and an empty gem of one
// record in the pack a put took the record's TAIL stack (as every debit does): put the empty
// gem away and the record moved the filled one into the chest, while the engine kept it in the
// pack. The op now names the moved stacks as the engine sees them (`stacks`: objects.lua reads
// the container's own copy before and after), and the server uses that ONLY TO SELECT among the
// stacks it already holds -- the record's bucket for a put (pickNamed: the matched pieces go to
// the tail, where the debit takes them), the row's stacks for a take (takeNamed). A named state
// never creates one: a soul the record does not hold matches nothing, and an unmatched unit
// falls back to today's rule. An op without `stacks` (an older client) is today's rule.
// And the chest's contents now carry each entry's `st` (wireItems, bounded), which the client
// writes onto the objects it rebuilds (reconcile.lua applyContainerStates): after a relog a
// stored filled gem shows filled in the chest's window, not only once taken.
import type { ItemStateDoc } from '../persist/playerstore';
import { finite, str, tbl, type LValue } from '../proto/lser';
import { log } from '../log';
import { metrics } from '../metrics';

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

/** Finding 917: `cut` of the units players sold in leave `e` (its count not lowered yet) and `rest` of them stay: the
 *  newest stateful stacks stay, up to `rest`; an older or a fresh unit goes first. */
export function dropOldStates(e: StatedEntry, cut: number, rest: number): void {
  if (e.st) setStates(e, fitted(e.st, Math.max(rest, unitsOf(e.st) - cut)));
}

/** OT3-972: at most this many stateful stacks of one entry go on the wire (the newest), and
 *  at most WIRE_STACKS_TOTAL in one message; past either the rest show fresh on the client
 *  (fidelity, never an item: the row keeps them all). */
export const WIRE_STACKS_PER_ENTRY = 16;
export const WIRE_STACKS_TOTAL = 256;

export type WireEntry = { id: string; n: number; st?: ItemStateDoc[] };

/** Container entries for the wire: id and count, as the client has always read them, plus
 *  (OT3-972) the entry's stateful stacks `st`, fitted to its count and bounded. An older client
 *  reads id and count only. */
export function wireItems(items: readonly StatedEntry[]): WireEntry[] {
  let budget = WIRE_STACKS_TOTAL;
  return items.map((i) => {
    const out: WireEntry = { id: i.id, n: i.n };
    if (i.st && i.st.length > 0 && budget > 0) {
      const st = statefulStacks(fitted(i.st, i.n)).slice(-Math.min(WIRE_STACKS_PER_ENTRY, budget));
      if (st.length > 0) { out.st = st; budget -= st.length; }
    }
    return out;
  });
}

/** OT3-975: the stateful stacks a ContainerUpdate's delta carries (`delta.st`): of a put, the
 *  stacks that landed in the row (the debit's, as addStates put them there); of a take, the stacks
 *  that left it (takeNamed's). Fitted to the delta's `n` units (the newest kept, as wireItems) and
 *  bounded by WIRE_STACKS_PER_ENTRY; empty = every unit fresh. Another viewer of a shared row (a
 *  merchant's stock) used to get the count only, so a filled gem sold in showed empty there until
 *  its next ContainerState. An older client reads itemId and dn only. */
export function deltaStates(moved: readonly ItemStateDoc[] | undefined, n: number): ItemStateDoc[] {
  if (!moved || moved.length === 0 || n <= 0) return [];
  return fitted(statefulStacks(moved), n).slice(-WIRE_STACKS_PER_ENTRY);
}

// ------------------------------------------------------------------------ named stacks (OT3-972)

/** A stack a ContainerOpRequest names: its size and its state as the client's engine sees it. */
export type NamedStack = { n: number; condition?: number; charge?: number; soul?: string };
/** The record's true maximum condition (h) and charge (ch): a stack holding none is fresh. */
export type ItemMax = { h?: number; ch?: number } | undefined;

export const MAX_NAMED_STACKS = 16;
const MAX_STATE_VALUE = 1e6;
const MAX_SOUL_ID = 64;

/** The op's `stacks`, bounded: a list of at most MAX_NAMED_STACKS entries, each a whole size
 *  >= 1 and a state of finite numbers and a record id, that together cover exactly the op's
 *  count. Anything else names nothing (undefined: today's rule). */
export function parseNamedStacks(raw: LValue | undefined, n: number): NamedStack[] | undefined {
  const list = tbl(raw);
  if (!list) return undefined;
  const out: NamedStack[] = [];
  let units = 0;
  for (const [, v] of list) {
    const t = tbl(v);
    if (!t || out.length >= MAX_NAMED_STACKS) return undefined;
    const k = finite(t.get('n'));
    if (k === undefined || !Number.isInteger(k) || k < 1 || k > n) return undefined;
    const one: NamedStack = { n: k };
    const c = finite(t.get('condition')), ch = finite(t.get('charge')), soul = str(t.get('soul'), MAX_SOUL_ID);
    if (c !== undefined && c >= 0 && c <= MAX_STATE_VALUE) one.condition = c;
    if (ch !== undefined && ch >= 0 && ch <= MAX_STATE_VALUE) one.charge = ch;
    if (soul) one.soul = soul;
    out.push(one);
    units += k;
  }
  return out.length > 0 && units === n ? out : undefined;
}

/** How near a stack is to a named one: undefined when the soul differs (a soul is matched
 *  exactly, none to none), else [distance in wear and charge, fields only one side knows]. A
 *  missing figure is the record's maximum (a fresh item), on either side. */
function fit(st: ItemStateDoc, want: NamedStack, max: ItemMax): [number, number] | undefined {
  if ((st.soul?.toLowerCase() ?? '') !== (want.soul?.toLowerCase() ?? '')) return undefined;
  let d = 0, blind = 0;
  const pairs: [number | undefined, number | undefined][] = [
    [want.condition ?? max?.h, st.condition ?? max?.h],
    [want.charge ?? max?.ch, st.charge ?? max?.ch],
  ];
  for (const [w, s] of pairs) {
    if (w === undefined && s === undefined) continue;
    if (w === undefined || s === undefined) { blind++; continue; }
    d += Math.abs(w - s);
  }
  return [d, blind];
}
const better = (a: [number, number], b: [number, number] | undefined): boolean =>
  b === undefined || a[0] < b[0] || (a[0] === b[0] && a[1] <= b[1]); // a tie goes to the later stack

/** A put: the record's bucket with the stacks the op names moved to its tail (a stack bigger
 *  than the named piece splits; the piece goes last), so the debit's walk from the tail takes
 *  exactly them. Only stacks the bucket holds are picked; `matched` is how many units were. */
export function pickNamed(bucket: readonly ItemStateDoc[], named: readonly NamedStack[], max: ItemMax, count?: number): { bucket: ItemStateDoc[]; matched: number } {
  const left = bucket.map(size);
  const pieces: ItemStateDoc[] = [];
  let matched = 0;
  // OT3-1456: the pack's units the bucket does not list are fresh (a bucket lists stateful stacks
  // and may stop short of the count: {n:2} with [{n:1, soul}] is one filled gem and one empty).
  // An empty gem named against that bucket matched nothing, so the debit's tail rule took the
  // FILLED gem's state off the record (s1030 leg 2 round 2). The fresh pool is a candidate too,
  // as in takeNamed; its picked units go to the tail as a plain stack the debit takes.
  let pool = count === undefined ? 0 : Math.max(0, count - unitsOf(bucket));
  let fromPool = 0;
  for (const w of named) {
    let need = w.n;
    while (need > 0) {
      let best = -2; // -1: the fresh pool
      let score: [number, number] | undefined;
      if (pool > 0) { const s = fit({}, w, max); if (s) { best = -1; score = s; } }
      bucket.forEach((st, i) => {
        if (left[i]! <= 0) return;
        const s = fit(st, w, max);
        if (s && better(s, score)) { best = i; score = s; }
      });
      if (best === -2) break;
      if (best === -1) {
        const k = Math.min(pool, need);
        pool -= k; fromPool += k; need -= k; matched += k;
        continue;
      }
      const k = Math.min(left[best]!, need);
      pieces.push({ ...bucket[best]!, n: k });
      left[best] = left[best]! - k;
      need -= k;
      matched += k;
    }
  }
  if (matched === 0) return { bucket: bucket.map((st) => ({ ...st })), matched };
  const rest: ItemStateDoc[] = [];
  bucket.forEach((st, i) => { if (left[i]! > 0) rest.push(left[i] === size(st) ? { ...st } : { ...st, n: left[i]! }); });
  // The fresh units that stay are listed ahead of the picked ones, so the tail walk reaches only
  // the picked pieces (a plain stack: the debit hands no state for it).
  if (fromPool > 0 && pool > 0) rest.push({ n: pool });
  return { bucket: [...rest, ...pieces, ...(fromPool > 0 ? [{ n: fromPool }] : [])], matched };
}

/** A take of `n` units leaving `e` (its count not lowered yet), the op naming `named`: the row's
 *  stacks nearest each named one go -- a stateful stack of the row, or one of its fresh units
 *  (those `st` does not cover) -- and whatever the names do not match leaves by takeStates'
 *  rule. Returns the stateful stacks that go (removed from `e.st`); `matched` units were named. */
export function takeNamed(e: StatedEntry, n: number, named: readonly NamedStack[] | undefined, max: ItemMax): { moved: ItemStateDoc[]; matched: number } {
  if (!named || named.length === 0 || n <= 0 || !e.st || e.st.length === 0) return { moved: takeStates(e, n), matched: 0 };
  const st = e.st;
  const left = st.map(size);
  let pool = Math.max(0, e.n - unitsOf(st)); // the entry's fresh units
  const moved: ItemStateDoc[] = [];
  let matched = 0;
  for (const w of named) {
    let need = Math.min(w.n, n - matched);
    while (need > 0) {
      let best = -2; // -1: the fresh pool
      let score: [number, number] | undefined;
      if (pool > 0) { const s = fit({}, w, max); if (s) { best = -1; score = s; } }
      st.forEach((one, i) => {
        if (left[i]! <= 0) return;
        const s = fit(one, w, max);
        if (s && better(s, score)) { best = i; score = s; }
      });
      if (best === -2) break;
      const k = Math.min(best === -1 ? pool : left[best]!, need);
      if (best === -1) pool -= k;
      else { moved.push({ ...st[best]!, n: k }); left[best] = left[best]! - k; }
      need -= k;
      matched += k;
    }
  }
  const rest: ItemStateDoc[] = [];
  st.forEach((one, i) => { if (left[i]! > 0) rest.push(left[i] === size(one) ? { ...one } : { ...one, n: left[i]! }); });
  // What the names did not match leaves by the old rule, from what is left.
  const tmp: StatedEntry = { id: e.id, n: e.n - matched, ...(rest.length ? { st: rest } : {}) };
  const more = matched < n ? takeStates(tmp, n - matched) : [];
  setStates(e, fitted(tmp.st ?? [], e.n - n));
  return { moved: statefulStacks([...moved, ...more]), matched };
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

// OT3-1022: A RECORD'S COUNT AND ITS STATES. A character record holds each item's count in
// `inventory` (summed over entries, one record may come as several) and the stacks that hold a
// state in `itemStates` (one entry per stack, `n` units each, fresh padding stacks allowed). The
// units the states list never exceed the count: count = the states' units + the plain units, and
// the plain units are never negative. A state past the count describes an item the record does
// not hold (a soul on a gem that is gone), and every later debit and credit walks a misaligned
// bucket. Checked wherever the server writes a record's count or states itself (server.ts
// valueMoved / debitInventory / creditBack, playerstate.ts handleInventory); a violation is
// trimmed, counted (opentes3_item_state_overflow_total{where}) and logged by the caller.

/** `id`: check that record only (a server write that touched one). `slack`: units of an id a state
 *  may describe ahead of the count -- a declaration whose count OT3-736 deferred for a take in
 *  flight keeps that take's stack in the bucket (creditStates lays the row's state on it when the
 *  take lands, and the count catches up then). */
export type RecordCheck = { id?: string; slack?: (id: string) => number };

/** Records whose states list more units than the record's count holds: what each holds. */
export function statesOverCount(inventory: readonly { id: string; n: number }[] | undefined,
  itemStates: Readonly<Record<string, readonly ItemStateDoc[]>> | undefined,
  opts: RecordCheck = {}): { id: string; count: number; units: number }[] {
  if (!itemStates) return [];
  const { slack, id } = opts;
  const keys = id === undefined ? Object.keys(itemStates) : Object.keys(itemStates).filter((k) => k.toLowerCase() === id.toLowerCase());
  if (keys.length === 0) return [];
  const have = new Map<string, number>();
  for (const i of inventory ?? []) have.set(i.id.toLowerCase(), (have.get(i.id.toLowerCase()) ?? 0) + i.n);
  const out: { id: string; count: number; units: number }[] = [];
  for (const k of keys) {
    const units = unitsOf(itemStates[k]);
    const count = have.get(k.toLowerCase()) ?? 0;
    if (units > count + (slack?.(k) ?? 0)) out.push({ id: k, count, units });
  }
  return out;
}

/** Trims `doc`'s states back within its counts (fresh padding stacks first, newest first; then
 *  stateful stacks from the tail) and returns what was over, as statesOverCount found it. */
export function fitRecordStates(doc: { inventory?: { id: string; n: number }[]; itemStates?: Record<string, ItemStateDoc[]> },
  opts: RecordCheck = {}): { id: string; count: number; units: number }[] {
  const over = statesOverCount(doc.inventory, doc.itemStates, opts);
  for (const o of over) {
    const list = doc.itemStates![o.id]!.map((st) => ({ ...st }));
    let cut = o.units - o.count - (opts.slack?.(o.id) ?? 0);
    for (let i = list.length - 1; i >= 0 && cut > 0; i--) {
      if (isStateful(list[i]!)) continue;
      const s = size(list[i]!);
      if (s > cut) { list[i]!.n = s - cut; cut = 0; } else { list.splice(i, 1); cut -= s; }
    }
    while (cut > 0 && list.length > 0) {
      const tail = list[list.length - 1]!;
      const s = size(tail);
      if (s > cut) { tail.n = s - cut; cut = 0; } else { list.pop(); cut -= s; }
    }
    if (list.length > 0) doc.itemStates![o.id] = list; else delete doc.itemStates![o.id];
  }
  if (over.length > 0 && doc.itemStates && Object.keys(doc.itemStates).length === 0) delete doc.itemStates;
  return over;
}

/** fitRecordStates, counted and logged: `where` names the write that found it. */
export function checkRecordStates(doc: { inventory?: { id: string; n: number }[]; itemStates?: Record<string, ItemStateDoc[]> },
  where: string, who?: string, opts: RecordCheck = {}): number {
  const over = fitRecordStates(doc, opts);
  if (over.length === 0) return 0;
  metrics.itemStateOverflow.inc({ where }, over.length);
  log('warn', 'state.item_states_over_count', { player: who ?? null, where, records: JSON.stringify(over.slice(0, 8)) });
  return over.length;
}
