// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2378 (finding 1912) without a browser: what it says of which figures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';

interface Seen { near: number; fps: number }
interface Told extends Seen { most: number }
interface Scen { ORDER: number[]; serverRules: string; CROWD: number; NEAR: number; told(rows: Seen[]): Told; asToday(r: Told): true | string; wrong(off: Told, on: Told): string | null }
const file = scenarioFile('s2378'), gone = skipWithout(file);

test('s2378: its part, the switch off at the start, and a crowd that has more than twelve', { skip: gone }, async () => {
  const m = await checkParts('s2378') as unknown as Scen;
  if (m.ORDER.length) srcMatch(m.serverRules, /lodNearRoomAvatars = 0/);
  assert.ok(m.CROWD > m.NEAR + 10);
});

test('s2378: green only when more are walked at speed, and silent on a slow computer', { skip: gone }, async () => {
  const { told, asToday, wrong } = await scenarioExports(file!) as unknown as Scen;
  assert.deepEqual(told([{ near: 9, fps: 20 }, { near: 12, fps: 30 }, { near: 14, fps: 70 }, { near: 13, fps: 71 }]), { near: 14, most: 14, fps: 70 });
  assert.deepEqual(told([]), { near: 0, most: 0, fps: 0 });
  const row = (near: number) => ({ near, fps: 70 });
  assert.deepEqual(told([12, 12, 12, 12, 14, 12, 12, 12].map(row)), { near: 12, most: 14, fps: 70 }, 'one moment with 14 is not enough');
  assert.equal(told([12, 12, 12, 12, 14, 13, 12, 12].map(row)).near, 13, 'half of them is');
  assert.equal(asToday({ near: 12, most: 12, fps: 80 }), true);
  for (const r of [{ near: 12, most: 12, fps: 50 }, { near: 9, most: 12, fps: 80 }, { near: 12, most: 13, fps: 80 }]) assert.equal(typeof asToday(r), 'string', JSON.stringify(r));
  const off = { near: 12, most: 12, fps: 80 };
  assert.equal(wrong(off, { near: 22, most: 24, fps: 60 }), null);
  for (const r of [{ near: 12, most: 14, fps: 80 }, { near: 22, most: 41, fps: 80 }, { near: 22, most: 24, fps: 40 }]) assert.equal(typeof wrong(off, r), 'string', JSON.stringify(r));
});
