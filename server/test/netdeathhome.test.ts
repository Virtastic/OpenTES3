// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1163 (s1310 on fb7ea79e): A NAMED RUNTIME ACTOR'S RECORD LIVES IN THE CELL IT IS IN, AND A
// CORPSE TAKES NO BLOW. A shore mudcrab the peer spawned in -3,-9 walked into -2,-9 and died there.
// Its death row went to -2,-9's doc while its `placed` row stayed in -3,-9's, so -2,-9's complete
// placed list made B's client remove its copy and -3,-9's list (no death beside it) built it again
// alive. B then struck the corpse, and the server routed every blow to the peer and credited B.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1163';
type CellState = { cellKey: string; deaths: string[]; placed: { netId: number; x: number }[] };

async function world(t: test.TestContext) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, time: { scale: 0 }, limits: { harness: true } },
  });
  t.after(() => server.close());
  // Two peers, one cell each (a region border, or one peer's ring): `peer` holds 0,0 where the crab
  // is spawned, `there` holds 1,0 where it walks to and dies. A peer that left a cell would purge
  // its named actors there, so neither moves.
  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'Peer');
  t.after(() => peer.close());
  const there = await TestClient.simPeer(server.port, PEER_PASS, 'PeerEast');
  t.after(() => there.close());
  const epochs = new Map<string, number>();
  for (const [p, ck] of [[peer, '0,0'], [there, '1,0']] as const) {
    p.sendCellChange(ck, 0, 0, 0);
    const g = await p.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === ck);
    epochs.set(ck, (g.value as { epoch: number }).epoch);
  }
  const spawn = async (tempId: number): Promise<number> => {
    peer.sendEvent('ObjectSpawnRequest', { tempId, recordId: 'mudcrab', cellKey: '0,0', x: 8000, y: 100, z: 0, rotZ: 0, count: 1, actor: true });
    return ((await peer.waitEvent('ObjectSpawnAck', (v) => (v as { tempId?: number }).tempId === tempId)).value as { netId: number }).netId;
  };
  const viewer = await TestClient.connect(server.port);
  t.after(() => viewer.close());
  await viewer.joinAsNew('Viewer');
  await viewer.waitEvent('PlayerList');
  /** The cell states a fresh entry into `at` hands the viewer (its 3x3). */
  const enter = async (at: string): Promise<Map<string, CellState>> => {
    viewer.sendCellChange('9,9', 0, 0, 0);
    await viewer.waitEvent('PlayerCellChange');
    viewer.inbox.events.length = 0;
    viewer.sendCellChange(at, 0, 0, 0);
    const out = new Map<string, CellState>();
    for (const ck of ['0,0', '1,0']) {
      const s = (await viewer.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === ck)).value as CellState;
      out.set(ck, s);
    }
    return out;
  };
  return { server, peer, there, viewer, epochs, spawn, enter };
}

test('OT3-1163: a net actor that walked into another cell and died there is placed and dead in THAT cell only', async (t) => {
  const { peer, there, epochs, spawn, enter } = await world(t);
  const net = await spawn(1);
  // It walks out of 0,0 into 1,0 (the peer's ActorCellChange), then dies there.
  peer.sendEvent('ActorCellChange', { cellKey: '0,0', epoch: epochs.get('0,0'), net, toCellKey: '1,0', x: 8300, y: 120, z: 5 });
  await new Promise((r) => setTimeout(r, 200));
  there.sendEvent('ActorDeath', { cellKey: '1,0', epoch: epochs.get('1,0'), net, deathNo: 1, killedRecordId: 'mudcrab' });
  await there.waitEvent('WorldKillCount', (v) => (v as { refId?: string }).refId === 'mudcrab');
  const s = await enter('1,0');
  const at = s.get('1,0')!, home = s.get('0,0')!;
  assert.ok(at.placed.some((p) => p.netId === net), `1,0 names the crab where it lies (placed ${JSON.stringify(at.placed)})`);
  assert.ok(at.deaths.includes(`n:${net}`), '...with its death beside it');
  assert.equal(home.placed.some((p) => p.netId === net), false, '0,0 no longer names it: a client would build it there again, alive');
  assert.equal(at.placed.find((p) => p.netId === net)!.x, 8300, 'the row carries where it walked to');
});

test('OT3-1163: a death away from a row the crossing never moved re-files the row with the death', async (t) => {
  const { there, epochs, spawn, enter } = await world(t);
  const net = await spawn(2);
  // No ActorCellChange reached the server (an older row): the death in 1,0 finds the row in 0,0.
  there.sendEvent('ActorDeath', { cellKey: '1,0', epoch: epochs.get('1,0'), net, deathNo: 1, killedRecordId: 'mudcrab' });
  await there.waitEvent('WorldKillCount', (v) => (v as { refId?: string }).refId === 'mudcrab');
  const s = await enter('0,0');
  assert.ok(s.get('1,0')!.placed.some((p) => p.netId === net) && s.get('1,0')!.deaths.includes(`n:${net}`), 'placed and dead in 1,0');
  assert.equal(s.get('0,0')!.placed.some((p) => p.netId === net), false, 'and gone from 0,0');
  assert.equal(s.get('0,0')!.deaths.includes(`n:${net}`), false);
});

test('OT3-1163: a blow on a body the world has dead is dropped, never credited, and the striker is told the death again', async (t) => {
  const { peer, viewer, epochs, spawn, enter } = await world(t);
  const dead = await spawn(3);
  const alive = await spawn(4);
  peer.sendEvent('ActorDeath', { cellKey: '0,0', epoch: epochs.get('0,0'), net: dead, deathNo: 1, killedRecordId: 'mudcrab' });
  await peer.waitEvent('WorldKillCount', (v) => (v as { refId?: string }).refId === 'mudcrab');
  await enter('0,0');
  const hit = (net: number) => viewer.sendEvent('CombatHit', {
    target: { net, cellKey: '0,0', epoch: epochs.get('0,0') }, damage: { health: 1 }, strength: 1, sourceType: 'melee', successful: true });
  peer.inbox.events.length = 0;
  viewer.inbox.events.length = 0;
  hit(dead);
  const told = await viewer.waitEvent('ActorDeath');
  const body = told.value as { net?: number; mute?: boolean; deathNo?: number; cellKey?: string };
  assert.equal(body.net, dead, 'the striker hears the death of the body it struck');
  assert.equal(body.mute, true, 'as a bystander (OnDeath stays the fighters\')');
  assert.equal(body.deathNo, 1);
  hit(alive); // the fence: a live body's blow reaches the holder
  await peer.waitUntil(() => peer.inbox.events.some((e) => e.name === 'CombatHit'), 'the live blow reaches the holder');
  const hits = peer.inbox.events.filter((e) => e.name === 'CombatHit').map((e) => (e.value as { target: { net?: number } }).target.net);
  assert.deepEqual(hits, [alive], 'the blow on the corpse never reached the peer');
  // Told once per 2 s, however hard they swing.
  hit(dead); hit(dead);
  hit(alive);
  await peer.waitUntil(() => peer.inbox.events.filter((e) => e.name === 'CombatHit').length === 2, 'the second live blow');
  assert.equal(viewer.inbox.events.filter((e) => e.name === 'ActorDeath').length, 0, 'the death is retold at most once per 2 s');
});
