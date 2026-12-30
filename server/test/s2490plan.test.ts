// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2490 (OT3-3823, finding 2900) without a browser: the part is whole, and the mouse it moves never goes up or down nor off the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { srcMatch } from './srcassert';

const file = scenarioFile('s2490'), skip = skipWithout(file);

test('s2490: which parts are played, and for how long', { skip }, async () => { await checkParts('s2490'); });

test('s2490: the mouse moves at every step, on the page, and never up or down', { skip }, async () => {
  const { sweep } = await scenarioExports(file!) as unknown as { sweep: (i: number) => number };
  for (let i = 0; i < 200; i++) assert.ok(sweep(i) > 400 && sweep(i) < 900, `${i}: ${sweep(i)}`);
  assert.ok(Array.from({ length: 200 }, (_, i) => Math.abs(sweep(i + 1) - sweep(i))).filter((d) => d > 0).length > 190);
  srcMatch(readFileSync(file!, 'utf8'), /type: 'mouseMoved', x: sweep\(i\+\+\), y: 360,/);
});
