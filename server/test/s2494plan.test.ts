// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2494 (OT3-3827, finding 2907) without a browser: its judge, the shop and the place of the journal.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, dist, placesOf, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';
import { checkParts } from './partsplan';

interface Scen { JOURNAL: string; SHOP: string; NEAR: { x: number; y: number; z: number }; judge(vars: Record<string, number> | undefined, fell: number): string | null }
const file = scenarioFile('s2494'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2494: the judge', { skip: gone }, async () => {
  await checkParts('s2494');
  const { judge } = await load();
  assert.equal(judge({ fellonce: 0, timer: 0 }, 0), null);
  assert.match(judge({ fellonce: -1, timer: 4 }, 0)!, /began its script/, 'without the mend');
  assert.match(judge({ fellonce: 0 }, 1)!, /with nobody there/);
  assert.throws(() => judge(undefined, 0), /does not name the journal/);
});

test('s2494: the trader stands in the shop, the journal lies where the snap goes, and its script counts in fellonce', { skip }, async () => {
  const { db } = await retail(), { JOURNAL, SHOP, NEAR } = await load();
  assert.deepEqual(placesOf(db, "ra'virr").map((p) => p.cell), [SHOP.toLowerCase()]);
  const at = placesOf(db, JOURNAL);
  assert.equal(at.length, 1);
  assert.ok(dist(at[0]!.pos!, NEAR) < 1_100, 'within the 2,000 units of the script');
  assert.match(scriptOn(db, JOURNAL).text, /short fellonce/i);
});
