// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-267: THE PER-VIEWER ACTOR STREAM. A viewer never receives a puppet for an actor absent
// from their phase.
//
// The peer simulates every active phase of a cell side by side (peertags.ts); each ref that
// differs between phases is tagged with the phase keys it is present in, untagged refs are in
// every phase. What the server sends the peer in WorldCellState.phaseRefs is recorded here per
// cell, and answers the one predicate every phase-aware relay asks:
//
//   present(cell, ref, viewerKey) = ref untagged in that cell, or viewerKey ('base' when the
//                                   viewer has no facts there) is in the ref's tag list.
//
// TAG-SET IDS. The pose stream is not decoded per entry (20 Hz, #271), so the peer splits a
// cell's ActorMoveBatch by tag set and names the set in the batch header (PROTOCOL.md
// "Phase-tagged actor batches"). The id is assigned HERE, sent to the peer as ActorPhaseSets
// right after the cell state, and STABLE: a set keeps its id while it is in use, and a new set
// takes an id never used before. A batch the peer built just before it learnt a new mapping
// therefore still names the set it meant (a reassigned id would deliver one phase's actors to
// another for a frame). Ids run 1..255 (0 = untagged); when all have been used, a new set takes
// the id of the set that went out of use longest ago (OT3-1063 finding 512: in a crowd each
// arrival changes every set, and restarting at 1 reassigned the ids in flight every ten arrivals).
// Only when no id was free before this very state do the ids restart at 1 (logged).

import { BASE_PHASE } from './peertags';
import { metrics } from '../metrics';
import { log } from '../log';
import { cellsVisible } from '../core/movement';

export const MAX_TAG_SET_ID = 255;

interface CellTags {
  /** refKey -> sorted phase keys it is present in (only tagged refs). */
  refTags: Map<string, readonly string[]>;
  /** tag-set string ('k1+k2', sorted) -> id. Every id handed out while phased. */
  ids: Map<string, number>;
  /** id -> the phase keys of that set. */
  byId: Map<number, readonly string[]>;
  /** Sets no ref carries any more, the longest unused first: their ids may be reused. */
  retired: Set<string>;
  next: number;
}

/** What the server sends the peer after a cell state: tag-set string -> id. Empty = no phases. */
export interface ActorPhaseSetsBody { cellKey: string; sets: Record<string, number> }

export const tagSetString = (keys: readonly string[]): string => [...keys].sort().join('+');

// OT3-1165: A TAGGED ACTOR IS JUDGED BY THE CELL THAT TAGGED IT, WHEREVER IT STANDS. A content ref
// is tagged by its HOME cell's phase view (peertags.ts: the facts are filed under the cell the
// content places it in), and the tags travel with the body on the peer (mwmp/phases.cpp keys them
// by RefNum). An NPC wanders: duma gro-lag2, enabled for one character at Khartag Point (-9,4),
// stands 37 u from the border with -9,5. Every event the peer reported about him from -9,5 was
// judged by -9,5, which no phase view tagged him in, so it reached every viewer. `tagHome` names
// the cell whose tags (and whose viewer keys: a phase key is per cell) decide such a ref; a
// content refKey is unique in the world, so one map answers for every cell.
export class PhaseStreamState {
  private cells = new Map<string, CellTags>();
  /** OT3-1165: refKey -> the cell whose WorldCellState.phaseRefs tags it. */
  private homes = new Map<string, string>();
  /** Tests/diagnostics: how many times the ids of a cell ran out and restarted. */
  idWraps = 0;

  /** The peer was just sent this cell with `phaseRefs` (undefined: no active phases). Returns the
   *  ActorPhaseSets body to send it, or undefined when there is nothing to say (it was not phased
   *  before and is not now: an unphased cell costs no event). */
  peerState(cellKey: string, phaseRefs: Record<string, readonly string[]> | undefined,
    extraSets: readonly (readonly string[])[] = []): ActorPhaseSetsBody | undefined {
    const tagged = phaseRefs ? Object.entries(phaseRefs).filter(([, k]) => Array.isArray(k) && k.length > 0) : [];
    // OT3-268: a variant's set ([K]) is named even when no content ref carries exactly it.
    const extra = extraSets.filter((k) => k.length > 0);
    const prev = this.cells.get(cellKey);
    if (prev) for (const ref of prev.refTags.keys()) if (this.homes.get(ref) === cellKey) this.homes.delete(ref);
    if (tagged.length === 0 && extra.length === 0) {
      if (!this.cells.delete(cellKey)) return undefined;
      return { cellKey, sets: {} };
    }
    let c = this.cells.get(cellKey);
    if (!c) this.cells.set(cellKey, (c = { refTags: new Map(), ids: new Map(), byId: new Map(), retired: new Set(), next: 1 }));
    c.refTags.clear();
    for (const [ref] of tagged) this.homes.set(ref, cellKey);
    const used = new Map<string, readonly string[]>();
    for (const [ref, keys] of tagged) {
      const sorted = [...keys].sort();
      c.refTags.set(ref, sorted);
      used.set(sorted.join('+'), sorted);
    }
    for (const keys of extra) {
      const sorted = [...keys].sort();
      used.set(sorted.join('+'), sorted);
    }
    for (const s of used.keys()) c.retired.delete(s);
    const fresh = [...used.keys()].filter((s) => !c!.ids.has(s)).sort();
    // Unused ids, plus the ones that were already out of use before this state.
    if (fresh.length > MAX_TAG_SET_ID - (c.next - 1) + c.retired.size) {
      this.idWraps++;
      metrics.phaseTagSetWraps.inc(); // OT3-275
      log('warn', 'phase.tagset_ids_wrapped', { cellKey, sets: used.size });
      c.ids.clear();
      c.byId.clear();
      c.retired.clear();
      c.next = 1;
    }
    for (const s of [...used.keys()].sort()) {
      if (c.ids.has(s)) continue;
      let id = c.next;
      if (id <= MAX_TAG_SET_ID || c.retired.size === 0) c.next++;
      else {
        const old = c.retired.values().next().value!;
        id = c.ids.get(old)!;
        c.retired.delete(old);
        c.ids.delete(old);
      }
      c.ids.set(s, id);
      c.byId.set(id, used.get(s)!);
    }
    for (const s of c.ids.keys()) if (!used.has(s)) c.retired.add(s); // (a Set keeps the first add's place)
    const sets: Record<string, number> = {};
    for (const s of [...used.keys()].sort()) sets[s] = c.ids.get(s)!;
    return { cellKey, sets };
  }

  /** Has the peer been sent active phases for this cell? */
  phased(cellKey: string): boolean { return this.cells.has(cellKey); }

  /** OT3-1165: the cell whose tags decide `refKey` (undefined: no cell tags it). */
  tagHome(refKey: string): string | undefined { return this.homes.get(refKey); }

  /** OT3-1165: the cell an event about `refKey` reported from `cellKey` is judged in: the ref's
   *  tag home when one tags it and `cellKey` is an exterior next to it (the actor wandered over the
   *  border), else `cellKey` (an untagged ref is in every phase of any cell).
   *  OT3-1446: ONLY A NEIGHBOUR. The peer files a wanderer under its home only from an exterior
   *  next to it (actors.lua actorsByCell) and never streams a tagged body anywhere else; a ref
   *  reported from a far or interior cell stands there as a relocated copy (a script's
   *  PositionCell, OT3-678: Brallion in Fara's), whose cell, not its home, says who sees it.
   *  Judged at home, the killer's own `dead` fact there refused every open of the body lying in
   *  Fara's (s810 on 2cdbf4ea: absent_in_phase, the looted ring taken back). */
  judgeCell(cellKey: string, refKey: string): string {
    const home = this.homes.size === 0 ? undefined : this.homes.get(refKey);
    return home !== undefined && cellsVisible(home, cellKey) ? home : cellKey;
  }

  /** Finding 1060: the phases the last state sent for this cell was made of (worldstate.ts
   *  notePeerPhases, which has them; the tags alone cannot tell a phase nobody named from one that
   *  lacks every tagged ref). */
  private readonly sentKeys = new Map<string, ReadonlySet<string>>();
  noteKeys(cellKey: string, keys: ReadonlySet<string>): void {
    if (this.cells.has(cellKey)) this.sentKeys.set(cellKey, keys); else this.sentKeys.delete(cellKey);
  }
  /** Does a tag on `refKey` answer for `viewerKey`? No while the peer has not been sent that phase:
   *  the key is in no tag then, whatever the character's world holds. */
  answersFor(cellKey: string, refKey: string, viewerKey: string): boolean {
    return viewerKey === BASE_PHASE || !this.cells.get(cellKey)?.refTags.has(refKey) || this.sentKeys.get(cellKey)?.has(viewerKey) !== false;
  }

  /** Finding 1035: does this cell tag `refKey` at all? An untagged ref is in every phase: no viewer need be asked theirs. */
  tagged(cellKey: string, refKey: string): boolean { return this.cells.get(cellKey)?.refTags.has(refKey) === true; }

  /** Is `refKey` in the phase `viewerKey` (undefined = base) of this cell? An unphased cell, or
   *  an untagged ref, is in every phase. */
  present(cellKey: string, refKey: string, viewerKey: string | undefined): boolean {
    const keys = this.cells.get(cellKey)?.refTags.get(refKey);
    return keys === undefined || keys.includes(viewerKey ?? BASE_PHASE);
  }

  /** OT3-274: the tag-set id an actor's poses ride in this cell: a variant's [vphase], else the
   *  ref's own tags. Undefined = unphased cell or untagged ref (it is in every phase). */
  setIdOf(cellKey: string, refKey: string, vphase?: string): number | undefined {
    const c = this.cells.get(cellKey);
    if (!c) return undefined;
    const keys = vphase !== undefined ? [vphase] : c.refTags.get(refKey);
    return keys ? c.ids.get(tagSetString(keys)) : undefined;
  }

  /** The phase keys tag-set `id` names in this cell; undefined = unknown (never relay it). */
  tagSet(cellKey: string, id: number): readonly string[] | undefined {
    return this.cells.get(cellKey)?.byId.get(id);
  }
}
