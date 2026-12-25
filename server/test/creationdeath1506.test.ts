// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1506: a character in creation runs the actors around them on their own page and is not told of the
// shared ones (OT3-278). A death nobody fought (a guard's, a fall) is every witness's, and they were counted as one: the
// kill was on their record and the actor dead in their world for good, while he stood in front of them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { contentRef, eventsOf, groupWorld, settle, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1';
const doc = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId);
const REFS = { [CELL]: { 'c:50:0': { id: 'fargoth' } } };

test('finding 1506: a death in the shared world that nobody fought is not a witness\'s in creation', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const done = await w.join('Done'), making = await w.join('Making');
  making.me.inChargen = true;
  w.peer.sendEvent('ActorDeath', { ref: contentRef(50), cellKey: CELL, epoch: w.epoch, deathNo: 1, killedRecordId: 'fargoth' });
  await settle(500);
  assert.deepEqual([doc(w, done)?.kills?.['fargoth'], doc(w, done)?.facts?.[CELL]?.[X]?.t], [1, 'dead'], 'control: who saw it');
  assert.equal(eventsOf(making.c, 'ActorDeath').length, 0, 'they are not shown it');
  assert.deepEqual([doc(w, making)?.kills?.['fargoth'], doc(w, making)?.facts?.[CELL]?.[X]?.t], [undefined, undefined], 'and it is not theirs');
});

test('finding 1506 with 1470: the one a stranger\'s quest needs rises, and is not lent dead to who is in creation', async (t) => {
  const w = await groupWorld(t, {}, REFS, { 'story-kills.json': { fargoth: [{ quest: 'writ', index: 20 }] } });
  const killer = await w.join('Killer'), wants = await w.join('Wants'), by = await w.join('Beside'), making = await w.join('Making');
  making.me.inChargen = true;
  w.server.playerStore.update(wants.charId, (d) => { d.journal = { writ: 10 }; });
  w.peer.sendEvent('ActorDeath', { ref: contentRef(50), cellKey: CELL, epoch: w.epoch, deathNo: 1, killedRecordId: 'fargoth', killerPlayerId: killer.id, hitters: [killer.id] });
  for (let i = 0; i < 60 && doc(w, by)?.facts?.[CELL]?.[X] === undefined; i++) await settle(200);
  assert.equal(doc(w, by)?.facts?.[CELL]?.[X]?.t, 'dead', 'control: lent to the bystander, who saw him fall');
  assert.equal(doc(w, making)?.facts?.[CELL]?.[X], undefined);
});
