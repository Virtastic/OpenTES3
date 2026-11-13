// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-388 (OT3-426 decision): the DOOR LINK table. Which cell a load door in each cell leads to
// (door DODT destination position + DNAM destination cell name), and which cells a travel
// service can drop you in (NPC_ DODT/DNAM destinations). The server checks an interior entry
// against it, in observe mode first (src/core/doorlinks.ts).
//
//   node tools/door-links.mjs --out door-links.json --content-list <file> [--encoding win1252]
//   node tools/door-links.mjs --out door-links.json --data-dir <Data Files>
//
// Output: { "links": { "<from>": ["<to>", ...] }, "travel": ["<to>", ...] }
// Keys are lowercased cell keys in the server's space: an interior is its name, an exterior "gx,gy".
// A door with no DNAM leads to the exterior cell its destination position falls in.
import { writeFileSync } from 'node:fs';
import { readRecords, zstr } from './esm-reader.mjs';
import { takeContentArgs } from './content-args.mjs';

/** The exterior grid key of a world position (cells are 8192 units). */
export const gridKey = (x, y) => `${Math.floor(x / 8192)},${Math.floor(y / 8192)}`;
const destKey = (dnam, dest) => (dnam ? dnam.toLowerCase() : gridKey(dest[0], dest[1]));

/** Build the table from TES3 files (in load order). Pure apart from reading the files. */
export function buildDoorLinks(files) {
  const links = new Map();
  const travel = new Set();
  const add = (from, to) => { if (from !== to) { if (!links.has(from)) links.set(from, new Set()); links.get(from).add(to); } };
  for (const f of files) for (const r of readRecords(f)) {
    if (r.type === 'NPC_') {
      for (let i = 0; i < r.subs.length; i++) {
        const [s, d] = r.subs[i];
        if (s !== 'DODT' || d.length < 12) continue;
        const dest = [d.readFloatLE(0), d.readFloatLE(4), d.readFloatLE(8)];
        const next = r.subs[i + 1];
        travel.add(destKey(next && next[0] === 'DNAM' ? zstr(next[1]) : '', dest));
      }
      continue;
    }
    if (r.type !== 'CELL') continue;
    let cellName = '', interior = false, gx = 0, gy = 0, i = 0;
    for (; i < r.subs.length; i++) {
      const [s, d] = r.subs[i]; if (s === 'FRMR') break;
      if (s === 'NAME') cellName = zstr(d);
      if (s === 'DATA' && d.length >= 12) { interior = (d.readUInt32LE(0) & 1) === 1; gx = d.readInt32LE(4); gy = d.readInt32LE(8); }
    }
    const from = interior ? cellName.toLowerCase() : `${gx},${gy}`;
    if (interior && !from) continue;
    let cur = null;
    const flush = () => { if (cur?.dest) add(from, destKey(cur.dnam, cur.dest)); };
    for (; i < r.subs.length; i++) {
      const [s, d] = r.subs[i];
      if (s === 'FRMR') { flush(); cur = {}; continue; }
      if (!cur) continue;
      if (s === 'DODT' && d.length >= 12) cur.dest = [d.readFloatLE(0), d.readFloatLE(4), d.readFloatLE(8)];
      if (s === 'DNAM') cur.dnam = zstr(d);
    }
    flush();
  }
  links.delete('todtest');
  const sorted = Object.fromEntries([...links.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, v]) => [k, [...v].sort()]));
  return { links: sorted, travel: [...travel].sort() };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const args = process.argv.slice(2);
  const files = takeContentArgs(args);
  const oi = args.indexOf('--out');
  const out = oi >= 0 ? args[oi + 1] : undefined;
  if (!files || !out) { console.error('usage: door-links.mjs --out <file> (--content-list <file> | --data-dir <dir>) [--encoding e]'); process.exit(2); }
  const table = buildDoorLinks(files);
  writeFileSync(out, JSON.stringify(table));
  console.error(`door-links: ${Object.keys(table.links).length} cells, ${table.travel.length} travel destinations`);
}
