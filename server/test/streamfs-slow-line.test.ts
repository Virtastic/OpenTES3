// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 668: the cell being loaded is fetched four pieces at a time beside the game's own read. On a slow
// line those four took four fifths of it: each ran out of its 20 s with nothing to show, the game's read
// ran out of its 48 s and failed, and what had arrived was thrown away. Runs the real worker source on a
// simulated line (streamfsline.ts).

import test from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK, line, skip } from './streamfsline';

const N = 12, all = Array.from({ length: N }, (_, i) => i * CHUNK);
const alone = (mbit: number) => CHUNK * 8 / (mbit * 1e6) * 1000; // ms for one piece with the line to itself

for (const mbit of [0.5, 1, 2, 3, 5, 20]) {
  test(`finding 668: a cell of ${N} pieces loads at the speed of the line: ${mbit} Mbit/s`, { skip }, async () => {
    const l = line(mbit, []);
    await l.read(100 * CHUNK); // the line's speed is known by then: the boot reads 100 MB
    l.requests.length = 0;
    l.prefetch(all, true);
    const t = l.now(), reads = [];
    for (const s of all) reads.push(await l.read(s));
    const got = reads.map((r) => (r.ms / 1000).toFixed(1) + (r.ok ? '' : ' FAILED')).join(', ');
    assert.ok(reads.every((r) => r.ok), got);
    const took = (l.now() - t) / (N * alone(mbit));
    assert.ok(took < 1.12, `${took.toFixed(2)} times the line's own time: ${got}`);
    const sent = l.requests.reduce((n, r) => n + r.got, 0) / (N * CHUNK);
    assert.ok(sent < 1.05, `${sent.toFixed(2)} times the bytes`);
  });
}

test('finding 668: a fast line still carries four pieces at a time', { skip }, async () => {
  const l = line(50, []);
  await l.read(100 * CHUNK);
  l.prefetch(all, true);
  await l.wait(200);
  assert.equal(l.requests.length - 1, 4);
});

test('finding 668: what arrived before a request was cut off is kept: the next one asks for the rest', { skip }, async () => {
  const l = line(1, []);
  l.prefetch([0], false); // in the background: gives way to the game's read
  await l.wait(10_000);
  await l.read(CHUNK);
  await l.wait(30_000);
  const mine = l.requests.filter((r) => r.start < CHUNK);
  assert.ok(mine.length > 1 && mine[0]!.cut, 'it gave way');
  assert.equal(l.flags[0], 1, 'stored in the end');
  assert.ok(mine.reduce((n, r) => n + r.got, 0) < CHUNK * 1.05, `asked for from ${mine.map((r) => r.start)}`);
});

test('finding 668: the boot fetches its pieces on a slow line too, instead of four that never finish', { skip }, async () => {
  const l = line(1, []);
  l.preload(all);
  await l.wait(N * alone(1) * 1.2 + 10_000);
  const have = l.said.filter((m) => m.preload && m.buf).length;
  assert.equal(have, N, `${have} of ${N} pieces arrived`);
});

test('finding 668: the worker says which pieces it could not get', { skip }, async () => {
  const l = line(0.05, []); // 2 MB in 5.6 minutes: past every budget
  l.prefetch([0], false);
  await l.wait(200_000);
  assert.deepEqual(l.said.find((m) => m.prefetched)?.lost, ['m.bsa:0']);
});
