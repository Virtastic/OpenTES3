// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1932 (OT3-3068): THE BACKGROUND STOPPED FOR GOOD. On a line measured as slow only the first of the four lanes of an urgent
// request may fetch. When that one had run out of work and a model fetched by another then named its textures, nobody fetched them, the
// request never ended, and everything that is fetched ahead waits for urgent ones: nothing came any more for the rest of the visit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CHUNK, line, skip } from './streamfsline';

const MODEL = CHUNK + 5000, TEX = [6, 9];
function start(mbit: number) {
  const g = line(mbit, [0], undefined, undefined, TEX.map((_, i) => [MODEL + 1000 * (i + 1), `tx_${i}.dds`]));
  const { pkey, key, url, size } = g.file;
  g.post({ texDir: { srcs: [{ url, pkey, key, size }], names: TEX.map((_, i) => `textures/tx_${i}.dds`).join('|'), where: new Float64Array(TEX.flatMap((p) => [0, p * CHUNK + 10, 500])) } });
  // Two pieces of a place being entered: the first is on the device, the second holds the model.
  g.post({ prefetch: 1, id: 1, urgent: 1, chunk: CHUNK, files: [{ ...g.file, offs: [0, CHUNK] }], meshes: [[0, MODEL, 4000]] });
  g.post({ prefetch: 1, id: 2, chunk: CHUNK, files: [{ ...g.file, offs: [20 * CHUNK] }], meshes: [] });
  const done = (id: number) => g.said.some((m) => m.prefetched === id);
  /** The time until `ok`, in seconds; it gives up after 5 minutes. */
  const until = async (ok: () => boolean) => { const t = g.now(); await g.run(() => ok() || g.now() - t > 300_000); return ok() ? (g.now() - t) / 1000 : Infinity; };
  return { ...g, done, until, pieces: () => g.requests.map((r) => r.start / CHUNK) };
}

for (const mbit of [2, 4, 5]) test(`finding 1932: at ${mbit} Mbit/s the textures are fetched, the request ends, and the background goes on`, { skip }, async () => {
  const g = start(mbit), four = 4 * CHUNK * 8 / (mbit * 1e6);
  const s = await g.until(() => g.done(1) && g.done(2));
  assert.ok(s < four * 1.3 + 2, `${s} s for four pieces that take ${four.toFixed(0)} s`);
  assert.equal(g.pieces()[0], 1);
  assert.deepEqual(g.pieces().slice(1, 3).sort((a, b) => a - b), TEX);
  assert.deepEqual(g.pieces().slice(3), [20], 'the background last, nothing twice');
});

test('finding 1932: on a slow line still one at a time, on a fast one several', { skip }, async () => {
  const most = (r: { at: number; got: number }[], mbit: number) => Math.max(...r.map((a) => r.filter((b) => b.at <= a.at && b.at + b.got * 8 / (mbit * 1000) > a.at).length));
  const slow = start(4);
  await slow.until(() => slow.done(2));
  assert.equal(most(slow.requests.slice(1), 4), 1);
  const fast = line(100, []);
  fast.prefetch([0, 1, 2, 3, 4, 5].map((i) => i * CHUNK), true);
  await fast.run(() => fast.said.some((m) => m.prefetched === 1));
  const n = most(fast.requests, 100);
  assert.ok(n >= 2 && n <= 4, `${n} at once on a fast one`);
});
