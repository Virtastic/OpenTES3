// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2020 (findings 456, 571, 577: a friend's copy keeps up): the ground it runs on is level and empty, the armour weighs
// more than a copy's body carries (150) and less than A does, the spell is the one it counts on, and the drift line it
// reads is the one drift.lua writes. Skips without wasm-build/, openmw/ or the master.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, SCEN_DIR } from './esmfacts';
// @ts-expect-error -- plain .mjs tool without types
import { readRecords, sub, zstr } from '../tools/esm-reader.mjs';

type P = { x: number; y: number };
type Scen = { FROM: P; TO: P; WATCH: P; HASTE: string; HASTE_S: number; EBONY: [string, number][]; STRENGTH: number; APART_U: number; widest(l: string[]): number };
type Rec = { type: string; subs: [string, Buffer][] };
const FILE = join(SCEN_DIR, 's2020-friends-copy-keeps-up.mjs'), DRIFT = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'drift.lua');
const skip = existsSync(FILE) && existsSync(DRIFT) ? false : 'wasm-build/ or openmw/ is not part of the server image';
const get = (r: Rec, n: string) => sub(r, n) as Buffer;

test('s2020: the drift line is read as drift.lua writes it', { skip }, async () => {
  const { widest } = await import(FILE) as Scen;
  assert.ok(readFileSync(DRIFT, 'utf8').includes("'p50=%d p95=%d max=%d n=%d delayMs=%d late=%d resets=%d puppets=%d'"));
  assert.equal(widest(['p50=60 p95=110 max=131 n=100 delayMs=120 late=0 resets=0 puppets=1', 'p50=1 p95=2 max=3 n=100 delayMs=120 late=0 resets=0 puppets=1']), 131);
  assert.equal(widest(['p50=0 p95=0 max=0 n=0 delayMs=0 late=0 resets=0 puppets=1']), -1, 'a line without a sample measures nothing');
  assert.equal(widest([]), -1);
});

test('s2020: level and empty ground, armour past 150, and the haste it counts on', { skip: skip || (MW ? false : 'no retail Morrowind.esm') }, async () => {
  const s = await import(FILE) as Scen;
  const land = new Map<string, number[][]>(), refs: (P & { id: string })[] = [], weight = new Map<string, number>();
  let haste: number[][] = [];
  for (const r of readRecords(join(MW!, 'Morrowind.esm')) as Iterable<Rec>) {
    if (r.type === 'ARMO') weight.set(zstr(get(r, 'NAME')).toLowerCase(), get(r, 'AODT').readFloatLE(4));
    else if (r.type === 'SPEL' && zstr(get(r, 'NAME')).toLowerCase() === s.HASTE) haste = r.subs.filter(([k]) => k === 'ENAM').map(([, v]) => [v.readInt16LE(0), v.readInt8(3), v.readInt32LE(4), v.readInt32LE(12), v.readInt32LE(16)]);
    else if (r.type === 'LAND' && sub(r, 'VHGT')) {
      const at = get(r, 'INTV'), v = get(r, 'VHGT'), h: number[][] = [];
      let row = v.readFloatLE(0);
      for (let y = 0; y < 65; y++) { row += v.readInt8(4 + y * 65); let c = row; h.push([c * 8]); for (let x = 1; x < 65; x++) { c += v.readInt8(4 + y * 65 + x); h[y]!.push(c * 8); } }
      land.set(`${at.readInt32LE(0)},${at.readInt32LE(4)}`, h);
    } else if (r.type === 'CELL' && !(get(r, 'DATA').readUInt32LE(0) & 1)) {
      let id = '';
      for (const [k, v] of r.subs) { if (k === 'NAME') id = zstr(v).toLowerCase(); else if (k === 'DATA' && v.length === 24) refs.push({ id, x: v.readFloatLE(0), y: v.readFloatLE(4) }); }
    }
  }
  const height = (p: P) => { const cx = Math.floor(p.x / 8192), cy = Math.floor(p.y / 8192); return land.get(`${cx},${cy}`)![Math.round((p.y - cy * 8192) / 128)]![Math.round((p.x - cx * 8192) / 128)]!; };
  const len = Math.hypot(s.TO.x - s.FROM.x, s.TO.y - s.FROM.y), on = (d: number): P => ({ x: s.FROM.x + (s.TO.x - s.FROM.x) * d / len, y: s.FROM.y + (s.TO.y - s.FROM.y) * d / len });
  let was = height(s.FROM);
  for (let d = -200; d <= len + 200; d += 128) {
    const h = height(on(d));
    assert.ok(h > 30, `under or at the water ${d} u along the run (${h})`);
    if (d > -200) assert.ok(Math.abs(h - was) <= 40, `a step of ${Math.round(h - was)} u in 128, ${d} u along the run`);
    was = h;
  }
  for (const r of refs) {
    const d = Math.max(0, Math.min(len, ((r.x - s.FROM.x) * (s.TO.x - s.FROM.x) + (r.y - s.FROM.y) * (s.TO.y - s.FROM.y)) / len)), p = on(d);
    if (!r.id.startsWith('flora_') || /tree/.test(r.id)) assert.ok(Math.hypot(r.x - p.x, r.y - p.y) > 400, `${r.id} stands ${Math.round(Math.hypot(r.x - p.x, r.y - p.y))} u from the run`);
  }
  assert.ok(height(s.WATCH) > 30, 'B stands on land');
  const worn = s.EBONY.reduce((n, [id]) => n + (weight.get(id) ?? NaN), 0);
  assert.ok(worn > 155 && worn < s.STRENGTH * 5 - 50, `the armour weighs ${worn}: more than a copy's 150, well under A's ${s.STRENGTH * 5}`);
  assert.deepEqual(haste, [[79, 4, 0, s.HASTE_S, 20]], 'Fortify Attribute, Speed, on oneself, 90 s, 20 points');
});
