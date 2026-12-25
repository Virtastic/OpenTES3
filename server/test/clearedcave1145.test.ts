// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1145: A CAVE STRANGERS HAVE CLEARED, AND THE PARTY THAT COMES AFTER THEM. A death is judged "due" when
// anybody is sent the cell, and the more people use a cell the sooner it is due: a friend who walked in after the others
// stood every enemy of the strangers up around the ones already inside, out of the body they were searching.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { WorldState } from '../src/core/worldstate';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-1', CELL = 'addamasartus';
const R = (index: number) => ({ __refnum: { index, contentFile: 1 } });
type Body = Record<string, unknown>;
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const NEAR: [number, number] = [100, 100], FAR: [number, number] = [9_000, 0], DOOR: [number, number] = [0, 9_000];

async function cave(t: test.TestContext) {
  const settled = WorldState.SETTLED_IN_MS;
  WorldState.SETTLED_IN_MS = 400;
  t.after(() => { WorldState.SETTLED_IN_MS = settled; });
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 32, loginPerMinPerIp: 600 }, time: { scale: 0 }, respawn: { busyVisitors: 3 } } as never });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === CELL)).value as { epoch: number }).epoch;
  const enter = async (name: string, [x, y]: [number, number]) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { playerId } = await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange(CELL, x, y, 0);
    const state = (await c.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === CELL)).value as { deaths: string[] };
    return { c, id: playerId, deaths: state.deaths.sort() };
  };
  const leave = async (who: { c: TestClient }) => { who.c.sendCellChange('elsewhere', 0, 0, 0); await settle(); };
  const kill = async (index: number, by: number, [x, y]: [number, number], more: Body = {}) => {
    peer.sendEvent('ActorDeath', { ref: R(index), cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'cave_bandit', hitters: [by], x, y, z: 0, rotZ: 0, ...more });
    await settle();
  };
  const revives = () => [...new Set(peer.inbox.events.filter((e) => e.name === 'ActorRevive').map((e) => (e.value as { ref: { __refnum: { index: number } } }).ref.__refnum.index))].sort();
  const seed = (index: number, contents: { id: string; n: number }[]) => peer.sendEvent('ContainerOpen', { ref: R(index), cellKey: CELL, contents });
  return { server, enter, leave, kill, seed, revives, advance: (h: number) => server.api.world.advanceTime(h) };
}

test('finding 1145: a friend who comes in late does not stand the strangers\' dead up around the one already inside', async (t) => {
  const w = await cave(t);
  const s = await w.enter('Stranger', NEAR);
  await w.kill(61, s.id, NEAR);
  await w.kill(62, s.id, FAR);
  await w.leave(s);
  w.advance(40); // eighty minutes: longer ago than twelve hours and the killer's day
  const a = await w.enter('Avis', NEAR);
  assert.deepEqual(a.deaths, ['c:61:1', 'c:62:1'], 'the cave is as the strangers left it');
  await settle(600); // Avis has been in there a while, at the first body
  await w.enter('Brannoc', DOOR);
  const c = await w.enter('Cyra', DOOR); // the third: twelve hours are enough now
  await settle();
  assert.deepEqual(c.deaths, ['c:61:1'], 'the one at Avis\'s feet stays down, the one round the corner is back');
  assert.deepEqual(w.revives(), [62]);
  // Avis goes on: at the next entry nobody is beside it.
  await w.leave(a);
  assert.deepEqual((await w.enter('Dorn', DOOR)).deaths, []);
  await settle();
  assert.deepEqual(w.revives(), [61, 62]);
});

test('finding 1145: whoever has just come in does not keep the cave empty', async (t) => {
  const w = await cave(t);
  WorldState.SETTLED_IN_MS = 10_000; // as it is: a slow machine is not a long stay
  const s = await w.enter('Stranger', NEAR);
  await w.kill(61, s.id, NEAR);
  await w.leave(s);
  w.advance(72);
  assert.deepEqual((await w.enter('Avis', NEAR)).deaths, [], 'due, and Avis is only now at the door beside it');
  await settle();
  assert.deepEqual(w.revives(), [61]);
});

test('finding 1145: the wait ends after a day', async (t) => {
  const w = await cave(t);
  const s = await w.enter('Stranger', NEAR);
  await w.kill(61, s.id, NEAR);
  await w.leave(s);
  w.advance(40);
  await w.enter('Avis', NEAR);
  await settle(600);
  w.advance(40); // 80 hours: due however few came
  assert.deepEqual((await w.enter('Brannoc', FAR)).deaths, ['c:61:1']);
  w.advance(24);
  assert.deepEqual((await w.enter('Cyra', FAR)).deaths, [], 'a day later it rises although somebody camps there');
});

// Checked, no defect: strangers emptied the quest's body and chest an hour ago. Whoever comes next finds the quest's items on their own copy.
test('a cave strangers emptied: the quest item on the body and in the chest is there for the next party, once each', async (t) => {
  const w = await cave(t);
  let op = 0;
  const take = async (who: { c: TestClient }, index: number, itemId: string) => {
    const opId = ++op;
    who.c.sendEvent('ContainerOpRequest', { ref: R(index), cellKey: CELL, opId, op: 'take', itemId, n: 1 });
    return ((await who.c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean }).ok;
  };
  const s = await w.enter('Stranger', NEAR);
  await w.kill(61, s.id, NEAR);
  for (const i of [61, 90]) w.seed(i, [{ id: 'quest_key', n: 1 }, { id: 'gold_001', n: 30 }]); // the body, and a chest
  await settle();
  assert.deepEqual([await take(s, 61, 'quest_key'), await take(s, 90, 'quest_key')], [true, true]);
  await w.leave(s);
  w.advance(30); // an hour
  const a = await w.enter('Avis', NEAR), b = await w.enter('Brannoc', NEAR);
  assert.deepEqual(a.deaths, ['c:61:1']);
  for (const x of [a, b]) for (const i of [61, 90]) {
    assert.equal(await take(x, i, 'quest_key'), true, `ref ${i}: the stranger's take is not this character's`);
    assert.equal(await take(x, i, 'quest_key'), false, `ref ${i}: once`);
  }
});

test('finding 1145: nor does one rise at its own place beside somebody, when it was killed elsewhere', async (t) => {
  const w = await cave(t);
  const s = await w.enter('Stranger', NEAR);
  await w.kill(61, s.id, FAR, { home: { x: NEAR[0], y: NEAR[1], z: 0 } }); // drawn away and killed there
  await w.leave(s);
  w.advance(40);
  const a = await w.enter('Avis', NEAR);
  await settle(600);
  await w.enter('Brannoc', DOOR);
  assert.deepEqual((await w.enter('Cyra', DOOR)).deaths, ['c:61:1'], 'Avis rests where it belongs');
  await w.leave(a);
  assert.deepEqual((await w.enter('Dorn', DOOR)).deaths, []);
});
