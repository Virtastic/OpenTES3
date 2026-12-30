// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2493 (OT3-3826, finding 2901) without a browser: where she is placed in the retail file, and what counts as "on her spot".
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';

type P3 = { x: number; y: number; z: number };
type S2493 = { SHE: string; CELL: string; SPOT: P3; SIDES: P3[]; BELOW: P3; DOWN: number; onSpot: (r: P3 | null) => boolean };
const file = scenarioFile('s2493'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as S2493;

test('s2493: which parts are played, and for how long', { skip: gone }, async () => { await checkParts('s2493'); });

test('s2493: she is placed once, there, and all places of the scenario lie in her cell', { skip }, async () => {
  const { db } = await retail(), s = await load(), [she, more] = placesOf(db, s.SHE);
  assert.ok(she?.pos && !more, 'placed once');
  assert.ok(Math.hypot(she.pos[0]! - s.SPOT.x, she.pos[1]! - s.SPOT.y, she.pos[2]! - s.SPOT.z) < 2, String(she.pos));
  for (const p of [s.SPOT, s.BELOW, ...s.SIDES]) assert.equal(`${Math.floor(p.x / 8192)},${Math.floor(p.y / 8192)}`, s.CELL);
});

test('s2493: on her spot is on the platform, not in the water below', { skip: gone }, async () => {
  const s = await load();
  assert.ok(s.onSpot({ ...s.SPOT, z: s.SPOT.z - 9 }) && !s.onSpot(s.BELOW) && !s.onSpot(null));
  assert.ok(s.SPOT.z - s.BELOW.z > s.DOWN && Math.hypot(s.SPOT.x - s.BELOW.x, s.SPOT.y - s.BELOW.y) > 96, 'too far off to be "straight under" it');
  for (const p of s.SIDES) assert.ok(!s.onSpot(p) || Math.hypot(p.x - s.SPOT.x, p.y - s.SPOT.y) > 40, 'not on top of her');
});
