// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1533: how an NPC feels about a character (admire, bribes, what was said) was given back only on
// entering exactly the cell he had been in. Outdoors the cells around are loaded as well: after a login he could be talked
// to over the line as if the two had never met, and the change of that talk was kept in place of all there had been.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const NPC = { __refnum: { index: 300, contentFile: 0 } };
type Said = { cellKey: string; own?: number; personal?: number; personalFor?: number };
const own = (v: unknown): boolean => (v as Said).own !== undefined;

async function wonOver(t: { after(fn: () => unknown): void }) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  const granted = async (cell: string): Promise<number> =>
    ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === cell)).value as { epoch: number }).epoch;
  const epoch = await granted('0,0');
  const alice = await TestClient.connect(server.port);
  t.after(() => alice.close());
  const { playerId } = await alice.joinAsNew('Alice');
  await alice.waitEvent('PlayerList');
  alice.sendCellChange('0,0', 0, 0, 0);
  await alice.waitEvent('PlayerCellChange');
  peer.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch, disposition: 40 });
  await alice.waitEvent('ActorDisposition');
  alice.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: true });
  await alice.waitEvent('DialogueLockResult');
  alice.sendEvent('ActorDisposition', { ref: NPC, cellKey: '0,0', epoch: 0, disposition: 80, mod: 40 });
  await peer.waitEvent('ActorDisposition', (v) => (v as Said).personalFor === playerId);
  alice.sendEvent('DialogueLock', { ref: NPC, cellKey: '0,0', want: false });
  const go = async (c: TestClient, cell: string): Promise<Said[]> => {
    c.inbox.events.length = 0;
    c.sendCellChange(cell, 0, 0, 0);
    c.sendEvent('ChatSend', { text: `at ${cell}`, channel: 'global' });
    await c.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === `at ${cell}`);
    return c.inbox.events.filter((e) => e.name === 'ActorDisposition' && own(e.value)).map((e) => e.value as Said);
  };
  return { server, peer, alice, go, granted };
}

test('finding 1533: after a login one cell over, the NPC in sight still knows the character', async (t) => {
  const { server, alice, go } = await wonOver(t);
  alice.close();
  await alice.closed;
  const back = await TestClient.connect(server.port);
  t.after(() => back.close());
  await back.joinExisting('Alice');
  await back.waitEvent('PlayerList');
  const told = await go(back, '1,0');
  assert.deepEqual(told.map((s) => [s.cellKey, s.personal]), [['0,0', 40]], 'told once, under his own cell');
  assert.equal((await go(back, '1,1')).length, 0, 'still in sight: not said again');
  assert.equal((await go(back, '0,0')).length, 1, 'his own cell entered: said, as before');
  assert.equal((await go(back, '3,0')).length, 0, 'control: two cells further he is out of sight');
  assert.equal((await go(back, 'Balmora, Council Club')).length, 0, 'control: indoors nobody from outside');
});

test('finding 1533: an NPC met again in another cell than the talk was in still knows the character', async (t) => {
  const { peer, alice, go, granted } = await wonOver(t);
  await go(alice, '9,9');
  peer.sendCellChange('9,9', 0, 0, 0);
  const epoch = await granted('9,9');
  alice.inbox.events.length = 0;
  peer.sendEvent('ActorDisposition', { ref: NPC, cellKey: '9,9', epoch, disposition: 40 });
  const said = (await alice.waitEvent('ActorDisposition', own)).value as Said;
  assert.deepEqual([said.cellKey, said.personal], ['9,9', 40]);
  await go(alice, '5,5');
  assert.equal((await go(alice, '9,9')).length, 1, 'kept under the cell he is in now');
});
