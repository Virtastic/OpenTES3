// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Findings 1302 and 1303: s2132 puts a thief beside Arrille and steals from his shelves. Holds its numbers to the retail data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW, SCEN_DIR, morrowind } from './esmfacts';

const FILE = join(SCEN_DIR, 's2132-two-thieves-in-one-house.mjs');
interface P { x: number; y: number }

test('s2132: Arrille does not look at the thief from the start, and the angles are measured right', { skip: !MW || !existsSync(FILE) }, async () => {
  const s = await import(FILE) as { SHOP: string; VICTIM: string; SPOTS: P[]; SIDE: number; GOODS: string[];
    apart(p: number, q: number): number; bearing(from: P, to: P): number };
  const refs = (await morrowind()).refs.filter((r) => r.cell.toLowerCase() === s.SHOP.toLowerCase() && r.id.toLowerCase() === s.VICTIM);
  assert.equal(refs.length, 1, 'one of him in the shop');
  const [x, y] = refs[0]!.pos as [number, number, number], yaw = refs[0]!.yaw!;
  for (const o of s.SPOTS) {
    assert.ok(s.apart(yaw, s.bearing({ x, y }, { x: x + o.x, y: y + o.y })) > s.SIDE, `the spot ${o.x},${o.y} is in front of him`);
    assert.ok(Math.hypot(o.x, o.y) < 192, 'and in reach of the hand');
  }
  assert.equal(new Set(s.GOODS).size, 4, 'one thing before the three rounds and one in each, all different');
  for (const item of s.GOODS) { // takeref: takes the nearest of a kind: none of them may be free to take
    const there = (await morrowind()).refs.filter((r) => r.cell.toLowerCase() === s.SHOP.toLowerCase() && r.id.toLowerCase() === item);
    assert.ok(there.length > 0, `${item} lies in the shop`);
    assert.ok(there.every((r) => r.owner === 'arrille' || r.owner === 'elone'), `${item}: every one has an owner`);
  }
  const o = { x: 0, y: 0 };
  assert.ok(Math.abs(s.bearing(o, { x: 1, y: 0 }) - Math.PI / 2) < 1e-9, '+x is a quarter turn from +y');
  assert.ok(Math.abs(s.apart(3.1, -3.1) - (2 * Math.PI - 6.2)) < 1e-9, 'across the half turn');
});
