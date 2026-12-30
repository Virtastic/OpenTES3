// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2165, off, ?nearcut=1: the exact bytes of the first place of a page (finding 2074), sixteen files at once before the line's speed is
// known. The real worker on a simulated line (streamfsline.ts). A slow line lets most of them wait; on a quicker one not one request differs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { CHUNK, line, skip } from './streamfsline';

const SIZE = 200_000, cap = 24 << 20, at = (i: number) => i * CHUNK + 700_000;
/** Everything of the start was on this device: the place that is entered is the first thing on the line. */
const enter = (mbit: number, nearCuts: boolean, files = 40) => {
  const l = line(mbit, [], undefined, undefined, [], { nearCuts });
  l.post({ near: 60, urgent: 1, files: [l.file], meshes: [], others: Array.from({ length: files }, (_, i) => [0, at(i), SIZE]), chunk: CHUNK, cap });
  return l;
};
const reads = async (l: ReturnType<typeof line>) => {
  const all: { ms: number; n: number }[] = [];
  for (let i = 0; i < 40; i++) all.push(await l.ask(at(i)));
  return all;
};

for (const [mbit, most] of [[1, 13_000], [2, 7_000]] as const) test(`2165: ${mbit} Mbit/s: the first read does not wait for sixteen files, and none comes in a piece of 2 MB`, { skip, timeout: 100_000 }, async () => {
  const l = enter(mbit, true), all = await reads(l);
  assert.deepEqual(all.flatMap((a, i) => (a.n > 0 ? [] : [i])), [], 'files with wrong bytes, no answer, or in a piece after all');
  const worst = Math.max(...all.map((a) => a.ms));
  assert.ok(worst < most, `${worst.toFixed(0)} ms`); // without: 22.3 s and all forty in pieces; 12.9 s
  assert.ok(l.requests.some((r) => r.cut), 'some were let go');
  const got = l.requests.reduce((n, r) => n + r.got, 0);
  assert.ok(got <= 40 * SIZE * 1.02, `${got} bytes for ${40 * SIZE}: what had come is kept`);
});

for (const mbit of [5, 10, 25, 100, 300]) test(`2165: ${mbit} Mbit/s: the same requests at the same moments, and the same waits`, { skip, timeout: 100_000 }, async () => {
  const run = async (cuts: boolean) => { const l = enter(mbit, cuts), waits = await reads(l); return [...l.requests, ...waits].map((r) => JSON.stringify(r)); };
  const [as, now] = [await run(false), await run(true)];
  assert.equal(now.length, as.length);
  const i = now.findIndex((r, k) => r !== as[k]);
  assert.equal(i, -1, `${i}: ${now[i]}, was ${as[i]}`);
});

test('2165: a file the game asks for goes on at once, where it stopped', { skip, timeout: 60_000 }, async () => {
  const l = enter(1, true, 16), of = () => l.requests.filter((r) => r.start >= at(15) && r.start < at(15) + SIZE);
  await l.run(() => l.requests.some((r) => r.cut));
  await l.wait(100);
  assert.ok(of()[0]!.cut && of().length === 1, 'the last of the sixteen waits');
  const t = l.now(), a = await l.ask(at(15));
  assert.ok(a.n > 0);
  assert.ok(of()[1]!.at - t <= 20 && of()[1]!.start > at(15), `asked for again after ${of()[1]!.at - t} ms, from ${of()[1]!.start - at(15)}`);
});

test('2165: a line that dies while files wait: three that fail are enough, and the rest is not tried for 20 s each', { skip, timeout: 60_000 }, async () => {
  const l = enter(1, true, 16);
  await l.run(() => l.requests.some((r) => r.cut));
  await l.wait(100);
  l.die();
  const t = l.now();
  await l.wait(120_000);
  const tried = new Set(l.requests.filter((r) => r.at > t && r.start % CHUNK >= 700_000 && r.start % CHUNK < 700_000 + SIZE).map((r) => Math.floor(r.start / CHUNK)));
  assert.ok(tried.size <= 6, `${tried.size} of 16 files asked for again on a dead line`);
  const a = await l.ask(at(15));
  assert.ok(a.n === 0 && a.ms < 1000, `the game is told to read it the old way: ${JSON.stringify(a)}`);
});

test('2165: off unless asked for', { skip }, () => {
  srcMatch(readFileSync(join(process.cwd(), '..', 'play', 'streamfs.js'), 'utf8'), /init: 1,[^\n]*nearCuts: \/\[\?&\]nearcut=1\\b\/\.test\(_q\)/);
});
