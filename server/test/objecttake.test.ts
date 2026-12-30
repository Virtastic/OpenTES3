// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Picking up a world item is a REQUEST the server answers, not an announcement it accepts.
// The race is the point: two players activate the same item, exactly one may keep it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { CellStore, emptyCellDoc, pruneCharacters } from '../src/persist/cellstore';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';

test('two players take the same item: one wins, the other is told gone', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());

  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('WorldCellState');
    return c;
  };
  const a = await join('Alice');
  const b = await join('Bob');

  a.sendEvent('ObjectSpawnRequest', { tempId: 1, recordId: 'gold_001', cellKey: '0,0', x: 0, y: 0, z: 0, rotZ: 0, count: 1 });
  const ack = await a.waitEvent('ObjectSpawnAck');
  const netId = (ack.value as { netId: number }).netId;
  await b.waitEvent('ObjectPlace'); // Bob can see it before he reaches for it

  // Both reach for it in the same instant.
  a.sendEvent('ObjectTakeRequest', { opId: 11, net: netId, cellKey: '0,0' });
  b.sendEvent('ObjectTakeRequest', { opId: 22, net: netId, cellKey: '0,0' });
  const ra = (await a.waitEvent('ObjectTakeResult')).value as { opId: number; ok: boolean; reason?: string };
  const rb = (await b.waitEvent('ObjectTakeResult')).value as { opId: number; ok: boolean; reason?: string };
  assert.equal(ra.opId, 11);
  assert.equal(rb.opId, 22);
  const winners = [ra, rb].filter((r) => r.ok);
  const losers = [ra, rb].filter((r) => !r.ok);
  assert.equal(winners.length, 1, `exactly one may keep it, got ${JSON.stringify([ra, rb])}`);
  assert.equal(losers.length, 1);
  assert.equal(losers[0]!.reason, 'gone', 'the loser must be told the item is gone, not left waiting');

  // Everyone is told it left the world -- the loser's client removes it from view on this.
  // The relay names a net object by `net`, the same key the client's addrOf puts on the wire.
  const gone = (await b.waitEvent('ObjectDelete')).value as { net: number };
  assert.equal(gone.net, netId);

  // Asking again for a tombstone is 'gone', never a second win.
  a.sendEvent('ObjectTakeRequest', { opId: 33, net: netId, cellKey: '0,0' });
  const again = (await a.waitEvent('ObjectTakeResult', (v) => (v as { opId: number }).opId === 33)).value as { ok: boolean; reason?: string };
  assert.equal(again.ok, false);
  assert.equal(again.reason, 'gone');
});

// Finding 2351: the sealed scroll one laid down oneself: its script hides it (reported, it is one's own), then the page asks for it.
test('2351: an own drop hidden by its script and then taken is gone, and leaves no row behind', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Alice');
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('WorldCellState');
  a.sendEvent('ObjectSpawnRequest', { tempId: 1, recordId: 'gold_001', cellKey: '0,0', x: 0, y: 0, z: 0, rotZ: 0, count: 1 });
  const net = ((await a.waitEvent('ObjectSpawnAck')).value as { netId: number }).netId;
  const rows = () => Object.keys((server.world as unknown as { cells: { getCached(k: string): { enabled?: object } | undefined } }).cells.getCached('0,0')?.enabled ?? {}).filter((k) => k.startsWith('n:'));
  a.sendEvent('ObjectEnabled', { net, cellKey: '0,0', enabled: false });
  for (const end = Date.now() + 5000; rows().length === 0 && Date.now() < end;) await new Promise((r) => setTimeout(r, 20));
  assert.equal(rows().length, 1, 'hidden');
  a.sendEvent('ObjectTakeRequest', { opId: 7, net, cellKey: '0,0', native: true, itemId: 'gold_001', n: 1 });
  assert.equal(((await a.waitEvent('ObjectTakeResult')).value as { ok: boolean }).ok, true);
  assert.deepEqual(rows(), []);
  a.sendEvent('ObjectEnabled', { net, cellKey: '0,0', enabled: false }); // the hiding comes after the take
  a.sendEvent('ObjectTakeRequest', { opId: 8, net, cellKey: '0,0' });
  assert.equal(((await a.waitEvent('ObjectTakeResult', (v) => (v as { opId: number }).opId === 8)).value as { reason?: string }).reason, 'gone');
  assert.deepEqual(rows(), []);
});

// Finding 2351: the page says it like any book: the take, and one more in the pack (objects.lua noScriptGift). Gone before its next look at the pack.
for (const first of ['the take', 'the report'] as const) test(`2351: picked up off the ground and gone at once, ${first} heard first: once on the record`, async (t) => {
  const dataDir = tmpDataDir(t), server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const { welcome } = await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('WorldCellState');
    return { c, char: String(welcome['characterId']) };
  };
  const { c: a } = await join('Alice'), { c: b, char } = await join('Bob');
  b.sendEvent('PlayerInventory', { items: [{ id: 'gold_001', n: 5 }], isrc: 1 });
  a.sendEvent('ObjectSpawnRequest', { tempId: 1, recordId: 'bk_treasuryreport', cellKey: '0,0', x: 0, y: 0, z: 0, rotZ: 0, count: 1 });
  const net = ((await a.waitEvent('ObjectSpawnAck')).value as { netId: number }).netId;
  const says = [() => b.sendEvent('ObjectTakeRequest', { opId: 7, net, cellKey: '0,0', native: true, itemId: 'bk_treasuryreport', n: 1 }),
    () => b.sendEvent('PlayerItemAcquired', { id: 'bk_treasuryreport', n: 1 })];
  for (const say of first === 'the take' ? says : says.reverse()) say();
  assert.equal(((await b.waitEvent('ObjectTakeResult')).value as { ok: boolean }).ok, true);
  await new Promise((r) => setTimeout(r, 150));
  b.ws.terminate(); await b.closed;
  await new Promise((r) => setTimeout(r, 150));
  await server.world.drain(); await server.flush();
  const inv = (readPlayerDoc(dataDir, char) as { inventory?: { id: string; n: number }[] }).inventory ?? [];
  assert.deepEqual(inv.filter((i) => i.id === 'bk_treasuryreport').map((i) => i.n), [1]);
});

test('a take from out of reach is refused, not dropped on the floor', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const far = await TestClient.connect(server.port);
  t.after(() => far.close());
  await far.joinAsNew('Far');
  await far.waitEvent('PlayerList');
  far.sendCellChange('9,9', 0, 0, 0);
  await far.waitEvent('WorldCellState');
  // A client that suppressed its own pickup is WAITING: silence here would hang it.
  far.sendEvent('ObjectTakeRequest', { opId: 5, ref: { __refnum: { index: 900, contentFile: 0 } }, cellKey: '0,0' });
  const r = (await far.waitEvent('ObjectTakeResult')).value as { ok: boolean; reason?: string };
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'unreachable');
});

// Backlog 318. Tombstones are the persistence of a content-ref take; at the cap the take used
// to reply ok and persist nothing, so the item came back on every reload -- a dupe. Now it
// is refused (cell_full) and nothing is relayed. A net ref never needs one: gone from
// `placed` is gone.
test('a take in a cell whose tombstones are full is refused; a net ref never tombstones', async (t) => {
  const dataDir = tmpDataDir();
  const seed = new CellStore(dataDir);
  const doc = await seed.get('0,0');
  for (let i = 0; i < 2000; i++) doc.deleted.push(`c:${i}:0`); // MAX_DELETED_PER_CELL
  seed.markDirty('0,0');
  await seed.close();

  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('WorldCellState');
    return c;
  };
  const a = await join('Alice');
  const b = await join('Bob');

  // OT3-278: the take cap is Alice's own (MAX_TAKEN_PER_CHAR_PER_CELL): one real take tells us
  // her charId, then she is filled to 2,000.
  a.sendEvent('ObjectTakeRequest', { opId: 9, ref: { __refnum: { index: 5000, contentFile: 0 } }, cellKey: '0,0' });
  assert.equal(((await a.waitEvent('ObjectTakeResult')).value as { ok: boolean }).ok, true);
  const live = (server.world as unknown as { cells: CellStore }).cells.getCached('0,0')!;
  const aliceChar = live.taken!['c:5000:0']![0]!;
  for (let i = 1; i < 2000; i++) live.taken![`c:${5000 + i}:0`] = [aliceChar];
  a.sendEvent('ObjectTakeRequest', { opId: 1, ref: { __refnum: { index: 9999, contentFile: 0 } }, cellKey: '0,0' });
  const full = (await a.waitEvent('ObjectTakeResult')).value as { ok: boolean; reason?: string };
  assert.equal(full.ok, false);
  assert.equal(full.reason, 'cell_full', 'an ok that will not persist is a dupe on reload');

  // A net ref still works at the cap: placed is its truth, no tombstone is written.
  a.sendEvent('ObjectSpawnRequest', { tempId: 1, recordId: 'gold_001', cellKey: '0,0', x: 0, y: 0, z: 0, rotZ: 0, count: 1 });
  const netId = ((await a.waitEvent('ObjectSpawnAck')).value as { netId: number }).netId;
  await b.waitEvent('ObjectPlace');
  a.sendEvent('ObjectTakeRequest', { opId: 2, net: netId, cellKey: '0,0' });
  const ok = (await a.waitEvent('ObjectTakeResult', (v) => (v as { opId: number }).opId === 2)).value as { ok: boolean };
  assert.equal(ok.ok, true);
  // The FIRST delete Bob sees is the net take: the refused content take was not relayed.
  assert.equal(((await b.waitEvent('ObjectDelete')).value as { net?: number }).net, netId, 'the take is relayed');
  a.sendEvent('ObjectTakeRequest', { opId: 3, net: netId, cellKey: '0,0' });
  const again = (await a.waitEvent('ObjectTakeResult', (v) => (v as { opId: number }).opId === 3)).value as { ok: boolean; reason?: string };
  assert.equal(again.reason, 'gone');
  a.inbox.events.length = 0;
  a.sendEvent('ResyncRequest', { cellKey: '0,0' });
  const state = (await a.waitEvent('WorldCellState')).value as { placed: unknown[]; deleted: string[] };
  assert.equal(state.deleted.length, 4000, 'no tombstone for the net ref (2,000 tombstones + Alice\'s own 2,000 takes)');
  assert.ok(!state.deleted.includes(`n:${netId}`));
  assert.deepEqual(state.placed, []);
});

// OT3-165: a placed content item is there once per character. Both take it; neither's take
// reaches the other; the taker alone finds it gone on re-entry.
test('two characters each take the same placed item; neither sees the other take', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('WorldCellState');
    return c;
  };
  const a = await join('Alice');
  const b = await join('Bob');
  const ring = { __refnum: { index: 77, contentFile: 0 } };

  b.inbox.events.length = 0;
  a.sendEvent('ObjectTakeRequest', { opId: 1, ref: ring, cellKey: '0,0' });
  assert.equal(((await a.waitEvent('ObjectTakeResult')).value as { ok: boolean }).ok, true);
  b.sendEvent('ObjectTakeRequest', { opId: 2, ref: ring, cellKey: '0,0' });
  assert.equal(((await b.waitEvent('ObjectTakeResult')).value as { ok: boolean }).ok, true, "Alice's take denied Bob");
  assert.equal(b.inbox.events.filter((e) => e.name === 'ObjectDelete').length, 0, "Alice's take reached Bob's world");

  a.sendEvent('ObjectTakeRequest', { opId: 3, ref: ring, cellKey: '0,0' });
  const again = (await a.waitEvent('ObjectTakeResult', (v) => (v as { opId: number }).opId === 3)).value as { ok: boolean; reason?: string };
  assert.equal(again.reason, 'gone', 'one per character, not one per request');

  a.inbox.events.length = 0;
  a.sendEvent('ResyncRequest', { cellKey: '0,0' });
  const mine = (await a.waitEvent('WorldCellState')).value as { deleted: string[] };
  assert.deepEqual(mine.deleted, ['c:77:0']);
  const c = await join('Carol');
  const hers = (c.inbox.events.find((e) => e.name === 'WorldCellState')!.value) as { deleted: string[] };
  assert.deepEqual(hers.deleted, [], 'a third character still finds it');
});

// OT3-167: human drops are capped per account per cell and per cell; the oldest expires.
test('litter caps: a drop past the per-account or per-cell cap expires the oldest drop', async (t) => {
  const dataDir = tmpDataDir();
  const seed = new CellStore(dataDir);
  const doc = await seed.get('0,0');
  const ids: number[] = [];
  const put = (account: string) => {
    const netId = seed.allocNetId();
    ids.push(netId);
    doc.placed[`n:${netId}`] = { netId, recordId: 'gold_001', cellKey: '0,0', x: 0, y: 0, z: 0, rotZ: 0, count: 1, byId: 0, byAccount: account };
  };
  for (let i = 0; i < 100; i++) put('alice'); // MAX_LITTER_PER_ACCOUNT
  for (let i = 0; i < 400; i++) put(`other${i % 4}`); // 500 = MAX_LITTER_PER_CELL
  seed.markDirty('0,0');
  await seed.close();

  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const join = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('WorldCellState');
    return c;
  };
  const a = await join('Alice');
  const b = await join('Bob');

  // Alice is at her cap: her own oldest goes (it is also the cell's oldest).
  a.sendEvent('ObjectSpawnRequest', { tempId: 1, recordId: 'gold_001', cellKey: '0,0', x: 0, y: 0, z: 0, rotZ: 0, count: 1 });
  await a.waitEvent('ObjectSpawnAck');
  assert.equal(((await b.waitEvent('ObjectDelete')).value as { net?: number }).net, ids[0]);
  // OT3-449: the dropper is told the drop is temporary.
  const warn = await a.waitEvent('ChatMessage', (v) => /temporary/.test((v as { text?: string }).text ?? ''));
  assert.equal((warn.value as { channel?: string }).channel, 'server');

  // Bob is far under his own cap, but the cell is full: the oldest drop in the cell goes.
  b.sendEvent('ObjectSpawnRequest', { tempId: 2, recordId: 'gold_001', cellKey: '0,0', x: 0, y: 0, z: 0, rotZ: 0, count: 1 });
  await b.waitEvent('ObjectSpawnAck');
  assert.equal(((await a.waitEvent('ObjectDelete', (v) => (v as { net?: number }).net !== ids[0])).value as { net?: number }).net, ids[1]);
});

// OT3-278: the pickup cap is per character. 20,000 takes by OTHER characters used to close the
// cell to every pickup for good (cell_full).
test('a cell full of other characters\' pickups still lets a new character take', async (t) => {
  const dataDir = tmpDataDir();
  const seed = new CellStore(dataDir);
  const doc = await seed.get('0,0');
  doc.taken = {};
  for (let r = 0; r < 100; r++) doc.taken[`c:${1000 + r}:0`] = Array.from({ length: 250 }, (_, i) => `old-${i}`); // 25,000
  seed.markDirty('0,0');
  await seed.close();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const a = await TestClient.connect(server.port);
  t.after(() => a.close());
  await a.joinAsNew('Alice');
  await a.waitEvent('PlayerList');
  a.sendCellChange('0,0', 0, 0, 0);
  await a.waitEvent('WorldCellState');
  a.sendEvent('ObjectTakeRequest', { opId: 1, ref: { __refnum: { index: 77, contentFile: 0 } }, cellKey: '0,0' });
  const r = (await a.waitEvent('ObjectTakeResult')).value as { ok: boolean; reason?: string };
  assert.equal(r.ok, true, `refused: ${r.reason}`);
});

test('an erased character\'s pickups and container copies are pruned from a cell doc', () => {
  const doc = emptyCellDoc();
  doc.taken = { 'c:1:0': ['gone', 'kept'], 'c:2:0': ['gone'] };
  doc.containers['c:3:0'] = { items: [], stateSeq: 2, views: { gone: { items: [], stateSeq: 3 } } };
  doc.containers['c:4:0'] = { items: [], stateSeq: 2, views: { gone: { items: [], stateSeq: 3 }, kept: { items: [], stateSeq: 3 } } };
  assert.equal(pruneCharacters(doc, (id) => id === 'gone'), 4);
  assert.deepEqual(doc.taken, { 'c:1:0': ['kept'] });
  assert.equal(doc.containers['c:3:0']!.views, undefined);
  assert.deepEqual(Object.keys(doc.containers['c:4:0']!.views!), ['kept']);
});

test('a cell loaded after a character erase drops that character\'s rows', async () => {
  const dataDir = tmpDataDir();
  const seed = new CellStore(dataDir);
  const doc = await seed.get('0,0');
  doc.taken = { 'c:1:0': ['gone', 'kept'] };
  seed.markDirty('0,0');
  await seed.close();
  const again = new CellStore(dataDir);
  again.setCharacterGone((id) => id === 'gone');
  assert.deepEqual((await again.get('0,0')).taken, { 'c:1:0': ['kept'] });
  await again.close();
});
