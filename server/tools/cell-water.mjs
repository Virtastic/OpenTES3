// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-534: the CELL WATER table. Each interior cell with a water surface, its water level, and
// the points a player arrives at in it (load door DODT destinations and travel service
// destinations into the cell). The server reads it so a respawn point is never under an
// interior's water (src/core/cellwater.ts): an exterior's surface is z = 0 everywhere, but an
// interior keeps its own level, and a door can land you below it (Vivec, Telvanni Underworks:
// the grate lands at z = -123 under water at 0).
//
//   node tools/cell-water.mjs --out cell-water.json --content-list <file> [--encoding win1252]
//   node tools/cell-water.mjs --out cell-water.json --data-dir <Data Files>
//
// Output: { "water": { "<cell>": <level> }, "arrivals": { "<cell>": [[x, y, z], ...] } }
// Keys are lowercased interior cell names. Only cells with water are listed. Water follows the
// engine (components/esm3/loadcell.cpp): DATA flag 0x02 (HasWater) says whether an interior has a
// surface; WHGT (float) or the older INTV (int) gives the level, a later file's record replaces
// the flags and, when it carries one, the level; no level at all is 0; a non-finite one is ignored.
import { writeFileSync } from 'node:fs';
import { readRecords, decode } from './esm-reader.mjs';
import { takeContentArgs } from './content-args.mjs';

const HAS_WATER = 0x02;
const name = (d) => { const i = d.indexOf(0); return decode(i >= 0 ? d.subarray(0, i) : d); };

/** Build the table from TES3 files (in load order). Pure apart from reading the files. */
export function buildCellWater(files) {
  const cells = new Map(); // interior name -> { has, level }
  const arrivals = new Map(); // interior name -> Map("x,y,z" -> [x,y,z])
  const arrive = (dnam, dest) => {
    if (!dnam) return; // no DNAM: an exterior destination
    const k = name(dnam).toLowerCase();
    if (!k) return;
    if (!arrivals.has(k)) arrivals.set(k, new Map());
    const p = dest.map((v) => Math.round(v));
    arrivals.get(k).set(p.join(','), p);
  };
  const dodtPairs = (subs, from) => {
    for (let i = from; i < subs.length; i++) {
      const [s, d] = subs[i];
      if (s !== 'DODT' || d.length < 12) continue;
      const dest = [d.readFloatLE(0), d.readFloatLE(4), d.readFloatLE(8)];
      if (!dest.every(Number.isFinite)) continue;
      const next = subs[i + 1];
      if (next && next[0] === 'DNAM') arrive(next[1], dest);
    }
  };
  for (const f of files) for (const r of readRecords(f)) {
    if (r.type === 'NPC_') { dodtPairs(r.subs, 0); continue; }
    if (r.type !== 'CELL') continue;
    let cellName = '', flags = 0, interior = false, level, i = 0;
    for (; i < r.subs.length; i++) {
      const [s, d] = r.subs[i]; if (s === 'FRMR') break;
      if (s === 'NAME') cellName = name(d);
      if (s === 'DATA' && d.length >= 4) { flags = d.readUInt32LE(0); interior = (flags & 1) === 1; }
      if (s === 'INTV' && d.length >= 4) level = d.readInt32LE(0);
      if (s === 'WHGT' && d.length >= 4) { const w = d.readFloatLE(0); if (Number.isFinite(w)) level = w; }
    }
    dodtPairs(r.subs, i); // this cell's doors: arrivals in the cells they lead to
    if (!interior || !cellName) continue;
    const k = cellName.toLowerCase();
    const prev = cells.get(k);
    cells.set(k, { has: (flags & HAS_WATER) !== 0, level: level ?? prev?.level ?? 0 });
  }
  const water = {}, arr = {};
  for (const k of [...cells.keys()].sort()) {
    const c = cells.get(k);
    if (!c.has) continue;
    water[k] = Math.round(c.level * 100) / 100;
    const a = arrivals.get(k);
    if (a) arr[k] = [...a.values()].sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);
  }
  return { water, arrivals: arr };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const args = process.argv.slice(2);
  const files = takeContentArgs(args);
  const oi = args.indexOf('--out');
  const out = oi >= 0 ? args[oi + 1] : undefined;
  if (!files || !out) { console.error('usage: cell-water.mjs --out <file> (--content-list <file> | --data-dir <dir>) [--encoding e]'); process.exit(2); }
  const table = buildCellWater(files);
  writeFileSync(out, JSON.stringify(table));
  console.error(`cell-water: ${Object.keys(table.water).length} interiors with water, ${Object.keys(table.arrivals).length} with arrival points`);
}
