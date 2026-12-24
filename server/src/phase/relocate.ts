// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-271 (P9): A QUEST MOVED AN NPC TO ANOTHER CELL -- FOR THE CHARACTER WHO MOVED IT.
//
// The fact is filed under the ref's HOME cell (facts.ts setFact: facts live with the ref they
// are about): facts[home][R] = moved{cell: D, pos, rot}. In the home cell that hides R (viewer
// body `disabled`, peer overlay `disabled`). This module is the DESTINATION side:
//
// THE INDEX. MovedIndex: charId -> destination cell -> the rows moved into it. Built once per
// character from their facts the first time it is asked and dropped whenever one of that
// character's facts changes (server.ts changeFact) or the character goes offline -- never per
// request: a cell-state build reads one Map lookup.
//
// THE VIEWER. A body built for a viewer whose world has rows moved into the cell carries
//   foreign: { [R]: { from: home, x, y, z, rotZ } }
// (facts.ts applyViewerFacts). No rows: no key, the body is byte-identical to before.
// The client (objects.lua) MOVES ITS OWN content object R there -- the engine's cross-cell
// teleport of a content ref -- loading R's home cell store first when it is not loaded (a
// global script's cell:getAll loads it), so R keeps its identity for dialogue and quest scripts.
// A live fact change reaches viewers of both cells as ObjectRelocate (worldstate.ts).
//
// THE PEER. The destination's overlay for that character lists R in `arrived` (facts.ts
// overlayOf), so the character has a non-base peer key K in D, and a VARIANT of R stands in D
// tagged [K] (variants.ts foreign row: `from` names the home cell, `pose` where it stands),
// streamed under R to the K viewers. Everyone else keeps the original at home.
//
// REQUESTS. A K viewer's client addresses R with cellKey = D (where its object now is): the
// variant registry is keyed by (D, R, K), so routing, dialogue holds, hits and orders reach the
// copy. A quest effect on R reported from D is filed under R's home cell (homeOf), where the
// phase tables and the fact live.
//
// OT3-678: CONTAINERS AND THE DEATH. A K viewer's open of R in D (barter, or the body) asks the
// holder about the copy (`vphase`), and the copy's read seeds the row (D, R): R's own row lives in
// its home cell's doc, so the key is unambiguous, and every character loots their own view of it.
// When the copy at rest dies, the credited characters whose own world held R in D get `dead`
// under the HOME cell (server.ts relocatedDeath), which ends the arrival: the holder is asked for
// the corpse first, so the body left on their screens can still be looted.
import type { CellFacts, Fact } from './facts';
import { itemsOf, layer, put, without } from './layers';

/** One ref moved into a cell from its home. `id`: an escort still walking it (escort.ts). */
export interface ArrivalRow {
  refKey: string;
  from: string;
  pos: [number, number, number];
  rot: [number, number, number];
  id?: string;
  /** Finding 760: what this character's quests gave it (+) or took from it (-); it goes with it. */
  items?: Record<string, number>;
}

/** destination cell -> rows, from a character's facts. Pure. */
export function arrivalsOf(facts: Record<string, CellFacts> | undefined): Map<string, ArrivalRow[]> {
  const out = new Map<string, ArrivalRow[]>();
  for (const [home, cell] of Object.entries(facts ?? {})) {
    for (const [refKey, f] of Object.entries(cell)) {
      if (f.t !== 'moved' || f.cell === home) continue;
      let rows = out.get(f.cell);
      if (!rows) out.set(f.cell, (rows = []));
      const items = itemsOf(f);
      rows.push({ refKey, from: home, pos: f.pos, rot: f.rot, ...(f.id !== undefined ? { id: f.id } : {}), ...(items ? { items } : {}) });
    }
  }
  for (const rows of out.values()) rows.sort((a, b) => (a.refKey < b.refKey ? -1 : a.refKey > b.refKey ? 1 : 0));
  return out;
}

/** Finding 2467: MOVES FILED UNDER A CELL THE PERSON WAS ONLY BROUGHT TO (`homeOf` names the one they are placed in) go home; no walk's
 *  (it has an id), and no pose inside that cell. Two builds left them: up to December 2026 EVERY move was filed where it was reported,
 *  so the legs form a way (hut to lake under the hut, lake to village under the lake) and its last leg is where they are; after that
 *  only a friend's second report was, and the home already says the end of the way. So: from what the home says, on along the legs.
 *  Dead at home stays so. The order in memory decides nothing. In place; returns whom it touched. */
export function refileMoves(facts: Record<string, CellFacts> | undefined, homeOf: (cellKey: string, refKey: string) => string | undefined): { refKey: string; home: string; from: string[]; cell?: string }[] {
  type Move = Extract<Fact, { t: 'moved' }>;
  const strays = new Map<string, { home: string; legs: Map<string, Move> }>();
  for (const from of Object.keys(facts ?? {}).sort()) for (const [refKey, f] of Object.entries(facts![from]!)) {
    const m = layer(f, 'moved'), home = m && m.id === undefined && m.cell !== from ? homeOf(from, refKey) : undefined;
    if (!m || home === undefined || home === from) continue;
    const s = strays.get(refKey) ?? { home, legs: new Map<string, Move>() };
    s.legs.set(from, m);
    strays.set(refKey, s);
  }
  const out: { refKey: string; home: string; from: string[]; cell?: string }[] = [];
  for (const [refKey, { home, legs }] of strays) {
    const at = facts![home]?.[refKey], own = layer(at, 'moved');
    // A walk or a fight still marked at home: the mark goes soon after the login, and with the legs gone too nothing would be left: the next
    // login heals it. Hidden at home: they may be shown again, and then the legs say where. As it is.
    if (own?.id !== undefined || layer(at, 'forked') || layer(at, 'disabled')) continue;
    const settled = layer(at, 'dead') !== undefined;
    // No move at home: the way begins with the leg no other leg leads to.
    let last = own ?? [...legs].find(([from]) => ![...legs.values()].some((m) => m.cell === from))?.[1] ?? [...legs.values()][0]!;
    const gone = new Set([...legs].filter(([, m]) => m === last).map(([from]) => from));
    while (legs.has(last.cell) && !gone.has(last.cell)) { gone.add(last.cell); last = legs.get(last.cell)!; }
    // A leg that is neither on the way nor another word for its end: this is no record we know, it stays as it is.
    if (!settled && [...legs].some(([from, m]) => !gone.has(from) && m.cell !== last.cell)) continue;
    if (!settled && last !== own) (facts![home] ??= {})[refKey] = put(at, { t: 'moved', cell: last.cell, pos: last.pos, rot: last.rot });
    for (const from of legs.keys()) {
      const cell = facts![from]!, rest = without(cell[refKey], 'moved');
      if (rest) cell[refKey] = rest; else delete cell[refKey];
      if (Object.keys(cell).length === 0) delete facts![from];
    }
    out.push({ refKey, home, from: [...legs.keys()], ...(settled ? {} : { cell: last.cell }) });
  }
  return out;
}

/** Finding 1490: a body that lies in another cell than its home. */
export interface FarBody { refKey: string; home: string; fell: { x: number; y: number; z: number; rotZ: number } }
function farBodiesOf(facts: Record<string, CellFacts>): Map<string, FarBody[]> {
  const out = new Map<string, FarBody[]>();
  for (const [home, cell] of Object.entries(facts)) for (const [refKey, f] of Object.entries(cell)) {
    const at = f.t === 'dead' ? farCell(home, f) : undefined;
    const fell = at === undefined ? false : bodyHere(at, f);
    if (at === undefined || typeof fell !== 'object') continue;
    out.set(at, [...(out.get(at) ?? []), { refKey, home, fell }]);
  }
  return out;
}

/** Is this fact a move to a cell other than `home`? */
export function crossCell(home: string, f: Fact | undefined): f is Extract<Fact, { t: 'moved' }> {
  return f?.t === 'moved' && f.cell !== home;
}

/** Finding 1490: the body a quest's script left in the ref's own cell: where it lies, true = at its own spot. */
export function bodyHere(home: string, f: Fact | undefined): boolean | { x: number; y: number; z: number; rotZ: number } {
  const l = f?.t === 'dead' ? f.lies : undefined;
  if (!l || (l.cell ?? home) !== home) return false;
  return l.pos && l.rot ? { x: l.pos[0], y: l.pos[1], z: l.pos[2], rotZ: l.rot[2] } : true;
}

/** The other cell this ref stands or (finding 1490) lies in for the character. */
export function farCell(home: string, f: Fact | undefined): string | undefined {
  const cell = f?.t === 'moved' ? f.cell : f?.t === 'dead' ? f.lies?.cell : undefined;
  return cell === home ? undefined : cell;
}

/** Does a ref with this fact stand in its own cell, as itself (the shared world willing)? */
export function stands(home: string, f: Fact | undefined): boolean {
  return f?.t !== 'dead' && f?.t !== 'disabled' && f?.t !== 'forked' && !crossCell(home, f);
}

/** Finding 763: placed by a quest within its own cell, with a copy of its own there on the peer? */
export function placedHere(home: string, f: Fact | undefined): f is Extract<Fact, { t: 'moved' }> {
  return f?.t === 'moved' && f.here === true && f.cell === home && f.id === undefined;
}

/** The row of the copy this fact asks the peer for in the ref's own cell; undefined: none. */
export function hereRow(home: string, refKey: string, f: Fact | undefined): ArrivalRow | undefined {
  const items = itemsOf(f);
  return placedHere(home, f) ? { refKey, from: home, pos: f.pos, rot: f.rot, ...(items ? { items } : {}) } : undefined;
}

/** The viewer-body section for the rows moved into a cell; undefined when none. */
export function foreignOf(rows: readonly ArrivalRow[] | undefined): Record<string, { from: string; x: number; y: number; z: number; rotZ: number }> | undefined {
  if (!rows || rows.length === 0) return undefined;
  const out: Record<string, { from: string; x: number; y: number; z: number; rotZ: number }> = {};
  for (const r of rows) out[r.refKey] = { from: r.from, x: r.pos[0], y: r.pos[1], z: r.pos[2], rotZ: r.rot[2] };
  return out;
}

/** The facts the VIEWER key of the destination hashes: the cell's own facts plus the arrivals
 *  (under a key no ref can have), so a viewer frame built with a `foreign` row never shares a
 *  key with one built without it. */
export function arrivalViewerFacts(facts: CellFacts | undefined, rows: readonly ArrivalRow[]): CellFacts {
  const out: CellFacts = { ...(facts ?? {}) };
  for (const r of rows) out[`>${r.refKey}`] = { t: 'moved', cell: r.from, pos: r.pos, rot: r.rot, ...(r.id !== undefined ? { id: r.id } : {}),
    ...(r.items ? { under: { t: 'invDelta', items: r.items } } : {}) };
  return out;
}

const NOWHERE: Map<string, ArrivalRow[]> = new Map();

/** charId -> destination -> rows, rebuilt lazily after `invalidate`. */
export class MovedIndex {
  private cache = new Map<string, Map<string, ArrivalRow[]>>();
  private bodies = new Map<string, Map<string, FarBody[]>>();
  /** How many character rebuilds ran (tests: no work per request). */
  rebuilds = 0;

  constructor(private facts: (charId: string) => Record<string, CellFacts> | undefined) {}

  private of(charId: string): Map<string, ArrivalRow[]> {
    const facts = this.facts(charId);
    if (facts === undefined) return NOWHERE; // finding 767: away, their record not loaded: never remembered
    let m = this.cache.get(charId);
    if (!m) {
      this.rebuilds++;
      m = arrivalsOf(facts);
      this.cache.set(charId, m);
      const far = farBodiesOf(facts);
      if (far.size > 0) this.bodies.set(charId, far); else this.bodies.delete(charId);
    }
    return m;
  }

  /** The rows moved into `cellKey` for this character (undefined = none). */
  into(charId: string, cellKey: string): readonly ArrivalRow[] | undefined { return this.of(charId).get(cellKey); }

  /** Finding 1490: the bodies a quest's script laid into `cellKey` from another cell, for this character. */
  bodiesIn(charId: string, cellKey: string): readonly FarBody[] {
    this.of(charId);
    return this.bodies.get(charId)?.get(cellKey) ?? [];
  }

  /** The destination cells this character has rows in. */
  cells(charId: string): string[] { return [...this.of(charId).keys()]; }

  /** R's home cell when, for this character, it stands in `cellKey` although it belongs elsewhere. */
  homeOf(charId: string, cellKey: string, refKey: string): string | undefined {
    return this.of(charId).get(cellKey)?.find((r) => r.refKey === refKey)?.from;
  }

  /** One of the character's facts changed (or they went offline). */
  invalidate(charId: string): void { this.cache.delete(charId); this.bodies.delete(charId); }

  /** Forget everyone not in `online` (memory follows the online characters). */
  retain(online: Set<string>): void { for (const c of [...this.cache.keys()]) if (!online.has(c)) this.invalidate(c); }

  get cachedCharacters(): number { return this.cache.size; }
}

/** The destination cells a fact change touches: the old and new destination of a cross-cell move, or of a body. */
export function touchedDestinations(home: string, before: Fact | undefined, after: Fact | undefined): string[] {
  const out = new Set<string>();
  for (const f of [before, after]) { const c = farCell(home, f); if (c !== undefined) out.add(c); }
  return [...out];
}

/** The cell a content ref stands in for a character with this fact (finding 742); undefined = it stands
 *  nowhere for them (dead, disabled). */
export function placeOf(home: string, f: Fact | undefined): string | undefined {
  if (f?.t === 'dead' || f?.t === 'disabled') return undefined;
  return f?.t === 'moved' ? f.cell : home;
}
