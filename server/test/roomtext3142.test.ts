// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3142 (finding 2054): one item taken turned the room's whole record into text three times. The text of each character's
// copy is kept between two writes now. What reaches the disk is what JSON.stringify makes, to the byte.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { CellStore, type CellDoc } from '../src/persist/cellstore';
import { CellQueue } from '../src/world/cellqueue';
import { CHECK_EVERY, NO_COPIES, textSeam, type Copy } from '../src/persist/celltext';
import { onLog } from '../src/log';
import { tmpDataDir } from './helpers';

const ROOM = 'balmora, guild of mages';
/** The same numbers every time. */
function dice(seed: number): (n: number) => number {
  let x = seed;
  return (n) => { x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff; return (x >>> 8) % n; };
}
/** The old way: the record as it was written before OT3-3142. */
function oldWay(doc: CellDoc): string { const { taken: _t, ...rest } = doc; return JSON.stringify(rest); }
function onDisk(dir: string): string {
  const db = new DatabaseSync(join(dir, 'world', 'world.db'));
  try { return (db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(ROOM) as { doc: string }).doc; } finally { db.close(); }
}
/** The first difference, not two records of a hundred kilobytes. */
function same(got: string, want: string, what: string): void {
  if (got === want) return;
  let i = 0;
  while (got[i] === want[i]) i++;
  assert.fail(`${what}: at ${i}: got ${got.slice(Math.max(0, i - 50), i + 50)}, want ${want.slice(Math.max(0, i - 50), i + 50)}`);
}
function seam(t: { after(f: () => void): void }, keepFrom: number): void {
  const was = { ...textSeam };
  Object.assign(textSeam, { keepFrom, check: false }); // the comparison is this file's own
  t.after(() => { Object.assign(textSeam, was); });
}

const chest = (i: number): string => `c:${100 + i}:1`, body = (i: number): string => `c:${900 + i}:1`, who = (i: number): string => `char-${i}`;
/** One thing that happens in a room, marked as the server marks it. Odd texts on purpose: quotes, a number for a name, a hole. */
function happen(doc: CellDoc, r: (n: number) => number, mark: (copies?: readonly Copy[]) => void): string {
  const c = chest(r(4)), p = who(r(9)), what = r(12);
  const row = doc.containers[c] ??= { items: [{ id: 'gold_001', n: 50 }, { id: 'a "quoted" \u00e9\\ thing', n: 2 }], stateSeq: 1 };
  const copy = (): { items: { id: string; n: number }[]; stateSeq: number; atH?: number } =>
    (row.views ??= {})[p] ??= { items: row.items.map((i) => ({ ...i })), stateSeq: row.stateSeq, atH: r(3) ? r(1000) / 7 : undefined };
  if (what < 4) { // a take
    const v = copy(), it = v.items[r(Math.max(1, v.items.length))];
    if (it && --it.n <= 0) v.items.splice(v.items.indexOf(it), 1);
    v.stateSeq++; mark([['c', c, p]]);
  } else if (what < 6) { // a put
    const v = copy(); v.items.push({ id: `thing_${r(20)}`, n: 1 + r(5) }); v.stateSeq++; mark([['c', c, p]]);
  } else if (what === 6) { // a body of their own, and what they put on it
    const fc = (doc.forkCorpses ??= {})[body(r(3))] ??= { items: [{ id: 'iron dagger', n: 1 }], stateSeq: 2, chars: [], at: 5 };
    const key = Object.keys(doc.forkCorpses).find((k) => doc.forkCorpses![k] === fc)!;
    if (!fc.chars.includes(p)) fc.chars.push(p);
    ((fc.views ??= {})[p] ??= { items: [], stateSeq: 2 }).items.push({ id: 'ring', n: 1 + r(3) });
    ((fc.laid ??= {})[p] ??= []).push('ring'); mark([['f', key, p]]);
  } else if (what === 7) { ((doc.taken ??= {})[`c:${r(30)}:2`] ??= []).push(p); mark(NO_COPIES);
  } else if (what === 8) { doc.doors[`c:${r(5)}:3`] = r(2) === 1; mark(NO_COPIES);
  } else if (what === 9) { // copies go, as on a plant that grew again: nothing named
    if (row.views) { delete row.views[p]; if (Object.keys(row.views).length === 0) delete row.views; }
    mark();
  } else if (what === 10) { row.items = [{ id: 'gold_001', n: r(90) }]; row.stateSeq++; mark(NO_COPIES);
  } else { delete doc.containers[c]; mark(); }
  return `${what} ${c} ${p}`;
}

for (const keepFrom of [1, 5]) {
  test(`the bytes on disk are the old ones after every one of 1500 random things (texts kept from ${keepFrom} copies on)`, async (t) => {
    seam(t, keepFrom);
    const dir = tmpDataDir(t), cells = new CellStore(dir), r = dice(7 + keepFrom), said: string[] = [], off = onLog((e) => { said.push(e.event); });
    t.after(off);
    const queue = new CellQueue({ onError: () => undefined, snapshot: (k) => cells.snapshotCell(k), restore: (k, s) => cells.restoreCell(k, s as never) });
    for (let i = 0; i < 1500; i++) {
      let did = '';
      const fails = r(15) === 0, before = JSON.stringify(await cells.get(ROOM));
      await queue.run(ROOM, async () => {
        const doc = await cells.get(ROOM);
        did = happen(doc, r, (c) => cells.markDirty(ROOM, c));
        if (fails) { happen(doc, r, (c) => cells.markDirty(ROOM, c)); throw new Error('the op fails half way'); }
      });
      const doc = await cells.get(ROOM);
      if (fails) same(JSON.stringify(doc), before, `${i}: undone after ${did}`);
      if (r(3)) continue; // several between two writes
      await cells.flushKey(ROOM);
      if (Object.keys(doc.containers).length + (doc.forkCorpses ? 1 : 0) > 0) same(onDisk(dir), oldWay(doc), `${i}: ${did}`);
      if (r(40) === 0) assert.equal(cells.evictClean(ROOM), true, 'every path named what it changed');
    }
    assert.equal(said.includes('world.cell_text_stale'), false);
    await cells.close();
  });
}

test('a path that names the wrong copy is found when the room leaves memory: what is in memory is written, and it is said', async (t) => {
  seam(t, 1);
  const dir = tmpDataDir(t), cells = new CellStore(dir), doc = await cells.get(ROOM);
  doc.containers[chest(1)] = { items: [], stateSeq: 1, views: { a: { items: [{ id: 'ring', n: 1 }], stateSeq: 1 }, b: { items: [], stateSeq: 1 } } };
  cells.markDirty(ROOM); await cells.flushKey(ROOM);
  doc.containers[chest(1)]!.views!['a']!.items = [];
  cells.markDirty(ROOM, [['c', chest(1), 'b']]); await cells.flushKey(ROOM);
  assert.match(onDisk(dir), /ring/, 'the old copy was written: this is the danger');
  const said: string[] = [], off = onLog((e) => { said.push(e.event); });
  try { assert.equal(cells.evictClean(ROOM), false, 'it stays until it is written'); } finally { off(); }
  assert.ok(said.includes('world.cell_text_stale'));
  await cells.flushKey(ROOM);
  same(onDisk(dir), oldWay(doc), 'put right');
  assert.equal(cells.evictClean(ROOM), true);
  await cells.close();
});

test('... and in a room that never leaves memory, by the plain way at every fiftieth write', async (t) => {
  seam(t, 1);
  const dir = tmpDataDir(t), cells = new CellStore(dir), doc = await cells.get(ROOM);
  doc.containers[chest(1)] = { items: [], stateSeq: 1, views: { a: { items: [{ id: 'ring', n: 1 }], stateSeq: 1 } } };
  cells.markDirty(ROOM); await cells.flushKey(ROOM);
  doc.containers[chest(1)]!.views!['a']!.items = [];
  const said: string[] = [], off = onLog((e) => { said.push(e.event); });
  try { for (let i = 0; i < CHECK_EVERY; i++) { cells.markDirty(ROOM, NO_COPIES); await cells.flushKey(ROOM); } } finally { off(); }
  assert.deepEqual(said.filter((e) => e === 'world.cell_text_stale').length, 1);
  same(onDisk(dir), oldWay(doc), 'put right');
  await cells.close();
});

test('... and before the text an op is undone by: put back, an old copy would be what the room holds', async (t) => {
  seam(t, 1);
  const dir = tmpDataDir(t), cells = new CellStore(dir), doc = await cells.get(ROOM);
  doc.containers[chest(1)] = { items: [], stateSeq: 1, views: { a: { items: [{ id: 'ring', n: 1 }], stateSeq: 1 } } };
  cells.markDirty(ROOM); await cells.flushKey(ROOM);
  doc.containers[chest(1)]!.views!['a']!.items = []; // and nobody says so
  const said: string[] = [], off = onLog((e) => { said.push(e.event); });
  let snap: ReturnType<CellStore['snapshotCell']>;
  try { for (let i = 0; i < CHECK_EVERY; i++) snap = cells.snapshotCell(ROOM); } finally { off(); }
  assert.deepEqual(said.filter((e) => e === 'world.cell_text_stale').length, 1);
  assert.equal(snap!.dirty, true, 'what is on the disk is old: it is written again, undone or not');
  cells.restoreCell(ROOM, snap);
  assert.deepEqual((await cells.get(ROOM)).containers[chest(1)]!.views!['a']!.items, [], 'the ring does not come back');
  await cells.flushKey(ROOM);
  assert.doesNotMatch(onDisk(dir), /ring/);
  await cells.close();
});

test('a row that walks into another room takes no old text along', async (t) => {
  seam(t, 1);
  const dir = tmpDataDir(t), cells = new CellStore(dir), from = await cells.get('elsewhere'), doc = await cells.get(ROOM);
  const own = { items: [{ id: 'ring', n: 2 }], stateSeq: 1 };
  from.containers[chest(1)] = { items: [], stateSeq: 1, views: { a: own } };
  cells.markDirty('elsewhere'); await cells.flushKey('elsewhere');
  doc.containers[chest(1)] = from.containers[chest(1)]!; delete from.containers[chest(1)];
  own.items[0]!.n = 1;
  cells.markDirty(ROOM, [['c', chest(1), 'a']]); await cells.flushKey(ROOM);
  same(onDisk(dir), oldWay(doc), 'the ring that is left');
  await cells.close();
});

test('people long away lose their copies in a room that is never empty too, by the rule of a room that is read again', async (t) => {
  const dir = tmpDataDir(t), cells = new CellStore(dir), doc = await cells.get(ROOM);
  cells.setCharacterIdle((c) => c !== 'here');
  const less = { items: [{ id: 'gold_001', n: 1 }], stateSeq: 2 };
  doc.containers[chest(1)] = { items: [{ id: 'gold_001', n: 9 }], stateSeq: 1, views: { here: { ...less }, away: { ...less }, keeper: { items: [{ id: 'gold_001', n: 1 }, { id: 'my sword', n: 1 }], stateSeq: 2 } } };
  cells.markDirty(ROOM); await cells.flushKey(ROOM);
  assert.equal(cells.tidyLoaded(ROOM), 1);
  assert.deepEqual(Object.keys(doc.containers[chest(1)]!.views!), ['here', 'keeper'], 'what somebody PUT there stays');
  await cells.flushKey(ROOM);
  same(onDisk(dir), oldWay(doc), 'written');
  await cells.close();
});
