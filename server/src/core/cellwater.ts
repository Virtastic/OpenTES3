// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-534: interior water levels, so a respawn point is never under water.
//
// cell-water.json (tools/cell-water.mjs, part of every table set: tools/build-tables.sh) lists
// each interior with a water surface, its level, and the points doors and travel land you at in
// it. An exterior's surface is z = 0 everywhere (respawn.ts surfaces those itself); an interior's
// is its own, and an arrival can be below it (Vivec, Telvanni Underworks: the grate lands at
// z = -123 under water at 0). A recorded settlement or shrine there brought the dead back under
// water, to drown again in a loop. A cell the table does not list (no water, mod content, or no
// table at all) is taken as dry: the behaviour before this table.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { log } from '../log';

export const CELL_WATER_FILE = 'cell-water.json';
/** How far below the surface a point may be and still count as dry: wading, not swimming. */
export const UNDERWATER_SLOP = 32;

export type Point = { cellKey: string; x: number; y: number; z: number };

export class CellWater {
  private readonly water = new Map<string, number>();
  private readonly arrivals = new Map<string, [number, number, number][]>();

  constructor(doc: { water?: Record<string, unknown>; arrivals?: Record<string, unknown> }) {
    for (const [cell, level] of Object.entries(doc.water ?? {})) {
      if (typeof level === 'number' && Number.isFinite(level)) this.water.set(cell.toLowerCase(), level);
    }
    for (const [cell, pts] of Object.entries(doc.arrivals ?? {})) {
      if (!Array.isArray(pts)) continue;
      const ok = pts.filter((p): p is [number, number, number] =>
        Array.isArray(p) && p.length >= 3 && p.slice(0, 3).every((v) => typeof v === 'number' && Number.isFinite(v)));
      if (ok.length) this.arrivals.set(cell.toLowerCase(), ok);
    }
  }

  get size(): number { return this.water.size; }

  /** The table in `dir`, or undefined (absent or unreadable: every interior is taken as dry). */
  static load(dir: string): CellWater | undefined {
    const p = join(dir, CELL_WATER_FILE);
    if (!existsSync(p)) return undefined;
    try {
      const t = new CellWater(JSON.parse(readFileSync(p, 'utf8')) as { water?: Record<string, unknown>; arrivals?: Record<string, unknown> });
      log('info', 'content_table.cell_water', { cells: t.size, withArrivals: t.arrivals.size });
      return t;
    } catch (err) {
      log('error', 'content_table.bad_cell_water', { file: p, error: String(err) });
      return undefined;
    }
  }

  /** The water level of an interior, or undefined (no water, or not listed). */
  levelOf(cellKey: string): number | undefined { return this.water.get(cellKey.toLowerCase()); }

  /** True when `z` in `cellKey` is under the cell's water (by more than UNDERWATER_SLOP). */
  underwater(cellKey: string, z: number): boolean {
    const w = this.levelOf(cellKey);
    return w !== undefined && z < w - UNDERWATER_SLOP;
  }

  /** `p` when it is dry; else the nearest arrival point above the water in the same cell;
   *  else undefined (the cell has no dry arrival: the caller picks another place). */
  dry<P extends Point>(p: P): P | undefined {
    if (!this.underwater(p.cellKey, p.z)) return p;
    let best: [number, number, number] | undefined, bestD = Infinity;
    for (const a of this.arrivals.get(p.cellKey.toLowerCase()) ?? []) {
      if (this.underwater(p.cellKey, a[2])) continue;
      const d = (a[0] - p.x) ** 2 + (a[1] - p.y) ** 2 + (a[2] - p.z) ** 2;
      if (d < bestD) { bestD = d; best = a; }
    }
    return best ? { ...p, x: best[0], y: best[1], z: best[2] } : undefined;
  }
}
