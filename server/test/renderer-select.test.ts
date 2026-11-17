// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-255 (WG13) / OT3-258 (WG16): the engine page's renderer selection. WebGL2 stays the
// default and a default boot does nothing new (no probe, no log, no telemetry field, the engine
// script loads synchronously as before); WebGPU is opt-in (?renderer=, saved setting, a policy
// that ships empty) and every failure falls back to WebGL2 with a one-line reason.

import test from 'node:test';
import assert from 'node:assert/strict';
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
  omwRendererRequest, omwWebGpuProbe, omwRendererDecide, omwRendererLine, omwRendererTelemetry };`)();

function adapter(features: string[], info: Record<string, unknown> = { vendor: 'nvidia', architecture: 'ampere' }) {
  return { features: new Set(features), info };
}
const gpu = (a: unknown) => ({ requestAdapter: async () => a });

test('policy ships empty: every browser family defaults to WebGL2', opts, () => {
  const L = lib();
  assert.deepEqual(L.OMW_RENDERER_POLICY, { webgpu: [] });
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

test('decision, log line and telemetry', opts, async () => {
  const L = lib(), F = L.OMW_GPU_FEATURES;
  const def = L.omwRendererDecide({ want: 'webgl2', source: 'default' }, null, 0);
  assert.equal(def.chosen, 'webgl2'); assert.equal(def.fellBack, undefined);
  assert.equal(L.omwRendererTelemetry({ ...def, lost: 0 }), '', 'a default boot adds nothing to [telemetry]');
  const hw = await L.omwWebGpuProbe(gpu(adapter(['texture-compression-bc'])), F, false);
  const ok = L.omwRendererDecide({ want: 'webgpu', source: 'setting' }, hw, 0);
  assert.equal(ok.chosen, 'webgpu');
  assert.equal(L.omwRendererLine(ok, hw), '[renderer] webgpu (asked by setting) adapter=nvidia/ampere optional=none');
  assert.equal(L.omwRendererTelemetry({ ...ok, adapter: 'nvidia/ampere', lost: 0 }), ' renderer=webgpu rAsk=setting adapter=nvidia/ampere gpuLost=0');
  const lost = L.omwRendererDecide({ want: 'webgpu', source: 'url' }, hw, 2);
  assert.deepEqual([lost.chosen, lost.reason, lost.fellBack], ['webgl2', 'device-lost-repeatedly', true]);
  const none = await L.omwWebGpuProbe(undefined, F, false);
  const fb = L.omwRendererDecide({ want: 'webgpu', source: 'policy' }, none, 0);
  assert.equal(L.omwRendererLine(fb, none), '[renderer] webgl2 (fallback from webgpu, asked by policy: no-navigator-gpu)');
  assert.equal(L.omwRendererTelemetry({ ...fb, lost: 1 }), ' renderer=webgl2 rAsk=policy rFallback=no-navigator-gpu gpuLost=1');
});

// The boot glue, run against stubs: what a default boot does, and what an opt-in one does.
function boot(search: string, opt: { stored?: string | null; gpu?: unknown; lost?: number } = {}) {
  const logs: [string, string | undefined][] = [], overlays: string[] = [];
  const ls = new Map<string, string>(opt.stored ? [['opentes3.renderer', opt.stored]] : []);
  const ss = new Map<string, string>(opt.lost ? [['opentes3.gpuLost', String(opt.lost)]] : []);
  let gpuAsked = 0, reloaded = 0;
  const main = { width: 640, height: 360, attrs: {} as Record<string, string>, setAttribute(k: string, v: string) { this.attrs[k] = v; } };
  const g: Any = {
    location: { search, reload: () => { reloaded++; } },
    navigator: { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0 Safari/537.36',
      get gpu() { gpuAsked++; return opt.gpu; } },
    localStorage: { getItem: (k: string) => ls.get(k) ?? null, setItem: (k: string, v: string) => ls.set(k, v), removeItem: (k: string) => ls.delete(k) },
    sessionStorage: { getItem: (k: string) => ss.get(k) ?? null, setItem: (k: string, v: string) => ss.set(k, v), removeItem: (k: string) => ss.delete(k) },
    document: { getElementById: (id: string) => (id === 'canvas' ? main : null),
      createElement: () => ({ style: {} as Record<string, string> }), body: { appendChild: () => {} } },
    append: (t: string, c?: string) => logs.push([t, c]),
    fatalOverlay: (t: string) => overlays.push(t),
    setTimeout: (f: () => void) => f(),
  };
  g.window = g;
  vm.runInNewContext(`${block('RENDERER')}\n${block('RENDERER_BOOT')}`, g);
  return { g, logs, overlays, ls, ss, main, gpuAsked: () => gpuAsked, reloaded: () => reloaded };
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
});

test('opt-in boots: fallbacks are logged once as err, a WebGPU engine moves GL off #canvas', opts, async () => {
  const none = boot('?renderer=webgpu', { gpu: undefined });
  const r1 = await none.g.omwSelectRenderer();
  assert.equal(r1.chosen, 'webgl2');
  assert.deepEqual(none.logs, [['[renderer] webgl2 (fallback from webgpu, asked by url: no-navigator-gpu)', 'err']]);

  const ok = boot('', { stored: 'webgpu', gpu: gpu(adapter(['texture-compression-bc'])) });
  const r2 = await ok.g.omwSelectRenderer();
  assert.equal(r2.chosen, 'webgpu');
  assert.match(ok.g.__omwRendererTelemetry(), /^ renderer=webgpu rAsk=setting adapter=nvidia\/ampere gpuLost=0$/);
  // An engine baked WITHOUT WebGPU: back to WebGL2, said once, #canvas untouched.
  const plain: Any = { canvas: 'orig' };
  ok.g.omwRendererEngineReady(plain);
  assert.equal(plain.canvas, 'orig'); assert.equal(ok.g.__omwRenderer.reason, 'engine-without-webgpu');
  assert.match(ok.logs.at(-1)![0], /fallback from webgpu.*engine-without-webgpu/);

  const ok2 = boot('?renderer=webgpu', { gpu: gpu(adapter(['texture-compression-bc'])) });
  await ok2.g.omwSelectRenderer();
  let started = 0;
  const M: Any = { canvas: 'orig', specialHTMLTargets: {}, _omw_webgpu_start: () => { started++; return 1; } };
  ok2.g.omwRendererEngineReady(M);
  assert.equal(started, 1); assert.notEqual(M.canvas, 'orig'); assert.equal(M.specialHTMLTargets['#canvas'], M.canvas);
  assert.equal(ok2.main.attrs['data-omw-surface'], 'webgpu');
});

test('device loss: same recovery as a lost WebGL context, the second loss falls back', opts, async () => {
  const b = boot('?renderer=webgpu', { gpu: gpu(adapter(['texture-compression-bc'])), lost: 1 });
  await b.g.omwSelectRenderer();
  b.g.omwWebGpuDeviceLost(1, 'driver reset');
  assert.equal(b.ss.get('opentes3.gpuLost'), '2'); assert.equal(b.reloaded(), 1);
  assert.deepEqual(b.overlays, ['Graphics context lost']);
  assert.match(b.logs.at(-1)![0], /context lost/, 'smoke.mjs matches /context lost/');
  const again = boot('?renderer=webgpu', { gpu: gpu(adapter(['texture-compression-bc'])), lost: 2 });
  assert.equal((await again.g.omwSelectRenderer()).reason, 'device-lost-repeatedly');
  // the settings switch persists and clears the loss count
  again.g.omwSetRenderer('webgl2');
  assert.equal(again.ls.get('opentes3.renderer'), 'webgl2'); assert.equal(again.ss.has('opentes3.gpuLost'), false);
  again.g.omwSetRenderer(null); assert.equal(again.ls.has('opentes3.renderer'), false);
});

test('page wiring: loader waits only for a promise, runtime hook and telemetry are in place', opts, () => {
  assert.match(html, /if \(sel && typeof sel\.then === 'function'\) sel\.then\(/);
  assert.match(html, /else document\.body\.appendChild\(s\);/);
  assert.ok(html.indexOf("window.__omwMark('runtimeInit')") < html.indexOf('omwRendererEngineReady(Module)'));
  assert.match(html, /window\.__omwRendererTelemetry \? window\.__omwRendererTelemetry\(\) : ''/);
  assert.match(html, /\^\\\[\(boot\|sfs\|renderer\|gpu\)\\\] /, '[renderer]/[gpu] lines reach /clientlog');
});
