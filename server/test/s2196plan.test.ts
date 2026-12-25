// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2196 (finding 1587) names 22 walls by their index in Morrowind.esm and walks four straight lines at them: the walls are those of the retail
// master, each line runs into the wall it names, and a walk that the control does not end in the water proves nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, SCEN_DIR } from './esmfacts';

const NAME = 's2196-nobody-walks-off-the-prison-ship.mjs', FILE = join(SCEN_DIR, NAME);
const opts = { skip: !existsSync(FILE) };
type V3 = [number, number, number];
interface Plan { WALLS: Record<string, number[]>; KEYS: string[]; WALL: string; SCRIPT: string; WET: number; CLAIMS: Record<string, string>; DOCK_GUARD: V3;
  WALKS: { name: string; from: V3; deg: number; wall: number }[];
  ended: (s: object) => string; judged: (n: string, w: string, o: string | null) => { fail?: string; skip?: string } | null; goneRows: (d: [string, unknown][]) => string[];
  takenBy: (x: { said: { key: string; dropped: boolean }[]; gone: string[]; up: boolean }) => { fail?: string; skip?: string } | null }
const plan = async () => await import(FILE) as Plan;

test('s2196: what a walk, the control and a record say', opts, async () => {
  const p = await plan(), at = (x: number, z: number) => ({ x, y: 0, z });
  assert.equal(p.ended({ from: at(0, 150), to: at(80, -40), low: -60 }), 'off');
  assert.equal(p.ended({ from: at(0, 150), to: at(80, 145), low: 145 }), 'aboard');
  assert.equal(p.ended({ from: at(0, 150), to: at(3, 150), low: 150 }), 'nowhere');
  assert.equal(p.judged('w', 'aboard', 'off'), null);
  assert.match(p.judged('w', 'off', null)!.fail!, /into the water/);
  assert.match(p.judged('w', 'aboard', 'aboard')!.skip!, /something else holds there/);
  assert.match(p.judged('w', 'aboard', null)!.skip!, /not walked/);
  assert.match(p.judged('w', 'nowhere', 'off')!.skip!, /never moved/);
  assert.equal(p.KEYS.length, 22);
  assert.deepEqual(p.goneRows([['-2,-9', { enabled: { [p.KEYS[0]!]: false, [p.KEYS[1]!]: true, 'c:1:1': false } }], ['-1,-9', null]]), [p.KEYS[0]]);
  assert.ok(p.WET < p.DOCK_GUARD[2], 'the dock is not the water');
  // 15871: never said and said-but-dropped are both right; one wall taken is red, and a simulator that was not there proves nothing.
  const said = (n: number, dropped: boolean) => p.KEYS.slice(0, n).map((key) => ({ key, dropped }));
  assert.equal(p.takenBy({ said: [], gone: [], up: true }), null);
  assert.equal(p.takenBy({ said: said(22, true), gone: [], up: true }), null);
  assert.match(p.takenBy({ said: said(1, false), gone: [], up: true })!.fail!, /^1 of 22 walls taken/);
  assert.match(p.takenBy({ said: said(22, true), gone: [p.KEYS[3]!], up: true })!.fail!, /^1 of 22 walls taken/, 'dropped in the log, but in the record all the same');
  assert.match(p.takenBy({ said: [], gone: [p.KEYS[3]!], up: false })!.fail!, /taken/);
  assert.match(p.takenBy({ said: [{ key: 'c:1:9', dropped: true }], gone: [], up: true })!.fail!, /no wall/);
  assert.match(p.takenBy({ said: [], gone: [], up: false })!.skip!, /never joined/);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2196 | ${NAME} |`), 'a row in JOURNEY.md');
});

type M3 = [V3, V3, V3];
const mul = (a: M3, b: M3) => a.map((r) => [0, 1, 2].map((j) => r[0]! * b[0]![j]! + r[1]! * b[1]![j]! + r[2]! * b[2]![j]!)) as M3;
/** A placed object's axes as the engine turns it: osg quaternions z, y, x about the negative axes (misc/convert.hpp makeOsgQuat). */
function axes(rx: number, ry: number, rz: number): M3 {
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(-rx), Math.sin(-rx), Math.cos(-ry), Math.sin(-ry), Math.cos(-rz), Math.sin(-rz)];
  return mul(mul([[1, 0, 0], [0, cx, -sx], [0, sx, cx]], [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]]), [[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]]);
}

test('s2196: the walls are the retail ones, and each walk runs into its own', { skip: opts.skip || !MW }, async () => {
  const p = await plan();
  const { readRecords, zstr } = await import(join(ROOT, 'server', 'tools', 'esm-reader.mjs')) as { readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b?: Buffer) => string };
  const found = new Map<number, { cell: string; pos: number[] }>();
  let script = '', text = '';
  for (const r of readRecords(join(MW!, 'Morrowind.esm'))) {
    const s = (k: string) => r.subs.find((x) => x[0] === k)?.[1];
    if (r.type === 'ACTI' && zstr(s('NAME')).toLowerCase() === p.WALL) script = zstr(s('SCRI')).toLowerCase();
    if (r.type === 'SCPT' && zstr(s('SCHD')?.subarray(0, 32)).toLowerCase() === p.SCRIPT) text = s('SCTX')!.toString('latin1');
    if (r.type !== 'CELL') continue;
    const d = s('DATA')!;
    if (d.readUInt32LE(0) & 1) continue;
    let n = 0, wall = false;
    for (const [k, v] of r.subs) {
      if (k === 'FRMR') { n = v.readUInt32LE(0); wall = false; } else if (k === 'NAME' && n) wall = zstr(v).toLowerCase() === p.WALL;
      else if (k === 'DATA' && wall) found.set(n, { cell: `${d.readInt32LE(4)},${d.readInt32LE(8)}`, pos: [0, 4, 8, 12, 16, 20].map((o) => v.readFloatLE(o)) });
    }
  }
  assert.equal(script, p.SCRIPT);
  assert.match(text, /CharGenState >= 0[\s\S]*return[\s\S]*else[\s\S]*disable/i);
  const listed = Object.entries(p.WALLS).flatMap(([cell, ns]) => ns.map((n) => `${n} ${cell}`)).sort();
  assert.deepEqual(listed, [...found].map(([n, f]) => `${n} ${f.cell}`).sort());
  // EditorMarker_box_01.NIF: a collision box of 256 x 256 x 64, its middle 32 above the reference.
  for (const w of p.WALKS) {
    const [x, y, z, rx, ry, rz] = found.get(w.wall)!.pos as [number, number, number, number, number, number], m = axes(rx, ry, rz), a = w.deg * Math.PI / 180;
    const local = (q: number[]) => [0, 1, 2].map((j) => (q[0]! - x) * m[0][j]! + (q[1]! - y) * m[1][j]! + (q[2]! - z) * m[2][j]!);
    const inside = (s: number) => { const q = local([w.from[0] + s * Math.sin(a), w.from[1] + s * Math.cos(a), w.from[2] + 40]); return Math.abs(q[0]!) < 128 && Math.abs(q[1]!) < 128 && q[2]! > 0 && q[2]! < 64; };
    assert.ok(!inside(0), `${w.name}: starts inside the wall`);
    const hit = Array.from({ length: 100 }, (_, i) => i * 4).find(inside);
    assert.ok(hit !== undefined && hit > 20, `${w.name}: the line meets wall ${w.wall} (${hit})`);
  }
});
