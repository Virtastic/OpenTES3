// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 915): A PICKUP IS OPEN UNTIL THE CLIENT SHOWS THE ITEM.
//
// The server files the take and answers; the game puts the item in the pack when the answer arrives. A page
// closed, reloaded or cut off in between left the item nowhere: this character could never take it again, and
// it was in no pack. A quest item lost so ends its quest.
//
// A take is settled by the client's report of the item (PlayerItemAcquired), by a declaration that counts it,
// or by any declaration SETTLE_MS later (the line is in order: the item came, and has been used or dropped).
// What is still open when the session ends did not happen. A content item goes back for this character (the
// server has only the client's word for what it is, so it is never put in the pack from here). A dropped item
// was the server's to name and is in the record already, unless a declaration sent before the answer took it
// out again: then it is put back.
//
// The same page may come back with the item after all (the answer arrived, the report did not): its replayed
// report, or its first declaration, files the take again.
//
// A SERVER KILLED OUTRIGHT runs no session's end. The open content takes stand in the character's record too
// (PlayerDoc.openTakes), written in the same commit as the take itself: the next login settles them by the pack.
import { creditStates, isStateful } from './containerstates';
import { notePickedSoul } from './pickedsouls';
import { noteOtherGain } from './takesinflight';
import type { Player } from './players';
import type { ItemStateDoc, SavedTake } from '../persist/playerstore';

export const SETTLE_MS = 10_000;
const MAX_OPEN = 64;
const MAX_UNDONE = 2_000;

export interface OpenTake {
  id: string; // the record, as the client or the placement names it
  n: number;
  base: number; // how many the pack held when it was taken
  at: number;
  /** Packs told in this session when it was taken (Player.packsTold). */
  packs?: number;
  /** A content item: where it lay; and what takes the record of the take back, and files it again. */
  cell?: string;
  ref?: string;
  undo?: () => void;
  /** Finding 2411: a question stands before the take (the Bitter Cup): true while the answer is still to come, however long. */
  waits?: () => boolean;
  redo?: () => void;
  /** Finding 2768: the state it lay there in (of each of the `n`). */
  st?: { condition?: number; charge?: number; soul?: string };
}

const undone = new Map<string, OpenTake[]>(); // charId -> what the last session's end took back

export const takeKey = (id: string): string => (/^gold_\d+$/i.test(id) ? 'gold_001' : id.toLowerCase()); // a pile is coins in the pack

export function openTake(p: Player, t: OpenTake): void {
  const list = (p.openTakes ??= []);
  if (list.length >= MAX_OPEN) list.shift();
  // An equal content item still open is in no count yet: this one is on top of it. (A dropped item is credited
  // to the record at the take, so the caller's count has it.)
  if (t.undo) for (const o of list) if (o.undo && takeKey(o.id) === takeKey(t.id)) t.base += o.n;
  t.packs ??= p.packsTold ?? 0;
  list.push(t);
}

/** Finding 1500: `n` more of `id` came another way (a quest's line, a container, somebody's drop): an open pickup of the same
 *  thing shows only on top of them. A ring as a reward, in the pack of a page whose pickup of a ring had been undone, took that
 *  one off the ground again: nobody had it. `n` below 0: they left the pack (a put, a drop); not counted, the session's end took
 *  the coin dropped behind an unheard pickup for a part of it that was missing, and gave it back. */
export function takesBehind(p: Player, id: string, n: number): void {
  const k = takeKey(id);
  for (const t of p.openTakes ?? []) if (takeKey(t.id) === k && (n > 0 || !t.undo || k === 'gold_001')) t.base += n; // (else takeLeft has)
  if (!p.invDeclared || p.takesClosed) for (const t of undone.get(p.charId) ?? []) if (takeKey(t.id) === k) t.base += n;
}

/** Finding 1500: a drop or put of `n` was paid with what the pack told as number `packs` had taken off the record. That pack says nothing about
 *  an open pickup of a DROPPED thing (it stands in the record already): the drop does, for those opened before it was told. */
export function takesOvertaken(p: Player, id: string, n: number, packs: number): void {
  const k = takeKey(id);
  for (const t of p.openTakes ?? []) if (!t.undo && takeKey(t.id) === k && (t.packs ?? 0) < packs) t.base -= n;
}

/** When the oldest open pickup of `id` was asked; never: Infinity. */
export function pickedUpAt(p: Player, id: string): number {
  const k = takeKey(id);
  return Math.min(...(p.openTakes ?? []).filter((t) => takeKey(t.id) === k).map((t) => t.at));
}

/** The client reports `n` of `id` in its pack; `moved`: the server moved them there itself, so they are no content item.
 *  Returns how many of them are open content items; into `souls`, what filled gems among them hold (finding 2768). */
export function takeArrived(p: Player, id: string, n: number, moved = false, souls: string[] = []): number {
  const k = takeKey(id);
  if (!p.invDeclared && !moved) redo(p, (t) => takeKey(t.id) === k, souls);
  const list = p.openTakes;
  if (!list?.length) return 0;
  let left = n, content = 0;
  p.openTakes = list.filter((t) => {
    if (left <= 0 || takeKey(t.id) !== k || (moved && t.undo)) return true;
    if (t.undo) { const of = k === 'gold_001' ? left : t.n; noteOtherGain(p, id, of); content += of; if (t.st?.soul) souls.push(t.st.soul); }
    if (t.undo) for (const o of list.slice(list.indexOf(t) + 1)) if (!o.undo && takeKey(o.id) === k) o.base += t.n; // a dropped twin taken after it shows on top of it
    left -= k === 'gold_001' ? left : t.n;
    return false;
  });
  return content;
}

/** Finding 2411: `n` of `id` leave the pack (dropped, put away, sold). More than it held before an open content take: that one
 *  had arrived, though no report said so. Left open, it was undone at the session's end, and the thing was there twice. */
export function takeLeft(p: Player, id: string, n: number): boolean {
  const k = takeKey(id);
  if (!p.openTakes?.length || k === 'gold_001') return false;
  const before = p.openTakes.length;
  p.openTakes = p.openTakes.filter((t) => {
    if (!t.undo || takeKey(t.id) !== k) return true;
    if (t.base < n) return false;
    t.base -= n;
    return true;
  });
  return p.openTakes.length < before;
}

/** An accepted declaration; `first` = this session's first. */
export function takesDeclared(p: Player, declared: readonly { id: string; n: number }[], first: boolean, now = Date.now()): void {
  if (!p.openTakes?.length && !(first && undone.has(p.charId))) return;
  const have = new Map<string, number>();
  for (const i of declared) have.set(takeKey(i.id), (have.get(takeKey(i.id)) ?? 0) + i.n);
  const shows = (t: OpenTake): boolean => (have.get(takeKey(t.id)) ?? 0) >= t.base + t.n;
  if (p.openTakes) p.openTakes = p.openTakes.filter((t) => !shows(t) && (now - t.at < SETTLE_MS || t.waits?.() === true));
  // Finding 1500: a pack with fewer than there were before the pickup: the others were dropped or used up. The drop itself, judged behind
  // this, does not count them off once more (a ring picked up and another dropped at once: one was in no place). As far as the pack fell below
  // the first of them, off each: two picked up at once stand one on the other. Not a dropped thing's: takesOvertaken, by the drop itself.
  const lowest = new Map<string, number>(), dropped = new Map<string, number>();
  for (const t of p.openTakes ?? []) {
    const k = takeKey(t.id), m = t.undo ? lowest : dropped;
    if (t.undo) m.set(k, Math.min(m.get(k) ?? Infinity, t.base)); else m.set(k, (m.get(k) ?? 0) + t.n); // (credited at the take, so every base has it)
  }
  for (const t of p.openTakes ?? []) {
    const k = takeKey(t.id);
    if (t.undo) t.base -= Math.max(0, lowest.get(k)! - (dropped.get(k) ?? 0) - (have.get(k) ?? 0));
  }
  if (first) { redo(p, shows); undone.delete(p.charId); }
}

function redo(p: Player, which: (t: OpenTake) => boolean, souls: string[] = []): void {
  const charId = p.charId, list = undone.get(charId);
  if (!list) return;
  for (const t of list) if (which(t)) {
    t.redo?.();
    if (t.undo && t.st?.soul) { notePickedSoul(p, t.id, t.st.soul); souls.push(t.st.soul); } // finding 2768
  }
  const rest = list.filter((t) => !which(t));
  if (rest.length) undone.set(charId, rest); else undone.delete(charId);
}

type StatesDoc = { itemStates?: Record<string, ItemStateDoc[]> };
/** Finding 2768: `n` more of `id` go into a pack that holds `before` of them, each in the state `st`. */
export function layState(doc: StatesDoc, id: string, st: OpenTake['st'], before: number, n: number): void {
  if (!st || n <= 0 || !isStateful(st)) return;
  const map = (doc.itemStates ??= {}), lc = id.toLowerCase(), key = Object.keys(map).find((k) => k.toLowerCase() === lc) ?? id;
  map[key] = creditStates(map[key] ?? [], [{ n, ...st }], before, n);
}

/** The session ends: undoes the open content takes and returns the ids of the dropped items it put back
 *  into `inv`. A take still waiting in its cell's lane is refused from here on (Player.takesClosed). */
export function closeTakes(p: Player, inv: () => { id: string; n: number }[], doc: StatesDoc = {}): { back: string[]; undone: string[] } {
  const list = p.openTakes ?? [];
  delete p.openTakes;
  p.takesClosed = true;
  const out = { back: [] as string[], undone: [] as string[] };
  const kept: OpenTake[] = [];
  for (const t of list) {
    if (t.undo) { if (t.waits?.() === false) continue; t.undo(); kept.push(t); out.undone.push(t.id); continue; }
    const pack = inv();
    const have = pack.filter((i) => takeKey(i.id) === takeKey(t.id)).reduce((a, i) => a + i.n, 0);
    const missing = Math.min(t.n, t.base + t.n - have);
    if (missing <= 0) continue;
    const row = pack.find((i) => i.id.toLowerCase() === t.id.toLowerCase());
    layState(doc, t.id, t.st, row?.n ?? 0, missing);
    if (row) row.n += missing; else pack.push({ id: t.id, n: missing });
    out.back.push(t.id.toLowerCase());
  }
  if (out.back.length && kept.length) behindTheRecord(kept, inv());
  remember(p.charId, kept);
  return out;
}

/** Finding 1500: what a session's end puts back into the record itself is no sign of an equal content item it undid: that one
 *  counts on top of all the record holds now, and on top of its equals undone before it. (The next page showed the ring that had
 *  come back, and its twin was gone from the ground and in no pack.) */
export function behindTheRecord(undoneTakes: { id: string; n: number; base: number }[], inv: readonly { id: string; n: number }[]): void {
  const have = new Map<string, number>();
  for (const i of inv) have.set(takeKey(i.id), (have.get(takeKey(i.id)) ?? 0) + i.n);
  for (const t of undoneTakes) {
    const k = takeKey(t.id);
    t.base = Math.max(t.base, have.get(k) ?? 0);
    have.set(k, (have.get(k) ?? 0) + t.n);
  }
}

function remember(charId: string, list: OpenTake[]): void {
  if (!list.length) return;
  if (undone.size >= MAX_UNDONE) undone.delete(undone.keys().next().value!);
  const had = (undone.get(charId) ?? []).filter((t) => !list.some((o) => o.cell === t.cell && o.ref === t.ref)); // picked up again, and undone again
  undone.set(charId, [...had, ...list].slice(-MAX_OPEN));
}

/** Finding 1559: what the ends of this character's sessions took back and no pack has settled since, for the record
 *  (PlayerDoc.undoneTakes). It was remembered in this process only: after a restart the page that had heard its yes reported
 *  the thing, and it lay on the ground as well. */
export function undoneTakes(charId: string): SavedTake[] | undefined {
  const list = undone.get(charId);
  return list?.length ? list.map((t) => ({ c: t.cell ?? '', r: t.ref ?? '', id: t.id, n: t.n, b: t.base, ...(t.st ? { st: t.st } : {}) })) : undefined;
}
/** ...and a login in a new process has them back. They are undone already; each shows only on top of ALL the record holds now
 *  (the character may have been given another one meanwhile, and a page loaded anew has just what the record holds). */
export function rememberUndone(charId: string, saved: readonly OpenTake[], inv: readonly { id: string; n: number }[]): void {
  if (undone.has(charId)) return; // the same process: it knows better
  const list = saved.map((t) => ({ ...t }));
  behindTheRecord(list, inv);
  remember(charId, list);
}

/** The open takes as the record holds them (a dropped item's without a place); undefined when none. */
export function savedTakes(p: Player): SavedTake[] | undefined {
  const out: SavedTake[] = [];
  for (const t of p.openTakes ?? []) out.push({ c: t.cell ?? '', r: t.ref ?? '', id: t.id, n: t.n, b: t.base, ...(t.st ? { st: t.st } : {}) });
  return out.length ? out : undefined;
}

/** A login finds takes a killed server left open: those the recorded pack does not show did not happen. */
export function resumeTakes(charId: string, left: readonly OpenTake[], inv: readonly { id: string; n: number }[]): string[] {
  const lost = left.filter((t) => inv.filter((i) => takeKey(i.id) === takeKey(t.id)).reduce((a, i) => a + i.n, 0) < t.base + t.n);
  for (const t of lost) t.undo?.();
  remember(charId, lost);
  return lost.map((t) => t.id);
}
