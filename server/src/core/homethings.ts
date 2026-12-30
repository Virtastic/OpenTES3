// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2363 (OT3-3346): WHAT IS LAID DOWN IN A PLAYER'S HOME LIES IN ONE WORLD ([rules] homeThingsApart, off by default).
// The walls, the staff and the chests of a stronghold are each character's own; what lay on its floor was everybody's to see.
// One row for each thing, as ever (CellDoc.placed), and beside the rows whose world each lies in (CellDoc.homes). The design is on the finding's page.

import type { CellDoc, PlacedObject } from '../persist/cellstore';

/** Rows of a room in one message, and what one world may lay down there: the old limit of a whole room (worldstate.ts). */
export const MAX_ROOM_ROWS = 2000;

interface Who { charId: string; accountKey: string }
/** Whose world somebody is in, for the things of a home: the host's as their guest (`own`: the guest), else their own. */
export interface HomeView extends Who { own?: Who }

/** Did a player lay it down? What the simulator placed, and whoever walks, is in no one world. */
export const laidDown = (p: PlacedObject): boolean => p.byAccount !== undefined && p.actor !== true;

/** Is this thing in the world `v` is in? One laid down before there was a list names an account: it is in the world of each of its characters. */
export function inHomeOf(doc: CellDoc, key: string, v: HomeView): boolean {
  const p = doc.placed[key];
  if (p === undefined || !laidDown(p)) return true;
  const home = doc.homes?.[key];
  return home !== undefined ? home === v.charId : p.byAccount === v.accountKey;
}

/** Did they lay it down? As a guest (`homesBy`), or in their own world. */
const laidBy = (doc: CellDoc, key: string, who: Who): boolean => {
  const guest = doc.homesBy?.[key];
  return guest !== undefined ? guest === who.charId : inHomeOf(doc, key, who);
};

/** Does `v` see it there? What is in the world they are in, what whoever's world it is laid down elsewhere as a guest, and what they laid down
 *  themselves, wherever they stand: a guest has no such home, and no way in but as somebody's guest, not always the same host's. It is one row
 *  still: whoever takes it first has it, in either world. Whoever has such a home is nobody's guest there (hostIn), so no two shelves mix. */
export const seenAtHome = (doc: CellDoc, key: string, v: HomeView): boolean =>
  inHomeOf(doc, key, v) || laidBy(doc, key, v) || (v.own !== undefined && laidBy(doc, key, v.own));

export function forgetHome(doc: CellDoc, key: string): void { delete doc.homes?.[key]; delete doc.homesBy?.[key]; }

const only = (doc: CellDoc, keep: (key: string, p: PlacedObject) => boolean): CellDoc => {
  const rows = Object.entries(doc.placed), kept = rows.filter(([k, p]) => keep(k, p));
  return kept.length === rows.length ? doc : { ...doc, placed: Object.fromEntries(kept) };
};

/** The room as `v` may see it: the same object when nothing in it is hidden. Before the size of a message is judged: of a
 *  crowded room it would cut their own things for the sake of others'. */
export const roomOf = (doc: CellDoc, v: HomeView): CellDoc => crowdedRoom(only(doc, (k) => seenAtHome(doc, k, v)), (v.own ?? v).accountKey);

/** The room for the simulator, or with the switch off again: every thing, but no more than a room could hold before. `accountKey`'s own
 *  first, then the oldest. More would cut the chests and the scripts' locals out of the message. */
export function crowdedRoom(doc: CellDoc, accountKey?: string): CellDoc {
  const rows = Object.entries(doc.placed);
  if (rows.length <= MAX_ROOM_ROWS) return doc;
  const things = rows.filter(([, p]) => laidDown(p));
  things.sort(([, a], [, b]) => Number(b.byAccount === accountKey) - Number(a.byAccount === accountKey) || a.netId - b.netId);
  const out = new Set(things.slice(Math.max(0, MAX_ROOM_ROWS - (rows.length - things.length))).map(([k]) => k));
  return only(doc, (k) => !out.has(k));
}

/** What the limit of a room counts for `v` (a guest's thing: in the host's world alone, where it was laid down); nobody (somebody who walks in, the simulator): without the players' things. */
export const roomCount = (doc: CellDoc, v: HomeView | undefined): number =>
  Object.entries(doc.placed).filter(([k, p]) => (v ? inHomeOf(doc, k, v) : !laidDown(p))).length;

/** What the second limit counts: all the things of one account in the room, whichever of its characters laid them down and in whose world, and
 *  what is nobody's. The record of a room is read and written whole, so one account has no more of it than it had of a whole room before. It is also
 *  why roomOf leaves none of a guest's own things out: they come first there, and with what is nobody's they are no more than a message holds. */
export const accountCount = (doc: CellDoc, accountKey: string): number =>
  Object.values(doc.placed).filter((p) => !laidDown(p) || p.byAccount === accountKey).length;
