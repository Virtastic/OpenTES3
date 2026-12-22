// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 982: WHICH VAMPIRE CLAN HAS CAST A CHARACTER OUT. Whoever kills one of the clan's cattle after
// earning the right to feed on them "will be attacked on sight": Vampire_<Clan> sets Fight 100 while that
// journal stands at the stage below. The script reads the player's own journal, which the sim peer's
// player has not, and there the clan spares every avatar with its Specials (OT3-1454, clanlair.hpp). So
// the peer is told with AvatarCalms, under the clan's script id (server.ts pushCalms).
const CAST_OUT: Readonly<Record<string, readonly [stage: number, script: string]>> = {
  va_vamphunter: [110, 'vampire_aundae'],
  va_vampcountess: [70, 'vampire_berne'],
  va_vampamulet: [50, 'vampire_quarra'],
};

/** Script ids of the clans whose vampires attack the character with this (lower-case) journal. */
export function clansAgainst(journal: Readonly<Record<string, number>>): string[] {
  return Object.entries(CAST_OUT).filter(([quest, [stage]]) => journal[quest] === stage).map(([, [, script]]) => script);
}
