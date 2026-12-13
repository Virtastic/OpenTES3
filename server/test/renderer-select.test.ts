// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-255 (WG13) / OT3-258 (WG16): the engine page's renderer selection. WebGL2 stays the
// default and a default boot does nothing new (no probe, no log, no telemetry field, the engine
// script loads synchronously as before); WebGPU is opt-in (?renderer=, saved setting, a policy
// that ships empty) and every failure falls back to WebGL2 with a one-line reason.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import vm from 'node:vm';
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
const lib = (): Any => new Function(`${block('RENDERER')}; return { OMW_GPU_FEATURES, OMW_RENDERER_POLICY, omwBrowserFamily,
  omwRendererRequest, omwWebGpuProbe, omwRendererDecide, omwRendererLine, omwRendererTelemetry,
  OMW_GPU_ERROR_LIMIT, omwGpuErrorTrip, omwGpuErrorFatal, omwRendererPolicyNorm, omwRendererSettingsView,
  OMW_SOFTWARE_ADAPTER, omwGpuFallbackForced, omwGpuFailRemembered, omwGpuFailSticky, omwGpuFailVerdict, OMW_GPU_LOST_EARLY_MS, OMW_GPU_FAIL_KEEP_MS, omwSoftwareAdapter, omwAdapterLabel, omwWgslMissFatal };`)();

function adapter(features: string[], info: Record<string, unknown> = { vendor: 'nvidia', architecture: 'ampere' }) {
  return { features: new Set(features), info };
}
const gpu = (a: unknown) => ({ requestAdapter: async () => a });

test('policy ships empty: every browser family defaults to WebGL2', opts, () => {
  const L = lib();
  assert.deepEqual(L.OMW_RENDERER_POLICY, { webgpu: 'opt-in', webgpuFor: [] });
  for (const ua of ['Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36',
    'Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0', 'Mozilla/5.0 (Macintosh) AppleWebKit/605 Version/26.0 Safari/605']) {
    assert.deepEqual(L.omwRendererRequest('', null, L.OMW_RENDERER_POLICY, L.omwBrowserFamily(ua)), { want: 'webgl2', source: 'default' });
  }
  assert.equal(L.omwBrowserFamily('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36'), 'chrome-android');
  assert.equal(L.omwBrowserFamily('Mozilla/5.0 (Windows NT 10.0) Chrome/140.0 Safari/537.36 Edg/140.0'), 'edge');
  assert.deepEqual(L.OMW_GPU_FEATURES.required, ['texture-compression-bc']);
});

test('request order: ?renderer= beats the saved setting beats the policy; auto ignores the setting', opts, () => {
  const L = lib();
  const pol = { webgpu: ['chrome-desktop'] };
  assert.deepEqual(L.omwRendererRequest('?renderer=webgpu', 'webgl2', {}, 'firefox'), { want: 'webgpu', source: 'url' });
  assert.deepEqual(L.omwRendererRequest('?nomw&renderer=webgl2', 'webgpu', pol, 'chrome-desktop'), { want: 'webgl2', source: 'url' });
  assert.deepEqual(L.omwRendererRequest('', 'webgpu', {}, 'firefox'), { want: 'webgpu', source: 'setting' });
  assert.deepEqual(L.omwRendererRequest('?renderer=auto', 'webgpu', {}, 'firefox'), { want: 'webgl2', source: 'default' });
  assert.deepEqual(L.omwRendererRequest('', null, pol, 'chrome-desktop'), { want: 'webgpu', source: 'policy' });
  assert.deepEqual(L.omwRendererRequest('', 'garbage', pol, 'safari'), { want: 'webgl2', source: 'default' });
  assert.deepEqual(L.omwRendererRequest('?renderer=vulkan', null, {}, 'other'), { want: 'webgl2', source: 'default' });
});

test('OT3-258 the server policy: opt-in, a per-family default, and off (the kill switch)', opts, () => {
  const L = lib();
  // the older baked shape still reads; garbage is no policy
  assert.deepEqual(L.omwRendererPolicyNorm({ webgpu: ['edge'] }), { webgpu: 'default', webgpuFor: ['edge'] });
  assert.deepEqual(L.omwRendererPolicyNorm({ webgpu: [] }), { webgpu: 'opt-in', webgpuFor: [] });
  assert.equal(L.omwRendererPolicyNorm({ webgpu: 'on' }), null);
  assert.equal(L.omwRendererPolicyNorm('off'), null);
  const optIn = { webgpu: 'opt-in', webgpuFor: ['chrome-desktop'] };
  const dflt = { webgpu: 'default', webgpuFor: ['chrome-desktop'] };
  const off = { webgpu: 'off', webgpuFor: ['chrome-desktop'] };
  assert.deepEqual(L.omwRendererRequest('', null, optIn, 'chrome-desktop'), { want: 'webgl2', source: 'default' }, 'opt-in flips nobody');
  assert.deepEqual(L.omwRendererRequest('', null, dflt, 'chrome-desktop'), { want: 'webgpu', source: 'policy' });
  assert.deepEqual(L.omwRendererRequest('', null, dflt, 'firefox'), { want: 'webgl2', source: 'default' }, 'per family');
  assert.deepEqual(L.omwRendererRequest('', 'webgpu', optIn, 'firefox'), { want: 'webgpu', source: 'setting' });
  assert.deepEqual(L.omwRendererRequest('', 'webgl2', dflt, 'chrome-desktop'), { want: 'webgl2', source: 'setting' }, 'a player can opt out of a flip');
  // off: no family default, a saved WebGPU choice is overruled (and says so), the URL still works
  assert.deepEqual(L.omwRendererRequest('', null, off, 'chrome-desktop'), { want: 'webgl2', source: 'default' });
  const blocked = L.omwRendererRequest('', 'webgpu', off, 'chrome-desktop');
  assert.deepEqual(blocked, { want: 'webgpu', source: 'setting', off: true });
  const d = L.omwRendererDecide(blocked, null, '');
  assert.deepEqual([d.chosen, d.reason, d.fellBack], ['webgl2', 'disabled-by-server', true]);
  assert.deepEqual(L.omwRendererRequest('?renderer=webgpu', null, off, 'chrome-desktop'), { want: 'webgpu', source: 'url' }, 'support and the harness');
});

test('probe: every way WebGPU is unusable names its reason', opts, async () => {
  const L = lib(), F = L.OMW_GPU_FEATURES;
  assert.equal((await L.omwWebGpuProbe(undefined, F, false)).reason, 'no-navigator-gpu');
  assert.equal((await L.omwWebGpuProbe(gpu(null), F, false)).reason, 'no-adapter');
  assert.equal((await L.omwWebGpuProbe({ requestAdapter: () => { throw new Error('x'); } }, F, false)).reason, 'request-adapter-threw');
  assert.equal((await L.omwWebGpuProbe({ requestAdapter: () => Promise.reject(new Error('x')) }, F, false)).reason, 'request-adapter-failed');
  const mobile = await L.omwWebGpuProbe(gpu(adapter(['float32-filterable'], { vendor: 'qualcomm' })), F, false);
  assert.equal(mobile.ok, false); assert.equal(mobile.reason, 'missing-feature:texture-compression-bc');
  const sw = adapter(['texture-compression-bc'], { vendor: 'google', architecture: '', description: 'SwiftShader Device (Subzero)' });
  assert.equal((await L.omwWebGpuProbe(gpu(sw), F, false)).reason, 'software-adapter');
  assert.equal((await L.omwWebGpuProbe(gpu(sw), F, true)).ok, true, 'a forced ?renderer=webgpu may use a software adapter (the harness)');
  assert.equal((await L.omwWebGpuProbe(gpu(adapter(['texture-compression-bc'], { isFallbackAdapter: true })), F, false)).reason, 'software-adapter');
  const hw = await L.omwWebGpuProbe(gpu(adapter(['texture-compression-bc', 'timestamp-query', 'clip-distances'])), F, false);
  assert.equal(hw.ok, true); assert.deepEqual(hw.optional, ['clip-distances', 'timestamp-query']); assert.equal(hw.software, false);
});

test('OT3-1063 finding 266: a browser listing WGSL language features without the ripples\' storage reads stays on WebGL2', opts, async () => {
  const L = lib(), F = L.OMW_GPU_FEATURES;
  assert.deepEqual(F.wgsl, ['readonly_and_readwrite_storage_textures']);
  const a = adapter(['texture-compression-bc']);
  const withLang = (feats: string[]) => ({ requestAdapter: async () => a, wgslLanguageFeatures: new Set(feats) });
  const lacking = await L.omwWebGpuProbe(withLang(['packed_4x8_integer_dot_product']), F, false);
  assert.equal(lacking.ok, false);
  assert.equal(lacking.reason, 'missing-wgsl:readonly_and_readwrite_storage_textures');
  const d = L.omwRendererDecide({ want: 'webgpu', source: 'policy' }, lacking, '');
  assert.deepEqual([d.chosen, d.fellBack], ['webgl2', true]);
  const having = await L.omwWebGpuProbe(withLang(['readonly_and_readwrite_storage_textures']), F, false);
  assert.equal(having.ok, true);
  assert.equal((await L.omwWebGpuProbe(gpu(a), F, false)).ok, true, 'no wgslLanguageFeatures attribute: not judged');
  // the modules that need it really read a storage texture
  for (const m of ['ripples_blobber', 'ripples_simulate']) {
    const u = new URL(`../../wasm-build/webgpu/wgsl/templates/core/${m}.comp.wgsl`, import.meta.url);
    if (!existsSync(u)) continue;
    assert.match(readFileSync(u, 'utf8'), /texture_storage_2d<\w+, read>/, m);
  }
});

test('decision, log line and telemetry', opts, async () => {
  const L = lib(), F = L.OMW_GPU_FEATURES;
  const def = L.omwRendererDecide({ want: 'webgl2', source: 'default' }, null, '');
  assert.equal(def.chosen, 'webgl2'); assert.equal(def.fellBack, undefined);
  assert.equal(L.omwRendererTelemetry({ ...def, lost: 0 }), '', 'a default boot adds nothing to [telemetry]');
  const hw = await L.omwWebGpuProbe(gpu(adapter(['texture-compression-bc'])), F, false);
  const ok = L.omwRendererDecide({ want: 'webgpu', source: 'setting' }, hw, '');
  assert.equal(ok.chosen, 'webgpu');
  assert.equal(L.omwRendererLine(ok, hw), '[renderer] webgpu (asked by setting) adapter=nvidia/ampere optional=none');
  assert.equal(L.omwRendererTelemetry({ ...ok, adapter: 'nvidia/ampere', lost: 0, gpuErr: 3 }), ' renderer=webgpu rAsk=setting adapter=nvidia/ampere gpuLost=0 gpuErr=3');
  // OT3-255: a tab where WebGPU already failed while running stays on WebGL2, whoever asked.
  for (const why of ['device-lost', 'gpu-errors', 'start-failed', 'start-refused']) {
    const after = L.omwRendererDecide({ want: 'webgpu', source: 'url' }, hw, why);
    assert.deepEqual([after.chosen, after.reason, after.fellBack], ['webgl2', 'failed-this-tab:' + why, true]);
  }
  const none = await L.omwWebGpuProbe(undefined, F, false);
  const fb = L.omwRendererDecide({ want: 'webgpu', source: 'policy' }, none, '');
  assert.equal(L.omwRendererLine(fb, none), '[renderer] webgl2 (fallback from webgpu, asked by policy: no-navigator-gpu)');
  assert.equal(L.omwRendererTelemetry({ ...fb, lost: 1 }), ' renderer=webgl2 rAsk=policy rFallback=no-navigator-gpu gpuLost=1 gpuErr=0');
});

// The boot glue, run against stubs: what a default boot does, and what an opt-in one does.
function boot(search: string, opt: { stored?: string | null; gpu?: unknown; lost?: number; failed?: string;
  policy?: unknown; worlds?: () => Promise<unknown> } = {}) {
  const logs: [string, string | undefined][] = [], overlays: string[] = [];
  const ls = new Map<string, string>(opt.stored ? [['opentes3.renderer', opt.stored]] : []);
  if (opt.policy) ls.set('opentes3.rendererPolicy', JSON.stringify(opt.policy));
  const fetched: string[] = [];
  const ss = new Map<string, string>(opt.lost ? [['opentes3.gpuLost', String(opt.lost)]] : []);
  if (opt.failed) ss.set('opentes3.gpuFallback', opt.failed);
  let gpuAsked = 0, reloaded = 0, synced = 0;
  // Canvases as far as the bring-up uses them: getContext answers with its own canvas's name,
  // listeners and dispatched events are recorded.
  const canvas = (name: string): Any => ({ name, width: 640, height: 360, style: {} as Record<string, string>,
    attrs: {} as Record<string, string>, listeners: {} as Record<string, ((e: unknown) => void)[]>, dispatched: [] as string[],
    setAttribute(k: string, v: string) { this.attrs[k] = v; },
    getContext(type: string) { return { canvas: name, type }; },
    addEventListener(t: string, f: (e: unknown) => void) { (this.listeners[t] ||= []).push(f); },
    dispatchEvent(e: { type: string }) { this.dispatched.push(e.type); return true; } });
  const main = canvas('main');
  const created: Any[] = [];
  const g: Any = {
    location: { search, reload: () => { reloaded++; } },
    navigator: { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0 Safari/537.36',
      get gpu() { gpuAsked++; return opt.gpu; } },
    localStorage: { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => ls.set(k, v), removeItem: (k: string) => ls.delete(k) },
    sessionStorage: { getItem: (k: string) => ss.get(k) ?? null, setItem: (k: string, v: string) => ss.set(k, v), removeItem: (k: string) => ss.delete(k) },
    document: { getElementById: (id: string) => (id === 'canvas' ? main : null),
      createElement: () => { const c = canvas('hidden'); created.push(c); return c; }, body: { appendChild: () => {} } },
    Event: class { type: string; constructor(t: string) { this.type = t; } },
    append: (t: string, c?: string) => logs.push([t, c]),
    fatalOverlay: (t: string) => overlays.push(t),
    setTimeout: (f: () => void) => f(),
    __omwSync: () => { synced++; },
  };
  if (opt.worlds) {
    const worlds = opt.worlds;
    g.fetch = (url: string) => { fetched.push(url); return worlds().then((body) => ({ ok: body !== undefined, json: async () => body })); };
  }
  g.window = g;
  vm.runInNewContext(`${block('RENDERER')}\n${block('RENDERER_BOOT')}`, g);
  return { g, logs, overlays, ls, ss, main, fetched, created, gpuAsked: () => gpuAsked, reloaded: () => reloaded, synced: () => synced };
}

test('a default boot: synchronous WebGL2, navigator.gpu never touched, nothing logged', opts, () => {
  const b = boot('?nomw&skipintro=1');
  const r = b.g.omwSelectRenderer();
  assert.equal(typeof r.then, 'undefined', 'no promise: the engine script is appended at once, as before');
  assert.equal(r.chosen, 'webgl2'); assert.equal(r.source, 'default');
  assert.equal(b.gpuAsked(), 0); assert.deepEqual(b.logs, []);
  assert.equal(b.g.__omwRendererTelemetry(), '');
  const M: Any = { canvas: 'orig', _omw_webgpu_start: () => 1 };
  b.g.omwRendererEngineReady(M);
  assert.equal(M.canvas, 'orig', 'WebGL2 keeps #canvas'); assert.deepEqual(b.main.attrs, {});
  assert.equal(b.created.length, 0, 'no hidden canvas');
  assert.deepEqual(b.main.getContext('webgl2'), { canvas: 'main', type: 'webgl2' }, 'WebGL2 boots draw on #canvas');
});

test('opt-in boots: fallbacks are logged once as err, a WebGPU engine moves GL off #canvas', opts, async () => {
  const none = boot('?renderer=webgpu', { gpu: undefined });
  const r1 = await none.g.omwSelectRenderer();
  assert.equal(r1.chosen, 'webgl2');
  assert.deepEqual(none.logs, [['[renderer] webgl2 (fallback from webgpu, asked by url: no-navigator-gpu)', 'err']]);

  const ok = boot('', { stored: 'webgpu', gpu: gpu(adapter(['texture-compression-bc'])) });
  const r2 = await ok.g.omwSelectRenderer();
  assert.equal(r2.chosen, 'webgpu');
  srcMatch(ok.g.__omwRendererTelemetry(), /^ renderer=webgpu rAsk=setting adapter=nvidia\/ampere gpuLost=0 gpuErr=0$/);
  // An engine baked WITHOUT WebGPU: back to WebGL2, said once, #canvas untouched.
  const plain: Any = { canvas: 'orig' };
  ok.g.omwRendererEngineReady(plain);
  assert.equal(plain.canvas, 'orig'); assert.equal(ok.g.__omwRenderer.reason, 'engine-without-webgpu');
  srcMatch(ok.logs.at(-1)![0], /fallback from webgpu.*engine-without-webgpu/);

  const ok2 = boot('?renderer=webgpu', { gpu: gpu(adapter(['texture-compression-bc'])) });
  await ok2.g.omwSelectRenderer();
  let started = 0;
  const M: Any = { canvas: 'orig', specialHTMLTargets: {}, _omw_webgpu_start: () => { started++; return 1; } };
  ok2.g.omwRendererEngineReady(M);
  assert.equal(started, 1);
  assert.equal(ok2.main.attrs['data-omw-surface'], 'webgpu');
  // OT3-253: only the WebGL context moves to the hidden canvas. SDL's '#canvas' (its mouse/wheel/
  // touch listeners, pointer lock, the css size mouse coordinates scale by, the resizes) stays
  // the visible canvas WebGPU presents on; the WG4 bring-up pointed it at the hidden one, so the
  // game got no mouse input and the WebGPU surface never resized.
  assert.equal(M.canvas, 'orig', 'Module.canvas untouched');
  assert.equal(M.specialHTMLTargets['#canvas'], ok2.main, "SDL's '#canvas' is the visible canvas");
  assert.equal(ok2.created.length, 1);
  const hidden = ok2.created[0];
  assert.equal(hidden.id, 'canvas-gl-bringup');
  for (const t of ['webgl2', 'webgl', 'experimental-webgl'])
    assert.deepEqual(ok2.main.getContext(t, {}), { canvas: 'hidden', type: t }, `${t} comes from the hidden canvas`);
  assert.deepEqual(ok2.main.getContext('webgpu'), { canvas: 'main', type: 'webgpu' }, 'WebGPU stays on #canvas');
  // The hidden context's loss reaches #canvas, where the page and SDL listen.
  let prevented = 0;
  hidden.listeners.webglcontextlost[0]({ preventDefault: () => { prevented++; } });
  hidden.listeners.webglcontextrestored[0]({});
  assert.deepEqual(ok2.main.dispatched, ['webglcontextlost', 'webglcontextrestored']);
  assert.equal(prevented, 1);
});

const HW = () => gpu(adapter(['texture-compression-bc']));

test('OT3-255 device loss: the lost-context overlay, saves synced, and the reload lands on WebGL2 at once', opts, async () => {
  const b = boot('?renderer=webgpu', { gpu: HW() });
  await b.g.omwSelectRenderer();
  b.g.omwWebGpuDeviceLost(1, 'driver reset');
  assert.equal(b.ss.get('opentes3.gpuLost'), '1');
  assert.equal(b.ss.get('opentes3.gpuFallback'), 'device-lost');
  assert.equal(b.reloaded(), 1); assert.equal(b.synced(), 1);
  assert.deepEqual(b.overlays, ['Graphics context lost']);
  assert.ok(b.logs.some(([t, c]) => /device lost \(WebGPU context lost\)/.test(t) && c === 'err'), 'smoke.mjs matches /context lost|device lost/');
  assert.ok(b.logs.some(([t, c]) => t.startsWith('[renderer] webgpu failed: device-lost') && c === 'err'), 'the fallback reason reaches /clientlog');
  // Once per page: an error burst or a second callback after the loss is the same event.
  b.g.omwWebGpuDeviceLost(1, 'again'); b.g.omwWebGpuStartFailed('requestDevice', 'x');
  assert.equal(b.reloaded(), 1); assert.equal(b.overlays.length, 1);
  // The reload (same tab): WebGL2, decided synchronously, navigator.gpu never asked.
  const again = boot('?renderer=webgpu', { gpu: HW(), lost: 1, failed: 'device-lost' });
  const r = again.g.omwSelectRenderer();
  assert.equal(typeof r.then, 'undefined', 'no probe after a failure in this tab');
  assert.deepEqual([r.chosen, r.reason, r.fellBack], ['webgl2', 'failed-this-tab:device-lost', true]);
  assert.equal(again.gpuAsked(), 0);
  assert.deepEqual(again.logs, [['[renderer] webgl2 (fallback from webgpu, asked by url: failed-this-tab:device-lost)', 'err']]);
  srcMatch(again.g.__omwRendererTelemetry(), / renderer=webgl2 rAsk=url rFallback=failed-this-tab:device-lost gpuLost=1 gpuErr=0$/);
  // The settings switch persists and clears this tab's failure record (the player says "try it").
  again.g.omwSetRenderer('webgpu');
  assert.equal(again.ls.get('opentes3.renderer'), 'webgpu');
  assert.equal(again.ss.has('opentes3.gpuLost'), false); assert.equal(again.ss.has('opentes3.gpuFallback'), false);
  assert.equal(again.synced(), 1, 'saves synced before the switch reloads');
  again.g.omwSetRenderer(null); assert.equal(again.ls.has('opentes3.renderer'), false);
});

test('OT3-255 an error burst falls back; scattered errors do not', opts, async () => {
  const L = lib(), lim = L.OMW_GPU_ERROR_LIMIT;
  assert.deepEqual(lim, { count: 30, windowMs: 10000 });
  const t: number[] = [];
  for (let i = 0; i < 29; i++) assert.equal(L.omwGpuErrorTrip(t, 1000 + i * 10, lim), false);
  assert.equal(L.omwGpuErrorTrip(t, 1300, lim), true, 'the 30th inside 10 s trips');
  const slow: number[] = [];
  for (let i = 0; i < 200; i++) assert.equal(L.omwGpuErrorTrip(slow, i * 400, lim), false, 'one error every 0.4 s never reaches 30 in 10 s');

  const b = boot('', { stored: 'webgpu', gpu: HW() });
  await b.g.omwSelectRenderer();
  for (let i = 0; i < 29; i++) b.g.omwWebGpuError(2, 'Invalid BindGroup');
  assert.equal(b.reloaded(), 0); assert.equal(b.g.__omwRenderer.gpuErr, 29);
  srcMatch(b.g.__omwRendererTelemetry(), / gpuErr=29$/);
  b.g.omwWebGpuError(2, 'Invalid BindGroup');
  assert.equal(b.reloaded(), 1); assert.equal(b.ss.get('opentes3.gpuFallback'), 'gpu-errors');
  assert.deepEqual(b.overlays, ['Switching graphics to WebGL2']);
  srcMatch(b.logs.at(-1)![0], /^\[renderer\] webgpu failed: gpu-errors \(30 in 10 s, last type=2: Invalid BindGroup\) -- reloading on webgl2$/);
  assert.equal(b.logs.at(-1)![1], 'err');
});

test('OT3-1498 a shader or pipeline that cannot be built falls back on the FIRST error, not after a burst', opts, async () => {
  const L = lib();
  // The production lines (Windows, D3D12/FXC), verbatim apart from the label.
  assert.equal(L.omwGpuErrorFatal(2, 'FXC compile failed with error: E_FAIL.'), true);
  assert.equal(L.omwGpuErrorFatal(1, '[Invalid RenderPipeline "8040cb2a79c9bfcd.vert.wgsl"] is invalid due to a previous error.'), true);
  assert.equal(L.omwGpuErrorFatal(1, 'Invalid ShaderModule "x"'), true);
  assert.equal(L.omwGpuErrorFatal(2, 'Invalid BindGroup'), false, 'a one-off bind group error still waits for the burst');
  assert.equal(L.omwGpuErrorFatal(1, '[Invalid CommandBuffer] is invalid due to a previous error.'), false);
  const b = boot('', { stored: 'webgpu', gpu: HW() });
  await b.g.omwSelectRenderer();
  b.g.omwWebGpuError(2, 'FXC compile failed with error: E_FAIL.');
  assert.equal(b.reloaded(), 1, 'one compile failure is enough');
  assert.equal(b.ss.get('opentes3.gpuFallback'), 'gpu-errors-pipeline');
  srcMatch(b.logs.at(-1)![0], /^\[renderer\] webgpu failed: gpu-errors-pipeline \(type=2: FXC compile failed/);
});

test('OT3-255 the engine failing to start WebGPU falls back instead of leaving a black #canvas', opts, async () => {
  // The engine's own request fails after the page's probe said yes (omw_webgpu.cpp fail()).
  const a = boot('?renderer=webgpu', { gpu: HW() });
  await a.g.omwSelectRenderer();
  a.g.omwRendererEngineReady({ canvas: 'orig', _omw_webgpu_start: () => { a.g.omwWebGpuStartFailed('requestDevice', 'lost GPU'); return 0; } });
  assert.equal(a.ss.get('opentes3.gpuFallback'), 'start-failed');
  assert.equal(a.reloaded(), 1, 'one reload although the start also returned 0');
  assert.ok(a.logs.some(([t]) => t === '[renderer] webgpu failed: start-failed (requestDevice: lost GPU) -- reloading on webgl2'));
  // A start that just refuses.
  const b = boot('?renderer=webgpu', { gpu: HW() });
  await b.g.omwSelectRenderer();
  b.g.omwRendererEngineReady({ canvas: 'orig', _omw_webgpu_start: () => 0 });
  assert.equal(b.ss.get('opentes3.gpuFallback'), 'start-refused'); assert.equal(b.reloaded(), 1);
});

test('OT3-255 a WebGL2 boot ignores every WebGPU failure callback', opts, () => {
  const b = boot('');
  b.g.omwSelectRenderer();
  b.g.omwRendererEngineReady({ canvas: 'orig', _omw_webgpu_start: () => 1 });
  assert.equal(b.g.__omwEngineWebGpu, true, 'the page learns the engine can do WebGPU (the settings row)');
  for (let i = 0; i < 100; i++) b.g.omwWebGpuError(2, 'x');
  b.g.omwWebGpuDeviceLost(1, 'x'); b.g.omwWebGpuStartFailed('x', 'y');
  assert.equal(b.reloaded(), 0); assert.equal(b.ss.has('opentes3.gpuFallback'), false); assert.deepEqual(b.overlays, []);
  const plain = boot('');
  plain.g.omwSelectRenderer(); plain.g.omwRendererEngineReady({ canvas: 'orig' });
  assert.equal(plain.g.__omwEngineWebGpu, false);
});

const cppUrl = new URL('../../wasm-build/webgpu/omw_webgpu.cpp', import.meta.url);
test('OT3-255 the engine reports errors and a failed start to the page', existsSync(cppUrl) ? {} : { skip: 'wasm-build/ is not part of the server image' }, () => {
  const cpp = readFileSync(cppUrl, 'utf8');
  const fn = (name: string) => { const i = cpp.indexOf(name); assert.ok(i >= 0, name); return cpp.slice(i, cpp.indexOf('\n    }\n', i)); };
  srcMatch(fn('void onUncapturedError('), /window\.omwWebGpuError\(\$0, UTF8ToString\(\$1\)\)/);
  srcMatch(fn('void fail('), /window\.omwWebGpuStartFailed\(UTF8ToString\(\$0\), UTF8ToString\(\$1\)\)/);
  srcMatch(fn('void notifyPageLost('), /window\.omwWebGpuDeviceLost\(\$0, msg\)/);
});

const tick = () => new Promise((r) => setImmediate(r));

test('OT3-1499 a device hang under the policy default is remembered by the browser: the next tab boots WebGL2 without hanging again', opts, async () => {
  const L = lib(), now = 1_800_000_000_000;
  assert.equal(L.OMW_GPU_FAIL_KEEP_MS, 14 * 24 * 3600 * 1000);
  assert.equal(L.omwGpuFailRemembered(JSON.stringify({ why: 'device-lost', at: now - 1000 }), now), 'device-lost');
  assert.equal(L.omwGpuFailRemembered(JSON.stringify({ why: 'device-lost', at: now - L.OMW_GPU_FAIL_KEEP_MS }), now), '', 'expires');
  assert.equal(L.omwGpuFailRemembered('{bad', now), ''); assert.equal(L.omwGpuFailRemembered(null, now), '');
  assert.equal(L.omwGpuFailSticky('device-lost'), true); assert.equal(L.omwGpuFailSticky('gpu-errors-pipeline'), true);
  assert.equal(L.omwGpuFailSticky('gpu-errors'), false, 'a burst of other errors stays a tab matter');

  const dflt = { webgpu: 'default', webgpuFor: ['chrome-desktop'] };
  const a = boot('', { policy: dflt, gpu: HW(), worlds: async () => ({ renderer: dflt }) });
  const ra = await a.g.omwSelectRenderer();
  assert.equal(ra.chosen, 'webgpu');
  a.g.omwWebGpuDeviceLost(1, 'DXGI_ERROR_DEVICE_HUNG');
  assert.equal(a.reloaded(), 1, 'this tab still reloads onto WebGL2 with its saves synced');
  assert.equal(JSON.parse(a.ls.get('opentes3.gpuFailed')!).why, 'device-lost');

  // A NEW tab (empty sessionStorage) in the same browser: no probe, no second hang.
  const b = boot('', { policy: dflt, gpu: HW(), worlds: async () => ({ renderer: dflt }) });
  b.ls.set('opentes3.gpuFailed', a.ls.get('opentes3.gpuFailed')!);
  const rb = await b.g.omwSelectRenderer();
  assert.deepEqual([rb.chosen, rb.reason, rb.fellBack], ['webgl2', 'failed-this-browser:device-lost', true]);
  assert.equal(b.gpuAsked(), 0);

  // The player's own choice still tries WebGPU; picking a renderer clears the memory.
  const c = boot('', { stored: 'webgpu', gpu: HW() });
  c.ls.set('opentes3.gpuFailed', a.ls.get('opentes3.gpuFailed')!);
  assert.equal((await c.g.omwSelectRenderer()).chosen, 'webgpu');
  c.g.omwWebGpuDeviceLost(1, 'again');
  c.g.omwSetRenderer(null);
  assert.equal(c.ls.has('opentes3.gpuFailed'), false);
});

test('OT3-1063 finding 267: a one-off device loss (driver reset, GPU process restart, hidden tab) does not strand the browser on WebGL2 for 14 days', opts, async () => {
  const L = lib(), now = 1_800_000_000_000, late = L.OMW_GPU_LOST_EARLY_MS + 60_000;
  // the verdict
  assert.equal(L.omwGpuFailVerdict('gpu-errors-pipeline', {}), 'remember');
  assert.equal(L.omwGpuFailVerdict('gpu-errors', {}), '');
  assert.equal(L.omwGpuFailVerdict('device-lost', { message: 'reason=1 DXGI_ERROR_DEVICE_HUNG', runMs: late, now }), 'remember', 'a hang by name');
  assert.equal(L.omwGpuFailVerdict('device-lost', { message: 'reason=1', runMs: 3000, now }), 'remember', 'early: OT3-1499');
  assert.equal(L.omwGpuFailVerdict('device-lost', { message: 'reason=1 GPU process restarted', runMs: late, now }), 'strike', 'a one-off late loss');
  assert.equal(L.omwGpuFailVerdict('device-lost', { message: 'reason=1', runMs: late, strikeAt: now - 86_400_000, now }), 'remember', 'the second loss');
  assert.equal(L.omwGpuFailVerdict('device-lost', { message: 'reason=1', runMs: late, strikeAt: now - L.OMW_GPU_FAIL_KEEP_MS, now }), 'strike', 'an old strike expired');
  assert.equal(L.omwGpuFailVerdict('device-lost', { message: 'hung', runMs: 10, hidden: true, now }), '', 'a hidden tab is never held against the GPU');

  // the page: a late one-off loss reloads this tab onto WebGL2 but the next tab tries WebGPU again
  const dflt = { webgpu: 'default', webgpuFor: ['chrome-desktop'] };
  const a = boot('', { policy: dflt, gpu: HW(), worlds: async () => ({ renderer: dflt }) });
  assert.equal((await a.g.omwSelectRenderer()).chosen, 'webgpu');
  a.g.__omwRenderer.at = Date.now() - late;
  a.g.omwWebGpuDeviceLost(1, 'GPU process was lost');
  assert.equal(a.reloaded(), 1, 'this tab still reloads onto WebGL2');
  assert.equal(a.ls.has('opentes3.gpuFailed'), false, 'not remembered');
  assert.ok(a.ls.get('opentes3.gpuLostStrike'), 'one strike');
  const b = boot('', { policy: dflt, gpu: HW(), worlds: async () => ({ renderer: dflt }) });
  b.ls.set('opentes3.gpuLostStrike', a.ls.get('opentes3.gpuLostStrike')!);
  assert.equal((await b.g.omwSelectRenderer()).chosen, 'webgpu', 'the next tab is back on WebGPU');
  // a second late loss in the window: the machine's, remembered
  b.g.__omwRenderer.at = Date.now() - late;
  b.g.omwWebGpuDeviceLost(1, 'again');
  assert.equal(JSON.parse(b.ls.get('opentes3.gpuFailed')!).why, 'device-lost');
  assert.equal(b.ls.has('opentes3.gpuLostStrike'), false);
  // a loss in a hidden tab: neither
  const c = boot('', { policy: dflt, gpu: HW(), worlds: async () => ({ renderer: dflt }) });
  await c.g.omwSelectRenderer();
  c.g.document.visibilityState = 'hidden';
  c.g.omwWebGpuDeviceLost(1, 'DXGI_ERROR_DEVICE_HUNG');
  assert.equal(c.ls.has('opentes3.gpuFailed'), false); assert.equal(c.ls.has('opentes3.gpuLostStrike'), false);
  // picking a renderer clears the strike too
  b.ls.set('opentes3.gpuLostStrike', '{"at":1}');
  b.g.omwSetRenderer(null);
  assert.equal(b.ls.has('opentes3.gpuLostStrike'), false);
});

test('OT3-258 a default boot stays synchronous and learns the server policy afterwards, for the next load', opts, async () => {
  const pol = { webgpu: 'default', webgpuFor: ['chrome-desktop'] };
  const b = boot('', { worlds: async () => ({ worlds: [], renderer: pol }) });
  const r = b.g.omwSelectRenderer();
  assert.equal(typeof r.then, 'undefined'); assert.equal(r.chosen, 'webgl2'); assert.equal(b.gpuAsked(), 0);
  await tick(); await tick();
  assert.deepEqual(b.fetched, ['/worlds'], 'one background GET /worlds (the stub runs the 20 s timer at once)');
  assert.deepEqual(JSON.parse(b.ls.get('opentes3.rendererPolicy')!), pol);
  assert.deepEqual(b.logs, [], 'still nothing logged');
  // A server that publishes no policy clears the cache.
  const c = boot('', { policy: pol, stored: 'webgl2', worlds: async () => ({ worlds: [] }) });
  c.g.omwSelectRenderer(); await tick(); await tick();
  assert.equal(c.ls.has('opentes3.rendererPolicy'), false);
});

test('OT3-258 a flipped family boots WebGPU; the kill switch and an un-flip hold from the next load', opts, async () => {
  const dflt = { webgpu: 'default', webgpuFor: ['chrome-desktop'] };
  // Cached flip, the server still says so: WebGPU, asked by the policy.
  const a = boot('', { policy: dflt, gpu: HW(), worlds: async () => ({ renderer: dflt }) });
  const ra = await a.g.omwSelectRenderer();
  assert.deepEqual([ra.chosen, ra.source], ['webgpu', 'policy']); assert.deepEqual(a.fetched, ['/worlds']);
  srcMatch(a.g.__omwRendererTelemetry(), /^ renderer=webgpu rAsk=policy /);
  // Cached flip, but the server has pulled the kill switch since: WebGL2, as a default boot.
  const b = boot('', { policy: dflt, gpu: HW(), worlds: async () => ({ renderer: { webgpu: 'off', webgpuFor: [] } }) });
  const rb = await b.g.omwSelectRenderer();
  assert.deepEqual([rb.chosen, rb.source, rb.fellBack], ['webgl2', 'default', undefined]);
  assert.deepEqual(JSON.parse(b.ls.get('opentes3.rendererPolicy')!), { webgpu: 'off', webgpuFor: [] });
  // A saved WebGPU choice under the kill switch: WebGL2, and the log says why.
  const c = boot('', { stored: 'webgpu', gpu: HW(), worlds: async () => ({ renderer: { webgpu: 'off', webgpuFor: [] } }) });
  const rc = await c.g.omwSelectRenderer();
  assert.deepEqual([rc.chosen, rc.reason], ['webgl2', 'disabled-by-server']);
  assert.deepEqual(c.logs, [['[renderer] webgl2 (fallback from webgpu, asked by setting: disabled-by-server)', 'err']]);
  // Already cached as off: decided at once, no probe.
  const d = boot('', { stored: 'webgpu', gpu: HW(), policy: { webgpu: 'off', webgpuFor: [] } });
  const rd = d.g.omwSelectRenderer();
  assert.equal(typeof rd.then, 'undefined'); assert.equal(rd.reason, 'disabled-by-server'); assert.equal(d.gpuAsked(), 0);
  // The server does not answer: the cached flip stands.
  const e = boot('', { policy: dflt, gpu: HW(), worlds: () => Promise.reject(new Error('down')) });
  assert.equal((await e.g.omwSelectRenderer()).chosen, 'webgpu');
  // ?renderer=webgpu asks nobody about the renderer, kill switch or not (it still reads /worlds
  // once, for the [fx] off kill list, OT3-1743).
  const f = boot('?renderer=webgpu', { policy: { webgpu: 'off', webgpuFor: [] }, gpu: HW(), worlds: async () => ({ renderer: { webgpu: 'off' } }) });
  assert.equal((await f.g.omwSelectRenderer()).chosen, 'webgpu'); assert.deepEqual(f.fetched, ['/worlds']);
});

test('OT3-258 the Settings row: hidden where there is no choice, the choice and the reason where there is', opts, () => {
  const L = lib();
  const v0 = L.omwRendererSettingsView({ chosen: 'webgl2', source: 'default', engineWebGpu: false, setting: null, server: 'opt-in' });
  assert.equal(v0.show, false, 'the production engine (no WebGPU) on a default boot: no row');
  const v1 = L.omwRendererSettingsView({ chosen: 'webgl2', source: 'default', engineWebGpu: true, setting: null, server: 'opt-in' });
  assert.equal(v1.show, true); assert.equal(v1.current, 'WebGL2');
  assert.deepEqual(v1.options.map((o: Any) => [o.id, o.on, o.disabled]), [['auto', true, false], ['webgl2', false, false], ['webgpu', false, false]]);
  srcMatch(v1.note, /Automatic is WebGL2\. If WebGPU fails, the game switches back to WebGL2 by itself\. Changing it reloads the game/);
  const v2 = L.omwRendererSettingsView({ chosen: 'webgpu', source: 'setting', engineWebGpu: true, setting: 'webgpu', server: 'opt-in' });
  assert.equal(v2.current, 'WebGPU (experimental)'); assert.equal(v2.options[2].on, true);
  const v3 = L.omwRendererSettingsView({ chosen: 'webgl2', source: 'setting', fellBack: true, reason: 'failed-this-tab:device-lost', engineWebGpu: true, setting: 'webgpu', server: 'opt-in' });
  assert.equal(v3.current, 'WebGL2 (WebGPU did not start: failed-this-tab:device-lost)');
  const v4 = L.omwRendererSettingsView({ chosen: 'webgl2', source: 'setting', fellBack: true, reason: 'disabled-by-server', engineWebGpu: true, setting: 'webgpu', server: 'off' });
  assert.equal(v4.options[2].disabled, false, 'the player can still see and leave their own choice');
  srcMatch(v4.note, /switched off on this server/);
  const v5 = L.omwRendererSettingsView({ chosen: 'webgl2', source: 'default', engineWebGpu: true, setting: null, server: 'off' });
  assert.equal(v5.options[2].disabled, true, 'no new WebGPU opt-ins while it is switched off');
  const v6 = L.omwRendererSettingsView({ chosen: 'webgl2', source: 'url', fellBack: true, reason: 'engine-without-webgpu', engineWebGpu: false, setting: null, server: 'opt-in' });
  assert.equal(v6.show, true); assert.equal(v6.options[2].disabled, true); srcMatch(v6.note, /draws with WebGL2 only/);
  const v7 = L.omwRendererSettingsView({ chosen: 'webgpu', source: 'policy', engineWebGpu: true, setting: null, server: 'default', policyFamily: true });
  srcMatch(v7.note, /or WebGPU on browsers the server has moved to it/);
});

test('OT3-258 the row is in the Settings tab and drives omwSetRenderer; omwRendererInfo feeds it', opts, async () => {
  srcMatch(html, /tcSettingsRow\(sec\); \/\/ OT3-296: touch controls\n\s*rendererSettingsRow\(sec\);/);
  const fn = html.slice(html.indexOf('function rendererSettingsRow(sec){'), html.indexOf('function rendererSettingsRow(sec){') + 2000);
  srcMatch(fn, /omwRendererSettingsView\(window\.omwRendererInfo\(\)\)/);
  srcMatch(fn, /if \(!v\.show\) return;/);
  srcMatch(fn, /window\.omwSetRenderer\(o\.id === 'auto' \? null : o\.id\)/);
  srcMatch(fn, /esc\('Drawing with ' \+ v\.current/);
  const b = boot('', { stored: 'webgpu', gpu: HW() });
  await b.g.omwSelectRenderer();
  b.g.omwRendererEngineReady({ canvas: 'orig', specialHTMLTargets: {}, _omw_webgpu_start: () => 1 });
  assert.deepEqual(JSON.parse(JSON.stringify(b.g.omwRendererInfo())), { chosen: 'webgpu', source: 'setting', reason: 'setting', fellBack: false,
    adapter: 'nvidia/ampere', adapterInfo: { vendor: 'nvidia', architecture: 'ampere', device: '', description: '', fallback: false }, setting: 'webgpu',
    engineWebGpu: true, server: 'opt-in', policyFamily: false });
});

test('page wiring: loader waits only for a promise, runtime hook and telemetry are in place', opts, () => {
  srcMatch(html, /if \(sel && typeof sel\.then === 'function'\) sel\.then\(/);
  srcMatch(html, /else document\.body\.appendChild\(s\);/);
  assert.ok(html.indexOf("window.__omwMark('runtimeInit')") < html.indexOf('omwRendererEngineReady(Module)'));
  srcMatch(html, /window\.__omwRendererTelemetry \? window\.__omwRendererTelemetry\(\) : ''/);
  srcMatch(html, /\^\\\[\(boot\|sfs\|renderer\|gpu\)\\\] /, '[renderer]/[gpu] lines reach /clientlog');
});

// OT3-960: WebGPU must run on the GPU. A software adapter is "no WebGPU" unless ?gpufallback=1.
const ARC = { vendor: 'intel', architecture: 'gen-12hp', device: '', description: 'Intel(R) Arc(tm) A750 Graphics (DG2)' };
const SWIFT = { vendor: 'google', architecture: 'swiftshader', device: '', description: 'SwiftShader Device (Subzero)' };

test('OT3-960 the software rule: the browser flag (new and old Chrome) or a software rasterizer by name', opts, async () => {
  const L = lib(), F = L.OMW_GPU_FEATURES;
  assert.equal(L.omwSoftwareAdapter(ARC), '');
  assert.equal(L.omwSoftwareAdapter({}), '', 'an adapter that hides its info is not evidence of software');
  assert.equal(L.omwSoftwareAdapter(SWIFT), 'swiftshader');
  assert.equal(L.omwSoftwareAdapter({ description: 'llvmpipe (LLVM 19.1.1, 256 bits)' }), 'llvmpipe');
  assert.equal(L.omwSoftwareAdapter({ vendor: 'microsoft', description: 'Microsoft Basic Render' }), 'microsoft basic render');
  assert.equal(L.omwSoftwareAdapter({ description: 'Basic Render Driver' }), 'basic render driver');
  assert.equal(L.omwSoftwareAdapter({ ...ARC, isFallbackAdapter: true }), 'fallback', 'adapter.info.isFallbackAdapter (current Chrome)');
  assert.equal(L.omwSoftwareAdapter(ARC, { isFallbackAdapter: true }), 'fallback', 'adapter.isFallbackAdapter (older Chrome)');
  // the probe: an older Chrome's adapter-level flag, and a "Microsoft Basic Render" name
  const old = { features: new Set(['texture-compression-bc']), info: { vendor: 'intel', architecture: 'gen-12hp' }, isFallbackAdapter: true };
  const p1 = await L.omwWebGpuProbe(gpu(old), F, false);
  assert.deepEqual([p1.ok, p1.reason, p1.softwareWhy, p1.adapter.fallback], [false, 'software-adapter', 'fallback', true]);
  const p2 = await L.omwWebGpuProbe(gpu(adapter(['texture-compression-bc'], { vendor: 'microsoft', description: 'Microsoft Basic Render' })), F, false);
  assert.equal(p2.reason, 'software-adapter', 'old code: "Microsoft Basic Render" alone was not software');
  const hw = await L.omwWebGpuProbe(gpu(adapter(['texture-compression-bc'], ARC)), F, false);
  assert.deepEqual([hw.ok, hw.software, hw.softwareWhy, hw.adapter.description], [true, false, '', ARC.description]);
  // the switch: ?gpufallback=1 only
  assert.equal(L.omwGpuFallbackForced('?renderer=webgpu&gpufallback=1'), true);
  assert.equal(L.omwGpuFallbackForced('?gpufallback=1#mphome=x'), true);
  assert.equal(L.omwGpuFallbackForced('?renderer=webgpu'), false);
  assert.equal(L.omwGpuFallbackForced('?gpufallback=10'), false);
  assert.equal(L.omwGpuFallbackForced('?xgpufallback=1'), false);
});

test('OT3-960 ?renderer=webgpu no longer runs WebGPU on a software adapter; ?gpufallback=1 still can', opts, async () => {
  const swGpu = () => gpu(adapter(['texture-compression-bc'], SWIFT));
  // old code: the URL alone let a software adapter through (allowSoftware = source === 'url')
  const a = boot('?renderer=webgpu', { gpu: swGpu() });
  const ra = await a.g.omwSelectRenderer();
  assert.deepEqual([ra.chosen, ra.reason, ra.fellBack, ra.software], ['webgl2', 'software-adapter', true, true]);
  assert.equal(a.g.__omwAllowSoftwareGpu, false, 'the engine is told not to take one either');
  assert.deepEqual(a.logs, [['[renderer] webgl2 (fallback from webgpu, asked by url: software-adapter) adapter=google/swiftshader desc=SwiftShader_Device_(Subzero) software=swiftshader', 'err']],
    'logged as err: it reaches /clientlog');
  srcMatch(a.g.__omwRendererTelemetry(), / renderer=webgl2 rAsk=url adapter=google\/swiftshader adapterDesc=SwiftShader_Device_\(Subzero\) gpuSw=swiftshader rFallback=software-adapter /);
  // a saved choice, a policy default: the same
  const b = boot('', { stored: 'webgpu', gpu: swGpu() });
  assert.equal((await b.g.omwSelectRenderer()).reason, 'software-adapter');
  // the test-only switch
  const c = boot('?renderer=webgpu&gpufallback=1', { gpu: swGpu() });
  const rc = await c.g.omwSelectRenderer();
  assert.deepEqual([rc.chosen, rc.software, rc.softwareForced], ['webgpu', true, true]);
  assert.equal(c.g.__omwAllowSoftwareGpu, true);
  srcMatch(c.logs[0]![0], /^\[renderer\] webgpu \(asked by url\) adapter=google\/swiftshader optional=none desc=SwiftShader_Device_\(Subzero\) software=swiftshader$/);
  // the real GPU
  const d = boot('?renderer=webgpu', { gpu: gpu(adapter(['texture-compression-bc'], ARC)) });
  const rd = await d.g.omwSelectRenderer();
  assert.deepEqual([rd.chosen, rd.adapter, rd.software], ['webgpu', 'intel/gen-12hp', false]);
  assert.equal(d.g.__omwRendererTelemetry(), ' renderer=webgpu rAsk=url adapter=intel/gen-12hp adapterDesc=Intel(R)_Arc(tm)_A750_Graphics_(DG2) gpuLost=0 gpuErr=0');
});

test('OT3-960 the engine refusing its own software adapter reloads onto WebGL2; its adapter replaces the probe\'s', opts, async () => {
  const a = boot('?renderer=webgpu', { gpu: gpu(adapter(['texture-compression-bc'], ARC)) });
  await a.g.omwSelectRenderer();
  a.g.omwRendererEngineReady({ canvas: 'orig', specialHTMLTargets: {}, _omw_webgpu_start: () => 1 });
  // the engine's adapter is the one that draws: decision, telemetry and Settings follow it
  a.g.omwWebGpuEngineAdapter('intel', 'gen-12hp', '0x56a1', 'Intel(R) Arc(tm) A750 Graphics (DG2)', false);
  assert.deepEqual(JSON.parse(JSON.stringify(a.g.__omwRenderer.engineAdapter)), { vendor: 'intel', architecture: 'gen-12hp', device: '0x56a1', description: 'Intel(R) Arc(tm) A750 Graphics (DG2)', fallback: false });
  assert.equal(a.logs.length, 1, 'same adapter as the probe: nothing new logged');
  a.g.omwWebGpuEngineAdapter('google', 'swiftshader', '', 'SwiftShader Device', true);
  assert.deepEqual([a.g.__omwRenderer.adapter, a.g.__omwRenderer.software, a.g.__omwRenderer.softwareWhy], ['google/swiftshader', true, 'fallback']);
  assert.deepEqual(a.logs.at(-1), ['[renderer] engine adapter=google/swiftshader desc=SwiftShader_Device software=fallback (probe had intel/gen-12hp)', 'err']);
  a.g.omwWebGpuStartFailed('software-adapter', 'fallback: google/swiftshader SwiftShader Device');
  assert.equal(a.ss.get('opentes3.gpuFallback'), 'software-adapter', 'its own reason, not start-failed');
  assert.equal(a.reloaded(), 1);
  assert.ok(a.logs.some(([t, c]) => t.startsWith('[renderer] webgpu failed: software-adapter (fallback: google/swiftshader') && c === 'err'));
  const again = boot('?renderer=webgpu', { gpu: gpu(adapter(['texture-compression-bc'], ARC)), failed: 'software-adapter' });
  assert.equal(again.g.omwSelectRenderer().reason, 'failed-this-tab:software-adapter');
});

test('OT3-960 the Settings row names the adapter', opts, () => {
  const L = lib();
  assert.equal(L.omwAdapterLabel(ARC), 'intel/gen-12hp (Intel(R) Arc(tm) A750 Graphics (DG2))');
  assert.equal(L.omwAdapterLabel(SWIFT), 'google/swiftshader (SwiftShader Device (Subzero)), software (swiftshader)');
  assert.equal(L.omwAdapterLabel(null), '');
  const on = L.omwRendererSettingsView({ chosen: 'webgpu', source: 'setting', engineWebGpu: true, setting: 'webgpu', server: 'opt-in', adapterInfo: ARC });
  assert.equal(on.current, 'WebGPU (experimental) on intel/gen-12hp (Intel(R) Arc(tm) A750 Graphics (DG2))');
  assert.equal(on.adapter, 'intel/gen-12hp (Intel(R) Arc(tm) A750 Graphics (DG2))');
  const off = L.omwRendererSettingsView({ chosen: 'webgl2', source: 'setting', fellBack: true, reason: 'software-adapter', engineWebGpu: true, setting: 'webgpu', server: 'opt-in', adapterInfo: SWIFT });
  assert.equal(off.current, 'WebGL2 (WebGPU did not start: software-adapter, adapter google/swiftshader (SwiftShader Device (Subzero)), software (swiftshader))');
  const none = L.omwRendererSettingsView({ chosen: 'webgl2', source: 'default', engineWebGpu: true, setting: null, server: 'opt-in' });
  assert.equal(none.current, 'WebGL2'); assert.equal(none.adapter, '');
});

const adapterHppUrl = new URL('../../wasm-build/webgpu/wg_adapter.hpp', import.meta.url);
const gpuModesUrl = new URL('../../wasm-build/gpu-modes.mjs', import.meta.url);
test('OT3-960 one list of software names: the page, the engine and the harness', existsSync(adapterHppUrl) && existsSync(gpuModesUrl) ? opts : { skip: 'wasm-build/ is not part of the server image' }, async () => {
  const L = lib();
  const page = L.OMW_SOFTWARE_ADAPTER.source.split('|');
  const hpp = readFileSync(adapterHppUrl, 'utf8');
  const list = /kSoftwareNames\[\] = \{([\s\S]*?)\};/.exec(hpp);
  assert.ok(list, 'kSoftwareNames in wg_adapter.hpp');
  const engine = [...list[1]!.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  const m: Any = await import(gpuModesUrl.href);
  assert.deepEqual(engine, page, 'wg_adapter.hpp kSoftwareNames = play/index.html OMW_SOFTWARE_ADAPTER');
  assert.deepEqual(m.SOFTWARE_ADAPTER.source.split('|'), page, 'gpu-modes.mjs SOFTWARE_ADAPTER = play/index.html OMW_SOFTWARE_ADAPTER');
  // the engine: high-performance, never the fallback, refuses a software adapter unless forced,
  // tells the page which adapter it got
  const cpp = readFileSync(cppUrl, 'utf8');
  srcMatch(cpp, /opts\.powerPreference = WGPUPowerPreference_HighPerformance;/);
  srcMatch(cpp, /opts\.forceFallbackAdapter = WGPU_FALSE;/);
  srcMatch(cpp, /cpuType = info\.adapterType == WGPUAdapterType_CPU;/);
  srcMatch(cpp, /window\.__omwAllowSoftwareGpu/);
  srcMatch(cpp, /if \(omw::wg::adapter::refuse\(software, forced\)\)\s*return fail\("software-adapter",/);
  srcMatch(cpp, /window\.omwWebGpuEngineAdapter\(/);
  // the page's probe asks for the discrete GPU too
  srcMatch(block('RENDERER'), /gpu\.requestAdapter\(\{ powerPreference: 'high-performance' \}\)/);
});

// OT3-1787: live 2026-12-13 "meshes not loading": a WGSL module the bake lacks is a draw WebGPU
// skips for the whole session. A world-geometry miss sends the tab to WebGL2; others do not.
test('OT3-1787 a wgsl miss on objects/terrain/groundcover falls back to WebGL2', opts, () => {
  const L = lib();
  assert.equal(L.omwWgslMissFatal('[gpu] wgsl miss: compatibility/objects.frag 25b2a31c2f592700'), 'compatibility/objects.frag 25b2a31c2f592700');
  assert.equal(L.omwWgslMissFatal('[gpu] wgsl miss: compatibility/objects.vert a5414b3fb592423d'), 'compatibility/objects.vert a5414b3fb592423d');
  assert.equal(L.omwWgslMissFatal('[gpu] wgsl miss: compatibility/terrain.vert 77013a60a2c718af'), 'compatibility/terrain.vert 77013a60a2c718af');
  assert.equal(L.omwWgslMissFatal('[gpu] wgsl miss: compatibility/groundcover.frag 0123456789abcdef'), 'compatibility/groundcover.frag 0123456789abcdef');
  // every live WebGPU session logs two unnamed-template misses (one helper draw): never a fallback
  assert.equal(L.omwWgslMissFatal('[gpu] wgsl miss:  e99c0390334dd4ab'), '');
  assert.equal(L.omwWgslMissFatal('[gpu] wgsl miss: main c525e698556c4afc'), '');
  assert.equal(L.omwWgslMissFatal('[gpu] wgsl miss: compatibility/sky.frag 0123456789abcdef'), '');
  assert.equal(L.omwWgslMissFatal('[gpu] frame 3: draws=1 skipped=0'), '');
  assert.equal(L.omwWgslMissFatal(undefined), '');
  // the engine's stdout reaches the check, and the check takes the tab-only fallback path
  srcMatch(html, /print: \(t\)=>\{[\s\S]{0,400}omwWgslMissFatal\(t\)[\s\S]{0,120}omwWebGpuFail\('wgsl-miss', miss\)/);
  assert.equal(L.omwGpuFailSticky('wgsl-miss'), false, 'not remembered: the next bake may carry the module');
});
