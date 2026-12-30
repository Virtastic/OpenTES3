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

// What a Chrome answers whose page stands still: the browser itself, V8's profile of the busy threads (tracing-cpu-profiler.cc,
// profile-generator.cc) and the file worker on its own thread. Which question gets no answer: `mute`.
const chrome = (events: object[], mute: string[] = [], worker: string | null = '{"gameReads":1}') => {
  const on = new Map<string, (p: object) => void>(), asked: string[] = [];
  return { asked, browser: {
    on: (m: string, f: (p: object) => void) => { on.set(m, f); return () => on.delete(m); }, left: on,
    send: async (m: string, p: { expression?: string }, session?: string): Promise<object> => {
      asked.push(m);
      if (mute.includes(m)) return new Promise(() => {});
      if (m === 'Tracing.end') setTimeout(() => { on.get('Tracing.dataCollected')?.({ value: events }); on.get('Tracing.tracingComplete')?.({}); }, 1);
      if (m === 'Target.getTargets') return { targetInfos: [{ targetId: 'p', type: 'page', url: 'http://x/play' }, { targetId: 'w', type: 'worker', url: 'blob:http://x/1' }, { targetId: 'e', type: 'worker', url: 'http://x/openmw.js' }] };
      if (m === 'Target.attachToTarget') return { sessionId: 's1' };
      if (m === 'Runtime.evaluate') { assert.equal(session, 's1'); assert.match(p.expression!, /pfFlight/); return { result: { value: worker } }; }
      return {};
    } } };
};
const cf = (functionName: string) => ({ functionName, scriptId: 1 });
const BUSY = [
  { ph: 'M', name: 'thread_name', pid: 9, tid: 9, args: { name: 'CrRendererMain' } }, { ph: 'M', name: 'thread_name', pid: 9, tid: 12, args: { name: 'DedicatedWorker thread' } },
  { ph: 'P', name: 'Profile', pid: 9, tid: 9, id: '0x1', args: { data: { startTime: 1 } } }, { ph: 'P', name: 'Profile', pid: 9, tid: 12, id: '0x2', args: { data: { startTime: 1 } } },
  { ph: 'P', name: 'ProfileChunk', pid: 9, tid: 40, id: '0x1', args: { data: { cpuProfile: { nodes: [{ id: 1, callFrame: cf('(root)') }, { id: 2, parent: 1, callFrame: cf('pumpFrame') }, { id: 3, parent: 2, callFrame: cf('wasm-function[77]') }], samples: [3, 3, 3] } } } },
  { ph: 'P', name: 'ProfileChunk', pid: 9, tid: 40, id: '0x1', args: { data: { cpuProfile: { samples: [3, 2] } } } },
  { ph: 'P', name: 'ProfileChunk', pid: 9, tid: 41, id: '0x2', args: { data: { cpuProfile: { nodes: [{ id: 1, callFrame: cf('(root)') }, { id: 2, parent: 1, callFrame: cf('(idle)') }], samples: [2, 2] } } } },
];
const quick = { chromePid: 1, sampleMs: 1, traceMs: 1, traceEndMs: 50, workerMs: 50, status: () => 'State:\tS (sleeping)\nVmRSS:\t 2097152 kB\n' };

test('1510: the script a page stands still in is named without the page, with its file worker and its memory', { skip }, async () => {
  const m = await load(), c = chrome(BUSY);
  const text = (await m.stallLook({ ...quick, snapshot: looks(), browser: c.browser, symbols: new Map([[77, 'Terrain::build()']]) })).join('\n');
  assert.match(text, /^CrRendererMain: 80% Terrain::build\(\) < pumpFrame {2}\| {2}20% pumpFrame$/m);
  assert.doesNotMatch(text, /DedicatedWorker/, 'a thread that sleeps is no news');
  assert.match(text, /^file worker: \{"gameReads":1\}$/m);
  assert.match(text, /^memory: renderer 2048 MB S$/m);
  assert.ok(!c.asked.includes('Runtime.terminateExecution'), 'the page is not touched');
  assert.equal(c.browser.left.size, 0, 'nobody listens on');
});

test('1510: no script running, a browser that says nothing, a trace that runs already: each said, none waited for', { skip }, async () => {
  const m = await load(), look = async (c: ReturnType<typeof chrome>) => { const t = Date.now(), l: string[] = await m.stallLook({ ...quick, snapshot: looks(), browser: c.browser, symbols: null }); assert.ok(Date.now() - t < 6_000); return l.join('\n'); };
  assert.match(await look(chrome(BUSY.filter((e) => e.id !== '0x1'))), /CrRendererMain: no script was seen running: inside a browser call/);
  assert.match(await look(chrome([], ['Runtime.evaluate'])), /file worker: 1 of 1 page workers did not answer/);
  assert.match(await look(chrome([], ['Tracing.start', 'Target.getTargets'])), /no trace \(no answer from the browser\)[\s\S]*the browser did not answer/);
  assert.match(await look(chrome([], ['Tracing.end'])), /not handed over whole/);
  const other = chrome([]), send = other.browser.send;
  other.browser.send = async (n, p, s) => { if (n === 'Tracing.start') throw new Error('Tracing has already been started'); return send(n, p, s); };
  assert.match(await look(other), /no trace \(Tracing has already been started/);
  assert.ok(!other.asked.includes('Tracing.end'), 'somebody else\'s trace goes on');
  // The browser begins the trace after nobody waits for it any more: it is ended then, and not before.
  const slow = chrome([]), now = slow.browser.send; let begin = (_: object) => {};
  slow.browser.send = (n, p, s) => (n === 'Tracing.start' ? new Promise((r) => { begin = r; }) : now(n, p, s));
  const said: string[] = await m.stallLook({ ...quick, startMs: 5, snapshot: looks(), browser: slow.browser, symbols: null });
  assert.match(said.join('\n'), /no trace \(no answer from the browser\)/);
  assert.ok(!slow.asked.includes('Tracing.end'));
  begin({}); await new Promise((r) => { setImmediate(r); });
  assert.equal(slow.asked.filter((x) => x === 'Tracing.end').length, 1, 'the profiler does not run on');
});

test('1510: the matrix looks at a page that has not answered for 12 s, and leaves it alone otherwise', { skip }, () => {
  const src = readFileSync(join(DIR, 'mp-harness.mjs'), 'utf8');
  srcMatch(src, /opts\.stallLookMs \?\? process\.env\.HARNESS_STALL_LOOK_MS \?\? 0\)/);
  srcMatch(src, /lookMs > 0 \? setTimeout\(lookAtPage, lookMs\) : null;[\s\S]{0,200}clearTimeout\(late\)/);
  srcMatch(src, /await looking;[\s\S]{0,120}await stallEvidence\(\{ \.\.\.outside/);
  for (const f of ['s710-quest-matrix.mjs', 's2073-quest-matrix-fast.mjs']) srcMatch(readFileSync(join(DIR, 'mp-scenarios', f), 'utf8'), /\.\.\.BOOT, stallLookMs: 12_000/);
});

test('the harness asks before it kills, a late answer is no answer, and a killed tab is not asked again for 300 s', { skip }, () => {
  const src = readFileSync(join(DIR, 'mp-harness.mjs'), 'utf8');
  srcMatch(src, /await stallEvidence\([\s\S]{0,300}Target\.closeTarget/);
  srcMatch(src, /expired \? expiry : v/);
  srcMatch(src, /if \(handle\.stuck\) throw new Error\([^\n]*tab was killed/);
  const fs = join(DIR, '..', 'play', 'streamfs.js');
  if (existsSync(fs)) srcMatch(readFileSync(fs, 'utf8'), /ST\.reading = cacheKey;[\s\S]*ST\.reading = null;/);
});
