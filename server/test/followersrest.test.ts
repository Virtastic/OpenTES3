// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 591: A PLAYER'S SLEEP HEALS WHO TRAVELS WITH THEM. In the original game a sleep, a
// trip and a jail term restore health and magicka of every NPC near (MechanicsManager::rest -> World::rest).
// Here the rest ran on the sleeper's own client only and the real follower, on the sim peer, stayed as
// wounded as it was. The client says how many of the skipped hours were slept; the peer is told.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
type Rest = { id: number; hours: number };

async function world(t: { after(fn: () => unknown): void }, timeSkip: 'owner' | 'off' = 'owner') {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 }, rules: { timeSkip } },
  });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  a.playerId = (await a.joinAsNew('Sleeper'))['playerId'] as number;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  const rests = (): Rest[] => peer.inbox.events.filter((e) => e.name === 'FollowersRest').map((e) => e.value as Rest);
  const settle = () => new Promise((r) => setTimeout(r, 300));
  return { a, peer, rests, settle };
}

test('finding 591: the slept hours of a rest reach the peer, for this player\'s followers', async (t) => {
  const { a, peer, rests, settle } = await world(t);
  a.sendEvent('WorldTimeRequest', { advanceHours: 7.99, reason: 'rest', slept: 8 });
  await a.waitEvent('TimeOffset');
  assert.deepEqual((await peer.waitEvent('FollowersRest')).value, { id: a.playerId, hours: 8 });
  await settle();
  assert.deepEqual(rests(), [], 'once');
});

test('finding 591: a wait heals nobody, and no more is slept than was skipped', async (t) => {
  const { a, peer, rests, settle } = await world(t);
  a.sendEvent('WorldTimeRequest', { advanceHours: 5, reason: 'rest' }); // the Wait button, training
  a.sendEvent('WorldTimeRequest', { advanceHours: 5, reason: 'rest', slept: 0 });
  a.sendEvent('WorldTimeRequest', { advanceHours: 5, reason: 'rest', slept: 'all' });
  a.sendEvent('WorldTimeRequest', { advanceHours: 5, reason: 'rest', slept: -3 });
  await settle();
  assert.deepEqual(rests(), [], 'waiting is no sleep');
  a.sendEvent('WorldTimeRequest', { advanceHours: 2, reason: 'rest', slept: 500 });
  assert.deepEqual((await peer.waitEvent('FollowersRest')).value, { id: a.playerId, hours: 2 });
});

test('finding 591: a refused rest heals nobody', async (t) => {
  const { a, rests, settle } = await world(t, 'off');
  a.sendEvent('WorldTimeRequest', { advanceHours: 8, reason: 'rest', slept: 8 });
  await a.waitEvent('WorldTimeRefused');
  await settle();
  assert.deepEqual(rests(), []);
});
