// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-500 (peer cluster Stage 1): the ring a live anchor loads ([simPeer] ringMargin), one core
// per peer ([simPeer] cpuCores), and the two border-correctness fixes later stages build on: a
// non-owner peer puppets the border cells it loads (it gets the owner's actor stream), and a blow
// on a non-canonical avatar is routed to the canonical peer (AvatarCanonical / AvatarBorderHit).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { ringCells, RING_MARGIN_PEER_SLACK, PROCESSING_RANGE_UNITS } from '../src/peers/regions';
import { SimPeerSupervisor, pickCore, type SimPeerSettings, type SpawnOpts } from '../src/core/simpeer';
import { loadConfig } from '../src/config';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const sorted = (a: string[]) => [...a].sort();
const R = PROCESSING_RANGE_UNITS;

// The same vectors as apps/openmw_tests/mwworld/testsimanchorgrid.cpp: the server's held ring and
// the peer's loaded ring must agree.
test('ringCells: margin 0 is the full 3x3', () => {
  assert.deepEqual(sorted(ringCells(1000, 1000, 0)),
    sorted(['-1,-1', '-1,0', '-1,1', '0,-1', '0,0', '0,1', '1,-1', '1,0', '1,1']));
});

test('ringCells: at a cell centre every neighbour is inside the processing range', () => {
  assert.equal(ringCells(4096, 4096, R).length, 9);
});

test('ringCells: near a corner the far five go', () => {
  assert.deepEqual(sorted(ringCells(1000, 1000, R)), sorted(['-1,-1', '-1,0', '0,-1', '0,0']));
});

test('ringCells: negative coordinates floor like the engine', () => {
  assert.deepEqual(sorted(ringCells(-100, -8000, R)), sorted(['-1,-2', '-1,-1', '0,-2', '0,-1']));
});

test('ringCells: the peer\'s wider margin is always a superset of the server\'s, even from a stale position', () => {
  // The peer's anchor may lag the server's by up to ANCHOR_DRIFT_UNITS (no resend under that).
  for (let i = 0; i < 2000; i++) {
    const x = (Math.random() - 0.5) * 200_000, y = (Math.random() - 0.5) * 200_000;
    const a = Math.random() * Math.PI * 2, d = Math.random() * 512;
    const server = ringCells(x, y, R);
    const peer = new Set(ringCells(x + Math.cos(a) * d, y + Math.sin(a) * d, R + RING_MARGIN_PEER_SLACK));
    for (const c of server) assert.ok(peer.has(c), `server holds ${c} the peer has not loaded (${x},${y} drift ${d})`);
  }
});

test('[simPeer] ringMargin: 0 or at least the processing range; cpuCores: core numbers', () => {
  const dir = tmpDataDir();
  assert.equal(loadConfig(dir).simPeer.ringMargin, 0);
  assert.deepEqual(loadConfig(dir).simPeer.cpuCores, []);
  assert.equal(loadConfig(dir, { simPeer: { ringMargin: 8192 } }).simPeer.ringMargin, 8192);
  assert.throws(() => loadConfig(dir, { simPeer: { ringMargin: 2000 } }), /ringMargin/);
  assert.deepEqual(loadConfig(dir, { simPeer: { cpuCores: [2, 3, 3] } }).simPeer.cpuCores, [2, 3]);
  assert.throws(() => loadConfig(dir, { simPeer: { cpuCores: [-1] as never } }), /cpuCores/);
});

class FakeChild extends EventEmitter {
  pid = 4242;
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  kill(): boolean { queueMicrotask(() => this.emit('exit', 0, 'SIGTERM')); return true; }
}
const SETTINGS: SimPeerSettings = {
  enabled: true, binary: '/fake/openmw', configDir: '/fake/cfg', userDataDir: '/fake/user', startCell: 'Seyda Neen',
  maxPeers: 0, idleReapMs: 60_000, startTimeoutMs: 120_000, restartBackoffMs: 15_000,
};
function supervisor(over: Partial<SimPeerSettings>) {
  const spawned: { key: string; env: NodeJS.ProcessEnv; opts?: SpawnOpts }[] = [];
  const sup = new SimPeerSupervisor({
    settings: { ...SETTINGS, ...over }, wsUrl: () => 'ws://127.0.0.1:9/ws', password: 'pw',
    spawner: (key, env, _args, opts) => { spawned.push({ key, env, ...(opts ? { opts } : {}) }); return new FakeChild() as unknown as ChildProcess; },
  });
  return { sup, spawned };
}

test('sim peer: OPENMW_MP_RING_MARGIN is 0 off, and the server margin plus the slack on', () => {
  let h = supervisor({});
  h.sup.ensure('world');
  assert.equal(h.spawned[0]!.env.OPENMW_MP_RING_MARGIN, '0');
  h = supervisor({ ringMargin: 8192 });
  h.sup.ensure('world');
  assert.equal(h.spawned[0]!.env.OPENMW_MP_RING_MARGIN, String(8192 + RING_MARGIN_PEER_SLACK));
});

test('sim peer: each peer gets its own core from cpuCores; none configured or none free = unpinned', () => {
  assert.equal(pickCore([], []), undefined);
  assert.equal(pickCore([2, 3], [2]), 3);
  assert.equal(pickCore([2, 3], [3, 2]), undefined);
  const { sup, spawned } = supervisor({ cpuCores: [5, 6] });
  // Cold starts are serialised: each peer says hello before the next one starts.
  for (const k of ['a', 'b', 'c']) { sup.ensure(k); sup.noteHello(k); }
  assert.deepEqual(spawned.map((s) => s.opts?.cpu), [5, 6, undefined],
    'one core each; a third peer runs unpinned rather than sharing a core');
  const { sup: free, spawned: none } = supervisor({});
  free.ensure('world');
  assert.equal(none[0]!.opts, undefined);
});

// ------------------------------------------------------------------- on the wire

const TWO_CFG = [
  { id: 'west', rects: [[-100, -100, -1, 100]] },
  { id: 'east', rects: [[0, -100, 100, 100]] },
];
function fakeChild(): ChildProcess {
  const c = new EventEmitter() as unknown as ChildProcess;
  Object.assign(c, { pid: 4244, stdout: null, stderr: null, kill: () => true });
  return c;
}
const until = async (what: string, ok: () => boolean, ms = 15_000) => {
  const end = Date.now() + ms;
  while (!ok()) {
    if (Date.now() > end) assert.fail(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
};

test('on the wire: with ringMargin a player near a corner holds only the near neighbours', async (t) => {
  const PASS = 'peer-secret-ring';
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 }, simPeer: { ringMargin: R } } });
  t.after(() => server.close());
  server.config.simPeer.enabled = true;
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  const join = async (name: string, cell: string, x: number, y: number) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange(cell, x, y, 0);
  };
  await join('Corner', '0,0', 1000, 1000);
  await join('Centre', '5,0', 5 * 8192 + 4096, 4096);
  await until('the corner ring is held', () => server.world.peerHolds?.('-1,-1') === true && server.world.peerHolds?.('6,1') === true);
  for (const ck of ['0,0', '-1,-1', '-1,0', '0,-1']) assert.equal(server.world.peerHolds?.(ck), true, `${ck} not held`);
  for (const ck of ['1,1', '1,0', '0,1', '1,-1', '-1,1']) assert.equal(server.world.peerHolds?.(ck), false, `${ck} held past the margin`);
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    assert.equal(server.world.peerHolds?.(`${5 + dx},${dy}`), true, `a centred player keeps its whole 3x3 (${5 + dx},${dy})`);
  }
});

async function twoRegions(t: { after(fn: () => unknown): void }, PASS: string) {
  const spawned: string[] = [];
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 },
      simPeer: { regions: TWO_CFG as never, warmSpare: false } },
    simPeerSpawner: (key) => { spawned.push(key); return fakeChild(); } });
  t.after(() => server.close());
  server.config.simPeer.enabled = true;
  server.config.simPeer.binary = '/bin/true';
  const p = await TestClient.connect(server.port);
  t.after(() => p.close());
  const welcome = await p.joinAsNew('Borderer');
  p.playerId = welcome['playerId'] as number;
  await p.waitEvent('PlayerList');
  p.sendCellChange('-1,0', -100, 10, 0); // west owns the cell, east owns the ring across the border
  await until('west spawned', () => spawned.includes('west'));
  const west = await TestClient.simPeer(server.port, PASS, 'simpeer-west');
  t.after(() => west.close());
  await until('east spawned', () => spawned.includes('east'));
  const east = await TestClient.simPeer(server.port, PASS, 'simpeer-east');
  t.after(() => east.close());
  type Grant = { cellKey: string; epoch: number };
  const westEpoch = ((await west.waitEvent('ActorAuthorityGrant', (v) => (v as Grant).cellKey === '-1,0', 15_000)).value as Grant).epoch;
  await east.waitEvent('ActorAuthorityGrant', (v) => (v as Grant).cellKey === '0,0', 15_000);
  return { server, p, west, east, westEpoch };
}

test('on the wire: the owner\'s actor stream for a border cell reaches the other region\'s peer, which puppets it', async (t) => {
  const { west, east, westEpoch } = await twoRegions(t, 'peer-secret-puppet');
  // east's dummy stands nowhere near -1,0; it hears the cell because it holds 0,0 next to it.
  west.sendActorMoveBatch(westEpoch, [{
    ref: { index: 77, contentFile: 0 },
    pose: { x: -50, y: 10, z: 0, yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 },
  }]);
  const got = await east.waitActorBatch((b) => b.batch.epoch === westEpoch, 5_000)
    .catch(() => assert.fail('the east peer never got the west holder\'s stream for its border cell'));
  assert.equal(got.batch.entries[0]!.ref.index, 77);
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(!west.inbox.actorBatches.some((b) => b.batch.epoch === westEpoch), 'the holder is not sent its own stream');
});

// Finding 616: a script variable an NPC's script changes on one peer was stored and told to the player it
// belongs to, and to no other peer. A script reading it in a town another peer runs kept the old value.
test('on the wire: a global one peer\'s script wrote reaches the other peers, once, and never comes back (finding 616)', async (t) => {
  const { server, p, west, east } = await twoRegions(t, 'peer-secret-globals');
  const charId = server.roster.get(p.playerId!)!.charId;
  const heard = (c: TestClient) => c.inbox.events.filter((e) => e.name === 'GlobalVarUpdate')
    .map((e) => e.value as { name: string; value: number }).filter((v) => v.name.startsWith('Probe616')).map((v) => `${v.name}=${v.value}`);
  west.sendEvent('GlobalVarUpdate', { name: 'Probe616World', value: 5 });            // nobody's: the world's own state
  west.sendEvent('GlobalVarUpdate', { name: 'Probe616Mine', value: 7, charId });     // caused by this player
  await until('east hears both', () => heard(east).length >= 2, 3_000);
  await new Promise((r) => setTimeout(r, 300));
  assert.deepEqual(heard(east), ['Probe616World=5', 'Probe616Mine=7']);
  assert.deepEqual(heard(west), [], 'the writer is not told its own value');
  assert.deepEqual(heard(p), ['Probe616Mine=7'], 'the player hears what is theirs, as before');
});

// The runbook said a Shield cast before a border is missing on the next peer until it is cast again. It is
// not: every peer keeps a body of every player and hears each effect as it starts and ends, wherever they stand.
test('on the wire: a spell effect reaches every peer when it is cast, so a border crossing has nothing to hand over', async (t) => {
  const { server, p, west, east } = await twoRegions(t, 'peer-secret-effects');
  server.playerStore.getCached(server.roster.get(p.playerId!)!.charId)!.spells = ['shield_probe'];
  p.sendCellChange('-9,0', -70_000, 10, 0); // far from east's ground
  await new Promise((r) => setTimeout(r, 300));
  const heard = (c: TestClient) => c.inbox.events.filter((e) => e.name === 'AvatarActiveSpells')
    .map((e) => e.value as { id: number; add: { id: string }[]; remove: { id: string }[] }).filter((v) => v.id === p.playerId)
    .flatMap((v) => [...v.add.map((x) => `+${x.id}`), ...v.remove.map((x) => `-${x.id}`)]);
  p.sendEvent('PlayerActiveSpells', { add: [{ key: '1', id: 'shield_probe', effects: [0] }], remove: [] });
  await until('both peers hear the cast', () => heard(west).length === 1 && heard(east).length === 1, 3_000);
  p.sendEvent('PlayerActiveSpells', { add: [], remove: [{ key: '1', id: 'shield_probe' }] });
  await until('both peers hear it end', () => heard(west).length === 2 && heard(east).length === 2, 3_000);
  assert.deepEqual([heard(west), heard(east)], [['+shield_probe', '-shield_probe'], ['+shield_probe', '-shield_probe']]);
});

// Finding 860: the list of who struck an NPC stayed with the peer it walked away from.
test('on the wire: an NPC struck on one peer\'s side of a border and killed on the other\'s credits both fighters (finding 860)', async (t) => {
  const { server, p, west, east, westEpoch } = await twoRegions(t, 'peer-secret-blows');
  const q = await TestClient.connect(server.port);
  t.after(() => q.close());
  q.playerId = (await q.joinAsNew('Finisher')).playerId;
  await q.waitEvent('PlayerList');
  q.sendCellChange('0,0', 100, 10, 0);
  await until('both in world', () => server.roster.get(q.playerId!)?.cellKey === '0,0');
  const ref = { __refnum: { index: 860, contentFile: 0 } };
  west.sendEvent('ActorHitBy', { ref, cellKey: '-1,0', by: p.playerId! });
  east.sendEvent('ActorHitBy', { ref, cellKey: '-1,0', by: q.playerId! }); // not its cell: a puppet's blow is nobody's
  west.sendEvent('ActorCellChange', { ref, cellKey: '-1,0', epoch: westEpoch, toCellKey: '0,0', x: 10, y: 10, z: 0, rotZ: 0 });
  await west.waitEvent('ActorHandoff', undefined, 5_000);
  const kill = (deathNo: number) => east.sendEvent('ActorDeath', { ref, cellKey: '0,0', epoch: server.world.epochOf('0,0')!, killerPlayerId: east.playerId!,
    deathNo, killedRecordId: 'probe860', hitters: [q.playerId!] });
  kill(1);
  await until('the finisher is credited', () => q.inbox.events.some((e) => e.name === 'WorldKillCount' && (e.value as { refId: string }).refId === 'probe860'), 5_000);
  await until('and so is who fought it across the border', () => p.inbox.events.some((e) => e.name === 'WorldKillCount'
    && (e.value as { refId: string }).refId === 'probe860'), 3_000);
});

test('on the wire: a blow on a non-canonical avatar goes to the canonical peer, flagged border', async (t) => {
  const { server, p, west, east } = await twoRegions(t, 'peer-secret-border');
  // east drives an avatar of the player but does not own -1,0: it is told so.
  const off = (await east.waitEvent('AvatarCanonical', (v) => ((v as { off: number[] }).off ?? []).includes(p.playerId!), 15_000)).value as { off: number[] };
  assert.deepEqual(off.off, [p.playerId]);
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(!west.inbox.events.some((e) => e.name === 'AvatarCanonical' && ((e.value as { off: number[] }).off ?? []).includes(p.playerId!)),
    'the canonical peer is never told its avatar is not canonical');

  east.sendEvent('AvatarBorderHit', { id: p.playerId!, damage: { health: 12.5 }, strength: 0.8, sourceType: 'Melee' });
  const hit = (await west.waitEvent('CombatHit', undefined, 5_000)).value as
    { target: { playerId: number }; damage: { health: number }; border: boolean; attackerId: number };
  assert.equal(hit.target.playerId, p.playerId);
  assert.equal(hit.damage.health, 12.5);
  assert.equal(hit.border, true);
  assert.equal(hit.attackerId, east.playerId);
  assert.ok(!east.inbox.events.some((e) => e.name === 'CombatHit'), 'never bounced back to the sender');

  // The canonical peer itself, a player, or an absurd blow: dropped.
  west.sendEvent('AvatarBorderHit', { id: p.playerId!, damage: { health: 5 }, strength: 1, sourceType: 'Melee' });
  p.sendEvent('AvatarBorderHit', { id: p.playerId!, damage: { health: 5 }, strength: 1, sourceType: 'Melee' });
  east.sendEvent('AvatarBorderHit', { id: p.playerId!, damage: { health: 1e9 }, strength: 1, sourceType: 'Melee' });
  await new Promise((r) => setTimeout(r, 400));
  assert.ok(!west.inbox.events.some((e) => e.name === 'CombatHit'), 'only the one routed blow landed');
  assert.ok(!east.inbox.events.some((e) => e.name === 'CombatHit'));

  // OT3-552: the peer names the striking player (`by`); the canonical body is told THEY struck,
  // not the forwarding peer. The victim, the peer itself or an unknown id stay the peer's blow.
  const q = await TestClient.connect(server.port);
  t.after(() => q.close());
  const qId = (await q.joinAsNew('Striker'))['playerId'] as number;
  const borderHit = async (by: number): Promise<number> => {
    const n = west.inbox.events.filter((e) => e.name === 'CombatHit').length;
    east.sendEvent('AvatarBorderHit', { id: p.playerId!, damage: { health: 3 }, strength: 1, sourceType: 'Melee', by });
    await until('routed', () => west.inbox.events.filter((e) => e.name === 'CombatHit').length > n);
    const hits = west.inbox.events.filter((e) => e.name === 'CombatHit');
    return (hits[hits.length - 1]!.value as { attackerId: number }).attackerId;
  };
  assert.equal(await borderHit(qId), qId, 'the striking player is the attacker (fails without OT3-552)');
  assert.equal(await borderHit(p.playerId!), east.playerId, 'the victim never strikes itself');
  assert.equal(await borderHit(west.playerId!), east.playerId, 'a peer is no striker');
  assert.equal(await borderHit(60000), east.playerId, 'an unknown id is ignored');
});
