// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-582: the WEATHER REGION table. Every REGN record (its id and its weather chances) and the
// region of every exterior cell, and of every interior with a sky (Mournhold's streets). The server
// reads it (src/core/regiontable.ts) so a region a client
// declares is one the content has, and is the region of the cell the server has the player in;
// without it region names were free strings that filled the world's persisted 256-region bound
// and let a client claim the weather of a region it was nowhere near.
//
//   node tools/weather-regions.mjs --out weather-regions.json --content-list <file> [--encoding win1252]
//   node tools/weather-regions.mjs --out weather-regions.json --data-dir <Data Files>
//
// Output: { "regions": { "<id>": [chance, ...] }, "cells": { "<x>,<y>" | "<interior name>": "<id>" } }
// Ids are lowercased. Chances follow WEAT, one byte per weather in the engine's record order (clear,
// cloudy, foggy, overcast, rain, thunder, ash, blight, then Bloodmoon's snow, blizzard): the same
// 0-based index the client says a weather by (world.lua buildWeatherIndex). A later file's REGN
// replaces the chances; a later CELL record without RGNN keeps the region it had.
import { writeFileSync } from 'node:fs';
import { readRecords, zstr, sub } from './esm-reader.mjs';
import { takeContentArgs } from './content-args.mjs';

const INTERIOR = 0x01, LIKE_EXTERIOR = 0x80; // CELL DATA flags

/** Build the table from TES3 files (in load order). Pure apart from reading the files. */
export function buildWeatherRegions(files) {
  const regions = new Map();
  const cells = new Map();
  for (const f of files) for (const r of readRecords(f)) {
    if (r.type === 'REGN') {
      const id = zstr(sub(r, 'NAME')).toLowerCase();
      if (!id) continue;
      const w = sub(r, 'WEAT');
      regions.set(id, w ? [...w.subarray(0, 10)] : (regions.get(id) ?? []));
      continue;
    }
    if (r.type !== 'CELL') continue;
    let data, rgnn;
    for (const [s, d] of r.subs) {
      if (s === 'FRMR') break;
      if (s === 'DATA' && d.length >= 12) data = d;
      if (s === 'RGNN') rgnn = zstr(d).toLowerCase();
    }
    if (!data) continue;
    const flags = data.readUInt32LE(0);
    const interior = (flags & INTERIOR) !== 0;
    // OT3-1063 finding 721: an interior that behaves like an exterior has a sky, a region and weather:
    // Mournhold's five districts. Without them nobody could hold that region, and every player there
    // stood under the weather their own game rolled. Any other interior has no weather to share.
    if (interior && (flags & LIKE_EXTERIOR) === 0) continue;
    const key = interior ? zstr(sub(r, 'NAME')).toLowerCase() : `${data.readInt32LE(4)},${data.readInt32LE(8)}`;
    if (rgnn) cells.set(key, rgnn);
  }
  const out = { regions: {}, cells: {} };
  for (const k of [...regions.keys()].sort()) out.regions[k] = regions.get(k);
  for (const k of [...cells.keys()].sort()) out.cells[k] = cells.get(k);
  return out;
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const args = process.argv.slice(2);
  const files = takeContentArgs(args);
  const oi = args.indexOf('--out');
  const out = oi >= 0 ? args[oi + 1] : undefined;
  if (!files || !out) { console.error('usage: weather-regions.mjs --out <file> (--content-list <file> | --data-dir <dir>) [--encoding e]'); process.exit(2); }
  const table = buildWeatherRegions(files);
  writeFileSync(out, JSON.stringify(table));
  console.error(`weather-regions: ${Object.keys(table.regions).length} regions, ${Object.keys(table.cells).length} cells with a region`);
}
