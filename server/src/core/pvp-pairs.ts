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

/** OT3-525: the last table pushed, kept so a cell change re-asks the plugin only about the pairs
 *  the mover is in. A pair's visibility (the 3x3) and the plugin's answer both read positions,
 *  and only the mover's changed: every other pair is what the last full table said, exactly what
 *  the peer already holds. The full table (`full`) is still rebuilt on the 2 s peer pass, a peer's
 *  hello and every duel / flag / busy edge, so an answer that moved for any other reason (a duel
 *  window closing, a downed timer) is as current as before -- only no longer ALSO re-derived for
 *  the whole world on every hop (~35,000 plugin calls per hop at 500 players, gate 08). */
export class PvpPairsTable {
  /** victim -> attackers who may hurt them; attacker -> victims they may hurt (the reverse). */
  private byVictim = new Map<number, Set<number>>();
  private byAttacker = new Map<number, Set<number>>();
  /** Plugin calls made since construction (tests, the bench). */
  asked = 0;

  private add(attacker: number, victim: number): void {
    let a = this.byVictim.get(victim);
    if (!a) this.byVictim.set(victim, (a = new Set()));
    a.add(attacker);
    let v = this.byAttacker.get(attacker);
    if (!v) this.byAttacker.set(attacker, (v = new Set()));
    v.add(victim);
  }

  /** Drops every pair `id` is in, either way. */
  forget(id: number): void {
    for (const a of this.byVictim.get(id) ?? []) this.byAttacker.get(a)?.delete(id);
    for (const v of this.byAttacker.get(id) ?? []) this.byVictim.get(v)?.delete(id);
    this.byVictim.delete(id);
    this.byAttacker.delete(id);
  }

  /** The whole table, as pvpPairs builds it (and kept). */
  full(ids: readonly number[], allow: (attackerId: number, victimId: number) => boolean,
    near: (victimId: number) => readonly number[]): PvpPairsBody {
    this.byVictim.clear();
    this.byAttacker.clear();
    const body = pvpPairs(ids, (a, v) => { this.asked++; return allow(a, v); }, near);
    for (const [victim, attackers] of Object.entries(body.v)) for (const a of attackers) this.add(a, Number(victim));
    return body;
  }

  /** `mover` changed cell: its pairs are re-asked against who is in view of it now (`near` is
   *  symmetric: the 3x3), every other pair kept. `live` filters out anyone who left the world
   *  since the last full table. Returns the table to push. */
  moved(mover: number, allow: (attackerId: number, victimId: number) => boolean,
    near: (victimId: number) => readonly number[], live: (id: number) => boolean): PvpPairsBody {
    this.forget(mover);
    for (const q of near(mover)) {
      if (q === mover) continue;
      this.asked++;
      if (allow(q, mover)) this.add(q, mover);
      this.asked++;
      if (allow(mover, q)) this.add(mover, q);
    }
    const v: Record<string, number[]> = {};
    for (const [victim, attackers] of this.byVictim) {
      if (!live(victim)) continue;
      const list: number[] = [];
      for (const a of attackers) if (live(a)) list.push(a);
      if (list.length) v[String(victim)] = list;
    }
    return { v };
  }
}
