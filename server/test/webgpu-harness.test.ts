// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-256 (WG14) / OT3-257 (WG15): the harness's WebGPU modes and the WebGPU-vs-WebGL2 table.
// Every existing SMOKE_GL mode must keep its own Chrome flags (gpu-modes.mjs returns null), a
// WebGPU mode asks the page for ?renderer=webgpu and stops a run that fell back to WebGL2.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createServer, type AddressInfo } from 'node:net';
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
  srcMatch(m.rendererVerdict(sw, null), /no renderer decision/);
  srcMatch(m.rendererVerdict(sw, { chosen: 'webgl2', reason: 'no-navigator-gpu' }), /fell back to webgl2 \(no-navigator-gpu\).*Vulkan/);
  // OT3-256: the page takes a software adapter when the URL asks for WebGPU, so webgpu-gpu checks it.
  const g = m.webgpuMode('webgpu-gpu');
  assert.equal(m.rendererVerdict(g, { chosen: 'webgpu', adapter: 'intel/gen-12hp' }), null);
  srcMatch(m.rendererVerdict(g, { chosen: 'webgpu', adapter: 'google/swiftshader' }), /webgpu-gpu: the client is on a software adapter \(google\/swiftshader\)/);
  srcMatch(m.rendererVerdict(g, { chosen: 'webgpu', adapter: 'mesa/llvmpipe' }), /software adapter/);
});

test('the harness, smoke and perf runners use the shared modes; run-harness maps HARNESS_RENDERER', opts, () => {
  const h = readFileSync(join(ROOT, 'wasm-build', 'mp-harness.mjs'), 'utf8');
  assert.ok(/const glArgs = gpuMode \? gpuMode\.chromeArgs\s*: smokeGl === 'angle-gpu'/.test(h), 'mp-harness picks the flags from the (per-client) mode');
  srcMatch(h, /await checkRenderer\('before the engine'\)/);
  srcMatch(h, /await checkRenderer\('engine up'\)/);
  const s = readFileSync(join(ROOT, 'wasm-build', 'smoke.mjs'), 'utf8');
  srcMatch(s, /webglcontextlost\|context lost\|device lost/);
  const p = readFileSync(join(ROOT, 'wasm-build', 'perf-ab.mjs'), 'utf8');
  srcMatch(p, /GPU_MODE \? GPU_MODE\.chromeArgs : \['--use-gl=angle', '--enable-unsafe-swiftshader'\]/);
  const r = readFileSync(join(ROOT, 'ci', 'jenkins', 'run-harness.sh'), 'utf8');
  srcMatch(r, /HARNESS_RENDERER/);
  const d = readFileSync(join(ROOT, 'wasm-build', 'Dockerfile.harness-peer'), 'utf8');
  srcMatch(d, /ARG WEBGPU=0/);
  srcMatch(d, /mesa-vulkan-drivers/);
  const probe = readFileSync(join(ROOT, 'wasm-build', 'webgpu-probe.mjs'), 'utf8');
  srcMatch(probe, /from '\.\/gpu-modes\.mjs'/, 'the probe launches the modes the harness uses');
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
  srcMatch(v.verdict, /worse in 2/);
  srcMatch(t.formatTable(v), /\| dgpu \/ balmora \| 11 \| 10 \|/);
  srcMatch(t.perfVerdict(t.parseLines(row('a', 'b', 'webgl2', 1, 1, 1) + '\n' + row('a', 'b', 'webgpu', 1, 1, 1)), 0.05).verdict, /no worse on all 1/);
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
  srcMatch(m.rendererVerdict(null, { chosen: 'webgpu', source: 'setting' }), /webgl2: the client chose webgpu \(setting\)/);
  assert.equal(m.rendererTag(null), 'unknown');
  assert.equal(m.rendererTag({ chosen: 'webgl2', reason: 'default' }), 'webgl2');
  assert.equal(m.rendererTag({ chosen: 'webgl2', reason: 'no-navigator-gpu', fellBack: true }), 'webgl2 fallback=no-navigator-gpu');
  assert.equal(m.rendererTag({ chosen: 'webgpu', adapter: 'intel gen-12hp' }), 'webgpu adapter=intel_gen-12hp');

  const h = readFileSync(join(ROOT, 'wasm-build', 'mp-harness.mjs'), 'utf8');
  srcMatch(h, /const smokeGl = smokeGlFor\(process\.env\.SMOKE_GL, opts\.renderer\);\s*const gpuMode = webgpuMode\(smokeGl\);/);
  srcMatch(h, /: smokeGl === 'angle-gpu'/, 'the WebGL2 flags follow the per-client mode');
  srcMatch(h, /if \(!gpuMode && !allowFb && what !== 'engine up'\) return;/, 'a WebGL2 client is read once it is up');
  srcMatch(h, /scenarioRenderers\.add\(tag\)/);
  srcMatch(h, /console\.log\(`PASS \$\{file\} \(\$\{secs\}s\)\$\{rendererNote\(\)\}`\)/, 'the verdict line says what ran');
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
    srcMatch(out, /webgl2: 2 passed, 0 failed, 1 flaky/);
    srcMatch(out, /webgpu: 2 passed, 1 failed, 0 flaky/);
    srcMatch(out, /verdict differs by renderer:\n {4}s11-visual\.mjs: webgl2 PASS, webgpu FAIL\n {4}s172-two\.mjs: webgl2 FLAKY, webgpu PASS/);
    assert.ok(!/s988-vista\.mjs: webgl2/.test(out), 'the same verdict is not listed');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('OT3-256: run-harness takes both, builds the WEBGPU=1 image for either WebGPU run, and can run a prepared image', opts, () => {
  const r = readFileSync(join(ROOT, 'ci', 'jenkins', 'run-harness.sh'), 'utf8');
  srcMatch(r, /case "\$HARNESS_RENDERER" in webgl2\|webgpu\|both\) ;;/);
  srcMatch(r, /\[ "\$HARNESS_RENDERER" != webgl2 \] && WEBGPU_BUILD_ARG="--build-arg WEBGPU=1"/);
  srcMatch(r, /if \[ "\$\{HARNESS_BUILD_IMAGE:-1\}" = 0 \]/);
  assert.ok(!r.includes('openmw-harness-peer:local   -c'), 'every docker run uses $HARNESS_IMAGE');
  srcMatch(r, /grep -E '\^\\\[harness\\\] \.\*: renderer \.\*\\\(engine up\\\)\$'/, 'the run counts what the clients ran');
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
  srcMatch(m.rendererVerdict(g, flagged), /webgpu-gpu: the client is on a software adapter \(intel\/gen-12hp \(Intel\(R\) Arc\(tm\) A750 Graphics \(DG2\)\)\) \[fallback\]/);
  srcMatch(m.rendererVerdict(g, { chosen: 'webgpu', adapter: 'google/', adapterInfo: { vendor: 'google', architecture: '', description: 'SwiftShader Device (Subzero)' } }), /\[swiftshader\]/,
    'old code: the description was not read');
  srcMatch(m.rendererVerdict(g, { ...onArc, software: true, softwareWhy: 'llvmpipe' }), /\[llvmpipe\]/, "the page's own verdict");
  srcMatch(m.rendererVerdict(g, { ...onArc, engineAdapter: { vendor: 'google', architecture: 'swiftshader', description: '', fallback: true } }), /software adapter/,
    "the engine's adapter counts");
  // the page refused it (the new page): a fallback that says so
  srcMatch(m.rendererVerdict(g, { chosen: 'webgl2', fellBack: true, reason: 'software-adapter', adapter: 'google/swiftshader', adapterInfo: { vendor: 'google', architecture: 'swiftshader' } }),
    /webgpu-gpu: the client's WebGPU adapter is a software one \(google\/swiftshader\), so the page fell back to webgl2 \(software-adapter\).*mesa-vulkan-drivers/);
  srcMatch(m.rendererVerdict(g, { chosen: 'webgl2', fellBack: true, reason: 'failed-this-tab:software-adapter' }), /adapter is a software one/);
  // the SwiftShader mode is software on purpose
  assert.equal(m.rendererVerdict(sw, { chosen: 'webgpu', adapter: 'google/swiftshader', software: true, softwareWhy: 'swiftshader' }), null);
  assert.equal(m.rendererVerdict(sw, { chosen: 'webgpu', adapter: 'google/swiftshader', software: true }, { vendor: 'intel' }), null);
  // HARNESS_GPU=intel: an NVIDIA (or any other) adapter is not the Arc
  const nv = { chosen: 'webgpu', adapter: 'nvidia/ampere', adapterInfo: { vendor: 'nvidia', architecture: 'ampere', description: 'NVIDIA GeForce RTX 3070' } };
  srcMatch(m.rendererVerdict(g, nv, { vendor: 'intel' }), /webgpu-gpu: HARNESS_GPU=intel but the client's WebGPU adapter is nvidia\/ampere \(NVIDIA GeForce RTX 3070\), not intel/);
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
  srcMatch(h, /const bad = allowFb \? fallbackVerdict\(allowFb, d\) : rendererVerdict\(gpuMode, d, \{ vendor: fx \? null : requiredVendor\(\) \}\);/);
  srcMatch(h, /adapterInfo: d \? d\.engineAdapter \|\| d\.adapterInfo \|\| null : null/);
  srcMatch(h, /\$\{rendererDetail\(d\)\} \(\$\{what\}\)`\);/);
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

// OT3-2467: s2005 was the only scenario of its run that looked for WebGPU validation errors; s1997,
// s98 and s80 had the same lines in their logs and passed without a word. The count is a note on
// every verdict line, not a verdict.
test('OT3-2467: a verdict line counts each WebGPU client\'s validation errors, the known one apart', opts, async () => {
  const m: Any = await import(MODES);
  const known = '[log] [gpu] error type=2: [Buffer "omw-gpu-time-read"] used in submit while mapped.';
  const other = '[log] [gpu] error type=2: [Invalid BindGroup (unlabeled)] is invalid due to a previous error.';
  const gpu = { asked: 'webgpu', chosen: 'webgpu' };
  const client = (name: string, logs: string[], renderer: Any = gpu) => ({ name, renderer, logs });

  assert.equal(m.gpuErrorNote([]), '');
  assert.equal(m.gpuErrorNote([client('A', ['[log] hello']), client('B', [])]), ' [WebGPU errors: A 0; B 0]', 'zero is said, so silence never reads as clean');
  assert.equal(m.gpuErrorNote([client('A', [known, 'x', known])]), ' [WebGPU errors: A 0 + 2 known (OT3-2457)]');
  assert.equal(m.gpuErrorNote([client('A', [known, other, known, other, other])]),
    ' [WebGPU errors: A 3 + 2 known (OT3-2457), first: [Invalid BindGroup (unlabeled)] is invalid due to a previous error.]',
    'every line is counted, and the text is the first one that is NOT known');
  // Another fault of the same buffer is not the known one.
  assert.match(m.gpuErrorNote([client('A', ['[log] [gpu] error type=2: [Buffer "omw-gpu-time-read"] used in submit while destroyed.'])]), /A 1, first: \[Buffer "omw-gpu-time-read"\] used in submit while destroyed\./);
  // A WebGL2 client has nothing to count; one that fell back after errors, or died before it named a renderer, has.
  assert.equal(m.gpuErrorNote([client('A', [], { asked: 'webgl2', chosen: 'webgl2' })]), '');
  assert.match(m.gpuErrorNote([client('A', [other], { asked: 'webgl2', chosen: 'webgl2' })]), /A 1, first: /);
  assert.match(m.gpuErrorNote([client('A', [other], null)]), /A 1, first: /);
  // One line, and short: the proof scripts cut a verdict line at 400 characters.
  const long = m.gpuErrorNote([client('A', [`[log] [gpu] error type=2: a\nb${'x'.repeat(900)}`])]);
  assert.ok(!long.includes('\n') && long.length < 220, `${long.length} characters`);

  const h = readFileSync(join(ROOT, 'wasm-build', 'mp-harness.mjs'), 'utf8');
  srcMatch(h, /scenarioConsoles\.push\(\{ handle, logs \}\)/, 'every browser is counted from its first line, also one whose boot failed');
  srcMatch(h, /scenarioRenderers\.clear\(\);\s*scenarioConsoles\.length = 0;/, 'a scenario never reports the one before it');
  for (const v of ['FAIL', 'DIAG', 'PASS']) srcMatch(h, new RegExp(`\`${v} \\$\\{file\\} \\(\\$\\{secs\\}s\\)\\$\\{rendererNote\\(\\)\\}`));
  srcMatch(h, /const rendererNote = \(\) =>[\s\S]{0,300}gpuErrorNote\(/);
});

// 2026-12-23: a page a scenario opens as it is (rawPath: single player, the front page) got no ?renderer= and no check: in a WebGPU
// run s300 to s304, s781, s2077 and s2146 played on WebGL2 and their verdict lines did not say so.
const SCEN = join(ROOT, 'wasm-build', 'mp-scenarios');
test('a page of its own comes to WebGPU as a player does, and what it drew with is judged', opts, async () => {
  const m: Any = await import(MODES);
  const { RENDERER_FAMILIES } = await import('../src/config');
  assert.deepEqual([...m.PLAYER_POLICY.webgpuFor].sort(), [...RENDERER_FAMILIES].sort(), 'every browser, as on the live server');
  assert.equal(m.PLAYER_POLICY.webgpu, 'default');
  const g = m.webgpuMode('webgpu-gpu');
  assert.equal(m.comesAsPlayer(g, { rawPath: '/' }), true);
  for (const o of [{}, { rawPath: '/', anyRenderer: true }, { rawPath: '/index.html?nomw&renderer=webgl2' }]) assert.equal(m.comesAsPlayer(g, o), false, JSON.stringify(o));
  assert.equal(m.comesAsPlayer(null, { rawPath: '/' }), false, 'a WebGL2 run leaves the front page as it was');

  const gpu = { chosen: 'webgpu', adapter: 'intel/gen-12hp' }, gl = { chosen: 'webgl2', source: 'default' };
  const run = (o: Any, ...reads: Any[]) => { const said: string[] = [], w = m.drawnWatch({ mode: g, say: (d: Any, n: number) => said.push(`${n} ${d.chosen}`), ...o }); for (const r of reads) w.see(r); return { bad: w.bad(), end: w.end(), said }; };
  assert.deepEqual(run({}, null, { doc: 1, d: gpu }, { doc: 1, d: gpu }, { doc: 2, d: gpu }), { bad: null, end: null, said: ['1 webgpu', '2 webgpu'] });
  srcMatch(run({}, { doc: 1, d: gl }).bad, /^game page 1: webgpu-gpu: the client fell back to webgl2/); // what every one of them did
  srcMatch(run({}, { doc: 1, d: gpu }, { doc: 2, d: gl }).end, /^game page 2: /);
  assert.equal(run({ fallbackOk: true }, { doc: 1, d: gpu }, { doc: 2, d: gl }).end, null, 'the card was taken away on purpose');
  srcMatch(run({ fallbackOk: true }, { doc: 1, d: gl }).end, /^game page 1: /);
  assert.deepEqual(run({ any: true }, { doc: 1, d: gl }), { bad: null, end: null, said: ['1 webgl2'] }, 'it is said all the same');
  srcMatch(run({}).end, /no page of this client ever drew a game/);
  srcMatch(run({ mode: null }, { doc: 1, d: gpu }).end, /chose webgpu .* on a WebGL2 run/);
  assert.equal(run({ mode: null }, { doc: 1, d: gl }).end, null);

  const h = readFileSync(join(ROOT, 'wasm-build', 'mp-harness.mjs'), 'utf8');
  srcMatch(h, /if \(handle\.drawn\?\.bad\(\)\) throw/);
  srcMatch(h, /const why = c\.drawn\.end\(\);\s*if \(why && skipReason === null\) throw/);
  srcMatch(h, /if \(opts\.rawPath !== undefined\) \{\s*handle\.drawn = drawnWatch\(/);
  // Set or cleared at every launch, or a WebGL2 page that loads again after a single player scenario came back on WebGPU.
  srcMatch(h, /\n    const player = comesAsPlayer\(gpuMode, opts\);\n    const r = await fetch\(/);
});

test('every scenario with a page of its own: the renderer is judged, or it is one of the four that draw no game', opts, () => {
  const DRAW_NONE: Record<string, string> = { s432: 'the upload wizard stands before the game', s2147: 'the front page while the server is away',
    s2407: 'the import page, and then a site of its own whose game asks for WebGL2', s2439: 'the sign-in and character screens' };
  const found: string[] = [];
  for (const f of readdirSync(SCEN).filter((x) => /^s\d+-.*\.mjs$/.test(x))) {
    const id = f.slice(0, f.indexOf('-')), src = readFileSync(join(SCEN, f), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    // s2216 takes the card away from an ordinary client on purpose; fallbackOk has no effect without a page of its own.
    if (!/rawPath/.test(src)) { assert.doesNotMatch(src, id === 's2216' ? /anyRenderer/ : /anyRenderer|fallbackOk/, `${id}: only for a page of its own`); continue; }
    found.push(id);
    assert.equal(/anyRenderer/.test(src), id in DRAW_NONE, `${id}: anyRenderer says that no verdict hangs on the renderer: name it here with the reason`);
    // An address that names WebGL2 in a WebGPU run would be a red run for nothing: the client itself has to be a WebGL2 one.
    // Where the renderer is not judged (s2407) no such run turns red.
    if (/renderer=webgl2/.test(src) && !(id in DRAW_NONE)) srcMatch(src, /rawPath: [^\n]*renderer: 'webgl2'/);
    if (/renderer=webgpu/.test(src)) assert.fail(`${id}: a player has no ?renderer=webgpu: leave it to the harness`);
  }
  for (const id of ['s300', 's301', 's302', 's303', 's304', 's432', 's781', 's1020', 's2077', 's2146', 's2147', 's2148']) assert.ok(found.includes(id), id);
});

const pyHere = opts.skip === undefined && existsSync(join(ROOT, 'play', 'server.py')) && spawnSync('python3', ['--version']).status === 0;
test('the play server answers /worlds with the policy when the harness says so, and only then; the page then starts on WebGPU', pyHere ? {} : { skip: 'play/server.py or python3 is not here' }, async () => {
  const m: Any = await import(MODES);
  const port = await new Promise<number>((r) => { const s = createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as AddressInfo).port; s.close(() => r(p)); }); });
  const root = `http://127.0.0.1:${port}`, start = (shaping: string) => spawn('python3', ['server.py'], { cwd: join(ROOT, 'play'), stdio: 'ignore',
    env: { ...process.env, PORT: String(port), OPENMW_OPEN: '0', OPENMW_TEST_SHAPING: shaping, OPENMW_MP_UPSTREAM: '127.0.0.1:1' } });
  const up = async () => { for (let i = 0; i < 50; i++) { if (await fetch(`${root}/launcher.html`).then((r) => r.ok, () => false)) return; await new Promise((r) => setTimeout(r, 200)); } assert.fail('play/server.py did not start'); };
  const set = `${root}/__test/worlds?renderer=${encodeURIComponent(JSON.stringify(m.PLAYER_POLICY))}`;
  let proc = start('1');
  try {
    await up();
    assert.equal((await fetch(`${root}/worlds`)).status, 502, 'no gateway');
    assert.equal((await fetch(set)).status, 200);
    const body = await (await fetch(`${root}/worlds`)).json() as Any;
    assert.deepEqual(body, { worlds: [], renderer: m.PLAYER_POLICY });
    // The page's own rule, on this answer.
    const html = readFileSync(join(ROOT, 'play', 'index.html'), 'utf8');
    const cut = (name: string) => { const i = html.indexOf(`function ${name}(`); assert.ok(i > 0, name); return html.slice(i, html.indexOf('\n }', i) + 3); };
    const ask = new Function(`${cut('omwRendererPolicyNorm')}\n${cut('omwBrowserFamily')}\n${cut('omwRendererRequest')}\nreturn (p, ua) => omwRendererRequest('?nomw', null, p, omwBrowserFamily(ua));`)();
    assert.deepEqual(ask(body.renderer, 'Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/140.0 Chrome/140.0 Safari/537.36'), { want: 'webgpu', source: 'policy' });
    assert.deepEqual(ask(null, 'Chrome/140.0'), { want: 'webgl2', source: 'default' }, 'without an answer: what the harness played until now');
    assert.equal((await fetch(`${set}&fx=${encodeURIComponent('["contact","ssao"]')}`)).status, 200);
    assert.deepEqual(await (await fetch(`${root}/worlds`)).json(), { worlds: [], renderer: m.PLAYER_POLICY, fx: { off: ['contact', 'ssao'] } }, 'and with the effects the live server switches off');
    assert.equal((await fetch(set)).status, 200);
    assert.deepEqual(await (await fetch(`${root}/worlds`)).json(), { worlds: [], renderer: m.PLAYER_POLICY }, 'the next page without them finds none');
    assert.equal((await fetch(`${root}/__test/worlds`)).status, 200);
    assert.equal((await fetch(`${root}/worlds`)).status, 502, 'off again');
    proc.kill('SIGTERM'); await new Promise((r) => proc.once('exit', r));
    proc = start('');
    await up();
    assert.equal((await fetch(set)).status, 404, 'never without the switch of the harness');
    assert.equal((await fetch(`${root}/worlds`)).status, 502);
  } finally { proc.kill('SIGTERM'); }
});

// 2026-12-24: what ships has [fx] off = ["contact", "ssao"], and the harness's pages played with both on: only a gateway's /worlds carries the list.
test('the [fx] off list of the run reaches the page: read as the harness writes a config (the last one wins), and the game page starts with it', opts, async () => {
  const m: Any = await import(MODES);
  const ship = '[limits]\\ncompressMessages = false\\nmaxVisiblePlayers = 30\\n[fx]\\noff = ["contact", "ssao"]';
  assert.deepEqual(m.fxOffOf(ship), ['contact', 'ssao']);
  assert.deepEqual(m.fxOffOf(`${ship}\\n[fx]\\noff=[]`), [], 'a call of its own switches them on again');
  assert.deepEqual(m.fxOffOf('off = ["ssao"]\n[rules]\noff = ["ssao"]'), [], 'another table');
  assert.deepEqual(m.fxOffOf(undefined), []);
  const html = readFileSync(join(ROOT, 'play', 'index.html'), 'utf8');
  assert.match(html, /omwFxOffNorm\(\{ off: \(window\.__omwFxOff \|\| \[\]\)/, 'the settings writer reads window.__omwFxOff, also when /worlds did not answer');
  assert.match(html, /if \(!body \|\| typeof body !== 'object'\) return null;\n\s*window\.__omwFxOff = /, 'a /worlds without an answer leaves the list alone');
});
