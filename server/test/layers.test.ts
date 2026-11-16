// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-503 (peer cluster Stage 4, OFF by default): layers. The shared lease table, layer
// placement, the gateway routing an account to a layer, and two world processes (in-process
// here) on one shared store keeping an account in the layer it plays in.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { LeaseStore } from '../src/persist/leasestore';
import { LAYER_DEFAULTS, LayerRouter, layerId, layerIndex, layerRouterFrom, parseLayerSettings, placeLayer, type LayerSettings } from '../src/gateway/layers';
import { WORLD_ID, WorldSupervisor } from '../src/gateway/worlds';
import { startDirectory } from '../src/gateway/directory';
import { SocialStore } from '../src/core/socialstore';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { loadConfig } from '../src/config';

const tmp = (p: string): string => tmpDir(p);
const ON: LayerSettings = { ...LAYER_DEFAULTS, enabled: true, maxLayers: 3, softCap: 2, hardCap: 3 };

test('layers: off by default, and the settings refuse nonsense', () => {
  assert.equal(parseLayerSettings(undefined).enabled, false, 'OT3-423: one world process unless asked');
  assert.equal(LAYER_DEFAULTS.softCap, 150);
  assert.throws(() => parseLayerSettings({ layers: 2 }), /no setting "layers"/);
  assert.throws(() => parseLayerSettings({ softCap: 10, hardCap: 5 }), /hardCap must be >= softCap/);
  assert.throws(() => parseLayerSettings({ maxLayers: 17 }), /maxLayers/);
  assert.deepEqual(parseLayerSettings({ enabled: true, maxLayers: 4 }), { ...LAYER_DEFAULTS, enabled: true, maxLayers: 4 });
});

test('layers: [gateway.layers] in config.toml, off unless stated', () => {
  const dir = tmp('omw-cfg-');
  assert.equal(loadConfig(dir).gateway.layers?.enabled, false, 'the playtest default is unchanged');
  assert.equal(loadConfig(dir, { gateway: { layers: { enabled: true, maxLayers: 3 } } as never }).gateway.layers?.maxLayers, 3);
  assert.throws(() => loadConfig(dir, { gateway: { layers: { bogus: 1 } } as never }), /gateway\.layers/);
});

test('layers: layer 0 is the one world by id; ids round-trip', () => {
  assert.equal(layerId(0), WORLD_ID);
  assert.equal(layerId(3), `${WORLD_ID}-l3`);
  for (const i of [0, 1, 7, 15]) assert.equal(layerIndex(layerId(i)), i);
  assert.equal(layerIndex('party7'), undefined);
  assert.equal(layerIndex(`${WORLD_ID}-l0`), undefined, 'layer 0 has one spelling');
});

test('placeLayer: held, party, friends, pack, open, overflow', () => {
  const L0 = layerId(0); const L1 = layerId(1); const L2 = layerId(2);
  const p = (o: Partial<Parameters<typeof placeLayer>[0]>) => placeLayer({ party: [], friends: [], loads: {}, settings: ON, ...o });
  // Empty platform: everyone packs into layer 0.
  assert.deepEqual(p({}), { layer: L0, reason: 'pack' });
  // Layer 0 at the soft cap: open layer 1.
  assert.deepEqual(p({ loads: { [L0]: 2 } }), { layer: L1, reason: 'open' });
  // Layer 1 running with room: fill it before opening layer 2.
  assert.deepEqual(p({ loads: { [L0]: 2, [L1]: 1 } }), { layer: L1, reason: 'pack' });
  // A friend in a full-ish layer 0 (soft cap): friends do not override the soft cap...
  assert.equal(p({ loads: { [L0]: 2, [L1]: 1 }, friends: [L0] }).layer, L1);
  // ...but the party does, up to the hard cap.
  assert.deepEqual(p({ loads: { [L0]: 2, [L1]: 1 }, party: [L0] }), { layer: L0, reason: 'party' });
  assert.equal(p({ loads: { [L0]: 3, [L1]: 1 }, party: [L0] }).layer, L1, 'never past the hard cap for a party');
  // The most common friend layer under the soft cap wins.
  assert.deepEqual(p({ loads: { [L0]: 1, [L1]: 1 }, friends: [L1, L1, L0] }), { layer: L1, reason: 'friends' });
  // An account already held in a layer goes back there, even full: one layer per character.
  assert.deepEqual(p({ held: L2, loads: { [L0]: 0, [L2]: 99 } }), { layer: L2, reason: 'held' });
  // Every layer running and over the soft cap: the least loaded.
  assert.deepEqual(p({ loads: { [L0]: 5, [L1]: 3, [L2]: 4 } }), { layer: L1, reason: 'overflow' });
  // maxLayers 1 = the old behaviour whatever the load.
  assert.equal(p({ settings: { ...ON, maxLayers: 1 }, loads: { [L0]: 999 } }).layer, L0);
  // A layer outside maxLayers is never chosen, even as a party layer.
  assert.equal(p({ settings: { ...ON, maxLayers: 2 }, party: [L2] }).layer, L0);
});

test('lease store: two processes on one shared file, one holder at a time, epoch fencing', () => {
  const dir = tmp('omw-lease-');
  let now = 1_000_000;
  const a = new LeaseStore(dir, { now: () => now }); // world process A
  const b = new LeaseStore(dir, { now: () => now }); // world process B, its own connection
  try {
    const ga = a.acquire('cell', 'Balmora', 'A', 10_000);
    assert.ok(ga.ok && ga.lease.epoch === 1);
    const gb = b.acquire('cell', 'Balmora', 'B', 10_000);
    assert.ok(!gb.ok && gb.held.owner === 'A', 'B sees A holding it, across connections');
    // A extends: same epoch.
    now += 5_000;
    const ext = a.acquire('cell', 'Balmora', 'A', 10_000);
    assert.ok(ext.ok && ext.lease.epoch === 1);
    assert.ok(b.fenced('cell', 'Balmora', 'A', 1), 'B reads A as the valid writer');
    // A stalls past expiry; B takes over at epoch 2; A's late write is fenced off.
    now += 20_000;
    assert.equal(b.holder('cell', 'Balmora'), undefined, 'expired = free');
    const take = b.acquire('cell', 'Balmora', 'B', 10_000);
    assert.ok(take.ok && take.lease.epoch === 2);
    assert.equal(a.fenced('cell', 'Balmora', 'A', 1), false, 'the stalled holder must drop its write');
    assert.equal(a.renew('cell', 'Balmora', 'A', 1, 10_000), false, 'and cannot renew what it lost');
    assert.equal(a.release('cell', 'Balmora', 'A', 1), false, 'nor release it');
    // B releases; the epoch survives the release, so the next holder is epoch 3, not 1.
    assert.ok(b.release('cell', 'Balmora', 'B', 2));
    const again = a.acquire('cell', 'Balmora', 'A', 10_000);
    assert.ok(again.ok && again.lease.epoch === 3);
    // Scopes are separate keyspaces.
    assert.ok(b.acquire('account', 'Balmora', 'B', 10_000).ok);
    assert.deepEqual(a.heldBy('cell', 'A').map((l) => l.key), ['Balmora']);
    // Sweep keeps recently expired rows (their epochs), drops ancient ones.
    now += 60_000;
    assert.equal(a.sweep(), 0);
    now += 25 * 3600_000;
    assert.equal(a.sweep(), 2);
  } finally { a.close(); b.close(); }
});

test('layer router: the account lease keeps an account in its layer; a second gateway loses the race', () => {
  const dir = tmp('omw-layer-');
  let now = 5_000_000;
  const leases = new LeaseStore(dir, { now: () => now });
  let loads: Record<string, number> = { [layerId(0)]: 2 };
  const r = new LayerRouter({ settings: ON, leases, loads: () => loads });
  try {
    assert.equal(r.place('alice'), layerId(1), 'layer 0 is at the soft cap: alice opens layer 1');
    loads = { [layerId(0)]: 0, [layerId(1)]: 1 };
    assert.equal(r.place('alice'), layerId(1), 'held: alice reconnects into layer 1 though layer 0 is empty');
    assert.equal(r.place('bob'), layerId(0), 'bob packs into layer 0');
    // The lease expires: alice is free to pack into layer 0.
    now += ON.leaseSec * 1000 + 1;
    assert.equal(r.place('alice'), layerId(0));
    // A competing placer holding bob elsewhere: the lease wins.
    const other = new LeaseStore(dir, { now: () => now });
    try {
      now += ON.leaseSec * 1000 + 1; // bob's lease from this router expires
      assert.ok(other.acquire('account', 'bob', layerId(2), 60_000).ok);
      assert.equal(r.place('bob'), layerId(2));
    } finally { other.close(); }
    assert.equal(r.isLayer(layerId(2)), true);
    assert.equal(r.isLayer(layerId(3)), false, 'beyond maxLayers');
    assert.equal(r.isLayer('party7'), false);
  } finally { leases.close(); }
});

class FakeChild extends EventEmitter {
  pid = 99;
  kill(sig: string): boolean { queueMicrotask(() => this.emit('exit', 0, sig)); return true; }
}

async function gateway(layers?: LayerRouter) {
  const worlds = new WorldSupervisor({
    settings: {
      worldsDir: tmp('omw-dir-'), gatewayPort: 8080, serverEntry: '/fake/server.mjs', nodeBin: '/fake/node',
      basePort: 43000, maxWorlds: 8, startTimeoutMs: 1000, restartBackoffMs: 1000, sharedDir: tmp('omw-shared-'),
    },
    spawner: () => new FakeChild() as unknown as ChildProcess,
    fetchStatus: async (port) => ({ playerCount: port === 43000 ? 2 : 0, connectedCount: 0, maxPlayers: 32, name: `w${port}` }),
  });
  const dir = await startDirectory({
    worlds, host: '127.0.0.1', port: 0,
    resolveAccount: (auth: string) => (auth.startsWith('Bearer ') ? auth.slice(7) : undefined),
    ...(layers ? { layers } : {}),
  });
  const create = async (account: string): Promise<{ id: string; wsPath: string }> =>
    (await fetch(`http://127.0.0.1:${dir.port}/worlds`, { method: 'POST', headers: { authorization: `Bearer ${account}` }, body: '{}' })).json() as Promise<{ id: string; wsPath: string }>;
  return { worlds, create, cleanup: async () => { await dir.close(); worlds.stopAll(); } };
}

test('gateway: without [gateway.layers] every account lands in the one world (default path unchanged)', async () => {
  const g = await gateway();
  try {
    for (const a of ['alice', 'bob', 'carol']) assert.equal((await g.create(a)).wsPath, `/w/${WORLD_ID}`);
    assert.equal(g.worlds.running, 1);
  } finally { await g.cleanup(); }
});

test('gateway: with layers on, POST /worlds routes an account to its layer and starts that world', async () => {
  const leases = new LeaseStore(tmp('omw-lease-'));
  // Loads come from the supervisor as in production: layer 0 (port 43000) reports 2 = soft cap.
  let g: Awaited<ReturnType<typeof gateway>> | undefined;
  const router = new LayerRouter({
    settings: ON, leases,
    loads: () => Object.fromEntries((g?.worlds.list() ?? []).filter((w) => w.up).map((w) => [w.id, w.playerCount])),
  });
  g = await gateway(router);
  try {
    g.worlds.ensure(WORLD_ID);
    await g.worlds.poll();
    const a = await g.create('alice');
    assert.equal(a.wsPath, `/w/${layerId(1)}`, 'layer 0 full: alice is routed to layer 1');
    assert.ok(g.worlds.get(layerId(1)), 'the gateway started the layer-1 world process');
    assert.equal(g.worlds.running, 2);
    assert.equal((await g.create('alice')).wsPath, `/w/${layerId(1)}`, 'a reconnect lands in the same layer');
  } finally { await g.cleanup(); leases.close(); }
});

// Two world processes (in-process servers) on ONE shared dir: layer 0 and layer 1. A player
// in layer 1 writes the shared presence row; the gateway's router, reading the same shared
// store, keeps that account in layer 1 even with no lease and layer 0 empty.
test('two worlds on one shared store: live presence in layer 1 keeps the account there', async (t) => {
  const sharedDir = tmp('omw-shared-');
  const opts = { requireGameData: false, port: 0, host: '127.0.0.1', sharedDir, presenceMs: 300,
    configOverride: { login: { allowHarnessAuth: true } } as never };
  const w0 = await startServer({ ...opts, dataDir: tmpDataDir(), worldId: layerId(0) });
  t.after(() => w0.close());
  const w1 = await startServer({ ...opts, dataDir: tmpDataDir(), worldId: layerId(1) });
  t.after(() => w1.close());

  const c = await TestClient.connect(w1.port);
  t.after(() => c.close());
  await c.joinAsNew('Layered', 'hunter22');
  await c.waitEvent('PlayerList');
  await new Promise((r) => setTimeout(r, 500)); // a heartbeat writes the presence row

  const social = new SocialStore(sharedDir);
  t.after(() => social.close());
  const leases = new LeaseStore(sharedDir);
  t.after(() => leases.close());
  const row = social.presentEverywhere(Date.now(), 30_000).find((p) => p.name === 'Layered');
  assert.ok(row, 'layer 1 wrote its presence to the shared store');
  assert.equal(row.world, layerId(1));
  const router = layerRouterFrom(ON, leases, social, () => ({ [layerId(0)]: 0, [layerId(1)]: 1 }));
  assert.equal(router.place(row.account), layerId(1), 'held by presence, not packed into the empty layer 0');
  assert.equal(leases.holder('account', row.account)?.owner, layerId(1));
  assert.equal(router.place('nobody'), layerId(0), 'a fresh account packs into layer 0');
});
