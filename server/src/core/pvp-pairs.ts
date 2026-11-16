// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// ONE RULE FOR EVERY PLAYER-VS-PLAYER BLOW. The pvp plugin (onPlayerHit) decides relayed
// spells on the server; melee, arrows, thrown weapons, on-strike enchantments, summons and
// followers are resolved NATIVELY on the sim peer, which used to check only the world-wide
// rules.pvp switch. So the server asks the same plugin, per ordered pair of players in the
// world, "may A hurt B right now?" and pushes the answer to every peer as PvpPairs. The peer
// refuses any avatar->avatar damage whose pair is not listed. Default deny: a pair the peer
// has not been told about (an older server, a fresh peer) cannot hurt.
// Sent on every simPeer pass (2 s, a full table: a restarted or new peer is resynced by the
// next one), on a peer's hello, and at once when a duel or a flag changes.

/** The `name` the pvp plugin sees for these questions: it must not log a refusal per pair. */
export const PVP_POLICY_EVENT = 'policy';

/** {victimId: [attackerIds that may hurt them]}; victims nobody may hurt are left out. */
export type PvpPairsBody = { v: Record<string, number[]> };

/** `near` (OT3-509): the attackers worth asking about for a victim (those in view of them); absent =
 *  every id. Without it the table is every ordered pair in the world. */
export function pvpPairs(ids: readonly number[], allow: (attackerId: number, victimId: number) => boolean,
  near?: (victimId: number) => readonly number[]): PvpPairsBody {
  const v: Record<string, number[]> = {};
  for (const victim of ids) {
    for (const attacker of near ? near(victim) : ids) {
      if (attacker === victim || !allow(attacker, victim)) continue;
      (v[String(victim)] ??= []).push(attacker);
    }
  }
  return { v };
}
