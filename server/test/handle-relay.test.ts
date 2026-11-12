// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-297: a handle saved through the gateway's front door (POST /auth/profile) reaches the
// live session in the world, over the platform-principal /admin/api/action channel
// (gateway/admin.ts relayHandleChange -> server.ts 'handleChanged' -> Roster.renameLive).

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { AccountStore } from '../src/core/accounts';
import { relayHandleChange } from '../src/gateway/admin';
import { TestClient, tmpDataDir } from './helpers';

test('front-door handle change: live session renamed once, offline is a no-op', async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({
    requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { gateway: { serverToken: 'platform-token' } },
  });
  t.after(() => server.close());
  // The gateway's own store over the same shared accounts.db, as in production.
  const gatewayAccounts = new AccountStore(dataDir);
  t.after(() => gatewayAccounts.close());
  const worlds = { list: () => [{ up: true, port: server.port, id: 'w' }] } as never;
  const relay = relayHandleChange({ worlds, token: () => 'platform-token' });

  const a = await TestClient.connect(server.port);
  const { playerId: aId } = await a.joinAsNew('Alice');
  await a.waitEvent('PlayerList');
  const b = await TestClient.connect(server.port);
  await b.joinAsNew('Bob');
  await b.waitEvent('PlayerList');
  const announcedToB = (): number => b.inbox.events.filter((e) =>
    e.name === 'PlayerJoinWorld' && (e.value as { id: number }).id === aId).length;

  // What the front door does: setUsername (validation) on its own store, then the relay.
  const acct = await gatewayAccounts.get('alice');
  assert.ok(acct);
  assert.equal(await gatewayAccounts.setUsername(acct, 'Moderator'), 'reserved-word');
  assert.equal(await gatewayAccounts.setUsername(acct, 'AliceDoor'), 'ok');
  await gatewayAccounts.flush();
  assert.equal(await relay('alice'), true, 'the world had Alice live');

  const seen = await b.waitEvent('PlayerJoinWorld', (v) => (v as { id: number }).id === aId);
  assert.deepEqual(seen.value, { id: aId, name: 'AliceDoor' });
  await a.waitEvent('PlayerJoinWorld', (v) => (v as { name: string }).name === 'AliceDoor');

  // A repeated relay for the same stored name announces nothing more.
  assert.equal(await relay('alice'), true);
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(announcedToB(), 0, 'one announcement per change (the one consumed above)');

  // Chat from A now carries the new handle.
  a.sendEvent('ChatSend', { text: 'hi' });
  const chat = await b.waitEvent('ChatMessage', (v) => (v as { channel: string }).channel === 'say');
  assert.equal((chat.value as { from: string }).from, 'AliceDoor');

  // Offline account: nothing announced, and the page is told it applies at next join.
  const c = await TestClient.connect(server.port);
  await c.joinAsNew('Carol');
  await b.waitEvent('PlayerJoinWorld', (v) => (v as { name: string }).name === 'Carol');
  c.close();
  await b.waitEvent('PlayerLeaveWorld');
  const carol = await gatewayAccounts.get('carol');
  assert.ok(carol);
  assert.equal(await gatewayAccounts.setUsername(carol, 'CarolDoor'), 'ok');
  assert.equal(await relay('carol'), false, 'offline: applies at next join');
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(!b.inbox.events.some((e) => e.name === 'PlayerJoinWorld'
    && (e.value as { name: string }).name === 'CarolDoor'), 'nothing announced for an offline player');

  // The channel is the platform principal's alone.
  const forged = await fetch(`http://127.0.0.1:${server.port}/admin/api/action`, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer nope' },
    body: JSON.stringify({ kind: 'handleChanged', target: 'alice' }),
  });
  assert.equal(forged.status, 401);
  a.close(); b.close();
});
