// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-650 (OT3-424): FACTION CHAT CHANNELS, one per in-game guild or faction. Nobody joins a
// channel: membership is the character's own faction standing as the server holds it
// (PlayerDoc.factions, written by FactionUpdate, quests.ts), read at every send and every
// delivery. So a character expelled from the Fighters Guild stops hearing and speaking on
// its channel with the very update that expels them, and one who joins hears it at once.
// The rank shown beside a speaker is the same capped rank the nameplate title shows
// (titles.ts): a rank the server has not verified (factionsUnverified) is not advertised.
//
// Each player is told which channels they have (FactionChannels{channels=[{id, rank}]}) when
// that set changes, from the 2 s tick, like PlayerTitles. The client names the faction and the
// rank from its own game data (core.factions), so no ESM text travels.

import type { Player, Roster } from './players';
import type { PlayerDoc } from '../persist/playerstore';

export interface FactionStanding { id: string; rank: number }

/** The chat_history scope of a faction's channel (ids are compared without regard to case). */
export const factionScope = (id: string): string => `faction:${id.toLowerCase()}`;

/** The character's standing in `factionId` (any case) when it is a member: rank >= 1 after the
 *  unverified cap, and not expelled. The returned id is the doc's own spelling. */
export function factionStanding(factions: PlayerDoc['factions'], unverified: PlayerDoc['factionsUnverified'],
  factionId: string): FactionStanding | undefined {
  if (!factions || factionId === '') return undefined;
  const want = factionId.toLowerCase();
  for (const id of Object.keys(factions)) {
    if (id.toLowerCase() !== want) continue;
    const f = factions[id]!;
    const cap = unverified?.[id];
    const r = cap !== undefined ? Math.min(f.rank, cap) : f.rank;
    if (f.expelled === true || !Number.isFinite(r) || r < 1) return undefined;
    return { id, rank: Math.floor(r) };
  }
  return undefined;
}

/** Every channel the character may use, sorted by id. */
export function factionChannelsOf(factions: PlayerDoc['factions'], unverified: PlayerDoc['factionsUnverified']): FactionStanding[] {
  const out: FactionStanding[] = [];
  for (const id of Object.keys(factions ?? {}).sort()) {
    const s = factionStanding(factions, unverified, id);
    if (s) out.push(s);
  }
  return out;
}

export class FactionChannels {
  private readonly sent = new WeakMap<Player, string>(); // a rejoin is a new Player: told again

  constructor(private readonly d: {
    roster: Roster;
    factionsOf(p: Player): PlayerDoc['factions'];
    unverifiedOf?(p: Player): PlayerDoc['factionsUnverified'];
  }) {}

  channelsOf(p: Player): FactionStanding[] {
    return factionChannelsOf(this.d.factionsOf(p), this.d.unverifiedOf?.(p));
  }

  standing(p: Player, factionId: string): FactionStanding | undefined {
    return factionStanding(this.d.factionsOf(p), this.d.unverifiedOf?.(p), factionId);
  }

  /** Called from the 2 s tick: tells each human whose set of channels changed. */
  tick(): number {
    let n = 0;
    for (const p of this.d.roster.inWorld()) {
      if (p.system || p.bot) continue;
      const list = this.channelsOf(p);
      const sig = list.map((c) => `${c.id}\u0000${c.rank}`).join('\u0001');
      if (this.sent.get(p) === sig) continue;
      this.sent.set(p, sig);
      p.peer.sendEvent('FactionChannels', { channels: list as unknown as never });
      n++;
    }
    return n;
  }
}
