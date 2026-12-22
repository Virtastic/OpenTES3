// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1564: s1551's two border spots stand on dry ground. Proof runs f694ab05 and 4af9ae17 failed it on
// "A settled near the border" (x -8318 / -8298, z -85 / -93): at y -70600 the -2,-9/-1,-9 border is the
// bay's shore, LAND below the water line, so A dropped into the water and drifted west. Read from
// Morrowind.esm's LAND (VHGT); skipped without the retail ESM or the wasm-build tree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
// @ts-expect-error -- plain .mjs tool without types
import { readRecords, sub } from '../tools/esm-reader.mjs';

const ROOT = join(process.cwd(), '..');
const FILE = join(ROOT, 'wasm-build', 'mp-scenarios', 's1551-friends-across-seyda-border.mjs');
const ESM = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].filter((d): d is string => !!d)
  .map((d) => join(d, 'Morrowind.esm')).find((f) => existsSync(f));
const skip = existsSync(FILE) && ESM ? false : 'needs wasm-build/ and the retail Morrowind.esm';

type Rec = { type: string; subs: [string, Buffer][] };
/** LAND heights (world units) of the given exterior cells, 65x65 vertices 128 u apart. */
function landOf(cells: string[]): Map<string, number[][]> {
  const out = new Map<string, number[][]>();
  for (const r of readRecords(ESM!) as Iterable<Rec>) {
    if (r.type !== 'LAND') continue;
    const intv = sub(r, 'INTV') as Buffer | undefined, v = sub(r, 'VHGT') as Buffer | undefined;
    if (!intv || !v) continue;
    const key = `${intv.readInt32LE(0)},${intv.readInt32LE(4)}`;
    if (!cells.includes(key)) continue;
    const h: number[][] = [];
    let row = v.readFloatLE(0);
    for (let y = 0; y < 65; y++) {
      row += v.readInt8(4 + y * 65);
      let cur = row; const line = [cur * 8];
      for (let x = 1; x < 65; x++) { cur += v.readInt8(4 + y * 65 + x); line.push(cur * 8); }
      h.push(line);
    }
    out.set(key, h);
  }
  return out;
}
const spot = (src: string, name: string) => {
  const m = src.match(new RegExp(`const ${name} = \\{ x: (-?\\d+), y: (Y|-?\\d+)`));
  const y = Number(src.match(/const Y = (-?\d+);/)?.[1]);
  assert.ok(m, `${name} in the scenario`);
  return { x: Number(m[1]), y: m[2] === 'Y' ? y : Number(m[2]) };
};

test('s1551: both border spots are dry, level ground either side of x -8192', { skip }, () => {
  const src = readFileSync(FILE, 'utf8');
  const land = landOf(['-2,-9', '-1,-9']);
  const at = (p: { x: number; y: number }) => {
    const cx = Math.floor(p.x / 8192), cy = Math.floor(p.y / 8192);
    const h = land.get(`${cx},${cy}`)!;
    return h[Math.round((p.y - cy * 8192) / 128)]![Math.round((p.x - cx * 8192) / 128)]!;
  };
  const a = spot(src, 'A_AT'), b = spot(src, 'B_AT');
  assert.ok(Math.floor(a.x / 8192) === -2 && Math.floor(b.x / 8192) === -1, 'A in -2,-9 and B in -1,-9');
  const ha = at(a), hb = at(b);
  assert.ok(ha > 64 && hb > 64, `above the water line (z 0): A's ground ${ha}, B's ${hb}`);
  // A must not slide west: the ground from A's spot to 128 u west of it stays within 64 u.
  const west = at({ x: a.x - 128, y: a.y });
  assert.ok(Math.abs(ha - west) <= 64 && Math.abs(ha - hb) <= 96, `level: A ${ha}, west of A ${west}, B ${hb}`);
  for (const n of ['A_AT', 'B_AT']) {
    const z = Number(src.match(new RegExp(`const ${n} = \\{[^}]*z: (-?\\d+)`))?.[1]);
    assert.ok(z > Math.max(ha, hb), `${n} drops from above the ground (z ${z})`);
  }
});
