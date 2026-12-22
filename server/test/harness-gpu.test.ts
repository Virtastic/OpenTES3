// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-639: ci/jenkins/run-harness.sh's GPU decision. HARNESS_GPU defaults to auto: the nvidia
// runtime when Docker has it, else the box's DRI render node through Mesa (the laptop's Arc A750:
// --device /dev/dri, the render and video groups, SMOKE_GL=angle-gpu), else software GL. An
// explicit intel/nvidia the box cannot honour stops the run. The block is cut out of the script
// and run with bash against a fake `docker` and a fake render node, so the test needs no docker.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT = join(import.meta.dirname, '..', '..', 'ci', 'jenkins', 'run-harness.sh');
const opts = existsSync(SCRIPT) ? {} : { skip: 'ci/ is not part of the server image' };

function block(): string {
  const text = readFileSync(SCRIPT, 'utf8');
  const start = text.indexOf('HARNESS_GPU="${HARNESS_GPU:-auto}"');
  const end = text.indexOf('# PARALLEL LANES', start);
  assert.ok(start >= 0 && end > start, 'run-harness.sh has the GPU decision block');
  return `${text.slice(start, end)}\nprintf 'ARGS=%s' "$GPU_ARGS"\n`;
}

function run(o: { gpu?: string; nvidia?: boolean; node?: boolean; renderer?: 'webgl2' | 'webgpu' }): { ok: boolean; out: string } {
  const dir = tmpDir('omw-harness-gpu-');
  try {
    const bin = join(dir, 'bin');
    mkdirSync(bin);
    const info = o.nvidia ? ' Runtimes: io.containerd.runc.v2 nvidia runc' : ' Runtimes: io.containerd.runc.v2 runc';
    writeFileSync(join(bin, 'docker'), `#!/bin/sh\necho '${info}'\n`);
    chmodSync(join(bin, 'docker'), 0o755);
    mkdirSync(join(dir, 'dri'));
    if (o.node) writeFileSync(join(dir, 'dri', 'renderD128'), '');
    const env: Record<string, string> = {
      PATH: `${bin}:${process.env.PATH ?? '/usr/bin:/bin'}`,
      HOST_SRC: '/src',
      HARNESS_DRI_NODE: join(dir, 'dri', 'renderD128'),
      HARNESS_RENDERER: o.renderer ?? 'webgl2',
      HARNESS_BROWSER: 'chrome', // set far above the block (OT3-2566)
    };
    if (o.gpu !== undefined) env.HARNESS_GPU = o.gpu;
    try {
      const out = execFileSync('bash', ['-euo', 'pipefail', '-c', block()], { cwd: dir, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
      return { ok: true, out: (out.split('ARGS=')[1] ?? '').replaceAll(dir, '<dir>') };
    } catch {
      return { ok: false, out: '' };
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function gids(): string {
  let s = '';
  for (const g of ['render', 'video']) {
    try {
      const gid = execFileSync('getent', ['group', g], { encoding: 'utf8' }).split(':')[2];
      if (gid) s += ` --group-add ${gid}`;
    } catch { /* group absent on this box */ }
  }
  return s;
}

test('auto picks the DRI node through Mesa when there is no nvidia runtime', opts, () => {
  const want = `--device <dir>/dri${gids()} -e SMOKE_GL=angle-gpu`;
  assert.deepEqual(run({ node: true }), { ok: true, out: want });
  assert.deepEqual(run({ gpu: 'auto', node: true }), { ok: true, out: want });
  assert.deepEqual(run({ gpu: '1', node: true }), { ok: true, out: want });
  // OT3-960: an explicit intel also names the vendor every WebGPU client must be on.
  assert.deepEqual(run({ gpu: 'intel', node: true }), { ok: true, out: `${want} -e HARNESS_GPU_VENDOR=intel` });
  assert.deepEqual(run({ gpu: 'intel', node: true, nvidia: true }), { ok: true, out: `${want} -e HARNESS_GPU_VENDOR=intel` });
  assert.ok(!want.includes('__EGL_VENDOR'), 'glvnd picks Mesa with no vendor override');
});

test('nvidia wins auto when Docker has the runtime', opts, () => {
  const r = run({ node: true, nvidia: true });
  assert.ok(r.ok);
  srcMatch(r.out, /^--gpus all .*__EGL_VENDOR_LIBRARY_FILENAMES=\/nvjson\/10_nvidia\.json -e SMOKE_GL=angle-gpu$/);
});

test('software GL with no GPU, or when turned off', opts, () => {
  assert.deepEqual(run({}), { ok: true, out: '' });
  assert.deepEqual(run({ gpu: '0', node: true }), { ok: true, out: '' });
  assert.deepEqual(run({ gpu: 'off', node: true, nvidia: true }), { ok: true, out: '' });
});

test('an explicit GPU the box cannot honour stops the run', opts, () => {
  assert.equal(run({ gpu: 'intel' }).ok, false);
  assert.equal(run({ gpu: 'nvidia', node: true }).ok, false);
});

const smokeGl = (out: string) => [...out.matchAll(/-e SMOKE_GL=(\S+)/g)].map((m) => m[1]);

test('OT3-256: HARNESS_RENDERER=webgpu runs webgpu-gpu on the DRI node (the Arc), the GPU device still passed', opts, () => {
  const want = `--device <dir>/dri${gids()} -e SMOKE_GL=webgpu-gpu`;
  assert.deepEqual(run({ node: true, renderer: 'webgpu' }), { ok: true, out: want });
  assert.deepEqual(run({ gpu: 'intel', node: true, renderer: 'webgpu' }), { ok: true, out: `${want} -e HARNESS_GPU_VENDOR=intel` });
  assert.deepEqual(run({ gpu: 'intel', node: true, nvidia: true, renderer: 'webgpu' }), { ok: true, out: `${want} -e HARNESS_GPU_VENDOR=intel` });
  srcMatch(run({ gpu: 'nvidia', node: true, nvidia: true, renderer: 'webgpu' }).out, / -e SMOKE_GL=webgpu-gpu -e HARNESS_GPU_VENDOR=nvidia$/);
});

test('OT3-256: webgpu-gpu with the nvidia runtime, webgpu-swiftshader only without any GPU', opts, () => {
  const nv = run({ node: true, nvidia: true, renderer: 'webgpu' });
  assert.ok(nv.ok);
  srcMatch(nv.out, /^--gpus all .* -e SMOKE_GL=webgpu-gpu$/);
  assert.deepEqual(run({ renderer: 'webgpu' }), { ok: true, out: '-e SMOKE_GL=webgpu-swiftshader' });
  assert.deepEqual(run({ gpu: '0', node: true, nvidia: true, renderer: 'webgpu' }), { ok: true, out: '-e SMOKE_GL=webgpu-swiftshader' });
  assert.equal(run({ gpu: 'intel', renderer: 'webgpu' }).ok, false, 'an explicit GPU it cannot honour still stops the run');
});

test('OT3-256: exactly one SMOKE_GL per container, whatever the GPU and renderer', opts, () => {
  for (const renderer of ['webgl2', 'webgpu'] as const) {
    for (const c of [{ node: true }, { node: true, nvidia: true }, {}, { gpu: 'off', node: true }]) {
      const r = run({ ...c, renderer });
      assert.ok(r.ok);
      const n = smokeGl(r.out);
      assert.ok(n.length <= 1, `${renderer} ${JSON.stringify(c)}: ${r.out}`);
      if (renderer === 'webgpu') assert.equal(n.length, 1, `${JSON.stringify(c)}: a WebGPU run always names its mode`);
    }
  }
});
