// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1469: WHO HOLDS A DEATH FOR GOOD READS IT TOO. In a private fight every partner in it gets the count and the lasting
// `dead` record. With script classes on, OnDeath went by the rule for party credit instead (near the fighter, and at the keyboard within
// 5 minutes): the fighter walked off with the poison still working, or the friend was in the kitchen for the end of it, and that friend
// had a dead man for good and never the stage his OnDeath writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, R, evs, questWorld, settle } from './questmpworld';

const N = 71, ID = 'story_man';
for (const [name, leaves, active] of [
  ['the fighter walks off before he falls', true, true],
  ['the friend has not touched a key since the fight began, five minutes ago', false, false],
  ['both are there', false, true],
] as const) test(`${name}: the friend who holds the death reads it, once; a stranger does not`, async (t) => {
  const w = await questWorld(t, { [N]: ID }, { storyKills: { [ID]: [{ quest: 'tq', index: 10 }] },
    tables: { 'script-classes.json': { story_death: { run: 'client' } } }, config: { sharing: { scriptClasses: true } } });
  const a = await w.join('Ana'), b = await w.join('Bo'), c = await w.join('Cy');
  await w.party(a, b);
  const bo = w.server.roster.get(b.id)!;
  bo.lastInputAt = Date.now();
  await w.blow(a, N);
  const vphase = w.server.phases.keyOf(a.charId, CELL)!;
  assert.equal(w.server.phases.keyOf(b.charId, CELL), vphase, 'Bo is in the fight');
  if (!active) bo.lastInputAt = bo.lastActivityAt = Date.now() - 6 * 60_000;
  if (leaves) a.c.sendCellChange('20,20', 164_000, 164_000, 0);
  await settle(300);
  w.peer.sendEvent('ActorDeath', { ref: R(N), cellKey: CELL, epoch: w.epoch, vphase, deathNo: 1, killedRecordId: ID, killerPlayerId: w.peer.playerId, hitters: [a.id] });
  await settle(2500);
  const got = (p: typeof a) => [w.fact(p, N)?.t, evs(p.c, 'WorldKillCount').length, evs(p.c, 'ActorOnDeath').length];
  assert.deepEqual(got(b), ['dead', 1, 1], 'Bo: the record, the count, the OnDeath');
  assert.deepEqual(got(a), leaves ? [undefined, 0, 0] : ['dead', 1, 1], 'Ana: all of it, or, not there, none of it: he stands for her');
  assert.deepEqual(got(c), [undefined, 0, 0], 'Cy: none of it');
});
