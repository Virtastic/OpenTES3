// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// A page whose main thread is stuck says what it was doing before the harness kills it (wasm-build/stall-evidence.mjs).
// Two stops of 50 s and 42 s in the quest matrix (b2_ahemmusasafe, 2026-12-23) left nothing to tell their cause.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { srcMatch } from './srcassert';

const DIR = join(import.meta.dirname, '..', '..', 'wasm-build');
const skip = existsSync(join(DIR, 'stall-evidence.mjs')) ? false : 'wasm-build/ is not in this build context';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = async (): Promise<any> => import(pathToFileURL(join(DIR, 'stall-evidence.mjs')).href);

// Two looks at one Chrome, a second apart: the renderer's main thread worked, everything else slept.
const looks = () => {
  let n = 0;
  return () => {
    const ticks = n++ * 98;
    return { at: 1_000 + ticks * 10.2, hz: 100, procs: [{ pid: 7, type: 'renderer', ticks, threads: [{ tid: 7, comm: 'CrRendererMain', ticks }, { tid: 8, comm: 'DedicatedWorker', ticks: 0 }] }] };
  };
};

test('a page stuck in a file read says which file, and which thread worked', { skip }, async () => {
  const m = await load(), asked: string[] = [];
  const page = { window: { __fps: 0, StreamFS: { stats: () => ({ reading: '/mwdata/Morrowind.bsa:2097152', misses: 3, stallMs: 60_100.4 }), waiting: () => ({ n: 1, sinceMs: 41_000 }), missLog: () => [[1, 20, 'a', 0, 5, 0], [2, 48_000, 'b', 0, 5, 1]] },
    omw: { state: { cell: 'a shrine', pose: '1,2,3' } }, Module: { HEAPU8: { length: 1_073_741_824 } } }, performance: { memory: { usedJSHeapSize: 209_715_200 } } };
  const text: string = await m.stallEvidence({ chromePid: 1, sampleMs: 1, snapshot: looks(), send: async (method: string, p: { expression: string }) => {
    asked.push(method);
    return method === 'Runtime.evaluate' ? { result: { value: runInNewContext(p.expression, page) } } : {};
  } });
  assert.deepEqual(asked, ['Runtime.terminateExecution', 'Runtime.evaluate'], 'the script is ended first: the page cannot answer before');
  assert.match(text, /renderer\/CrRendererMain 0\.98/);
  assert.match(text, /"reading":"\/mwdata\/Morrowind\.bsa:2097152"/);
  assert.match(text, /"longReads":\[\[2,48000,/);
  assert.match(text, /"cell":"a shrine"/);
});

test('a page that stays silent when its script is ended is inside a browser call, and nothing here throws', { skip }, async () => {
  const m = await load();
  const silent: string = await m.stallEvidence({ chromePid: 1, sampleMs: 1, answerMs: 20, snapshot: looks(), send: () => new Promise(() => {}) });
  assert.match(silent, /inside a browser call/);
  const gone: string = await m.stallEvidence({ chromePid: 0, sampleMs: 1, answerMs: 20, snapshot: () => ({ error: 'no Chrome pid' }), send: async () => { throw new Error('Session closed'); } });
  assert.match(gone, /no Chrome pid[\s\S]*Session closed/);
});

test('the harness asks before it kills, a late answer is no answer, and a killed tab is not asked again for 300 s', { skip }, () => {
  const src = readFileSync(join(DIR, 'mp-harness.mjs'), 'utf8');
  srcMatch(src, /await stallEvidence\([\s\S]{0,300}Target\.closeTarget/);
  srcMatch(src, /expired \? expiry : v/);
  srcMatch(src, /if \(handle\.stuck\) throw new Error\([^\n]*tab was killed/);
  const fs = join(DIR, '..', 'play', 'streamfs.js');
  if (existsSync(fs)) srcMatch(readFileSync(fs, 'utf8'), /ST\.reading = cacheKey;[\s\S]*ST\.reading = null;/);
});
