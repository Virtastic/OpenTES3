// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1702: A FINE PAID WHILE A CRIME WAS BEING REPORTED CAME BACK. The simulator reports an assault
// (PlayerCrime, with the server's new total) while the page's paid fine is on its way. The server reads the
// fine right (what was not paid for stays) and answers with the rest. But the report reaches the page first: the page
// takes its total over the fine it has just paid and claims it, naming that total as its base, and the server
// took a claim whose base was ABOVE its record as a fresh crime: the paid fine was on the record again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const GUARD = { __refnum: { index: 300, contentFile: 0 } };
type Crime = { bounty: number; total?: number };
const at = (n: number) => (v: unknown) => (v as Crime).bounty === n;
const settle = () => new Promise((r) => setTimeout(r, 250));

async function wanted(t: { after(fn: () => unknown): void }) {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16 }, server: { password: PEER_PASS } } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  const { playerId } = await a.joinAsNew('Payer');
  a.playerId = playerId;
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === playerId);
  a.sendEvent('CrimeUpdate', { bounty: 100, base: 0, kind: 'theft' });
  await peer.waitEvent('CrimeUpdate', at(100));
  peer.sendEvent('PlayerArrest', { id: a.playerId, guard: GUARD });
  await a.waitEvent('PlayerArrest');
  // What the server last told the simulator, whose guards go by it (the file on disk is written later).
  return { peer, a, bounty: () => (peer.inbox.events.filter((e) => e.name === 'CrimeUpdate').at(-1)?.value as Crime).bounty };
}

test('finding 1702: a fine that crossed a reported crime stays paid, and the crime stays', async (t) => {
  const { peer, a, bounty } = await wanted(t);
  peer.sendEvent('PlayerCrime', { id: a.playerId, bounty: 40, kind: 'assault' });
  assert.equal(((await a.waitEvent('PlayerCrime')).value as Crime).total, 140);
  a.sendEvent('CrimeUpdate', { bounty: 0, base: 100 }); // the 100 paid, sent before the report was heard
  assert.equal(((await a.waitEvent('CrimeUpdate')).value as Crime).bounty, 40, 'what nobody paid for stays');
  // quests.lua levelAfterRaise(0, 140): the total over the paid fine, claimed by the page's next diff.
  a.sendEvent('CrimeUpdate', { bounty: 140, base: 140 });
  await settle();
  assert.equal(bounty(), 40, 'the paid 100 is not on the record again');
  // ...and what the page does after the answer (40) reached it is counted from there.
  a.sendEvent('CrimeUpdate', { bounty: 45, base: 40, kind: 'theft' });
  await settle();
  assert.equal(bounty(), 45, 'a theft of 5 after it adds 5');
  a.sendEvent('CrimeUpdate', { bounty: 0, base: 45 });
  await settle();
  assert.equal(bounty(), 0, 'the rest can be paid');
});

test('finding 1702: a theft made in that moment is still counted once', async (t) => {
  const { peer, a, bounty } = await wanted(t);
  peer.sendEvent('PlayerCrime', { id: a.playerId, bounty: 40, kind: 'assault' });
  await a.waitEvent('PlayerCrime');
  a.sendEvent('CrimeUpdate', { bounty: 0, base: 100 });
  await a.waitEvent('CrimeUpdate', at(40));
  a.sendEvent('CrimeUpdate', { bounty: 150, base: 140, kind: 'theft' }); // 10 stolen on top of the total it had just heard
  assert.equal(((await a.waitEvent('CrimeUpdate', (v) => (v as Crime).bounty !== 40)).value as Crime).bounty, 50, '40 + 10');
  await settle();
  assert.equal(bounty(), 50);
});
