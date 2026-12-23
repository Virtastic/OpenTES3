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
import { without } from './layers';

/** Vanilla's fCorpseRespawnDelay, in game hours. */
export const RESPAWN_DEAD_HOURS = 72;

/** `was` (finding 1956): a lent death only: what the character's own quests had left on the actor (a thing given or taken, a place).
 *  `home` (finding 2230): the same for the cell he lives in, when he died in another: he is dead there as well (finding 1468). */
export interface RespawnDue { cell: string; atH: number; was?: Fact; home?: { cell: string; was: Fact } }

export interface RespawnDeadDeps {
  respawns(recordId: string): boolean;
  nowH(): number;
  online(): Iterable<{ charId: string; system?: boolean; bot?: boolean }>;
  facts(charId: string, cellKey: string): CellFacts | undefined;
  writeFacts(charIds: string[], cellKey: string, refKey: string, fact: Fact | undefined): boolean;
  near(charId: string, cellKey: string): boolean;
  due(charId: string): Record<string, RespawnDue> | undefined;
  setDue(charId: string, refKey: string, d: RespawnDue | undefined): void;
  homeOf?(refKey: string): string | undefined;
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

  /** Finding 1180: a death that is not theirs (fork.ts `spared`): due at once, so it goes when they have left the place.
   *  Finding 1956: called BEFORE the `dead` fact is written, which ends every layer below it: what lay there comes back with him. */
  loan(charIds: string[], cellKey: string, refKey: string): void {
    for (const c of charIds) {
      const now = this.deps.facts(c, cellKey)?.[refKey], due = this.deps.due(c)?.[refKey];
      const was = now?.t === 'dead' ? due?.was : without(now, 'forked');
      const home = now?.t === 'dead' ? due?.home : this.atHome(c, cellKey, refKey, due !== undefined);
      this.deps.setDue(c, refKey, { cell: cellKey, atH: this.deps.nowH(), ...(was ? { was } : {}), ...(home ? { home } : {}) });
    }
  }

  /** What lies on him at home, his own earlier death too (`passing`: one that would have ended by itself does not come back for good). */
  private atHome(charId: string, cellKey: string, refKey: string, passing: boolean): RespawnDue['home'] {
    const cell = this.deps.homeOf?.(refKey);
    if (cell === undefined || cell === cellKey) return undefined;
    const was = without(this.deps.facts(charId, cell)?.[refKey], 'forked');
    return was && !(was.t === 'dead' && passing) ? { cell, was } : undefined;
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
        this.deps.writeFacts([p.charId], d.cell, refKey, d.was);
        if (d.home && this.deps.facts(p.charId, d.home.cell)?.[refKey] === undefined) this.deps.writeFacts([p.charId], d.home.cell, refKey, d.home.was); // finding 2230
        log('info', 'phase.respawned', { charId: p.charId, cellKey: d.cell, refKey });
        n++;
      }
    }
    return n;
  }
}
