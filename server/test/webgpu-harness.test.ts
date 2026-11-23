// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-256 (WG14) / OT3-257 (WG15): the harness's WebGPU modes and the WebGPU-vs-WebGL2 table.
// Every existing SMOKE_GL mode must keep its own Chrome flags (gpu-modes.mjs returns null), a
// WebGPU mode asks the page for ?renderer=webgpu and stops a run that fell back to WebGL2.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const MODES = join(ROOT, 'wasm-build', 'gpu-modes.mjs');
const TABLE = join(ROOT, 'wasm-build', 'perf-table.mjs');
const opts = existsSync(MODES) && existsSync(TABLE) ? {} : { skip: 'wasm-build/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;

test('gpu-modes: WebGL2 modes untouched, WebGPU modes flagged and fail fast on a fallback', opts, async () => {
  const m: Any = await import(MODES);
  for (const gl of [undefined, '', 'angle-gpu', 'swiftshader', 'angle-swiftshader', 'metal', 'toString', '__proto__']) {
    assert.equal(m.webgpuMode(gl), null, `${gl} is not a WebGPU mode`);
  }
  const sw = m.webgpuMode('webgpu-swiftshader');
  assert.ok(sw.chromeArgs.includes('--enable-unsafe-webgpu'));
  assert.ok(sw.chromeArgs.includes('--use-webgpu-adapter=swiftshader'));
  assert.ok(m.webgpuMode('webgpu-gpu').chromeArgs.includes('--enable-features=Vulkan'));
  // OT3-256, measured on the Arc (gpu-modes.mjs): WebGL2 stays on the angle-gpu path (gl-egl), never
  // ANGLE-Vulkan; --disable-vulkan-surface leaves the canvas unpresented; SwiftShader presents only
  // with a Vulkan compositor (--use-vulkan=swiftshader).
  const gpu = m.webgpuMode('webgpu-gpu').chromeArgs;
  assert.ok(gpu.includes('--use-angle=gl-egl') && gpu.includes('--use-gl=angle') && gpu.includes('--enable-unsafe-webgpu'));
  for (const a of [...gpu, ...sw.chromeArgs]) assert.ok(!['--use-angle=vulkan', '--disable-vulkan-surface'].includes(a), a);
  assert.ok(sw.chromeArgs.includes('--use-vulkan=swiftshader') && sw.chromeArgs.includes('--enable-features=Vulkan'));
  assert.ok(sw.chromeArgs.includes('--use-angle=swiftshader'));
  sw.chromeArgs.push('x');
  assert.ok(!m.webgpuMode('webgpu-swiftshader').chromeArgs.includes('x'), 'a copy, not the shared list');

  assert.equal(m.withRenderer('http://h/index.html?nomw&mp=x#mphome=y', null), 'http://h/index.html?nomw&mp=x#mphome=y');
  assert.equal(m.withRenderer('http://h/index.html?nomw&mp=x#mphome=y', sw), 'http://h/index.html?nomw&mp=x&renderer=webgpu#mphome=y');
  assert.equal(m.withRenderer('http://h/index.html', sw), 'http://h/index.html?renderer=webgpu');
  assert.equal(m.withRenderer('http://h/index.html?renderer=webgl2', sw), 'http://h/index.html?renderer=webgl2', 'an explicit choice wins');

  assert.equal(m.rendererVerdict(null, null), null, 'WebGL2 runs never check');
  assert.equal(m.rendererVerdict(sw, { chosen: 'webgpu', adapter: 'google/swiftshader' }), null);
  assert.match(m.rendererVerdict(sw, null), /no renderer decision/);
  assert.match(m.rendererVerdict(sw, { chosen: 'webgl2', reason: 'no-navigator-gpu' }), /fell back to webgl2 \(no-navigator-gpu\).*Vulkan/);
  // OT3-256: the page takes a software adapter when the URL asks for WebGPU, so webgpu-gpu checks it.
  const g = m.webgpuMode('webgpu-gpu');
  assert.equal(m.rendererVerdict(g, { chosen: 'webgpu', adapter: 'intel/gen-12hp' }), null);
  assert.match(m.rendererVerdict(g, { chosen: 'webgpu', adapter: 'google/swiftshader' }), /webgpu-gpu: the client is on a software adapter \(google\/swiftshader\)/);
  assert.match(m.rendererVerdict(g, { chosen: 'webgpu', adapter: 'mesa/llvmpipe' }), /software adapter/);
});

test('the harness, smoke and perf runners use the shared modes; run-harness maps HARNESS_RENDERER', opts, () => {
  const h = readFileSync(join(ROOT, 'wasm-build', 'mp-harness.mjs'), 'utf8');
  assert.match(h, /const glArgs = gpuMode \? gpuMode\.chromeArgs\s*: process\.env\.SMOKE_GL === 'angle-gpu'/);
  assert.match(h, /await checkRenderer\('before the engine'\)/);
  assert.match(h, /await checkRenderer\('engine up'\)/);
  const s = readFileSync(join(ROOT, 'wasm-build', 'smoke.mjs'), 'utf8');
  assert.match(s, /webglcontextlost\|context lost\|device lost/);
  const p = readFileSync(join(ROOT, 'wasm-build', 'perf-ab.mjs'), 'utf8');
  assert.match(p, /GPU_MODE \? GPU_MODE\.chromeArgs : \['--use-gl=angle', '--enable-unsafe-swiftshader'\]/);
  const r = readFileSync(join(ROOT, 'ci', 'jenkins', 'run-harness.sh'), 'utf8');
  assert.match(r, /HARNESS_RENDERER/);
  const d = readFileSync(join(ROOT, 'wasm-build', 'Dockerfile.harness-peer'), 'utf8');
  assert.match(d, /ARG WEBGPU=0/);
  assert.match(d, /mesa-vulkan-drivers/);
  const probe = readFileSync(join(ROOT, 'wasm-build', 'webgpu-probe.mjs'), 'utf8');
  assert.match(probe, /from '\.\/gpu-modes\.mjs'/, 'the probe launches the modes the harness uses');
});

test('perf-table: medians per cell, fallbacks flagged, verdict lists where WebGPU is worse', opts, async () => {
  const t: Any = await import(TABLE);
  const row = (machine: string, scene: string, renderer: string, ms: number, p99: number, ff: number, reason = renderer === 'webgpu' ? 'url' : 'default') =>
    JSON.stringify({ label: `${machine}-${renderer}`, machine, scene, renderer, rendererReason: reason, frameMsMedian: ms, frameMsP99: p99, firstFrameS: ff });
  const lines = [
    'log noise', row('dgpu', 'balmora', 'webgl2', 10, 20, 30), row('dgpu', 'balmora', 'webgl2', 12, 22, 31),
    row('dgpu', 'balmora', 'webgpu', 9, 19, 30), row('dgpu', 'balmora', 'webgpu', 11, 20, 31),
    row('igpu', 'vivec', 'webgl2', 20, 40, 30), row('igpu', 'vivec', 'webgpu', 25, 40, 45),
    row('mac', 'seyda', 'webgl2', 16, 30, 20), row('mac', 'seyda', 'webgl2', 16, 30, 20, 'missing-feature:texture-compression-bc'),
  ].join('\n');
  const v = t.perfVerdict(t.parseLines(lines), 0.05);
  const bal = v.table.find((r: Any) => r.cell === 'dgpu / balmora');
  assert.deepEqual(bal.webgl2, { frameMsMedian: 11, frameMsP99: 21, firstFrameS: 30.5 });
  assert.deepEqual(bal.webgpu, { frameMsMedian: 10, frameMsP99: 19.5, firstFrameS: 30.5 });
  assert.deepEqual(v.worse, ['igpu / vivec: frameMsMedian 25 vs 20 (+25%)', 'igpu / vivec: firstFrameS 45 vs 30 (+50%)']);
  assert.deepEqual(v.unpaired, ['mac / seyda']);
  assert.equal(v.fallbacks.length, 1);
  assert.match(v.verdict, /worse in 2/);
  assert.match(t.formatTable(v), /\| dgpu \/ balmora \| 11 \| 10 \|/);
  assert.match(t.perfVerdict(t.parseLines(row('a', 'b', 'webgl2', 1, 1, 1) + '\n' + row('a', 'b', 'webgpu', 1, 1, 1)), 0.05).verdict, /no worse on all 1/);
  assert.equal(t.perfVerdict([], 0.05).verdict, 'no paired measurements yet');
});
