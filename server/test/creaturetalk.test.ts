// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-765: a talking creature (Yagrum Bagarn, Vivec, Creeper: CREA records with Greeting infos
// written for them) takes the same dialogue lock as an NPC. The client asks only for a creature
// with dialogue (quests.lua onCreatureActivate); the server keys the lock on the ref, never on
// the record kind, so a creature conversation is granted, parks the creature through the sim
// peer, admits that talker's facts about it, and is released on the window's close.

import test from 'node:test';
import assert from 'node:assert/strict';
import type { ActorEntry } from '../src/proto/movement';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const YAGRUM = { __refnum: { index: 77, contentFile: 0 } };
const YAGRUM_ENTRY: ActorEntry = {
  ref: { index: 77, contentFile: 0 },
  pose: { x: 10, y: 20, z: 100, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 },
};
type Hold = { hold?: boolean; by?: number };

test('a talking creature is locked, parked and released like an NPC (OT3-765)', async (t) => {
  const server: RunningServer = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS } } });
  t.after(() => server.close());

  const peer = await TestClient.simPeer(server.port, PEER_PASS, 'Peer');
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('PlayerCellChange');
  const grant = await peer.waitEvent('ActorAuthorityGrant');
  const epoch = (grant.value as { epoch: number }).epoch;

  const b = await TestClient.connect(server.port);
  const { playerId: bId } = await b.joinAsNew('Bob');
  await b.waitEvent('PlayerList');
  b.sendCellChange('0,0', 0, 0, 0);
  await b.waitEvent('PlayerCellChange');
  await b.waitEvent('ActorAuthorityInfo');
  peer.sendActorMoveBatch(epoch, [YAGRUM_ENTRY]);
  await b.waitActorBatch();

  const holds = (): Hold[] => peer.inbox.events.filter((e) => e.name === 'ActorAI').map((e) => e.value as Hold)
    .filter((v) => v.hold !== undefined);

  await t.test('the conversation is granted and the peer parks the creature, facing the talker', async () => {
    peer.inbox.events.length = 0;
    b.sendEvent('DialogueLock', { ref: YAGRUM, cellKey: '0,0', want: true, rid: 'yagrum bagarn' });
    const res = await b.waitEvent('DialogueLockResult');
    assert.equal((res.value as { granted?: boolean }).granted, true);
    const hold = await peer.waitEvent('ActorAI', (v) => (v as Hold).hold === true);
    assert.equal((hold.value as Hold).by, bId);
  });

  await t.test("the talker's claim about it is admitted while it talks (a dialogue result)", async () => {
    peer.inbox.events.length = 0;
    b.sendEvent('ActorAI', { cellKey: '0,0', epoch: 0, ref: YAGRUM, follow: bId });
    const claim = await peer.waitEvent('ActorAI', (v) => (v as Hold).hold === undefined);
    assert.equal((claim.value as { follow?: number }).follow, bId);
  });

  await t.test('closing the window releases it: the ack is a release and the park ends', async () => {
    peer.inbox.events.length = 0;
    b.inbox.events.length = 0;
    b.sendEvent('DialogueLock', { ref: YAGRUM, cellKey: '0,0', want: false });
    const ack = await b.waitEvent('DialogueLockResult');
    assert.equal((ack.value as { released?: boolean }).released, true);
    await peer.waitEvent('ActorAI', (v) => (v as Hold).hold === false);
    assert.equal(holds().filter((h) => h.hold === true).length, 0, 'no new park after the release');
  });

  b.close();
  peer.close();
  await Promise.all([b.closed, peer.closed]);
});
