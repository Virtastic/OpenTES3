// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3142 (finding 2054), through a server: how often one take turns the room's record into text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import type { CellStore } from '../src/persist/cellstore';
import { CHESTS, start } from './everyplace';

test('a take in a room a thousand people have looted makes the room\'s text once, for the second file (it was made three times over)', async (t) => {
  // Not there before OT3-3142: this file shows what that cost. Under node:test every text is compared with the plain one; not here.
  const text = await import('../src/persist/celltext').catch(() => undefined);
  if (text) { const was = { ...text.textSeam }; Object.assign(text.textSeam, { keepFrom: 16, check: false }); t.after(() => { Object.assign(text.textSeam, was); }); }
  const m = await start(t, 'Textcount', { warmMoves: false, opFirst: false }, { pack: [], chest: [{ id: 'gold_001', n: 40 }, { id: 'ring', n: 5 }] });
  const [no, cell] = CHESTS[0]!;
  const cells = (m.w.server.world as unknown as { cells: CellStore }).cells, row = (await cells.get(cell)).containers[`c:${no}:1`]!;
  row.views = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`somebody-${i}`, { items: [{ id: 'gold_001', n: i }, { id: `thing_${i}`, n: 1 }, { id: 'ring', n: 5 }], stateSeq: 2 }]));
  cells.markDirty(cell);
  await m.take(no, 'gold_001', 1); // the first one makes them all, once
  await m.w.server.flush(); // ... and both files are synced
  const real = JSON.stringify;
  let whole = 0, bytes = 0;
  JSON.stringify = ((v: unknown, r?: never, sp?: never) => {
    const s = real(v, r, sp) as string | undefined;
    if (s?.includes('somebody-500') && s.includes('somebody-900')) whole++;
    if (s?.includes('gold_001')) bytes += s.length;
    return s;
  }) as typeof JSON.stringify;
  try { await m.take(no, 'gold_001', 3); } finally { JSON.stringify = real; }
  const now = await cells.get(cell);
  assert.equal(now.containers[`c:${no}:1`]!.views![m.charId]!.items.find((i) => i.id === 'gold_001')!.n, 36, 'it was taken');
  // Once: the text that is there is put into the redo record, as it is (persist/atomic.ts).
  assert.equal(whole, 1, `the room's record was turned into text ${whole} times for one take`);
  assert.ok(bytes < real(now).length * 1.5, `${bytes} bytes of text for a record of ${real(now).length}`);
  await cells.flushKey(cell);
  const db = new DatabaseSync(join(m.w.dataDir, 'world', 'world.db'));
  const disk = (db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(cell) as { doc: string }).doc;
  db.close();
  const { taken: _t, ...rest } = now;
  assert.ok(disk === real(rest), 'and what is on disk is the room');
});
