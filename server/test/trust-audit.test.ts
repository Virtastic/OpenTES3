// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// Class audit 2026-11-16 (pre-release trust audit): what a modified client may no longer do.
// One case per finding, named by its ticket. Each fails without its fix.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { MAX_LIVE_ACTIVES } from '../src/core/playerstate';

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

test('OT3-566: a spell hit naming the attacker\'s own cell and a far NPC\'s ref does not reach that NPC', async (t) => {
  const { server, join } = await rig(t);
  const carol = await join('Carol', '0,0');
  await join('Bob', '9,9'); // keeps 9,9 held
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  const e1 = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '0,0')).value as { epoch: number }).epoch;
  peer.sendCellChange('9,9', 0, 0, 0);
  const e2 = ((await peer.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === '9,9')).value as { epoch: number }).epoch;
  const pose = { x: 1, y: 2, z: 3, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 };
  peer.sendActorMoveBatch(e2, [{ ref: { index: 42, contentFile: 0 }, pose }]); // the far NPC, in 9,9
  peer.sendActorMoveBatch(e1, [{ ref: { index: 43, contentFile: 0 }, pose }]); // a near one, in 0,0
  await settle();
  carol.c.sendEvent('PlayerSpellbook', { add: ['mp_test_bolt'], remove: [] });
  const hit = (index: number) => {
    carol.c.sendEvent('CombatCast', { spellId: 'mp_test_bolt', casterId: carol.id, kind: 'spell' });
    carol.c.sendEvent('CombatSpellHit', { target: { ref: { __refnum: { index, contentFile: 0 } }, cellKey: '0,0' },
      spellId: 'mp_test_bolt', casterId: carol.id, effects: [{ id: 'fire_damage', magnitude: 15, duration: 3 }] });
  };
  hit(42);
  hit(43);
  const got = await peer.waitEvent('CombatSpellHit');
  await settle();
  const hits = peer.inbox.events.filter((e) => e.name === 'CombatSpellHit').map((e) => e.value);
  const refs = [got.value, ...hits].map((v) => ((v as { target: { ref: { __refnum: { index: number } } } }).target.ref.__refnum.index));
  assert.deepEqual(refs, [43], 'only the NPC actually in the claimed cell is hit');
});

test('OT3-567: a client cannot hide another player\'s drop (a net ref) for everyone', async (t) => {
  const { join } = await rig(t);
  const a = await join('Ann');
  const b = await join('Bea');
  a.c.sendEvent('ObjectSpawnRequest', { tempId: 7, recordId: 'misc_com_bottle_01', cellKey: '0,0', x: 1, y: 1, z: 0, rotZ: 0, count: 1 });
  const netId = ((await a.c.waitEvent('ObjectSpawnAck', (v) => (v as { tempId: number }).tempId === 7)).value as { netId: number }).netId;
  await b.c.waitEvent('ObjectPlace', (v) => (v as { netId: number }).netId === netId);
  b.c.sendEvent('ObjectEnabled', { net: netId, cellKey: '0,0', enabled: false });
  await settle(400);
  assert.equal(a.c.inbox.events.some((e) => e.name === 'ObjectEnabled'), false, 'Bea\'s toggle reached nobody');
  // The placer still may.
  a.c.sendEvent('ObjectEnabled', { net: netId, cellKey: '0,0', enabled: false });
  await b.c.waitEvent('ObjectEnabled');
});

test('OT3-569: a player\'s live active spells stop growing at the cap; an existing key still updates', async (t) => {
  const { server, join } = await rig(t);
  const a = await join('Ann');
  const b = await join('Bea');
  a.c.sendEvent('PlayerSpellbook', { add: ['levitate'] });
  await settle();
  const me = server.roster.get(a.id)! as unknown as { actives?: Map<string, unknown> };
  me.actives = new Map(Array.from({ length: MAX_LIVE_ACTIVES }, (_, i) => [`k${i}`, { key: `k${i}`, id: 'levitate', effects: [0] }]));
  b.c.inbox.events.length = 0;
  a.c.sendEvent('PlayerActiveSpells', { add: [{ key: 'new1', id: 'levitate', effects: [0] }], remove: [] });
  a.c.sendEvent('PlayerActiveSpells', { add: [{ key: 'k1', id: 'levitate', effects: [0] }], remove: [] });
  const got = await b.c.waitEvent('AvatarActiveSpells', (v) => (v as { id?: number }).id === a.id);
  assert.deepEqual((got.value as { add: { key: string }[] }).add.map((o) => o.key), ['k1'], 'the new key past the cap was neither kept nor relayed');
  assert.equal(me.actives!.size, MAX_LIVE_ACTIVES);
  assert.equal(me.actives!.has('new1'), false);
});
