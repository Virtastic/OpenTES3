// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2154: sixteen private copies stand in a cell at most. When one player's quest person was no longer needed there
// and another's was, in the same look, the newcomer's was refused and the free place stayed empty until something else changed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { MAX_VARIANTS_PER_CELL } from '../src/phase/variants';
import { tmpDataDir } from './helpers';

test('finding 2154: the place of a quest person who has gone is the next one\'s at once', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const w = server.world, HALL = 'thirsk', WHO = 'c:77:2';
  w.arrivalFor = () => ({ from: '-20,20', pos: [1, 2, 3], rot: [0, 0, 0] }) as never;
  const look = (from: number, to: number): string[] => {
    const keys = Array.from({ length: to - from }, (_, i) => `k${String(from + i).padStart(2, '0')}`);
    (w as unknown as { withPeerView(c: string, b: object, o: object): void }).withPeerView(HALL, { enabled: [], disabled: [], placed: [] },
      Object.fromEntries(keys.map((k) => [k, { enabled: [], disabled: [], arrived: [WHO] }])));
    return w.variants.inCell(HALL).map((v) => v.phase);
  };
  assert.equal(look(0, MAX_VARIANTS_PER_CELL).length, MAX_VARIANTS_PER_CELL);
  const now = look(1, MAX_VARIANTS_PER_CELL + 1); // the first has left, a seventeenth has come
  assert.ok(!now.includes('k00'));
  assert.ok(now.includes(`k${MAX_VARIANTS_PER_CELL}`), now.join());
  assert.equal(look(1, MAX_VARIANTS_PER_CELL + 3).length, MAX_VARIANTS_PER_CELL, 'still sixteen');
});
