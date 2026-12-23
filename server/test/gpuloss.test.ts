// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1823: a lost WebGPU device reloads back into WebGPU once, with lighter graphics when it was a
// hang, before anything is said about this GPU. Live, 9 days to 2026-12-22: three losses, each within
// seconds of the first frame, each of them 14 days of WebGL2 for a card that was never tried again:
// twice DXGI_ERROR_DEVICE_HUNG and once a canvas texture the driver could not import.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync } from 'node:fs';
import { boot as bootPage, HW, html, indexUrl, rendererBlock } from './rendererboot';

const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const L = (): Any => new Function(`${rendererBlock('RENDERER')}; return { omwGpuLostPlan, omwCanvasSnap, omwCanvasSnapOn,
  omwGpuFailVerdict, OMW_GPU_LOST_EARLY_MS, OMW_GPU_RETRY_GAP_MS, OMW_GPU_FAIL_KEEP_MS };`)();
const MIN = 60_000, NOW = 1_800_000_000_000;
const MISMATCH = 'Requested allocation size (16035840) is smaller than the image requires (17104896).';

test('the plan: once per half hour, and three times when nobody was looking; lighter after a hang, an early loss or a failed target', opts, () => {
  const l = L();
  const plan = (o: Any) => l.omwGpuLostPlan({ message: 'reason=1 GPU process was lost', runMs: 20 * MIN, rtMs: -1, rec: null, now: NOW, ...o });
  assert.deepEqual(plan({}), { retry: true, lighter: false, snap: false, why: 'device-lost' });
  assert.equal(plan({ message: 'DXGI_ERROR_DEVICE_HUNG (0x887A0006)' }).lighter, true);
  assert.equal(plan({ runMs: 3000 }).lighter, true);
  // Finding 1774: the loss says itself that the memory ran out, however long the game had run: lighter at once, and never the card's fault.
  for (const message of ['reason=1 ID3D12Device::CreateCommittedResource failed with E_OUTOFMEMORY (0x8007000E)', 'vkQueueSubmit failed with VK_ERROR_OUT_OF_DEVICE_MEMORY',
    'Not enough memory left.', 'Out of memory', 'Insufficient Memory (00000008:kIOGPUCommandBufferCallbackErrorOutOfMemory)']) {
    assert.deepEqual(plan({ message }), { retry: true, lighter: true, snap: false, why: 'rt-oom-lost' }, message);
    assert.equal(plan({ message, hidden: true }).lighter, false, 'nobody saw it: as it was');
  }
  assert.equal(plan({ message: 'VK_ERROR_DEVICE_LOST' }).why, 'device-lost');
  assert.equal(plan({ runMs: 3000, hidden: true }).lighter, false, 'a hidden tab\'s loss says nothing about the GPU');
  assert.equal(plan({ rtMs: 4000 }).lighter, true, 'right after a target that did not fit');
  assert.equal(plan({ message: MISMATCH, runMs: 900 }).snap, true);
  assert.equal(plan({ rec: { n: 1, at: NOW - 2 * MIN, lighter: true } }).retry, false, 'it came back and was lost again');
  // Finding 1515: lighter graphics before WebGL2, once, if they were not tried yet.
  assert.deepEqual(plan({ rec: { n: 1, at: NOW - 2 * MIN } }), { retry: true, lighter: true, snap: false, why: 'device-lost' });
  assert.equal(plan({ rec: { n: 1, at: NOW - 2 * MIN }, light: false }).retry, false, 'a fault they cannot cure');
  assert.equal(plan({ rec: { n: 3, at: NOW - 2 * MIN } }).retry, false, 'never a fourth time');
  assert.equal(plan({ rec: { n: 1, at: NOW - l.OMW_GPU_RETRY_GAP_MS } }).retry, true, 'a loss an hour apart is another event');
  // Finding 1310: a tab open for days sees a fourth loss; it is as separate as the second was.
  assert.equal(plan({ rec: { n: 3, at: NOW - 60 * MIN } }).retry, true);
  // The computer slept or the tab was hidden, and the game had run well: not the card's fault, but not without end.
  const away = (o: Any) => plan({ hidden: true, rec: { n: 1, at: NOW - 5 * MIN }, ...o }).retry;
  assert.equal(away({}), true);
  assert.equal(away({ rec: { n: 3, at: NOW - 5 * MIN } }), false, 'three within the gap of one another');
  assert.equal(plan({ hidden: true, rec: { n: 1, at: NOW - 5 * MIN } }).lighter, false, 'and as it was');
  assert.equal(away({ runMs: 3000, rec: { n: 1, at: NOW - 5 * MIN, lighter: true } }), false, 'it dies as soon as it starts, seen or not');
  // A second loss straight after an out-of-memory is that, not a broken GPU: never kept.
  assert.equal(plan({ rec: { n: 1, at: NOW - MIN }, rtMs: 9000 }).why, 'rt-oom-lost');
  assert.equal(plan({ rec: { n: 1, at: NOW - MIN }, rtMs: 60_000 }).why, 'device-lost');
  assert.equal(l.omwGpuFailVerdict('rt-oom-lost', { message: 'hung', runMs: 1, now: NOW }), '');
});

const dflt = { webgpu: 'default', webgpuFor: ['chrome-desktop'] };
async function gpuBoot(o: Any = {}) {
  const b = bootPage('', { policy: dflt, gpu: HW(), worlds: async () => ({ renderer: dflt }), ...o });
  await b.g.omwSelectRenderer();
  return b;
}
const bits = (...r: number[]) => r.reduce((m, k) => m | (1 << k), 0);

test('a hang: back into WebGPU with lighter graphics, saves synced, nothing held against the GPU; a second one takes today\'s path', opts, async () => {
  const a = await gpuBoot();
  a.g.omwWebGpuDeviceLost(1, 'DXGI_ERROR_DEVICE_HUNG');
  assert.deepEqual([a.reloaded(), a.synced()], [1, 1]);
  assert.deepEqual(a.overlays, ['Graphics context lost']);
  assert.equal(a.ss.has('opentes3.gpuFallback'), false); assert.equal(a.ls.has('opentes3.gpuFailed'), false); assert.equal(a.ls.has('opentes3.gpuLostStrike'), false);
  assert.ok(a.logs.some(([t, c]) => /^\[renderer\] webgpu lost the device \(.*HUNG.*\) -- reloading on webgpu, lighter \(R4\)/.test(t) && c === 'err'), a.logs.map((x) => x[0]).join('\n'));
  a.g.omwWebGpuDeviceLost(1, 'again'); // the same event
  assert.equal(a.reloaded(), 1);

  const b = await gpuBoot({ ls: a.ls, ss: a.ss });
  assert.equal(b.g.__omwRenderer.chosen, 'webgpu');
  assert.equal(b.g.__omwRt.mask, bits(2, 4));
  b.g.omwWebGpuDeviceLost(1, 'DXGI_ERROR_DEVICE_HUNG');
  assert.equal(b.ss.get('opentes3.gpuFallback'), 'device-lost', 'now WebGL2');
  assert.equal(JSON.parse(b.ls.get('opentes3.gpuFailed')!).why, 'device-lost', 'two hangs in a row are the machine\'s (OT3-1499)');
  assert.equal((await gpuBoot({ ls: b.ls, ss: b.ss })).g.__omwRenderer.chosen, 'webgl2');
});

test('a one-off late loss comes back on WebGPU as it was', opts, async () => {
  const a = await gpuBoot();
  a.g.__omwRenderer.at = Date.now() - 20 * MIN;
  a.g.omwWebGpuDeviceLost(1, 'GPU process was lost');
  assert.equal(a.reloaded(), 1); assert.equal(a.ls.has('opentes3.gpuRtRung'), false); assert.equal(a.ls.has('opentes3.gpuLostStrike'), false);
  const b = await gpuBoot({ ls: a.ls, ss: a.ss });
  assert.deepEqual([b.g.__omwRenderer.chosen, b.g.__omwRt.mask], ['webgpu', 0]);
  b.g.omwSetRenderer(null);
  assert.equal(b.ss.has('opentes3.gpuRetry'), false, 'picking a renderer starts afresh');
});

test('a canvas texture the driver cannot import: the next canvas has a height both sides agree on', opts, async () => {
  const l = L();
  // 2784x1437 on NVIDIA/Vulkan: one side counted 1440 rows (x16), the other 1536 (x128).
  assert.deepEqual([2784 * 1440 * 4, 2784 * 1536 * 4], [16035840, 17104896]);
  assert.deepEqual(l.omwCanvasSnap(2784, 1437, true), { w: 2728, h: 1408 });
  assert.deepEqual(l.omwCanvasSnap(2784, 1437, false), { w: 2784, h: 1437 });
  assert.deepEqual(l.omwCanvasSnap(320, 100, true), { w: 320, h: 100 }, 'nothing to snap to');
  const s = l.omwCanvasSnap(1920, 911, true);
  assert.equal(s.h % 128, 0); assert.ok(Math.abs(s.w / s.h - 1920 / 911) < 0.002, 'same shape: the page stretches the canvas over the window');
  const a = await gpuBoot();
  a.g.omwWebGpuDeviceLost(1, MISMATCH);
  assert.equal(a.reloaded(), 1); assert.equal(a.ss.has('opentes3.gpuFallback'), false);
  assert.equal(l.omwCanvasSnapOn(a.ls.get('opentes3.canvasSnap'), Date.now()), true);
  assert.equal(l.omwCanvasSnapOn(a.ls.get('opentes3.canvasSnap'), Date.now() + l.OMW_GPU_FAIL_KEEP_MS + 1), false);
  assert.equal(l.omwCanvasSnapOn(null, 1), false); assert.equal(l.omwCanvasSnapOn('x', 1), false);
  // all three places that size the canvas
  assert.equal(html.split('omwCanvasSnap(').length - 1 - 1, 3, 'boot, window resize, antialiasing switch');
  srcMatch(html, /window\.__canvasSnap = omwCanvasSnapOn\(/);
});

test('finding 1043: no room for an ordinary texture or buffer: one lighter reload on WebGPU, at once; WebGL2 only when that did not cure it', opts, async () => {
  const FULL = 'Failed to allocate memory for texture (E_OUTOFMEMORY)';
  const a = await gpuBoot();
  a.g.__omwRenderer.at = Date.now() - 40 * MIN; // well into the evening
  a.g.omwWebGpuError(3, FULL); // WGPUErrorType_OutOfMemory
  assert.deepEqual([a.reloaded(), a.synced()], [1, 1], 'at once: every frame that names it is refused, so the picture stands still');
  assert.deepEqual(a.overlays, ['Adjusting graphics']);
  for (let i = 0; i < 40; i++) a.g.omwWebGpuError(2, '[Invalid CommandBuffer] is invalid due to a previous error.');
  assert.equal(a.reloaded(), 1, 'what follows is the same event');
  assert.equal(a.ss.has('opentes3.gpuFallback'), false, 'not WebGL2');
  assert.ok(a.logs.some(([t, c]) => /^\[renderer\] webgpu out of memory \(Failed to allocate.*\) -- reloading on webgpu, lighter \(R4\)/.test(t) && c === 'err'), a.logs.map((x) => x[0]).join('\n'));

  const b = await gpuBoot({ ls: a.ls, ss: a.ss });
  assert.deepEqual([b.g.__omwRenderer.chosen, b.g.__omwRt.mask], ['webgpu', bits(2, 4)]);
  b.g.omwWebGpuError(3, FULL);
  assert.equal(b.ss.get('opentes3.gpuFallback'), 'gpu-oom', 'it did not help: this tab goes on with WebGL2');
  assert.equal(b.ls.has('opentes3.gpuFailed'), false, 'and nothing is held against the GPU');
});
