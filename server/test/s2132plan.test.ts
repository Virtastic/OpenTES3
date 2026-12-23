// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Findings 1302 and 1303: s2132 puts a thief beside Arrille and steals from his shelves. Holds its numbers to the retail data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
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

// drop: moves the thing itself, and one that was taken off a shelf keeps the shelf's number: the page passes over it and
// tells nobody (s2132 on 60271e3a). The game lays a new object down (finding 1530), and so does Player->Drop.
test('a scenario that takes a thing off a shelf does not lay it down with drop:', { skip: !existsSync(FILE) }, () => {
  const GIVEN = ['s1030-item-states-honest-paths.mjs']; // what it drops it was given; the thing it takes it keeps
  const wrong = readdirSync(SCEN_DIR).filter((f) => f.endsWith('.mjs') && !GIVEN.includes(f)).filter((f) => {
    const code = readFileSync(join(SCEN_DIR, f), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    return /[`'"](takeref:|takeowned)/.test(code) && /[`'"]drop:/.test(code);
  });
  assert.deepEqual(wrong, []);
});
