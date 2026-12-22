// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-508: per-character pickups (`doc.taken`, OT3-165) live in their own world.db rows (migration
// 004-taken). In memory the doc still carries `taken`; a flush writes the doc without it and only
// the rows that changed, so a popular cell's doc stops growing with every character that loots it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { CellStore, readFullCellDoc, type CellDoc } from '../src/persist/cellstore';
import { tmpDataDir } from './helpers';

const CELL = 'Balmora, Hlaalo Manor';
const dbOf = (dir: string) => new DatabaseSync(join(dir, 'world', 'world.db'));
const rawDoc = (db: DatabaseSync, cellKey = CELL): string => (db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(cellKey) as { doc: string }).doc;
const rows = (db: DatabaseSync, cellKey = CELL): string[] =>
  (db.prepare('SELECT refKey, charId FROM taken WHERE cellKey = ? ORDER BY rowid').all(cellKey) as { refKey: string; charId: string }[]).map((r) => `${r.refKey} ${r.charId}`);

test('OT3-508: the doc is written without taken; the pickups are rows; a reload folds them back', async () => {
  const dir = tmpDataDir();
  const cs = new CellStore(dir);
  await cs.ready();
  const doc = await cs.get(CELL);
  doc.locks['c:9:1'] = null;
  doc.taken = { 'c:1:1': ['a', 'b'], 'c:2:1': ['b'] };
  cs.markDirty(CELL);
  await cs.flushAll();
  const db = dbOf(dir);
  assert.equal('taken' in JSON.parse(rawDoc(db)), false);
  assert.deepEqual(rows(db), ['c:1:1 a', 'c:1:1 b', 'c:2:1 b']);
  assert.deepEqual(readFullCellDoc(db, CELL, rawDoc(db)).taken, { 'c:1:1': ['a', 'b'], 'c:2:1': ['b'] });

  // Incremental: one more take writes one row; the earlier rows are not rewritten.
  const ids = () => (db.prepare('SELECT rowid AS r FROM taken WHERE cellKey = ? ORDER BY rowid').all(CELL) as { r: number }[]).map((x) => x.r);
  const before = ids();
  doc.taken['c:2:1']!.push('c');
  cs.markDirty(CELL);
  await cs.flushAll();
  assert.deepEqual(ids().slice(0, 3), before);
  assert.deepEqual(rows(db), ['c:1:1 a', 'c:1:1 b', 'c:2:1 b', 'c:2:1 c']);
  await cs.close();

  const again = new CellStore(dir);
  const back = await again.get(CELL);
  assert.deepEqual(back.taken, { 'c:1:1': ['a', 'b'], 'c:2:1': ['b', 'c'] });
  assert.deepEqual(back.locks, { 'c:9:1': null });
  // Evicted clean and reloaded: the same.
  assert.equal(again.evictClean(CELL), true);
  assert.deepEqual((await again.get(CELL)).taken, { 'c:1:1': ['a', 'b'], 'c:2:1': ['b', 'c'] });
  // OT3-709: a reset keeps the per-character pickups (forgetting them offered a unique floor item
  // back to its taker): the rows stay.
  await again.resetCell(CELL);
  assert.deepEqual(rows(db), ['c:1:1 a', 'c:1:1 b', 'c:2:1 b', 'c:2:1 c']);
  await again.close();
  db.close();
});

test('OT3-508: doc size before/after: a 100-ref cell looted by 200 characters', async () => {
  const dir = tmpDataDir();
  const cs = new CellStore(dir);
  const doc = await cs.get(CELL);
  doc.containers['c:5:1'] = { items: [{ id: 'gold_001', n: 25 }], stateSeq: 1 };
  doc.taken = {};
  for (let r = 0; r < 100; r++) doc.taken[`c:${1000 + r}:1`] = Array.from({ length: 200 }, (_, i) => `char-${String(i).padStart(6, '0')}`);
  cs.markDirty(CELL);
  await cs.flushAll();
  const inlineBytes = JSON.stringify(doc).length; // what the doc was before OT3-508
  const db = dbOf(dir);
  const storedBytes = rawDoc(db).length;
  console.log(JSON.stringify({ event: 'ot3_508.doc_bytes', entries: 20_000, inlineBytes, storedBytes }));
  assert.ok(inlineBytes > 250_000, `inline ${inlineBytes}`);
  assert.ok(storedBytes < 300, `stored ${storedBytes}`);
  assert.equal((db.prepare('SELECT count(*) AS n FROM taken WHERE cellKey = ?').get(CELL) as { n: number }).n, 20_000);
  // One more character's take: the doc stays the same size.
  doc.taken['c:1000:1']!.push('newcomer');
  cs.markDirty(CELL);
  await cs.flushAll();
  assert.equal(rawDoc(db).length, storedBytes);
  await cs.close();
  const back = await new CellStore(dir).get(CELL);
  assert.equal(Object.values(back.taken!).reduce((n, ids) => n + ids.length, 0), 20_001);
  db.close();
});

test('OT3-508: migration 004-taken moves inline pickups into rows and strips the docs', async () => {
  const dir = tmpDataDir();
  let cs = new CellStore(dir);
  (await cs.get(CELL)).locks['c:9:1'] = 5;
  cs.markDirty(CELL);
  await cs.close();
  // A pre-OT3-508 world.db: pickups inline, no taken table.
  const db = dbOf(dir);
  db.exec("DROP TABLE taken; DELETE FROM schema_migrations WHERE name = '004-taken'");
  db.prepare('UPDATE cells SET doc = ? WHERE cellKey = ?').run(JSON.stringify({ placed: {}, deleted: [], moved: {}, locks: { 'c:9:1': 5 }, doors: {}, containers: {},
    taken: { 'c:1:1': ['x', 'y'], 'c:3:1': ['y'] } } satisfies CellDoc), CELL);
  db.prepare('INSERT INTO cells (cellKey, doc) VALUES (?, ?)').run('other', JSON.stringify({ placed: {}, deleted: [], moved: {}, locks: {}, doors: {}, containers: {} }));
  assert.deepEqual(readFullCellDoc(db, CELL, rawDoc(db)).taken, { 'c:1:1': ['x', 'y'], 'c:3:1': ['y'] }, 'no table yet: the doc as is');
  cs = new CellStore(dir);
  assert.equal('taken' in JSON.parse(rawDoc(db)), false);
  assert.deepEqual(rows(db), ['c:1:1 x', 'c:1:1 y', 'c:3:1 y']);
  assert.equal('taken' in JSON.parse(rawDoc(db, 'other')), false);
  const back = await cs.get(CELL);
  assert.deepEqual(back.taken, { 'c:1:1': ['x', 'y'], 'c:3:1': ['y'] });
  assert.deepEqual(back.locks, { 'c:9:1': 5 });
  await cs.close();
  db.close();
});

test('OT3-508: a doc an older build wrote since (inline taken) is merged with its rows, then stripped', async () => {
  const dir = tmpDataDir();
  let cs = new CellStore(dir);
  const doc = await cs.get(CELL);
  doc.taken = { 'c:1:1': ['a'] };
  cs.markDirty(CELL);
  await cs.close();
  const db = dbOf(dir);
  // The older build did not see row 'c:1:1 a' and recorded a new pickup inline.
  db.prepare('UPDATE cells SET doc = ? WHERE cellKey = ?').run(JSON.stringify({ ...JSON.parse(rawDoc(db)), taken: { 'c:2:1': ['b'] } }), CELL);
  cs = new CellStore(dir);
  assert.deepEqual((await cs.get(CELL)).taken, { 'c:1:1': ['a'], 'c:2:1': ['b'] });
  await cs.flushAll();
  assert.equal('taken' in JSON.parse(rawDoc(db)), false);
  assert.deepEqual(rows(db), ['c:1:1 a', 'c:2:1 b']);
  await cs.close();
  db.close();
});

test('OT3-508: an erased character\'s pickup rows go when the cell loads', async () => {
  const dir = tmpDataDir();
  let cs = new CellStore(dir);
  const doc = await cs.get(CELL);
  doc.taken = { ring: ['gone', 'kept'], cup: ['gone'] };
  cs.markDirty(CELL);
  await cs.close();
  cs = new CellStore(dir);
  cs.setErasedCheck((id) => id === 'gone');
  assert.deepEqual((await cs.get(CELL)).taken, { ring: ['kept'] });
  await cs.flushAll();
  const db = dbOf(dir);
  assert.deepEqual(rows(db), ['ring kept']);
  await cs.close();
  db.close();
});

test('OT3-508: a content-list change re-keys the pickup rows, loaded cell or not', async () => {
  const dir = tmpDataDir();
  let cs = new CellStore(dir);
  await cs.ready();
  cs.setContentList(['Morrowind.esm', 'Tribunal.esm']);
  const a = await cs.get(CELL);
  a.taken = { 'c:1:0': ['p'], 'c:2:1': ['q'] };
  cs.markDirty(CELL);
  const b = await cs.get('loaded');
  b.taken = { 'c:7:1': ['r'] };
  cs.markDirty('loaded');
  await cs.close();
  cs = new CellStore(dir);
  await cs.ready();
  await cs.get('loaded'); // cached; CELL is not
  // Tribunal moves to index 0; Morrowind.esm is gone, so its keys are dropped.
  assert.deepEqual(cs.setContentList(['Tribunal.esm', 'Bloodmoon.esm']), { changed: 2, dropped: 1 });
  await cs.flushAll();
  const db = dbOf(dir);
  assert.deepEqual(rows(db), ['c:2:0 q']);
  assert.deepEqual(rows(db, 'loaded'), ['c:7:0 r']);
  assert.equal('taken' in JSON.parse(rawDoc(db)), false);
  assert.deepEqual((await cs.get(CELL)).taken, { 'c:2:0': ['q'] });
  await cs.close();
  db.close();
});

test('OT3-508: a write that rolls back leaves the rows to be written again', async () => {
  const dir = tmpDataDir();
  const cs = new CellStore(dir);
  const doc = await cs.get(CELL);
  doc.taken = { 'c:1:1': ['a'] };
  cs.markDirty(CELL);
  // A commit whose intent insert fails rolls the cell back with it (persist/atomic.ts).
  const db = dbOf(dir);
  db.exec('CREATE TRIGGER no_intent BEFORE INSERT ON intent BEGIN SELECT RAISE(ABORT, \'boom\'); END');
  assert.throws(() => cs.commitWithIntent([CELL], 'test', '[]'), /boom/);
  assert.deepEqual(rows(db), []);
  db.exec('DROP TRIGGER no_intent');
  await cs.flushAll();
  assert.deepEqual(rows(db), ['c:1:1 a']);
  await cs.close();
  db.close();
});
