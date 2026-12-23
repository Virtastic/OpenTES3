// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2201: THE LEADER CAME IN AND THE DEAD MAN STOOD UP. A party that stands together sees its leader's world
// (partyphase.ts). Whoever is through the door first may have killed somebody there in a private fight (fork.ts) before the leader's
// page has loaded the room. For the leader he lives, so he rose before the killer's eyes, and the body was gone while it was being
// searched. So the leader is lent that death (respawndead.ts `loan`, finding 1180): dead for as long as they stay, alive for them
// afterwards. Not when their own quest still asks for it: then he has to stand there.
import { cellsVisible } from '../core/movement';
import type { Player } from '../core/players';

/** As long as a body waits to be searched elsewhere (finding 1802). */
export const FRESH_MS = 120_000;
const MAX = 512;

export interface RecentKill { charId: string; cellKey: string; refKey: string; recordId?: string | undefined; at: number; party: number }

export interface RecentKillsDeps {
  /** The character's player, if in the world. */
  online(charId: string): Player | undefined;
  /** The party they are in. */
  partyOf(charId: string): number | undefined;
  /** The one whose world this player's party sees, if in the world and not themselves. */
  leaderOf(p: Player): Player | undefined;
  /** Does the leader's world have the actor standing at its own place? */
  stands(leader: Player, k: RecentKill): boolean;
  /** Is the killer's `dead` fact still there? */
  dead(k: RecentKill): boolean;
  wants(leader: Player, k: RecentKill): boolean;
  lend(leader: Player, k: RecentKill): void;
}

export class RecentKills {
  private kills: RecentKill[] = [];
  constructor(private deps: RecentKillsDeps) {}

  note(charIds: readonly string[], cellKey: string, refKey: string, recordId: string | undefined): void {
    const at = Date.now();
    for (const charId of charIds) {
      const party = this.deps.partyOf(charId); // alone, or in another party then: the leader's world is the leader's, as ever
      const killer = this.deps.online(charId), leader = killer && this.deps.leaderOf(killer);
      // The leader is there: whoever stands by has been lent it already, or this is a fight that came along into the leader's world (finding 1480).
      if (leader && cellsVisible(leader.cellKey, cellKey)) continue;
      if (party !== undefined) this.kills.push({ charId, cellKey, refKey, recordId, at, party });
    }
    if (this.kills.length > MAX) this.kills.splice(0, this.kills.length - MAX);
  }

  /** Before anybody's world becomes the leader's. */
  lend(): void {
    if (this.kills.length === 0) return;
    const now = Date.now();
    this.kills = this.kills.filter((k) => now - k.at <= FRESH_MS);
    for (const k of this.kills) {
      const killer = this.deps.online(k.charId);
      if (!killer || this.deps.partyOf(k.charId) !== k.party || !cellsVisible(killer.cellKey, k.cellKey)) continue;
      const leader = this.deps.leaderOf(killer);
      if (!leader || leader.charId === k.charId || !cellsVisible(leader.cellKey, k.cellKey) || !cellsVisible(leader.cellKey, killer.cellKey)) continue;
      if (this.deps.dead(k) && this.deps.stands(leader, k) && !this.deps.wants(leader, k)) this.deps.lend(leader, k);
    }
  }

  /** Tests: everything noted so far is `ms` older. */
  age(ms: number): void { for (const k of this.kills) k.at -= ms; }
}
