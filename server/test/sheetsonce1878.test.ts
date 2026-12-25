// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 (sp-with-friends 1878): A SIMULATOR THAT STARTS AGAIN GETS EVERY SHEET ONCE. It was sent all of them at its login and,
// as "the peer that took over", all of them again a moment later.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PASS = 'peer-secret-1878';
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('after a restart the simulator is sent each character once; one that was there already and takes over gets them then', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16, loginPerMinPerIp: 60 } } });
  t.after(() => server.close());
  const first = await TestClient.simPeer(server.port, PASS);
  first.sendCellChange('0,0', 0, 0, 0);
  await first.waitEvent('ActorAuthorityGrant');
  const ids: number[] = [];
  for (const name of ['Asker', 'Bearer', 'Carrier']) {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    ids.push((await c.joinAsNew(name))['playerId'] as number);
    await c.waitEvent('JournalSync');
    c.sendCellChange('0,0', 10, 0, 0);
    c.sendMove({ x: 10, y: 0, z: 0 });
  }
  await pause(300);
  const sheets = (p: TestClient): number[] => ids.map((id) => p.inbox.events.filter((e) => e.name === 'AvatarState' && (e.value as { id?: number }).id === id).length);
  const restart = async (name: string) => { const p = await TestClient.simPeer(server.port, PASS, name); p.sendCellChange('0,0', 0, 0, 0); await pause(1500); return p; };
  first.close(); await pause(200);
  const second = await restart('Peer2');
  assert.deepEqual(sheets(second), [1, 1, 1], 'sent after a restart');
  const spare = await restart('Peer3'); // stands by: the second one simulates
  const had = sheets(spare);
  t.after(() => spare.close());
  second.close(); // seen by the pass every two seconds
  for (let i = 0; i < 60 && sheets(spare).every((n, k) => n === had[k]); i++) await pause(100);
  await pause(300);
  assert.deepEqual(sheets(spare).map((n, i) => n - had[i]!), [1, 1, 1], 'as they are when it takes over');
});
