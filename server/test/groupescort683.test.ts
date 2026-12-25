// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 683): a party member who walks a quest NPC (phase/escort.ts) while the leader,
// whose world the party stands in, comes and goes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { groupWorld, settle, until, contentRef, GROUP_CELL as CELL, type Friend, type GroupWorld } from './partygroup';

const X = 'c:50:1', OLD = 'c:90:1', FAR = '6,6';
const REFS = { [CELL]: { 'c:50:0': { id: 'lost pilgrim' } } };
const REFS_Q = { [CELL]: { 'c:50:0': { id: 'lost pilgrim', stages: ['pilgrimage:10', 'pilgrimage:20'] } } };
const tag = (w: GroupWorld, f: Friend, cell = CELL) => w.server.world.avatarPhaseKey(f.me, cell);
const live = (w: GroupWorld, ref: string, cell = CELL) => w.server.world.variants.inCell(cell).filter((v) => v.refKey === ref && v.state === 'live');
const own = (w: GroupWorld, f: Friend) => w.server.playerStore.getCached(f.charId)?.facts?.[CELL]?.[X];

test('finding 683: a friend who walks a quest NPC meets the leader: the NPC stays with them, for everyone to see', async (t) => {
  const w = await groupWorld(t, {}, { [CELL]: { 'c:50:0': { id: 'lost pilgrim' } } });
  const b = await w.join('Brannoc'), a = await w.join('Avis'), c = await w.join('Cyra');
  w.party(a, b, c);
  await w.walk(a, FAR); await w.walk(c, FAR);
  await settle(1800);
  assert.equal(w.server.world.onEscortOrder?.(b.me, CELL, CELL, X), 'forked');
  await settle();
  assert.equal(live(w, X).length, 1);
  await w.walk(a, CELL); await w.walk(c, CELL);
  await settle(2500);
  const copies = live(w, X);
  assert.equal(copies.length, 1);
  for (const p of [a, b, c]) assert.equal(tag(w, p), copies[0]!.phase, `${p.name} stands with the pilgrim`);
  assert.equal(copies[0]!.follow, b.id, 'who still follows Brannoc');
  // Avis's own pilgrim is untouched: apart again, theirs waits at home and Brannoc walks on.
  await w.walk(a, FAR);
  await until(() => own(w, a) === undefined, 'nothing of it in Avis\'s own record');
  assert.equal(live(w, X).length, 1, 'Brannoc still has him');
  assert.equal(tag(w, b), live(w, X)[0]!.phase);
});
test('finding 683: with the leader beside them, whose story differs here, a friend can still start walking the NPC', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  assert.equal(w.server.phaseFacts.set(a.charId, CELL, OLD, { t: 'dead' }), true);
  w.party(a, b, c);
  await settle();
  assert.equal(w.server.world.onEscortOrder?.(b.me, CELL, CELL, X), 'forked');
  await settle(2500);
  const copies = live(w, X);
  assert.equal(copies.length, 1);
  for (const p of [a, b, c]) assert.equal(tag(w, p), copies[0]!.phase, `${p.name} stands with the pilgrim`);
});

test('finding 683: where the walk ends, the NPC stays put; he does not go on with a friend who was only there', async (t) => {
  const w = await groupWorld(t, {}, REFS_Q);
  const a = await w.join('Avis'), b = await w.join('Brannoc'), c = await w.join('Cyra');
  w.server.playerStore.update(b.charId, (d) => { (d.journal ??= {})['pilgrimage'] = 10; }, 'soon');
  w.party(a, b, c);
  await settle();
  assert.equal(w.server.world.onEscortOrder?.(b.me, CELL, CELL, X), 'forked');
  await settle(300);
  // They all walk to the shrine, and Brannoc's quest leaves the pilgrim there.
  const K = live(w, X)[0]!.phase;
  for (const p of [a, b, c]) await w.walk(p, '0,1');
  w.peer.sendEvent('ActorCellChange', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase: K, toCellKey: '0,1', x: 4096, y: 12000, z: 0, rotZ: 0 });
  await settle(400);
  assert.equal(live(w, X, '0,1').length, 1, 'the pilgrim came along');
  for (const p of [a, b, c]) assert.equal(tag(w, p, '0,1'), live(w, X, '0,1')[0]!.phase, `${p.name} walks with him`);
  assert.equal(w.server.phaseFacts.set(b.charId, CELL, X, { t: 'moved', cell: '0,1', pos: [4100, 12100, 0], rot: [0, 0, 0] }), true);
  await settle(4500);
  w.peer.sendEvent('ResyncRequest', { cellKey: '0,1' }); // the test's peer holds one cell: it reads this one now
  await settle(300);
  const at = live(w, X, '0,1');
  assert.deepEqual(at.map((v) => [v.kind, v.follow, v.pose?.y]), [['rest', undefined, 12100]], 'he stands where the quest put him, following nobody');
  for (const p of [a, b, c]) assert.equal(tag(w, p, '0,1'), at[0]!.phase, `${p.name} sees him there`);
  // They part: he waits at home for the two whose quest it was not.
  for (const p of [a, c]) await w.walk(p, FAR);
  for (const p of [a, c]) await until(() => own(w, p) === undefined, `${p.name}'s own pilgrim is home`);
  assert.equal(own(w, b)?.t, 'moved');
});

test('finding 683: a friend walks the NPC through a door to where the leader waits', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const b = await w.join('Brannoc'), a = await w.join('Avis'), c = await w.join('Cyra');
  assert.equal(w.server.phaseFacts.set(a.charId, '6,7', 'c:91:1', { t: 'dead' }), true); // Avis has been here before
  w.party(a, b, c);
  await w.walk(a, '6,7'); await w.walk(c, '6,7');
  await settle(1800);
  assert.equal(w.server.world.onEscortOrder?.(b.me, CELL, CELL, X), 'forked');
  await settle(300);
  const K = live(w, X)[0]!.phase;
  await w.walk(b, '6,7');
  w.peer.sendEvent('ActorCellChange', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), vphase: K, toCellKey: '6,7', x: 53000, y: 61000, z: 0, rotZ: 0 });
  await settle(2500);
  const copies = live(w, X, '6,7');
  assert.equal(copies.length, 1, 'he came through the door');
  for (const p of [a, b, c]) assert.equal(tag(w, p, '6,7'), copies[0]!.phase, `${p.name} stands with him`);
});

test('finding 683: the walk starts the moment the leader has gone: the leader still has the NPC at home once they are apart', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const b = await w.join('Brannoc'), a = await w.join('Avis');
  w.party(a, b);
  await settle();
  await w.walk(a, FAR); // the party still counts as together for a moment
  assert.equal(w.server.world.onEscortOrder?.(b.me, CELL, CELL, X), 'forked');
  await until(() => own(w, a) === undefined, 'nothing of it in Avis\'s own record');
  assert.equal(live(w, X).length, 1, 'Brannoc still has him');
  assert.equal(tag(w, b), live(w, X)[0]!.phase, 'and sees him');
});

test('finding 683: the leader was away from the keyboard when the walk began, and leaves: it is none of theirs', async (t) => {
  const w = await groupWorld(t, {}, REFS);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.party(a, b);
  w.awake(a, false);
  await settle();
  assert.equal(w.server.world.onEscortOrder?.(b.me, CELL, CELL, X), 'forked');
  await settle(300);
  assert.equal(own(w, a)?.t, 'forked', 'Avis\'s world holds the walk while they stand together');
  await w.walk(a, FAR);
  await until(() => own(w, a) === undefined, 'nothing of it in Avis\'s own record', 8000);
  assert.equal(live(w, X).length, 1, 'Brannoc still has him');
  assert.equal(tag(w, b), live(w, X)[0]!.phase);
});

test('finding 683: the quest holder falls and wakes far away: the friend beside the NPC walks him on (findings 210, 296)', async (t) => {
  const w = await groupWorld(t, {}, REFS_Q);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.server.playerStore.update(a.charId, (d) => { (d.journal ??= {})['pilgrimage'] = 10; }, 'soon'); // not Brannoc's quest
  w.party(a, b);
  await settle();
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await settle(300);
  assert.equal(live(w, X)[0]?.follow, a.id);
  await w.walk(a, FAR);
  await until(() => live(w, X)[0]?.follow === b.id, 'he follows Brannoc now', 30_000 /* LEAD_AWAY_MS first */);
  assert.equal(tag(w, b), live(w, X)[0]!.phase, 'who sees him');
});

test('finding 683: the quest holder drops: the friend beside the NPC keeps him (finding 210)', async (t) => {
  const w = await groupWorld(t, {}, REFS_Q);
  const a = await w.join('Avis'), b = await w.join('Brannoc');
  w.server.playerStore.update(a.charId, (d) => { (d.journal ??= {})['pilgrimage'] = 10; }, 'soon');
  w.party(a, b);
  await settle();
  assert.equal(w.server.world.onEscortOrder?.(a.me, CELL, CELL, X), 'forked');
  await settle(300);
  a.c.close();
  await until(() => live(w, X)[0]?.follow === b.id, 'he follows Brannoc now', 15_000);
  assert.equal(tag(w, b), live(w, X)[0]!.phase, 'who sees him');
});
