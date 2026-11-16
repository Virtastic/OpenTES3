// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// Class audit 2026-11-16 (pre-release trust audit): what a modified client may no longer do.
// One case per finding, named by its ticket. Each fails without its fix.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-audit';
const settle = (ms = 250) => new Promise((r) => setTimeout(r, ms));

async function rig(t: test.TestContext, configOverride: Record<string, unknown> = {}) {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, ...configOverride },
  });
  t.after(() => server.close());
  const join = async (name: string, cell = '0,0') => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { playerId } = await c.joinAsNew(name);
    c.sendCellChange(cell, 0, 0, 0);
    await c.waitEvent('PlayerCellChange');
    return { c, id: playerId };
  };
  return { server, join };
}

test('OT3-560: a human cannot place an object in a cell it cannot see', async (t) => {
  const { join } = await rig(t);
  const a = await join('Ann', '0,0');
  const watcher = await join('Wat', '20,20');
  const place = (tempId: number, cellKey: string) =>
    a.c.sendEvent('ObjectSpawnRequest', { tempId, recordId: 'misc_com_bottle_01', cellKey, x: 1, y: 1, z: 0, rotZ: 0, count: 1 });
  place(1, '20,20');
  const far = (await a.c.waitEvent('ObjectSpawnRefused', (v) => (v as { tempId: number }).tempId === 1)).value as { ok: boolean; reason: string };
  assert.deepEqual([far.ok, far.reason], [false, 'reach']);
  await settle();
  assert.equal(watcher.c.inbox.events.filter((e) => e.name === 'ObjectPlace').length, 0, 'nothing appears in the far cell');
  // Beside the player it still works.
  place(2, '0,0');
  await a.c.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === 2);
});

test('OT3-561: with [sharing] scriptClasses off (the shipping default) a ScriptEffect order is never forwarded', async (t) => {
  const { server, join } = await rig(t);
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  const a = await join('Avis');
  const WREF = { __refnum: { index: 4242, contentFile: 0 } };
  a.c.sendEvent('ScriptEffect', { ref: WREF, cellKey: '0,0', kind: 'combat', args: { on: true, target: 'player', order: true }, script: 'x' });
  a.c.sendEvent('ScriptEffect', { ref: WREF, cellKey: '0,0', kind: 'aisetting', args: { op: 'set', setting: 'fight', value: 100, order: true } });
  await settle(400);
  assert.equal(peer.inbox.events.filter((e) => e.name === 'ScriptOrder').length, 0);
});

test('OT3-564: a human\'s running-scripts list never carries a new game\'s setup script to the peer', async (t) => {
  const { server, join } = await rig(t);
  const a = await join('Ann');
  a.c.sendEvent('GlobalScriptsUpdate', { started: ['Startup', 'MarkTRStartScript', 'Sleepers'] });
  await settle();
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const sync = (await peer.waitEvent('GlobalScriptsSync')).value as { running: Map<number, string> | string[] };
  const running = Array.isArray(sync.running) ? sync.running : [...Object.values(sync.running as object)] as string[];
  assert.ok(running.includes('sleepers'), `the character's own script still reaches the peer (${running.join(',')})`);
  assert.ok(!running.includes('startup') && !running.includes('marktrstartscript'), running.join(','));
});
