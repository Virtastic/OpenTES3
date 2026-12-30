// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2363 (OT3-3346): whose world a thing laid down in a player's home lies in: the rules alone (core/homethings.ts)
// and the record. The room on the wire is homeroom2363.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CellStore, emptyCellDoc, pruneCharacters, type CellDoc } from '../src/persist/cellstore';
import { MAX_ROOM_ROWS, accountCount, crowdedRoom, forgetHome, inHomeOf, roomCount, roomOf, type HomeView } from '../src/core/homethings';
import { onLog } from '../src/log';
import { tmpDataDir } from './helpers';

const ROOM = 'Tel Uvirith, Tower Upper';
const row = (netId: number, byAccount?: string, more: object = {}): CellDoc['placed'][string] =>
  ({ netId, recordId: 'misc_com_bottle_01', cellKey: ROOM, x: 0, y: 0, z: 0, rotZ: 0, count: 1, byId: 1, ...(byAccount ? { byAccount } : {}), ...more });
const AVIS = { charId: 'avis', accountKey: 'a' }, BRANNOC = { charId: 'brannoc', accountKey: 'b' };

/** 1: Avis's own. 2: Brannoc's gift in Avis's world. 3: Brannoc's, from before the list. 4: the simulator's. 5: somebody who walks. */
const room = (): CellDoc => ({ ...emptyCellDoc(), homes: { 'n:1': 'avis', 'n:2': 'avis' },
  placed: { 'n:1': row(1, 'a'), 'n:2': row(2, 'b'), 'n:3': row(3, 'b'), 'n:4': row(4), 'n:5': row(5, 'b', { actor: true }) } });
const keys = (doc: CellDoc): string => Object.keys(doc.placed).join(' ');

test('a thing is in the world it was laid down in; an old one in that of whoever laid it down', () => {
  assert.equal(keys(roomOf(room(), AVIS)), 'n:1 n:2 n:4 n:5');
  assert.equal(keys(roomOf(room(), BRANNOC)), 'n:3 n:4 n:5');
  assert.equal(inHomeOf(room(), 'n:3', { charId: 'their other character', accountKey: 'b' }), true);
  assert.equal(inHomeOf(room(), 'n:9', AVIS), true, 'not here: nothing to hide');
  const doc = { ...emptyCellDoc(), placed: { 'n:4': row(4) } };
  assert.equal(roomOf(doc, AVIS), doc, 'the same room when nothing is hidden');
});

test('the limit counts what one world holds; for whoever walks in, none of it', () => {
  assert.deepEqual([roomCount(room(), AVIS), roomCount(room(), BRANNOC), roomCount(room(), undefined)], [4, 3, 2]);
});

test('the account\'s limit counts all its characters\' things, in whoever\'s world, and what is nobody\'s', () => {
  const doc = room();
  doc.homes!['n:3'] = 'their other character';
  assert.deepEqual([accountCount(doc, 'a'), accountCount(doc, 'b'), accountCount(doc, 'c')], [3, 4, 2]);
});

test('a guest\'s own things are never what a crowded room leaves out', () => {
  const doc: CellDoc = { ...emptyCellDoc(), homes: {}, homesBy: {} };
  const put = (n: number, account: string, home: string, by?: string): void => { doc.placed[`n:${n}`] = row(n, account); doc.homes![`n:${n}`] = home; if (by) doc.homesBy![`n:${n}`] = by; };
  for (let i = 1; i <= MAX_ROOM_ROWS; i++) put(i, 'a', 'avis');
  for (let i = 1; i <= 50; i++) put(5000 + i, 'b', 'cael', 'brannoc'); // laid down at a third player's, later than all of hers
  const seen = roomOf(doc, { ...AVIS, own: BRANNOC }).placed;
  assert.equal(Object.keys(seen).length, MAX_ROOM_ROWS);
  assert.equal(Object.values(seen).filter((p) => p.byAccount === 'b').length, 50);
});

test('a room whose record grows large is said in the log, once', async () => {
  const was = CellStore.LARGE_RECORD, said: unknown[] = [];
  const off = onLog((e) => { if (e.event === 'world.cell_record_large') said.push([e['cellKey'], e['things']]); });
  const store = new CellStore(tmpDataDir(), true);
  try {
    CellStore.LARGE_RECORD = 2_000;
    const doc = await store.get(ROOM);
    const lay = async (n: number): Promise<void> => { doc.placed[`n:${n}`] = row(n, 'a'); store.markDirty(ROOM); await store.flushAll(); };
    await lay(1);
    assert.deepEqual(said, [], 'an ordinary room');
    for (let n = 2; n <= 30; n++) doc.placed[`n:${n}`] = row(n, 'a');
    await lay(31);
    await lay(32);
    assert.deepEqual(said, [[ROOM, 31]]);
  } finally { CellStore.LARGE_RECORD = was; off(); await store.close(); }
});

test('no more than a room could hold goes to the simulator: whoever walks stays, and one\'s own things first', () => {
  const doc = emptyCellDoc();
  for (let i = 1; i <= MAX_ROOM_ROWS + 10; i++) doc.placed[`n:${i}`] = row(i, i > MAX_ROOM_ROWS ? 'b' : 'a');
  doc.placed['n:9999'] = row(9999, undefined, { actor: true });
  const all = crowdedRoom(doc), own = crowdedRoom(doc, 'b');
  assert.equal(Object.keys(all.placed).length, MAX_ROOM_ROWS);
  assert.ok('n:9999' in all.placed && 'n:1' in all.placed && !(`n:${MAX_ROOM_ROWS + 1}` in all.placed));
  assert.ok(`n:${MAX_ROOM_ROWS + 10}` in own.placed && 'n:9999' in own.placed);
  assert.equal(Object.keys(own.placed).length, MAX_ROOM_ROWS);
  const few = room();
  assert.equal(crowdedRoom(few), few);
});

test('the list is kept over a restart, without what is gone; an erased character\'s things go by their account again', async () => {
  const dir = tmpDataDir(), first = new CellStore(dir, true);
  const doc = await first.get(ROOM);
  Object.assign(doc, room());
  doc.homes!['n:77'] = 'avis'; doc.homesBy = { 'n:2': 'brannoc', 'n:77': 'brannoc', 'n:78': 'brannoc' }; // taken under an older build
  first.markDirty(ROOM);
  await first.flushAll();
  await first.close();
  const again = new CellStore(dir, true), back = await again.get(ROOM);
  assert.deepEqual([back.homes, back.homesBy], [{ 'n:1': 'avis', 'n:2': 'avis' }, { 'n:2': 'brannoc' }]);
  assert.equal(pruneCharacters(back, (id) => id === 'avis'), 2);
  assert.equal(keys(roomOf(back, BRANNOC)), 'n:2 n:3 n:4 n:5', 'the gift is back with whoever brought it');
  assert.equal(keys(roomOf(back, { charId: 'another of Avis\'s account', accountKey: 'a' })), 'n:1 n:4 n:5');
  await again.close();
});

test('what a guest laid down is in two worlds, and counts in the host\'s alone', () => {
  const doc = { ...room(), homesBy: { 'n:2': 'brannoc' } };
  assert.deepEqual([keys(roomOf(doc, AVIS)), keys(roomOf(doc, BRANNOC))], ['n:1 n:2 n:4 n:5', 'n:2 n:3 n:4 n:5']);
  assert.equal(keys(roomOf(doc, { charId: 'their other character', accountKey: 'b' })), 'n:3 n:4 n:5', 'it is that guest\'s, not their account\'s');
  assert.equal(keys(roomOf(doc, { charId: 'cael', accountKey: 'c' })), 'n:4 n:5', 'nor a third player\'s, whoever visits them');
  const asGuest = (host: HomeView, own: HomeView): string => keys(roomOf(doc, { ...host, own }));
  const cael = { charId: 'cael', accountKey: 'c' };
  assert.deepEqual([asGuest(cael, BRANNOC), asGuest(AVIS, BRANNOC), asGuest(BRANNOC, cael), asGuest(AVIS, cael)],
    ['n:2 n:3 n:4 n:5', 'n:1 n:2 n:3 n:4 n:5', 'n:2 n:3 n:4 n:5', 'n:1 n:2 n:4 n:5'], 'whoever laid it down sees it in anybody\'s house');
  assert.deepEqual([roomCount(doc, AVIS), roomCount(doc, BRANNOC)], [4, 3]);
  const later = structuredClone(doc);
  assert.equal(pruneCharacters(later, (id) => id === 'brannoc'), 1);
  assert.equal(keys(roomOf(later, AVIS)), 'n:1 n:2 n:4 n:5', 'the guest is erased: the host keeps it');
  forgetHome(doc, 'n:2');
  assert.deepEqual([doc.homes, doc.homesBy], [{ 'n:1': 'avis' }, {}]);
});
