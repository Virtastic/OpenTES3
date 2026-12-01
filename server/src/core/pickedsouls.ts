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
import type { Player } from './players';

export const PICKED_SOUL_MS = 120_000; // a declaration follows a take within seconds
const MAX_PICKED = 16;

/** A take of a placed object whose state names a soul. */
export function notePickedSoul(p: Player, recordId: string, soul: string, now = Date.now()): void {
  const list = (p.pickedSouls ??= []).filter((e) => now - e.at <= PICKED_SOUL_MS);
  list.push({ id: recordId.toLowerCase(), soul: soul.toLowerCase(), at: now });
  p.pickedSouls = list.slice(-MAX_PICKED);
}

/** True (and the credit spent) when this player picked up a `recordId` holding `soul` lately. */
export function takePickedSoul(p: Player, recordId: string, soul: string, now = Date.now()): boolean {
  const list = p.pickedSouls;
  if (!list || list.length === 0) return false;
  const rid = recordId.toLowerCase(), sl = soul.toLowerCase();
  const i = list.findIndex((e) => e.id === rid && e.soul === sl && now - e.at <= PICKED_SOUL_MS);
  if (i < 0) return false;
  list.splice(i, 1);
  return true;
}
