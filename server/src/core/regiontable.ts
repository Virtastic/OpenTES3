// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-582: the weather regions of the content (weather-regions.json, tools/weather-regions.mjs,
// part of every table set: tools/build-tables.sh). Which regions exist, each one's weather chances,
// and the region of every exterior cell and every interior with a sky. core/weather.ts judges a client's region declaration and
// its region weather by it. No table (an image built without game data) = no region is judged by
// content, only by the world-wide and per-account bounds (the behaviour before this table).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { log } from '../log';

export const WEATHER_REGIONS_FILE = 'weather-regions.json';

export class RegionTable {
  private readonly chances = new Map<string, number[]>();
  private readonly cells = new Map<string, string>();

  constructor(doc: { regions?: Record<string, unknown>; cells?: Record<string, unknown> }) {
    for (const [id, c] of Object.entries(doc.regions ?? {})) {
      this.chances.set(id.toLowerCase(), Array.isArray(c) ? c.map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)) : []);
    }
    for (const [cell, id] of Object.entries(doc.cells ?? {})) {
      if (typeof id === 'string' && id) this.cells.set(cell, id.toLowerCase());
    }
  }

  get size(): number { return this.chances.size; }

  /** The table in `dir`, or undefined (absent or unreadable: no region is judged by content). */
  static load(dir: string): RegionTable | undefined {
    const p = join(dir, WEATHER_REGIONS_FILE);
    if (!existsSync(p)) return undefined;
    try {
      const t = new RegionTable(JSON.parse(readFileSync(p, 'utf8')) as { regions?: Record<string, unknown>; cells?: Record<string, unknown> });
      if (t.size === 0) return undefined;
      log('info', 'content_table.weather_regions', { regions: t.size, cells: t.cells.size });
      return t;
    } catch (err) {
      log('error', 'content_table.bad_weather_regions', { file: p, error: String(err) });
      return undefined;
    }
  }

  /** A region the content has (any case). */
  has(region: string): boolean { return this.chances.has(region.toLowerCase()); }

  /** The region of an exterior cell ("x,y") or an interior with a sky (Mournhold's streets, by name:
   *  finding 721), lowercased; undefined for any other interior or a cell with none. */
  regionOfCell(cellKey: string | undefined): string | undefined {
    return cellKey === undefined ? undefined : this.cells.get(cellKey);
  }

  /** The region's base chance (0..100) of weather `id` (the client's 0-based index); 0 when unlisted. */
  chance(region: string, id: number): number {
    return this.chances.get(region.toLowerCase())?.[id] ?? 0;
  }
}
