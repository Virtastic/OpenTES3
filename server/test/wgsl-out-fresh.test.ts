// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1500: wasm-build/webgpu/wgsl/out is gitignored and every engine bake ships it as it is
// (link-openmw.sh, OMW_WEBGPU=1). It must not predate the shaders it was baked from nor the scripts that
// baked it, and it must not hold the modules FXC rejects (OT3-1498). OT3-2593: every vertex module of it marks
// its position @invariant, or the ground's later layers can miss the depth of the first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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

test('the baked WGSL is newer than the last commit of the shaders and of the bake\'s own scripts', opts, (t) => {
  let last;
  try {
    last = Number(execFileSync('git', ['-C', ROOT, 'log', '-1', '--format=%ct', '--',
      'fsroot/resources/shaders', 'fsroot/resources/vfs/shaders',
      'wasm-build/webgpu/permutations.mjs', 'wasm-build/webgpu/wgsl-bake.mjs', 'wasm-build/webgpu/wgsl-prep.mjs'], { encoding: 'utf8' }).trim());
  } catch { return t.skip('no git history'); }
  const baked = Math.floor(statSync(MANIFEST).mtimeMs / 1000);
  assert.ok(baked >= last, `wgsl/out baked ${new Date(baked * 1000).toISOString()} predates the commit of ${new Date(last * 1000).toISOString()}`);
});

/** The vertex modules of a bake (both kinds: X.vert.wgsl, X.vert.clip.wgsl) without exactly one marked position. */
function unmarked(dir: string): string[] {
  return readdirSync(dir).filter((f) => /\.vert(\.clip)?\.wgsl$/.test(f)
    && readFileSync(join(dir, f), 'utf8').split('@invariant @builtin(position)').length !== 2);
}

test('OT3-2593: every baked vertex module marks its position @invariant', opts, () => {
  const bad = unmarked(OUT);
  assert.equal(bad.length, 0, `${bad.length} without the mark (bake again: wgsl-bake.mjs), such as ${bad.slice(0, 3).join(', ')}`);
});

test('OT3-2593: the check above sees a module without the mark, with two, and of either kind', () => {
  const dir = mkdtempSync(join(tmpdir(), 'wgsl-out-'));
  try {
    const mark = '@invariant @builtin(position) a: vec4<f32>,\n';
    const files = { 'a.vert.wgsl': mark, 'b.vert.clip.wgsl': mark, 'c.vert.wgsl': '@builtin(position) a: vec4<f32>,\n',
      'd.vert.clip.wgsl': '', 'e.vert.wgsl': mark + mark, 'f.frag.wgsl': '', 'c.vert.wgsl.reflect': '' };
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    assert.deepEqual(unmarked(dir).sort(), ['c.vert.wgsl', 'd.vert.clip.wgsl', 'e.vert.wgsl']);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
