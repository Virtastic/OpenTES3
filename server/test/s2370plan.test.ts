// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2370 (findings 2138 to 2140) without a browser: what each of its verdicts says, and the two people of the tradehouse.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { MW, journeyRow, journeyText, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { markersAreCode } from './partsplan';

type Said = null | [boolean, string];
interface Scen { ORDER: number[]; EXTRA: number[]; NEEDS: Record<string, [string, string]>; CLAIMS: Record<string, string>; CELL: string; STRUCK: string; FIGHTER: string; SCRIPT: string; SPELL_MS: number;
  scamps(p: object): number; judgeScamps(s: { a: number; b: number; ms: number }): Said; judgeMagic(s: { before: number; gap: number; control: number }): Said }
const file = scenarioFile('s2370'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2370: three findings, each waiting for its own mend', { skip: gone }, async () => {
  const m = await load();
  assert.deepEqual([...m.ORDER, ...m.EXTRA].sort(), [2138, 2139, 2140]);
  assert.deepEqual(Object.keys(m.CLAIMS), Object.keys(m.NEEDS));
  markersAreCode(m);
  srcMatch(journeyText(), journeyRow('s2370'));
  assert.ok(m.SPELL_MS < 60_000, 'the scamp stays for 60 s');
});

test('s2370: one scamp for both is right, a statue is wrong, and too late is no verdict', { skip: gone }, async () => {
  const m = await load(), ms = 20_000;
  assert.equal(m.scamps({ scamp_summon: { n: 2 }, scamp_dead: { dead: true, n: 1 }, fargoth: { n: 1 } }), 2);
  assert.equal(m.judgeScamps({ a: 1, b: 1, ms }), null);
  assert.equal(m.judgeScamps({ a: 1, b: 0, ms: m.SPELL_MS + 1 })![0], true, 'on one screen alone');
  assert.equal(m.judgeScamps({ a: 2, b: 1, ms: m.SPELL_MS + 1 })![0], true, 'a statue beside the real one');
  assert.equal(m.judgeScamps({ a: 0, b: 0, ms: m.SPELL_MS + 1 })![0], false);
  assert.equal(m.judgeMagic({ before: 60, gap: 60, control: 12 }), null);
  assert.equal(m.judgeMagic({ before: 60, gap: 41, control: 12 })![0], true);
  assert.equal(m.judgeMagic({ before: 60, gap: 60, control: 0 })![0], false, 'magic that hurts nobody shows nothing');
});

test('s2370: both stand in the tradehouse, and the script is one of the game', { skip }, async () => {
  const m = await load(), { db } = await retail();
  for (const who of [m.STRUCK, m.FIGHTER]) assert.deepEqual(placesOf(db, who).map((p) => p.cell), [m.CELL.toLowerCase()], who);
  assert.ok(db.scripts.has(m.SCRIPT));
});
