// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2209: a blocked read takes its own bytes first and goes on; the rest of the piece follows. What must not happen
// meanwhile: a wrong byte, a missing one, or two versions of a file in one piece. The whole reader, page and worker,
// against a server that goes wrong (streamfsreal.ts); every byte is compared with the file.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CHUNK, SIZE, game, skip } from './streamfsreal';

type Game = Awaited<ReturnType<typeof game>>;
const START = 5 * CHUNK, AT = START + 1_500_000, LEN = 11_000;
const play = (name: string, f: (g: Game) => Promise<void> | void, search = '') => test(`OT3-2209: ${name}`, { skip, timeout: 120_000 }, async () => {
  const g = await game(search);
  try { await f(g); } finally { await g.close(); }
});
const right = (g: Game, at: number, len: number, version = 0) => {
  const r = g.read(at, len);
  assert.equal(g.is(r.b, at, len), version, `${r.b.length} of ${len} bytes at ${at}`);
  return r.ms;
};

play('the game goes on with its bytes long before the piece is here, and the piece is right in the end', async (g) => {
  g.speed(8); // the piece: 2 s
  right(g, AT, LEN);
  // By what the server has sent, not by the clock: a busy machine took up to 1.2 s for the 11 KB, thread starts and all.
  const sent = Atomics.load(g.st, 6);
  assert.ok(sent < CHUNK, `the game goes on before the piece is sent: ${sent} of ${CHUNK} bytes`);
  right(g, AT + LEN, LEN);
  right(g, START, CHUNK);
  assert.equal(g.SF.stats().bites, 1);
});

for (const [name, set] of Object.entries<(g: Game) => void>({
  'a 206 for another place': (g) => g.fault('elsewhere', 1),
  '200 and the whole file, every time': (g) => g.fault('whole', -1),
  '200 and the whole file, once': (g) => g.fault('whole', 1),
  'a body that ends short': (g) => g.fault('short', 1, 100_000),
  'the connection cut in the middle, three times': (g) => g.fault('cut', 3, 100_000),
  'the connection cut before the needed bytes are whole': (g) => g.fault('cut', 2, 5_000),
  '502 three times, as in a server restart': (g) => g.fault('status', 3, 502),
  'answers that do not say which version they are': (g) => g.noVersion(),
})) play(`${name}: the right bytes, now and in the end`, (g) => {
  set(g);
  right(g, AT, LEN);
  right(g, START, CHUNK);
  right(g, 6 * CHUNK - 5000, LEN); // over the edge of two pieces
  right(g, SIZE - 100, LEN); // over the end of the file
});

play('a bite that fails for good is read the old way: 502 five times', (g) => {
  g.fault('status', 5, 502); // four attempts are one read's: the old reader failed here
  right(g, AT, LEN);
  assert.equal(g.SF.stats().biteFail, 1);
});

play('what the game cannot have fails with the reason, and a minute later it is asked for again', (g) => {
  g.fault('status', -1, 404);
  for (let i = 0; i < 4; i++) assert.throws(() => g.read(i * 2 * CHUNK + 1_500_000, LEN), /read failed .*HTTP 404/);
  assert.equal(g.SF.stats().biteFail, 3, 'after three in a row no bite is tried');
  g.fault('status', 0);
  right(g, AT, LEN);
});

play('a file replaced between the two halves: the piece is all of one version', (g) => {
  g.speed(8);
  right(g, AT, LEN, 0);
  g.version(1);
  right(g, START, CHUNK, 1);
});

play('a file replaced while a cut-off piece waits to go on: all of one version', async (g) => {
  g.speed(8);
  g.fault('cut', 1, 400_000);
  right(g, AT, LEN, 0);
  g.version(1);
  await g.rest(3000);
  right(g, START, CHUNK, 1);
});

for (const [pace, ms, least, most] of [['one after the other', 0, 2, 5], ['with time between them', 900, 7, 9]] as const)
  play(`two unfinished pieces at most, in two buffers used again and again: nine pieces ${pace}`, async (g) => {
    g.speed(40); // a piece: 0.4 s
    const buffers = () => g.shared.filter((n) => n > 1000).length - 1; // less the old reader's one
    for (const i of [0, 2, 4, 6, 8, 1, 3, 5, 7]) { right(g, i * CHUNK + (i < 8 ? 400_000 : 0), LEN); await g.rest(ms); }
    const { bites } = g.SF.stats();
    assert.ok(bites >= least && bites <= most, `${bites} bites`);
    assert.ok(buffers() <= 2, `${buffers()} buffers`);
    g.SF.release();
    for (let i = 0; i < 9; i++) right(g, i * CHUNK, CHUNK);
    assert.ok(buffers() <= 4, 'release() gives them back');
  });

play('a worker that died with a piece half here: the page reads for itself after 4 s, not after 70', async (g) => {
  g.speed(8);
  right(g, AT, LEN);
  await g.threads[0]!.terminate();
  const t = performance.now();
  assert.throws(() => g.read(START, LEN), /XMLHttpRequest/); // the page's own request; there is none in node
  const ms = performance.now() - t;
  assert.ok(ms > 3500 && ms < 8000, `${ms.toFixed(0)} ms`);
});

// Finding 1340: Firefox stops a worker in the middle of a read (storage.estimate() until the page is free, and the page
// waits for this very read). Picked up, so the page waited its whole 45 and 70 s for it.
const stops = (old: boolean) => {
  const src = readFileSync(join(process.cwd(), '..', 'play', 'streamfs.js'), 'utf8');
  const stop = 'Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20000);', at = old ? 'Atomics.store(ctrl, 5, m.gen);' : 'read.pick();';
  const i = src.indexOf(at) + at.length;
  assert.ok(i > 100, at);
  const line = src.indexOf('try {', i); // after the read is counted in
  return src.slice(0, line) + stop + src.slice(line);
};
for (const old of [false, true]) {
  test(`1340: a worker that stops after it picked the read up is given up after 4 s${old ? ', also by the old reader' : ''}`, { skip }, async () => {
    const g = await game(old ? '?bites=0' : '', stops(old));
    try {
      const t = performance.now();
      assert.throws(() => g.read(START, LEN), /XMLHttpRequest/); // the page's own request
      const ms = performance.now() - t;
      assert.ok(ms > 3500 && ms < 7000, `${ms.toFixed(0)} ms`);
      assert.equal(g.SF.stats().stopped, 1);
      assert.equal(g.SF.stats().unacked, undefined, 'not one the worker never saw');
    } finally { await g.close(); }
  });
}

play('1340: a line so slow that the read takes 9 s is not taken for a stopped worker', (g) => {
  g.speed(2);
  assert.ok(right(g, 0, CHUNK) > 7000);
  assert.equal(g.SF.stats().stopped, undefined);
  assert.equal(g.st[5], 1, 'one request');
}, '?bites=0');

play('?bites=0 is the old reader', (g) => {
  g.speed(16);
  assert.ok(right(g, AT, LEN) > 900, 'the whole piece is waited for');
  assert.equal(g.st[5], 1, 'one request');
  assert.equal(g.shared.filter((n) => n > 1000).length, 1, 'no other buffer');
  assert.equal(g.SF.stats().bites, undefined);
}, '?bites=0');
