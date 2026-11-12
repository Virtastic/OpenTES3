// OT3-69: the interest index. Who is near a cell, answered without scanning the roster.
//
// movement.ts rebuilds a private CellIndex every tick for the pose broadcaster. Every OTHER relay
// (object/door/container events, actor batches, cell snapshots, kill counts) instead walked
// roster.inWorld() and filtered by cellsVisible -- O(total population) per message. This index is
// maintained incrementally (the roster calls add/moved/remove, and Player.cellKey is an accessor
// that reports every write), so a relay visits the 3x3 of cells around its source and nothing else.
//
// "Near" is exactly cellsVisible: the same cell, or (both exterior) within one cell on each axis.
// The headless sim peer additionally HEARS cells it holds or rings (WorldState.hears): it is kept in
// its own small set and tested by the caller, because who holds what lives in Authority.

import type { Player } from '../core/players';
import { parseExterior } from '../core/movement';

/** OT3-267: the phase group every system peer sits in: it simulates all phases, so it hears
 *  every tagged batch it is near, whatever the tag set. */
export const SYSTEM_PHASE_GROUP = '\0sys';
const BASE_GROUP = 'base';

export class Interest {
  private byCell = new Map<string, Set<Player>>();
  /** Indexed players and the bucket each sits in (undefined: in the world but in no cell yet). */
  private at = new Map<Player, string | undefined>();
  private sys = new Set<Player>();
  // OT3-267: THE PHASE DIMENSION, only for cells whose actors are phase-tagged (trackPhases).
  // streamed cell -> the viewer's phase key FOR THAT CELL -> the players near it holding it.
  // A player standing in a neighbouring cell is grouped by its key for the STREAMED cell, not
  // for the cell it stands in. An unphased world keeps both maps empty and pays one size check
  // per move.
  private phased = new Map<string, Map<string, Set<Player>>>();
  private phaseAt = new Map<string, Map<Player, string>>();
  private phaseKeyFn?: (p: Player, cellKey: string) => string | undefined;
  /** Recipients visited by inPhases (tests: a tagged relay touches matching players only). */
  phaseVisits = 0;
  /** OT3-274: a player moved cell / left (gone), or a cell's phase groups were rebuilt (no
   *  player). The ghost view (phase/ghosts.ts) recomputes; a no-op unless someone is engaged. */
  onRegroup?: (p: Player | undefined, gone: boolean) => void;

  add(p: Player): void {
    if (this.at.has(p)) return;
    this.at.set(p, p.cellKey);
    this.bucketAdd(p, p.cellKey);
    if (p.system === true) this.sys.add(p);
    this.phaseEnter(p, p.cellKey);
    this.onRegroup?.(p, false);
  }

  remove(p: Player): void {
    if (!this.at.has(p)) return;
    this.phaseLeave(p, this.at.get(p));
    this.bucketDel(p, this.at.get(p));
    this.at.delete(p);
    this.sys.delete(p);
    this.onRegroup?.(p, true);
  }

  /** The player's cellKey changed. A player not in the index (not yet in the world) is ignored. */
  moved(p: Player, to: string | undefined): void {
    if (!this.at.has(p)) return;
    const from = this.at.get(p);
    if (from === to) return;
    this.phaseLeave(p, from);
    this.bucketDel(p, from);
    this.at.set(p, to);
    this.bucketAdd(p, to);
    this.phaseEnter(p, to);
    this.onRegroup?.(p, false);
  }

  /** OT3-267: how a player's phase key for a cell is read (WorldState: the viewer's character,
   *  a stronghold guest's host; undefined = base). */
  setPhaseKey(fn: (p: Player, cellKey: string) => string | undefined): void { this.phaseKeyFn = fn; }

  /** Start (or rebuild) the phase groups of a cell whose actors are tagged. Low rate: called
   *  when the peer is sent the cell's phases, and when a viewer's key for it may have changed. */
  trackPhases(cellKey: string): void {
    this.phased.set(cellKey, new Map());
    this.phaseAt.set(cellKey, new Map());
    this.near(cellKey, (p) => this.phaseJoin(cellKey, p));
    this.onRegroup?.(undefined, false);
  }

  /** The cell has no tagged actors any more. */
  untrackPhases(cellKey: string): void {
    this.phased.delete(cellKey);
    this.phaseAt.delete(cellKey);
    this.onRegroup?.(undefined, false);
  }

  /** Re-read every near player's key for a tracked cell (a fact changed). No-op otherwise. */
  rephase(cellKey: string): void {
    if (this.phased.has(cellKey)) this.trackPhases(cellKey);
  }

  isPhaseTracked(cellKey: string): boolean { return this.phased.has(cellKey); }

  /** Visit the players near `cellKey` whose phase key for it is in `keys`, plus every system peer
   *  near it. Only matching groups are iterated (no scan of the near set). Each player sits in
   *  exactly one group per cell, so none is visited twice. An untracked cell visits nobody. */
  inPhases(cellKey: string, keys: readonly string[], fn: (p: Player) => void): void {
    const groups = this.phased.get(cellKey);
    if (!groups) return;
    const visit = (set: Set<Player> | undefined) => {
      if (!set) return;
      for (const p of set) { this.phaseVisits++; fn(p); }
    };
    for (const k of keys) if (k !== SYSTEM_PHASE_GROUP) visit(groups.get(k));
    visit(groups.get(SYSTEM_PHASE_GROUP));
    // OT3-274: ghost subscribers of a tag set are NOT visited here: they get a different
    // (ghost-addressed) payload, built and sent by the relay from phase/ghosts.ts groupsFor.
  }

  private phaseKeyOf(p: Player, cellKey: string): string {
    if (p.system === true) return SYSTEM_PHASE_GROUP;
    return this.phaseKeyFn?.(p, cellKey) ?? BASE_GROUP;
  }

  private phaseJoin(cellKey: string, p: Player): void {
    const groups = this.phased.get(cellKey);
    const at = this.phaseAt.get(cellKey);
    if (!groups || !at || at.has(p)) return;
    const k = this.phaseKeyOf(p, cellKey);
    at.set(p, k);
    let set = groups.get(k);
    if (!set) groups.set(k, (set = new Set()));
    set.add(p);
  }

  private phaseDrop(cellKey: string, p: Player): void {
    const at = this.phaseAt.get(cellKey);
    const k = at?.get(p);
    if (k === undefined) return;
    at!.delete(p);
    const groups = this.phased.get(cellKey)!;
    const set = groups.get(k);
    set?.delete(p);
    if (set && set.size === 0) groups.delete(k);
  }

  // The tracked cells a player standing in `at` is near: the cell itself and, outdoors, the 8
  // around it (the inverse of near()).
  private eachNearTracked(at: string | undefined, fn: (cellKey: string) => void): void {
    if (at === undefined || this.phased.size === 0) return;
    if (this.phased.has(at)) fn(at);
    const e = parseExterior(at);
    if (!e) return;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (dx === 0 && dy === 0) continue;
        const k = `${e.x + dx},${e.y + dy}`;
        if (this.phased.has(k)) fn(k);
      }
    }
  }

  private phaseEnter(p: Player, at: string | undefined): void {
    this.eachNearTracked(at, (c) => this.phaseJoin(c, p));
  }

  private phaseLeave(p: Player, from: string | undefined): void {
    this.eachNearTracked(from, (c) => this.phaseDrop(c, p));
  }

  /** Is anybody (peer included) standing IN this cell? */
  occupied(cellKey: string): boolean {
    return (this.byCell.get(cellKey)?.size ?? 0) > 0;
  }

  /** Players standing IN this cell. */
  inCell(cellKey: string): ReadonlySet<Player> | undefined {
    return this.byCell.get(cellKey);
  }

  /** Visit every player in `cellKey` or, for an exterior, in the 8 cells around it. */
  near(cellKey: string, fn: (p: Player) => void): void {
    const own = this.byCell.get(cellKey);
    if (own) for (const p of own) fn(p);
    const e = parseExterior(cellKey);
    if (!e) return;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (dx === 0 && dy === 0) continue;
        const set = this.byCell.get(`${e.x + dx},${e.y + dy}`);
        if (set) for (const p of set) fn(p);
      }
    }
  }

  /** Visit every indexed system peer (there is normally one). */
  systems(fn: (p: Player) => void): void {
    for (const p of this.sys) fn(p);
  }

  /** Visit each player that would hear a relay about `cellKey`: the near ones, plus any system peer
   *  `peerHears` accepts (it may hold the cell from far away). Never visits a player twice. */
  hearers(cellKey: string, peerHears: (peer: Player) => boolean, fn: (p: Player) => void): void {
    this.near(cellKey, fn);
    for (const s of this.sys) {
      if (s.cellKey !== undefined && nearCells(s.cellKey, cellKey)) continue; // already visited by near()
      if (peerHears(s)) fn(s);
    }
  }

  get size(): number { return this.at.size; }

  private bucketAdd(p: Player, key: string | undefined): void {
    if (key === undefined) return;
    let set = this.byCell.get(key);
    if (!set) this.byCell.set(key, (set = new Set()));
    set.add(p);
  }

  private bucketDel(p: Player, key: string | undefined): void {
    if (key === undefined) return;
    const set = this.byCell.get(key);
    if (!set) return;
    set.delete(p);
    if (set.size === 0) this.byCell.delete(key);
  }
}

function nearCells(a: string, b: string): boolean {
  if (a === b) return true;
  const ea = parseExterior(a);
  const eb = parseExterior(b);
  return !!ea && !!eb && Math.abs(ea.x - eb.x) <= 1 && Math.abs(ea.y - eb.y) <= 1;
}
