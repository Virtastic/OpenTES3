// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2233 (findings 2380, 2381, 2382): its places are the retail ones, and its verdicts tell a free fall from a paid one and from none.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR } from './esmfacts';
import { readEsm, off } from './esmrooms';

const FILE = join(SCEN_DIR, 's2233-the-house-and-the-roof-of-a-friend.mjs'), skip = !existsSync(FILE);
interface Pos { x: number; y: number; z: number }
interface Him { z: number; hp: number; dead?: boolean }
interface Plan { ROOF: Pos; SITE: Pos & { cell: string }; HALL: { name: string; at: Pos; via: string }; WALL: string; DOOR: string; GROUND: string; FELL: number;
  judgeFalls: (f: { measure: number; roof: number; next: number; between: number }) => [string, string]; fallOf: (zs: number[]) => { drop: number; between: number }; judgeHim: (up: Him | null, down: Him | null) => [string, string] }
const plan = async () => await import(FILE) as Plan;

test('s2233: the roof is where the hatch leads, the hall where the street door leads', { skip: skip || !MW }, async () => {
  const p = await plan();
  const { rooms } = readEsm(join(MW!, 'Morrowind.esm'), [p.SITE.cell, p.HALL.name, "Indarys Manor, Raram's House"]);
  const find = (cell: string) => [...rooms].find(([k]) => k.toLowerCase() === cell.toLowerCase())?.[1] ?? [];
  const yard = find(p.SITE.cell), hall = find(p.HALL.name), raram = find("Indarys Manor, Raram's House");
  assert.ok(yard.length && hall.length && raram.length, `rooms read: ${[...rooms.keys()].join(' | ')}`);
  const hatch = raram.find((r) => r.id === 'in_r_trapdoor_01')!;
  assert.ok(off(hatch.to!, p.ROOF) < 5, `the hatch leads to ${JSON.stringify(hatch.to)}`);
  assert.ok(off(yard.find((r) => r.id === p.DOOR)!.to!, p.HALL.at) < 20);
  for (const id of [p.WALL, p.DOOR, p.GROUND]) assert.ok(yard.some((r) => r.id === id), `${id} is not in the yard`);
  assert.ok(hall.some((r) => r.id === p.HALL.via), `${p.HALL.via} is not in the hall`);
  assert.ok(p.ROOF.z - p.SITE.z > p.FELL, 'the drop is long enough to be seen');
});
test('s2233: 2381 needs a measure that hurts, a free fall, and a next one that hurts again', { skip }, async () => {
  const { judgeFalls: j } = await plan();
  assert.equal(j({ measure: 38, roof: 0, next: 37, between: 5 })[0], 'ok');
  assert.equal(j({ measure: 38, roof: 36, next: 37, between: 5 })[0], 'bad', 'without the mend');
  assert.equal(j({ measure: 38, roof: 0, next: 0, between: 5 })[0], 'bad', 'falling stays free');
  assert.equal(j({ measure: 0, roof: 0, next: 0, between: 5 })[0], 'skip', 'a run in which no fall hurts proves nothing');
  assert.equal(j({ measure: 38, roof: 0, next: 37, between: 0 })[0], 'skip', 'set down, not fallen');
  assert.equal(j({ measure: 38, roof: 0, next: 74, between: 5 })[0], 'skip', 'the loss of the roof came late');
});
test('s2233: a fall is seen between its top and its end', { skip }, async () => {
  const { fallOf } = await plan();
  assert.deepEqual([fallOf([1950, 2850, 2700, 2300, 1950])].map((f) => [f.drop, f.between]), [[900, 2]]);
  assert.equal(fallOf([2850, 1829]).between, 0, 'set down');
  assert.equal(fallOf([1950, 1950]).drop, 0);
  assert.equal(fallOf([]).drop, 0);
});
test('s2233: 2382 is judged only of a companion who was up there and fell', { skip }, async () => {
  const { judgeHim: j, ROOF } = await plan(), up = { z: ROOF.z, hp: 80 };
  assert.equal(j(up, { z: ROOF.z - 1000, hp: 80 })[0], 'ok');
  assert.equal(j(up, { z: ROOF.z - 1000, hp: 45 })[0], 'bad');
  assert.equal(j(up, { z: ROOF.z - 1000, hp: 0, dead: true })[0], 'bad');
  assert.equal(j(null, up)[0], 'skip');
  assert.equal(j({ z: ROOF.z - 1000, hp: 80 }, { z: ROOF.z - 1000, hp: 80 })[0], 'skip', 'he stood in the yard');
  assert.equal(j(up, up)[0], 'skip', 'he is still up there');
  assert.equal(j({ z: ROOF.z, hp: -1 }, up)[0], 'skip');
});
