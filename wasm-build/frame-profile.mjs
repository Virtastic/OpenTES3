// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1029 (round 10): WHERE A BROWSER FRAME GOES, on either renderer. Measurement only.
//
// osg-bench (wasm-build/webgpu/tools/osg-bench) times the recording in node; the browser's frame
// also holds the JS glue (emdawnwebgpu's wgpu* / the GL emulation's gl*), the browser's own work
// on the page's main thread (rAF dispatch, the canvas present), the GC, and the GPU process. Round
// 9's bench said ~0.90-0.93x WebGL2; the browser said 1.105x (s1000 on 0b1ef2a7). This splits the
// browser's frame instead of modelling it:
//
//   captureFrameProfile(c)  on one harness client (mp-harness.mjs handle), for `seconds`:
//     - V8's sampling profiler on the page (Profiler.*: the main thread, where the engine runs);
//     - a Chrome trace of every process (Tracing.* on the browser target: the GPU process's
//       threads, the compositor, the page's rAF tasks);
//     - each Chrome thread's CPU time from /proc (gpu-memory.mjs chromeCpuSnapshot);
//     - the engine's own numbers: window.__omwPhase (?perfstats=1: cull / draw ms),
//       globalThis.__omwWgpuPerf (the WebGPU recording's split).
//   profileSplit(profile, symbols)  the main thread's samples by phase (cull, draw, the rest of
//     OMW::Engine::frame, outside the engine) x kind (wasm, the WebGPU JS glue, the GL JS glue,
//     other JS, GC, the browser's native work "(program)", idle), the draw's wasm by the bridge's
//     markers, and the heaviest functions (wasm names from openmw.js.symbols, --emit-symbol-map).
//   traceThreads(events)  each traced thread's busy time (merged top-level slices) and its
//     heaviest slices by self time (the GPU process: Dawn's command handling, the present).
//
// In a scenario: HARNESS_WG_PROFILE=<view,view|all> makes _webgpuab.mjs shot() capture one after
// the frame sample of those views (the sample's p50 stays unprofiled) and write
// <renderer>-<view>.cpuprofile / .trace.json / .profile.json next to the PNG.
// Offline: node wasm-build/frame-profile.mjs <dir>/<renderer>-<view> [--symbols openmw.js.symbols]
// (play/openmw.js.symbols by default: copy it from the engine image's /srv/e/<hash>/).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromeCpuSnapshot, cpuUsage } from './gpu-memory.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

/** The trace categories: top-level tasks, the GPU process and Dawn, the compositor, the rAF tasks. */
export const TRACE_CATEGORIES = ['toplevel', 'gpu', 'gpu.dawn', 'gpu.service', 'viz', 'cc', 'devtools.timeline', 'v8', 'blink'];

/** Is `name` one of HARNESS_WG_PROFILE's views ("all" or "1": every one)? */
export function profileWanted(name, env = process.env.HARNESS_WG_PROFILE) {
  const v = String(env ?? '').trim();
  if (!v || v === '0') return false;
  if (v === 'all' || v === '1') return true;
  return v.split(',').map((s) => s.trim()).includes(String(name));
}

/** The query a profiled client boots with: ?perfstats=1 (window.__omwPhase), only while profiling. */
export function profileQuery(env = process.env.HARNESS_WG_PROFILE) {
  const v = String(env ?? '').trim();
  return v && v !== '0' ? '&perfstats=1' : '';
}

/** openmw.js.symbols ("index:name" a line) -> Map(index -> name). */
export function symbolTable(text) {
  const m = new Map();
  for (const line of String(text ?? '').split('\n')) {
    const i = line.indexOf(':');
    if (i > 0) { const n = Number(line.slice(0, i)); if (Number.isInteger(n)) m.set(n, line.slice(i + 1).trim()); }
  }
  return m;
}

/** V8's name of a wasm function without a name section ("$func123", "wasm-function[123]") -> 123, else null. */
export function wasmIndexOf(functionName) {
  const m = /^(?:\$func(\d+)|wasm-function\[(\d+)\])$/.exec(String(functionName ?? ''));
  return m ? Number(m[1] ?? m[2]) : null;
}

const isWasmFrame = (cf) => /^wasm:\/\//.test(cf.url ?? '') || wasmIndexOf(cf.functionName) !== null;

/** A profile node's display name: the wasm symbol when known, else V8's. */
function nameOf(cf, symbols) {
  const idx = wasmIndexOf(cf.functionName);
  if (idx !== null && symbols && symbols.has(idx)) return symbols.get(idx);
  return cf.functionName || '(anonymous)';
}

// The phase markers (inclusive: the first one on a sample's stack, from the root, wins).
const PHASES = [
  ['cull', /^osgUtil::SceneView::cull\(|^osgViewer::Renderer::cull\(/],
  ['draw', /^osgUtil::SceneView::draw\(|^osgViewer::Renderer::draw\(/],
  ['engine', /^OMW::Engine::frame\(unsigned int, float\)$|^osgViewer::ViewerBase::frame\(/],
];
// Inside the draw, the WebGPU bridge's pieces (inclusive; the innermost marker wins).
const DRAW_PARTS = [
  ['Scene::draw', /^OmwWgpu::Scene::draw\(/],
  ['Scene::endFrame (submit)', /^OmwWgpu::Scene::endFrame\(/],
  ['RenderLeaf / State (OSG)', /^osgUtil::RenderLeaf::render|^osg::State::apply|^OmwWgpu::WgRenderLeaf|WgRenderLeaf::render/],
];

// The browser's own API, as V8 names its native callbacks (no url): WebGL2RenderingContext's and
// the WebGPU objects' methods (GPUDevice, GPUQueue, GPURenderPassEncoder, ...), and the JS<->wasm
// crossing (wasm-to-js wrappers, the BigInt<->i53 conversions of MEMORY64, the heap views).
const GL_NATIVE = /^(bindVertexArray|bindBuffer|bindTexture|bindFramebuffer|bindRenderbuffer|bindSampler|bufferData|bufferSubData|drawElements|drawArrays|drawElementsInstanced|drawArraysInstanced|drawRangeElements|uniform[1-4][fi]v?|uniform[1-4]u?i?v?|uniformMatrix[234](x[234])?fv|useProgram|getParameter|getError|enable|disable|blendFunc|blendFuncSeparate|blendEquation|blendEquationSeparate|depthFunc|depthMask|colorMask|cullFace|frontFace|activeTexture|texParameteri|texParameterf|texSubImage2D|texImage2D|vertexAttribPointer|vertexAttribIPointer|enableVertexAttribArray|disableVertexAttribArray|vertexAttrib[1-4]f|clear|clearColor|clearDepth|viewport|scissor|polygonOffset|stencilFunc|stencilOp|stencilMask|getUniformLocation|invalidateFramebuffer|readPixels|flush|drawBuffers|blitFramebuffer|samplerParameteri|getExtension|isEnabled)$/;
const GPU_NATIVE = /^(setBindGroup|setPipeline|setVertexBuffer|setIndexBuffer|drawIndexed|draw|drawIndirect|drawIndexedIndirect|setViewport|setScissorRect|setBlendConstant|setStencilReference|executeBundles|end|finish|submit|writeBuffer|writeTexture|copyBufferToBuffer|copyTextureToTexture|beginRenderPass|beginComputePass|dispatchWorkgroups|createBindGroup|createBuffer|createTexture|createView|createSampler|createCommandEncoder|createRenderPipeline|getCurrentTexture|mapAsync|getMappedRange|unmap|destroy|pushDebugGroup|popDebugGroup|insertDebugMarker|resolveQuerySet|onSubmittedWorkDone|beginOcclusionQuery|endOcclusionQuery|setLabel|label)$/;
const INTEROP = /^(wasm-to-js|js-to-wasm|bigintToI53Checked|growMemViews|get buffer|readI53FromI64|writeI53ToI64|UTF8ToString|stringToUTF8|INT53|getHeapMax)/;

/** The kind of a sample's leaf frame. */
function kindOf(cf, name) {
  if (cf.functionName === '(idle)') return 'idle';
  if (cf.functionName === '(garbage collector)') return 'gc';
  if (cf.functionName === '(program)') return 'program';
  if (cf.functionName === '(root)') return 'program';
  if (isWasmFrame(cf)) return 'wasm';
  if (!cf.url && GPU_NATIVE.test(name)) return 'webgpu-api';
  if (!cf.url && GL_NATIVE.test(name)) return 'webgl-api';
  if (INTEROP.test(name)) return 'js-interop';
  if (/^_?wgpu|^WebGPU|^emwgpu|^_emwgpu/i.test(name)) return 'js-webgpu';
  if (/^_?(emscripten_)?gl[A-Z]|^_?glu?[A-Z]|^GL\.|^webgl/.test(name)) return 'js-gl';
  return 'js-other';
}

/**
 * A V8 cpuprofile (Profiler.stop's profile: { nodes: [{ id, callFrame, children }], samples,
 * timeDeltas, startTime, endTime }) -> { ms (the profile's span), byKind, byPhase: { <phase>:
 * { ms, <kind>: ms } }, drawParts: { <part>: ms }, topSelf: [{ name, kind, ms }], topJs }. Times in
 * ms over the whole profile; divide by the frame count for per-frame numbers (splitPerFrame).
 */
export function profileSplit(profile, symbols = null, { top = 25 } = {}) {
  const nodes = new Map();
  for (const n of profile?.nodes ?? []) nodes.set(n.id, { ...n, parent: null });
  for (const n of nodes.values()) for (const c of n.children ?? []) { const ch = nodes.get(c); if (ch) ch.parent = n.id; }
  const memo = new Map();
  // Per node: { name, kind, phase, part } from its stack, computed once.
  const info = (id) => {
    if (memo.has(id)) return memo.get(id);
    const n = nodes.get(id);
    const name = nameOf(n.callFrame, symbols);
    const up = n.parent !== null ? info(n.parent) : { phase: 'outside', part: null };
    let phase = up.phase;
    if (phase === 'outside' || phase === 'engine') {
      for (const [p, re] of PHASES) if (re.test(name)) { if (phase === 'outside' || p !== 'engine') phase = p; break; }
    }
    let part = up.part;
    if (phase === 'draw') for (const [p, re] of DRAW_PARTS) if (re.test(name)) part = p;
    const r = { name, kind: kindOf(n.callFrame, name), phase, part };
    memo.set(id, r);
    return r;
  };
  const byKind = {}, byPhase = {}, drawParts = {}, self = new Map();
  const add = (o, k, v) => { o[k] = (o[k] ?? 0) + v; };
  const samples = profile?.samples ?? [], deltas = profile?.timeDeltas ?? [];
  let total = 0;
  for (let i = 0; i < samples.length; i++) {
    // timeDeltas[i] is the time BEFORE sample i; the sample's own span is the next delta.
    const dt = Math.max(0, Number(deltas[i + 1] ?? 0)) / 1000;
    if (!nodes.has(samples[i])) continue;
    const s = info(samples[i]);
    total += dt;
    add(byKind, s.kind, dt);
    const ph = (byPhase[s.phase] ??= { ms: 0 });
    ph.ms += dt;
    add(ph, s.kind, dt);
    if (s.phase === 'draw') add(drawParts, s.part ?? 'other (OSG draw, the GL path)', dt);
    const key = s.kind + '\u0000' + s.name;
    self.set(key, (self.get(key) ?? 0) + dt);
  }
  const list = [...self.entries()].map(([k, ms]) => { const [kind, name] = k.split('\u0000'); return { name, kind, ms: r2(ms) }; })
    .sort((a, b) => b.ms - a.ms);
  const round = (o) => { for (const k of Object.keys(o)) o[k] = typeof o[k] === 'number' ? r2(o[k]) : round(o[k]); return o; };
  return { ms: r2(total), byKind: round(byKind), byPhase: round(byPhase), drawParts: round(drawParts),
    topSelf: list.slice(0, top), topJs: list.filter((x) => x.kind.startsWith('js')).slice(0, top) };
}

const r2 = (x) => Math.round(x * 100) / 100;

/**
 * Chrome trace events ({ ph, name, pid, tid, ts, dur, args }) -> per thread { process, thread,
 * busyMs (the union of its complete slices), topSelf: [{ name, ms }] } over the trace span, the
 * busiest first, plus { spanMs, rafs: the engine's frames on the renderer main thread (pumpFrame
 * calls, else FireAnimationFrame) }.
 */
export function traceThreads(events, { top = 8, minBusyMs = 1 } = {}) {
  const procName = new Map(), thrName = new Map();
  const byThread = new Map();
  let t0 = Infinity, t1 = -Infinity;
  for (const e of events ?? []) {
    if (e.ph === 'M') {
      if (e.name === 'process_name') procName.set(e.pid, e.args?.name ?? '');
      if (e.name === 'thread_name') thrName.set(`${e.pid}:${e.tid}`, e.args?.name ?? '');
      continue;
    }
    if (e.ph !== 'X' || !Number.isFinite(e.ts) || !Number.isFinite(e.dur)) continue;
    const k = `${e.pid}:${e.tid}`;
    (byThread.get(k) ?? byThread.set(k, []).get(k)).push(e);
    if (e.ts < t0) t0 = e.ts;
    if (e.ts + e.dur > t1) t1 = e.ts + e.dur;
  }
  const out = [];
  let rafs = 0;
  for (const [k, evs] of byThread) {
    evs.sort((a, b) => a.ts - b.ts || b.dur - a.dur);
    let busy = 0, end = -Infinity;
    const selfMs = new Map();
    const stack = [];
    for (const e of evs) {
      if (e.ts >= end) { busy += e.dur; end = e.ts + e.dur; } else if (e.ts + e.dur > end) { busy += e.ts + e.dur - end; end = e.ts + e.dur; }
      while (stack.length && stack[stack.length - 1].end <= e.ts) stack.pop();
      if (stack.length) { const p = stack[stack.length - 1]; selfMs.set(p.name, (selfMs.get(p.name) ?? 0) - e.dur); }
      selfMs.set(e.name, (selfMs.get(e.name) ?? 0) + e.dur);
      stack.push({ name: e.name, end: e.ts + e.dur });
    }
    const [pid] = k.split(':');
    const thread = thrName.get(k) ?? k;
    // The engine's frames: index.html's pumpFrame (a MessageChannel task, one a frame), else the
    // rAF callbacks (several a frame: the page's own loops fire them too).
    if (thread === 'CrRendererMain') {
      const pumps = evs.filter((e) => e.name === 'FunctionCall' && e.args?.data?.functionName === 'pumpFrame').length;
      rafs = Math.max(rafs, pumps || evs.filter((e) => e.name === 'FireAnimationFrame').length);
    }
    if (busy / 1000 < minBusyMs) continue;
    out.push({ process: procName.get(Number(pid)) ?? pid, thread, busyMs: r2(busy / 1000),
      topSelf: [...selfMs.entries()].map(([name, us]) => ({ name, ms: r2(us / 1000) })).filter((x) => x.ms > 0).sort((a, b) => b.ms - a.ms).slice(0, top) });
  }
  out.sort((a, b) => b.busyMs - a.busyMs);
  return { spanMs: Number.isFinite(t1 - t0) ? r2((t1 - t0) / 1000) : 0, rafs, threads: out };
}

/** Everything in ms per frame: profileSplit's numbers divided by `frames`. */
export function splitPerFrame(split, frames) {
  const f = Number(frames) > 0 ? Number(frames) : 1;
  const div = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? r2(v / f) : div(v)]));
  return { frames: f, ms: r2(split.ms / f), byKind: div(split.byKind), byPhase: div(split.byPhase), drawParts: div(split.drawParts),
    topSelf: split.topSelf.map((x) => ({ ...x, ms: r2(x.ms / f) })), topJs: split.topJs.map((x) => ({ ...x, ms: r2(x.ms / f) })) };
}

/** One log line of a per-frame split: "frame 33.1 ms: cull 9.2 (wasm 9.0), draw 15.1 (wasm 9.8, js-webgpu 3.1, ...), ...". */
export function splitLine(pf) {
  const parts = (o) => Object.entries(o).filter(([k, v]) => k !== 'ms' && v >= 0.05).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ');
  const ph = ['cull', 'draw', 'engine', 'outside'].filter((p) => pf.byPhase[p]).map((p) => `${p} ${pf.byPhase[p].ms} (${parts(pf.byPhase[p])})`);
  return `main thread per frame (${pf.frames} frames) ${pf.ms} ms: ${ph.join('; ')}; draw parts: ${parts(pf.drawParts) || '-'}`;
}

/**
 * The page-side sampler of the engine's own per-frame phases (?perfstats=1: window.__omwPhase is a
 * new object every engine frame), unprofiled: every new object over `ms`, read on each rAF (the
 * page fires several a frame). Resolves to JSON { n, cull: [..], draw: [..] }.
 */
export function phaseSampleExpr(ms) {
  const n = Math.max(1, Math.round(Number(ms) || 0));
  return `new Promise(function(r){var last=null,c=[],d=[],end=performance.now()+${n};`
    + 'function f(t){var p=globalThis.__omwPhase;if(p&&p!==last){last=p;c.push(+p.cull);d.push(+p.draw);}'
    + 'if(t<end)requestAnimationFrame(f);else r(JSON.stringify({n:c.length,cull:c,draw:d}));}requestAnimationFrame(f);})';
}

/** phaseSampleExpr's answer and the frame mean -> { n, cullP50, drawP50, cullMean, drawMean, restMean } (ms). */
export function phaseSummary(sample, frameMean = null) {
  const q = (xs) => { const v = xs.filter(Number.isFinite).sort((a, b) => a - b); return v.length ? r2(v[Math.floor((v.length - 1) / 2)]) : null; };
  const m = (xs) => { const v = xs.filter(Number.isFinite); return v.length ? r2(v.reduce((a, b) => a + b, 0) / v.length) : null; };
  const cull = sample?.cull ?? [], draw = sample?.draw ?? [];
  const cullMean = m(cull), drawMean = m(draw);
  return { n: cull.length, cullP50: q(cull), drawP50: q(draw), cullMean, drawMean,
    restMean: Number.isFinite(frameMean) && cullMean !== null ? r2(frameMean - cullMean - drawMean) : null };
}

/**
 * Captures a profile on client `c` (mp-harness.mjs handle with cdp/browserCdp/onBrowserCdp/eval
 * and chromePid) for `seconds`: { seconds, profile, trace: [events], cpu, phase, perf, error? }.
 * Tracing is skipped (trace: null) when the handle has no browser session.
 */
export async function captureFrameProfile(c, { seconds = 4, sampleUs = 500, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  const out = { seconds, profile: null, trace: null, cpu: null, phase: null, perf: null, phases: null, perfBefore: null, errors: [] };
  // First, unprofiled (a sampling profiler slows wasm<->JS crossings, the GL path's most): the
  // engine's own cull / draw times each frame, and the WebGPU recording's 5 s window.
  if (typeof c.evalAsync === 'function') {
    out.phases = await c.evalAsync(phaseSampleExpr(seconds * 1000)).then((t) => JSON.parse(t)).catch((e) => { out.errors.push(`phases: ${e.message}`); return null; });
    out.perfBefore = await c.eval('JSON.stringify(globalThis.__omwWgpuPerf||null)').then((t) => JSON.parse(t || 'null')).catch(() => null);
  }
  const trace = [];
  let done = null, off = [];
  const tracing = typeof c.browserCdp === 'function';
  if (tracing) {
    off.push(c.onBrowserCdp('Tracing.dataCollected', (p) => { for (const e of p.value ?? []) trace.push(e); }));
    done = new Promise((res) => off.push(c.onBrowserCdp('Tracing.tracingComplete', res)));
  }
  const a = chromeCpuSnapshot(c.chromePid);
  try {
    await c.cdp('Profiler.enable');
    await c.cdp('Profiler.setSamplingInterval', { interval: sampleUs });
    await c.cdp('Profiler.start');
  } catch (e) { out.errors.push(`profiler: ${e.message}`); }
  if (tracing) {
    try {
      await c.browserCdp('Tracing.start', { transferMode: 'ReportEvents', traceConfig: { recordMode: 'recordAsMuchAsPossible', includedCategories: TRACE_CATEGORIES } });
    } catch (e) { out.errors.push(`tracing: ${e.message}`); done = null; }
  }
  await sleep(seconds * 1000);
  try { out.profile = (await c.cdp('Profiler.stop')).profile; await c.cdp('Profiler.disable'); } catch (e) { out.errors.push(`profiler stop: ${e.message}`); }
  if (done) {
    try {
      await c.browserCdp('Tracing.end');
      await Promise.race([done, sleep(60_000)]);
      out.trace = trace;
    } catch (e) { out.errors.push(`tracing end: ${e.message}`); }
  }
  for (const f of off) try { f(); } catch { /* gone */ }
  out.cpu = cpuUsage(a, chromeCpuSnapshot(c.chromePid));
  out.phase = await c.eval('JSON.stringify(globalThis.__omwPhase||null)').then((t) => JSON.parse(t || 'null')).catch(() => null);
  out.perf = await c.eval('JSON.stringify(globalThis.__omwWgpuPerf||null)').then((t) => JSON.parse(t || 'null')).catch(() => null);
  return out;
}

/** play/openmw.js.symbols (or `path`) as a symbol table, or null. */
export function loadSymbols(path = join(ROOT, 'play', 'openmw.js.symbols')) {
  try { return existsSync(path) ? symbolTable(readFileSync(path, 'utf8')) : null; } catch { return null; }
}

/** The report of one capture: the per-frame split, the busiest threads, the CPU per thread. */
export function profileReport(cap, { symbols = null, frames = null } = {}) {
  const split = cap.profile ? profileSplit(cap.profile, symbols) : null;
  const threads = cap.trace ? traceThreads(cap.trace) : null;
  const n = frames ?? (threads && threads.rafs > 0 ? threads.rafs : null);
  return { frames: n, split: split && n ? splitPerFrame(split, n) : split, threads, cpu: cap.cpu, phase: cap.phase };
}

// CLI: node wasm-build/frame-profile.mjs <prefix> [--symbols <file>] [--frames n]
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : null; };
  const symPath = opt('--symbols');
  const frames = opt('--frames');
  const prefix = args[0];
  if (!prefix) { console.error('usage: node wasm-build/frame-profile.mjs <dir>/<renderer>-<view> [--symbols openmw.js.symbols] [--frames n]'); process.exit(2); }
  const read = (ext) => { try { return JSON.parse(readFileSync(prefix + ext, 'utf8')); } catch { return null; } };
  const meta = read('.profile.json') ?? {};
  const cap = { profile: read('.cpuprofile'), trace: read('.trace.json'), cpu: meta.cpu ?? null, phase: meta.phase ?? null };
  const symbols = symPath ? symbolTable(readFileSync(symPath, 'utf8')) : loadSymbols();
  const rep = profileReport(cap, { symbols, frames: frames ? Number(frames) : null });
  if (rep.split?.byPhase) console.log(splitLine(rep.split));
  console.log(JSON.stringify({ ...rep, frameP50: meta.frameP50 ?? null, perf: meta.perf ?? null }, null, 2));
}
