// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 915: the server files a pickup as taken and answers; the item goes into the pack when the answer
// arrives. A page gone in between left it nowhere: not in the world (for this character, for good) nor in the pack.
import test from 'node:test';
import { cpSync } from 'node:fs';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { SETTLE_MS, closeTakes, openTake, takeArrived, takesDeclared } from '../src/core/opentakes';
import type { Player } from '../src/core/players';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';

type Row = { id: string; n: number };
const RING = 'extravagant_ring_01';
const REF = { __refnum: { index: 4711, contentFile: 1 } };
const held = (d: unknown, id: string): number =>
  ((d as { inventory?: Row[] } | undefined)?.inventory ?? []).filter((i) => i.id === id).reduce((a, i) => a + i.n, 0);

async function setup(t: test.TestContext, name: string) {
  const dataDir = tmpDataDir(t);
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  const { welcome } = await c.joinAsNew(name);
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }], isrc: 1 });
  const doc = async () => { await new Promise((r) => setTimeout(r, 150)); await server.world.drain(); await server.flush(); return readPlayerDoc(dataDir, String(welcome['characterId'])); };
  await doc();
  const back = async () => {
    const n = await TestClient.connect(server.port);
    await n.joinExisting(name);
    await n.waitEvent('PlayerList');
    n.sendCellChange('0,0', 0, 0, 0);
    await n.waitEvent('PlayerCellChange');
    return n;
  };
  return { server, c, doc, back };
}
const take = (c: TestClient, opId: number, body: Record<string, unknown>): void =>
  c.sendEvent('ObjectTakeRequest', { opId, cellKey: '0,0', itemId: RING, n: 1, ...body } as never);
const answer = async (c: TestClient, opId: number) =>
  (await c.waitEvent('ObjectTakeResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean };

test('finding 915: the page goes before the answer: the item is still there to take at the next login', async (t) => {
  const { server, c, doc, back } = await setup(t, 'Gone');
  take(c, 1, { ref: REF });
  assert.equal((await answer(c, 1)).ok, true);
  c.ws.terminate(); // the answer never reached the game: nothing was put in the pack, nothing declared
  await c.closed;
  assert.equal(held(await doc(), RING), 0);
  const c2 = await back();
  take(c2, 1, { ref: REF });
  assert.equal((await answer(c2, 1)).ok, true, 'taken from the world and in no pack');
  c2.sendEvent('PlayerItemAcquired', { id: RING, n: 1 });
  assert.equal(held(await doc(), RING), 0, 'not declared yet');
  c2.ws.terminate(); await c2.closed;
  assert.equal(held(await doc(), RING), 1, 'the reported one is kept');
  const c3 = await back();
  take(c3, 1, { ref: REF });
  assert.equal((await answer(c3, 1)).ok, false, 'and is there once');
  void server;
});

test('finding 915: with the answer it is there once: credit, then declaration', async (t) => {
  const { c, doc, back } = await setup(t, 'Stays');
  take(c, 1, { ref: REF });
  assert.equal((await answer(c, 1)).ok, true);
  c.sendEvent('PlayerItemAcquired', { id: RING, n: 1 });
  c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }, { id: RING, n: 1 }], isrc: 1 });
  assert.equal(held(await doc(), RING), 1);
  c.ws.terminate(); await c.closed;
  assert.equal(held(await doc(), RING), 1, 'not twice after the logout');
  const c2 = await back();
  take(c2, 1, { ref: REF });
  assert.equal((await answer(c2, 1)).ok, false);
});

test('finding 915: the same page comes back with the item: it is not there to take a second time', async (t) => {
  const { c, back } = await setup(t, 'Resumed');
  take(c, 1, { ref: REF });
  assert.equal((await answer(c, 1)).ok, true);
  c.ws.terminate(); await c.closed; // the item is in the pack; the report was lost with the line
  const c2 = await back();
  c2.sendEvent('PlayerItemAcquired', { id: RING, n: 1 }); // replayed from the outbox
  c2.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }, { id: RING, n: 1 }], isrc: 1 });
  take(c2, 9, { ref: REF });
  assert.equal((await answer(c2, 9)).ok, false);
});

test('finding 915: a dropped item, and a declaration already on its way when it was taken', async (t) => {
  const { c, doc } = await setup(t, 'Crossed');
  c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }, { id: RING, n: 1 }], isrc: 1 });
  c.sendEvent('ObjectSpawnRequest', { tempId: 7, recordId: RING, cellKey: '0,0', x: 5, y: 5, z: 0, rotZ: 0, count: 1 });
  const net = ((await c.waitEvent('ObjectSpawnAck')).value as { netId: number }).netId;
  c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }], isrc: 1 });
  assert.equal(held(await doc(), RING), 0);
  take(c, 1, { net });
  c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 4 }], isrc: 1 }); // sent before the answer came
  assert.equal((await answer(c, 1)).ok, true);
  await doc();
  c.ws.terminate(); await c.closed;
  const d = await doc();
  assert.deepEqual([held(d, 'gold_001'), held(d, RING)], [4, 1], 'gone from the world and from the pack');
});

test('finding 915: used up at once: the next declarations settle it, nothing comes back', () => {
  const p = { charId: 'c', invDeclared: true } as unknown as Player;
  let taken = true;
  openTake(p, { id: 'ingred_bread_01', n: 1, base: 2, at: 1_000, undo: () => { taken = false; }, redo: () => { taken = true; } });
  takesDeclared(p, [{ id: 'ingred_bread_01', n: 2 }], false, 2_000);
  assert.equal(p.openTakes?.length, 1, 'may have crossed the answer');
  takesDeclared(p, [{ id: 'ingred_bread_01', n: 2 }], false, 1_000 + SETTLE_MS);
  assert.deepEqual(closeTakes(p, () => []), { back: [], undone: [] });
  assert.equal(taken, true);
  const g = { charId: 'g', invDeclared: true } as unknown as Player;
  openTake(g, { id: 'Gold_025', n: 1, base: 5, at: 1_000, undo: () => { taken = false; } });
  takeArrived(g, 'gold_001', 25);
  assert.equal(g.openTakes?.length, 0, 'a pile is coins in the pack');
});

test('finding 915: the server is restarted before the answer arrives: the item is still there to take', async (t) => {
  const dataDir = tmpDataDir(t);
  const opts = { requireGameData: false, dataDir, port: 0, host: '127.0.0.1', configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16 } } };
  let server = await startServer(opts);
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  await c.joinAsNew('Restart');
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  take(c, 1, { ref: REF });
  assert.equal((await answer(c, 1)).ok, true);
  await server.close();
  server = await startServer(opts);
  const c2 = await TestClient.connect(server.port);
  await c2.joinExisting('Restart');
  await c2.waitEvent('PlayerList');
  c2.sendCellChange('0,0', 0, 0, 0);
  await c2.waitEvent('PlayerCellChange');
  take(c2, 1, { ref: REF });
  assert.equal((await answer(c2, 1)).ok, true);
});

test('finding 915: two equal items taken in one breath: a declaration that counts one settles one', () => {
  const p = { charId: 'two', invDeclared: true } as unknown as Player;
  const back: number[] = [];
  for (const i of [1, 2]) openTake(p, { id: 'ingred_pearl_01', n: 1, base: 4, at: 1_000, undo: () => back.push(i) });
  takesDeclared(p, [{ id: 'ingred_pearl_01', n: 5 }], false, 1_100);
  closeTakes(p, () => []);
  assert.deepEqual(back, [2]);
});

test('finding 1500: two equal items of the game files taken in one breath, and a pack sent before that: one shown settles one', () => {
  const p = { charId: 'before', invDeclared: true } as unknown as Player;
  const back: number[] = [];
  for (const i of [1, 2]) openTake(p, { id: 'ingred_pearl_01', n: 1, base: 2, at: 1_000, undo: () => back.push(i) });
  takesDeclared(p, [{ id: 'ingred_pearl_01', n: 2 }], false, 1_050);
  takesDeclared(p, [{ id: 'ingred_pearl_01', n: 3 }], false, 1_100);
  closeTakes(p, () => []);
  assert.deepEqual(back, [2]);
});

test('finding 1500: the same, one of the two they had used up meanwhile and the pack told twice', () => {
  const p = { charId: 'used', invDeclared: true } as unknown as Player;
  const back: number[] = [];
  for (const i of [1, 2]) openTake(p, { id: 'ingred_pearl_01', n: 1, base: 2, at: 1_000, undo: () => back.push(i) });
  for (const [n, at] of [[1, 1_050], [1, 1_060], [2, 1_100]] as const) takesDeclared(p, [{ id: 'ingred_pearl_01', n }], false, at);
  closeTakes(p, () => []);
  assert.deepEqual(back, [2]);
});

test('finding 1500: one of the game files and a dropped one of the kind taken in one breath, only the first arrived: the second is put back into the record', () => {
  const p = { charId: 'mixed', invDeclared: true } as unknown as Player;
  openTake(p, { id: 'ingred_pearl_01', n: 1, base: 2, at: 1_000, undo: () => assert.fail('it arrived') });
  openTake(p, { id: 'ingred_pearl_01', n: 1, base: 2, at: 1_000 });
  takeArrived(p, 'ingred_pearl_01', 1);
  const inv = [{ id: 'ingred_pearl_01', n: 3 }];
  takesDeclared(p, inv, false, 1_100);
  assert.deepEqual(closeTakes(p, () => inv).back, ['ingred_pearl_01']);
  assert.equal(inv[0]!.n, 4);
});

test('finding 915: the server is killed outright inside the round trip: the item is there to take, once', async (t) => {
  const dataDir = tmpDataDir(t);
  const opts = { requireGameData: false, port: 0, host: '127.0.0.1', configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16 } } };
  const server = await startServer({ ...opts, dataDir });
  t.after(() => server.close());
  const into = async (c: TestClient): Promise<TestClient> => {
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange');
    return c;
  };
  // What the disk holds this instant is what a killed process leaves.
  const killed = async (): Promise<TestClient> => {
    const copy = tmpDataDir(t);
    cpSync(dataDir, copy, { recursive: true });
    const next = await startServer({ ...opts, dataDir: copy });
    t.after(() => next.close());
    const c = await TestClient.connect(next.port);
    await c.joinExisting('Killed');
    return into(c);
  };
  const c = await TestClient.connect(server.port);
  await c.joinAsNew('Killed');
  await into(c);
  c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }], isrc: 1 });
  take(c, 1, { ref: REF });
  assert.equal((await answer(c, 1)).ok, true);
  const k = await killed();
  take(k, 1, { ref: REF });
  assert.equal((await answer(k, 1)).ok, true, 'filed as taken and in no pack');
  // The page that had the item after all says so with its first declaration.
  const p = await killed();
  p.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }, { id: RING, n: 1 }], isrc: 1 });
  take(p, 1, { ref: REF });
  assert.equal((await answer(p, 1)).ok, false, 'in the pack and in the world');
  // Shown before the kill: taken.
  c.sendEvent('PlayerItemAcquired', { id: RING, n: 1 });
  c.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }, { id: RING, n: 1 }], isrc: 1 });
  take(c, 2, { ref: REF });
  assert.equal((await answer(c, 2)).ok, false); // both have arrived
  await server.world.drain(); await server.flush();
  const s = await killed();
  take(s, 1, { ref: REF });
  assert.equal((await answer(s, 1)).ok, false);
});
