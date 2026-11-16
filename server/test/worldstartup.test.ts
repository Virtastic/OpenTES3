// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-541: vanilla Startup is the WORLD's new-game state. The sim peer boots with --skip-menu
// (CharGenState -1), so its Main never started Startup, and a chargen client's run reached the
// peer as that player's: every Startup-disabled ref (the Sarethi Manor assassins, Fight 90) stood
// live in the base world and attacked any avatar. The first peer of a world is told to run it,
// once; a Startup write sets a default only, never over a row the world already holds.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { isStartupWrite } from '../src/core/worldstate';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-541';
const ASSASSIN = { __refnum: { index: 281645, contentFile: 0 } };
const REVEALED = { __refnum: { index: 5410, contentFile: 0 } };
const settle = () => new Promise((r) => setTimeout(r, 300));

test('isStartupWrite: the engine names vanilla Startup in any case, nothing else', () => {
  assert.equal(isStartupWrite('Startup'), true);
  assert.equal(isStartupWrite('startup'), true);
  assert.equal(isStartupWrite('startupX'), false);
  assert.equal(isStartupWrite(undefined), false);
  assert.equal(isStartupWrite('@dialogue:athyn sarethi'), false);
});

test('the first peer of a world runs Startup once; its disables are the world\'s, never over a row it has', async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({
    requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS } } as never,
  });
  t.after(() => server.close());

  const ann = await TestClient.connect(server.port);
  t.after(() => ann.close());
  await ann.joinAsNew('Ann');
  ann.sendCellChange('0,0', 0, 0, 0);
  await ann.waitEvent('PlayerCellChange');

  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  const start = await peer.waitEvent('ScriptStart');
  assert.deepEqual(start.value, { script: 'startup' }, 'no causer: the world\'s own run, not a player\'s');
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0');

  // Startup's disable lands in the shared world: the player in the cell is told.
  peer.sendEvent('ObjectEnabled', { ref: ASSASSIN, cellKey: '0,0', enabled: false, script: 'Startup' });
  const off = await ann.waitEvent('ObjectEnabled', (v) => (v as { enabled: boolean }).enabled === false);
  assert.deepEqual((off.value as { ref: unknown }).ref, ASSASSIN);

  // A ref the world has since revealed keeps its row against a later Startup run (a chargen
  // client's, forwarded to the peer); the peer's copy is put back.
  peer.sendEvent('ObjectEnabled', { ref: REVEALED, cellKey: '0,0', enabled: true, script: 'somequestscript' });
  await ann.waitEvent('ObjectEnabled', (v) => (v as { enabled: boolean }).enabled === true);
  peer.sendEvent('ObjectEnabled', { ref: REVEALED, cellKey: '0,0', enabled: false, script: 'startup' });
  const back = await peer.waitEvent('ObjectEnabled', (v) => (v as { enabled: boolean }).enabled === true);
  assert.deepEqual((back.value as { ref: unknown }).ref, REVEALED);
  ann.sendEvent('ChatSend', { text: 'fence-541' });
  await ann.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'fence-541');
  await settle();
  const annOff = ann.inbox.events.filter((e) => e.name === 'ObjectEnabled'
    && (e.value as { enabled: boolean }).enabled === false
    && JSON.stringify((e.value as { ref: unknown }).ref) === JSON.stringify(REVEALED));
  assert.equal(annOff.length, 0, 'the revealed ref was not hidden again');

  // A peer that rejoins the same world is not told again.
  peer.close();
  await settle();
  const again = await TestClient.simPeer(server.port, PEER_PASS, 'simpeer-world-2');
  t.after(() => again.close());
  await again.waitEvent('RestoreDone');
  await settle();
  assert.equal(again.inbox.events.filter((e) => e.name === 'ScriptStart').length, 0, 'once per world');
});
