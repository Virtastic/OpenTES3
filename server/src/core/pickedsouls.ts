// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-961: A PICKED-UP GEM KEEPS ITS SOUL ON THE SERVER'S RECORD.
// While the peer reports a player's avatar, the client's own item states are merged per field
// (playerstate.ts handlePlayerInventory) and its souls are never taken: the peer fills gems,
// because the kill a soul trap resolves on happens there. But a soul also arrives another way:
// a filled gem dropped into the world carries its soul in the placement (worldstate.ts spawn,
// economy fix 3), and the player who picks it up holds a filled gem on the engine. The server
// knows that soul -- it handed the placement out -- yet the picker's next declaration lost it:
// the record, the avatar, a later trade and the relog all saw an empty gem. So the take notes
// the soul here, and the declaration that first shows a gem of that record holding exactly
// that soul (where the record had none at that stack) takes it, once.
//
// Finding 2768: A PACK THAT WAS TOLD IS THE LAST WORD, and so is a soul on its way out. The record holds the picked-up thing's state from
// the pickup on (a placed one) or from its report on (one of the game's files), so the note is only for a pack that was under way meanwhile.
// It was good for two minutes, whatever became of the gem.
import type { Player } from './players';
import { forgetParkedSoul, parkedStates } from './leftstates';

export const PICKED_SOUL_MS = 120_000; // a declaration follows a take within seconds
const MAX_PICKED = 16;

/** A take of a placed object whose state names a soul. `laid`: the record holds it from the take on. */
export function notePickedSoul(p: Player, recordId: string, soul: string, now = Date.now(), laid = false): void {
  const list = (p.pickedSouls ??= []).filter((e) => now - e.at <= PICKED_SOUL_MS);
  list.push({ id: recordId.toLowerCase(), soul: soul.toLowerCase(), at: now, ...(laid ? { laid } : {}) });
  p.pickedSouls = list.slice(-MAX_PICKED);
}

/** True (and the credit spent) when this player picked up a `recordId` holding `soul` lately.
 *  OT3-3843: ONE SOUL, ONE MEMORY OF IT. A soul the record had from the take on (`laid`) counts here only once it has left the record: with a pack
 *  that did not have it (`away`; it is remembered with the states that left as well, leftstates.ts, and goes there too), or `held` none otherwise.
 *  `back`: which of the parked states are in the pack again already. */
export function takePickedSoul(p: Player, recordId: string, soul: string, now = Date.now(), held = false, back?: ReadonlySet<number>): boolean {
  const list = p.pickedSouls;
  if (!list || list.length === 0) return false;
  const rid = recordId.toLowerCase(), sl = soul.toLowerCase();
  const good = (e: (typeof list)[number]): boolean => e.id === rid && e.soul === sl && now - e.at <= PICKED_SOUL_MS;
  let i = list.findIndex((e) => good(e) && e.away === true);
  if (i < 0) i = list.findIndex((e) => good(e) && !(e.laid && held));
  if (i < 0) return false;
  if (list.splice(i, 1)[0]!.away) {
    const at = parkedStates(p.charId, rid, now).findIndex((st, i) => st.soul?.toLowerCase() === sl && !back?.has(i));
    if (at >= 0) forgetParkedSoul(p.charId, rid, at, now);
  }
  return true;
}
/** OT3-3843: a pack without them took these states off the record: a soul noted here is one of those now. */
export function pickedSoulsAway(p: Player, recordId: string, gone: readonly { soul?: string; n?: number }[]): void {
  for (const st of gone) for (let n = st.soul ? Math.max(1, st.n ?? 1) : 0; n > 0; n--) {
    const e = p.pickedSouls?.find((x) => x.laid && !x.away && x.id === recordId.toLowerCase() && x.soul === st.soul!.toLowerCase());
    if (e) e.away = true;
  }
}
/** OT3-3843: one of the states that left is back in the pack, or went on into the world or a chest, with its soul: the note of it is spent. */
export function pickedSoulBack(p: Player, recordId: string, st: { soul?: string; n?: number }): void {
  for (let n = st.soul ? Math.max(1, st.n ?? 1) : 0; n > 0; n--) {
    const i = (p.pickedSouls ?? []).findIndex((e) => e.away === true && e.id === recordId.toLowerCase() && e.soul === st.soul!.toLowerCase());
    if (i >= 0) p.pickedSouls!.splice(i, 1);
  }
}

/** A pack has been told (its own open pickups are settled): only what it does not show yet is still to come. Not a soul that the record had from
 *  the take on and still has behind this pack (`kept`): the gem is filled, and a second one that shows up later is not. */
export function pickedSoulsTold(p: Player, kept: (recordId: string, soul: string) => boolean): void {
  if (!p.pickedSouls?.length) return;
  const open = new Set((p.openTakes ?? []).map((t) => t.id.toLowerCase()));
  p.pickedSouls = p.pickedSouls.filter((e) => open.has(e.id) && !(e.laid && kept(e.id, e.soul)));
}
/** These states leave the pack: the notes of their souls with them (not of one that had left it before: `away`). */
export function pickedSoulsLeft(p: Player, recordId: string, gone: readonly { soul?: string; n?: number }[]): void {
  for (const st of gone) for (let n = st.soul ? Math.max(1, st.n ?? 1) : 0; n > 0; n--) {
    const i = (p.pickedSouls ?? []).findIndex((e) => !e.away && e.id === recordId.toLowerCase() && e.soul === st.soul!.toLowerCase());
    if (i >= 0) p.pickedSouls!.splice(i, 1);
  }
}
