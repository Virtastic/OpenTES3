// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 497: A RESPAWNING QUEST ACTOR'S DEATH PASSES.
// A character's `dead` fact lasts for good: right for a person, who stays dead in vanilla. The few
// peaceful quest actors that carry the Respawn flag (content-table.ts respawnQuestActors: the Maar Gan
// dremora, the Mount Kand atronachs, Din) fork like the others now, and vanilla stands them up again
// once the cell is loaded anew after fCorpseRespawnDelay. So does this: the death's due time is kept in
// the character's record, and the fact goes on the first pass after it with the character not there
// (a respawn is never seen happening). A fork's death is noted (server.ts forks.onDead), and the shared
// death of an actor a quest counts one by one (finding 985: the clan war's vampires).
import { log } from '../log';
import type { CellFacts, Fact } from './facts';

/** Vanilla's fCorpseRespawnDelay, in game hours. */
export const RESPAWN_DEAD_HOURS = 72;

export interface RespawnDue { cell: string; atH: number }

export interface RespawnDeadDeps {
  respawns(recordId: string): boolean;
  nowH(): number;
  online(): Iterable<{ charId: string; system?: boolean; bot?: boolean }>;
  facts(charId: string, cellKey: string): CellFacts | undefined;
  writeFacts(charIds: string[], cellKey: string, refKey: string, fact: Fact | undefined): boolean;
  near(charId: string, cellKey: string): boolean;
  due(charId: string): Record<string, RespawnDue> | undefined;
  setDue(charId: string, refKey: string, d: RespawnDue | undefined): void;
}

export class RespawnDead {
  constructor(private deps: RespawnDeadDeps) {}

  /** These characters' copy of the actor died in a fight of their own. */
  note(charIds: string[], cellKey: string, refKey: string, recordId: string | undefined): void {
    if (recordId !== undefined && this.deps.respawns(recordId)) this.due(charIds, cellKey, refKey);
  }

  /** Finding 985: these characters keep a Respawn-flagged actor dead for as long as vanilla would. */
  due(charIds: string[], cellKey: string, refKey: string): void {
    for (const c of charIds) this.deps.setDue(c, refKey, { cell: cellKey, atH: this.deps.nowH() + RESPAWN_DEAD_HOURS });
  }

  /** Finding 1180: a death that is not theirs (fork.ts `spared`): due at once, so it goes when they have left the place. */
  loan(charIds: string[], cellKey: string, refKey: string): void {
    for (const c of charIds) this.deps.setDue(c, refKey, { cell: cellKey, atH: this.deps.nowH() });
  }

  /** The 2 s pass. Returns how many stood up. */
  sweep(): number {
    let n = 0;
    const now = this.deps.nowH();
    for (const p of this.deps.online()) {
      if (p.system === true || p.bot === true) continue;
      for (const [refKey, d] of Object.entries(this.deps.due(p.charId) ?? {})) {
        const dead = this.deps.facts(p.charId, d.cell)?.[refKey]?.t === 'dead';
        if (dead && (now < d.atH || this.deps.near(p.charId, d.cell))) continue;
        this.deps.setDue(p.charId, refKey, undefined);
        if (!dead) continue; // a staff reset, or a quest's own fact since
        this.deps.writeFacts([p.charId], d.cell, refKey, undefined);
        log('info', 'phase.respawned', { charId: p.charId, cellKey: d.cell, refKey });
        n++;
      }
    }
    return n;
  }
}
