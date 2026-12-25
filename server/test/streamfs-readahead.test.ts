// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 667: a file read piece after piece (a song, an archive's directory) has its next piece fetched
// ahead. That read-ahead looked for the piece in the Cache API only. Since the chunk store is a file
// (OPFS), what is on the device is there: every piece was downloaded again, and the game's read of
// it waited up to 3 s for that download before it looked in the store.

import test from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK, line, skip } from './streamfsline';

const at = (i: number) => i * CHUNK;

test('finding 667: a piece that is on this device is not downloaded by the read-ahead, nor waited for', { skip }, async () => {
  const l = line(2, [at(0), at(1), at(2)]);
  const ms = [];
  for (const i of [0, 1, 2]) ms.push((await l.read(at(i), i < 2)).ms);
  assert.deepEqual(l.requests.map((r) => r.start / CHUNK), [], 'nothing is fetched');
  assert.ok(Math.max(...ms) < 50, `blocked for ${ms.map(Math.round).join(', ')} ms`);
});

test('finding 667: the read-ahead of a piece that is not here still saves the game the wait, and is fetched once', { skip }, async () => {
  for (const stored of [undefined, []]) {
    const l = line(20, stored);
    await l.read(at(0), true);
    await l.wait(3000);
    const r = await l.read(at(1));
    assert.ok(r.ok && r.ms < 200, `${stored ? 'file store' : 'Cache API'}: ${Math.round(r.ms)} ms`);
    assert.deepEqual(l.requests.map((q) => q.start / CHUNK), [0, 1]);
  }
});

test('finding 667: a game that catches up with the read-ahead takes that download over', { skip }, async () => {
  const l = line(2, []);
  await l.read(at(0), true);
  const r = await l.read(at(1));
  assert.ok(r.ok);
  assert.deepEqual(l.requests.map((q) => q.start / CHUNK), [0, 1], 'one request for each piece');
  assert.ok(r.ms < 9000, `${Math.round(r.ms)} ms for a piece the line carries in 8.4 s`);
});
