// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2210 judges findings 1881 and 1880 by where people stand: the hatch, the doors and Flaenia are where the retail master has them, the way down is
// one that nobody was told of, and a way that proves nothing is not judged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR } from './esmfacts';
import { doorAt, readEsm } from './esmrooms';

const NAME = 's2210-the-companion-at-the-hatch.mjs', FILE = join(SCEN_DIR, NAME);
interface P { x: number; y: number; z: number }
interface Plan { CLAIMS: Record<string, string>; HALL: string; SHOP: string; HER: string; HATCH: string; AT_HATCH: P; HALL_DOOR: P; SHOP_DOOR: P; ANNOUNCED: number; CARRIED: number;
  noDescent: (s: { before: P; after: P; her: P | null }) => string | null; dist3: (a: P, b: P) => number; withMe: (me: P, her: P | null) => boolean }
const plan = async () => await import(FILE) as Plan;

test('s2210: a short way down is judged, a long one or none is not', { skip: !existsSync(FILE) }, async () => {
  const p = await plan(), before = { x: 1230, y: 490, z: -384 }, after = { x: 1280, y: 437, z: -567 }, her = { x: 1170, y: 490, z: -384 };
  assert.deepEqual(Object.keys(p.CLAIMS).sort(), ['1880', '1881']);
  assert.ok(p.dist3(before, after) < p.ANNOUNCED);
  assert.equal(p.noDescent({ before, after, her }), null);
  assert.match(p.noDescent({ before, after: before, her })!, /did not take A down/);
  assert.match(p.noDescent({ before, after: { ...after, z: -680 }, her })!, /every build announces/);
  assert.match(p.noDescent({ before, after, her: null })!, /not with A/);
  assert.equal(p.withMe(after, her), false, 'a floor above, as before the fix');
  assert.equal(p.withMe(after, { ...after, x: 1200 }), true);
  assert.equal(p.withMe(after, null), false);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2210 | ${NAME} |`));
});

test('s2210: the hatch, the doors and Flaenia, in the master', { skip: !existsSync(FILE) || !MW }, async () => {
  const p = await plan(), { rooms } = readEsm(join(MW!, 'Morrowind.esm'), [p.HALL, p.SHOP]);
  const hall = rooms.get(p.HALL)!, shop = rooms.get(p.SHOP)!, hatches = hall.filter((r) => r.id === p.HATCH);
  assert.equal(hatches.length, 1);
  const hatch = hatches[0]!;
  assert.equal(hatch.cell, p.HALL, 'it leads on in the same room');
  assert.ok(p.dist3(p.AT_HATCH, hatch.at!) < 100, 'A stands within reach of it');
  assert.ok(p.dist3(p.AT_HATCH, hatch.to!) < p.ANNOUNCED - 30 && p.AT_HATCH.z - hatch.to!.z > 150);
  const up = hall.find((r) => r.id === 'in_h_trapdoor_01')!; // why not the way up
  assert.ok(p.dist3(hatch.to!, up.to!) > p.ANNOUNCED);
  assert.equal(hall.filter((r) => r.id === p.HER).length, 1);
  const inShop = doorAt(shop, p.SHOP_DOOR), inHall = doorAt(hall, p.HALL_DOOR);
  for (const d of [inShop, inHall]) assert.ok(!d.cell, `${d.id} leads to the street`);
  assert.ok(p.dist3(p.SHOP_DOOR, p.HALL_DOOR) < p.CARRIED - 200, 'by the numbers she is near enough for the old fault');
});
