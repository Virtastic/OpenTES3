// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1029 (round 10): wasm-build/frame-profile.mjs splits a browser frame (a V8 cpuprofile of the
// page's main thread, a Chrome trace of every process) by phase and kind. Measurement only; these
// pin the arithmetic and the names it keys on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const LIB = join(ROOT, 'wasm-build', 'frame-profile.mjs');
const opts = existsSync(LIB) ? {} : { skip: 'wasm-build/ is not part of the server image' };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const lib = async (): Promise<Any> => import(LIB);

// A profile: (root) -> rAF -> OMW::Engine::frame (wasm $func1) -> SceneView::cull ($func2) / SceneView::draw ($func3)
// -> Scene::draw ($func4) -> _wgpuRenderPassEncoderDrawIndexed (JS); plus (idle), (program), (garbage collector).
function profile() {
  const wasm = (i: number) => ({ functionName: `$func${i}`, url: 'wasm://wasm/abcd', scriptId: '1', lineNumber: -1, columnNumber: -1 });
  const js = (n: string) => ({ functionName: n, url: 'http://x/openmw.js', scriptId: '2', lineNumber: 0, columnNumber: 0 });
  const nodes = [
    { id: 1, callFrame: { functionName: '(root)', url: '' }, children: [2, 8, 9, 10] },
    { id: 2, callFrame: js('callUserCallback'), children: [3] },
    { id: 3, callFrame: wasm(1), children: [4, 5] },
    { id: 4, callFrame: wasm(2), children: [] },
    { id: 5, callFrame: wasm(3), children: [6, 11] },
    { id: 6, callFrame: wasm(4), children: [7] },
    { id: 7, callFrame: js('_wgpuRenderPassEncoderDrawIndexed'), children: [] },
    { id: 8, callFrame: { functionName: '(idle)', url: '' }, children: [] },
    { id: 9, callFrame: { functionName: '(program)', url: '' }, children: [] },
    { id: 10, callFrame: { functionName: '(garbage collector)', url: '' }, children: [] },
    { id: 11, callFrame: js('_glDrawElements'), children: [] },
  ];
  // Each sample's span is the NEXT delta (us): 1000 us each, the first delta 0.
  const samples = [4, 4, 6, 7, 7, 7, 3, 8, 9, 10, 11];
  return { nodes, samples, timeDeltas: [0, ...samples.slice(1).map(() => 1000), 1000], startTime: 0, endTime: 11000 };
}

test('OT3-1029: profileSplit splits the main thread by phase (cull, draw, engine, outside) and kind, wasm named from the symbol map', opts, async () => {
  const { profileSplit, symbolTable, splitPerFrame, splitLine, wasmIndexOf } = await lib();
  assert.equal(wasmIndexOf('$func6567'), 6567);
  assert.equal(wasmIndexOf('wasm-function[12]'), 12);
  assert.equal(wasmIndexOf('_wgpuQueueSubmit'), null);
  const symbols = symbolTable('1:OMW::Engine::frame(unsigned int, float)\n2:osgUtil::SceneView::cull()\n3:osgUtil::SceneView::draw()\n4:OmwWgpu::Scene::draw(OmwWgpu::DrawSource const&)\n');
  assert.equal(symbols.get(4), 'OmwWgpu::Scene::draw(OmwWgpu::DrawSource const&)');
  const s = profileSplit(profile(), symbols);
  assert.equal(s.ms, 11);
  assert.deepEqual(s.byPhase.cull, { ms: 2, wasm: 2 });
  assert.deepEqual(s.byPhase.draw, { ms: 5, wasm: 1, 'js-webgpu': 3, 'js-gl': 1 });
  assert.deepEqual(s.byPhase.engine, { ms: 1, wasm: 1 });
  assert.deepEqual(s.byPhase.outside, { ms: 3, idle: 1, program: 1, gc: 1 });
  assert.deepEqual(s.drawParts, { 'Scene::draw': 4, 'other (OSG draw, the GL path)': 1 });
  assert.equal(s.topSelf[0].name, '_wgpuRenderPassEncoderDrawIndexed');
  assert.equal(s.topSelf[0].ms, 3);
  assert.equal(s.topJs[0].kind, 'js-webgpu');
  const pf = splitPerFrame(s, 2);
  assert.equal(pf.ms, 5.5);
  assert.equal(pf.byPhase.draw['js-webgpu'], 1.5);
  srcMatch(splitLine(pf), /^main thread per frame \(2 frames\) 5\.5 ms: cull 1 \(wasm 1\); draw 2\.5 \(js-webgpu 1\.5, wasm 0\.5, js-gl 0\.5\); engine 0\.5/);
  // Without the symbol map the phases are unknown (everything outside), never wrong.
  assert.equal(profileSplit(profile(), null).byPhase.outside.ms, 11);
});

test('OT3-1029: traceThreads gives each thread its busy time (nested slices once) and its heaviest slices by self time', opts, async () => {
  const { traceThreads } = await lib();
  const ev = [
    { ph: 'M', name: 'process_name', pid: 1, tid: 0, args: { name: 'GPU Process' } },
    { ph: 'M', name: 'thread_name', pid: 1, tid: 7, args: { name: 'CrGpuMain' } },
    { ph: 'M', name: 'thread_name', pid: 2, tid: 9, args: { name: 'CrRendererMain' } },
    { ph: 'X', name: 'RunTask', pid: 1, tid: 7, ts: 0, dur: 10000 },
    { ph: 'X', name: 'HandleDawnCommands', pid: 1, tid: 7, ts: 1000, dur: 6000 },
    { ph: 'X', name: 'RunTask', pid: 1, tid: 7, ts: 20000, dur: 5000 },
    { ph: 'X', name: 'FireAnimationFrame', pid: 2, tid: 9, ts: 0, dur: 16000 },
    { ph: 'X', name: 'FireAnimationFrame', pid: 2, tid: 9, ts: 17000, dur: 16000 },
    { ph: 'B', name: 'ignored', pid: 2, tid: 9, ts: 0 },
  ];
  const t = traceThreads(ev);
  assert.equal(t.rafs, 2);
  assert.equal(t.spanMs, 33);
  const gpu = t.threads.find((x: Any) => x.thread === 'CrGpuMain');
  assert.equal(gpu.process, 'GPU Process');
  assert.equal(gpu.busyMs, 15);
  assert.deepEqual(gpu.topSelf, [{ name: 'RunTask', ms: 9 }, { name: 'HandleDawnCommands', ms: 6 }]);
  assert.equal(t.threads[0].thread, 'CrRendererMain', 'the busiest first');
});

test('OT3-1029: HARNESS_WG_PROFILE picks the views, boots them with ?perfstats=1, and _webgpuab.mjs captures after the unprofiled sample', opts, async () => {
  const { profileWanted, profileQuery } = await lib();
  assert.equal(profileWanted('noon-street', ''), false);
  assert.equal(profileWanted('noon-street', 'all'), true);
  assert.equal(profileWanted('noon-street', 'noon-east-up,noon-street'), true);
  assert.equal(profileWanted('noon-street', 'noon-east-up'), false);
  assert.equal(profileQuery(''), '');
  assert.equal(profileQuery('all'), '&perfstats=1');
  const ab = readFileSync(join(ROOT, 'wasm-build', 'mp-scenarios', '_webgpuab.mjs'), 'utf8');
  const sample = ab.indexOf('const frame = frameSummary(s.d);'), cap = ab.indexOf('captureFrameProfile(c,');
  assert.ok(sample > 0 && cap > sample, 'the profile comes after the frame sample: the p50 is never profiled');
  const harness = readFileSync(join(ROOT, 'wasm-build', 'mp-harness.mjs'), 'utf8');
  srcMatch(harness, /handle\.browserCdp = \(method, params = \{\}\) => bsend\(method, params\);/);
  srcMatch(readFileSync(join(ROOT, 'ci', 'jenkins', 'run-harness.sh'), 'utf8'), /HARNESS_WG_PROFILE HARNESS_WG_PROFILE_S/);
});
