// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1721: LAID ON A BODY TO BE FETCHED LATER. A cave many people use brings its dead back after twelve hours of
// the game's time (24 minutes). The body went with everything on it, also what somebody had put there: their own things.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const STAFF = 'staff_magnus_unique';
const PASS = 'peer-secret-1', CELL = 'addamasartus', SWORD = 'daedric longsword';
type Body = Record<string, unknown>;
type Ref = { ref: { __refnum: { index: number; contentFile: number } } } | { net: number };
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const BANDIT: Ref = { ref: { __refnum: { index: 61, contentFile: 1 } } };

async function cave(t: test.TestContext) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 32, loginPerMinPerIp: 600 }, time: { scale: 0 }, respawn: { busyVisitors: 3 } } as never });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 0, 0, 0);
  const epoch = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === CELL)).value as { epoch: number }).epoch;
  const enter = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { playerId } = await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange(CELL, 9000, 0, 0);
    const state = (await c.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === CELL)).value as { deaths: string[] };
    return { c, id: playerId, deaths: state.deaths };
  };
  type Who = Awaited<ReturnType<typeof enter>>;
  const kill = async (ref: Ref, deathNo: number, by: Who, over: Body = {}, more: string[] = []) => {
    peer.sendEvent('ActorDeath', { ...ref, cellKey: CELL, epoch, deathNo, killedRecordId: 'cave_bandit', hitters: [by.id], x: 0, y: 0, z: 0, rotZ: 0, ...over } as never);
    peer.sendEvent('ContainerOpen', { ...ref, cellKey: CELL, contents: [{ id: 'gold_001', n: 10 }, ...more.map((id) => ({ id, n: 1 }))] } as never);
    await settle(300);
  };
  let op = 0;
  const doOp = async (who: Who, ref: Ref, what: 'take' | 'put', itemId: string, n = 1): Promise<boolean> => {
    const opId = ++op;
    who.c.sendEvent('ContainerOpRequest', { ...ref, cellKey: CELL, opId, op: what, itemId, n } as never);
    return ((await who.c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean }).ok;
  };
  const items = async (who: Who, ref: Ref) => {
    const seen = who.c.inbox.events.length;
    who.c.sendEvent('ContainerOpen', { ...ref, cellKey: CELL, contents: [] } as never);
    await settle(300);
    const s = who.c.inbox.events.slice(seen).filter((e) => e.name === 'ContainerState').pop()?.value as { items: { id: string; n: number }[] } | undefined;
    return s?.items.map((i) => `${i.id} ${i.n}`).sort();
  };
  const leave = async (...who: Who[]) => { for (const w of who) w.c.sendCellChange('elsewhere', 0, 0, 0); await settle(); };
  return { server, peer, epoch, enter, kill, doOp, items, leave, advance: (h: number) => server.api.world.advanceTime(h) };
}

test('finding 1721: he stands again and carries what was put on him; it is on his next body, for its owner alone', async (t) => {
  const w = await cave(t);
  const a = await w.enter('Avis'), b = await w.enter('Brannoc');
  await w.kill(BANDIT, 1, a);
  assert.equal(await w.doOp(a, BANDIT, 'take', 'gold_001', 10), true);
  assert.equal(await w.doOp(a, BANDIT, 'put', SWORD), true);
  await w.leave(a, b);
  w.advance(13);
  const c = await w.enter('Cyra'); // the third: a busy cave
  assert.deepEqual(c.deaths, [], 'the cave is back');
  await w.kill(BANDIT, 2, c);
  a.c.sendCellChange(CELL, 9000, 0, 0);
  await settle(300);
  assert.deepEqual(await w.items(a, BANDIT), [`${SWORD} 1`, 'gold_001 10']);
  assert.deepEqual(await w.items(c, BANDIT), ['gold_001 10']);
  assert.equal(await w.doOp(a, BANDIT, 'take', SWORD), true);
  assert.equal(await w.doOp(a, BANDIT, 'take', SWORD), false, 'once');
});

test('finding 1721: nothing put on him: his next body is as ever, and an operator\'s reset keeps what was', async (t) => {
  const w = await cave(t);
  const a = await w.enter('Avis');
  await w.kill(BANDIT, 1, a);
  assert.equal(await w.doOp(a, BANDIT, 'put', 'gold_001', 5), true); // on top of his ten
  await w.leave(a);
  w.advance(73);
  const b = await w.enter('Brannoc');
  assert.deepEqual(b.deaths, []);
  await w.server.api.world.resetCell(CELL);
  await w.kill(BANDIT, 2, b);
  a.c.sendCellChange(CELL, 9000, 0, 0);
  await settle(300);
  assert.deepEqual([await w.items(a, BANDIT), await w.items(b, BANDIT)], [['gold_001 15'], ['gold_001 10']]);
});

test('finding 1721: a creature of a list with somebody\'s things on it lies there for the original\'s three days', async (t) => {
  const w = await cave(t);
  const a = await w.enter('Avis');
  const spawn = async (tempId: number): Promise<Ref> => {
    w.peer.sendEvent('ObjectSpawnRequest', { tempId, recordId: 'rat', cellKey: CELL, x: 1, y: 2, z: 3, rotZ: 0, count: 1, actor: true });
    return { net: ((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === tempId)).value as { netId: number }).netId };
  };
  const rat = await spawn(1), other = await spawn(2);
  for (const r of [rat, other]) await w.kill(r, 1, a, { lev: true, killedRecordId: 'rat' });
  assert.equal(await w.doOp(a, rat, 'put', SWORD), true);
  await w.leave(a, await w.enter('Brannoc'));
  w.advance(13);
  const net = (r: Ref) => `n:${(r as { net: number }).net}`;
  assert.deepEqual((await w.enter('Cyra')).deaths, [net(rat)], 'the other one is back');
  w.advance(60);
  assert.deepEqual((await w.enter('Dorn')).deaths, []);
});

test('finding 2620: the simulator goes and another comes: a body with somebody\'s things on it lies there still, for the rest of its three days', async (t) => {
  const w = await cave(t);
  const a = await w.enter('Avis');
  const spawn = async (tempId: number): Promise<{ net: number }> => {
    w.peer.sendEvent('ObjectSpawnRequest', { tempId, recordId: 'rat', cellKey: CELL, x: 1, y: 2, z: 3, rotZ: 0, count: 1, actor: true });
    return { net: ((await w.peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === tempId)).value as { netId: number }).netId };
  };
  const rat = await spawn(1), other = await spawn(2);
  for (const r of [rat, other]) await w.kill(r, 1, a, { lev: true, killedRecordId: 'rat', x: 40, y: 50, z: 6 });
  assert.equal(await w.doOp(a, rat, 'put', SWORD), true);
  w.peer.close();
  await w.peer.closed;
  await settle();
  const next = await TestClient.simPeer(w.server.port, PASS, 'Peer2');
  t.after(() => next.close());
  next.sendCellChange(CELL, 0, 0, 0);
  await next.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === CELL);
  const told = (await next.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === CELL)).value as { placed: { netId: number; x: number; y: number; z: number }[]; deaths: string[] };
  assert.deepEqual(told.placed.map((p) => [p.netId, p.x, p.y, p.z]), [[rat.net, 40, 50, 6]], 'to build where it fell; the other one went with its engine');
  assert.deepEqual(told.deaths, [`n:${rat.net}`]);
  assert.equal(await w.doOp(a, rat, 'take', SWORD), true);
  assert.equal(await w.doOp(a, rat, 'put', SWORD), true);
  await w.leave(a);
  w.advance(73);
  assert.deepEqual((await w.enter('Brannoc')).deaths, []);
  await settle();
  assert.deepEqual(next.inbox.events.filter((e) => e.name === 'ObjectDelete').map((e) => (e.value as { net: number }).net), [rat.net], 'and the simulator is told that the body is gone');
});

test('finding 2622: a trader is killed and stands again: what was sold to him is on his body meanwhile, and for sale again after', async (t) => {
  const w = await cave(t);
  const trades = () => w.peer.sendEvent('ContainerOpen', { ...BANDIT, cellKey: CELL, contents: [{ id: 'arrow', n: 10 }], gold: 500 } as never);
  const a = await w.enter('Avis');
  trades();
  a.c.sendEvent('PlayerInventory', { items: [{ id: SWORD, n: 1 }] });
  await settle();
  assert.equal(await w.doOp(a, BANDIT, 'put', SWORD), true, 'sold');
  await w.kill(BANDIT, 1, a);
  for (const h of [25, 25]) {
    w.advance(h);
    assert.deepEqual(await w.items(a, BANDIT), ['arrow 10', `${SWORD} 1`], 'a body clears nothing out');
  }
  await w.leave(a);
  w.advance(24);
  const b = await w.enter('Brannoc');
  assert.deepEqual(b.deaths, [], 'he stands');
  trades();
  await settle();
  assert.deepEqual(await w.items(b, BANDIT), ['arrow 10', `${SWORD} 1`]);
  assert.deepEqual([await w.doOp(b, BANDIT, 'take', SWORD), await w.doOp(b, BANDIT, 'take', SWORD)], [true, false], 'one, as he had');
});

// A Respawn-flagged trader is stood up by the simulator's engine, only when his place loads again: until then the simulator still has
// the old body, with what was sold to him on it. `body`: it is read as a body; else as a living trader's pack (a page that answers itself).
for (const body of [true, false]) test(`finding 2622: his old pack is read once more (${body ? 'a body' : 'a trader'}): what was sold to him is there once, for one`, async (t) => {
  const w = await cave(t);
  const own = [{ id: 'arrow', n: 10 }], old = [{ id: 'arrow', n: 15 }, { id: SWORD, n: 1 }];
  const read = (contents: Body[], gold?: number) => w.peer.sendEvent('ContainerOpen', { ...BANDIT, cellKey: CELL, contents, ...(gold === undefined ? {} : { gold }) } as never);
  const a = await w.enter('Avis');
  read(own, 500);
  a.c.sendEvent('PlayerInventory', { items: [{ id: SWORD, n: 1 }, { id: 'arrow', n: 5 }] });
  await settle();
  assert.equal(await w.doOp(a, BANDIT, 'put', SWORD), true, 'sold');
  assert.equal(await w.doOp(a, BANDIT, 'put', 'arrow', 5), true, 'sold, of a kind he has himself');
  await w.kill(BANDIT, 1, a, { respawns: true });
  await w.leave(a);
  w.advance(74);
  let b = await w.enter('Brannoc');
  assert.deepEqual(b.deaths, [], 'forgotten');
  read(old, body ? undefined : 500);
  await settle();
  if (body) {
    assert.deepEqual(await w.items(b, BANDIT), ['arrow 10'], 'the body has his own things');
    assert.equal(await w.doOp(b, BANDIT, 'take', SWORD), false);
    await w.kill(BANDIT, 2, b, { respawns: true });
    await w.leave(b);
    w.advance(74);
    b = await w.enter('Cyra');
    assert.deepEqual(b.deaths, []);
    read(own, 500);
    await settle();
  }
  assert.deepEqual(await w.items(b, BANDIT), ['arrow 15', `${SWORD} 1`], 'he trades');
  a.c.sendCellChange(CELL, 9000, 0, 0);
  await settle(300);
  assert.deepEqual([await w.doOp(b, BANDIT, 'take', SWORD), await w.doOp(a, BANDIT, 'take', SWORD), await w.doOp(b, BANDIT, 'take', SWORD)], [true, false, false], 'one');
});

test('finding 1722: who has had the artifact from him finds none on his next body; a stranger does', async (t) => {
  const w = await cave(t);
  const a = await w.enter('Avis');
  await w.kill(BANDIT, 1, a, {}, [STAFF]);
  assert.equal(await w.doOp(a, BANDIT, 'take', STAFF), true);
  await w.leave(a);
  w.advance(73);
  const b = await w.enter('Brannoc');
  await w.kill(BANDIT, 2, b, {}, [STAFF]);
  a.c.sendCellChange(CELL, 9000, 0, 0);
  await settle(300);
  assert.equal(await w.doOp(a, BANDIT, 'take', STAFF), false, 'not even without looking');
  assert.deepEqual(await w.items(a, BANDIT), ['gold_001 10']);
  assert.deepEqual(await w.items(b, BANDIT), ['gold_001 10', `${STAFF} 1`]);
  assert.equal(await w.doOp(b, BANDIT, 'take', STAFF), true);
});

test('finding 1722: the artifact somebody laid back on him is theirs to fetch again', async (t) => {
  const w = await cave(t);
  const a = await w.enter('Avis');
  await w.kill(BANDIT, 1, a, {}, [STAFF]);
  assert.equal(await w.doOp(a, BANDIT, 'take', STAFF), true);
  assert.equal(await w.doOp(a, BANDIT, 'put', STAFF), true);
  await w.leave(a);
  w.advance(73);
  const b = await w.enter('Brannoc');
  await w.kill(BANDIT, 2, b, {}, [STAFF]);
  a.c.sendCellChange(CELL, 9000, 0, 0);
  await settle(300);
  assert.deepEqual(await w.items(a, BANDIT), ['gold_001 10', `${STAFF} 1`]);
  assert.deepEqual([await w.doOp(a, BANDIT, 'take', STAFF), await w.doOp(a, BANDIT, 'take', STAFF)], [true, false]);
});

test('finding 1722: a chest opened again after two months away holds no second artifact; one that was laid back is there', async (t) => {
  const w = await cave(t);
  const a = await w.enter('Avis'), b = await w.enter('Brannoc');
  const CHEST: Ref = { ref: { __refnum: { index: 70, contentFile: 1 } } };
  w.peer.sendEvent('ContainerOpen', { ...CHEST, cellKey: CELL, contents: [{ id: 'gold_001', n: 10 }, { id: STAFF, n: 1 }] } as never);
  await settle();
  for (const who of [a, b]) assert.equal(await w.doOp(who, CHEST, 'take', STAFF), true);
  assert.equal(await w.doOp(b, CHEST, 'put', STAFF), true);
  delete (await w.server.world['cells'].get(CELL)).containers['c:70:1']!.views; // what pruneIdleViews and pruneRedundantViews do
  assert.equal(await w.doOp(a, CHEST, 'take', STAFF), false, 'not even without looking');
  assert.deepEqual([await w.items(a, CHEST), await w.items(b, CHEST)], [['gold_001 10'], ['gold_001 10', `${STAFF} 1`]]);
  assert.deepEqual([await w.doOp(b, CHEST, 'take', STAFF), await w.doOp(b, CHEST, 'take', STAFF)], [true, false]);
});
