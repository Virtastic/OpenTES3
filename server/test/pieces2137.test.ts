// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2137, from the review: a whole piece of the place being entered, on a line with no room for two fetches.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK, line, skip } from './streamfsline';

type L = ReturnType<typeof line>;
const P = 300 * CHUNK;
const near = (l: L, id: number, urgent: number, from = 0, n = 10) => l.post({ near: id, urgent, files: [l.file], meshes: [], others: Array.from({ length: n }, (_, i) => [0, (from + i) * CHUNK + 900_000, 60_000]), chunk: CHUNK, cap: 24 << 20 });
const want = (l: L, id: number) => l.post({ prefetch: 1, id, urgent: 1, chunk: CHUNK, files: [{ ...l.file, offs: [P] }], meshes: [] });
const said = (l: L, id: number) => l.said.find((m) => m.prefetched === id), asked = (l: L) => l.requests.filter((r) => r.start >= P && r.start < P + CHUNK);

for (const status of [404, 503]) test(`2137: a piece refused with ${status} is given up, named as lost, and comes when it is named again`, { skip, timeout: 60_000 }, async () => {
  const l = line(2, []);
  await l.read(399 * CHUNK);
  l.broken.set(P, status);
  near(l, 60, 0); want(l, 1);
  await l.run(() => !!said(l, 1));
  assert.deepEqual(said(l, 1)!.lost, ['m.bsa:' + P]);
  assert.ok(asked(l).length <= 4, `${asked(l).length} requests`);
  l.broken.clear();
  want(l, 2);
  await l.run(() => !!said(l, 2));
  assert.deepEqual(said(l, 2)!.lost, []);
  assert.ok(l.flags[300], 'the piece came');
});

test('2137: a piece under way gives way to a place being entered, and goes on where it was', { skip, timeout: 60_000 }, async () => {
  const l = line(2, []);
  await l.read(399 * CHUNK);
  want(l, 1);
  await l.wait(2000);
  const t = l.now();
  near(l, 61, 1);
  await l.wait(200);
  assert.ok(asked(l).every((r) => r.cut), 'it stops');
  await l.run(() => l.said.some((m) => m.nearIn === 61));
  assert.ok(!asked(l).some((r) => r.at > t), 'and does not begin while the exact bytes come');
  await l.run(() => !!said(l, 1));
  assert.ok(l.flags[300]);
  assert.ok(asked(l).length <= 3 && asked(l).at(-1)!.start > P, 'with what it had');
});

for (const first of ['the read', 'the place'] as const) test(`2137: the game and a place being entered want the same piece, ${first} first; the read is let go: the place still gets it`, { skip, timeout: 60_000 }, async () => {
  const l = line(2, []);
  await l.read(399 * CHUNK);
  near(l, 60, 0);
  if (first === 'the place') { want(l, 1); want(l, 2); await l.wait(100); }
  const r = await l.readAt(P + 700_000);
  assert.ok(r.ok);
  if (first === 'the read') { want(l, 1); want(l, 2); await l.wait(100); }
  r.drop();
  await l.run(() => !!said(l, 1) && !!said(l, 2));
  assert.deepEqual([...said(l, 1)!.lost, ...said(l, 2)!.lost], []);
  assert.ok(l.flags[300], 'the piece came');
  assert.ok(asked(l).length <= 6, `${asked(l).length} requests`);
});
