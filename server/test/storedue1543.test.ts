// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1543: when the stored pieces are confirmed (settle() of play/streamfs.js, finding 1664). The real worker, on a
// clock of its own (streamfsline.ts), with a disk whose flush takes 100 ms.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Worker as Thread } from 'node:worker_threads';
import { CHUNK, line, skip } from './streamfsline';

const here = Array.from({ length: 100 }, (_, i) => i * CHUNK);

test('1543: a piece stored twice does not end the waiting for a quiet moment for the rest of the session', { skip }, async () => {
  const log: string[] = [], w = line(200, here, undefined, { flushMs: 100, log });
  w.prefetch([100 * CHUNK], false);
  w.warm(101); // the same piece, by the background fill, which joins nobody
  await w.wait(20_000);
  assert.equal(log.filter((l) => l === 'data 100').length, 2, 'the case: both have stored it');
  assert.equal(log.filter((l) => l === 'flush').length, 1);
  await w.wait(150_000);
  log.length = 0;
  for (let i = 0; i < 10; i++) { w.prefetch([(110 + i) * CHUNK], false); await w.wait(2500); } // no read, more keeps coming
  assert.ok(log.filter((l) => l.startsWith('data')).length >= 9);
  assert.equal(log.filter((l) => l === 'flush').length, 0, 'nothing is flushed while more is coming');
  await w.wait(15_000);
  assert.equal(log.filter((l) => l === 'flush').length, 1, 'one flush for all of them');
});

test('1543: a game that reads something every second for half an hour keeps what it downloaded', { skip }, async () => {
  const log: string[] = [], w = line(200, here, undefined, { flushMs: 100, log });
  w.prefetch(Array.from({ length: 20 }, (_, i) => (100 + i) * CHUNK), true);
  for (let i = 0; i < 1800; i++) { await w.read((i % 60) * CHUNK); await w.wait(1000); }
  for (let i = 100; i < 120; i++) assert.equal(w.flags[i], 1, `piece ${i} is flagged`);
});

test('1543: the page sees how many pieces are due, and none once they are flagged', { skip }, async () => {
  const w = line(200, here, undefined, { flushMs: 100, log: [] });
  w.prefetch([100, 101, 102].map((i) => i * CHUNK), true);
  await w.wait(1500);
  assert.equal(w.due(), 3);
  w.leave();
  await w.wait(10);
  assert.deepEqual([w.due(), w.flags[100], w.flags[102]], [0, 1, 1]);
});

/** StreamFS.release() of a page whose worker has `due` pieces and answers `left` after `ms` (undefined: never): how long it took. */
async function leave(due: number, ms?: number) {
  const worker = new Thread(`const { parentPort: p } = require('node:worker_threads'); let c;
    p.on('message', (m) => { if (m.init) { c = new Int32Array(m.ctrl); c[13] = ${due}; Atomics.add(c, 7, 1); p.postMessage('up'); }
      if (m.left && ${ms ?? -1} >= 0) setTimeout(() => Atomics.store(c, 13, 0), ${ms ?? 0}); });`, { eval: true });
  const up = new Promise((k) => worker.once('message', k));
  let ctrl!: Int32Array;
  class PageWorker { postMessage(m: any) { if (m.init) ctrl = new Int32Array(m.ctrl); worker.postMessage(m); } }
  const window: Record<string, any> = { __omwLruDefault: 48 }, location = { href: 'https://h/', origin: 'https://h', search: '' };
  new Function('window', 'self', 'location', 'navigator', 'Worker', 'Blob', 'URL', readFileSync(join(process.cwd(), '..', 'play', 'streamfs.js'), 'utf8'))(
    window, { crossOriginIsolated: true }, location, {}, PageWorker, class {}, Object.assign(class extends URL {}, { createObjectURL: () => 'blob:x' }));
  window.StreamFS.init();
  await up;
  const t = performance.now();
  window.StreamFS.release();
  const took = performance.now() - t, left = Atomics.load(ctrl, 13);
  await worker.terminate();
  return { took, left };
}

test('1543: a page that goes away stays until its worker has confirmed them, 0.4 s at most', { skip }, async () => {
  const slow = await leave(12, 60), hung = await leave(12), none = await leave(0);
  assert.ok(slow.left === 0 && slow.took >= 50, `waited for the worker: ${JSON.stringify(slow)}`);
  assert.ok(hung.took >= 390 && hung.took < 1500, `a worker that does not answer: ${hung.took} ms`);
  assert.ok(none.took < 50, `nothing due: ${none.took} ms`);
});
