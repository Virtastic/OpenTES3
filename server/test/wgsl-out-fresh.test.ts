// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1500: wasm-build/webgpu/wgsl/out is gitignored and every engine bake ships it as it is
// (link-openmw.sh, OMW_WEBGPU=1). It must not predate the shaders it was baked from, and it must
// not hold the modules FXC rejects (OT3-1498).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const OUT = join(ROOT, 'wasm-build', 'webgpu', 'wgsl', 'out');
const MANIFEST = join(OUT, 'manifest.json');
const opts = existsSync(MANIFEST) ? {} : { skip: 'no local WGSL bake (wasm-build/webgpu/wgsl/out)' };
const FXC_REJECTED = ['a9de44123e3cb1ff', '6054c91f3902cb9e', '2100c3a104479851'];

test('the baked WGSL holds no FXC-rejected module', opts, () => {
  const hits = readdirSync(OUT).filter((f) => FXC_REJECTED.some((h) => f.startsWith(h + '.')));
  assert.deepEqual(hits, [], 'stale wgsl/out: rerun permutations.mjs and wgsl-bake.mjs');
});

test('the baked WGSL is newer than the last shader commit', opts, (t) => {
  let last;
  try {
    last = Number(execFileSync('git', ['-C', ROOT, 'log', '-1', '--format=%ct', '--',
      'fsroot/resources/shaders', 'fsroot/resources/vfs/shaders'], { encoding: 'utf8' }).trim());
  } catch { return t.skip('no git history'); }
  const baked = Math.floor(statSync(MANIFEST).mtimeMs / 1000);
  assert.ok(baked >= last, `wgsl/out baked ${new Date(baked * 1000).toISOString()} predates the shader commit ${new Date(last * 1000).toISOString()}`);
});
