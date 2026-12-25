// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 900: WHAT A PLAYER PUTS ON THEIR PACK ANIMAL STAYS THERE. The companion share of
// a bought pet (Rerlas Mon's pack rat) is a container row like a merchant's, because every live
// actor has a purse, and the shop rules ran on it: goods "sold in" were thrown away at the second
// 24 h restock, and what was taken out of its first pack came back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-900';
type State = { net?: number; gold?: number; items: { id: string; n: number }[] };
const list = (s: State) => s.items.filter((i) => i.n > 0).map((i) => `${i.id}:${i.n}`).sort();

test('finding 900: goods on a pack animal are not a shop\'s stock: kept through every restock, and nothing comes back', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, time: { scale: 0 }, limits: { harness: true } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'Peer');
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0');
  peer.sendEvent('ObjectSpawnRequest', { tempId: 1, recordId: 'rat_pack_rerlas', cellKey: '0,0', x: 100, y: 100, z: 0, rotZ: 0, count: 1, actor: true });
  const net = ((await peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId?: number }).tempId === 1)).value as { netId: number }).netId;
  // The holder's reading of the animal: what the peer answers a first open with.
  peer.sendEvent('ContainerOpen', { net, cellKey: '0,0', contents: [{ id: 'p_restore_health_s', n: 2 }], gold: 0 });

  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Owner');
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 100, 100, 0);
  a.sendEvent('PlayerInventory', { items: [{ id: 'iron_cuirass', n: 1 }, { id: 'ingred_diamond_01', n: 5 }] });
  await new Promise((r) => setTimeout(r, 150));
  const open = async (): Promise<string[]> => {
    a.inbox.events.length = 0;
    a.sendEvent('ContainerOpen', { net, cellKey: '0,0', contents: [], gold: 0 });
    return list((await a.waitEvent('ContainerState', (v) => (v as State).net === net)).value as State);
  };
  let op = 0;
  const move = async (o: string, itemId: string, n: number) => {
    const id = ++op;
    a.sendEvent('ContainerOpRequest', { net, cellKey: '0,0', opId: id, op: o, itemId, n });
    const r = (await a.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === id)).value as { ok: boolean; reason?: string };
    assert.equal(r.ok, true, `${o} ${itemId}: ${r.reason}`);
  };
  assert.deepEqual(await open(), ['p_restore_health_s:2']);
  await move('put', 'iron_cuirass', 1);
  await move('put', 'ingred_diamond_01', 5);
  await move('take', 'p_restore_health_s', 2);
  const loaded = ['ingred_diamond_01:5', 'iron_cuirass:1'];
  for (let day = 1; day <= 5; day++) {
    server.api.world.advanceTime(24);
    assert.deepEqual(await open(), loaded, `day ${day}: what the owner loaded, no more and no less`);
  }
});
