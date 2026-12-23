// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2088: a server or a CDN that answers a request for a few bytes with the whole file (200, not 206). For the exact bytes of a place up
// to sixteen of them came at once, each kept in memory from the file's first byte on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK, line, skip } from './streamfsline';

test('2088: the exact bytes of a place answered with the whole file: given up at once, and the game reads the old way', { skip, timeout: 60_000 }, async () => {
  const l = line(100, []), at = (i: number) => (5 + i) * CHUNK + 700_000;
  await l.read(399 * CHUNK);
  l.version.whole = true;
  const from = l.requests.length, t = l.now();
  l.post({ near: 60, urgent: 1, files: [l.file], meshes: [], others: Array.from({ length: 40 }, (_, i) => [0, at(i), 100_000]), chunk: CHUNK, cap: 24 << 20 });
  await l.run(() => l.said.some((m) => m.nearIn === 60));
  const q = l.requests.slice(from), got = q.reduce((n, r) => n + r.got, 0);
  assert.ok(got < 4 << 20, `${(got / 1e6).toFixed(0)} MB came for 4 MB`);
  assert.ok(q.length <= 16 && l.now() - t < 2000, `${q.length} requests, ${l.now() - t} ms`);
  const end = l.said.find((m) => m.nearIn === 60)!;
  assert.equal(end.all, false, 'nobody is told that the place is here');
  assert.equal(end.held, 0, 'and nothing of it is held');
  assert.equal((await l.ask(at(3))).n, 0, 'the page reads the piece');
});
