// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2466, the machines of the Hearthfire Hall, without a browser: they stand where it looks for them, and who is not in the picture is not told.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW, dist, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { srcMatch } from './srcassert';

type P3 = { x: number; y: number; z: number };
type S = { ORDER: number[]; EXTRA: number[]; CLAIMS: object; LIMIT_MS: Record<string, number>; PARTS: object; LOOKS: object; timeoutMs: number; HALL: string; DOOR: P3; MIDDLE: P3; WHO: { rec: string; at: P3 }[]; NEAR: number; FAR: number; before: (p: P3) => P3; missing: (t: (number | null)[]) => boolean };
const file = scenarioFile('s2466'), gone = skipWithout(file), noTB = gone || (MW ? (existsSync(join(MW, 'Tribunal.esm')) ? false : 'no Tribunal') : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as S;

test('s2466: two parts, the measuring one only by name; two pictures of four are enough', { skip: gone }, async () => {
  const s = await load();
  assert.deepEqual([s.ORDER, s.EXTRA], [[3693], [3694]], 'the second would find the dead of the first');
  for (const o of [s.CLAIMS, s.LIMIT_MS, s.PARTS, s.LOOKS]) assert.deepEqual(Object.keys(o).map(Number), [3693, 3694]);
  assert.ok(Object.values(s.LIMIT_MS).reduce((a, b) => a + b, 0) < s.timeoutMs);
  srcMatch(journeyText(), journeyRow('s2466'), 'JOURNEY.md has the row');
  assert.deepEqual([s.missing([100, 200, null, null]), s.missing([100, null, null, 900]), s.missing([null, null, null, null])], [false, true, true]);
  for (const W of s.WHO) { const p = s.before(W.at); assert.ok(Math.abs(Math.hypot(p.x - W.at.x, p.y - W.at.y) - s.NEAR) < 1); }
});

test('s2466: each stands in the hall at that place, and the way in is its own door', { skip: noTB }, async () => {
  const s = await load(), { db } = await retail();
  for (const W of s.WHO) assert.ok(placesOf(db, W.rec).some((p) => p.cell === s.HALL.toLowerCase() && dist(p.pos!, W.at) < 5), `${W.rec}: ${JSON.stringify(placesOf(db, W.rec).slice(0, 4))}`);
  assert.ok(placesOf(db, 'arrille').some((p) => /arrille's tradehouse/.test(p.cell)), 'the jump begins beside him');
});
