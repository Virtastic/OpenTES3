// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 860: who landed blows on an NPC lived only in the sim peer that saw them. A peer that died
// (or handed the NPC over) took the list with it, and the kill just after credited only whoever had
// struck since. The peer now reports the blows (ActorHitBy) and the server keeps them.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { RecentBlows } from '../src/core/blows';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-blows';
const REF = { __refnum: { index: 42, contentFile: 0 } };

test('blows: 30 s, by character, per copy; the clock stands still while nobody simulates the cell', () => {
  const b = new RecentBlows();
  b.note('0,0', 'c:0:42', undefined, 'charA', 1_000);
  b.note('0,0', 'c:0:42', 'ph:x', 'charB', 1_000);
  assert.deepEqual(b.of('c:0:42', undefined, 30_000), ['charA'], 'a private copy\'s fighters are its own');
  assert.deepEqual(b.of('c:0:42', 'ph:x', 30_000), ['charB']);
  assert.deepEqual(b.of('c:0:42', undefined, 31_001), [], 'older than 30 s');
  b.note('0,0', 'c:0:42', undefined, 'charA', 40_000);
  b.cellLost('0,0', 50_000);
  assert.deepEqual(b.of('c:0:42', undefined, 90_000), ['charA'], 'the world stood still: 10 s of fight time');
  b.cellHeld('0,0', 100_000);
  assert.deepEqual(b.of('c:0:42', undefined, 119_000), ['charA']);
  assert.deepEqual(b.of('c:0:42', undefined, 121_000), [], '10 s before the outage and 21 s after it');
  b.note('0,0', 'c:0:42', undefined, 'charA', 200_000);
  b.cellLost('0,0', 201_000);
  assert.deepEqual(b.of('c:0:42', undefined, 201_000 + RecentBlows.MAX_STILL_MS + 30_000), [], 'an area left alone for long does not keep a fight');
  b.note('0,0', 'c:0:42', undefined, 'charA', 900_000);
  b.forget('c:0:42', undefined);
  assert.deepEqual(b.of('c:0:42', undefined, 900_001), [], 'a death ends the fight');
});

const tallies = (c: TestClient) => c.inbox.events.filter((e) => e.name === 'WorldKillCount'
  && (e.value as { refId?: string }).refId === 'smuggler').length;

test('on the wire: a sim peer dies in a fight; the friend who had already struck still gets the kill', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 }, sharing: { killEffectCheck: 'enforce' } } });
  t.after(() => server.close());
  const peerIn = async (name: string) => {
    const p = await TestClient.simPeer(server.port, PASS, name);
    t.after(() => p.close());
    p.sendCellChange('0,0', 0, 0, 0);
    const epoch = ((await p.waitEvent('ActorAuthorityGrant')).value as { epoch: number }).epoch;
    return { p, epoch };
  };
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    c.playerId = (await c.joinAsNew(name)).playerId;
    await c.waitEvent('JournalSync');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as { cellKey?: string }).cellKey === '0,0');
    return c;
  };
  const old = await peerIn('Peer');
  const [a, b, watcher] = [await join('First'), await join('Second'), await join('Watcher')];
  const blow = (p: TestClient, by: number) => p.sendEvent('ActorHitBy', { ref: REF, cellKey: '0,0', by });
  blow(old.p, a.playerId!);
  blow(old.p, b.playerId!);
  a.sendEvent('ActorHitBy', { ref: REF, cellKey: '0,0', by: watcher.playerId! }); // a player cannot name anybody
  await new Promise((r) => setTimeout(r, 200));
  old.p.close();
  await a.waitEvent('ActorAuthorityInfo', (v) => (v as { cellKey: string; holderId?: number }).cellKey === '0,0'
    && (v as { holderId?: number }).holderId === undefined);

  const fresh = await peerIn('Peer2');
  blow(fresh.p, b.playerId!); // the second player finishes it
  fresh.p.sendEvent('ActorDeath', { cellKey: '0,0', epoch: fresh.epoch, ref: REF, killerPlayerId: fresh.p.playerId!, deathNo: 1,
    killedRecordId: 'smuggler', hitters: [b.playerId!] });
  fresh.p.sendEvent('ChatSend', { text: 'fence', channel: 'global' });
  for (const c of [a, b, watcher]) await c.waitEvent('ChatMessage', (v) => (v as { text?: string }).text === 'fence');
  assert.equal(tallies(b), 1, 'who finished it');
  assert.equal(tallies(a), 1, 'who struck it before the simulator died');
  assert.equal(tallies(watcher), 0, 'a bystander still gets nothing');
});
