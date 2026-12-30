// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2573: measure.mjs, the one command that measures the two ways of drawing on somebody's computer: it finds a browser on
// each system, takes the empty pass off, never prints a time for a wrong picture, and needs no file outside its folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIR = join(process.cwd(), '..', 'wasm-build', 'webgpu', 'gen', 'thread-test');
const skip = existsSync(join(DIR, 'measure.mjs')) ? false : 'wasm-build/ is not in this build context';

test('a browser is found on Linux, macOS and Windows, or none', { skip }, async () => {
  const { findBrowser } = await import(pathToFileURL(join(DIR, 'measure.mjs')).href);
  const env = { PROGRAMFILES: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Users\\x\\AppData\\Local' };
  assert.equal(findBrowser(false, 'linux', {}, (p: string) => p === '/snap/bin/chromium'), '/snap/bin/chromium');
  assert.equal(findBrowser(false, 'darwin', {}, (p: string) => p.includes('Edge')), '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge');
  assert.equal(findBrowser(false, 'win32', env, (p: string) => p.startsWith('C:\\Users')), 'C:\\Users\\x\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe');
  assert.equal(findBrowser(true, 'win32', env, () => true), 'C:\\Program Files\\Mozilla Firefox\\firefox.exe');
  assert.equal(findBrowser(false, 'linux', {}, () => false), null);
});

test('the table takes the empty pass off and gives a wrong picture no time', { skip }, async () => {
  const { table } = await import(pathToFileURL(join(DIR, 'measure.mjs')).href);
  const row = (variant: string, cpuEncodeMs: number, more = {}) => ({ where: 'page', samples: 1, variant, cpuEncodeMs, gpuMs: 2, ...more });
  const t: string = table([row('nothing x1', 0.25), row('recorded 1764 x1', 1.5, { gpuProcessMs: 3 }), row('compacted 29 x1', 9.75, { wrong: 'other picture' })]);
  assert.match(t, /recorded 1764 x1 +1\.25 +- +0\.00/); // no GPU process time for the empty pass: none is made up
  assert.match(t, /compacted 29 x1 +WRONG PICTURE: other picture/);
  assert.doesNotMatch(t, /9\.75|9\.50/);
  assert.doesNotMatch(t, /thread of its own/);
});

// Two rounds of the five cases the verdict reads; `r` and `c` are what recorded and compacted draws cost above the empty pass.
const run = (r: number[], c: number[], second = r) => [1, 2].flatMap((round) => [1, 4].flatMap((samples) => {
  const row = (v: string, add: number[]) => ({ where: 'page', round, samples, variant: `${v} x${samples}`, cpuEncodeMs: 0.1 + add[0]!, gpuProcessMs: 0.5 + add[1]!, gpuMs: 0.4 + add[2]! });
  return [row('nothing', [0, 0, 0]), row('recorded 1764 25% on 285k', round === 1 ? r : second), row('compacted 249 25% on 285k', c)];
}));

test('the verdict: recorded draws hold, or compacted ones are needed, or neither, always one line', { skip }, async () => {
  const { verdict } = await import(pathToFileURL(join(DIR, 'measure.mjs')).href);
  const say = (rows: unknown[], more = {}): string => verdict(rows, { who: 'X', ...more });
  assert.match(say(run([0.1, 1.2, 1], [0.1, 0.3, 1.5])), /^VERDICT X: RECORDED DRAWS HOLD\. .*GPU process 1\.20\/1\.20.*limit 1\.0/);
  assert.match(say(run([0.1, 2.2, 1], [0.1, 0.3, 1.5])), /: COMPACTED IS NEEDED\./);
  assert.match(say(run([0.1, 2.2, 1], [0.1, 0.3, 2.5])), /: NEITHER\./);
  for (const rows of [run([0, 9, 0], [0, 0, 0])]) assert.doesNotMatch(say(rows), /\n/);
});

test('no verdict from a wrong picture, a missing number, one round, a short run, or rounds that disagree', { skip }, async () => {
  const { verdict } = await import(pathToFileURL(join(DIR, 'measure.mjs')).href);
  const good = run([0.1, 1.2, 1], [0.1, 0.3, 1.5]), none = (rows: unknown[], why: RegExp, more = {}) => { const l: string = verdict(rows, { who: 'X', ...more }); assert.match(l, /NO VERDICT/); assert.match(l, why); };
  none(good.map((r, i) => (i === 1 ? { ...r, wrong: 'the pictures differ' } : r)), /wrong picture/);
  none(good.map(({ gpuProcessMs, ...r }) => r), /no time for the GPU process/);
  none(good.filter((r) => r.round === 1), /two rounds/);
  none(good, /cut short/, { whole: false });
  none(good, /software/, { refused: 'a software adapter' });
  none(good, /validation/, { trouble: ['validation failed'] });
  none(run([0, 1.2, 1], [0, 0.3, 1], [0, 2.2, 1]), /the rounds disagree/);
});

// --why: GPU time above the empty pass of the cases its rule reads, two rounds.
const F = 'recorded 1764 100% on 285k';
const parts = (ms: Record<string, number>, second = ms) => [ms, second].flatMap((m, i) => ['nothing', ...Object.keys(m)].map((v) => ({ where: 'page', round: i + 1, samples: 1, variant: `${v} x1`, gpuMs: 0.03 + (m[v] ?? 0) })));
const cost = (direct: number, material: number, both: number, whole = 9, copied = 1) => ({ [F]: 5, [`${F} direct`]: direct, [`${F} one material`]: material, [`${F} direct one material`]: both, 'recorded 891 100% on 687k direct': whole, 'copied 127 25% on 285k direct': copied });

test('--why: what makes a draw dear, and what to build', { skip }, async () => {
  const { whyLine } = await import(pathToFileURL(join(DIR, 'measure.mjs')).href);
  const say = (ms: Record<string, number>, second = ms, more = {}): string => whyLine(parts(ms, second), { who: 'X', ...more });
  assert.match(say(cost(2.4, 4, 2)), /^WHY X: THE INDIRECT DRAW IS DEAR; COPIED DRAWS ARE NEEDED\. 1764 indirect 5\.00\/5\.00, direct 2\.40/);
  assert.match(say(cost(4, 2.4, 2)), /: THE MATERIAL CHANGE IS DEAR;/);
  assert.match(say(cost(2.4, 2.4, 2)), /: EITHER IS DEAR;/);
  assert.match(say(cost(4, 4, 2)), /: ONLY BOTH TOGETHER;/);
  assert.match(say(cost(4, 4, 4)), /: EVERY DRAW IS DEAR;/);
  assert.match(say(cost(1, 4, 1, 1.9, 1)), /; DIRECT BUNDLES WILL DO\./);
  assert.match(say(cost(2.4, 4, 2), cost(4, 4, 2)), /NO ANSWER, the rounds disagree/);
  assert.match(say(cost(1, 1, 1), undefined, { whole: false }), /NO ANSWER, the run was cut short/);
  assert.match(whyLine(parts(cost(1, 1, 1)).filter((r) => !r.variant.startsWith('copied')), { who: 'X' }), /NO ANSWER, no time for "copied/);
});

test('--why: every case its rule reads is a case of the page', { skip }, async () => {
  const { WHY, nameOf } = await import(pathToFileURL(join(DIR, 'indirect-draws.mjs')).href);
  const names = WHY.map((c: unknown) => nameOf(c, 1));
  assert.equal(new Set(names).size, names.length);
  for (const v of ['nothing', ...Object.keys(cost(1, 1, 1))]) assert.ok(names.includes(`${v} x1`), v);
});

test("what Linux says of a process: its parent, its processor time, the card's work for it", { skip }, async () => {
  const { procStat, cardWork, firefoxDraws } = await import(pathToFileURL(join(DIR, 'measure.mjs')).href);
  const stat = '42 (a (b) c) S 7 42 42 0 -1 4194560 1 2 3 4 150 50 0 0 20 0 9 0 987654 1 2';
  assert.deepEqual(procStat(stat), { parent: 7, cpuS: 2, start: '987654' });
  assert.deepEqual(cardWork('pos:\t0\ndrm-driver:\ti915\ndrm-client-id:\t12\ndrm-pdev:\t0000:03:00.0\ndrm-engine-render:\t2500 ns\ndrm-engine-capacity-video:\t2\ndrm-engine-copy:\t500 ns\n'), { id: '0000:03:00.0 12', work: 3000 });
  assert.equal(cardWork('pos:\t0\nflags:\t02\n'), null);
  assert.equal(firefoxDraws(['firefox', '--profile', 'x']), true);
  assert.equal(firefoxDraws(['firefox', '-contentproc', '1', 'gpu']), true);
  assert.equal(firefoxDraws(['firefox', '-contentproc', '1', 'tab']), false);
});

test('nothing is ended by its name', { skip }, () => {
  for (const f of ['measure.mjs', 'run.mjs']) assert.doesNotMatch(readFileSync(join(DIR, f), 'utf8'), /pkill|killall/, f);
});

test('it runs from a copy of its folder alone', { skip }, () => {
  for (const f of ['measure.mjs', 'draws-host.mjs', 'indirect-draws.mjs']) {
    const from = [...readFileSync(join(DIR, f), 'utf8').matchAll(/^import .* from '([^']+)'/gm)].map((m) => m[1]!);
    assert.deepEqual(from.filter((x) => !x.startsWith('node:') && !['./indirect-draws.mjs'].includes(x)), [], f);
  }
});
