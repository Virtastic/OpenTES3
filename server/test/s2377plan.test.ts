// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2377 (finding 748) without a browser: its sums, and enough days in its absence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';

interface Scen { SCALE: number; AWAY_MS: number; SLACK_H: number; ORDER: number[]; serverRules: string; spared(before: number[], after: number[]): { own: number; world: number; days: number; rest: number } }
const file = scenarioFile('s2377'), gone = skipWithout(file);

test('s2377: its part, the switch off at the start, and more than three days away', { skip: gone }, async () => {
  const m = await checkParts('s2377') as unknown as Scen;
  if (m.ORDER.length) srcMatch(m.serverRules, /offlineDays = "world"/);
  srcMatch(m.serverRules, new RegExp(`scale = ${m.SCALE}\\b`));
  assert.ok((m.AWAY_MS / 3_600_000) * m.SCALE > 72 + m.SLACK_H);
});

test('s2377: what an absence cost', { skip: gone }, async () => {
  const { spared, SLACK_H } = await scenarioExports(file!) as unknown as Scen;
  const all = spared([100, 100], [185, 186]);
  assert.ok(all.days === 0 && all.rest < SLACK_H, 'every day passed');
  assert.deepEqual(spared([100, 100], [113, 185]), { own: 13, world: 85, days: 3, rest: 0 });
  assert.deepEqual(spared([130, 100], [143, 185]), { own: 13, world: 85, days: 3, rest: 0 }, 'one who had rested is ahead, before and after');
  assert.ok(spared([100, 100], [120, 185]).rest > SLACK_H, 'another hour than the world');
  assert.ok(spared([100, 100], [89, 185]).own < -SLACK_H, 'a calendar that went back');
});
