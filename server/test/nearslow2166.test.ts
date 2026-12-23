// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2166: the exact bytes of a place (finding 2074) on a slow line. The real worker on a simulated line (streamfsline.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK, line, skip } from './streamfsline';

const cap = 24 << 20, at = (i: number) => i * CHUNK + 700_000;
const list = (l: ReturnType<typeof line>, near: number, urgent: number, from: number, n: number, size: number) =>
  l.post({ near, urgent, files: [l.file], meshes: [], others: Array.from({ length: n }, (_, i) => [0, at(from + i), size]), chunk: CHUNK, cap });

for (const [mbit, every] of [[2, 2000], [5, 1000]] as const) test(`2166: somebody new in view every ${every} ms, ${mbit} Mbit/s: what is fetched ahead goes on where it stopped`, { skip, timeout: 100_000 }, async () => {
  const l = line(mbit, []), N = 20, SIZE = 250_000;
  await l.read(399 * CHUNK);
  list(l, 60, 0, 0, N, SIZE);
  for (let i = 0; i < 30; i++) { await l.wait(every); list(l, 100 + i, 1, 100 + i, 1, 20_000); }
  assert.equal(l.said.find((m) => m.nearIn === 60)?.all, true, 'all of it is here'); // before: not one of the twenty
  const got = l.requests.filter((r) => r.start % CHUNK >= 700_000 && r.start < 100 * CHUNK).reduce((a, r) => a + r.got, 0);
  assert.ok(got < N * SIZE * 1.2, `${(got / 1e6).toFixed(1)} MB for ${N * SIZE / 1e6}`); // 16.8 and 19.7
  for (let i = 0; i < N; i++) assert.ok((await l.ask(at(i))).n > 0, `file ${i}: the right bytes, put together from its parts`);
});
