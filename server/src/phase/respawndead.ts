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

/** A shared story death's, in game hours (worldstate.ts UNIQUE_RESET_HOURS). */
export const LENT_UNTIL_HOURS = 2;

/** Findings 2212 and 2742: whether a character's quest cannot go on while Krish is dead. `one` and `two` are BM_FrostGiant1 and 2.
 *  On the human's way he opens the castle. A werewolf has to kill him, and `krishScript` counts that at 50 exactly: whoever had him dead before Dulk
 *  spoke (50), or was not there yet as a friend killed him, stays at eight deaths of nine and never comes to 70. A troll adds one to both counts,
 *  Krish to `krishCount` alone, so while that is not the larger one his death was never counted. With the human's way at 75 or more the script never
 *  counts him at all: then he is not called back for it. */
export function krishNeeded(one: number, two: number, krishCount: number, trollsDead: number): boolean {
  if (two >= 10) return one < 75 && two < 70 && krishCount <= trollsDead;
  return one >= 30 && one < 90;
}

/** `was` (finding 1956): a lent death only: what the character's own quests had left on the actor (a thing given or taken, a place).
 *  `home` (finding 2230): the same for the cell he lives in, when he died in another: he is dead there as well (finding 1468).
 *  `also` (finding 2230): cells of earlier such deaths that had not ended yet when he died again in this one. They all end together.
 *  `until` (finding 2450): a lent death that ends at `atH`, whether they are there or not: their quest has him speak.
 *  `need` (finding 2742): it is their own, and ends only if their quest still needs him by then: a page's count can come after the death. */
export interface RespawnDue extends DeadAt { atH: number; home?: { cell: string; was: Fact }; also?: DeadAt[]; until?: true; need?: true }
interface DeadAt { cell: string; was?: Fact }

export interface RespawnDeadDeps {
  respawns(recordId: string): boolean;
  nowH(): number;
  online(): Iterable<{ charId: string; system?: boolean; bot?: boolean }>;
  facts(charId: string, cellKey: string): CellFacts | undefined;
  writeFacts(charIds: string[], cellKey: string, refKey: string, fact: Fact | undefined): boolean;
  near(charId: string, cellKey: string): boolean;
  due(charId: string): Record<string, RespawnDue> | undefined;
  setDue(charId: string, refKey: string, d: RespawnDue | undefined): void;
  /** Findings 2212, 2696 (comeback.ts): the dead this character's quests cannot go on without, the cells they have each dead in (the home first), after how
   *  many hours they stand again, and what lies on them at home then. `still` (finding 2742): only if they are needed by then as well. */
  needed?(charId: string): { refKey: string; cells: string[]; hours: number; was?: Fact; still?: true }[];
  /** ... and he stands again. */
  backFor?(charId: string, home: string, refKey: string): void;
  /** A passing death that is no such comeback has ended (finding 2516): its body on their record goes. */
  risen?(charId: string, refKey: string): void;
  homeOf?(refKey: string): string | undefined;
}

export class RespawnDead {
  constructor(private deps: RespawnDeadDeps) {}

  /** These characters' copy of the actor died in a fight of their own. */
  note(charIds: string[], cellKey: string, refKey: string, recordId: string | undefined): void {
    if (recordId !== undefined && this.deps.respawns(recordId)) this.due(charIds, cellKey, refKey);
    else this.own(charIds, cellKey, refKey);
  }

  /** Finding 985: these characters keep a Respawn-flagged actor dead for as long as vanilla would. */
  due(charIds: string[], cellKey: string, refKey: string): void {
    for (const c of charIds) {
      const r = this.running(c, refKey);
      this.put(c, refKey, [{ cell: cellKey }, ...this.others(r, cellKey)], this.deps.nowH() + RESPAWN_DEAD_HOURS, r?.home);
    }
  }

  /** Finding 1180: a death that is not theirs (fork.ts `spared`): due at once, so it goes when they have left the place.
   *  Finding 1956: called BEFORE the `dead` fact is written, which ends every layer below it: what lay there comes back with him. */
  loan(charIds: string[], cellKey: string, refKey: string, until = false): void {
    for (const c of charIds) {
      const now = this.deps.facts(c, cellKey)?.[refKey], r = this.running(c, refKey), passing = this.deps.due(c)?.[refKey] !== undefined;
      const was = now?.t === 'dead' ? r?.cells.find((x) => x.cell === cellKey)?.was : without(now, 'forked');
      const home = r ? r.home : now?.t === 'dead' ? undefined : this.atHome(c, cellKey, refKey, passing);
      this.put(c, refKey, [{ cell: cellKey, ...(was ? { was } : {}) }, ...this.others(r, cellKey)], Math.max(this.deps.nowH() + (until ? LENT_UNTIL_HOURS : 0), r?.atH ?? 0), home, until || r?.until);
    }
  }

  /** Finding 2230: a death of their own, for good, while a lent one runs elsewhere: when that ends, he stays dead at home. */
  own(charIds: string[], cellKey: string, refKey: string): void {
    for (const c of charIds) {
      const r = this.running(c, refKey), cell = this.deps.homeOf?.(refKey);
      if (r) this.put(c, refKey, this.others(r, cellKey).map((x) => (x.cell === cell ? { cell } : x)), r.atH, cell === undefined ? undefined : { cell, was: { t: 'dead' } }, r.until);
    }
  }

  /** The passing deaths of him that this character still sees. */
  private running(charId: string, refKey: string): (RespawnDue & { cells: DeadAt[] }) | undefined {
    const d = this.deps.due(charId)?.[refKey];
    const cells = d ? [{ cell: d.cell, ...(d.was ? { was: d.was } : {}) }, ...(d.also ?? [])].filter((x) => this.deps.facts(charId, x.cell)?.[refKey]?.t === 'dead') : [];
    return d && cells.length > 0 ? { ...d, cells } : undefined;
  }
  private others(r: { cells: DeadAt[] } | undefined, cellKey: string): DeadAt[] { return r?.cells.filter((x) => x.cell !== cellKey) ?? []; }
  private put(charId: string, refKey: string, [first, ...also]: DeadAt[], atH: number, home: RespawnDue['home'], until?: boolean, need?: boolean): void {
    this.deps.setDue(charId, refKey, first && { ...first, atH, ...(home ? { home } : {}), ...(also.length > 0 ? { also } : {}), ...(until ? { until: true as const } : {}), ...(need ? { need: true as const } : {}) });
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
      const needed = this.deps.needed?.(p.charId) ?? []; // whoever killed them, and whenever
      for (const him of needed) {
        if (this.running(p.charId, him.refKey)) continue;
        this.put(p.charId, him.refKey, him.cells.map((cell, i) => ({ cell, ...(i === 0 && him.was ? { was: him.was } : {}) })), now + him.hours, undefined, true, him.still);
        log('info', 'phase.needed_dead', { charId: p.charId, cells: him.cells, refKey: him.refKey });
      }
      for (const [refKey, d] of Object.entries(this.deps.due(p.charId) ?? {})) {
        const cells = this.running(p.charId, refKey)?.cells ?? []; // none: a staff reset, or a quest's own fact since
        if (cells.length > 0 && (now < d.atH || (d.until !== true && cells.some((x) => this.deps.near(p.charId, x.cell))))) continue;
        this.deps.setDue(p.charId, refKey, undefined);
        if (cells.length === 0 || (d.need === true && !needed.some((x) => x.refKey === refKey))) continue;
        for (const x of cells) this.deps.writeFacts([p.charId], x.cell, refKey, x.was);
        if (d.home && this.deps.facts(p.charId, d.home.cell)?.[refKey] === undefined) this.deps.writeFacts([p.charId], d.home.cell, refKey, d.home.was); // finding 2230
        log('info', 'phase.respawned', { charId: p.charId, cellKey: d.cell, refKey });
        const him = needed.find((x) => x.refKey === refKey);
        if (him) this.deps.backFor?.(p.charId, him.cells[0]!, refKey); else this.deps.risen?.(p.charId, refKey);
        n++;
      }
    }
    return n;
  }
}
