// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-503 slice 2 (layers, OFF by default): the world side of the account lease. A layer admits
// a session only under the account's lease, renews it on the presence beat, drops a session
// whose lease moved, and fences every character write on it. Two in-process worlds on one
// shared dir stand for two layer processes.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { LeaseStore } from '../src/persist/leasestore';
import { PlayerStore } from '../src/persist/playerstore';
import { LayerGuard } from '../src/core/layerguard';
import { layerId, releaseCrashedLayer } from '../src/gateway/layers';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const tmp = (p: string): string => tmpDir(p);
const L0 = layerId(0);
const L1 = layerId(1);

/** The doc as players.db holds it (undefined = no row). */
function docOnDisk(sharedDir: string, key: string): Record<string, unknown> | undefined {
  const db = new DatabaseSync(join(sharedDir, 'players.db'), { readOnly: true });
  try {
    const row = db.prepare('SELECT doc FROM players WHERE key = ?').get(key) as { doc: string } | undefined;
    return row ? JSON.parse(row.doc) as Record<string, unknown> : undefined;
  } finally { db.close(); }
}

test('layer guard: admit under the lease, refuse another layer\'s, renew, lose it, fence', () => {
  const dir = tmp('omw-lg-');
  let now = 1_000_000;
  const s0 = new LeaseStore(dir, { now: () => now });
  const s1 = new LeaseStore(dir, { now: () => now });
  const owners: Record<string, string> = { 'char-a': 'alice', 'char-b': 'bob' };
  const g0 = new LayerGuard({ leases: s0, layer: L0, ttlMs: 30_000, accountOfChar: (c) => owners[c], now: () => now });
  const g1 = new LayerGuard({ leases: s1, layer: L1, ttlMs: 30_000, accountOfChar: (c) => owners[c], now: () => now });
  try {
    assert.equal(g1.admit('alice'), undefined, 'a free account is admitted');
    assert.equal(g0.admit('alice'), L1, 'one layer per character: layer 0 is told where alice plays');
    assert.equal(g1.admit('alice'), undefined, 'a reconnect into the holder extends');
    assert.equal(g1.mayWrite('char-a'), true);
    assert.equal(g0.mayWrite('char-a'), false, 'a layer that never admitted alice cannot write her while layer 1 holds her');
    assert.equal(g0.mayWrite('char-b'), true, 'an account nobody holds is writable (an offline edit)');
    // The beat renews well before expiry, so nobody can take the lease while alice is here.
    now += 11_000;
    assert.deepEqual(g1.renew(['alice']), []);
    now += 25_000; // past the original expiry, but renewed at +11 s
    assert.equal(g0.admit('alice'), L1, 'still held: renewed on the beat');
    // Layer 1 stalls (no beat) past expiry; layer 0 takes alice over at the next epoch.
    now += 40_000;
    assert.equal(g0.admit('alice'), undefined, 'expired: layer 0 takes over');
    assert.equal(g1.mayWrite('char-a'), false, 'the stalled layer is fenced at once, before its beat runs');
    assert.deepEqual(g1.renew(['alice']), ['alice'], 'and its beat reports the loss (the session goes)');
    assert.equal(g1.heldAccounts().length, 0);
    assert.equal(g0.mayWrite('char-a'), true);
    // An expired lease nobody took still writes for its holder (a missed renewal is no loss).
    now += 60_000;
    assert.equal(g0.mayWrite('char-a'), true, 'expired but untaken: the epoch proves nobody else wrote');
    // Offline: once the lease is no longer this layer's, the entry goes.
    assert.ok(s1.acquire('account', 'alice', L1, 30_000).ok);
    assert.deepEqual(g0.renew([]), []);
    assert.deepEqual(g0.heldAccounts(), [], 'forgotten once another layer holds it');
  } finally { s0.close(); s1.close(); }
});

test('gateway: a crashed layer\'s account leases are released at once, epochs kept', () => {
  const dir = tmp('omw-lg-');
  const s = new LeaseStore(dir);
  try {
    const a = s.acquire('account', 'alice', L1, 60_000);
    assert.ok(a.ok);
    assert.ok(s.acquire('account', 'bob', L0, 60_000).ok);
    assert.equal(releaseCrashedLayer(s, L1), 1, 'only the crashed layer\'s');
    assert.equal(s.holder('account', 'alice'), undefined, 'alice is free to be placed elsewhere');
    assert.equal(s.holder('account', 'bob')?.owner, L0, 'bob in layer 0 is untouched');
    const again = s.acquire('account', 'alice', L0, 60_000);
    assert.ok(again.ok && again.lease.epoch === a.lease.epoch + 1, 'the epoch moved on: a revenant layer 1 would be fenced');
  } finally { s.close(); }
});

test('player store: a fenced write is dropped (and re-read later), a store error keeps it dirty', async () => {
  const dir = tmp('omw-lg-');
  const ps = new PlayerStore(dir, L1);
  let verdict: boolean | 'throw' = true;
  try {
    ps.update('c1', (d) => { d.kills = { a: 1 }; }, 'now');
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(docOnDisk(dir, 'c1')?.kills, { a: 1 }, 'no fence: written as always');
    ps.setWriteFence(() => { if (verdict === 'throw') throw new Error('SQLITE_BUSY'); return verdict; });
    verdict = 'throw';
    ps.update('c1', (d) => { d.kills = { a: 2 }; }, 'now');
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(docOnDisk(dir, 'c1')?.kills, { a: 1 }, 'a fence that could not be read writes nothing...');
    assert.equal(ps.unsaved('c1'), true, '...and keeps the change for the next flush');
    verdict = true;
    ps.commitKeys(['c1']);
    assert.deepEqual(docOnDisk(dir, 'c1')?.kills, { a: 2 }, 'which lands once the fence answers');
    verdict = false;
    ps.update('c1', (d) => { d.kills = { a: 3 }; }, 'now');
    await new Promise((r) => setImmediate(r));
    assert.deepEqual(docOnDisk(dir, 'c1')?.kills, { a: 2 }, 'fenced: another layer owns this character');
    assert.equal(ps.unsaved('c1'), false, 'the stale copy is dropped, not retried');
    assert.equal(ps.getCached('c1'), undefined, 'and forgotten, so the next read is the owner\'s doc');
  } finally { await ps.close(); }
});

const worldOpts = (sharedDir: string, layers?: object) => ({
  requireGameData: false, port: 0, host: '127.0.0.1', sharedDir, presenceMs: 300,
  configOverride: { login: { allowHarnessAuth: true }, ...(layers ? { gateway: { layers } } : {}) } as never,
});

test('default path (no [gateway.layers]): no lease store, no guard, writes as before', async (t) => {
  const sharedDir = tmp('omw-shared-');
  const w = await startServer({ ...worldOpts(sharedDir), dataDir: tmpDataDir(), worldId: L0 });
  t.after(() => w.close());
  assert.equal(w.config.gateway.layers?.enabled, false);
  assert.equal(w.layerGuard, undefined);
  const c = await TestClient.connect(w.port);
  t.after(() => c.close());
  await c.joinAsNew('Plain', 'hunter22');
  await c.waitEvent('PlayerList');
  const charId = w.roster.inWorld().find((p) => p.name === 'Plain')!.charId;
  w.playerStore.update(charId, (d) => { d.kills = { mudcrab: 1 }; }, 'now');
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(docOnDisk(sharedDir, charId)?.kills, { mudcrab: 1 });
  assert.equal(existsSync(join(sharedDir, 'leases.db')), false, 'nothing about layers touches the store');
});

test('two layers on one shared store: refuse the other layer, fence and drop a session that lost its lease', async (t) => {
  const sharedDir = tmp('omw-shared-');
  const layers = { enabled: true, maxLayers: 2, leaseSec: 10 };
  const w0 = await startServer({ ...worldOpts(sharedDir, layers), dataDir: tmpDataDir(), worldId: L0 });
  t.after(() => w0.close());
  const w1 = await startServer({ ...worldOpts(sharedDir, layers), dataDir: tmpDataDir(), worldId: L1 });
  t.after(() => w1.close());
  assert.ok(w1.layerGuard, 'layers on: the world guards its leases');

  const in1 = await TestClient.connect(w1.port);
  t.after(() => in1.close());
  await in1.joinAsNew('Layered', 'hunter22');
  await in1.waitEvent('PlayerList');
  const p = w1.roster.inWorld().find((x) => x.name === 'Layered')!;
  const leases = new LeaseStore(sharedDir);
  t.after(() => leases.close());
  const held = leases.holder('account', p.accountKey);
  assert.equal(held?.owner, L1, 'admitting the session took the account lease for layer 1');

  // The same character dialled into layer 0 (a stale tab, a hand-typed /w/ path): not admitted
  // there; told to redial the layer it plays in (slice 3). Layer 1's session is untouched.
  const in0 = await TestClient.connect(w0.port);
  t.after(() => in0.close());
  in0.hello();
  await in0.waitJson('SessionHelloOk');
  in0.login('Layered', 'hunter22');
  const sent = await in0.waitJson('SessionRedirect');
  assert.equal(sent['wsPath'], `/w/${L1}`);
  await in0.waitDisconnect('REDIRECT');
  assert.equal(w0.roster.inWorld().some((x) => x.name === 'Layered'), false, 'never reached layer 0\'s roster');
  assert.ok(!in1.isClosed);
  // A holder this gateway does not route (maxLayers lowered under it) can only be refused.
  assert.ok(leases.acquire('account', 'stranded', layerId(5), 60_000).ok);
  const in0b = await TestClient.connect(w0.port);
  t.after(() => in0b.close());
  in0b.hello();
  await in0b.waitJson('SessionHelloOk');
  in0b.register('Stranded', 'hunter22');
  const refused = await in0b.waitDisconnect('SUPERSEDED');
  srcMatch(String(refused['detail']), new RegExp(layerId(5)));

  // A write in the holding layer lands.
  w1.playerStore.update(p.charId, (d) => { d.kills = { mudcrab: 1 }; }, 'now');
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(docOnDisk(sharedDir, p.charId)?.kills, { mudcrab: 1 });

  // Layer 1 "stalls": its lease is taken over by layer 0 at the next epoch (as after an expiry).
  assert.ok(leases.release('account', p.accountKey, L1, held!.epoch));
  const take = leases.acquire('account', p.accountKey, L0, 10_000);
  assert.ok(take.ok && take.lease.epoch === held!.epoch + 1);
  // Its next character write is fenced: the doc on disk keeps what was there.
  w1.playerStore.update(p.charId, (d) => { d.kills = { mudcrab: 99 }; }, 'now');
  await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(docOnDisk(sharedDir, p.charId)?.kills, { mudcrab: 1 }, 'the layer that lost the lease wrote nothing');
  // ...and its presence beat drops the session (a renewal is due a third of leaseSec in).
  const gone = await in1.waitDisconnect('SUPERSEDED', 8_000);
  srcMatch(String(gone['detail']), /another layer/);
});

// Slice 3: THE HANDOFF. Layer 1 hands a player to layer 0: what the world applied is written
// first (nothing lost), the lease moves (layer 1 is fenced from then on), the client is told
// where to redial, and layer 0 admits it as the lease's holder.
test('layer handoff: flush, move the lease, redirect; the target admits the character', async (t) => {
  const sharedDir = tmp('omw-shared-');
  const layers = { enabled: true, maxLayers: 2, leaseSec: 30 };
  const w0 = await startServer({ ...worldOpts(sharedDir, layers), dataDir: tmpDataDir(), worldId: L0 });
  t.after(() => w0.close());
  const w1 = await startServer({ ...worldOpts(sharedDir, layers), dataDir: tmpDataDir(), worldId: L1 });
  t.after(() => w1.close());
  const leases = new LeaseStore(sharedDir);
  t.after(() => leases.close());

  const c = await TestClient.connect(w1.port);
  t.after(() => c.close());
  await c.joinAsNew('Mover', 'hunter22');
  await c.waitEvent('PlayerList');
  const p = w1.roster.inWorld().find((x) => x.name === 'Mover')!;
  const before = leases.holder('account', p.accountKey)!;
  assert.equal(before.owner, L1);
  // A finished character, as a real one is (the test host's auto-created slot is unflagged, and
  // layer 0 would otherwise judge it still in creation and withhold its writes).
  w1.accounts.completeCharacter((await w1.accounts.get('Mover'))!, p.charId);
  await w1.accounts.flush();
  // A change the world applied but has not written yet (left to the 45 s sweep).
  w1.playerStore.update(p.charId, (d) => { d.kills = { mudcrab: 7 }; }, 'sweep');
  assert.equal(w1.layerHandoff(p.accountKey, L1), false, 'not to itself');
  assert.equal(w1.layerHandoff(p.accountKey, layerId(4)), false, 'not to a layer the gateway does not route');
  assert.equal(w1.layerHandoff('nobody', L0), false, 'not for someone who is not here');

  assert.equal(w1.layerHandoff(p.accountKey, L0), true);
  const r = await c.waitJson('SessionRedirect');
  assert.equal(r['wsPath'], `/w/${L0}`);
  await c.waitDisconnect('REDIRECT');
  assert.deepEqual(docOnDisk(sharedDir, p.charId)?.kills, { mudcrab: 7 }, 'the unwritten change was flushed before the move');
  const after = leases.holder('account', p.accountKey)!;
  assert.equal(after.owner, L0, 'the lease is the target\'s');
  assert.equal(after.epoch, before.epoch + 1, 'at the next epoch: layer 1 is fenced');
  assert.equal(w1.resume.size(), 0, 'a redirect parks no resume ticket in the old layer');
  w1.playerStore.update(p.charId, (d) => { d.kills = { mudcrab: 0 }; }, 'now');
  await new Promise((res) => setTimeout(res, 50));
  assert.deepEqual(docOnDisk(sharedDir, p.charId)?.kills, { mudcrab: 7 }, 'a late write from the old layer is fenced');

  // The client follows the redirect: layer 0 admits it as the holder (an extension, same epoch).
  const c0 = await TestClient.connect(w0.port);
  t.after(() => c0.close());
  await c0.joinExisting('Mover', 'hunter22');
  await c0.waitEvent('PlayerList');
  assert.ok(w0.roster.inWorld().some((x) => x.name === 'Mover'));
  assert.equal(leases.holder('account', p.accountKey)?.epoch, after.epoch);
  w0.playerStore.update(p.charId, (d) => { d.kills = { mudcrab: 8 }; }, 'now');
  await new Promise((res) => setTimeout(res, 50));
  assert.deepEqual(docOnDisk(sharedDir, p.charId)?.kills, { mudcrab: 8 }, 'the new layer writes the character');
});

test('layer handoff is a no-op with layers off (the default)', async (t) => {
  const sharedDir = tmp('omw-shared-');
  const w = await startServer({ ...worldOpts(sharedDir), dataDir: tmpDataDir(), worldId: L0 });
  t.after(() => w.close());
  const c = await TestClient.connect(w.port);
  t.after(() => c.close());
  await c.joinAsNew('Stay', 'hunter22');
  await c.waitEvent('PlayerList');
  assert.equal(w.layerHandoff('stay', L1), false);
  assert.equal(w.layerDrain(L1), 0);
  assert.ok(!c.isClosed);
});
