// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2392 (OT3-1055) without a browser: what is held, a fault or no verdict, and that the hammer kills whoever has no glove on in the retail files.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MW, code, retail, scenarioExports, scenarioFile, scriptOn, skipWithout } from './sideplan';
import { checkParts } from './partsplan';
import { srcMatch } from './srcassert';

type Wrong = null | [boolean, string];
interface Risen { deaths: number; inHand: boolean; inPack: number; plainKept: boolean; hurtsAgain: boolean }
interface Reload { from: number; low: number; deaths: number; inHand: boolean; control: boolean }
interface Scen { HAMMER: string; GLOVE: string; PLAIN: string; serverRules: string; judgeRisen(s: Risen): Wrong; judgeReload(s: Reload): Wrong }
const file = scenarioFile('s2392'), gone = skipWithout(file), skip = gone || (MW ? false : 'no retail data');
const load = async () => await scenarioExports(file!) as unknown as Scen;

test('s2392: up once, the hammer in the pack, and both controls, or it is no pass', { skip: gone }, async () => {
  await checkParts('s2392');
  const { judgeRisen: j, serverRules } = await load(), good: Risen = { deaths: 0, inHand: false, inPack: 1, plainKept: true, hurtsAgain: true };
  assert.equal(j(good), null);
  assert.equal(j({ ...good, deaths: 2, inHand: true })![0], true, 'before OT3-3315');
  assert.deepEqual([j({ ...good, inHand: true })![0], j({ ...good, inPack: 0 })![0]], [true, true]);
  assert.deepEqual([j({ ...good, plainKept: false })![0], j({ ...good, hurtsAgain: false })![0]], [false, false]);
  srcMatch(serverRules, /\[rules\][^[]*respawnDelaySeconds = 8\s+\[sharing\]/, 'the wait stands under [rules]');
});

test('s2392: with the set on nothing is lost by a reload', { skip: gone }, async () => {
  const { judgeReload: j } = await load(), good: Reload = { from: 45, low: 45, deaths: 0, inHand: true, control: true };
  assert.equal(j(good), null);
  assert.deepEqual([j({ ...good, low: 20 })![0], j({ ...good, deaths: 1, inHand: false })![0]], [true, true]);
  assert.deepEqual([j({ ...good, inHand: false })![0], j({ ...good, control: false })![0]], [false, false]);
});

test('s2392: one low reading alone is not a loss, two are', { skip: gone }, async () => {
  const { confirmedLow: low } = await load() as unknown as { confirmedLow: (hs: number[]) => number };
  assert.deepEqual([low([5, 45, 45]), low([45, 45, 20, 45]), low([45, 20, 18, 45]), low([45]), low([])], [45, 45, 20, Infinity, Infinity]);
});

test('s2392: the hammer asks for the glove', { skip }, async () => {
  const { db } = await retail(), { HAMMER, GLOVE } = await load(), h = code(scriptOn(db, HAMMER).text);
  srcMatch(h, /if \( wraithguardEquipped == 0 \)[\s\S]*player->ModCurrentHealth extraDamage/i);
  srcMatch(h, /timer < 1/, 'a second in the hand first');
  srcMatch(code(scriptOn(db, GLOVE).text), /set wraithguardEquipped to 1/i);
});
