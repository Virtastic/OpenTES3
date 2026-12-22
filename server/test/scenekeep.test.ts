// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1321: a WebGPU draw kept from the frame before is refused for what it names and for nothing else, and the
// picture is the one of drawing everything in full. The real scene (wgpu_scene.cpp) built for the host
// (tools/scene-keep), against stubs that hash what each draw binds. Needs g++ and emdawnwebgpu's webgpu.h
// (OMW_WEBGPU_INCLUDE); skips without them. Counts only, no times.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';

const TOOL = join(import.meta.dirname, '..', '..', 'wasm-build', 'webgpu', 'tools', 'scene-keep');
const INC = process.env.OMW_WEBGPU_INCLUDE || join(homedir(), 'opentes3-work', 'syn-inc', 'webgpu-include');
const skip = !existsSync(join(TOOL, 'build.sh')) ? 'wasm-build/ is not part of the server image'
  : !existsSync(join(INC, 'webgpu', 'webgpu.h')) ? 'no webgpu.h (OMW_WEBGPU_INCLUDE)'
    : spawnSync('g++', ['--version']).status !== 0 ? 'no g++' : false;

type Frame = { what: string; kept: number; draws: number; picture: string };
function run(dir: string, mode: string): Frame[] {
  const out = execFileSync('./scene_keep', [mode, 'wgsl'], { cwd: dir, encoding: 'utf8' });
  return [...out.matchAll(/^frame \d+ (\S+) kept=(\d+)\/(\d+) picture=(\w+)$/gm)]
    .map((m) => ({ what: m[1]!, kept: Number(m[2]), draws: Number(m[3]), picture: m[4]! }));
}

test('finding 1321: a mesh or texture streamed in or out refuses no draw that does not name it', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'omw-scenekeep-'));
  try {
    execFileSync('bash', [join(TOOL, 'build.sh'), INC, dir], { stdio: 'pipe' });
    const full = run(dir, 'full'), names = run(dir, 'names'), epochs = run(dir, 'epochs');
    assert.equal(full.length, 14);
    const pictures = (f: Frame[]) => f.map((x) => x.picture).join(' ');
    assert.equal(pictures(names), pictures(full), 'the picture of drawing everything in full');
    assert.equal(pictures(epochs), pictures(full), '?wgkeepnames=0 as well');
    // the hash sees what is swapped, or the two lines above say nothing
    assert.equal(new Set(full.map((x) => x.picture)).size, 4);
    const at = (f: Frame[], what: string) => f.find((x) => x.what === what)!;
    for (const what of ['another-mesh-and-its-texture-come', 'that-mesh-is-freed', 'its-texture-is-freed']) {
      assert.equal(at(names, what).kept, 120, what); // all that were there before
      assert.equal(at(epochs, what).kept, 0, `${what}, as it was`);
    }
    assert.equal(at(names, 'a-shown-texture-is-replaced').kept, 110); // its ten meshes are drawn in full
    assert.equal(at(names, 'a-shown-mesh-is-replaced').kept, 119);
    assert.equal(at(names, 'the-samplers-change').kept, 0);
    assert.ok(names.filter((x) => x.what === 'still').slice(1).every((x) => x.kept === x.draws));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
