// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-452: a cell entry's nine WorldCellState docs share one built-and-encoded base per cell for
// every viewer with nothing of their own there (worldstate.ts sharedCellBase). What each player
// receives must be byte for byte what the per-viewer build sent: every frame of a nine-cell entry
// is compared with the same entry sent with the sharing off, for viewers with their own taken
// refs, hand-opened locks, container copies, NPC locals, facts, arrivals and private spawns.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MSG_EVENT } from '../src/proto/envelope';
import { startServer, type RunningServer } from '../src/server';
import { CellStore, emptyCellDoc, type CellDoc } from '../src/persist/cellstore';
import { viewerFree } from '../src/core/worldstate';
import type { CellFacts } from '../src/phase/facts';
import type { ArrivalRow } from '../src/phase/relocate';
import { TestClient, tmpDataDir } from './helpers';

const NAME = 'WorldCellState';

/** The WorldCellState payloads (`[nameLen][name][LSER]`, no envelope) of one nine-cell entry. */
async function entry(server: RunningServer, c: TestClient, playerId: number, cellKey = '0,0'): Promise<Buffer[]> {
  const got: Buffer[] = [];
  const on = (data: Buffer, isBinary: boolean) => {
    if (!isBinary || data.readUInt16LE(0) !== MSG_EVENT) return;
    const p = data.subarray(6);
    if (p.subarray(1, 1 + p[0]!).toString('ascii') === NAME) got.push(Buffer.from(p));
  };
  c.ws.on('message', on);
  try {
    server.world.sendCellStateAround(server.roster.get(playerId)!, cellKey);
    const until = Date.now() + 5000;
    while (got.length < 9 && Date.now() < until) await new Promise((r) => setTimeout(r, 5));
    await new Promise((r) => setTimeout(r, 20)); // nothing more than nine
  } finally { c.ws.off('message', on); }
  assert.equal(got.length, 9, 'a nine-cell entry');
  return got;
}

const cellsOf = (server: RunningServer) => (server.world as unknown as { cells: { get(k: string): Promise<CellDoc>; getCached(k: string): CellDoc | undefined } }).cells;

test('viewerFree: only a viewer with nothing of their own in the cell gets the shared base', () => {
  const doc = emptyCellDoc();
  assert.equal(viewerFree(doc, 'a', undefined, undefined, undefined), true);
  assert.equal(viewerFree(doc, 'a', {}, {}, []), true, 'empty maps are nothing');
  assert.equal(viewerFree(doc, 'a', { r: {} }, undefined, undefined), false);
  assert.equal(viewerFree(doc, 'a', undefined, { r: { t: 'disabled' } } as CellFacts, undefined), false);
  assert.equal(viewerFree(doc, 'a', undefined, undefined, [{ refKey: 'r', from: '1,1', pos: [0, 0, 0], rot: [0, 0, 0] }]), false);
  doc.taken = { 'c:1:0': ['b'] };
  doc.unlocked = { 'c:2:0': ['b'] };
  doc.containers['c:3:0'] = { items: [], stateSeq: 2, views: { b: { items: [], stateSeq: 3 } } };
  assert.equal(viewerFree(doc, 'a', undefined, undefined, undefined), true, "someone else's rows are not mine");
  assert.equal(viewerFree(doc, 'b', undefined, undefined, undefined), false);
  doc.taken = {}; doc.unlocked = {};
  assert.equal(viewerFree(doc, 'b', undefined, undefined, undefined), false, 'own container copy');
});

test('every frame of a nine-cell entry is byte for byte the per-viewer build, for every kind of viewer', async (t) => {
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 16 } },
  });
  t.after(() => server.close());
  const world = server.world;
  world.cellBaseVerifyEvery = 0; // the comparison below is the check
  const clients: { c: TestClient; id: number; charId: string }[] = [];
  for (const name of ['BaseA', 'BaseB', 'BaseC', 'BaseD']) {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { playerId } = await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent(NAME);
    clients.push({ c, id: playerId, charId: server.roster.get(playerId)!.charId });
  }
  const [A, B, C] = clients as [typeof clients[0], typeof clients[0], typeof clients[0], typeof clients[0]];
  const cells = cellsOf(server);
  const edit = async (cellKey: string, fn: (doc: CellDoc) => void) => world.inCellQueue(cellKey, async () => {
    fn(await cells.get(cellKey));
    (cells as unknown as { markDirty(k: string): void }).markDirty(cellKey);
  });
  // Shared state everyone sees, and each viewer's own rows in different cells of the ring.
  await edit('0,0', (d) => {
    d.locks['c:10:0'] = 40;
    d.doors['c:11:0'] = true;
    d.moved['c:12:0'] = { x: 1, y: 2, z: 3, rotZ: 0.5 };
    d.taken = { 'c:5:0': [A.charId] };
    d.placed['n:900'] = { netId: 900, recordId: 'gold_001', cellKey: '0,0', x: 1, y: 1, z: 1, rotZ: 0, count: 3, byId: 0 };
  });
  await edit('1,0', (d) => { d.locks['c:6:0'] = 50; d.unlocked = { 'c:6:0': [B.charId] }; });
  await edit('0,1', (d) => {
    d.containers['c:7:0'] = { items: [{ id: 'gold_001', n: 5 }], stateSeq: 2, views: { [C.charId]: { items: [], stateSeq: 3 } } };
  });
  await edit('-1,-1', (d) => { d.memberVars = { 'c:8:0': { state: 1 } }; });
  await edit('0,-1', (d) => {
    d.placed['n:901'] = { netId: 901, recordId: 'assassin', cellKey: '0,-1', x: 0, y: 0, z: 0, rotZ: 0, count: 1, byId: 0,
      actor: true, owner: { charId: A.charId, at: Date.now() } };
  });
  const own = world.charMemberVars;
  world.charMemberVars = (charId, cellKey) => (charId === A.charId && cellKey === '-1,-1' ? { 'c:8:0': { state: 5 } } : own?.(charId, cellKey));
  world.viewerFacts = (charId, cellKey) => (charId === B.charId && cellKey === '1,1' ? { 'c:9:0': { t: 'disabled' } } as CellFacts : undefined);
  const row: ArrivalRow = { refKey: 'c:13:0', from: '5,5', pos: [10, 20, 30], rot: [0, 0, 1] };
  world.viewerArrivals = (charId, cellKey) => (charId === C.charId && cellKey === '-1,0' ? [row] : undefined);

  const shared0 = { ...world.cellBaseStats };
  const on: Buffer[][] = [];
  for (const p of clients) on.push(await entry(server, p.c, p.id));
  for (const p of clients) on.push(await entry(server, p.c, p.id)); // a second round: all reuse
  world.shareCellBase = false;
  const off: Buffer[][] = [];
  for (const p of clients) off.push(await entry(server, p.c, p.id));
  world.shareCellBase = true;
  for (let i = 0; i < on.length; i++) {
    const ref = off[i % clients.length]!;
    for (let k = 0; k < 9; k++) assert.ok(on[i]![k]!.equals(ref[k]!), `player ${i % clients.length} round ${Math.floor(i / clients.length)} cell #${k}`);
  }
  // The viewers really do differ where they have rows of their own.
  assert.ok(!off[0]![0]!.equals(off[3]![0]!), 'A took a ref in 0,0: its frame differs from D');
  const built = world.cellBaseStats.built - shared0.built, reused = world.cellBaseStats.reused - shared0.reused;
  assert.ok(built <= 9, `one base per cell at most (built ${built})`);
  // 72 sends; 12 are per-viewer (A, B, C have rows of their own in two cells each, two rounds);
  // the other 60 take the base, built at most once per cell.
  assert.equal(built + reused, 2 * 4 * 9 - 12, 'every viewer-free send took the shared base');
  assert.ok(reused >= 60 - 9, `the rest reused it (reused ${reused})`);

  // A shared change through the world lane: the next entry carries it, for everyone, as the per-viewer build does.
  await edit('0,0', (d) => { d.locks['c:10:0'] = null; d.deleted.push('c:14:0'); });
  const after = await entry(server, clients[3]!.c, clients[3]!.id);
  world.shareCellBase = false;
  const afterRef = await entry(server, clients[3]!.c, clients[3]!.id);
  world.shareCellBase = true;
  for (let k = 0; k < 9; k++) assert.ok(after[k]!.equals(afterRef[k]!), `after a change, cell #${k}`);
  assert.ok(!after[0]!.equals(on[3]![0]!), 'the change reached the shared base');
});

test('a doc changed behind the cache (no lane op, no markDirty) is caught by the byte check and sent fresh', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const world = server.world;
  const c = await TestClient.connect(server.port);
  t.after(() => c.close());
  const { playerId } = await c.joinAsNew('Stale');
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent(NAME);
  await entry(server, c, playerId); // builds the bases
  const doc = cellsOf(server).getCached('0,0')!;
  doc.locks['c:77:0'] = 25; // a persistence bug's shape: changed, never marked
  world.cellBaseVerifyEvery = 1;
  const stale0 = world.cellBaseStats.stale;
  const got = await entry(server, c, playerId);
  world.shareCellBase = false;
  const ref = await entry(server, c, playerId);
  for (let k = 0; k < 9; k++) assert.ok(got[k]!.equals(ref[k]!), `cell #${k}`);
  assert.equal(world.cellBaseStats.stale - stale0, 1, 'the one changed cell was rebuilt');
});

test('OT3-573: touching cells nobody loaded leaves no generation behind', async () => {
  const cells = new CellStore(tmpDataDir());
  for (let i = 0; i < 1000; i++) cells.touch(`invented cell ${i}`);
  assert.equal(cells.generationCount, 0);
  await cells.get('0,0');
  cells.touch('0,0');
  assert.equal(cells.generation('0,0'), 1, 'a cached cell still counts');
});
