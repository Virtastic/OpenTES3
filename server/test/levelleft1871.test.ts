// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2983 (sp-with-friends 1871): THE INCREASES LEFT OVER AFTER A LEVEL-UP COUNT FOR THE NEXT ONE. A level takes
// ten off the count; whoever trained 25 points before sleeping levels twice and has five left. The observe-only
// check started from nothing after each level-up, so the honest second one was counted as "level_no_skill".
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleStateEvent, type StateCtx } from '../src/core/playerstate';
import { progressCheck } from '../src/core/progresscheck';
import { metrics } from '../src/metrics';
import type { Player } from '../src/core/players';
import { jsToL } from '../src/proto/lser';

const count = (kind: string): number => metrics.progressCheck.get({ kind }) ?? 0;

function rig(progress: number) {
  const doc: Record<string, unknown> = { stats: { level: 20, attributes: {}, skills: {}, levelProgress: { progress } }, spells: [], inventory: [] };
  const ctx = {
    store: { getCached: () => doc, update: (_c: string, f: (d: Record<string, unknown>) => void) => f(doc) },
    roster: { viewersAndPeers: () => {} }, peerFor: () => undefined, noteAnomaly: () => {},
  } as unknown as StateCtx;
  const player = { id: 7, name: 'v', accountKey: 'acct-1871', charId: 'c1871', cellKey: '0,0', inWorld: true, peer: { sendEvent: () => {} } } as unknown as Player;
  return {
    player, level: () => (doc as { stats: { level: number } }).stats.level,
    say: (level: number, left: number) => handleStateEvent(ctx, player, 'PlayerLevel', jsToL({ level, progress: left }) as never),
  };
}

test('two levels in a row out of 25 stored increases are both explained; a third is not', () => {
  progressCheck.mode = 'observe';
  const r = rig(25);
  const [ok, bad] = [count('level_ok'), count('level_no_skill')];
  r.say(21, 15);
  r.say(22, 5);
  assert.equal(r.level(), 22);
  assert.equal(count('level_ok') - ok, 2);
  assert.equal(count('level_no_skill') - bad, 0, 'an honest second level was flagged');
  progressCheck.noteLevelUp(r.player, 22, 23, Date.now(), 0);
  assert.equal(count('level_no_skill') - bad, 1, 'five left are not a level');
});

test('only what the count still says is carried over, and never more than was there', () => {
  progressCheck.mode = 'observe';
  const p = { id: 8, name: 'w' } as unknown as Player;
  const bad = count('level_no_skill');
  progressCheck.seed(p, 0);
  progressCheck.noteSkillRise(p, 30); // twenty of them in skills outside the class: no progress
  progressCheck.noteLevelUp(p, 5, 6, Date.now(), 0);
  progressCheck.noteLevelUp(p, 6, 7, Date.now(), 0);
  assert.equal(count('level_no_skill') - bad, 1);
  const q = { id: 9, name: 'x' } as unknown as Player;
  progressCheck.seed(q, 10);
  progressCheck.noteLevelUp(q, 5, 6, Date.now(), 500); // a client that says it has 500 left
  progressCheck.noteLevelUp(q, 6, 7, Date.now(), 490);
  assert.equal(count('level_no_skill') - bad, 2);
});
