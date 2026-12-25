// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1763 (OT3-1063): A FULL PLACE. The simulator holds a limited number of private worlds a cell; who comes later is run in
// the shared one until a place is free. Their quest goes on meanwhile: the person and the thing that stand there for them only
// answer, also when somebody else at the same step got a place, and who is dead for them is not hit by their blows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { contentRef, eventsOf, groupWorld, settle, until, GROUP_CELL, type Body, type Friend } from './partygroup';

const K = (i: number) => `c:${i}:1`;
const GIVER = 40, DEAD = 41, ITEM = 45, NOT_MINE = 46, CROWD = 18; // 12 who hide somebody and 6 with a quest person: 18 of 24, the rest is kept for fights
const row = (i: number): [string, { id: string; ops: string[]; stages: string[] }] => [`c:${i}:0`, { id: `person ${i}`, ops: ['enable', 'disable'], stages: [] }];

test('finding 1763: the 19th world in a cell waits for a place: their quest person talks, their item is there, their dead stay dead', async (t) => {
  const w = await groupWorld(t, { limits: { harness: true, maxConnsPerIp: 200, loginPerMinPerIp: 6000 } },
    { [GROUP_CELL]: Object.fromEntries([GIVER, DEAD, ITEM, NOT_MINE, ...Array.from({ length: CROWD }, (_, i) => 1000 + i)].map(row)) });
  const { server, peer } = w;
  server.world.peerHolds = () => true; // the test's simulator sends no anchors
  const fact = (f: Friend, i: number, f1: { t: 'dead' } | { t: 'enabled' }) => server.phaseFacts.set(f.charId, GROUP_CELL, K(i), f1);
  for (const i of [GIVER, ITEM, NOT_MINE]) peer.sendEvent('ObjectEnabled', { ref: contentRef(i), cellKey: GROUP_CELL, enabled: false, script: 'x' });
  const folk: Friend[] = [];
  for (let i = 0; i < CROWD; i++) folk.push(await w.join(`Folk${String.fromCharCode(97 + i)}`));
  folk.forEach((f, i) => fact(f, 1000 + i, { t: i < 12 ? 'dead' : 'enabled' }));
  const first = folk[CROWD - 1]!; // at the same step of the same quest, and here before them
  for (const i of [GIVER, ITEM, NOT_MINE]) fact(first, i, { t: 'enabled' });
  await until(() => folk.every((f) => server.phases.keyOf(f.charId, GROUP_CELL) !== undefined), 'the crowd has its places');
  const q = await w.join('Quester');
  for (const i of [GIVER, ITEM]) fact(q, i, { t: 'enabled' });
  fact(q, DEAD, { t: 'dead' });
  await settle(300);
  assert.equal(server.phases.keyOf(q.charId, GROUP_CELL), undefined, 'no place for one more');

  const talk = async (i: number): Promise<Body> => {
    q.c.inbox.events = q.c.inbox.events.filter((e) => e.name !== 'DialogueLockResult');
    q.c.sendEvent('DialogueLock', { ref: contentRef(i), cellKey: GROUP_CELL, want: true });
    return (await q.c.waitEvent('DialogueLockResult')).value as Body;
  };
  const take = async (i: number, opId: number): Promise<Body> => {
    q.c.sendEvent('ObjectTakeRequest', { opId, ref: contentRef(i), cellKey: GROUP_CELL });
    return (await q.c.waitEvent('ObjectTakeResult', (v) => (v as Body)['opId'] === opId)).value as Body;
  };
  const strike = async (i: number): Promise<number> => {
    peer.inbox.events = peer.inbox.events.filter((e) => e.name !== 'CombatHit');
    q.c.sendEvent('CombatHit', { target: { ref: contentRef(i), cellKey: GROUP_CELL }, damage: { health: 5 }, attack: { type: 'chop' }, successful: true, strength: 1, sourceType: 'melee', weapon: 'iron_dagger' });
    await settle(200);
    return eventsOf(peer, 'CombatHit').length;
  };
  assert.equal((await talk(GIVER))['granted'], true, 'the quest person on their screen answers');
  q.c.sendEvent('ScriptActivate', { ref: contentRef(GIVER), cellKey: GROUP_CELL });
  await until(() => eventsOf(peer, 'ScriptActivate').length > 0, 'and is activated');
  assert.equal((await take(ITEM, 1))['ok'], true, 'the quest item on their screen can be taken');
  assert.equal(await strike(DEAD), 0, 'a blow at somebody dead for them would hit the shared one');
  // What only the other one has stays refused, and so does what is dead for them.
  assert.equal((await talk(NOT_MINE))['granted'], false);
  assert.equal((await take(NOT_MINE, 2))['ok'], false);
  assert.equal((await talk(DEAD))['granted'], false);
  assert.equal(await strike(1000), 1, 'somebody a stranger killed stands for them, and takes the blow');

  // A place becomes free: theirs, and nothing changes for them.
  folk[12]!.c.close();
  await until(() => server.phases.keyOf(q.charId, GROUP_CELL) !== undefined, 'a place of their own', 5_000);
  assert.equal((await talk(GIVER))['granted'], true);
  assert.equal(await strike(DEAD), 0);
  assert.equal((await take(NOT_MINE, 3))['ok'], false);
});
