// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1664: each piece fetched ahead was flushed to the disk by the worker the game's reads go through, and the
// game stood still for it. The real worker, on a clock of its own (streamfsline.ts), with a disk whose flush takes 100 ms.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { CHUNK, line, skip } from './streamfsline';

const N = 20, ahead = Array.from({ length: N }, (_, i) => (100 + i) * CHUNK), here = Array.from({ length: 60 }, (_, i) => i * CHUNK);
async function walk(each: boolean) {
  const log: string[] = [], w = line(200, here, undefined, { flushMs: 100, log, each });
  await w.read(0); // the store is open
  w.prefetch(ahead, false);
  let held = 0, worst = 0;
  for (let i = 1; i < 60; i++) { // the game reads what the device holds, twenty times a second
    const due = w.now() + 50;
    await w.wait(50);
    // A flush holds the worker and so this clock: the game asked at `due` and is heard only now.
    const ms = w.now() - due, r = await w.read(i * CHUNK);
    assert.ok(r.ok);
    if (ms + r.ms >= 5) held++;
    worst = Math.max(worst, ms + r.ms);
  }
  return { w, log, held, worst };
}

test('1664: a read from the device does not wait for the flush of what is being stored', { skip }, async () => {
  const before = await walk(true), now = await walk(false);
  assert.ok(before.held >= 5 && before.worst >= 100, `?storeflush=1 shows the fault: ${before.held} reads held up, ${before.worst} ms`);
  assert.ok(now.log.filter((l) => l.startsWith('data')).length >= 5, 'as much is stored meanwhile');
  assert.ok(now.held === 0 && now.worst < 5, `${now.held} reads held up, ${now.worst} ms`);
});

test('1664: what was stored is flagged once the data is flushed, in one go, when the game has been quiet', { skip }, async () => {
  const { w, log } = await walk(false);
  await w.wait(20_000);
  const data = log.filter((l) => l.startsWith('data')).map((l) => l.slice(5));
  assert.equal(data.length, N, 'all of it was stored');
  assert.equal(log.filter((l) => l.startsWith('flush')).length, 1, `one flush: ${log.filter((l) => l.startsWith('flush'))}`);
  const at = log.indexOf('flush');
  for (const i of data) {
    assert.ok(log.indexOf(`data ${i}`) < at && log.indexOf(`flag ${i}`) > at, `piece ${i}: data, flush, flag`);
    assert.equal(w.flags[+i], 1);
  }
});

test('1664: a piece is read from the store before it is flushed', { skip }, async () => {
  const w = line(200, here, undefined, { flushMs: 100, log: [] });
  w.prefetch(ahead.slice(0, 1), true);
  await w.wait(1500);
  assert.equal(w.flags[100], 0, 'not flagged yet');
  const n = w.requests.length;
  assert.deepEqual(await w.read(ahead[0]!), { ms: 0, ok: true });
  assert.equal(w.requests.length, n, 'nothing is downloaded again');
});

test('1664: a game that never rests: flushed after two minutes all the same, at the first two seconds without a read', { skip }, async () => {
  const log: string[] = [], w = line(200, here, undefined, { flushMs: 100, log });
  w.prefetch(ahead, false);
  for (let i = 0; i < 300; i++) { await w.read((i % 60) * CHUNK); await w.wait(500); if (i % 20 === 0) w.prefetch([(200 + i / 20) * CHUNK], false); }
  assert.ok(!log.includes('flush'), 'not while it reads');
  await w.wait(2600);
  assert.ok(log.includes('flush') && w.flags[100] === 1, log.filter((l) => !l.startsWith('data')).join());
});

test('1664: a page that goes away flags what it has, before it closes the files', { skip }, async () => {
  const log: string[] = [], w = line(200, here, undefined, { flushMs: 100, log });
  w.prefetch(ahead.slice(0, 3), true);
  await w.wait(1500);
  w.leave();
  await w.wait(10);
  assert.deepEqual(log.filter((l) => !l.startsWith('data')), ['flush', 'flag 100', 'flag 101', 'flag 102', 'close', 'close map']);
});

test('1664: behind the loading screen each piece is flushed and flagged at once, and the page says when that ends', { skip }, async () => {
  const log: string[] = [], w = line(200, here, undefined, { flushMs: 100, log, each: true });
  w.prefetch(ahead.slice(0, 2), true);
  await w.wait(1500);
  assert.deepEqual(log, ['data 100', 'flush', 'flag 100', 'data 101', 'flush', 'flag 101']);
  srcMatch(readFileSync(join(process.cwd(), '..', 'play', 'streamfs.js'), 'utf8'), /started\(\) \{[\s\S]{0,600}if \(S\.worker && !\/\[\?&\]storeflush=1\\b\/\.test\(_q\)\) tell\(\{ inPlay: 1 \}\);\s*\}/);
});
