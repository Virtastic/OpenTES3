// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-641, through a server: an ordinary content actor's shared death is forgotten sooner the more
// characters use the cell ([respawn]), never while a character that fought it is still in the
// cell, and the holder is asked to stand it up. A held cell, the sim peer reporting deaths,
// humans entering.

import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const CELL = 'addamasartus';
const R = (index: number) => ({ __refnum: { index, contentFile: 0 } });
type Body = Record<string, unknown>;
const settle = (ms = 150) => new Promise((r) => setTimeout(r, ms));

async function cave(t: { after(fn: () => unknown): void }, respawn: Record<string, unknown> = {}) {
  const dataDir = tmpDataDir();
  writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify({ uniqueActors: ['named_boss'], storyActors: {} }));
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 32, loginPerMinPerIp: 600 }, time: { scale: 0 }, respawn } as never });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === CELL)).value as { epoch: number }).epoch;
  /** A new character walks into the cave; resolves to its client, id and the state it was sent. */
  const enter = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { playerId } = await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange(CELL, 0, 0, 0);
    const state = (await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL)).value as { deaths: string[] };
    return { c, id: playerId, deaths: state.deaths };
  };
  const leave = async (who: { c: TestClient }) => {
    who.c.sendCellChange('elsewhere', 0, 0, 0);
    await who.c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === 'elsewhere');
  };
  const kill = async (index: number, record: string, more: Body = {}) => {
    peer.sendEvent('ActorDeath', { ref: R(index), cellKey: CELL, epoch, deathNo: 1, killedRecordId: record, ...more });
    await settle();
  };
  const revives = () => [...new Set(peer.inbox.events.filter((e) => e.name === 'ActorRevive').map((e) => (e.value as { ref: { __refnum: { index: number } } }).ref.__refnum.index))];
  const advance = (h: number) => server.api.world.advanceTime(h);
  return { server, peer, epoch, enter, leave, kill, revives, advance };
}

test('OT3-641: a cave bandit killed in a cell six characters use is back after 12 game hours, and the holder stands it up', async (t) => {
  const { enter, leave, kill, revives, advance } = await cave(t);
  const a = await enter('Killer');
  for (const n of ['Bera', 'Cato', 'Dana', 'Eno']) await leave(await enter(n)); // four more pass through
  await kill(61, 'cave_bandit', { hitters: [a.id] });
  await leave(a);
  advance(11);
  assert.deepEqual((await enter('Early')).deaths, ['c:61:0'], 'an hour short of the busy delay it is still dead');
  assert.deepEqual(revives(), []);
  advance(1);
  assert.deepEqual((await enter('Later')).deaths, [], '12 game hours after the kill the cave is populated again');
  await settle();
  assert.deepEqual(revives(), [61], 'the holder is asked to stand the bandit up');
});

test('OT3-641: a cell only its killer used keeps vanilla\'s 72 hours', async (t) => {
  const { enter, leave, kill, revives, advance } = await cave(t);
  const a = await enter('Loner');
  await kill(61, 'cave_bandit', { hitters: [a.id] });
  await leave(a);
  advance(50);
  a.c.sendCellChange(CELL, 0, 0, 0);
  const again = (await a.c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL)).value as { deaths: string[] };
  assert.deepEqual(again.deaths, ['c:61:0'], 'one character: 50 hours is not 72');
  await leave(a);
  advance(22);
  a.c.sendCellChange(CELL, 0, 0, 0);
  const back = (await a.c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === CELL)).value as { deaths: string[] };
  assert.deepEqual(back.deaths, []);
  await settle();
  assert.deepEqual(revives(), [61]);
});

test('OT3-641: nothing respawns on top of its killer; the wait is bounded by killerHoldHours', async (t) => {
  const { enter, leave, kill, revives, advance } = await cave(t, { busyVisitors: 2 });
  const a = await enter('Camper');
  await leave(await enter('Passer'));
  await kill(61, 'cave_bandit', { hitters: [a.id] });
  await kill(62, 'cave_rat', { hitters: [a.id] });
  advance(12);
  assert.deepEqual((await enter('Visitor')).deaths.sort(), ['c:61:0', 'c:62:0'], 'due, but its killer still stands in the cave');
  assert.deepEqual(revives(), []);
  advance(23);
  const held = await enter('Second');
  assert.deepEqual(held.deaths.sort(), ['c:61:0', 'c:62:0'], 'still waiting an hour before the hold runs out');
  advance(1);
  assert.deepEqual((await enter('Third')).deaths, [], 'killerHoldHours past due it returns even with the killer there');
  await settle();
  assert.deepEqual(revives().sort(), [61, 62]);
});

test('OT3-641: the killer leaving frees a due respawn at the next entry', async (t) => {
  const { enter, leave, kill, revives, advance } = await cave(t, { busyVisitors: 2 });
  const a = await enter('Hunter');
  await leave(await enter('Passer'));
  await kill(61, 'cave_bandit', { hitters: [a.id] });
  advance(13);
  assert.deepEqual((await enter('Visitor')).deaths, ['c:61:0']);
  await leave(a);
  assert.deepEqual((await enter('Next')).deaths, []);
  await settle();
  assert.deepEqual(revives(), [61]);
});

test('OT3-641: named actors, quest-item carriers, spawned actors and unnamed records are not paced; busyHours = 72 is vanilla', async (t) => {
  const { server, peer, epoch, enter, leave, kill, revives, advance } = await cave(t, { busyVisitors: 2 });
  server.world.questItemsCarriedBy = (rid) => (rid === 'key_carrier' ? ['some_key'] : []);
  const a = await enter('Hunter');
  await leave(await enter('Passer'));
  await kill(61, 'named_boss'); // the content table's unique list
  await kill(62, 'key_carrier'); // carries a quest item
  peer.sendEvent('ActorDeath', { ref: R(63), cellKey: CELL, epoch, deathNo: 1 }); // no record named
  await kill(64, 'guard', { respawns: true }); // Respawn-flagged: paced
  // A levelled spawn the peer rolled and named: its engine re-rolls the list on its own 72 h.
  peer.sendEvent('ObjectSpawnRequest', { tempId: 1, recordId: 'mudcrab', cellKey: CELL, x: 1, y: 2, z: 3, rotZ: 0, count: 1, actor: true });
  const net = ((await peer.waitEvent('ObjectSpawnAck')).value as { netId: number }).netId;
  peer.sendEvent('ActorDeath', { net, cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'mudcrab' });
  await settle();
  await leave(a);
  advance(13);
  assert.deepEqual((await enter('Visitor')).deaths.sort(), ['c:61:0', 'c:62:0', 'c:63:0', `n:${net}`], 'only the ordinary Respawn-flagged guard is back at the busy delay');
  await settle();
  assert.deepEqual(revives(), [64], 'forgotten before the engine\'s own 72 h, so the holder is asked to stand it up');
  advance(59);
  assert.deepEqual((await enter('Late')).deaths, [], 'everything is back at 72 h, as before');

  const off = await cave(t, { busyVisitors: 2, busyHours: 72 });
  const b = await off.enter('Hunter');
  await off.leave(await off.enter('Passer'));
  await off.kill(61, 'cave_bandit', { hitters: [b.id] });
  await off.leave(b);
  off.advance(71);
  assert.deepEqual((await off.enter('Visitor')).deaths, ['c:61:0'], 'busyHours = 72: the vanilla delay however busy the cell');
});

// Finding 2538: a caravaner a creature's spell or a fall had killed was an open-world mob: away for everybody for up to 72 h.
test('finding 2538: somebody peaceful whom no player fought is back after two game hours, also before those who wait there', async (t) => {
  const { peer, epoch, enter, kill, revives, advance } = await cave(t);
  const mind = (index: number, fight: number) => peer.sendEvent('ActorDisposition', { ref: R(index), cellKey: CELL, epoch, disposition: 50, ai: { fight, flee: 0, alarm: 0 } });
  mind(61, 30); // a caravaner
  mind(62, 90); // attacks everybody on sight
  mind(64, 30); // fought by a player
  const a = await enter('Traveller');
  await kill(61, 'caravaner');
  await kill(62, 'cave_bandit');
  await kill(63, 'pack_guar'); // a creature: its Fight is never told
  await kill(64, 'smith', { hitters: [a.id] });
  advance(1.9);
  await settle(2500); // the pass that stands up who is due
  assert.deepEqual(revives(), [], 'not at once: what killed them may be there still');
  advance(0.2);
  await a.c.waitUntil(() => revives().includes(61), 'the caravaner stands up although nobody comes in');
  assert.deepEqual((await enter('Later')).deaths.sort(), ['c:62:0', 'c:63:0', 'c:64:0'], 'the others keep the open world\'s delay');
  assert.deepEqual(revives(), [61]);
});

// OT3-664: most outdoor creatures are levelled-list spawns (n:), which the peer's engine re-rolls
// only when it loads the cell, 72 h after the death: a busy cell it never unloads stayed empty.
// The holder flags a list spawn's death (`lev`); its row is paced like an open-world mob's, and
// when the server forgets it the holder is asked to re-roll the list (ActorReroll) until it
// answers ActorRerolled. A summon or a script's PlaceAt (no `lev`) keeps the old rules.
test('OT3-664: a levelled spawn is paced, and the holder is asked to re-roll its list until it answers', async (t) => {
  const { peer, epoch, enter, leave, advance } = await cave(t, { busyVisitors: 2 });
  const named = async (tempId: number, recordId: string) => {
    peer.sendEvent('ObjectSpawnRequest', { tempId, recordId, cellKey: CELL, x: 1, y: 2, z: 3, rotZ: 0, count: 1, actor: true });
    return ((await peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === tempId)).value as { netId: number }).netId;
  };
  const crab = await named(1, 'mudcrab');
  const summon = await named(2, 'bonewalker_summon');
  const a = await enter('Hunter');
  await leave(await enter('Passer'));
  peer.sendEvent('ActorDeath', { net: crab, cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'mudcrab', lev: true, hitters: [a.id] });
  peer.sendEvent('ActorDeath', { net: summon, cellKey: CELL, epoch, deathNo: 1, killedRecordId: 'bonewalker_summon' });
  await settle();
  const rerolls = () => peer.inbox.events.filter((e) => e.name === 'ActorReroll').map((e) => (e.value as { net: number; cellKey: string; epoch: number }));
  advance(13);
  assert.deepEqual((await enter('Visitor')).deaths.sort(), [`n:${crab}`, `n:${summon}`].sort(), 'due at the busy delay, but its killer still stands there');
  assert.deepEqual(rerolls(), []);
  await leave(a);
  assert.deepEqual((await enter('Next')).deaths, [`n:${summon}`], 'the list spawn is forgotten at the busy delay; the summon keeps 72 h');
  await settle();
  assert.deepEqual(rerolls().map((r) => [r.net, r.cellKey, r.epoch]), [[crab, CELL, epoch]], 'the holder is asked to re-roll the crab\'s list');
  // Not answered (the corpse was not loaded there): asked again with the cell's next state send.
  await enter('Another');
  await settle();
  assert.equal(rerolls().length, 2, 'asked again until it answers');
  peer.sendEvent('ActorRerolled', { net: crab, cellKey: CELL, epoch, ok: true });
  await settle();
  await enter('After');
  await settle();
  assert.equal(rerolls().length, 2, 'answered: not asked again');
});
