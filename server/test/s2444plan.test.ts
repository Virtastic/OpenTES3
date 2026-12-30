// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2444 (finding 2668) without a browser: the bribe button stands where the keys look for it, he stands there, and how a record is read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { ROOT, journeyRow, journeyText, placesOf, retail, retailSkip, scenarioExports, scenarioFile, skipWithout } from './sideplan';

const file = scenarioFile('s2444'), gone = skipWithout(file);
type M = { RAFLOD: string; SHOP: string; BRIBE_DOWN: number; standing: (d: unknown) => number };
const load = async (): Promise<M> => await scenarioExports(file!) as unknown as M;
const LAYOUT = join(ROOT, 'openmw', 'files', 'data', 'mygui', 'openmw_persuasion_dialog.layout');

test('s2444: a JOURNEY.md row, and what a record says', { skip: gone }, async () => {
  srcMatch(journeyText(), journeyRow('s2444'), 'JOURNEY.md has the s2444 row');
  const m = await load();
  assert.equal(m.standing(undefined), 0);
  assert.equal(m.standing({ dispositions: { 'c:1:0': { d: 40 }, 'c:2:0': { d: 30, m: -10 } } }), 0);
  assert.equal(m.standing({ dispositions: { 'c:1:0': { d: 40, m: 7 }, 'c:2:0': { d: 30, m: -10 } } }), 7);
});

test('s2444: "Bribe 100 Gold" stands where the keys look for it', { skip: gone || (existsSync(LAYOUT) ? false : 'openmw/ is not here') }, async () => {
  const names = [...readFileSync(LAYOUT, 'utf8').matchAll(/name="(\w+)Button"/g)].map((m) => m[1]);
  assert.equal(names.indexOf('Bribe100') - names.indexOf('Admire'), (await load()).BRIBE_DOWN);
});

test('s2444: he stands in the tradehouse and nowhere else', { skip: retailSkip(file) }, async () => {
  const m = await load(), { db } = await retail();
  assert.deepEqual(placesOf(db, m.RAFLOD).map((p) => p.cell), [m.SHOP.toLowerCase()]);
});
