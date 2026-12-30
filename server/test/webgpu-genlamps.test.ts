// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2591: the WebGPU engine rebuild, step 2: many lamps a view, looked up by cell (wasm-build/webgpu/gen/gen_lights_cluster.hpp).
// That the light is today's to the last bit is shown in test/gen_lights_cluster_test.cpp (run by webgpu-logic.test.ts) with a C++ twin of
// the shader. Shown here: the shader's own text finds the same lamps as the twin, and every shader copy of a bake can be rewritten.
//   - with wasm-build/ and a host compiler; the copies with a baked folder (as webgpu-genmaterial.test.ts), naga if it is there.
// Nothing here runs on a graphics card.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const WG = join(import.meta.dirname, '..', '..', 'wasm-build', 'webgpu');
const HEADER = join(WG, 'gen', 'gen_lights_cluster.hpp');
const CXX = process.env['CXX'] || 'c++';
const cxx = !existsSync(HEADER) ? { skip: 'wasm-build/ is not part of the server image' }
  : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };
const [OUT = join(WG, 'wgsl', 'out'), CORPUS = join(WG, 'wgsl', 'corpus.host.json')] = process.env['OMW_GEN_BAKED']?.split(':') ?? [];
const baked = 'skip' in cxx || (existsSync(OUT) && existsSync(CORPUS)) ? cxx : { skip: 'no baked modules here (OMW_GEN_BAKED)' };

function build(dir: string): string {
  const exe = join(dir, 'lamps');
  const r = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-o', exe, join(WG, 'test', 'gen_lights_cluster_test.cpp')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr.slice(0, 3000));
  return exe;
}

// The two functions of the shader as JavaScript. Only what stands in them is known; anything else is a syntax error or a wrong answer.
function shaderAsJs(): (cells: Record<string, unknown>, record: Record<string, unknown>, p: number[]) => number[] {
  const text = /kLampCellsWgsl = R"\(([\s\S]*?)\)";/.exec(readFileSync(HEADER, 'utf8'))![1]!;
  const fns = text.slice(text.indexOf('fn gen_lampsBegin'))
    .replace(/fn (\w+)\((?:(\w+): vec3<f32>)?\)(?: -> i32)? \{/g, 'function $1($2) {')
    .replace(/\blet\b/g, 'const').replace(/\bloop \{/g, 'for (;;) {').replace(/>>/g, '>>>').replaceAll('gen_groupLights[gen_group]', 'record')
    .replace(/\b(0x[0-9a-f]+|\d+(?:\.\d+)?)[uif]\b/g, (all, n: string) => (n.startsWith('0x') && all.endsWith('f') ? all : n));
  return new Function('gen_cells', 'record', 'at_', `
    const f = Math.fround, u32 = (v) => Math.trunc(v) >>> 0, f32 = f, clamp = (v, a, b) => Math.min(Math.max(f(v), a), b), log2 = (v) => f(Math.log2(v)), max = Math.max;
    let gen_byCell, gen_lampAt, gen_lampEnd, gen_lampsSeen, gen_lamp;
    ${fns}
    const p = { x: at_[0], y: at_[1], z: at_[2] }, out = [];
    gen_lampsBegin(p);
    for (let i = 0; i < gen_nextLamp(); ++i) out.push(gen_lamp);
    return out;`) as ReturnType<typeof shaderAsJs>;
}

test('the shader finds the lamps that the C++ side put into the cell', cxx, () => {
  const dir = tmpDir('omw-genlamps-');
  try {
    const r = spawnSync(build(dir), ['dump'], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(r.status, 0, r.stderr.slice(0, 2000));
    const lines = r.stdout.trim().split('\n'), run = shaderAsJs();
    const words = new Uint32Array(lines[0]!.split(' ').slice(1).map(Number)), floats = new Float32Array(words.buffer);
    const vec = (from: ArrayLike<number>, i: number) => ({ x: from[i], y: from[i + 1], z: from[i + 2], w: from[i + 3] });
    const cells = { grid: vec(words, 0), place: vec(floats, 4), slice: vec(floats, 8), words: words.subarray(16) };
    const [list, mask] = [lines[1]!, lines[2]!].map((l) => {
      const n = l.split(' ').slice(1).map(Number);
      return { count: n[0]!, pairs: new Uint32Array(n.slice(1)) };
    });
    assert.ok(list!.count > 4 && mask!.count === list!.count + 2 ** 31);
    let points = 0, lamps = 0;
    for (const l of lines.slice(3)) {
      const [at, named] = l.slice(6).split(':').map((s) => s.trim().split(' ').filter(Boolean).map(Number));
      assert.deepEqual(run(cells, mask!, at!), named, l);
      points++; lamps += named!.length;
    }
    assert.ok(points === 400 && lamps > 200, `${points} points, ${lamps} lamps`);
    // A group with few lamps keeps its list, and gets it in its order.
    const own = Array.from({ length: list!.count }, (_, i) => (list!.pairs[i >> 1]! >>> (i & 1 ? 16 : 0)) & 0xffff);
    assert.deepEqual(run(cells, list!, [0, 0, -300]), own);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('every shader copy of a bake can take its lamps by cell, and nothing else in it changes', baked, async (t) => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const g: any = await import(join(WG, 'gen', 'gen-wgsl.mjs')), { findTools, withInvariantPosition }: any = await import(join(WG, 'wgsl-bake.mjs'));
  const read = (f: string) => { // a bake from before OT3-2593 has no marks yet, and genModule wants them; the lamps have nothing to do with it
    const s = readFileSync(join(OUT, f), 'utf8');
    return f.endsWith('.vert.wgsl') && !s.includes('@invariant') ? withInvariantPosition(s) : s;
  };
  const r = g.genAll(JSON.parse(readFileSync(CORPUS, 'utf8')), read);
  const dir = tmpDir('omw-genlamps-'), { naga } = findTools();
  const text = /kLampCellsWgsl = R"\(([\s\S]*?)\)";/.exec(readFileSync(HEADER, 'utf8'))![1]!;
  try {
    const exe = build(dir), a = join(dir, 'a.wgsl'), b = join(dir, 'b.wgsl');
    let withLamps = 0;
    for (const [id, m] of r.modules as Map<string, { wgsl: string }>) {
      writeFileSync(a, m.wgsl);
      const x = spawnSync(exe, ['wgsl', a, b], { encoding: 'utf8' });
      assert.equal(x.status, 0, `${id}: ${x.stderr}`);
      const now = readFileSync(b, 'utf8');
      if (!m.wgsl.includes('gen_groupLights')) { assert.equal(now, m.wgsl); continue; }
      assert.ok(id.endsWith('.frag'), `${id}: lamps in the vertex stage would read a mask as a list`);
      withLamps++;
      const back = now.replace(text, '').replace('return gen_lamp;', 'let pair = gen_groupLights[gen_group].pairs[u32(i) >> 1u];\nreturn (pair >> ((u32(i) & 1u) * 16u)) & 0xffffu;')
        .replace('gen_nextLamp()', 'i32(gen_groupLights[gen_group].count)').replace('gen_lampsBegin(passViewPos);\n', '');
      assert.ok(back === m.wgsl, `${id}: something else changed`);
      if (naga) {
        const v = spawnSync(naga, [b], { encoding: 'utf8' });
        assert.equal(v.status, 0, `${id}: naga refuses it: ${v.stderr.slice(0, 1500)}`);
      }
    }
    assert.ok(withLamps >= 20, `${withLamps} modules with lamps`);
    t.diagnostic(`${withLamps} modules with lamps, ${naga ? 'all accepted by naga' : 'naga is not here'}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const GLUE = join(WG, 'osg', 'gen_glue.cpp');
test('without ?wglamps= the lists go to the card as world made them, and nobody makes a cell', existsSync(GLUE) ? {} : { skip: 'wasm-build/ is not part of the server image' }, () => {
  const glue = readFileSync(GLUE, 'utf8');
  assert.ok(glue.includes('/[?&]wglamps=(cell|all)(&|#|$)/.exec('));
  assert.match(glue, /if \(lamps != LampMode::Lists\)\n\s+mMany\.emplace\(lamps\);/);
  assert.equal(glue.split('mMany.emplace(').length, 2);
  assert.match(glue, /else\n\s+mWorld\.lights\(mLights\.reach\(\), mLists\);/);
  assert.ok(glue.includes('lamps.cells = mMany.has_value();'), 'records and shaders change together or not at all');
  const lines = glue.split('\n'); // each use stands behind the question whether it is there
  lines.forEach((line, i) => {
    if (line.includes('mMany->')) assert.match(lines.slice(Math.max(0, i - 10), i + 1).join('\n'), /if \(mMany\)|if \(mMany &&/, `gen_glue.cpp:${i + 1}`);
  });
});
