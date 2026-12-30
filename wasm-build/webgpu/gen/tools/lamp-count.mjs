#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// How many lamps a point of the picture is offered in the retail towns and rooms: by its group's list (today, step 1) and by its cell
// (gen_lights_cluster.hpp), and what the cells take (OT3-2591). COMPUTED from the retail files; nothing here has run in the engine.
// This half reads the places; lamp-count.cpp does the counting with the engine's own header.
//
//   node wasm-build/webgpu/gen/tools/lamp-count.mjs --data-dir play/mwdata [--grid 16,9,24]
//
// Points are the places of the objects in the view: what hides behind a wall counts too, and a large wall counts as much as a cup.
// Outdoors an object's group is the half-cell chunk it stands in, indoors the object itself. Lamps: every LIGH that shines, its radius
// times 1.75 ([Shaders] light radius multiplier), all lit. Carried and scripted lights are not in it.

import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openArchives, parseNif } from '../../../../server/tools/mesh-cost.mjs';
import { readRecords, sub, zstr } from '../../../../server/tools/esm-reader.mjs';
import { readWorld, template } from './scene-count.mjs';

const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const dir = arg('--data-dir'), HALF = 4096, CELL = 8192;
if (!dir) { console.error('usage: lamp-count.mjs --data-dir <Data Files> [--grid columns,rows,slices]'); process.exit(2); }
const PLACES = [
  { name: 'Balmora', cell: [-3, -2] }, { name: 'Vivec', cell: [3, -10] }, { name: 'Seyda Neen', cell: [-2, -9] }, { name: 'Ald-ruhn', cell: [-2, 6] },
  { name: 'Balmora, Guild of Mages' }, { name: 'Balmora, Guild of Fighters' }, { name: "Seyda Neen, Arrille's Tradehouse" }, { name: 'Vivec, Foreign Quarter Canalworks' },
];
const bsa = openArchives(['Morrowind', 'Tribunal', 'Bloodmoon'].map((n) => join(dir, `${n}.bsa`))), world = readWorld(dir), light = new Map(), size = new Map();
for (const n of ['Morrowind', 'Tribunal', 'Bloodmoon']) for (const r of readRecords(join(dir, `${n}.esm`))) {
  if (r.type !== 'LIGH') continue;
  const d = sub(r, 'LHDT'); // weight, value, time, radius, colour, flags
  if (d) light.set(zstr(sub(r, 'NAME')).toLowerCase(), { radius: d.readUInt32LE(12), off: !!(d.readUInt32LE(20) & 0x20) });
}
const radius = (model) => {
  if (!model) return 0;
  const p = 'meshes\\' + model.replace(/^meshes\\/, '');
  if (!size.has(p)) { const buf = bsa.read(p); size.set(p, buf ? template(parseNif(buf)).radius : 0); }
  return size.get(p);
};
let text = '';
for (const { name, cell } of PLACES) {
  const refs = [];
  if (cell) for (let x = cell[0] - 1; x <= cell[0] + 1; x++) for (let y = cell[1] - 1; y <= cell[1] + 1; y++) refs.push(...(world.ext.get(`${x},${y}`)?.values() ?? []));
  else refs.push(...(world.int.get(name.toLowerCase())?.values() ?? []));
  if (!refs.length) throw new Error(`no such place: ${name}`);
  const lamps = [], objects = [], eyes = [];
  for (const r of refs) {
    const b = world.base.get(r.id), l = light.get(r.id);
    if (l && l.radius && !l.off) lamps.push([...r.pos, l.radius * 1.75]);
    if (!b) continue;
    if (b.type === 'NPC_') eyes.push([r.pos[0], r.pos[1], r.pos[2] + 120]); // where people stand, one can stand
    const s = radius(b.model) * r.scale;
    if (!s) continue;
    objects.push(cell ? [...r.pos, Math.floor(r.pos[0] / HALF) * HALF + HALF / 2, Math.floor(r.pos[1] / HALF) * HALF + HALF / 2, r.pos[2], Math.hypot(HALF, HALF, 1000) / 2] : [...r.pos, ...r.pos, s]);
  }
  const here = cell ? eyes.filter((e) => Math.floor(e[0] / CELL) === cell[0] && Math.floor(e[1] / CELL) === cell[1]) : eyes;
  const step = Math.max(1, Math.floor(here.length / 6)), used = here.filter((_, i) => i % step === 0).slice(0, 6);
  text += `place ${name}\n${lamps.map((l) => `lamp ${l.join(' ')}\n`).join('')}${objects.map((o) => `point ${o.join(' ')}\n`).join('')}${used.map((e) => `eye ${e.join(' ')}\n`).join('')}`;
}
const tmp = mkdtempSync(join(tmpdir(), 'lamp-count-'));
try {
  const exe = join(tmp, 'count');
  const c = spawnSync(process.env.CXX || 'c++', ['-std=c++17', '-O2', '-o', exe, join(import.meta.dirname, 'lamp-count.cpp')], { encoding: 'utf8' });
  if (c.status !== 0) throw new Error(c.stderr);
  const r = spawnSync(exe, arg('--grid', '16,9,24').split(','), { input: text, encoding: 'utf8' });
  process.stdout.write(r.stdout); process.stderr.write(r.stderr); process.exitCode = r.status ?? 1;
} finally { rmSync(tmp, { recursive: true, force: true }); }
