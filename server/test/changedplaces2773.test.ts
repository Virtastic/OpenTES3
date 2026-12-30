// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2773: a thing just picked up and an equal one laid down before the next pack changed places: the new sword lay there
// worn, or the one kept took over the wear, the charge or the soul of the one that was gone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, type RunningServer } from '../src/server';
import type { CellStore } from '../src/persist/cellstore';
import { noteReportedEarly, takeSent } from '../src/core/takesinflight';
import { TestClient, tmpDataDir } from './helpers';

const PEER_PASS = 'peer-secret-1';
const GEM = 'misc_soulgem_common';
const SWORD = 'iron_longsword';
const CHEST = { __refnum: { index: 301, contentFile: 0 } };
const CRATE_REF = { __refnum: { index: 77, contentFile: 0 } };
type St = { n?: number; condition?: number; charge?: number; soul?: string };
type T = { after(fn: () => unknown): void };

const boot = (dataDir: string): Promise<RunningServer> => startServer({
  requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
  configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16, probationHours: 0 } },
});

async function enter(server: RunningServer, t: T, name: string): Promise<TestClient> {
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  c.playerId = (await c.joinAsNew(name)).playerId;
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  let seq = 0;
  c.sendInput({ move: 1 }, ++seq);
  const timer = setInterval(() => c.sendInput({ move: 1 }, ++seq), 100);
  t.after(() => clearInterval(timer));
  return c;
}

const cellOf = (server: RunningServer) => (server.world as unknown as { cells: CellStore }).cells.getCached('0,0')!;

/** Bea owns one `id` in the state `own` and picks up another, as new; her page has said so by id and count. */
async function two(t: T, id: string, own: St) {
  const server = await boot(tmpDataDir());
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  const bea = await enter(server, t, 'Bea'), p = server.roster.get(bea.playerId)!;
  bea.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }, { id, n: 1 }] });
  await bea.waitUntil(() => p.invDeclared === true, 'declared');
  peer.sendEvent('AvatarItemStatesBatch', { entries: [{ id: bea.playerId, itemStates: { [id]: [{ n: 1, ...own }] } }] });
  await bea.waitEvent('SelfItemStates');
  bea.sendEvent('ObjectTakeRequest', { opId: 1, ref: CRATE_REF as never, cellKey: '0,0', itemId: id, n: 1 });
  const r = (await bea.waitEvent('ObjectTakeResult', (v) => (v as { opId?: number }).opId === 1)).value as { ok: boolean; reason?: string };
  assert.equal(r.ok, true, `the take was refused: ${r.reason}`);
  bea.sendEvent('PlayerItemAcquired', { id, n: 1 });
  await bea.waitUntil(() => p.itemsReported === 1, 'reported');
  const drop = async (state: St) => {
    bea.sendEvent('ObjectSpawnRequest', { tempId: 1, recordId: id, cellKey: '0,0', x: 1, y: 2, z: 3, rotZ: 0, count: 1, fromInventory: true, state });
    const { netId } = (await bea.waitEvent('ObjectSpawnAck')).value as { netId: number };
    return Object.values(cellOf(server).placed).find((o) => o.netId === netId)?.state ?? {};
  };
  /** The record: how many, and the states that say anything. */
  const kept = () => {
    const doc = server.playerStore.getCached(p.charId)!;
    const n = (doc.inventory ?? []).filter((i) => i.id === id).reduce((s, i) => s + i.n, 0) + (p.pendingAcquired?.get(id) ?? 0);
    return { n, states: (doc.itemStates?.[id] ?? []).filter((s) => s.condition !== undefined || s.soul !== undefined).map((s) => ({ condition: s.condition, soul: s.soul })) };
  };
  return { server, bea, p, drop, kept };
}

test('finding 2773: the worn sword is laid down: it lies there worn, and the new one is as new', async (t) => {
  const { drop, kept } = await two(t, SWORD, { condition: 37 });
  assert.equal((await drop({ condition: 37 })).condition, 37);
  assert.deepEqual(kept(), { n: 1, states: [] });
});

test('finding 2773: the new sword is laid down: it is as new, and the worn one is still worn', async (t) => {
  const { drop, kept } = await two(t, SWORD, { condition: 37 });
  assert.notEqual((await drop({})).condition, 37);
  assert.deepEqual(kept(), { n: 1, states: [{ condition: 37, soul: undefined }] });
});

test('finding 2773: the filled gem is laid down: the soul lies there, and the gem in the pack is empty', async (t) => {
  const { drop, kept } = await two(t, GEM, { soul: 'scamp' });
  assert.equal((await drop({ soul: 'scamp' })).soul, 'scamp');
  assert.deepEqual(kept(), { n: 1, states: [] });
});

test('finding 2773: the worn sword is put into a chest: the chest has the worn one', async (t) => {
  const { server, bea, p, kept } = await two(t, SWORD, { condition: 37 });
  bea.sendEvent('ContainerOpen', { ref: CHEST as never, cellKey: '0,0', contents: [] });
  await bea.waitEvent('ContainerState');
  bea.sendEvent('ContainerOpRequest', { ref: CHEST as never, cellKey: '0,0', opId: 1, op: 'put', itemId: SWORD, n: 1, stacks: [{ n: 1, condition: 37 }] });
  const r = (await bea.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === 1)).value as { ok: boolean; reason?: string };
  assert.equal(r.ok, true, `the put was refused: ${r.reason}`);
  const c = cellOf(server).containers['c:301:0'], row = c?.views?.[p.charId]?.items ?? c?.items ?? [];
  assert.deepEqual(row.map((i) => [i.id, i.n, i.st]), [[SWORD, 1, [{ n: 1, condition: 37 }]]]);
  assert.deepEqual(kept(), { n: 1, states: [] });
});

test('finding 2773: a take reported before it is decided is not put into the record: the take brings it', async (t) => {
  const { server, p } = await two(t, SWORD, { condition: 37 });
  // The same counts, but the report that waits is a chest's; what the server knows of (otherGains) was absorbed by a credit of its own.
  takeSent(p, SWORD, 1);
  noteReportedEarly(p, SWORD, 1, false);
  const { gainsBefore } = await import('../src/core/playerstate'); // here: without the mend only this case has nothing to call
  gainsBefore(server.playerStore, p, SWORD);
  assert.equal(p.pendingAcquired?.get(SWORD), 1, 'it still waits');
  assert.equal(server.playerStore.getCached(p.charId)!.inventory?.find((i) => i.id === SWORD)?.n, 1, 'the record has the one it had');
});
