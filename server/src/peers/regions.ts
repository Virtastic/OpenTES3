// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// REGIONS: which sim peer owns which cell (OT3-77 / OT3-202).
//
// One world used to mean one single-threaded peer, and that peer is the ceiling (fixed 1/20 s
// step; a frame over 50 ms slows sim time for everyone). A region is a slice of the map with
// its own peer. This file is the pure part: the map from cell -> region, the split of one
// world-wide anchor set into per-region SimAnchors, and the diff that decides whether a
// SimAnchors message is worth sending. server.ts owns the processes and the sockets.
//
// RULES
//  * Every cell belongs to EXACTLY ONE region (regionOf is total). Authority for a cell is only
//    ever granted to that region's peer, so a creature is simulated by one peer at a time.
//  * An exterior belongs to the first region whose rectangle holds it; the rest go to the
//    default region. An interior belongs to the region of its DOOR (the exterior cell the
//    player came in from, learned on first entry or given in the static table); an interior
//    with no known door goes to the default region.
//  * With no regions configured there is exactly one region, 'world', which owns everything,
//    so a single-region deployment behaves as it did before this file existed.
//  * A player near a border is an ANCHOR for every region that owns a cell of their 3x3 ring,
//    so each peer loads (and ticks) the cells it owns next to that player. The ring cell
//    across the border is loaded by both but CLAIMED only by its owner.

import { parseExterior } from '../core/movement';

export const DEFAULT_REGION = 'world';

/** Inclusive exterior grid rectangle. */
export interface Rect { x0: number; y0: number; x1: number; y1: number }
export interface RegionDef { id: string; rects: Rect[] }
export type Pos = { x: number; y: number; z: number };
/** An anchor on the wire. `idle` (OT3-288): held only by the idle hold, nobody in it; the peer
 *  keeps that one cell loaded and nothing around it. Absent = a live anchor. */
export type Anchor = Pos & { idle?: true };
export type AnchorPlayer = Anchor & { cellKey: string };

/** Who owns which cell: the static hand-cut RegionMap below, or the load-driven ClusterMap
 *  (peers/cluster.ts, OT3-501). Everything downstream (partitionAnchors, peersNear, the anchor
 *  pass) reads ownership through this, so both behave the same way to it. */
export interface CellOwnership {
  readonly ids: string[];
  readonly size: number;
  readonly defaultId: string;
  regionOf(cellKey: string): string;
  regionsNear(cellKey: string): string[];
  regionsTouching(cellKey: string): string[];
  learnDoor(interior: string, exteriorCell: string): boolean;
  doorOf(interior: string): string | undefined;
  /** OT3-501: every region that must LOAD this cell, owner first: the owner, plus a peer it is
   *  being handed to (which loads it before it is granted). Absent = just the owner. */
  loadersOf?(cellKey: string): string[];
}

const REGION_ID = /^[A-Za-z0-9_-]{1,32}$/;

export class RegionMap implements CellOwnership {
  private readonly defs: RegionDef[];
  private readonly doors = new Map<string, string>(); // interior cellKey -> exterior cellKey
  readonly defaultId: string;

  /**
   * @param defs   hand-cut regions in priority order; the FIRST is also the default owner of
   *               every exterior no rectangle claims. Empty = one region, 'world'.
   * @param doors  static interior -> exterior door cell table (wins over what is learned).
   */
  constructor(defs: RegionDef[] = [], doors: Record<string, string> = {}) {
    const seen = new Set<string>();
    for (const d of defs) {
      if (!REGION_ID.test(d.id)) throw new Error(`region id "${d.id}" must be 1-32 of A-Z a-z 0-9 _ -`);
      if (seen.has(d.id)) throw new Error(`duplicate region id "${d.id}"`);
      seen.add(d.id);
      for (const r of d.rects) {
        if (![r.x0, r.y0, r.x1, r.y1].every(Number.isInteger) || r.x0 > r.x1 || r.y0 > r.y1) {
          throw new Error(`region "${d.id}" has a bad rectangle ${JSON.stringify(r)}`);
        }
      }
    }
    this.defs = defs.length > 0 ? defs.map((d) => ({ id: d.id, rects: d.rects.map((r) => ({ ...r })) }))
      : [{ id: DEFAULT_REGION, rects: [] }];
    this.defaultId = this.defs[0]!.id;
    for (const [k, v] of Object.entries(doors)) this.doors.set(k, v);
  }

  /** Region ids, default first. */
  get ids(): string[] { return this.defs.map((d) => d.id); }
  get size(): number { return this.defs.length; }

  /** Remember the exterior an interior was entered from. The first door seen wins, so an
   *  interior never changes owner under a holder mid-session. Returns true if it was new. */
  learnDoor(interior: string, exteriorCell: string): boolean {
    if (parseExterior(interior) || !parseExterior(exteriorCell) || this.doors.has(interior)) return false;
    this.doors.set(interior, exteriorCell);
    return true;
  }

  doorOf(interior: string): string | undefined { return this.doors.get(interior); }

  private exteriorRegion(x: number, y: number): string {
    for (const d of this.defs) {
      for (const r of d.rects) if (x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1) return d.id;
    }
    return this.defaultId;
  }

  /** The one region that owns this cell. Total: unknown cells go to the default region. */
  regionOf(cellKey: string): string {
    const e = parseExterior(cellKey);
    if (e) return this.exteriorRegion(e.x, e.y);
    const door = this.doors.get(cellKey);
    const de = door !== undefined ? parseExterior(door) : null;
    return de ? this.exteriorRegion(de.x, de.y) : this.defaultId;
  }

  /** OT3-204: the regions whose peers keep an avatar of a player standing in this cell: the
   *  owner FIRST (its peer is the one canonical author), then every other region owning a cell
   *  of the 3x3 ring (each loads that ring, and its creatures fight the player there). */
  regionsNear(cellKey: string): string[] {
    const own = this.regionOf(cellKey);
    return [own, ...this.regionsTouching(cellKey).filter((r) => r !== own)];
  }

  /** Regions owning any cell of the 3x3 ring around an exterior (or the interior's own). */
  regionsTouching(cellKey: string): string[] {
    const e = parseExterior(cellKey);
    if (!e) return [this.regionOf(cellKey)];
    const out = new Set<string>();
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) out.add(this.exteriorRegion(e.x + dx, e.y + dy));
    return [...out];
  }
}

/**
 * Parse `[[simPeer.regions]]` (id, rects = [[x0,y0,x1,y1], ...]). Throws on a malformed entry
 * so a bad config fails at boot rather than leaving cells unowned.
 */
export function parseRegionDefs(raw: unknown): RegionDef[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw new Error('[simPeer].regions must be an array of tables');
  return raw.map((r, i) => {
    const o = r as { id?: unknown; rects?: unknown };
    if (typeof o.id !== 'string') throw new Error(`[[simPeer.regions]] #${i + 1} needs a string id`);
    if (!Array.isArray(o.rects)) throw new Error(`region "${o.id}" needs rects = [[x0,y0,x1,y1], ...]`);
    const rects = o.rects.map((q): Rect => {
      if (!Array.isArray(q) || q.length !== 4 || !q.every((n) => typeof n === 'number')) {
        throw new Error(`region "${o.id}": each rect is [x0, y0, x1, y1]`);
      }
      return { x0: q[0] as number, y0: q[1] as number, x1: q[2] as number, y1: q[3] as number };
    });
    return { id: o.id, rects };
  });
}

export interface RegionAnchors {
  /** Player positions this peer must tick around (and idle-held cells, flagged). */
  anchors: Anchor[];
  /** Interiors this peer holds, by name. */
  interiors: string[];
  /** Held cells (exteriors + ring + interiors) whose authority belongs to this peer. */
  claim: string[];
}

/**
 * Split a world-wide anchor set into per-region SimAnchors. Every region id is present in the
 * result (empty = holds nothing). `held` is every cell to simulate (occupied, idle-held, ring).
 * A player anchors EVERY region owning a cell in their ring, so the border is loaded on both
 * sides; a cell is claimed only by its single owner.
 */
export function partitionAnchors(
  map: CellOwnership,
  players: AnchorPlayer[],
  held: Iterable<string>,
): Map<string, RegionAnchors> {
  const out = new Map<string, RegionAnchors>();
  for (const id of map.ids) out.set(id, { anchors: [], interiors: [], claim: [] });
  for (const ck of held) {
    const owner = map.regionOf(ck);
    const slot = out.get(owner)!;
    slot.claim.push(ck);
    const interior = !parseExterior(ck);
    if (interior) slot.interiors.push(ck);
    // OT3-501: a peer a cluster is being handed to loads its interiors before it claims them.
    if (interior && map.loadersOf) {
      for (const r of map.loadersOf(ck)) if (r !== owner) out.get(r)?.interiors.push(ck);
    }
  }
  for (const p of players) {
    if (!parseExterior(p.cellKey)) continue;
    // An idle anchor holds only its own cell, so only that cell's region hears of it (and,
    // OT3-501, a peer that cell is being handed to).
    if (p.idle) {
      const rs = map.loadersOf ? map.loadersOf(p.cellKey) : [map.regionOf(p.cellKey)];
      for (const r of rs) out.get(r)?.anchors.push({ x: p.x, y: p.y, z: p.z, idle: true });
      continue;
    }
    for (const r of map.regionsTouching(p.cellKey)) out.get(r)!.anchors.push({ x: p.x, y: p.y, z: p.z });
  }
  for (const v of out.values()) {
    v.claim.sort();
    v.interiors.sort();
    v.anchors.sort((p, q) => p.x - q.x || p.y - q.y || p.z - q.z);
  }
  return out;
}

/** How far an anchor may drift (world units) before a resend is worth it. The engine's
 *  processing range is 7168 u; 512 u of staleness is invisible and cuts the message rate. */
export const ANCHOR_DRIFT_UNITS = 512;

/** One exterior cell, in world units (Morrowind; the engine's SimAnchorGrid::sCellSize). */
export const EXTERIOR_CELL_UNITS = 8192;
/** OT3-500: the engine's `actors processing range`. A ring margin under it would leave a cell
 *  unloaded on the peer whose actors a player's own engine still runs. */
export const PROCESSING_RANGE_UNITS = 7168;
/** OT3-500: what the PEER adds to [simPeer] ringMargin. Its anchor positions may lag the server's
 *  by up to ANCHOR_DRIFT_UNITS (no resend under that), so it loads a superset of what the server
 *  holds: a cell the server claims is always loaded there, never claimed-but-absent (its record
 *  would resolve no refs and its actors would stand frozen on every screen). */
export const RING_MARGIN_PEER_SLACK = ANCHOR_DRIFT_UNITS + 64;

/** The exterior cell a world position falls in (floor, like ESM::positionToExteriorCellLocation). */
export function cellOfPosition(x: number, y: number): { x: number; y: number } {
  return { x: Math.floor(x / EXTERIOR_CELL_UNITS), y: Math.floor(y / EXTERIOR_CELL_UNITS) };
}

/**
 * OT3-500 RING COST. The cells a live anchor at (x, y) loads: its own cell plus each of the 8
 * around it whose nearest point lies within `margin` units of the anchor (horizontal). margin <= 0
 * = the full 3x3, which is what the engine did before and still does by default. A player at a
 * cell's centre is 4096 u from every edge and ~5793 u from every corner, so with a margin at or
 * over the processing range nothing is dropped there; near a corner the far 5 go.
 *
 * The engine mirrors this exactly (SimAnchorGrid::ringCells, apps/openmw/mwworld/simanchorgrid.hpp)
 * with margin + RING_MARGIN_PEER_SLACK. Keep the two in step: tests on both sides use the same
 * vectors (test/regions.test.ts, apps/openmw_tests/mwworld/testsimanchorgrid.cpp).
 */
export function ringCells(x: number, y: number, margin: number): string[] {
  const c = cellOfPosition(x, y);
  const out: string[] = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      if (margin > 0 && (dx !== 0 || dy !== 0)) {
        // Distance from the point to the neighbour's square, per axis (0 when inside its span).
        const x0 = (c.x + dx) * EXTERIOR_CELL_UNITS, x1 = x0 + EXTERIOR_CELL_UNITS;
        const y0 = (c.y + dy) * EXTERIOR_CELL_UNITS, y1 = y0 + EXTERIOR_CELL_UNITS;
        const ex = x < x0 ? x0 - x : x > x1 ? x - x1 : 0;
        const ey = y < y0 ? y0 - y : y > y1 ? y - y1 : 0;
        if (ex * ex + ey * ey > margin * margin) continue;
      }
      out.push(`${c.x + dx},${c.y + dy}`);
    }
  }
  return out;
}
/** A resend even when nothing moved, so a peer that missed a message converges. */
export const ANCHOR_HEARTBEAT_MS = 6_000;

/**
 * Decides whether a SimAnchors message must go out. Membership changes (an anchor appears or
 * goes, an interior appears or goes) send at once; drift under ANCHOR_DRIFT_UNITS does not; a
 * heartbeat resends the lot. Pure bookkeeping: the caller still sends the FULL list, because
 * the peer replaces its anchor set wholesale (Scene::setSimAnchors).
 */
export class AnchorSender {
  private last?: { anchors: Anchor[]; interiors: string; at: number };

  /** Forget what was sent (a new peer process starts from nothing). */
  reset(): void { this.last = undefined; }

  shouldSend(next: { anchors: Anchor[]; interiors: string[] }, now: number, force = false): boolean {
    const interiors = next.interiors.join('\n');
    const prev = this.last;
    let send = force || prev === undefined || prev.interiors !== interiors
      || prev.anchors.length !== next.anchors.length || now - prev.at >= ANCHOR_HEARTBEAT_MS;
    if (!send && prev) {
      // Same count, same order (the list is sorted): compare pairwise. A sort flip from a small
      // move is harmless, it just sends.
      for (let i = 0; i < next.anchors.length; i++) {
        const a = prev.anchors[i]!, b = next.anchors[i]!;
        // An anchor going idle (or live again) changes what the peer loads: always a send.
        if (a.idle !== b.idle || Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) > ANCHOR_DRIFT_UNITS) { send = true; break; }
      }
    }
    if (send) this.last = { anchors: next.anchors.map((a) => ({ ...a })), interiors, at: now };
    return send;
  }
}
