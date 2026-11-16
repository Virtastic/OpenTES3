// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-602 (s198, sweep 4 on 34ad269c): "each looter must get their own ingred_scrib_jelly_01
// (A 0->0, B 0->0)". The server half of s198's corpse loot, replayed message by message: the
// peer names a levelled creature (n:<id>, actor), it dies, A opens the corpse (the holder is
// asked for the seed and answers), A puts an item in, B opens the same corpse, and both take
// the rolled jelly. Each character has their own copy (OT3-82 / OT3-165), so BOTH takes land
// and A's put is not in B's copy. The scenario's take failed for a reason this test rules out:
// the plain chesttake hook only asks the server (no item moves), so nothing ever reached a pack.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'party-corpse-1';
const JELLY = 'ingred_scrib_jelly_01';
const PANTS = 'common_pants_01';
type Items = { id: string; n: number }[];
type Result = { opId: number; ok: boolean; reason?: string };
const countIn = (items: Items, id: string): number => items.filter((i) => i.id === id).reduce((n, i) => n + i.n, 0);

test("a peer-killed creature's corpse: each party member loots their own copy (s198)", async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 8 } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  const grant = (await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0')).value as { epoch: number };

  // The peer names the levelled scrib it rolled (s198: n:1, purged with the holder).
  peer.sendEvent('ObjectSpawnRequest', { tempId: 1, recordId: 'scrib', cellKey: '0,0', x: 10, y: 20, z: 30, rotZ: 0, count: 1, actor: true });
  const net = ((await peer.waitEvent('ObjectSpawnAck')).value as { netId: number }).netId;
  assert.ok(net >= 1);

  const join = async (name: string): Promise<TestClient> => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === '0,0');
    return c;
  };
  const a = await join('kc-a');
  const b = await join('kc-b');
  // The peer kills it (s198: world.kill scrib by simpeer), and both are credited.
  peer.sendEvent('ActorDeath', { cellKey: '0,0', epoch: grant.epoch, net, deathNo: 1, killedRecordId: 'scrib' });
  for (const x of [a, b]) await x.waitEvent('WorldKillCount', (v) => (v as { refId: string }).refId === 'scrib');
  // A holds the pants it is about to put (s198's equiptest item).
  a.sendEvent('PlayerInventory', { items: [{ id: PANTS, n: 1 }, { id: 'iron longsword', n: 1 }] });
  await new Promise((r) => setTimeout(r, 150));

  // A opens the corpse: the holder is asked, and its roll becomes the row.
  a.sendEvent('ContainerOpen', { net, cellKey: '0,0', contents: [{ id: JELLY, n: 1 }] });
  const ask = (await peer.waitEvent('ContainerSeedAsk')).value as { net?: number; cellKey: string };
  assert.equal(ask.net, net, 'the holder was asked about another object');
  peer.sendEvent('ContainerOpen', { net, cellKey: '0,0', contents: [{ id: JELLY, n: 1 }] });
  const stA = (await a.waitEvent('ContainerState', (v) => (v as { net?: number }).net === net)).value as { items: Items };
  assert.equal(countIn(stA.items, JELLY), 1, `A's copy: ${JSON.stringify(stA.items)}`);

  // A's put lands in A's copy only.
  a.sendEvent('ContainerOpRequest', { net, cellKey: '0,0', opId: 1, op: 'put', itemId: PANTS, n: 1 });
  const put = (await a.waitEvent('ContainerOpResult', (v) => (v as Result).opId === 1)).value as Result;
  assert.equal(put.ok, true, `A's put was refused: ${put.reason}`);

  b.sendEvent('ContainerOpen', { net, cellKey: '0,0', contents: [{ id: JELLY, n: 1 }] });
  const stB = (await b.waitEvent('ContainerState', (v) => (v as { net?: number }).net === net)).value as { items: Items };
  assert.equal(countIn(stB.items, JELLY), 1, `B's copy has no jelly: ${JSON.stringify(stB.items)}`);
  assert.equal(countIn(stB.items, PANTS), 0, "A's put showed up in B's copy (OT3-82)");

  // Both take the same rolled jelly at once: each from their own copy, so both land.
  a.sendEvent('ContainerOpRequest', { net, cellKey: '0,0', opId: 2, op: 'take', itemId: JELLY, n: 1 });
  b.sendEvent('ContainerOpRequest', { net, cellKey: '0,0', opId: 1, op: 'take', itemId: JELLY, n: 1 });
  const takeA = (await a.waitEvent('ContainerOpResult', (v) => (v as Result).opId === 2)).value as Result;
  const takeB = (await b.waitEvent('ContainerOpResult', (v) => (v as Result).opId === 1)).value as Result;
  assert.equal(takeA.ok, true, `A's take was refused: ${takeA.reason}`);
  assert.equal(takeB.ok, true, `B's take was refused: ${takeB.reason}`);

  // ...once each: a second take finds their own copy empty.
  a.sendEvent('ContainerOpRequest', { net, cellKey: '0,0', opId: 3, op: 'take', itemId: JELLY, n: 1 });
  const again = (await a.waitEvent('ContainerOpResult', (v) => (v as Result).opId === 3)).value as Result;
  assert.equal(again.ok, false, 'A took the jelly twice');
  assert.equal(again.reason, 'gone');

  // A re-open shows each their own copy: A has the pants and no jelly, B neither.
  a.sendEvent('ContainerOpen', { net, cellKey: '0,0' });
  const reA = (await a.waitEvent('ContainerState', (v) => (v as { net?: number; items: Items }).net === net
    && countIn((v as { items: Items }).items, JELLY) === 0)).value as { items: Items };
  assert.equal(countIn(reA.items, PANTS), 1, `A's put is gone from A's copy: ${JSON.stringify(reA.items)}`);
  b.sendEvent('ContainerOpen', { net, cellKey: '0,0' });
  const reB = (await b.waitEvent('ContainerState', (v) => (v as { net?: number; items: Items }).net === net
    && countIn((v as { items: Items }).items, JELLY) === 0)).value as { items: Items };
  assert.equal(countIn(reB.items, PANTS), 0);
});
