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
import type { Player } from './players';
import type { SavedTake } from '../persist/playerstore';

export const SETTLE_MS = 10_000;
const MAX_OPEN = 64;
const MAX_UNDONE = 2_000;

export interface OpenTake {
  id: string; // the record, as the client or the placement names it
  n: number;
  base: number; // how many the pack held when it was taken
  at: number;
  /** A content item: where it lay; and what takes the record of the take back, and files it again. */
  cell?: string;
  ref?: string;
  undo?: () => void;
  /** Finding 2411: a question stands before the take (the Bitter Cup): true while the answer is still to come, however long. */
  waits?: () => boolean;
  redo?: () => void;
}

const undone = new Map<string, OpenTake[]>(); // charId -> what the last session's end took back

export const takeKey = (id: string): string => (/^gold_\d+$/i.test(id) ? 'gold_001' : id.toLowerCase()); // a pile is coins in the pack

export function openTake(p: Player, t: OpenTake): void {
  const list = (p.openTakes ??= []);
  if (list.length >= MAX_OPEN) list.shift();
  // An equal content item still open is in no count yet: this one is on top of it. (A dropped item is credited
  // to the record at the take, so the caller's count has it.)
  if (t.undo) for (const o of list) if (o.undo && takeKey(o.id) === takeKey(t.id)) t.base += o.n;
  list.push(t);
}

/** The client reports `n` of `id` in its pack. */
export function takeArrived(p: Player, id: string, n: number): void {
  const k = takeKey(id);
  if (!p.invDeclared) redo(p.charId, (t) => takeKey(t.id) === k);
  const list = p.openTakes;
  if (!list?.length) return;
  let left = n;
  p.openTakes = list.filter((t) => {
    if (left <= 0 || takeKey(t.id) !== k) return true;
    left -= k === 'gold_001' ? left : t.n;
    return false;
  });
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
  if (first) { redo(p.charId, shows); undone.delete(p.charId); }
}

function redo(charId: string, which: (t: OpenTake) => boolean): void {
  const list = undone.get(charId);
  if (!list) return;
  for (const t of list) if (which(t)) t.redo?.();
  const rest = list.filter((t) => !which(t));
  if (rest.length) undone.set(charId, rest); else undone.delete(charId);
}

/** The session ends: undoes the open content takes and returns the ids of the dropped items it put back
 *  into `inv`. A take still waiting in its cell's lane is refused from here on (Player.takesClosed). */
export function closeTakes(p: Player, inv: () => { id: string; n: number }[]): { back: string[]; undone: string[] } {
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
    if (row) row.n += missing; else pack.push({ id: t.id, n: missing });
    out.back.push(t.id.toLowerCase());
  }
  remember(p.charId, kept);
  return out;
}

function remember(charId: string, list: OpenTake[]): void {
  if (!list.length) return;
  if (undone.size >= MAX_UNDONE) undone.delete(undone.keys().next().value!);
  undone.set(charId, [...(undone.get(charId) ?? []), ...list].slice(-MAX_OPEN));
}

/** The open content takes as the record holds them; undefined when none. */
export function savedTakes(p: Player): SavedTake[] | undefined {
  const out: SavedTake[] = [];
  for (const t of p.openTakes ?? []) if (t.cell !== undefined && t.ref !== undefined) out.push({ c: t.cell, r: t.ref, id: t.id, n: t.n, b: t.base });
  return out.length ? out : undefined;
}

/** A login finds takes a killed server left open: those the recorded pack does not show did not happen. */
export function resumeTakes(charId: string, left: readonly OpenTake[], inv: readonly { id: string; n: number }[]): string[] {
  const lost = left.filter((t) => inv.filter((i) => takeKey(i.id) === takeKey(t.id)).reduce((a, i) => a + i.n, 0) < t.base + t.n);
  for (const t of lost) t.undo?.();
  remember(charId, lost);
  return lost.map((t) => t.id);
}
