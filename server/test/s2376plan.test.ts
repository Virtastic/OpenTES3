// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2376 (finding 791) without a browser: the notes come from one line, lie nowhere, and Caius's line takes them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { MW, code, holdersOf, infoOf, placesOf, retail, scenarioExports, scenarioFile, skipWithout } from './sideplan';
import { checkParts, lineWrites } from './partsplan';

interface Scen { NOTES: string; HAND_IN: { topic: string; info: string; stage: number }; ORDER: number[]; serverRules: string }
const file = scenarioFile('s2376'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');

test('s2376: its part, and the switch off at the start', { skip: gone }, async () => {
  const m = await checkParts('s2376') as unknown as Scen;
  if (m.ORDER.length) srcMatch(m.serverRules, /bindHandedOut = false/);
});

test('s2376: one of them in the whole game, from her line, for his', { skip }, async () => {
  const { NOTES, HAND_IN } = await scenarioExports(file!) as unknown as Scen, { db, items } = await retail();
  assert.equal(placesOf(db, NOTES).length, 0, 'none lies about');
  assert.deepEqual(holdersOf(items, NOTES), [], 'nobody carries one');
  lineWrites(db, HAND_IN.topic, HAND_IN.info, 'caius cosades', 'A1_4_MuzgobInformant', HAND_IN.stage);
  srcMatch(code(infoOf(db, HAND_IN.topic, HAND_IN.info)!.result), new RegExp(`RemoveItem,?\\s*"?${NOTES}`, 'i'));
});
