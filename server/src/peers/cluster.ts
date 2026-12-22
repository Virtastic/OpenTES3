// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// CLUSTERS (OT3-501, peer cluster Stage 2): which of N interchangeable local peers simulates
// which patch of the map, decided by load instead of hand-cut rectangles.
//
// A CLUSTER is a square patch of `clusterCells` x `clusterCells` exterior cells plus every
// interior whose door lies in it (an interior with no known door is its own cluster). A door is a
// loading screen, so a player going in and out never crosses a peer boundary. The door comes from
// the content's door table (doorSource), else from the first player to walk in (learnDoor, told
// by server.ts BEFORE anything asks who owns the interior: asking assigns it). Each cluster is
// owned by exactly one SLOT (c0 .. c{N-1}); the slot's peer claims every held cell of it. The map
// is mutable: this file is the pure part (assignment, the handover state machine, failover and
// the rebalance plan); server.ts owns the processes, the sockets and the anchor pass, and reads
// ownership through the same CellOwnership interface as the static RegionMap.
//
// RULES
//  * LOAD is counted in CELLS, the unit of the admission valve's budget (core/simadmit.ts), and
//    without lag (OT3-705): a slot's load is the cells of the clusters it owns, each cluster's
//    cells being its held cells, the 3x3 footprint of every player standing in it (StepInput
//    `extra`: a just-joined player is not anchored for 1.5 s, and the peer claims after that), and
//    the cells RESERVED since by place() / a first assignment (kept RESERVE_MS, so a burst of
//    entries between two passes counts every one of them).
//  * A cluster is first assigned when something asks who owns it. A player's placement (place():
//    every entry the valve admits, and every player each pass) assigns the clusters of the whole
//    3x3 footprint at once, together: to the slot that owns the rest of that footprint if it has
//    room for the new cells, else to the live slot with the most headroom (fewest cells). A lone
//    question (a ring cell, an interior) goes to the slot owning most of its neighbours unless
//    that slot is overloaded, else to the one with the most headroom. With no live slot it is
//    answered with the default slot and NOT recorded, so the first live peer gets it properly. A
//    slot the admission valve calls busy (`busy`, core/simadmit.ts), or with no room under
//    `cellBudget` for the new cells, gets no new cluster while a live slot with room exists: the
//    valve admits an entry because SOME slot has room, so it must land there. A COLD cluster
//    (nothing held, nobody in it, nothing reserved) owned by a full slot is re-homed the same way
//    when a placement needs it: nothing runs there, so the move costs nothing.
//  * HANDOVER of a cluster with players in it, one at a time, driven by the anchor pass:
//      1. prepare: the new slot (B) is told to load the cluster's cells (they ride in its
//         SimAnchors; SimPrepare asks it to report CellsLoaded). The old slot (A) keeps
//         simulating them.
//      2. freeze: once B has reported every cell loaded (or loadTimeoutMs passed), A is asked
//         for a fresh ActorSnapshot of the cells it holds (SimFreeze), not one up to 5 s old.
//      3. grant: once every snapshot is in (or snapshotTimeoutMs passed) ownership flips; the
//         same pass enters B into each cell before A leaves it, so authority.ts hands the cell
//         straight to B (epoch + 1 fences A's late frames) and no client ever sees it unheld.
//    A cluster with no held cell moves at once (a "cold" move): nothing is simulated there. One
//    with held cells and nobody standing in it (the ring of a player next door, an idle anchor)
//    goes through the same handover: its actors are on that player's screen, and a flip before
//    the target had loaded them froze them there and set them back to a snapshot up to 5 s old.
//  * FAILOVER: a slot with no live peer for failoverGraceSec has its clusters reassigned to live
//    slots; they claim from the last snapshot (<= 5 s old). A handover from a dead slot
//    completes at once to its target; a handover to a dead slot is aborted.
//  * RELIEF (OT3-705), any pass with no handover in flight: a live slot over `cellBudget` gives a
//    cluster to the live slot with the fewest cells that is not busy and stays under the budget
//    with it (and under where the hot one was). Cold clusters first (no handover at all), then
//    ones nobody stands in, then the smallest that brings the slot back under the budget. No
//    timer: one handover at a time, and each moved cluster is not moved again for
//    moveCooldownSec (per cluster, not per slot), so a slot sheds load within a few passes and
//    a cluster never bounces.
//  * REBALANCE every rebalanceSec, only with no handover in flight: if the hottest live slot's
//    score exceeds the coldest's by `imbalance` x and by minMoveScore, move the cluster off it
//    that best halves the gap (clusters nobody stands in weighted up: no avatar goes with them).
//    A moved cluster is not moved again for moveCooldownSec.
//  * A cluster with no held cell and nobody in it for forgetSec is forgotten (re-assigned
//    afresh next time), so the map follows where the population is now.
//
// Off by default ([simPeer.cluster] enabled = false): the static regions (or the single 'world'
// peer) run exactly as before.

import { parseExterior } from '../core/movement';
import { footprint } from '../core/simadmit';
import type { CellOwnership } from './regions';

export interface ClusterSettings {
  enabled: boolean;
  /** Peer slots (c0 .. c{peers-1}), each its own engine process. */
  peers: number;
  /** Side of an exterior cluster, in cells. */
  clusterCells: number;
  /** Warm spares (started, hello'd, holding nothing), promoted into a slot whose peer is gone. */
  spares: number;
  rebalanceSec: number;
  /** Move only when hottest > coldest x imbalance ... */
  imbalance: number;
  /** ... and hottest - coldest >= this (score units: held cells + 2 per player). */
  minMoveScore: number;
  moveCooldownSec: number;
  /** Handover: wait at most this long for the new peer's CellsLoaded. */
  loadTimeoutMs: number;
  /** Handover: wait at most this long for the old peer's fresh ActorSnapshot. */
  snapshotTimeoutMs: number;
  /** A slot with no live peer this long loses its clusters to the live ones. */
  failoverGraceSec: number;
  /** A cluster unused this long is forgotten. */
  forgetSec: number;
}

export const CLUSTER_DEFAULTS: Readonly<ClusterSettings> = {
  enabled: false,
  peers: 4,
  clusterCells: 4,
  spares: 1,
  rebalanceSec: 30,
  imbalance: 1.5,
  minMoveScore: 4,
  moveCooldownSec: 120,
  loadTimeoutMs: 4_000,
  snapshotTimeoutMs: 1_000,
  failoverGraceSec: 5,
  forgetSec: 600,
};

/** Parse `[simPeer.cluster]`. Throws on a malformed value so a bad config fails at boot. */
export function parseClusterSettings(raw: unknown): ClusterSettings {
  if (raw === undefined || raw === null) return { ...CLUSTER_DEFAULTS };
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('[simPeer.cluster] must be a table');
  const o = raw as Record<string, unknown>;
  const known = new Set(Object.keys(CLUSTER_DEFAULTS));
  for (const k of Object.keys(o)) if (!known.has(k)) throw new Error(`[simPeer.cluster] has no setting "${k}"`);
  const out: ClusterSettings = { ...CLUSTER_DEFAULTS };
  if (o.enabled !== undefined) {
    if (typeof o.enabled !== 'boolean') throw new Error('[simPeer.cluster] enabled must be true or false');
    out.enabled = o.enabled;
  }
  const int = (k: keyof ClusterSettings, lo: number, hi: number): void => {
    const v = o[k];
    if (v === undefined) return;
    if (!Number.isInteger(v) || (v as number) < lo || (v as number) > hi) throw new Error(`[simPeer.cluster] ${k} must be an integer ${lo}..${hi}`);
    (out as unknown as Record<string, number>)[k] = v as number;
  };
  const num = (k: keyof ClusterSettings, lo: number): void => {
    const v = o[k];
    if (v === undefined) return;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < lo) throw new Error(`[simPeer.cluster] ${k} must be a number >= ${lo}`);
    (out as unknown as Record<string, number>)[k] = v;
  };
  int('peers', 2, 64);
  int('clusterCells', 1, 64);
  int('spares', 0, 8);
  num('rebalanceSec', 1);
  num('imbalance', 1);
  num('minMoveScore', 0);
  num('moveCooldownSec', 0);
  num('loadTimeoutMs', 0);
  num('snapshotTimeoutMs', 0);
  num('failoverGraceSec', 0);
  num('forgetSec', 1);
  return out;
}

/** The slot key of peer i. Also its supervisor key (account simpeer-c0, ...). */
export const slotKey = (i: number): string => `c${i}`;
/** Spare keys: 'spare' (the static regions' one spare), then spare2, spare3 ... */
export const spareKey = (i: number): string => (i === 0 ? 'spare' : `spare${i + 1}`);
export const isSpareKey = (k: string | undefined): boolean => k !== undefined && /^spare\d*$/.test(k);

export interface ClusterStats {
  /** The cluster's held cells this pass (exteriors, ring cells and interiors). */
  cells: string[];
  /** Humans standing in it. */
  players: number;
  /** OT3-705: cells of the cluster a player's 3x3 footprint covers that are not held yet (a
   *  player not anchored yet, or not claimed yet). Counted as load only: a handover loads and
   *  snapshots `cells`, never these. */
  extra?: string[];
}

/** OT3-705: how long a reserved cell (place(), a first assignment) counts without a pass
 *  confirming it: a burst of entries counts before the next pass, a player still loading at a
 *  saved cell counts while they load. */
export const RESERVE_MS = 30_000;

export interface StepInput {
  /** Slots whose peer is connected and in the world. */
  live: ReadonlySet<string>;
  /** Every cluster with a held cell or a player this pass. */
  clusters: ReadonlyMap<string, ClusterStats>;
  /** The slot's measured sim/real (peers/peerload.ts); undefined = no sample. */
  simReal?: (slot: string) => number | undefined;
  /** The slot whose peer holds the cell's authority now (undefined = unheld). */
  heldBy?: (cellKey: string) => string | undefined;
}

export type ClusterAction =
  | { kind: 'prepare'; cluster: string; from: string; to: string; cells: string[] }
  | { kind: 'freeze'; cluster: string; from: string; to: string; cells: string[] }
  | { kind: 'granted'; cluster: string; from: string; to: string; gapMs: number; tookMs: number; timedOut?: 'load' | 'snapshot' }
  | { kind: 'moved'; cluster: string; from: string; to: string; why: 'cold' | 'failover' }
  | { kind: 'aborted'; cluster: string; from: string; to: string; why: string };

interface Handover {
  cluster: string;
  from: string;
  to: string;
  phase: 'loading' | 'freezing';
  startedAt: number;
  freezeAt: number;
  cells: string[];
  loaded: Set<string>;
  expect: Set<string>;
  snapped: Set<string>;
  timedOut?: 'load' | 'snapshot';
}

export interface ClusterStatus {
  slots: { slot: string; live: boolean; clusters: number; score: number; cells: number }[];
  handover?: { cluster: string; from: string; to: string; phase: string; ageMs: number };
}

export class ClusterMap implements CellOwnership {
  readonly ids: string[];
  readonly defaultId: string;
  private readonly owner = new Map<string, string>();      // cluster -> slot
  private readonly lastUsed = new Map<string, number>();   // cluster -> last time it had a held cell / a player (or was assigned)
  private readonly cooldown = new Map<string, number>();   // cluster -> no move before
  private readonly doors = new Map<string, string>();      // interior -> exterior door cell
  private readonly deadSince = new Map<string, number>();
  private live = new Set<string>();
  private score = new Map<string, number>();
  private handover: Handover | undefined;
  /** OT3-705: each cluster's cells as load: held + footprints + reservations (see RULES). */
  private cellsOf = new Map<string, Set<string>>();
  private readonly reserved = new Map<string, { cluster: string; until: number }>(); // cell -> reservation
  private lastRebalance: number;
  private now: number;
  /** The exterior an interior is entered from, by the content (server.ts: door-links.json,
   *  DoorLinks.exteriorOf). Absent or no answer = learned from the first player to walk in. */
  doorSource: ((interior: string) => string | undefined) | undefined;
  /** Is this slot at its admission budget (server.ts wires core/simadmit.ts busyRegions)? A busy
   *  slot is passed over for a new cluster, a failover and a rebalance target while a live slot
   *  that is not busy exists. Default: nobody is. */
  busy: (slot: string) => boolean = () => false;
  /** OT3-705: the cells one slot should hold at most (server.ts: [simPeer]
   *  admitHeldCellsPerPeer, the valve's budget). 0 = unknown: no room check, no relief. */
  cellBudget = 0;

  constructor(private readonly s: ClusterSettings, now = Date.now(), doors: Record<string, string> = {}) {
    this.ids = Array.from({ length: Math.max(1, s.peers) }, (_, i) => slotKey(i));
    this.defaultId = this.ids[0]!;
    this.now = now;
    this.lastRebalance = now;
    for (const [k, v] of Object.entries(doors)) this.doors.set(k, v);
  }

  get size(): number { return this.ids.length; }

  // ------------------------------------------------------------------ ownership

  /** The cluster a cell belongs to: `e:X,Y` for an exterior patch, `i:<name>` for an interior
   *  with no known door. */
  clusterOf(cellKey: string): string {
    const e = parseExterior(cellKey);
    if (e) {
      const n = this.s.clusterCells;
      return `e:${Math.floor(e.x / n)},${Math.floor(e.y / n)}`;
    }
    let door = this.doors.get(cellKey);
    if (door === undefined && this.doorSource !== undefined && !this.owner.has(`i:${cellKey}`)) {
      // The content's own door, asked on the first read: whoever asks first (a join into the
      // interior, a quest spawn, a staff tool) gets the door's cluster, not a cluster of its own.
      const d = this.doorSource(cellKey);
      if (d !== undefined && parseExterior(d)) { this.doors.set(cellKey, d); door = d; }
    }
    const de = door !== undefined ? parseExterior(door) : null;
    if (de) return this.clusterOf(door!);
    return `i:${cellKey}`;
  }

  /** Remember an interior's door. Never moves an interior that already has its own cluster:
   *  that would change its owner under a holder mid-session. */
  learnDoor(interior: string, exteriorCell: string): boolean {
    if (parseExterior(interior) || !parseExterior(exteriorCell) || this.doors.has(interior)) return false;
    if (this.owner.has(`i:${interior}`)) return false;
    this.doors.set(interior, exteriorCell);
    return true;
  }

  doorOf(interior: string): string | undefined { return this.doors.get(interior); }

  /** The slot that owns this cell (assigned on first ask; see RULES). */
  regionOf(cellKey: string): string {
    const c = this.clusterOf(cellKey);
    return this.owner.get(c) ?? this.assign(c, cellKey);
  }

  /**
   * OT3-705: a player is (about to be) placed in `cellKey`: assign every cluster of its 3x3
   * footprint that nobody owns (or that is cold on a full slot) TOGETHER, to the slot owning the
   * rest of the footprint if it has room, else to the slot with the most headroom; and reserve
   * the footprint's cells, so the next placement (before any pass) sees this one. Returns the
   * cell's owner. Called for every entry the valve admits and for every player each pass.
   */
  place(cellKey: string): string {
    const groups = new Map<string, string[]>();
    for (const n of footprint(cellKey)) {
      const c = this.clusterOf(n);
      const g = groups.get(c);
      if (g) g.push(n); else groups.set(c, [n]);
    }
    if (groups.size > 0 && this.live.size > 0) {
      let load: Map<string, number> | undefined; // only a cold cluster needs it
      const full = (s: string): boolean => this.busy(s)
        || (this.cellBudget > 0 && (load ??= this.cellLoad()).get(s)! >= this.cellBudget);
      const fresh: string[] = [];
      const owners = new Map<string, number>();
      let cost = 0;
      for (const [c, cells] of groups) {
        const o = this.owner.get(c);
        const cold = (this.cellsOf.get(c)?.size ?? 0) === 0 && this.handover?.cluster !== c;
        if (o === undefined || (cold && full(o))) { fresh.push(c); cost += cells.length; }
        else owners.set(o, (owners.get(o) ?? 0) + cells.length);
      }
      if (fresh.length > 0) {
        const prefer = [...owners].sort((a, b) => b[1] - a[1] || this.ids.indexOf(a[0]) - this.ids.indexOf(b[0])).map(([s]) => s);
        const to = this.pickFor(cost, prefer, 'footprint');
        if (to !== undefined) {
          for (const c of fresh) { this.owner.set(c, to); this.lastUsed.set(c, this.now); }
        }
      }
      for (const [c, cells] of groups) if (this.owner.has(c)) for (const n of cells) this.reserve(n, c);
    }
    return this.regionOf(cellKey);
  }

  /** The owner of a cluster id, if assigned. */
  ownerOfCluster(cluster: string): string | undefined { return this.owner.get(cluster); }

  /** Owner first, then a slot the cell's cluster is being handed to (it loads it meanwhile). */
  loadersOf(cellKey: string): string[] {
    const own = this.regionOf(cellKey);
    const h = this.handover;
    return h && h.to !== own && h.cluster === this.clusterOf(cellKey) ? [own, h.to] : [own];
  }

  regionsTouching(cellKey: string): string[] {
    const e = parseExterior(cellKey);
    if (!e) return this.loadersOf(cellKey);
    const out = new Set<string>();
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) for (const r of this.loadersOf(`${e.x + dx},${e.y + dy}`)) out.add(r);
    }
    return [...out];
  }

  regionsNear(cellKey: string): string[] {
    const own = this.regionOf(cellKey);
    return [own, ...this.regionsTouching(cellKey).filter((r) => r !== own)];
  }

  /** The players-weighted, sim/real-scaled score (the periodic rebalance and /status). */
  private load(slot: string): number { return this.score.get(slot) ?? 0; }

  /** OT3-705: cells per slot, now (see RULES: LOAD). */
  private cellLoad(): Map<string, number> {
    const out = new Map<string, number>(this.ids.map((s) => [s, 0]));
    for (const [c, cells] of this.cellsOf) {
      const o = this.owner.get(c);
      if (o !== undefined) out.set(o, out.get(o)! + cells.size);
    }
    return out;
  }

  private reserve(cellKey: string, cluster: string): void {
    this.reserved.set(cellKey, { cluster, until: this.now + RESERVE_MS });
    let set = this.cellsOf.get(cluster);
    if (!set) { set = new Set(); this.cellsOf.set(cluster, set); }
    set.add(cellKey);
  }

  private liveSlots(exclude?: string): string[] {
    return this.ids.filter((s) => s !== exclude && this.live.has(s));
  }

  /** Live slots owning the cluster's exterior neighbours, most neighbours first. */
  private neighbourOwners(cluster: string): string[] {
    const m = /^e:(-?\d+),(-?\d+)$/.exec(cluster);
    if (!m) return [];
    const x = Number(m[1]), y = Number(m[2]);
    const nb = new Map<string, number>();
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (dx === 0 && dy === 0) continue;
        const o = this.owner.get(`e:${x + dx},${y + dy}`);
        if (o !== undefined && this.live.has(o)) nb.set(o, (nb.get(o) ?? 0) + 1);
      }
    }
    return [...nb].sort((a, b) => b[1] - a[1] || this.ids.indexOf(a[0]) - this.ids.indexOf(b[0])).map(([s]) => s);
  }

  /**
   * Pick a slot for `cost` new cells: among live slots that are not busy and have room for them
   * under cellBudget (none: the open ones, then all live: the valve refuses entries then), the
   * first of `prefer` that is not overloaded, else the one with the fewest cells. `footprint`
   * affinity (the rest of one player's 3x3) needs only room; `neighbour` affinity also has to be
   * within imbalance of the emptiest slot.
   */
  private pickFor(cost: number, prefer: readonly string[], kind: 'footprint' | 'neighbour', exclude?: string): string | undefined {
    const live = this.liveSlots(exclude);
    if (live.length === 0) return undefined;
    const load = this.cellLoad();
    const B = this.cellBudget;
    const open = live.filter((s) => !this.busy(s));
    let pool = open.filter((s) => B <= 0 || load.get(s)! + cost <= B);
    if (pool.length === 0) pool = open.length > 0 ? open : live;
    const min = Math.min(...pool.map((s) => load.get(s)!));
    const ok = (s: string): boolean => pool.includes(s)
      && ((kind === 'footprint' && B > 0) || load.get(s)! <= min * this.s.imbalance + this.s.minMoveScore);
    for (const s of prefer) if (ok(s)) return s;
    const idx = (s: string): number => this.ids.indexOf(s);
    return [...pool].sort((a, b) => load.get(a)! - load.get(b)! || this.load(a) - this.load(b) || idx(a) - idx(b))[0];
  }

  private assign(cluster: string, cellKey: string): string {
    const slot = this.pickFor(1, this.neighbourOwners(cluster), 'neighbour');
    if (slot === undefined) return this.defaultId; // nobody live: answer, do not record
    this.owner.set(cluster, slot);
    this.lastUsed.set(cluster, this.now);
    // Counted at once (a reserved cell), so a burst of new clusters spreads.
    if (footprint(cellKey).length > 0) this.reserve(cellKey, cluster);
    return slot;
  }

  // ------------------------------------------------------------------ handover inputs

  /** The new peer reports cells loaded. True = the handover can go on now (run a pass). */
  noteLoaded(slot: string, cells: readonly string[]): boolean {
    const h = this.handover;
    if (!h || h.to !== slot || h.phase !== 'loading') return false;
    for (const c of cells) h.loaded.add(c);
    return h.cells.length > 0 && h.cells.every((c) => h.loaded.has(c));
  }

  /** The old peer stored a snapshot of a cell. True = every expected snapshot is in (run a pass). */
  noteSnapshot(slot: string, cellKey: string): boolean {
    const h = this.handover;
    if (!h || h.from !== slot || h.phase !== 'freezing' || !h.expect.has(cellKey)) return false;
    h.snapped.add(cellKey);
    return [...h.expect].every((c) => h.snapped.has(c));
  }

  get inFlight(): Readonly<{ cluster: string; from: string; to: string; phase: 'loading' | 'freezing' }> | undefined {
    const h = this.handover;
    return h ? { cluster: h.cluster, from: h.from, to: h.to, phase: h.phase } : undefined;
  }

  /** When the freeze phase must end at the latest (for a timer), or undefined. */
  get freezeDeadline(): number | undefined {
    const h = this.handover;
    return h && h.phase === 'freezing' ? h.freezeAt + this.s.snapshotTimeoutMs : undefined;
  }

  // ------------------------------------------------------------------ the pass

  /**
   * One scheduling step, called at the top of every anchor pass (and on the handover's own
   * events). Returns what the caller must do (send SimPrepare / SimFreeze, log, count).
   */
  step(now: number, input: StepInput): ClusterAction[] {
    this.now = now;
    const out: ClusterAction[] = [];
    this.live = new Set(input.live);
    for (const s of this.ids) {
      if (this.live.has(s)) this.deadSince.delete(s);
      else if (!this.deadSince.has(s)) this.deadSince.set(s, now);
    }

    // OT3-705: each cluster's cells as load (held + footprints + unexpired reservations).
    for (const [ck, r] of this.reserved) if (r.until <= now) this.reserved.delete(ck);
    this.cellsOf = new Map();
    const addCell = (c: string, ck: string): void => {
      let set = this.cellsOf.get(c);
      if (!set) { set = new Set(); this.cellsOf.set(c, set); }
      set.add(ck);
    };
    for (const [c, st] of input.clusters) {
      for (const ck of st.cells) addCell(c, ck);
      for (const ck of st.extra ?? []) addCell(c, ck);
    }
    for (const [ck, r] of this.reserved) addCell(r.cluster, ck);

    // Scores: held cells + 2 per player, scaled up when the peer is measurably slow.
    const factor = (s: string): number => {
      const sr = input.simReal?.(s);
      return sr === undefined || !Number.isFinite(sr) ? 1 : 1 / Math.min(1, Math.max(0.25, sr));
    };
    const weight = (st: ClusterStats): number => st.cells.length + 2 * st.players;
    const raw = new Map<string, number>(this.ids.map((s) => [s, 0]));
    for (const [c, st] of input.clusters) {
      this.lastUsed.set(c, now);
      const o = this.owner.get(c);
      if (o !== undefined) raw.set(o, (raw.get(o) ?? 0) + weight(st));
    }
    this.score = new Map(this.ids.map((s) => [s, (raw.get(s) ?? 0) * factor(s)]));

    // Forget clusters nobody has used for a while.
    for (const c of [...this.owner.keys()]) {
      if (input.clusters.has(c) || this.handover?.cluster === c) continue;
      if (now - (this.lastUsed.get(c) ?? now) >= this.s.forgetSec * 1000) {
        this.owner.delete(c); this.lastUsed.delete(c); this.cooldown.delete(c);
      }
    }

    // The handover in flight.
    const h = this.handover;
    if (h) {
      if (!this.live.has(h.to)) {
        this.handover = undefined;
        out.push({ kind: 'aborted', cluster: h.cluster, from: h.from, to: h.to, why: 'target peer down' });
      } else if (!this.live.has(h.from)) {
        // The old peer died mid-handover: the new one has been loading the cells, so it takes
        // them now rather than after the failover grace.
        this.handover = undefined;
        this.owner.set(h.cluster, h.to);
        this.cooldown.set(h.cluster, now + this.s.moveCooldownSec * 1000);
        out.push({ kind: 'moved', cluster: h.cluster, from: h.from, to: h.to, why: 'failover' });
      } else {
        if (h.phase === 'loading') {
          // Cells that joined the cluster since the start are waited for too.
          h.cells = input.clusters.get(h.cluster)?.cells ?? h.cells;
          const all = h.cells.every((c) => h.loaded.has(c));
          const late = now - h.startedAt >= this.s.loadTimeoutMs;
          if (all || late) {
            if (!all) h.timedOut = 'load';
            h.phase = 'freezing';
            h.freezeAt = now;
            h.expect = new Set(h.cells.filter((c) => input.heldBy?.(c) === h.from));
            if (h.expect.size > 0) out.push({ kind: 'freeze', cluster: h.cluster, from: h.from, to: h.to, cells: [...h.expect].sort() });
          }
        }
        if (this.handover && h.phase === 'freezing') {
          const all = [...h.expect].every((c) => h.snapped.has(c));
          if (all || now - h.freezeAt >= this.s.snapshotTimeoutMs) {
            if (!all) h.timedOut = 'snapshot';
            this.handover = undefined;
            this.owner.set(h.cluster, h.to);
            this.cooldown.set(h.cluster, now + this.s.moveCooldownSec * 1000);
            out.push({ kind: 'granted', cluster: h.cluster, from: h.from, to: h.to, gapMs: now - h.freezeAt,
              tookMs: now - h.startedAt, ...(h.timedOut ? { timedOut: h.timedOut } : {}) });
          }
        }
      }
    }

    // Failover: a slot dead past the grace loses its clusters to the live ones.
    for (const [slot, since] of this.deadSince) {
      if (now - since < this.s.failoverGraceSec * 1000) continue;
      for (const [c, o] of [...this.owner]) {
        if (o !== slot) continue;
        const to = this.pickFor(this.cellsOf.get(c)?.size ?? 0, this.neighbourOwners(c), 'neighbour', slot);
        if (to === undefined) break; // nobody live: they wait
        this.owner.set(c, to);
        this.score.set(to, this.load(to) + weight(input.clusters.get(c) ?? { cells: [], players: 0 }));
        out.push({ kind: 'moved', cluster: c, from: slot, to, why: 'failover' });
      }
    }

    // Rebalance. Not in a step that already moved a cluster: the scores above are from before it
    // (a grant followed at once by a second move chosen on the old gap); the next pass has them.
    const settled = !out.some((a) => a.kind === 'granted' || a.kind === 'moved');
    const relief = !this.handover && settled ? this.relieve(now, input) : undefined;
    if (relief) out.push(...this.begin(relief.cluster, relief.to, now, input));
    else if (!this.handover && settled && now - this.lastRebalance >= this.s.rebalanceSec * 1000) {
      this.lastRebalance = now;
      const plan = this.plan(now, input, factor, weight);
      if (plan) out.push(...this.begin(plan.cluster, plan.to, now, input));
    }
    return out;
  }

  /** OT3-705 RELIEF: a slot over cellBudget gives one cluster to the emptiest slot that stays
   *  under the budget with it (see RULES). Undefined = nothing to do (or nothing that fits). */
  private relieve(now: number, input: StepInput): { cluster: string; to: string } | undefined {
    const B = this.cellBudget;
    const live = this.liveSlots();
    if (B <= 0 || live.length < 2) return undefined;
    const load = this.cellLoad();
    const idx = (s: string): number => this.ids.indexOf(s);
    const hot = live.filter((s) => load.get(s)! > B).sort((a, b) => load.get(b)! - load.get(a)! || idx(a) - idx(b));
    for (const s of hot) {
      const to = live.filter((t) => t !== s && !this.busy(t))
        .sort((a, b) => load.get(a)! - load.get(b)! || idx(a) - idx(b))[0];
      if (to === undefined) return undefined;
      const need = load.get(s)! - B;
      let best: { cluster: string; rank: [number, number] } | undefined;
      for (const [c, cells] of this.cellsOf) {
        const w = cells.size;
        if (this.owner.get(c) !== s || w <= 0 || (this.cooldown.get(c) ?? 0) > now) continue;
        if (load.get(to)! + w >= B || load.get(to)! + w >= load.get(s)!) continue; // would only move the problem
        const st = input.clusters.get(c);
        const tier = !st || st.cells.length === 0 ? 0 : st.players === 0 ? 1 : 2; // cold, unoccupied, occupied
        const fit = w >= need ? w - need : 10_000 - w; // the smallest that is enough, else the largest
        const rank: [number, number] = [tier, fit];
        if (!best || rank[0] < best.rank[0] || (rank[0] === best.rank[0] && (rank[1] < best.rank[1]
          || (rank[1] === best.rank[1] && c < best.cluster)))) best = { cluster: c, rank };
      }
      if (best) return { cluster: best.cluster, to };
    }
    return undefined;
  }

  private plan(now: number, input: StepInput, factor: (s: string) => number, weight: (st: ClusterStats) => number): { cluster: string; to: string } | undefined {
    const live = this.liveSlots();
    if (live.length < 2) return undefined;
    const idx = (s: string): number => this.ids.indexOf(s);
    const sorted = [...live].sort((a, b) => this.load(a) - this.load(b) || idx(a) - idx(b));
    // Never onto a slot at its admission budget (its score can still be the lowest: the valve
    // counts held cells and measured sim/real, the score also counts players).
    const cold = sorted.find((s) => !this.busy(s)), hot = sorted[sorted.length - 1]!;
    if (cold === undefined || cold === hot) return undefined;
    const gap = this.load(hot) - this.load(cold);
    if (gap < this.s.minMoveScore || this.load(hot) <= this.load(cold) * this.s.imbalance) return undefined;
    let best: { cluster: string; rank: number } | undefined;
    const cells = this.cellLoad();
    for (const [c, st] of input.clusters) {
      if (this.owner.get(c) !== hot || (this.cooldown.get(c) ?? 0) > now) continue;
      const w = weight(st) * factor(hot);
      if (w <= 0 || w > gap / 2) continue; // moving it would just swap which slot is hot
      // OT3-705: never push the target to its cell budget (the valve would call it busy).
      if (this.cellBudget > 0 && cells.get(cold)! + (this.cellsOf.get(c)?.size ?? 0) >= this.cellBudget) continue;
      const rank = w * (st.players === 0 ? 2 : 1);
      if (!best || rank > best.rank || (rank === best.rank && c < best.cluster)) best = { cluster: c, rank };
    }
    return best ? { cluster: best.cluster, to: cold } : undefined;
  }

  /** Start moving a cluster (rebalance, or an operator/test asking). One handover at a time. */
  begin(cluster: string, to: string, now: number, input: Pick<StepInput, 'clusters'>): ClusterAction[] {
    const from = this.owner.get(cluster);
    if (from === undefined || from === to || this.handover || !this.ids.includes(to)) return [];
    const st = input.clusters.get(cluster);
    // Cold only when nothing is simulated there (no held cell) or nobody simulates it (the old
    // peer is gone). Held cells with no player in them are a neighbour's ring: handed over.
    if (!st || st.cells.length === 0 || !this.live.has(from)) {
      this.owner.set(cluster, to);
      this.cooldown.set(cluster, now + this.s.moveCooldownSec * 1000);
      return [{ kind: 'moved', cluster, from, to, why: 'cold' }];
    }
    this.handover = {
      cluster, from, to, phase: 'loading', startedAt: now, freezeAt: 0, cells: [...st.cells],
      loaded: new Set(), expect: new Set(), snapped: new Set(),
    };
    return [{ kind: 'prepare', cluster, from, to, cells: [...st.cells].sort() }];
  }

  status(now = this.now): ClusterStatus {
    const count = new Map<string, number>();
    for (const o of this.owner.values()) count.set(o, (count.get(o) ?? 0) + 1);
    const cells = this.cellLoad();
    const h = this.handover;
    return {
      slots: this.ids.map((slot) => ({ slot, live: this.live.has(slot), clusters: count.get(slot) ?? 0,
        score: Math.round(this.load(slot) * 10) / 10, cells: cells.get(slot) ?? 0 })),
      ...(h ? { handover: { cluster: h.cluster, from: h.from, to: h.to, phase: h.phase, ageMs: now - h.startedAt } } : {}),
    };
  }
}
