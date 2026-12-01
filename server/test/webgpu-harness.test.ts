// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-256 (WG14) / OT3-257 (WG15): the harness's WebGPU modes and the WebGPU-vs-WebGL2 table.
// Every existing SMOKE_GL mode must keep its own Chrome flags (gpu-modes.mjs returns null), a
// WebGPU mode asks the page for ?renderer=webgpu and stops a run that fell back to WebGL2.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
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
  // OT3-960: the SwiftShader mode runs WebGPU on the CPU on purpose, so it forces the page's switch.
  assert.equal(m.withRenderer('http://h/index.html?nomw&mp=x#mphome=y', sw), 'http://h/index.html?nomw&mp=x&renderer=webgpu&gpufallback=1#mphome=y');
  assert.equal(m.withRenderer('http://h/index.html', sw), 'http://h/index.html?renderer=webgpu&gpufallback=1');
  assert.equal(m.withRenderer('http://h/index.html?nomw#x', m.webgpuMode('webgpu-gpu')), 'http://h/index.html?nomw&renderer=webgpu#x', 'the GPU mode never does');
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
  assert.ok(/const glArgs = gpuMode \? gpuMode\.chromeArgs\s*: smokeGl === 'angle-gpu'/.test(h), 'mp-harness picks the flags from the (per-client) mode');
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

test('OT3-256: a client on either renderer, the WebGL2 one checked too, and a tag of what really ran', opts, async () => {
  const m: Any = await import(MODES);
  // smokeGlFor: the same box, the other renderer (GPU stays GPU, software stays software).
  assert.equal(m.smokeGlFor('angle-gpu', 'webgpu'), 'webgpu-gpu');
  assert.equal(m.smokeGlFor('webgpu-gpu', 'webgl2'), 'angle-gpu');
  assert.equal(m.smokeGlFor('webgpu-swiftshader', 'webgl2'), 'angle-swiftshader');
  assert.equal(m.smokeGlFor('angle-swiftshader', 'webgpu'), 'webgpu-swiftshader');
  assert.equal(m.smokeGlFor('swiftshader', 'webgpu'), 'webgpu-swiftshader');
  assert.equal(m.smokeGlFor(undefined, 'webgpu'), 'webgpu-gpu');
  assert.equal(m.smokeGlFor('angle-gpu', 'webgl2'), 'angle-gpu');
  assert.equal(m.smokeGlFor('webgpu-gpu', 'webgpu'), 'webgpu-gpu');
  assert.equal(m.smokeGlFor('angle-gpu', undefined), 'angle-gpu', 'no renderer asked: the container mode');
  assert.throws(() => m.smokeGlFor('angle-gpu', 'vulkan'), /webgl2 or webgpu/);
  assert.throws(() => m.smokeGlFor('toString', 'webgpu'), /no WebGPU mode/);
  // A WebGL2 run is now checked too: a page that chose WebGPU anyway ran the wrong renderer.
  assert.equal(m.rendererVerdict(null, { chosen: 'webgl2', reason: 'default' }), null);
  assert.match(m.rendererVerdict(null, { chosen: 'webgpu', source: 'setting' }), /webgl2: the client chose webgpu \(setting\)/);
  assert.equal(m.rendererTag(null), 'unknown');
  assert.equal(m.rendererTag({ chosen: 'webgl2', reason: 'default' }), 'webgl2');
  assert.equal(m.rendererTag({ chosen: 'webgl2', reason: 'no-navigator-gpu', fellBack: true }), 'webgl2 fallback=no-navigator-gpu');
  assert.equal(m.rendererTag({ chosen: 'webgpu', adapter: 'intel gen-12hp' }), 'webgpu adapter=intel_gen-12hp');

  const h = readFileSync(join(ROOT, 'wasm-build', 'mp-harness.mjs'), 'utf8');
  assert.match(h, /const smokeGl = smokeGlFor\(process\.env\.SMOKE_GL, opts\.renderer\);\s*const gpuMode = webgpuMode\(smokeGl\);/);
  assert.match(h, /: smokeGl === 'angle-gpu'/, 'the WebGL2 flags follow the per-client mode');
  assert.match(h, /if \(!gpuMode && what !== 'engine up'\) return;/, 'a WebGL2 client is read once it is up');
  assert.match(h, /scenarioRenderers\.add\(tag\)/);
  assert.match(h, /console\.log\(`PASS \$\{file\} \(\$\{secs\}s\)\$\{rendererNote\(\)\}`\)/, 'the verdict line says what ran');
});

function passesBlock(): string {
  const text = readFileSync(join(ROOT, 'ci', 'jenkins', 'run-harness.sh'), 'utf8');
  const start = text.indexOf('# RENDERER PASSES (OT3-256)');
  const end = text.indexOf('# END RENDERER PASSES', start);
  assert.ok(start >= 0 && end > start, 'run-harness.sh has the RENDERER PASSES block');
  return text.slice(start, end);
}

test('OT3-256: HARNESS_RENDERER=both runs a webgl2 then a webgpu pass on one image and lists the verdicts that differ', opts, () => {
  const dir = tmpDir('omw-both-');
  try {
    // The child stands in for run-harness.sh: it records how it was called and writes the
    // mp-harness summary lines a real pass would leave in its log.
    const child = join(dir, 'child.sh');
    writeFileSync(child, [
      '#!/bin/bash',
      'echo "$HARNESS_RENDERER prepared=$HARNESS_PREPARED image=$HARNESS_IMAGE log=$LOG" >> "$CALLS"',
      'if [ "$HARNESS_RENDERER" = webgl2 ]; then',
      '  printf "PASS  s988-vista.mjs  (90s)\\nPASS  s11-visual.mjs  (40s)\\nFLAKY  s172-two.mjs  (70s)\\nPASS  s172-two.mjs  (60s)\\n" > "$LOG"',
      'else',
      '  printf "PASS  s988-vista.mjs  (95s)\\nFAIL  s11-visual.mjs  (41s)\\nPASS  s172-two.mjs  (61s)\\n" > "$LOG"; exit 1',
      'fi',
    ].join('\n'));
    chmodSync(child, 0o755);
    mkdirSync(join(dir, 'out'));
    const script = `set -euo pipefail\nHARNESS_RENDERER=both\nHARNESS_IMAGE=img:webgpu\nOUT=out\nLOG=out/run.log\nSELF=/nonexistent\n${passesBlock()}\necho NOT-REACHED\n`;
    let out = '', code = 0;
    try {
      out = execFileSync('bash', ['-c', script], { cwd: dir, env: { PATH: process.env.PATH ?? '/usr/bin:/bin', HARNESS_SELF: child, CALLS: join(dir, 'calls') }, encoding: 'utf8' });
    } catch (e: Any) { out = String(e.stdout); code = e.status; }
    assert.equal(code, 1, 'a failing pass fails the run');
    assert.ok(!out.includes('NOT-REACHED'), 'the parent stops after the passes');
    assert.deepEqual(readFileSync(join(dir, 'calls'), 'utf8').trim().split('\n'), [
      'webgl2 prepared=1 image=img:webgpu log=out/run-webgl2.log',
      'webgpu prepared=1 image=img:webgpu log=out/run-webgpu.log',
    ]);
    assert.match(out, /webgl2: 2 passed, 0 failed, 1 flaky/);
    assert.match(out, /webgpu: 2 passed, 1 failed, 0 flaky/);
    assert.match(out, /verdict differs by renderer:\n {4}s11-visual\.mjs: webgl2 PASS, webgpu FAIL\n {4}s172-two\.mjs: webgl2 FLAKY, webgpu PASS/);
    assert.ok(!/s988-vista\.mjs: webgl2/.test(out), 'the same verdict is not listed');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('OT3-256: run-harness takes both, builds the WEBGPU=1 image for either WebGPU run, and can run a prepared image', opts, () => {
  const r = readFileSync(join(ROOT, 'ci', 'jenkins', 'run-harness.sh'), 'utf8');
  assert.match(r, /case "\$HARNESS_RENDERER" in webgl2\|webgpu\|both\) ;;/);
  assert.match(r, /\[ "\$HARNESS_RENDERER" != webgl2 \] && WEBGPU_BUILD_ARG="--build-arg WEBGPU=1"/);
  assert.match(r, /if \[ "\$\{HARNESS_BUILD_IMAGE:-1\}" = 0 \]/);
  assert.ok(!r.includes('openmw-harness-peer:local   -c'), 'every docker run uses $HARNESS_IMAGE');
  assert.match(r, /grep -E '\^\\\[harness\\\] \.\*: renderer \.\*\\\(engine up\\\)\$'/, 'the run counts what the clients ran');
});

test('OT3-960: a WebGPU client on a software adapter fails, the adapter is recorded, HARNESS_GPU=intel requires Intel', opts, async () => {
  const m: Any = await import(MODES);
  const g = m.webgpuMode('webgpu-gpu'), sw = m.webgpuMode('webgpu-swiftshader');
  const arc = { vendor: 'intel', architecture: 'gen-12hp', device: '', description: 'Intel(R) Arc(tm) A750 Graphics (DG2)', fallback: false };
  const onArc = { chosen: 'webgpu', source: 'url', adapter: 'intel/gen-12hp', adapterInfo: arc, software: false };
  assert.equal(m.rendererVerdict(g, onArc), null);
  assert.equal(m.rendererVerdict(g, onArc, { vendor: 'intel' }), null, 'the Arc is an Intel adapter');
  // old code: a fallback adapter whose NAME says nothing (only the browser's flag) passed as a GPU run
  const flagged = { chosen: 'webgpu', source: 'url', adapter: 'intel/gen-12hp', adapterInfo: { ...arc, fallback: true } };
  assert.match(m.rendererVerdict(g, flagged), /webgpu-gpu: the client is on a software adapter \(intel\/gen-12hp \(Intel\(R\) Arc\(tm\) A750 Graphics \(DG2\)\)\) \[fallback\]/);
  assert.match(m.rendererVerdict(g, { chosen: 'webgpu', adapter: 'google/', adapterInfo: { vendor: 'google', architecture: '', description: 'SwiftShader Device (Subzero)' } }), /\[swiftshader\]/,
    'old code: the description was not read');
  assert.match(m.rendererVerdict(g, { ...onArc, software: true, softwareWhy: 'llvmpipe' }), /\[llvmpipe\]/, "the page's own verdict");
  assert.match(m.rendererVerdict(g, { ...onArc, engineAdapter: { vendor: 'google', architecture: 'swiftshader', description: '', fallback: true } }), /software adapter/,
    "the engine's adapter counts");
  // the page refused it (the new page): a fallback that says so
  assert.match(m.rendererVerdict(g, { chosen: 'webgl2', fellBack: true, reason: 'software-adapter', adapter: 'google/swiftshader', adapterInfo: { vendor: 'google', architecture: 'swiftshader' } }),
    /webgpu-gpu: the client's WebGPU adapter is a software one \(google\/swiftshader\), so the page fell back to webgl2 \(software-adapter\).*mesa-vulkan-drivers/);
  assert.match(m.rendererVerdict(g, { chosen: 'webgl2', fellBack: true, reason: 'failed-this-tab:software-adapter' }), /adapter is a software one/);
  // the SwiftShader mode is software on purpose
  assert.equal(m.rendererVerdict(sw, { chosen: 'webgpu', adapter: 'google/swiftshader', software: true, softwareWhy: 'swiftshader' }), null);
  assert.equal(m.rendererVerdict(sw, { chosen: 'webgpu', adapter: 'google/swiftshader', software: true }, { vendor: 'intel' }), null);
  // HARNESS_GPU=intel: an NVIDIA (or any other) adapter is not the Arc
  const nv = { chosen: 'webgpu', adapter: 'nvidia/ampere', adapterInfo: { vendor: 'nvidia', architecture: 'ampere', description: 'NVIDIA GeForce RTX 3070' } };
  assert.match(m.rendererVerdict(g, nv, { vendor: 'intel' }), /webgpu-gpu: HARNESS_GPU=intel but the client's WebGPU adapter is nvidia\/ampere \(NVIDIA GeForce RTX 3070\), not intel/);
  assert.equal(m.rendererVerdict(g, nv, { vendor: 'nvidia' }), null);
  assert.equal(m.rendererVerdict(null, { chosen: 'webgl2', reason: 'default' }, { vendor: 'intel' }), null, 'a WebGL2 client is not checked for a WebGPU vendor');
  assert.equal(m.requiredVendor({ HARNESS_GPU_VENDOR: 'Intel' }), 'intel');
  assert.equal(m.requiredVendor({}), null);
  assert.equal(m.requiredVendor({ HARNESS_GPU_VENDOR: 'in tel' }), null);
  // recorded per client
  assert.equal(m.rendererDetail(onArc), ' gpu=Intel(R)_Arc(tm)_A750_Graphics_(DG2)');
  assert.equal(m.rendererDetail({ ...onArc, engineAdapter: arc }), ' gpu=Intel(R)_Arc(tm)_A750_Graphics_(DG2) from=engine');
  assert.equal(m.rendererDetail({ chosen: 'webgl2', reason: 'default' }), '');
  assert.equal(m.rendererTag(onArc), 'webgpu adapter=intel/gen-12hp');
  assert.equal(m.rendererTag({ chosen: 'webgpu', adapter: 'google/swiftshader', software: true }), 'webgpu adapter=google/swiftshader+software');

  const h = readFileSync(join(ROOT, 'wasm-build', 'mp-harness.mjs'), 'utf8');
  assert.match(h, /const bad = rendererVerdict\(gpuMode, d, \{ vendor: requiredVendor\(\) \}\);/);
  assert.match(h, /adapterInfo: d \? d\.engineAdapter \|\| d\.adapterInfo \|\| null : null/);
  assert.match(h, /\$\{rendererDetail\(d\)\} \(\$\{what\}\)`\);/);
  // run-harness: the client line still counts (its sed reads the tag before ' asked=')
  const line = `[harness] a: renderer ${m.rendererTag(onArc)} asked=webgpu SMOKE_GL=webgpu-gpu${m.rendererDetail(onArc)} (engine up)`;
  const out = execFileSync('bash', ['-c', `printf '%s\\n' "$1" | grep -E '^\\[harness\\] .*: renderer .*\\(engine up\\)$' | sed -E 's/.*: renderer ([^ ]+( adapter=[^ ]+| fallback=[^ ]+)?) asked=.*/\\1/'`, '_', line], { encoding: 'utf8' });
  assert.equal(out.trim(), 'webgpu adapter=intel/gen-12hp');
});

test('OT3-960: run-harness hands HARNESS_GPU=intel|nvidia to the clients as the required WebGPU vendor', opts, () => {
  const r = readFileSync(join(ROOT, 'ci', 'jenkins', 'run-harness.sh'), 'utf8');
  const start = r.indexOf('# OT3-960: an explicit HARNESS_GPU names the GPU');
  assert.ok(start >= 0);
  const end = r.indexOf('\nfi\n', r.indexOf('if [ -n "$HARNESS_GPU_VENDOR" ]', start)) + 4;
  const block = r.slice(start, end);
  const run = (gpu: string, kind: string, vendor = '') => execFileSync('bash', ['-c',
    `set -u\nHARNESS_GPU=${gpu}\nGPU_KIND=${kind}\nGPU_ARGS="--device /dev/dri"\n${vendor ? `HARNESS_GPU_VENDOR=${vendor}\n` : ''}${block}\necho "ARGS=$GPU_ARGS"`],
    { encoding: 'utf8', env: { PATH: process.env.PATH ?? '/usr/bin:/bin' } }).trim().split('\n').at(-1);
  assert.equal(run('intel', 'dri'), 'ARGS=--device /dev/dri -e HARNESS_GPU_VENDOR=intel');
  assert.equal(run('nvidia', 'nvidia'), 'ARGS=--device /dev/dri -e HARNESS_GPU_VENDOR=nvidia');
  assert.equal(run('auto', 'dri'), 'ARGS=--device /dev/dri', 'auto names no vendor');
  assert.equal(run('dri', 'dri'), 'ARGS=--device /dev/dri');
  assert.equal(run('auto', 'dri', 'amd'), 'ARGS=--device /dev/dri -e HARNESS_GPU_VENDOR=amd', 'set by hand');
  assert.equal(run('0', ''), 'ARGS=--device /dev/dri', 'no GPU: nothing to require');
  assert.ok(r.indexOf('# OT3-960: an explicit HARNESS_GPU') > r.indexOf('GPU_KIND=dri ;;'), 'after GPU_KIND is decided');
});
