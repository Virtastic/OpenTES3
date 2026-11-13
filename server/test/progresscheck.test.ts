// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// Progression and spellbook plausibility, observe only (core/progresscheck.ts, OT3-383/384).
import test from 'node:test';
import assert from 'node:assert/strict';
import { progressCheck, ATTR_LEVEL_MS } from '../src/core/progresscheck';
import { metrics } from '../src/metrics';
import type { Player } from '../src/core/players';

const pc = (kind: string): number => metrics.progressCheck.get({ kind }) ?? 0;
const sp = (result: string): number => metrics.spellAddCheck.get({ result }) ?? 0;
const mk = (): Player => ({ id: 1, name: 'Hero' }) as unknown as Player;

test('a level-up with ten skill increases behind it is ok; one with none is counted', () => {
  progressCheck.mode = 'observe';
  const p = mk();
  const [ok0, bad0] = [pc('level_ok'), pc('level_no_skill')];
  progressCheck.seed(p, 0);
  progressCheck.noteSkillRise(p, 6);
  progressCheck.noteSkillRise(p, 4);
  progressCheck.noteLevelUp(p, 5, 6);
  progressCheck.noteLevelUp(p, 6, 7); // next one with nothing behind it
  assert.equal(pc('level_ok') - ok0, 1);
  assert.equal(pc('level_no_skill') - bad0, 1);
});

test('stored progress at first sight counts toward the level-up (relog mid-level)', () => {
  const p = mk();
  const ok0 = pc('level_ok');
  progressCheck.seed(p, 9);
  progressCheck.noteSkillRise(p, 1);
  progressCheck.noteLevelUp(p, 2, 3);
  assert.equal(pc('level_ok') - ok0, 1);
});

test('an attribute rise is explained by a level-up on either side, or a quest cause', () => {
  const p = mk();
  const [ok0, bad0] = [pc('attr_ok'), pc('attr_no_level')];
  progressCheck.seed(p, 10);
  progressCheck.noteAttrRise(p, 'strength', [], 1_000); // pending
  progressCheck.noteLevelUp(p, 1, 2, 2_000); // explains it
  progressCheck.noteAttrRise(p, 'speed', ['quest'], 3_000);
  progressCheck.noteAttrRise(p, 'luck', [], 100_000); // nothing explains this
  progressCheck.sweep(p, 100_000 + ATTR_LEVEL_MS + 1);
  assert.equal(pc('attr_ok') - ok0, 2);
  assert.equal(pc('attr_no_level') - bad0, 1);
});

test('a progress counter jump is counted; spells: chargen, caused, uncaused; off does nothing', () => {
  const p = mk();
  const j0 = pc('progress_jump');
  progressCheck.noteProgress(p, 1);
  progressCheck.noteProgress(p, 9);
  assert.equal(pc('progress_jump') - j0, 1);
  const [c0, k0, u0] = [sp('chargen'), sp('caused:dialogue'), sp('uncaused')];
  progressCheck.spellMode = 'observe';
  progressCheck.noteSpellAdd(p, ['a', 'b'], [], true);
  progressCheck.noteSpellAdd(p, ['c'], ['dialogue'], false);
  progressCheck.noteSpellAdd(p, ['d'], ['rest'], false);
  assert.equal(sp('chargen') - c0, 2);
  assert.equal(sp('caused:dialogue') - k0, 1);
  assert.equal(sp('uncaused') - u0, 1);
  progressCheck.spellMode = 'off';
  progressCheck.noteSpellAdd(p, ['e'], [], false);
  assert.equal(sp('uncaused') - u0, 1);
  progressCheck.spellMode = 'observe';
});
