// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1822 (W5): a WebGPU render target the GPU cannot allocate lowers the graphics one step at a
// time (R1..R9) and keeps the game on WebGPU; WebGL2 for the tab is the last rung and nothing is
// ever remembered as "this GPU cannot do WebGPU". The decision is pure page functions; the engine's
// half is wasm-build/webgpu/wg_rtguard.* (webgpu-rtguard.test.ts, wg_rtguard_test.cpp).
// Design: docs/graphics-overhaul/webgpu-rt-oom-stepdown.md.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { boot as bootPage, HW, html, indexUrl, rendererBlock } from './rendererboot';

const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const L = (): Any => new Function(`${rendererBlock('RENDERER')}; return { omwRtBudget, omwRtApply, omwRtChoose,
  omwRtRemembered, omwRtTelemetry, omwRtFxOff, omwRtCanvasCut, omwRtRung, omwRtBit, OMW_RT_KEEP_MS, OMW_RT_BUDGET_MB, omwGpuFailVerdict, omwGpuFailSticky };`)();
const MiB = 1048576;
const near = (a: number, b: number, what: string) => assert.ok(Math.abs(a - b) <= b * 0.05, `${what}: ${a.toFixed(1)} vs ${b}`);
// The high tier at 1080p with the float scene and 4x MSAA (the design's section 2 table).
const HIGH = { px: 1920 * 1080, ms: 4, hdr: true, normals: false, fx: true, shadowRes: 4096, shadowMaps: 2, shadowViews: 1, rtt: 1024, canvasPx: 1920 * 1080 };
const bits = (...r: number[]) => r.reduce((m, k) => m | (1 << k), 0);

test('the budget follows the design table (high, 1080p, HDR, 4x MSAA)', opts, () => {
  const b = L().omwRtBudget(HIGH).byTarget;
  near(b.Shadow / MiB, 128, 'shadow maps');
  near(b.PostScene / MiB, 23.7, 'scene colour + depth');
  near(b.PostMsaa / MiB, 95, 'MSAA colour + depth, no normals target (the web never asks for one)');
  near(b.PostPingPong / MiB, 31.6, 'ping-pong: two, the third is never made (OT3-3639; the table has three)');
  near(b.OpaqueDepth / MiB, 7.9, 'opaque depth');
  near(b.Water / MiB, 24, 'reflection + refraction');
  near(b.Surface / MiB, 23.7, 'swap chain');
  const withNormals = L().omwRtBudget({ ...HIGH, normals: true }).byTarget;
  near(withNormals.PostMsaa / MiB, 126.6, 'with the normals target: the table\'s 127');
});

test('one step picks a rung that fits, starting with what the failed target is made of', opts, () => {
  const { omwRtChoose: choose, omwRtRung: rung } = L();
  const pick = (target: string, cfg: Any = HIGH, mask = 0, tier = 'high') => choose({ target, cfg, mask, tier });
  assert.equal(pick('PostMsaa').mask, bits(1), 'MSAA goes first: the largest block, SMAA keeps the edges');
  assert.equal(pick('Shadow').mask, bits(2), 'a shadow map failure halves the maps and leaves MSAA alone');
  assert.equal(rung(pick('Water').mask & bits(5)), 5, 'a water failure starts with the water');
  // Without MSAA, R1 frees nothing and is not a step.
  assert.equal(pick('PostScene', { ...HIGH, ms: 1 }).mask, bits(4));
  // The live 36 MP canvas: over 3 GB, so one step goes past R4 instead of failing its way down.
  const huge = { ...HIGH, px: 9144 * 3936, canvasPx: 9144 * 3936 };
  assert.ok(L().omwRtBudget(huge).total > 3e9);
  const big = pick('PostMsaa', huge);
  assert.ok(rung(big.mask) >= 4, 'at least R4, got R' + rung(big.mask));
  assert.equal(big.reload, false); assert.equal(big.webgl2, false);
  // The tier's budget: what is fine on a high-tier card is cut further on a low-tier one.
  const low = { ...HIGH, ms: 1, hdr: false, shadowRes: 2048, shadowMaps: 1, rtt: 512, fx: false, px: 12e6, canvasPx: 12e6 };
  assert.equal(pick('PostScene', low, 0, 'high').mask, bits(4));
  assert.ok(L().omwRtBudget(L().omwRtApply(low, pick('PostScene', low, 0, 'low').mask)).total <= L().OMW_RT_BUDGET_MB.low * MiB);
});

test('the ladder only goes down, reloads once for HDR and ends on WebGL2 for the tab', opts, () => {
  const { omwRtChoose: choose, omwRtApply: apply, omwRtBudget: budget } = L();
  for (const target of ['PostScene', 'PostMsaa', 'PostPingPong', 'OpaqueDepth', 'Shadow', 'Water', 'Rtt', 'Depth', 'Surface', 'never heard of it']) {
    let mask = 0, last = budget(HIGH).total, reloads = 0, steps = 0;
    for (;;) {
      const n = choose({ target, cfg: HIGH, mask, tier: 'high' });
      assert.ok(++steps < 12, target + ' ends');
      if (n.webgl2) break;
      assert.equal(n.mask & mask, mask, target + ': no cap is lifted');
      assert.notEqual(n.mask, mask, target + ': every step changes something');
      const t = budget(apply(HIGH, n.mask)).total;
      assert.ok(t < last, `${target}: every step frees memory`);
      if (n.reload) { reloads++; assert.ok(n.mask & bits(8)); assert.equal(n.mask & ~mask, bits(8), 'HDR off is a step of its own'); }
      mask = n.mask; last = t;
    }
    assert.equal(reloads, 1, target);
    assert.ok(mask & bits(9), target + ': shadows went before WebGL2');
  }
  // A scene without HDR has nothing to reload for.
  const flat = { ...HIGH, hdr: false };
  for (let mask = 0, i = 0; i < 12; i++) { const n = choose({ target: 'PostScene', cfg: flat, mask, tier: 'high' }); if (n.webgl2) break; assert.equal(n.reload, false); mask = n.mask; }
});

test('rt-oom is never the browser\'s for 14 days', opts, () => {
  const l = L();
  assert.equal(l.omwGpuFailSticky('rt-oom'), false);
  assert.equal(l.omwGpuFailVerdict('rt-oom', { runMs: 10, message: 'hung', now: 1 }), '');
});

test('the rung is kept 3 days for the same adapter and canvas', opts, () => {
  const l = L(), now = 1_800_000_000_000, px = 4e6;
  assert.equal(l.OMW_RT_KEEP_MS, 3 * 24 * 3600 * 1000);
  const rec = JSON.stringify({ mask: bits(1, 4), at: now - 1000, adapter: 'intel/gen-12lp', px });
  const get = (raw: unknown, t = now, a = 'intel/gen-12lp', p = px) => l.omwRtRemembered(raw, t, a, p);
  assert.equal(get(rec).mask, bits(1, 4));
  assert.equal(get(rec, now + l.OMW_RT_KEEP_MS), null, 'expired');
  assert.equal(get(rec, now - 5000), null, 'a clock that went back');
  assert.equal(get(rec, now, 'nvidia/ampere'), null, 'another adapter');
  assert.equal(get(rec, now, 'intel/gen-12lp', px * 1.4).mask, bits(1, 4), 'a larger canvas needs it at least as much');
  assert.equal(get(rec, now, 'intel/gen-12lp', px * 0.4), null, 'a much smaller canvas gets a fresh try');
  assert.equal(get('{bad'), null); assert.equal(get(null), null); assert.equal(get('{"mask":1024}'), null);
  assert.equal(get(JSON.stringify({ mask: bits(1, 10), at: now, adapter: 'intel/gen-12lp', px })).mask, bits(1), 'WebGL2 is never remembered');
});

test('the canvas is cut when the canvas itself is what fails', opts, () => {
  const cut = L().omwRtCanvasCut;
  assert.equal(cut(5.5e6), 3.3e6);
  assert.equal(cut(2.5e6), 1920 * 1080, 'not below 1080p');
  assert.equal(cut(1920 * 1080), 0, 'at 1080p the canvas is not the problem: the ladder takes over');
});

test('telemetry and the effects a reload drops', opts, () => {
  const { omwRtTelemetry: tel, omwRtFxOff: fx } = L();
  assert.equal(tel(null), '', 'WebGL2 boots say nothing');
  assert.equal(tel({ n: 0, mask: 0, start: 0 }), ' rtOom=0');
  assert.equal(tel({ n: 2, mask: bits(1, 4), start: 0, last: 'PostMsaa' }), ' rtOom=2:R4:PostMsaa');
  assert.equal(tel({ n: 0, mask: bits(2, 4), start: bits(2, 4) }), ' rtOom=0 rtStart=R4');
  assert.deepEqual(fx(0), []); assert.deepEqual(fx(bits(6)), ['ssao', 'godrays']); assert.deepEqual(fx(bits(8)), ['hdr']);
  srcMatch(html, /\+ omwRtTelemetry\(window\.__omwRt\)/);
  srcMatch(html, /omwFxOffNorm\(\{ off: \(window\.__omwFxOff \|\| \[\]\)\.concat\(omwRtFxOff\(window\.__omwRt && window\.__omwRt\.mask\)\) \}\)/);
});

// ---- the page glue ----------------------------------------------------------------------------
const dflt = { webgpu: 'default', webgpuFor: ['chrome-desktop'] };
async function gpuBoot(o: Any = {}) {
  const b = bootPage('', { policy: dflt, gpu: HW(), worlds: async () => ({ renderer: dflt }), ...o });
  const caps: number[][] = [];
  await b.g.omwSelectRenderer();
  b.g.__omwRtTier = { tier: 'high', shadowRes: 4096, shadowMaps: 2, rtt: 1024, fx: true };
  b.g.omwRendererEngineReady({ canvas: 'orig', __omwRuntimeUp: true, _omw_webgpu_start: () => 1, _omw_set_rt_caps: (...a: number[]) => { caps.push(a); } });
  return { b, caps };
}
const oom = (g: Any, target: string, o: Any = {}) => g.omwWebGpuRtOom(target, o.kind || 'oom', o.bytes || 1e8, o.ms ?? 4, 1, 1920 * 1080, o.hdr === false ? 0 : 1);

test('a failed target steps down in place: no reload, no overlay, still WebGPU, and the next boot starts there', opts, async () => {
  const { b, caps } = await gpuBoot();
  assert.deepEqual([b.g.__omwRt.mask, b.g.__omwRt.n], [0, 0]);
  assert.equal(oom(b.g, 'PostMsaa'), bits(1), 'the engine gets the new caps back');
  assert.equal(oom(b.g, 'PostPingPong'), bits(1, 4));
  assert.deepEqual(caps.at(-1), [0.75, 0, 0], 'the scene scale is the engine\'s own setting path');
  assert.equal(b.reloaded(), 0); assert.deepEqual(b.overlays, [], 'nothing on screen');
  assert.ok(b.logs.some(([t]) => /^\[gpu\] rt-oom target=PostMsaa bytes=100000000 -> rung R1 \(MSAA off\)/.test(t)), b.logs.map((x) => x[0]).join('\n'));
  assert.equal(b.g.__omwRenderer.chosen, 'webgpu');
  assert.equal(b.ls.has('opentes3.gpuFailed'), false); assert.equal(b.ss.has('opentes3.gpuFallback'), false);
  const next = await gpuBoot({ ls: b.ls });
  assert.equal(next.b.g.__omwRt.mask, bits(1, 4), 'remembered');
  assert.deepEqual(next.caps[0], [0.75, 0, 0], 'applied before the engine starts');
  assert.equal(next.b.g.omwRtTelemetry(next.b.g.__omwRt), ' rtOom=0 rtStart=R4');
  next.b.g.omwSetRenderer(null);
  assert.equal(next.b.ls.has('opentes3.gpuRtRung'), false, 'picking a renderer in Settings starts afresh');
});

test('HDR off reloads into WebGPU; only the last rung goes to WebGL2, for this tab alone', opts, async () => {
  const { b } = await gpuBoot();
  let last = 0, n = 0;
  while (last >= 0 && n++ < 12) last = oom(b.g, 'PostScene');
  assert.equal(b.reloaded(), 1); assert.ok(b.g.__omwRt.mask & bits(8), 'the reload is the HDR one');
  assert.equal(b.ss.has('opentes3.gpuFallback'), false, 'back into WebGPU');
  assert.equal(oom(b.g, 'PostScene'), -1, 'nothing more from a page that is going away');
  const again = await gpuBoot({ ls: b.ls, ss: b.ss });
  assert.equal(again.b.g.__omwRenderer.chosen, 'webgpu');
  assert.equal(again.b.g.__omwRt.mask, b.g.__omwRt.mask);
  last = 0; n = 0;
  while (last >= 0 && n++ < 12) last = oom(again.b.g, 'PostScene', { hdr: false, ms: 1 });
  assert.equal(again.b.ss.get('opentes3.gpuFallback'), 'rt-oom');
  assert.equal(again.b.ls.has('opentes3.gpuFailed'), false, 'a new tab is back on WebGPU');
  assert.equal(again.b.reloaded(), 1);
});

test('a canvas the browser cannot give a texture for is made smaller, once per size', opts, async () => {
  const { b } = await gpuBoot();
  b.main.width = 2954; b.main.height = 1862; // 5.5 MP
  const resized: number[] = [];
  b.g.dispatchEvent = (e: Any) => { if (e.type === 'resize') resized.push(b.g.__maxRenderPixels); };
  assert.equal(oom(b.g, 'Surface'), 0, 'the caps stay; the page resizes the canvas');
  assert.equal(resized.length, 1);
  assert.ok(resized[0]! < 5.5e6 * 0.61 && resized[0]! >= 1920 * 1080, String(resized[0]));
  // The resize is debounced, and waits for the engine while the game loads: the frames in between fail
  // at the old size and are the same failure.
  for (let i = 0; i < 5; i++) assert.equal(oom(b.g, 'Surface'), 0);
  assert.equal(resized.length, 1, 'one resize for one size');
  assert.notEqual(oom(b.g, 'Surface'), 0, 'a canvas that never changes does not wait for ever');
  assert.equal(b.reloaded(), 0);
  b.main.width = 1920; b.main.height = 1080;
  assert.notEqual(oom(b.g, 'Surface'), 0, 'already at 1080p: the ladder');
});

test('the page never counts what the guard caught', opts, async () => {
  const { b } = await gpuBoot();
  for (let i = 0; i < 25; i++) b.g.omwWebGpuError(2, '[Invalid TextureView] is invalid due to a previous error.');
  oom(b.g, 'PostMsaa');
  for (let i = 0; i < 25; i++) b.g.omwWebGpuError(2, '[Invalid CommandBuffer] is invalid due to a previous error.');
  assert.equal(b.reloaded(), 0, 'the errors of the frames before the step do not add up with the ones after it');
});
