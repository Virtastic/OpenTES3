// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 560: A FINE WAS CHARGED TWICE. A theft, trespass or pickpocket is judged on the
// thief's own client, which sends CrimeUpdate { bounty, base }. `base` was the last figure the SERVER
// had told that client; its own accepted claims never moved it. A character that had ever had a bounty
// logs in with base 0, so after a theft of 35 the paid fine went out as { bounty 0, base 0 }: against
// a record of 35 the server read "no change since a stale base" and kept 35 (live 2026-12-18
// 18:48:21: 35 gold paid, still wanted, 31 more paid twelve seconds later; live 2026-12-13 12:44:39:
// paid, goods taken, still wanted at logout). A second theft was added on top of the first again
// (35 then 35 more = 105). The server now takes the client's own last accepted claim as known to it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';

const PEER_PASS = 'peer-secret-1';
const GUARD = { __refnum: { index: 300, contentFile: 0 } };
type Crime = { bounty: number };

async function boot(t: { after(fn: () => unknown): void }) {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16 }, server: { password: PEER_PASS } } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  return { server, dataDir, peer };
}

async function join(t: { after(fn: () => unknown): void }, server: RunningServer, name: string) {
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  const { welcome, playerId } = await c.joinAsNew(name);
  c.playerId = playerId;
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === playerId);
  return { c, charId: String(welcome['characterId']) };
}
const settle = () => new Promise((r) => setTimeout(r, 250));
const at = (n: number) => (v: unknown) => (v as Crime).bounty === n;

test('finding 560: a fine paid for a client-judged theft clears the record, whatever base the client still names', async (t) => {
  const { server, dataDir, peer } = await boot(t);
  const { c: a, charId } = await join(t, server, 'Thief');
  a.sendEvent('CrimeUpdate', { bounty: 35, base: 0, kind: 'theft' }); // base 0: the login's record
  await peer.waitEvent('CrimeUpdate', at(35));
  peer.sendEvent('PlayerArrest', { id: a.playerId, guard: GUARD });
  await a.waitEvent('PlayerArrest');
  a.sendEvent('CrimeUpdate', { bounty: 0, base: 0 }); // 35 gold paid in the arrest window
  await peer.waitEvent('CrimeCleared'); // the guards and witnesses are told
  await settle();
  assert.equal(a.inbox.events.filter((e) => e.name === 'CrimeUpdate').length, 0, 'the paid bounty is not handed back to the thief');
  assert.equal(readPlayerDoc(dataDir, charId)?.['bounty'] ?? 0, 0, 'the character is wanted for nothing');
});

test('finding 560: a second theft in the same session adds only itself', async (t) => {
  const { server, peer } = await boot(t);
  const { c: a } = await join(t, server, 'Thief');
  a.sendEvent('CrimeUpdate', { bounty: 35, base: 0, kind: 'theft' });
  await peer.waitEvent('CrimeUpdate', at(35));
  a.sendEvent('CrimeUpdate', { bounty: 70, base: 0, kind: 'theft' });
  const up = (await peer.waitEvent('CrimeUpdate', (v) => (v as Crime).bounty > 35)).value as Crime;
  assert.equal(up.bounty, 70, 'two thefts of 35 are 70, not 105');
});

test('finding 560: a peer-reported assault crossing the theft still adds up once', async (t) => {
  const { server, peer } = await boot(t);
  const { c: a } = await join(t, server, 'Thief');
  a.sendEvent('CrimeUpdate', { bounty: 35, base: 0, kind: 'theft' });
  await peer.waitEvent('CrimeUpdate', at(35));
  peer.sendEvent('PlayerCrime', { id: a.playerId, bounty: 40, kind: 'assault' });
  assert.equal(((await a.waitEvent('PlayerCrime')).value as { total?: number }).total, 75);
  a.sendEvent('CrimeUpdate', { bounty: 45, base: 0, kind: 'theft' }); // 10 more, sent before the raise landed
  assert.equal(((await a.waitEvent('CrimeUpdate')).value as Crime).bounty, 85, '35 + 40 + 10');
  // The fine for what the thief knew of (45), paid before the assault's raise reached them, leaves the 40.
  const { c: b } = await join(t, server, 'Other');
  b.sendEvent('CrimeUpdate', { bounty: 35, base: 0, kind: 'theft' });
  await peer.waitEvent('CrimeUpdate', at(35));
  peer.sendEvent('PlayerArrest', { id: b.playerId, guard: GUARD });
  await b.waitEvent('PlayerArrest');
  peer.sendEvent('PlayerCrime', { id: b.playerId, bounty: 40, kind: 'assault' });
  await b.waitEvent('PlayerCrime');
  b.sendEvent('CrimeUpdate', { bounty: 0, base: 0 });
  assert.equal(((await b.waitEvent('CrimeUpdate')).value as Crime).bounty, 40, 'the assault nobody paid for stays');
});
