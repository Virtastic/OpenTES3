// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1074: the WebGL2 draw counter and GPU timer (play/index.html, the GLPERF block). WebGPU
// published its per-frame draws (globalThis.__omwWgpuPerf) and WebGL2 counted nothing; now the
// game's context counts draws, program switches and texture binds per engine frame, times the
// frame on the GPU where EXT_disjoint_timer_query_webgl2 exists, and the [telemetry] line carries
// draws= progs= texb= gpuMs= on both renderers.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
const block = (name: string) => {
  const m = new RegExp(`/\\*${name}\\*/([\\s\\S]*?)/\\*END ${name}\\*/`).exec(html);
  assert.ok(m, name + ' block present');
  return m[1]!;
};

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const lib = (): Any => new Function(`${block('GLPERF')}; return { OMW_GL_COUNTED, omwGlPerfInstall, omwGlTimer,
  omwGlPerfWindow, omwGlPerfTelemetry, omwGlPerf, omwGlWaitTelemetry };`)();

const EXT = { TIME_ELAPSED_EXT: 0x88bf, GPU_DISJOINT_EXT: 0x8fbb };
// A WebGL2 context as the counter sees it: the counted methods log their calls, queries finish
// when the test says so.
function fakeCtx({ timer = true } = {}) {
  const calls: string[] = [];
  const queries: Any[] = [];
  let current: Any = null, disjoint = false, lost = false;
  const ctx: Any = {
    CURRENT_QUERY: 0x8865, QUERY_RESULT: 0x8866, QUERY_RESULT_AVAILABLE: 0x8867,
    calls, queries,
    setDisjoint(v: boolean) { disjoint = v; },
    lose() { lost = true; },
    isContextLost: () => lost,
    getExtension: (n: string) => (timer && n === 'EXT_disjoint_timer_query_webgl2' ? EXT : null),
    createQuery() { const q = { id: queries.length, ready: false, ns: 0 }; queries.push(q); return q; },
    getQuery: (target: number, pname: number) => (target === EXT.TIME_ELAPSED_EXT && pname === 0x8865 ? current : null),
    beginQuery(target: number, q: Any) { assert.equal(target, EXT.TIME_ELAPSED_EXT); assert.equal(current, null, 'one TIME_ELAPSED query at a time'); current = q; q.ready = false; },
    endQuery(target: number) { assert.equal(target, EXT.TIME_ELAPSED_EXT); assert.ok(current, 'endQuery with a query active'); current = null; },
    getQueryParameter: (q: Any, p: number) => (p === 0x8867 ? q.ready : q.ns),
    getParameter: (p: number) => (p === EXT.GPU_DISJOINT_EXT ? disjoint : null),
  };
  for (const n of ['drawElements', 'drawArrays', 'drawRangeElements', 'drawElementsInstanced', 'drawArraysInstanced',
    'useProgram', 'bindTexture', 'bindBuffer', 'uniform1f']) {
    ctx[n] = function (this: Any, ...args: unknown[]) { assert.equal(this, ctx, `${n} keeps its this`); calls.push(`${n}(${args.join(',')})`); return n; };
  }
  return ctx;
}

test('the counted methods: every draw form, program switches, texture binds', opts, () => {
  const L = lib();
  assert.deepEqual(L.OMW_GL_COUNTED.draws.sort(), ['drawArrays', 'drawArraysInstanced', 'drawElements', 'drawElementsInstanced', 'drawRangeElements']);
  assert.deepEqual(L.OMW_GL_COUNTED.progs, ['useProgram']);
  assert.deepEqual(L.OMW_GL_COUNTED.texb, ['bindTexture']);
});

test('install wraps the context once; the calls still reach WebGL with their arguments', opts, () => {
  const L = lib();
  const ctx = fakeCtx();
  const C = { draws: 0, progs: 0, texb: 0 };
  assert.equal(L.omwGlPerfInstall(ctx, C), true);
  assert.equal(L.omwGlPerfInstall(ctx, C), false, 'a second install would count every call twice');
  assert.equal(ctx.drawElements(4, 36, 0x1403, 0), 'drawElements');
  ctx.drawArrays(4, 0, 3);
  ctx.drawRangeElements(4, 0, 9, 12, 0x1403, 0);
  ctx.drawElementsInstanced(4, 6, 0x1403, 0, 50);
  ctx.useProgram('p'); ctx.useProgram('q');
  ctx.bindTexture(0x0de1, 't'); ctx.bindTexture(0x0de1, null); ctx.bindTexture(0x0de1, 'u');
  ctx.bindBuffer(0x8892, 'b'); ctx.uniform1f(1, 2);
  assert.deepEqual(C, { draws: 4, progs: 2, texb: 3 });
  assert.deepEqual(ctx.calls.slice(0, 3), ['drawElements(4,36,5123,0)', 'drawArrays(4,0,3)', 'drawRangeElements(4,0,9,12,5123,0)']);
  assert.equal(ctx.calls.length, 11);
});

test('the GPU timer: one query per frame, read frames later, disjoint dropped, at most max in flight', opts, () => {
  const L = lib();
  assert.equal(L.omwGlTimer(fakeCtx({ timer: false })), null, 'no extension: no timer (the counts still stand)');
  const ctx = fakeCtx();
  const T = L.omwGlTimer(ctx, 3);
  assert.ok(T);
  for (let i = 0; i < 3; i++) { assert.equal(T.begin(), true); T.end(); }
  assert.equal(T.begin(), false, 'a fourth query in flight is refused');
  assert.equal(T.skipped, 1);
  T.poll();
  assert.equal(T.frames, 0, 'nothing available yet: never waits');
  ctx.queries[0].ready = true; ctx.queries[0].ns = 4_000_000;
  ctx.queries[2].ready = true; ctx.queries[2].ns = 9_000_000;
  T.poll();
  assert.equal(T.frames, 1, 'in order: the second query holds the third back');
  ctx.queries[1].ready = true; ctx.queries[1].ns = 6_000_000;
  ctx.setDisjoint(true);
  T.poll();
  assert.equal(T.disjoint, 2);
  assert.equal(T.frames, 1);
  ctx.setDisjoint(false);
  assert.equal(T.ns, 4_000_000);
  assert.equal(T.maxNs, 4_000_000);
  // Queries are reused once read.
  T.begin(); T.end();
  assert.equal(ctx.queries.length, 3);
  assert.equal(T.inFlight(), 1);
});

test('the GPU timer never starts while another TIME_ELAPSED query is active', opts, () => {
  const L = lib();
  const ctx = fakeCtx();
  const T = L.omwGlTimer(ctx);
  const theirs = ctx.createQuery();
  ctx.beginQuery(EXT.TIME_ELAPSED_EXT, theirs);
  assert.equal(T.begin(), false);
  T.end(); // no-op: nothing of ours is active
  ctx.endQuery(EXT.TIME_ELAPSED_EXT);
  assert.equal(T.begin(), true);
});

test('a lost context drops the queries in flight', opts, () => {
  const L = lib();
  const ctx = fakeCtx();
  const T = L.omwGlTimer(ctx);
  T.begin(); T.end();
  ctx.lose();
  T.poll();
  assert.equal(T.inFlight(), 0);
});

test('the counter: per-frame means over a 5 s window, published like __omwWgpuPerf', opts, () => {
  const L = lib();
  const ctx = fakeCtx();
  const P = L.omwGlPerf(5000);
  assert.equal(P.install(ctx), true);
  assert.equal(P.install(fakeCtx()), false, 'only the first (the game\'s) context');
  let t = 0;
  const frame = (draws: number, ns: number) => {
    P.frameBegin(true);
    for (let i = 0; i < draws; i++) ctx.drawElements(4, 3, 0x1403, 0);
    ctx.useProgram('p'); ctx.bindTexture(0x0de1, 'a'); ctx.bindTexture(0x0de1, 'b');
    const q = ctx.queries[ctx.queries.length - 1];
    const w = P.frameEnd((t += 16));
    q.ns = ns; q.ready = true;
    return w;
  };
  assert.equal(frame(1, 1e6), undefined, 'the first frame starts the window');
  let w: Any;
  for (let i = 0; i < 400 && !w; i++) w = frame(i % 2 ? 100 : 200, 2e6);
  assert.ok(w, 'a window after 5 s');
  assert.ok(w.frames >= 300 && w.frames <= 320, `frames ${w.frames}`);
  assert.ok(Math.abs(w.draws - 150) <= 1, `draws ${w.draws}`);
  assert.equal(w.progs, 1);
  assert.equal(w.texb, 2);
  assert.equal(w.timer, 'ext');
  assert.ok(Math.abs(w.gpuMs - 2) < 0.01, `gpuMs ${w.gpuMs}`);
  assert.equal(w.gpuMaxMs, 2);
  assert.equal(w.frame, P.frame);
});

test('no timer: counts only, gpuMs null', opts, () => {
  const L = lib();
  const P = L.omwGlPerf(100);
  const ctx = fakeCtx({ timer: false });
  P.install(ctx);
  P.frameBegin(true); ctx.drawArrays(4, 0, 3); P.frameEnd(0);
  let w: Any;
  for (let t = 10; !w; t += 10) { P.frameBegin(true); ctx.drawArrays(4, 0, 3); ctx.drawArrays(4, 0, 3); w = P.frameEnd(t); }
  assert.equal(w.draws, 2);
  assert.equal(w.gpuMs, null);
  assert.equal(w.timer, 'none');
});

test('the telemetry fields: the same names on WebGL2 and WebGPU', opts, () => {
  const L = lib();
  const gl = { frames: 300, draws: 1466.4, progs: 212.2, texb: 1803.9, gpuMs: 7.456, gpuMaxMs: 12.34, timer: 'ext' };
  assert.equal(L.omwGlPerfTelemetry(gl, null, 'webgl2'), ' draws=1466 progs=212 texb=1804 gpuMs=7.46 gpuMaxMs=12.3');
  assert.equal(L.omwGlPerfTelemetry(gl, null, undefined), ' draws=1466 progs=212 texb=1804 gpuMs=7.46 gpuMaxMs=12.3', 'a default boot is WebGL2');
  assert.equal(L.omwGlPerfTelemetry({ ...gl, gpuMs: null, gpuMaxMs: null }, null, 'webgl2'), ' draws=1466 progs=212 texb=1804 gpuMs=-');
  assert.equal(L.omwGlPerfTelemetry(null, null, 'webgl2'), '', 'nothing published yet');
  assert.equal(L.omwGlPerfTelemetry(gl, { draws: 1674.2, pipelines: 0.1 }, 'webgpu'), ' draws=1674 gpuMs=-', 'WebGPU: its recorder\'s draws');
  assert.equal(L.omwGlPerfTelemetry(gl, null, 'webgpu'), '');
});

// OT3-1893: every live WebGPU line said gpuMs=-, so no look could be judged on a player's integrated GPU.
test('WebGPU telemetry carries the measured GPU time and its parts, or an estimate that is never filed as one', opts, () => {
  const L = lib();
  const timed = { draws: 1674.2, gpuMs: 7.456, gpuMaxMs: 12.34, gpuTimed: 10, gpuEstMs: 9.9, gpuShadow: 1.04, gpuBefore: 0, gpuScene: 4.4, gpuPost: 1.2, gpuCanvas: 0.61 };
  assert.equal(L.omwGlPerfTelemetry(null, timed, 'webgpu'),
    ' draws=1674 gpuMs=7.46 gpuMaxMs=12.3 gpuParts=shadow:1.0,before:0.0,scene:4.4,post:1.2,canvas:0.6');
  assert.equal(L.omwGlPerfTelemetry(null, { draws: 1674.2, gpuMs: null, gpuMaxMs: null, gpuEstMs: 11.26 }, 'webgpu'),
    ' draws=1674 gpuMs=- gpuEstMs=11.3');
  assert.equal(L.omwGlPerfTelemetry(null, { draws: 1674.2, gpuMs: null, gpuEstMs: null }, 'webgpu'), ' draws=1674 gpuMs=-');
});

// OT3-1074 follow-up (OT3-1065 pass 176): a single 2-45 s WebGPU window is likely first-use pipeline
// compile; the line now names how many pipelines the window created and the ms inside the create calls.
test('WebGPU telemetry carries pipelinesNew= and pipelineMs=', opts, () => {
  const L = lib();
  assert.equal(L.omwGlPerfTelemetry(null, { draws: 1674.2, pipelinesNew: 41, pipelineMs: 2311.46 }, 'webgpu'),
    ' draws=1674 gpuMs=- pipelinesNew=41 pipelineMs=2311.5');
  assert.equal(L.omwGlPerfTelemetry(null, { draws: 900, pipelinesNew: 0, pipelineMs: 0 }, 'webgpu'),
    ' draws=900 gpuMs=- pipelinesNew=0 pipelineMs=0.0');
});

test('the WebGPU scene times every pipeline and shader-module create and publishes the totals', opts, (t) => {
  const sceneUrl = new URL('../../wasm-build/webgpu/wgpu_scene.cpp', import.meta.url);
  if (!existsSync(sceneUrl)) { t.skip('wasm-build/ is not part of the server image'); return; }
  const src = readFileSync(sceneUrl, 'utf8');
  const lines = src.split('\n');
  let n = 0;
  lines.forEach((l, i) => {
    if (!/wgpuDeviceCreate(RenderPipeline|ComputePipeline|ShaderModule)\(/.test(l)) return;
    n++;
    srcMatch(lines[i + 1] ?? '', /pipelineMs \+= emscripten_get_now\(\) - t0/, 'timed: line ' + (i + 1));
  });
  assert.equal(n, 3, 'the scene creates render and compute pipelines and shader modules');
  srcMatch(src, /pipelinesNew: \$0, pipelineMs: \$1/);
  srcMatch(src, /w\.sum\(&FramePerf::pipelinesCreated\), w\.sumMs\(&FramePerf::pipelineMs\)/);
});

test('the page wires it: the game canvas only, around the pump, into the telemetry line', opts, () => {
  srcMatch(html, /window\.__omwGlCount = \/\[\?&\]glperf=0\\b\/\.test\(location\.search\) \? null : omwGlPerf\(5000\)/);
  srcMatch(html, /this\.id === 'canvas'\) window\.__omwGlCount\.install\(ctx\)/);
  const pump = /function pumpFrame\(e\)\{[\s\S]*?scheduleNext\(\);\n {7}\}/.exec(html)?.[0] ?? '';
  assert.ok(pump, 'pumpFrame found');
  const begin = pump.indexOf('glp.frameBegin(glTimed)'), call = pump.indexOf('Module._omw_pump_frame()'), end = pump.indexOf('glp.frameEnd(b)');
  assert.ok(begin > 0 && call > begin && end > call, 'frameBegin, the engine frame, frameEnd in that order');
  srcMatch(pump, /window\.__omwGlPerf = glw/);
  srcMatch(html, /\+ omwGlPerfTelemetry\(window\.__omwGlPerf, globalThis\.__omwWgpuPerf, window\.__omwRenderer && window\.__omwRenderer\.chosen\)/);
});

const atlasLib = (): Any => new Function(`${block('GLPERF')}; return { omwAtlasTelemetry };`)();

// OT3-2405: whether finding 826's wait (OSG asking the hidden WebGL2 context for its links) is gone was inferred, never seen.
test('OT3-2405: on WebGPU the hidden context counts its program links, and nothing else', opts, () => {
  const L = lib();
  let t = 0;
  const ctx: Any = { drawElements() {}, useProgram() {}, bindTexture() {}, linkProgram() { t += 2; }, getProgramParameter() { t += 30; return true; } };
  const draw = ctx.drawElements;
  const P = L.omwGlPerf(5000, () => t);
  P.installLinks(ctx);
  assert.equal(ctx.drawElements, draw, 'its draws are not wrapped');
  P.frameEnd(0);
  const p = {};
  ctx.linkProgram(p); ctx.getProgramParameter(p, 0x8B82);
  const w = P.frameEnd(6000);
  assert.equal(L.omwGlPerfTelemetry(w, { draws: 900 }, 'webgpu'), ' draws=900 gpuMs=- glLinks=1 glLinkMs=32.0 glLinkMaxMs=32.0');
  assert.equal(L.omwGlPerfTelemetry(P.frameEnd(12000), { draws: 900 }, 'webgpu'), ' draws=900 gpuMs=-', 'none: no fields');
  srcMatch(html, /this\.id === 'canvas-gl-bringup'\) window\.__omwGlCount\.installLinks\(ctx\)/);
  srcMatch(html, /gl\.id = 'canvas-gl-bringup'/);
});

// OT3-1065 pass 184 (parallel to OT3-1649): WebGL2 program links. OSG links and asks LINK_STATUS at
// once, so the main thread blocks in those two calls; the counter names how many links a window made
// and the ms spent blocked in them.
test('program links: counted, timed across linkProgram + its first LINK_STATUS, in the telemetry line', opts, () => {
  const L = lib();
  const ctx = fakeCtx();
  let clock = 0;
  ctx.linkProgram = function (this: Any, p: Any) { assert.equal(this, ctx); clock += 2; p.linked = true; };
  ctx.getProgramParameter = function (this: Any, p: Any, pname: number) { assert.equal(this, ctx); if (pname === 0x8b82) clock += p.wait; return pname === 0x8b82 ? p.linked : 7; };
  const P = L.omwGlPerf(100, () => clock);
  assert.equal(P.install(ctx), true);
  P.frameBegin(false); P.frameEnd(0);
  const a = { wait: 30 }, b = { wait: 8 };
  ctx.linkProgram(a); assert.equal(ctx.getProgramParameter(a, 0x8b82), true);
  assert.equal(ctx.getProgramParameter(a, 0x8b82), true, 'a second query is not a link');
  assert.equal(ctx.getProgramParameter(a, 0x8b89), 7, 'other pnames pass through untimed');
  ctx.linkProgram(b); ctx.getProgramParameter(b, 0x8b82);
  const w = P.frameEnd(200);
  assert.ok(w);
  assert.equal(w.programsNew, 2);
  assert.equal(w.linkMs, 42, '2+30 and 2+8 ms; the repeat query adds nothing');
  assert.equal(w.linkMaxMs, 32);
  assert.equal(L.omwGlPerfTelemetry(w, null, 'webgl2').replace(/^.* gpuMs=-/, ''), ' programsNew=2 linkMs=42.0 linkMaxMs=32.0');
  const w2 = P.frameEnd(400);
  assert.equal(w2.programsNew, 0);
  assert.equal(w2.linkMaxMs, 0, 'the max resets each window');
  srcNoMatch(L.omwGlPerfTelemetry(w2, null, 'webgl2'), /programsNew/, 'no links: no fields');
});

// OT3-3688: WebGL2 waits for a shader where it is first used. Whether that is behind a load or in play was not to be read.
test('OT3-3688: the frames that waited for new shaders, since the page was opened: at the start, at a door, in play', opts, () => {
  const L = lib(), ctx = fakeCtx(), g = globalThis as Any;
  let clock = 0;
  ctx.linkProgram = () => { clock += 1; };
  ctx.getProgramParameter = (p: Any) => { clock += p.wait; return true; };
  ctx.getShaderParameter = (s: Any, pname: number) => { if (pname === 0x8b81) clock += s.wait; return 7; };
  const P = L.omwGlPerf(5000, () => clock);
  P.install(ctx);
  const link = (wait: number) => { const p = { wait }; ctx.linkProgram(p); ctx.getProgramParameter(p, 0x8b82); };
  const said = () => L.omwGlWaitTelemetry(P.waits, 'webgl2');
  const had = g.__omwCross;
  try {
    delete g.__omwCross;
    P.frameEnd(0);
    assert.equal(said(), '', 'nothing yet: no field');
    assert.equal(ctx.getShaderParameter({ wait: 40 }, 0x8b81), 7);
    link(59); P.frameEnd(16); // 100 ms, before any place
    g.__omwCross = { n: 1 };
    link(200); link(149); P.frameEnd(32); // the frame that loaded one: one stop of 351 ms
    link(4); P.frameEnd(48); // 5 ms are no stop
    ctx.getShaderParameter({ wait: 500 }, 0x8b4f); clock += 500; P.frameEnd(64); // another question, and a frame slow for other reasons
    link(60); P.frameEnd(80); link(19); P.frameEnd(96); // play
    g.__omwCross = { n: 1, parts: 3 }; link(29); P.frameEnd(112); // a border made ready ahead, on foot (OT3-3253)
    assert.equal(said(), ' glWait=start:1/100/100,door:1/351/351,play:3/111/61');
    P.frameEnd(9000);
    assert.equal(said(), ' glWait=start:1/100/100,door:1/351/351,play:3/111/61', 'totals: a new window does not clear them');
    assert.equal(L.omwGlWaitTelemetry(P.waits, 'webgpu'), '');
    assert.equal(L.omwGlWaitTelemetry(undefined, 'webgl2'), '', '?glperf=0');
  } finally { if (had === undefined) delete g.__omwCross; else g.__omwCross = had; }
  srcMatch(html, /\+ omwGlWaitTelemetry\(window\.__omwGlCount && window\.__omwGlCount\.waits, window\.__omwRenderer && window\.__omwRenderer\.chosen\)/);
});

test('OT3-1069 the atlas fields: on/off, packed meshes, merged states, live and peak memory, refusals', opts, () => {
  const { omwAtlasTelemetry } = atlasLib();
  assert.equal(omwAtlasTelemetry(undefined), '', 'an engine without the counters says nothing');
  assert.equal(omwAtlasTelemetry({ on: 0 }), ' atlas=0');
  assert.equal(omwAtlasTelemetry({ on: 1 }), ' atlas=1 atlasMeshes=0 atlasMerged=0 atlasMb=0.0 atlasPeakMb=0.0 atlasMs=0', 'on, nothing loaded yet');
  assert.equal(omwAtlasTelemetry({ on: 1, meshes: 312, merged: 941, liveMb: 87.25, peakMb: 91.04, buildMs: 1834.6, refusedFit: 0, refusedWaste: 12, refusedBudget: 0 }),
    ' atlas=1 atlasMeshes=312 atlasMerged=941 atlasMb=87.3 atlasPeakMb=91.0 atlasMs=1835 atlasRefused=0/12/0');
  srcMatch(html, /\+ omwAtlasTelemetry\(globalThis\.__omwAtlas\)/);
  // OT3-1069: nothing packed says why (the three largest reasons); once something is, it does not.
  const why = { units: 3, controllers: 40, texMat: 0, rigMorph: 12, uvRange: 2210, notDxt: 93, mipsShort: 5084, single: 40, stateDiffers: 7 };
  assert.equal(omwAtlasTelemetry({ on: 1, meshes: 0, why }),
    ' atlas=1 atlasMeshes=0 atlasMerged=0 atlasMb=0.0 atlasPeakMb=0.0 atlasMs=0 atlasWhy=mipsShort:5084,uvRange:2210,notDxt:93');
  assert.equal(omwAtlasTelemetry({ on: 1, meshes: 0, why: { single: 4, controllers: 4 } }).replace(/.* atlasWhy=/, ''), 'controllers:4,single:4', 'ties by name');
  assert.equal(omwAtlasTelemetry({ on: 1, meshes: 0, why: { single: 0 } }), ' atlas=1 atlasMeshes=0 atlasMerged=0 atlasMb=0.0 atlasPeakMb=0.0 atlasMs=0', 'nothing looked at yet');
  srcNoMatch(omwAtlasTelemetry({ on: 1, meshes: 5, why }), /atlasWhy/);
});

// OT3-1239: vd= and vdWhy= on the [telemetry] line, read off the controller's page mirror.
test('OT3-1239: omwVdTelemetry says the live view distance and the controller\'s last decision', opts, () => {
  const { omwVdTelemetry } = new Function(`${block('GLPERF')}; return { omwVdTelemetry };`)();
  assert.equal(omwVdTelemetry({ viewDistance: '16384', viewDistanceWhy: 'start 0.0ms c16384 d0 u0' }), ' vd=16384 vdWhy=start vdCeil=16384');
  assert.equal(omwVdTelemetry({ viewDistance: '14336', viewDistanceWhy: 'up-undone 24.5ms c16384 d3 u1 l24.5ms' }), ' vd=14336 vdWhy=up-undone vdCeil=16384');
  assert.equal(omwVdTelemetry({ viewDistance: '16384', viewDistanceWhy: 'futile 26.5ms c16384 d4 u1 f2 r60s' }), ' vd=16384 vdWhy=futile vdCeil=16384');
  assert.equal(omwVdTelemetry({ viewDistance: '8192' }), ' vd=8192', 'distance known, no decision yet');
  assert.equal(omwVdTelemetry({}), '', 'controller not running (older engine, sim peer)');
  assert.equal(omwVdTelemetry(undefined), '');
  srcMatch(html, /\+ omwVdTelemetry\(s\)/, 'the line appends it');
});

test('OT3-1793: the WebGPU line carries the window\'s health sums; an older engine and WebGL2 send none', opts, () => {
  const { omwGlPerfTelemetry, omwWgpuHealthTelemetry } = new Function(`${block('GLPERF')}; return { omwGlPerfTelemetry, omwWgpuHealthTelemetry };`)();
  const w = { draws: 1674.2, pipelinesNew: 3, pipelineMs: 12.04, missModules: 0, missTextures: 1500, missUniforms: 2,
    skippedDraws: 7, keptSum: 41000.4, pendingPipelines: 4, asyncFail: 0, texSkipped: 1 };
  assert.equal(omwWgpuHealthTelemetry(w),
    ' missModules=0 missTextures=1500 missUniforms=2 skippedDraws=7 keptDraws=41000 pendingPipelines=4 asyncFail=0 texSkipped=1');
  assert.equal(omwGlPerfTelemetry(null, w, 'webgpu'), ' draws=1674 gpuMs=- pipelinesNew=3 pipelineMs=12.0'
    + ' missModules=0 missTextures=1500 missUniforms=2 skippedDraws=7 keptDraws=41000 pendingPipelines=4 asyncFail=0 texSkipped=1');
  assert.equal(omwGlPerfTelemetry(null, { draws: 900 }, 'webgpu'), ' draws=900 gpuMs=-', 'an engine before OT3-1793');
  assert.equal(omwWgpuHealthTelemetry({ missTextures: 0 }), ' missModules=- missTextures=0 missUniforms=- skippedDraws=- keptDraws=- pendingPipelines=- asyncFail=- texSkipped=-');
  srcNoMatch(omwGlPerfTelemetry({ frames: 10, draws: 5, progs: 1, texb: 1, gpuMs: null }, w, 'webgl2'), /missTextures/, 'WebGL2 unchanged');
  const scene = new URL('../../wasm-build/webgpu/wgpu_scene.cpp', import.meta.url);
  if (existsSync(scene)) srcMatch(readFileSync(scene, 'utf8'), /missModules: \$0, missTextures: \$1, missUniforms: \$2,\s+skippedDraws: \$3, keptSum: \$4, pendingPipelines: \$5, deferredDraws: \$6, asyncFail: \$7, texSkipped: \$8/);
});
