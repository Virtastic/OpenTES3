// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 692: THE TWO PLACES A CHARACTER IS SENT INTO ONCE.
//
// Tribunal's Clockwork City and Hircine's hunting ground in the Mortrag Glacier have no door from
// outside. One script puts the character there, once: Almalexia's SothaSilTeleport (her line asks
// TR_SothaSil 10 and sets 20) and wildhuntStartScript (or a werewolf's dream, BM_WildHunt 25). The
// single-player game never needs a second trip, because dying there loads a save, and it turns
// teleporting off inside (TribunalMain, BloodmoonMain). Here a dead player respawns, so until the
// quest is done they come back at the place's own arrival spot, and /stuck and a party teleport do
// not take them out. Once it is done (100: the Mazed Band, the way out of the glacier) and for a
// visitor who was never sent, everything is as anywhere else.
//
// Lord Dregas Volar's Magas Volar is the third such place and is NOT listed: he stands beside its
// arrival spot, so coming back there would only be killed again.

export interface QuestPoint { cellKey: string; x: number; y: number; z: number }
export interface QuestPlace { prefix: string; quest: string; from: number; done: number; entry: QuestPoint }

export const QUEST_PLACES: readonly QuestPlace[] = [
  { prefix: 'sotha sil, ', quest: 'tr_sothasil', from: 20, done: 100,
    entry: { cellKey: 'Sotha Sil, Outer Flooded Halls', x: -50, y: -124, z: -37 } },
  { prefix: 'solstheim, mortrag glacier: ', quest: 'bm_wildhunt', from: 20, done: 100,
    entry: { cellKey: 'Solstheim, Mortrag Glacier: Entry', x: -11.328, y: -134.609, z: -107.016 } },
];

/** Where a character standing (or dead) in `cellKey` belongs, when it is one of these places and
 *  their own journal says they were sent there and are not done; undefined everywhere else. */
export function questPlaceEntry(cellKey: string | undefined, journal: Record<string, number> | undefined): QuestPoint | undefined {
  if (cellKey === undefined || !journal) return undefined;
  const cell = cellKey.toLowerCase();
  const place = QUEST_PLACES.find((q) => cell.startsWith(q.prefix));
  if (!place) return undefined;
  let at = 0;
  for (const [q, i] of Object.entries(journal)) if (q.toLowerCase() === place.quest && i > at) at = i;
  return at >= place.from && at < place.done ? { ...place.entry } : undefined;
}

/** OT3-1063 finding 814: these two and Magas Volar: only a script leads in, and no door leads out. */
const SEALED: readonly string[] = [...QUEST_PLACES.map((q) => q.prefix), 'magas volar'];
const sealedIn = (cellKey: string | undefined): string | undefined => {
  const cell = cellKey?.toLowerCase();
  return cell === undefined ? undefined : SEALED.find((p) => cell.startsWith(p));
};

/** The move takes the player into one of them. Whoever follows the player stays where they stand, as in the
 *  original: an escort brought along could die in there, or be out of reach for good. */
export function entersSealedPlace(from: string | undefined, to: string): boolean {
  const place = sealedIn(to);
  return place !== undefined && sealedIn(from) !== place;
}
