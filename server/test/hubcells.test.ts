// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-503 slice 7 (layers, OFF by default): hub overflow copies with cell leases. A hub cell is
// one doc shared by every layer: the holder of its 'cell' lease writes it (fenced, published to
// <shared>/leases.db), any other layer serves a read-mostly copy that writes nothing and refuses
// a human's value moves. The gateway skips a layer whose copy of the newcomer's hub cell is full.
// Two in-process stores/worlds on one temp shared dir stand for two layer processes.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { LeaseStore } from '../src/persist/leasestore';
import { CellStore } from '../src/persist/cellstore';
import { HubCellGuard } from '../src/core/hubcells';
import { LAYER_DEFAULTS, LayerRouter, layerId, parseLayerSettings, placeLayer } from '../src/gateway/layers';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const tmp = (p: string): string => tmpDir(p);
const L0 = layerId(0);
const L1 = layerId(1);
const HUB = '-3,-2';

/** A world's own row for a cell (undefined = never written by that world). */
function ownRow(dataDir: string, cellKey: string): Record<string, unknown> | undefined {
  const db = new DatabaseSync(join(dataDir, 'world', 'world.db'), { readOnly: true });
  try {
    const r = db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(cellKey) as { doc: string } | undefined;
    return r ? JSON.parse(r.doc) as Record<string, unknown> : undefined;
  } finally { db.close(); }
}

test('settings: hub overflow is off by default and validated', () => {
  assert.deepEqual(parseLayerSettings(undefined).hubCells, []);
  assert.equal(LAYER_DEFAULTS.hubSoftCap, 40);
  const s = parseLayerSettings({ enabled: true, hubCells: [' -3,-2 ', 'Vivec, Foreign Quarter Plaza', '-3,-2'], hubSoftCap: 5 });
  assert.deepEqual(s.hubCells, ['-3,-2', 'vivec, foreign quarter plaza'], 'trimmed, lower case, deduplicated');
  assert.equal(s.hubSoftCap, 5);
  assert.throws(() => parseLayerSettings({ hubCells: 'balmora' }), /hubCells/);
  assert.throws(() => parseLayerSettings({ hubCells: [''] }), /hubCells/);
  assert.throws(() => parseLayerSettings({ hubSoftCap: 0 }), /hubSoftCap/);
});

test('cell lease: one origin writes and publishes, the other layer is a copy; fencing after a stall', () => {
  const dir = tmp('omw-hub-');
  let now = 1_000_000;
  const s0 = new LeaseStore(dir, { now: () => now });
  const s1 = new LeaseStore(dir, { now: () => now });
  const g0 = new HubCellGuard({ leases: s0, layer: L0, hubCells: [HUB], ttlMs: 30_000, now: () => now });
  const g1 = new HubCellGuard({ leases: s1, layer: L1, hubCells: [HUB], ttlMs: 30_000, now: () => now });
  try {
    // Not a hub: every layer's own, as before.
    assert.equal(g1.load('0,0', '{"own":1}'), '{"own":1}');
    assert.equal(g1.mayWrite('0,0'), true);
    assert.equal(g1.isCopy('0,0'), false);

    assert.equal(g0.load(HUB, '{"l0":1}'), '{"l0":1}', 'no shared doc yet: the first origin starts from its own row');
    assert.equal(g0.roleOf(HUB), 'origin');
    g0.wrote(HUB, () => '{"v":1}');
    assert.equal(s1.sharedCell(HUB)?.doc, '{"v":1}', 'the origin publishes');
    assert.equal(g1.load(HUB, '{"l1-stale":1}'), '{"v":1}', 'the copy loads the shared doc, not its own row');
    assert.equal(g1.isCopy(HUB), true);
    assert.equal(g1.mayWrite(HUB), false);
    g1.wrote(HUB, () => { throw new Error('a copy never serialises'); });
    assert.equal(g0.isCopy('-3,-2'.toUpperCase()), false, 'keys compare case-insensitively');

    // The beat renews well before expiry; the load report reaches the gateway's reader.
    now += 11_000;
    assert.deepEqual(g0.beat([HUB, HUB, '0,0', undefined]), []);
    g1.beat([HUB]);
    assert.deepEqual(s0.hubLoads(30_000), { [L0]: { [HUB]: 2 }, [L1]: { [HUB]: 1 } });
    now += 25_000;
    assert.equal(s1.holder('cell', HUB)?.owner, L0, 'still held: renewed on the beat');

    // Layer 0 stalls past expiry. Layer 1's copy cannot promote in place; it reloads the cell.
    now += 40_000;
    g1.evicted(HUB);
    assert.equal(g1.load(HUB, undefined), '{"v":1}', 'the new origin starts from the shared doc');
    assert.equal(g1.roleOf(HUB), 'origin');
    g1.wrote(HUB, () => '{"v":2}');
    g0.wrote(HUB, () => '{"v":"stale"}');
    assert.equal(s0.sharedCell(HUB)?.doc, '{"v":2}', 'the stalled origin is fenced in the publish transaction');
    assert.equal(g0.roleOf(HUB), 'copy', 'and writes nothing more');
    assert.deepEqual(g0.beat([]), [], 'no longer an origin: nothing to renew');

    // An origin hands the lease back when the cell leaves its cache.
    g1.evicted(HUB);
    assert.equal(s0.holder('cell', HUB), undefined);
    g0.evicted(HUB);
    assert.equal(g0.load(HUB, undefined), '{"v":2}');
    assert.equal(g0.roleOf(HUB), 'origin', 'free again: the next loader is the origin');
    assert.ok((s0.holder('cell', HUB)?.epoch ?? 0) >= 3, 'every change of holder moved the epoch');
  } finally { s0.close(); s1.close(); }
});

test('CellStore with the gate: the copy never writes, and reloads the origin\'s state', async () => {
  const shared = tmp('omw-hub-');
  const d0 = tmpDataDir();
  const d1 = tmpDataDir();
  const s0 = new LeaseStore(shared);
  const s1 = new LeaseStore(shared);
  const c0 = new CellStore(d0, true);
  const c1 = new CellStore(d1, true);
  const g0 = new HubCellGuard({ leases: s0, layer: L0, hubCells: [HUB], ttlMs: 60_000 });
  const g1 = new HubCellGuard({ leases: s1, layer: L1, hubCells: [HUB], ttlMs: 60_000 });
  c0.setCellGate(g0);
  c1.setCellGate(g1);
  try {
    const o = await c0.get(HUB);
    o.doors['c:1:0'] = true;
    o.containers['c:2:0'] = { items: [{ id: 'iron_dagger', n: 1 }], stateSeq: 1 };
    (o.taken ??= {})['c:3:0'] = ['char-a'];
    c0.markDirty(HUB);
    await c0.flushAll();
    assert.deepEqual(ownRow(d0, HUB)?.['doors'], { 'c:1:0': true }, 'the origin writes its own row as before');
    const pub = JSON.parse(s1.sharedCell(HUB)!.doc) as { doors: unknown; taken: unknown };
    assert.deepEqual([pub.doors, pub.taken], [{ 'c:1:0': true }, { 'c:3:0': ['char-a'] }], 'and publishes the full doc, pickups included');

    const cp = await c1.get(HUB);
    assert.equal(g1.isCopy(HUB), true);
    assert.deepEqual(cp.containers['c:2:0']?.items, [{ id: 'iron_dagger', n: 1 }], 'the copy shows the origin\'s chest');
    assert.deepEqual(cp.taken, { 'c:3:0': ['char-a'] });
    // What happens in the copy (a death, a door) lives in memory only.
    cp.doors['c:1:0'] = false;
    cp.actorDeaths = { 'c:9:0': { deathNo: 1, atH: 1 } };
    c1.markDirty(HUB);
    await c1.flushAll();
    assert.equal(ownRow(d1, HUB), undefined, 'the copy writes nothing to its own world.db');
    assert.deepEqual((JSON.parse(s0.sharedCell(HUB)!.doc) as { doors: unknown }).doors, { 'c:1:0': true }, 'nor to the shared doc');
    assert.equal(c1.evictClean(HUB), true, 'a discarded copy write leaves the cell clean, so it can unload');
    const again = await c1.get(HUB);
    assert.deepEqual([again.doors, again.actorDeaths], [{ 'c:1:0': true }, undefined], 'reloaded: the origin\'s state again');

    // A non-hub cell in the copy layer is that layer's own, written as before.
    const plain = await c1.get('0,0');
    plain.doors['c:5:0'] = true;
    c1.markDirty('0,0');
    await c1.flushAll();
    assert.deepEqual(ownRow(d1, '0,0')?.['doors'], { 'c:5:0': true });
    assert.equal(s1.sharedCell('0,0'), undefined, 'and never shared');

    // The origin unloads the hub cell: the lease is free for the next loader.
    assert.equal(c0.evictClean(HUB), true);
    assert.equal(s1.holder('cell', HUB), undefined);
  } finally { await c0.close(); await c1.close(); s0.close(); s1.close(); }
});

test('a failed publish is never lost to an eviction or a restart: the lease is kept and the newer own row wins', async () => {
  const shared = tmp('omw-hub-');
  const d0 = tmpDataDir();
  const d1 = tmpDataDir();
  const s0 = new LeaseStore(shared);
  const s1 = new LeaseStore(shared);
  let busy = false;
  const publish = s0.publishCell.bind(s0);
  s0.publishCell = (k, o, e, doc) => { if (busy) throw new Error('database is locked (SQLITE_BUSY)'); return publish(k, o, e, doc); };
  const c0 = new CellStore(d0, true);
  const c1 = new CellStore(d1, true);
  let g0 = new HubCellGuard({ leases: s0, layer: L0, hubCells: [HUB], ttlMs: 60_000 });
  const g1 = new HubCellGuard({ leases: s1, layer: L1, hubCells: [HUB], ttlMs: 60_000 });
  c0.setCellGate(g0);
  c1.setCellGate(g1);
  const chest = (doc: { containers: Record<string, { items: unknown }> }) => doc.containers['c:2:0']?.items;
  const sharedChest = () => chest(JSON.parse(s1.sharedCell(HUB)!.doc) as never);
  try {
    const o = await c0.get(HUB);
    o.containers['c:2:0'] = { items: [{ id: 'iron_dagger', n: 1 }], stateSeq: 1 };
    c0.markDirty(HUB);
    await c0.flushAll();
    assert.deepEqual(sharedChest(), [{ id: 'iron_dagger', n: 1 }]);

    // A player takes the dagger; the own row is written, the publish hits SQLITE_BUSY.
    busy = true;
    o.containers['c:2:0'] = { items: [], stateSeq: 2 };
    c0.markDirty(HUB);
    await c0.flushAll();
    assert.deepEqual(chest(ownRow(d0, HUB) as never), [], 'the own row has the take');
    assert.deepEqual(sharedChest(), [{ id: 'iron_dagger', n: 1 }], 'the shared doc does not');
    // The clean cell unloads before the beat retried: the lease is KEPT, not handed on.
    assert.equal(c0.evictClean(HUB), true);
    assert.deepEqual(g0.parkedCells(), [HUB]);
    assert.equal(s1.holder('cell', HUB)?.owner, L0, 'still held by the layer with the unwritten doc');
    const other = await c1.get(HUB);
    assert.equal(g1.roleOf(HUB), 'copy', 'the next loader is a copy (refuses value moves), not the origin of a stale doc');
    assert.equal(c1.evictClean(HUB), true);
    void other;

    // The same layer reloads it: its own row (stamped at the lease epoch) beats the older shared doc.
    const back = await c0.get(HUB);
    assert.deepEqual(chest(back), [], 'reloaded: the take is still there, no dagger back in the chest');
    assert.deepEqual(g0.parkedCells(), [], 'origin again');
    busy = false;
    g0.beat([]);
    assert.deepEqual(sharedChest(), [], 'the beat published it');

    // Parked, then the beat lands the publish and releases.
    busy = true;
    back.containers['c:2:0'] = { items: [{ id: 'ash_yam', n: 1 }], stateSeq: 3 };
    c0.markDirty(HUB);
    await c0.flushAll();
    assert.equal(c0.evictClean(HUB), true);
    assert.deepEqual(g0.parkedCells(), [HUB]);
    busy = false;
    g0.beat([]);
    assert.deepEqual(g0.parkedCells(), []);
    assert.equal(s1.holder('cell', HUB), undefined, 'published, then released');
    assert.deepEqual(sharedChest(), [{ id: 'ash_yam', n: 1 }]);
    const next = await c1.get(HUB);
    assert.equal(g1.roleOf(HUB), 'origin');
    assert.deepEqual(chest(next), [{ id: 'ash_yam', n: 1 }], 'the next origin sees the latest state');
    next.containers['c:2:0'] = { items: [], stateSeq: 4 };
    c1.markDirty(HUB);
    await c1.flushAll();
    assert.equal(c1.evictClean(HUB), true);

    // Shutdown with the publish failing: the lease is left to expire, and the layer restarting
    // within the TTL picks its newer own row back up.
    const again = await c0.get(HUB);
    assert.deepEqual(chest(again), [], 'layer 0 loads layer 1\'s newer shared doc over its own older row');
    busy = true;
    again.containers['c:2:0'] = { items: [{ id: 'gold_001', n: 5 }], stateSeq: 5 };
    c0.markDirty(HUB);
    await c0.flushAll();
    g0.close();
    assert.equal(s1.holder('cell', HUB)?.owner, L0, 'not released with the shared doc behind');
    busy = false;
    g0 = new HubCellGuard({ leases: s0, layer: L0, hubCells: [HUB], ttlMs: 60_000 });
    c0.setCellGate(g0);
    assert.equal(c0.evictClean(HUB), true);
    assert.deepEqual(chest(await c0.get(HUB)), [{ id: 'gold_001', n: 5 }], 'restarted: its own newer row');
    assert.deepEqual(sharedChest(), [{ id: 'gold_001', n: 5 }], 'and published at load');
  } finally { await c0.close(); await c1.close(); s0.close(); s1.close(); }
});

test('default path: a CellStore without the gate is untouched by any shared row', async () => {
  const shared = tmp('omw-hub-');
  const s = new LeaseStore(shared);
  const g = new HubCellGuard({ leases: s, layer: L0, hubCells: [HUB], ttlMs: 60_000 });
  const d0 = tmpDataDir();
  const gated = new CellStore(d0, true);
  gated.setCellGate(g);
  const d1 = tmpDataDir();
  const plain = new CellStore(d1, true);
  try {
    const o = await gated.get(HUB);
    o.doors['c:1:0'] = true;
    gated.markDirty(HUB);
    await gated.flushAll();
    const mine = await plain.get(HUB);
    assert.deepEqual(mine.doors, {}, 'no gate: its own (empty) doc, as before');
    mine.doors['c:7:0'] = true;
    plain.markDirty(HUB);
    await plain.flushAll();
    assert.deepEqual(ownRow(d1, HUB)?.['doors'], { 'c:7:0': true });
    assert.deepEqual((JSON.parse(s.sharedCell(HUB)!.doc) as { doors: unknown }).doors, { 'c:1:0': true }, 'and publishes nothing');
  } finally { await gated.close(); await plain.close(); s.close(); }
});

test('placement: a newcomer in a full hub cell goes to the layer serving its overflow copy', () => {
  const settings = { ...LAYER_DEFAULTS, enabled: true, maxLayers: 3, softCap: 100, hardCap: 120, hubCells: [HUB], hubSoftCap: 2 };
  const base = { party: [], friends: [], settings };
  assert.deepEqual(placeLayer({ ...base, loads: { [L0]: 10 } }), { layer: L0, reason: 'pack' }, 'not in a hub: packed as before');
  assert.deepEqual(placeLayer({ ...base, loads: { [L0]: 10 }, hub: { [L0]: 1 } }), { layer: L0, reason: 'pack' }, 'room in the hub');
  assert.deepEqual(placeLayer({ ...base, loads: { [L0]: 10 }, hub: { [L0]: 2 } }), { layer: L1, reason: 'hub' }, 'hub full: open the next layer');
  assert.deepEqual(placeLayer({ ...base, loads: { [L0]: 10, [L1]: 3 }, hub: { [L0]: 2, [L1]: 0 } }), { layer: L1, reason: 'hub' }, 'or the running one with room');
  assert.deepEqual(placeLayer({ ...base, loads: { [L0]: 10 }, hub: { [L0]: 2 }, held: L0 }), { layer: L0, reason: 'held' }, 'a held account goes back, full or not');
  assert.deepEqual(placeLayer({ ...base, party: [L0], loads: { [L0]: 10 }, hub: { [L0]: 9 } }), { layer: L0, reason: 'party' }, 'the party still comes first');
  const two = { ...settings, maxLayers: 2 };
  assert.deepEqual(placeLayer({ ...base, settings: two, loads: { [L0]: 10, [L1]: 3 }, hub: { [L0]: 2, [L1]: 2 } }).reason, 'overflow', 'every copy full: least loaded');
});

test('router: reads the character\'s cell and each layer\'s hub counts from leases.db', () => {
  const dir = tmp('omw-hub-');
  let now = 5_000_000;
  const leases = new LeaseStore(dir, { now: () => now });
  try {
    const settings = { ...LAYER_DEFAULTS, enabled: true, maxLayers: 2, hubCells: [HUB], hubSoftCap: 1 };
    const cells: Record<string, string> = { alice: '-3,-2', bob: '0,0' };
    const router = new LayerRouter({ settings, leases, loads: () => ({ [L0]: 5 }),
      startCell: (a) => cells[a], hubLoads: () => leases.hubLoads(30_000) });
    leases.reportHubLoad(L0, { [HUB]: 1 });
    assert.equal(router.place('alice'), L1, 'alice stands in the full hub: overflow copy');
    assert.equal(router.place('bob'), L0, 'bob stands elsewhere: packed');
    now += 31_000;
    assert.equal(router.place('carol'), L0, 'no cell known: packed');
    const off = new LayerRouter({ settings: { ...settings, hubCells: [] }, leases, loads: () => ({ [L0]: 5 }),
      startCell: () => { throw new Error('never read with hub overflow off'); }, hubLoads: () => ({ [L0]: { [HUB]: 9 } }) });
    assert.equal(off.place('dave'), L0);
  } finally { leases.close(); }
});

const CELL = 'Hubtown';
const REF = { __refnum: { index: 4242, contentFile: 0 } };
const worldOpts = (sharedDir: string, dataDir: string, layers: object) => ({
  requireGameData: false, port: 0, host: '127.0.0.1', sharedDir, dataDir, presenceMs: 300,
  configOverride: { login: { allowHarnessAuth: true }, gateway: { layers } } as never,
});

test('two layers: the copy layer refuses value moves in the hub cell, not elsewhere; the origin trades', async (t) => {
  const sharedDir = tmp('omw-shared-');
  const layers = { enabled: true, maxLayers: 2, leaseSec: 10, hubCells: [CELL] };
  const d0 = tmpDataDir();
  const d1 = tmpDataDir();
  for (const d of [d0, d1]) {
    writeFileSync(join(d, 'content-table.json'), JSON.stringify({ stashes: [`${CELL.toLowerCase()}|C:4242:0`, 'elsewhere|C:4242:0'] }));
  }
  const w0 = await startServer({ ...worldOpts(sharedDir, d0, layers), worldId: L0 });
  t.after(() => w0.close());
  const w1 = await startServer({ ...worldOpts(sharedDir, d1, layers), worldId: L1 });
  t.after(() => w1.close());
  assert.ok(w0.hubGuard && w1.hubGuard, 'layers on with hubCells: each world guards its hub cells');

  const enter = async (w: typeof w0, name: string, cell: string): Promise<TestClient> => {
    const c = await TestClient.connect(w.port);
    t.after(() => c.close());
    await c.joinAsNew(name, 'hunter22');
    await c.waitEvent('PlayerList');
    c.sendCellChange(cell, 0, 0, 0);
    await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === cell);
    c.inbox.events.length = 0;
    c.sendEvent('ContainerOpen', { ref: REF, cellKey: cell, contents: [] });
    await c.waitEvent('ContainerState');
    return c;
  };
  const op = async (c: TestClient, cell: string, opId: number, o: 'put' | 'take', itemId: string) => {
    c.inbox.events.length = 0;
    c.sendEvent('ContainerOpRequest', { ref: REF, cellKey: cell, opId, op: o, itemId, n: 1 });
    return (await c.waitEvent('ContainerOpResult')).value as { ok: boolean; reason?: string };
  };

  const a = await enter(w0, 'Origin', CELL);
  assert.equal(w0.hubGuard!.roleOf(CELL), 'origin');
  assert.equal((await op(a, CELL, 1, 'put', 'iron_dagger')).ok, true, 'the origin layer trades in the hub');

  const b = await enter(w1, 'Overflow', CELL);
  assert.equal(w1.hubGuard!.roleOf(CELL), 'copy', 'layer 1 serves an overflow copy');
  const put = await op(b, CELL, 2, 'put', 'ash_yam');
  assert.deepEqual([put.ok, put.reason], [false, 'hub_copy'], 'a put in the copy is refused');
  b.inbox.events.length = 0;
  b.sendEvent('ObjectTakeRequest', { ref: { __refnum: { index: 77, contentFile: 0 } }, cellKey: CELL, opId: 3 });
  const took = (await b.waitEvent('ObjectTakeResult')).value as { ok: boolean; reason?: string };
  assert.deepEqual([took.ok, took.reason], [false, 'hub_copy'], 'a pickup in the copy is refused');

  // NEGATIVE CONTROL: the same player in a cell that is not a hub trades as before.
  b.sendCellChange('Elsewhere', 0, 0, 0);
  await b.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === 'Elsewhere');
  b.inbox.events.length = 0;
  b.sendEvent('ContainerOpen', { ref: REF, cellKey: 'Elsewhere', contents: [] });
  await b.waitEvent('ContainerState');
  assert.equal((await op(b, 'Elsewhere', 4, 'put', 'ash_yam')).ok, true);

  await w0.flush();
  await w1.flush();
  assert.equal(ownRow(d1, CELL.toLowerCase()) ?? ownRow(d1, CELL), undefined, 'the copy layer never wrote the hub cell');
  const leases = new LeaseStore(sharedDir);
  t.after(() => leases.close());
  assert.equal(leases.holder('cell', CELL.toLowerCase())?.owner, L0);
  srcMatch(leases.sharedCell(CELL.toLowerCase())!.doc, /iron_dagger/, 'the origin\'s put is in the shared doc');
});

test('default path (layers on, no hubCells): no hub guard, no cell gate', async (t) => {
  const sharedDir = tmp('omw-shared-');
  const w = await startServer({ ...worldOpts(sharedDir, tmpDataDir(), { enabled: true, maxLayers: 2 }), worldId: L0 });
  t.after(() => w.close());
  assert.ok(w.layerGuard);
  assert.equal(w.hubGuard, undefined);
  assert.equal(w.world.cellCopy, undefined);
});
