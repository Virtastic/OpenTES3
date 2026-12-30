// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1342, off, ?storewait=1. Behind the loading screen each piece the game had read was flushed to the disk before its next
// read was heard (in play that ended with finding 1664), and past 64 open files each new one closed another, in play too.
// The real worker, on a clock of its own (streamfsline.ts), with a disk whose flush takes 100 ms and whose close takes 200.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { CHUNK, line, skip } from './streamfsline';

const N = 30, count = (log: string[], what: string) => log.filter((l) => l === what).length;
const start = (calm: boolean, each = true, mbit = 200) => { const log: string[] = []; return { log, w: line(mbit, [], undefined, { flushMs: 100, closeMs: 200, log, each, calm }) }; };
/** The game reads pieces that are not here, one after the other; how long it stood still for all of them. */
async function reads(calm: boolean) {
  const { log, w } = start(calm);
  let ms = 0;
  for (let i = 0; i < N; i++) { const r = await w.read(i * CHUNK); assert.ok(r.ok); ms += r.ms; }
  return { log, w, ms, flushed: count(log, 'flush') };
}

test('1342: behind the loading screen no read waits for the disk to confirm the piece before it', { skip }, async () => {
  const before = await reads(false), now = await reads(true);
  assert.ok(before.flushed >= N - 1, `as it is: ${before.flushed} flushes in ${N} reads`);
  assert.equal(now.flushed, 0, 'none while the game reads');
  assert.ok(before.ms - now.ms > 0.9 * 100 * (N - 1), `${before.ms.toFixed(0)} ms, now ${now.ms.toFixed(0)}`);
});

test('1342: the first moment without a read confirms them all in one go, the marks after the flush', { skip }, async () => {
  const { log, w } = await reads(true);
  assert.equal(w.due(), N, 'the page knows what is due (release() waits for it)');
  await w.wait(1500);
  assert.equal(count(log, 'flush'), 1);
  const at = log.indexOf('flush');
  for (let i = 0; i < N; i++) assert.ok(log.indexOf(`data ${i}`) < at && log.indexOf(`flag ${i}`) > at, `piece ${i}: data, flush, mark`);
  assert.equal(w.due(), 0);
});

test('1342: a loading screen that reads without a pause has its pieces confirmed after 15 s all the same', { skip }, async () => {
  const { log, w } = start(true), t0 = w.now();
  let at = 0;
  for (let i = 0; i < 150 && !at; i++) { await w.read(i * CHUNK); await w.wait(50); if (log.includes('flush')) at = w.now() - t0; }
  assert.ok(at > 14_000 && at < 17_000, `after ${at.toFixed(0)} ms`);
});

test('1342: pieces that are due after 15 s wait for a save that needs room, and it waits 2 s for a page that does not answer', { skip }, async () => {
  const { log, w } = start(true), t0 = w.now(), gave = () => w.said.some((m) => m.gave === 7);
  let asked = 0;
  for (let i = 0; i < 150 && !gave(); i++) {
    await w.read(i * CHUNK); await w.wait(50);
    if (!asked && w.now() - t0 > 14_000) { asked = w.now(); w.post({ giveRoom: 7, bytes: 64 << 20, chunk: CHUNK }); }
  }
  assert.ok(gave(), 'the save gets its answer, though nobody tells how much room there is');
  assert.ok(w.now() - t0 > 15_500 && w.now() - asked < 3000, `${w.now() - t0} ms after the first piece, ${w.now() - asked} after the question`);
  assert.equal(count(log, 'flush'), 0, 'not in between');
  await w.wait(2000);
  assert.equal(count(log, 'flush'), 1, 'and then they are kept');
});

test('1342: a browser that never answers a save that needs room holds the pieces up for 10 s, not for good', { skip }, async () => {
  const log: string[] = [], w = line(200, [], undefined, { flushMs: 100, closeMs: 200, log, each: true, calm: true, stuck: true });
  for (let i = 0; i < 3; i++) assert.ok((await w.read(i * CHUNK)).ok);
  assert.equal(w.due(), 3); // (nothing more is stored once a save has asked)
  w.post({ giveRoom: 7, bytes: 64 << 20, chunk: CHUNK });
  await w.wait(7000);
  assert.equal(count(log, 'flush'), 0, 'the save comes first');
  await w.wait(5000);
  assert.equal(count(log, 'flush'), 1);
  assert.equal(w.due(), 0);
});

test('1342: a download nobody waits for is kept piece by piece, as before', { skip }, async () => {
  const { log, w } = start(true);
  w.preload([0, 1, 2].map((i) => i * CHUNK));
  await w.wait(3000);
  assert.equal(count(log, 'flush'), 3, log.join());
  assert.equal(w.due(), 0);
});

for (const each of [true, false]) test(`1342: ${each ? 'behind the loading screen' : 'in play'} no file is closed while the game reads, up to 128 open ones; then one at a time down to 64`, { skip }, async () => {
  const run = async (calm: boolean, files: number) => {
    const s = start(calm, each);
    for (let i = 0; i < files; i++) assert.ok((await s.w.read(i * CHUNK, false, `f${i}`)).ok);
    return s;
  };
  assert.ok(count((await run(false, 80)).log, 'close') >= 15, 'as it is');
  const { log, w } = await run(true, 80);
  assert.equal(count(log, 'close'), 0);
  await w.wait(150_000);
  assert.equal(count(log, 'close'), 80 - 64);
  assert.equal(count(log, 'close map'), 80 - 64);
  assert.equal(w.due(), 0);
  const many = count((await run(true, 140)).log, 'close');
  assert.ok(many >= 12 && many <= 14, `${many} closed of 140: never more than 128 open`);
});

test('1342: off unless asked for; a save that needs room goes before every flush and close', { skip }, () => {
  const s = readFileSync(join(process.cwd(), '..', 'play', 'streamfs.js'), 'utf8');
  srcMatch(s, /init: 1,[^\n]*calm: \/\[\?&\]storewait=1\\b\/\.test\(_q\) && !\/\[\?&\]storeflush=1\\b\/\.test\(_q\)/);
  srcMatch(s, /quiet = !fg && !givesNow\(\) && /);
  srcMatch(s, /if \(calm && givesNow\(\)\) continue;\s*if \(flushEach\) /);
  srcMatch(s, /gaveRoom = true; giving\+\+; gaveAt = Date\.now\(\);[\s\S]*?giving--;\s*return got;/);
});
