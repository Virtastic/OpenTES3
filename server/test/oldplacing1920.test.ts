// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1920: A QUEST PLACED AN NPC WITHIN ITS OWN CELL WHILE THE BUILD OF 16 NOVEMBER RAN (Karrod, Goval Ralen, Garding,
// Carnius Magius). That build stored the place and not that the character has the NPC there for themselves (`here`, finding 763), so with
// the release it stood on its first spot for them until a script placed it again, which most never do.
import test from 'node:test';
import assert from 'node:assert/strict';
import type { Fact } from '../src/phase/facts';
import { CELL, K, R, questWorld, settle, type Body } from './questmpworld';

const NPC = 70, DOOR = 71, HIDDEN = 72, WALKED = 73;
const HOMES = { 'actor-homes.json': { [CELL]: { [`c:${NPC}:0`]: 1, [`c:${HIDDEN}:0`]: 1, [`c:${WALKED}:0`]: 1 } } };
const SPOT = { x: 700, y: -1140, z: 290 };
/** As the old build wrote it: phase/capture.ts nextFact 'move' at 8093645c. */
const OLD: Fact = { t: 'moved', cell: CELL, pos: [SPOT.x, SPOT.y, SPOT.z], rot: [0, 0, 1.5] };
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;
const phaseOf = (w: World, p: Who): string | undefined => w.server.world.playerPhaseKey?.(p.charId, CELL);
const poseOf = (w: World, p: Who): unknown => ((w.peerState()?.['variants'] as Body[] | undefined) ?? []).find((v) => v['ref'] === K(NPC) && v['phase'] === phaseOf(w, p))?.['pose'];
const world = (t: test.TestContext) => questWorld(t, { [NPC]: 'karrod', [DOOR]: 'a_door', [HIDDEN]: 'falco galenus', [WALKED]: 'garding' }, { tables: HOMES });

/** Ada played on the old build, logged out, and comes back. */
const back = async (w: World, facts: Record<string, Fact>, before?: () => Promise<void>): Promise<Who> => {
  const first = await w.join('Ada');
  first.c.close();
  await settle(300);
  w.server.playerStore.touchFacts(first.charId, CELL);
  w.server.playerStore.update(first.charId, (d) => { d.facts = { [CELL]: structuredClone(facts) }; }, 'now');
  await before?.();
  const again = await w.join('Ada', true);
  await settle(500);
  await w.reread();
  return again;
};

test('finding 1920: the NPC stands where their quest put it from the first login on, for them alone', async (t) => {
  const w = await world(t);
  const bo = await w.join('Bo');
  let ada = await back(w, { [K(NPC)]: OLD });
  assert.deepEqual(w.fact(ada, NPC), { ...OLD, here: true });
  assert.deepEqual(poseOf(w, ada), { ...SPOT, rotZ: 1.5 }, 'their own copy, where the script put it');
  assert.equal(phaseOf(w, bo), undefined, 'a stranger keeps the one of the world');
  // The second login changes nothing more.
  const key = phaseOf(w, ada);
  ada.c.close();
  await settle(300);
  ada = await w.join('Ada', true);
  await settle(500);
  assert.deepEqual(w.fact(ada, NPC), { ...OLD, here: true });
  assert.equal(phaseOf(w, ada), key);
});

test('finding 1920: what lies under or over the placing stays, and nothing else is touched', async (t) => {
  const w = await world(t);
  const away: Fact = { t: 'moved', cell: '5,5', pos: [1, 2, 3], rot: [0, 0, 0] };
  const gone: Fact = { t: 'disabled', under: OLD };
  const ada = await back(w, { [K(NPC)]: { ...OLD, under: { t: 'invDelta', items: { gold_001: 5 } } } as Fact, [K(DOOR)]: OLD, [K(HIDDEN)]: gone, [K(WALKED)]: away });
  assert.deepEqual(w.fact(ada, NPC), { ...OLD, here: true, under: { t: 'invDelta', items: { gold_001: 5 } } });
  assert.deepEqual(w.fact(ada, DOOR), OLD, 'a door has no copy');
  assert.deepEqual(w.fact(ada, HIDDEN), gone, 'taken away since');
  assert.deepEqual(w.fact(ada, WALKED), away, 'another cell needs no mark');
});

test('finding 1920: one the world does not show is not brought in by it', async (t) => {
  const w = await world(t);
  const ada = await back(w, { [K(HIDDEN)]: OLD }, async () => {
    w.peer.sendEvent('ObjectEnabled', { ref: R(HIDDEN), cellKey: CELL, enabled: false, script: 'Startup' });
    await settle(1500);
  });
  assert.deepEqual(w.fact(ada, HIDDEN), OLD);
});

test('finding 1920: not while everybody is fighting that one: Dagoth Ur, and a page that comes back in the middle', async (t) => {
  const w = await world(t);
  const bo = await w.join('Bo');
  const ada = await back(w, { [K(NPC)]: OLD }, async () => {
    w.peer.sendEvent('ActorAI', { ref: R(NPC), cellKey: CELL, epoch: w.epoch, combat: bo.id });
    await settle(200);
  });
  assert.deepEqual(w.fact(ada, NPC), OLD);
  assert.equal(phaseOf(w, ada), undefined, 'they still see the one that is fought');
});
