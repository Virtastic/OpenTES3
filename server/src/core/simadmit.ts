// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-308: THE SIM PEER'S ADMISSION VALVE. maxPlayers counts heads, but what a peer pays for is
// the AREA its players cover: every player standing apart from the others is one more 3x3 of
// cells the peer loads and ticks (AI, physics, navmesh) on one mostly single-threaded engine.
// The capacity soak (docs/CAPACITY-2026-11-16.md) measured it: 30 bots in one Balmora cell held
// 9 cells at sim/real 1.0 and 0.44 of a core; 30 bots on 20 separate cells held 162 cells,
// pegged the peer at 103 % of a core and ran the world at 0.61 of real time (NPCs at 60 % speed,
// puppets lagging) for EVERYONE, not only for the newcomers.
//
// So the valve refuses a NEW ENTRY that would add cells while a peer is at its budget:
//  * a region (peer) is BUSY when it holds at least `heldCellsPerPeer` cells, or its measured
//    sim/real over the last `windowMs` (peers/peerload.ts recent(), at least MIN_FRAMES frames)
//    is under `minSimReal`. It stays busy until held < 90 % of the budget AND sim/real is back
//    at `minSimReal + 0.05` (hysteresis: no flapping at the line).
//  * an entry into a cell the peer ALREADY HOLDS is always admitted: it costs the peer one avatar,
//    not a grid, and it is what a reconnect looks like (the cell is held for anchorIdleSec).
//  * otherwise, while the region the entry would land in is busy, it is refused with the
//    TRANSIENT SERVER_FULL (net.lua redials on its backoff ladder, a resume ticket is parked):
//    in effect a queue that drains as players gather or leave. With [simPeer.cluster] an entry
//    is judged against EVERY slot (OT3-705) and refused only when every slot is busy: a patch no
//    slot owns, or a cold one on a busy slot, goes to a slot with room (ClusterMap.place), and
//    a slot pushed over its budget by an entry into its warm patch sheds a cluster in the next
//    pass (ClusterMap relief).
// Players already in the world are never touched. Staff (rank >= 1) always enter.
//
// OT3-704: WHAT AN ENTRY IS, AND WHAT IS HELD. The scale100 spread100 soak admitted all 100 bots
// while the one peer fell to sim/real 0.135, for two reasons, both fixed here:
//  * the valve was asked only at Ready, and a new character (or a lost position) has no cell
//    there: it was judged against an idle world and then PLACED itself anywhere, a path the valve
//    never saw. Now an entry with no cell at Ready is judged at its FIRST PLACEMENT (the first
//    PlayerCellChange of the session, connection.ts), which is where the grid is loaded. A chargen
//    room costs the peer nothing (it never simulates them) and is admitted.
//  * "held" was the peer's claims, which follow the anchor pass (1.5 s past a join, then the
//    peer's load): 100 joins in 1.4 s were all judged against 0 held cells. Now a region's held
//    cells are its claims PLUS the footprint of every player standing in it (projectHeld below):
//    an admitted entry counts against the budget the moment it is placed, and an entry into an
//    area someone already stands in is "held" before the peer has claimed it.
//
// Finding 2152: the wait had no end and no name in the log (ValveWaiters below; [simPeer] admitMaxWaitMin, /live admit*).
//
// Both thresholds 0 (the default) = off: the world behaves exactly as before.

import { isChargenCell, parseExterior } from './movement';
import { PEER_STEP_MS } from '../peers/peerload';

export interface SimAdmitSettings {
  /** Busy at this many held cells on one peer. 0 = no cell budget. */
  heldCellsPerPeer: number;
  /** Busy while the peer's recent sim/real is under this. 0 = no sim/real gate. */
  minSimReal: number;
  /** The sim/real window (ms). */
  windowMs: number;
}

export const SIM_ADMIT_DEFAULTS: Readonly<SimAdmitSettings> = { heldCellsPerPeer: 0, minSimReal: 0, windowMs: 30_000 };
/** Fewer frames than this in the window = no verdict from sim/real (a peer just started), unless they fill
 *  most of it: finding 1039, a world at 0.136 has 82 frames in 30 s, and the valve took that for "too few". */
export const MIN_FRAMES = 100;
const MIN_COVERED = 2 / 3;
const CLEAR_CELLS = 0.9;
const CLEAR_SIM_REAL = 0.05;

export interface RegionLoad {
  region: string;
  heldCells: number;
  /** peerLoad.recent(region, now, windowMs); undefined = no sample. */
  recent?: { frames: number; simReal: number };
}

export interface AdmitQuery {
  /** The cell the entry lands in (undefined = unknown: a new character, a lost position). */
  cellKey?: string;
  /** Does a peer already hold that cell? */
  held: boolean;
  /** Staff rank (>= 1 bypasses). */
  rank: number;
  /** The region the cell belongs to; undefined = judge every region (a cluster: least loaded). */
  region?: string;
  loads: RegionLoad[];
}

export type AdmitVerdict = { ok: true } | { ok: false; region: string; why: 'cells' | 'sim_real'; detail: string };

/** OT3-704: the cells a player standing in `cellKey` makes a peer load: the 3x3 around an
 *  exterior (server.ts simPeerPass's ring at ringMargin 0, an upper bound with a margin), the
 *  cell itself for an interior, nothing for a chargen room (never simulated by the peer). */
export function footprint(cellKey: string): string[] {
  if (isChargenCell(cellKey)) return [];
  const e = parseExterior(cellKey);
  if (!e) return [cellKey];
  const out: string[] = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const n = `${e.x + dx},${e.y + dy}`;
      if (!isChargenCell(n)) out.push(n);
    }
  }
  return out;
}

/** OT3-704: each region's held cells as the valve counts them: what its peer has claimed, plus
 *  the footprint of every player standing in the world (`occupied`: their cells), each cell to
 *  the region `regionOfCell` gives it (undefined = no owner yet: counted nowhere). Lag-free: a
 *  player counts the moment their position is known, not after the anchor pass and the peer's load. */
export function projectHeld(
  claimed: ReadonlyMap<string, Iterable<string>>,
  occupied: Iterable<string>,
  regionOfCell: (cellKey: string) => string | undefined,
): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const [r, cells] of claimed) out.set(r, new Set(cells));
  const seen = new Set<string>();
  for (const ck of occupied) {
    if (seen.has(ck)) continue;
    seen.add(ck);
    for (const n of footprint(ck)) {
      const r = regionOfCell(n);
      if (r === undefined) continue;
      let set = out.get(r);
      if (!set) { set = new Set(); out.set(r, set); }
      set.add(n);
    }
  }
  return out;
}

export class SimAdmission {
  private readonly busy = new Map<string, 'cells' | 'sim_real'>();

  constructor(private readonly s: SimAdmitSettings) {}

  get enabled(): boolean { return this.s.heldCellsPerPeer > 0 || this.s.minSimReal > 0; }

  /** Update and return a region's busy state (hysteresis). */
  judge(l: RegionLoad): 'cells' | 'sim_real' | undefined {
    const was = this.busy.get(l.region);
    const budget = this.s.heldCellsPerPeer;
    // OT3-1063 finding 551: a peer that holds nothing is not busy, whatever its last seconds of load
    // looked like (sim/real is judged for the players it would slow down, and there are none).
    const sr = l.heldCells > 0 && l.recent !== undefined && l.recent.simReal > 0
      && (l.recent.frames >= MIN_FRAMES || l.recent.frames * PEER_STEP_MS / l.recent.simReal >= this.s.windowMs * MIN_COVERED) ? l.recent.simReal : undefined;
    let now: 'cells' | 'sim_real' | undefined;
    // OT3-1063 finding 659: holding nothing, it slows nobody down: its last half minute is the load of
    // the cells somebody has just left (live: the only player of an empty world was sent to the queue).
    if (l.heldCells === 0) { this.busy.delete(l.region); return undefined; }
    if (budget > 0 && l.heldCells >= budget) now = 'cells';
    else if (this.s.minSimReal > 0 && sr !== undefined && sr < this.s.minSimReal) now = 'sim_real';
    else if (was !== undefined) {
      const cellsClear = budget <= 0 || l.heldCells < budget * CLEAR_CELLS;
      const srClear = this.s.minSimReal <= 0 || sr === undefined || sr >= this.s.minSimReal + CLEAR_SIM_REAL - 1e-9;
      if (!(cellsClear && srClear)) now = was;
    }
    if (now === undefined) this.busy.delete(l.region); else this.busy.set(l.region, now);
    return now;
  }

  admit(q: AdmitQuery): AdmitVerdict {
    if (!this.enabled) return { ok: true };
    // Judge every region every time, so each one's hysteresis follows its load even when nobody
    // asks about it specifically.
    const states = new Map(q.loads.map((l) => [l.region, this.judge(l)] as const));
    if (q.rank >= 1 || q.held) return { ok: true };
    const pick = (r: string, why: 'cells' | 'sim_real'): AdmitVerdict => ({
      ok: false, region: r, why,
      detail: 'The world is busy right now: its simulation is at capacity in the areas players are in. '
        + 'You are in the queue and will be let in automatically in a moment.',
    });
    if (q.region !== undefined) {
      const why = states.get(q.region);
      return why === undefined ? { ok: true } : pick(q.region, why);
    }
    if (states.size === 0) return { ok: true };
    for (const why of states.values()) if (why === undefined) return { ok: true };
    const [r, why] = [...states.entries()][0]!;
    return pick(r, why!);
  }

  /** Regions currently busy (for /status and the metrics gauge). */
  busyRegions(): string[] { return [...this.busy.keys()]; }
}

interface Waiter { name: string; cellKey: string | null; since: number; last: number }

/**
 * Finding 2152: WHO WAITS AT THE VALVE, AND SINCE WHEN. Nobody inside is ever sent away and everybody inside may walk on into a
 * new area, so on a full evening the peer stays over its budget for hours. Whoever comes back to a character that stands in a
 * lonely place was then refused every few seconds with "in a moment", with no end, while a new character always got in; and
 * the log had one line a minute that named nobody.
 *
 * Each dial of the wait is a new session, so the row is the character's: made by the first refusal, gone when they are in or
 * have not dialled for GONE_MS (a hidden tab dials once a minute).
 *
 * `letIn` is the end of the wait ([simPeer] admitMaxWaitMin, 0 = none): whoever has waited that long comes in although the peer
 * is busy, the longest wait first and one every LET_IN_EVERY_MS, so the world never pays for all of them at once.
 */
export class ValveWaiters {
  static readonly GONE_MS = 180_000;
  static readonly LET_IN_EVERY_MS = 30_000;
  /** Heard from this lately = still dialling (every 4 to 8 s): who has closed the page holds nobody up. */
  static readonly DIALS_MS = 20_000;
  private readonly rows = new Map<string, Waiter>();
  private lastLetIn = -Infinity;

  /** Refused at `now`. True = a new wait (worth a line in the log). */
  refused(charId: string, name: string, cellKey: string | undefined, now: number): boolean {
    this.prune(now);
    const r = this.rows.get(charId);
    if (r) { r.last = now; r.cellKey = cellKey ?? null; return false; }
    this.rows.set(charId, { name, cellKey: cellKey ?? null, since: now, last: now });
    return true;
  }

  /** They are in: how long they had waited (ms), undefined = they had not. */
  entered(charId: string, now: number): number | undefined {
    this.prune(now);
    const r = this.rows.get(charId);
    this.rows.delete(charId);
    return r && now - r.since;
  }

  /** Has `charId` waited `maxWaitMs`, and is it their turn? True takes the turn. */
  letIn(charId: string, maxWaitMs: number, now: number): boolean {
    this.prune(now);
    const r = this.rows.get(charId);
    if (!r || maxWaitMs <= 0 || now - r.since < maxWaitMs || now - this.lastLetIn < ValveWaiters.LET_IN_EVERY_MS) return false;
    for (const o of this.rows.values()) if (o.since < r.since && now - o.last <= ValveWaiters.DIALS_MS) return false;
    this.lastLetIn = now;
    return true;
  }

  /** Who waits now, the longest first. */
  list(now: number): { name: string; cellKey: string | null; waitedSec: number }[] {
    this.prune(now);
    return [...this.rows.values()].sort((a, b) => a.since - b.since)
      .map((r) => ({ name: r.name, cellKey: r.cellKey, waitedSec: Math.round((now - r.since) / 1000) }));
  }

  private prune(now: number): void {
    for (const [k, r] of this.rows) if (now - r.last > ValveWaiters.GONE_MS) this.rows.delete(k);
  }
}
