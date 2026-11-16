// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-99: the faction title behind a nameplate. Every player's highest faction rank (not
// expelled) is pushed to every client as PlayerTitles [{id, faction, rank}]; the client turns
// (faction, rank) into the rank NAME from its own game data (core.factions), so the server needs
// no copy of the ESM. Sent only when the set changed, and once to a player who has not had it.
// Only a faction id and a rank number leave the server: the name on the plate is the one the
// client already shows for that player.
//
// OT3-504 (presence #4): the same rows carry a player's LEVEL and a FRIEND cue, per recipient.
// Who may see a level is [presence] plateLevel: "party" (default; your party members), "friends"
// (party and friends) or "all". The friend cue ([presence] friendCue, default on) marks a row
// `friend: true` only in the frame sent to that friend. So the rows differ per recipient: each
// recipient's signature is the shared part (titles, and levels when "all") plus its own
// visible-level ids and friend ids, and it is re-sent only when that changed.

import type { Player, Roster } from './players';
import type { PlayerDoc } from '../persist/playerstore';

export interface TitleRow { id: number; faction?: string; rank?: number; level?: number; friend?: true }
export type PlateLevel = 'party' | 'friends' | 'all';

/** The highest non-expelled rank in a doc's factions, or undefined. Ties go to the faction id order. */
// OT3-278: `unverified` (PlayerDoc.factionsUnverified) caps a faction at its last VERIFIED rank:
// a rank the server would not accept under [limits] factionCheck = "enforce" is not broadcast.
export function topFaction(factions: PlayerDoc['factions'], unverified?: PlayerDoc['factionsUnverified']): { faction: string; rank: number } | undefined {
  let best: { faction: string; rank: number } | undefined;
  for (const id of Object.keys(factions ?? {}).sort()) {
    const f = factions![id]!;
    const cap = unverified?.[id];
    const r = cap !== undefined ? Math.min(f.rank, cap) : f.rank;
    if (f.expelled === true || !Number.isFinite(r) || r < 1) continue; // 1-based: 0 is "not a member"
    if (!best || r > best.rank) best = { faction: id, rank: Math.floor(r) };
  }
  return best;
}

export class Titles {
  private readonly sent = new Map<number, string>(); // playerId -> signature last sent

  constructor(private readonly d: {
    roster: Roster;
    factionsOf(p: Player): PlayerDoc['factions'];
    unverifiedOf?(p: Player): PlayerDoc['factionsUnverified'];
    /** OT3-504: the character's level (PlayerDoc.stats.level). Absent = no levels on plates. */
    levelOf?(p: Player): number | undefined;
    plateLevel?: PlateLevel;
    friendCue?: boolean;
    /** Account keys of the recipient's party (including itself), asked once per recipient per tick. */
    partyOf?(account: string): ReadonlySet<string> | undefined;
    /** Account keys of the recipient's friends, asked once per recipient per tick. */
    friendsOf?(account: string): ReadonlySet<string> | undefined;
  }) {}

  /** Called from the 2 s tick. */
  tick(): void {
    const humans = this.d.roster.inWorld().filter((p) => !p.system);
    const mode: PlateLevel = this.d.plateLevel ?? 'party';
    const friendCue = this.d.friendCue !== false && this.d.friendsOf !== undefined;
    const levels = new Map<number, number>();
    if (this.d.levelOf) {
      for (const p of humans) {
        const l = this.d.levelOf(p);
        if (typeof l === 'number' && Number.isFinite(l) && l >= 1) levels.set(p.id, Math.floor(l));
      }
    }
    const tops = new Map<number, { faction: string; rank: number }>();
    for (const p of humans) {
      const top = topFaction(this.d.factionsOf(p), this.d.unverifiedOf?.(p));
      if (top) tops.set(p.id, top);
    }
    const byAccount = new Map<string, Player[]>();
    for (const p of humans) {
      const k = p.accountKey;
      if (typeof k === 'string') (byAccount.get(k) ?? byAccount.set(k, []).get(k)!).push(p);
    }
    // The part every recipient shares.
    const baseRows: TitleRow[] = [];
    for (const p of humans) {
      const top = tops.get(p.id);
      const lvl = mode === 'all' ? levels.get(p.id) : undefined;
      if (top || lvl !== undefined) baseRows.push({ id: p.id, ...top, ...(lvl !== undefined ? { level: lvl } : {}) });
    }
    const baseSig = JSON.stringify(baseRows);
    const idsOf = (accounts: ReadonlySet<string> | undefined, self: Player, into: Set<number>): void => {
      if (!accounts) return;
      for (const a of accounts) for (const q of byAccount.get(a) ?? []) if (q.id !== self.id) into.add(q.id);
    };
    const live = new Set<number>();
    for (const p of humans) {
      live.add(p.id);
      const levelIds = new Set<number>();
      const friendIds = new Set<number>();
      const acct = p.accountKey;
      if (typeof acct === 'string' && (levels.size > 0 || friendCue)) {
        let friends: ReadonlySet<string> | undefined;
        if (mode !== 'all' && levels.size > 0) {
          idsOf(this.d.partyOf?.(acct), p, levelIds);
          if (mode === 'friends') idsOf((friends = this.d.friendsOf?.(acct)), p, levelIds);
        }
        if (friendCue) idsOf(friends ?? this.d.friendsOf?.(acct), p, friendIds);
      }
      for (const id of levelIds) if (!levels.has(id)) levelIds.delete(id);
      const extra = levelIds.size + friendIds.size === 0 ? ''
        : '|L' + [...levelIds].sort((a, b) => a - b).map((id) => `${id}:${levels.get(id)}`).join(',')
          + '|F' + [...friendIds].sort((a, b) => a - b).join(',');
      const sig = baseSig + extra;
      if (this.sent.get(p.id) === sig) continue;
      this.sent.set(p.id, sig);
      let rows = baseRows;
      if (extra !== '') {
        rows = [];
        for (const h of humans) {
          const top = tops.get(h.id);
          const lvl = mode === 'all' || levelIds.has(h.id) ? levels.get(h.id) : undefined;
          const friend = friendIds.has(h.id);
          if (!top && lvl === undefined && !friend) continue;
          const row: TitleRow = { id: h.id, ...top };
          if (lvl !== undefined) row.level = lvl;
          if (friend) row.friend = true;
          rows.push(row);
        }
      }
      p.peer.sendEvent('PlayerTitles', { titles: rows as unknown as never });
    }
    for (const id of this.sent.keys()) if (!live.has(id)) this.sent.delete(id);
  }
}
