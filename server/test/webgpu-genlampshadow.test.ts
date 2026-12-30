// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2576: the WebGPU engine rebuild, step 2: lamp shadows (wasm-build/webgpu/gen/gen_lampshadow.hpp). The choosing, the redrawing and the
// place in the map are tested in test/gen_lampshadow_test.cpp (run by webgpu-logic.test.ts). Here: every shader copy of a bake can take the
// shadow, with lists and with cells, nothing else in it changes, and naga accepts it. Nothing here runs on a graphics card.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const WG = join(import.meta.dirname, '..', '..', 'wasm-build', 'webgpu');
const HEADER = join(WG, 'gen', 'gen_lampshadow.hpp');
const CXX = process.env['CXX'] || 'c++';
const [OUT = join(WG, 'wgsl', 'out'), CORPUS = join(WG, 'wgsl', 'corpus.host.json')] = process.env['OMW_GEN_BAKED']?.split(':') ?? [];
const baked = !existsSync(HEADER) ? { skip: 'wasm-build/ is not part of the server image' }
  : spawnSync(CXX, ['--version']).status !== 0 ? { skip: `no host C++ compiler (${CXX})` }
  : existsSync(OUT) && existsSync(CORPUS) ? {} : { skip: 'no baked modules here (OMW_GEN_BAKED)' };

test('every shader copy of a bake can take the shadow of its lamps, and nothing else in it changes', baked, async (t) => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const g: any = await import(join(WG, 'gen', 'gen-wgsl.mjs')), { findTools, withInvariantPosition }: any = await import(join(WG, 'wgsl-bake.mjs'));
  const read = (f: string) => { // as in webgpu-genlamps.test.ts
    const s = readFileSync(join(OUT, f), 'utf8');
    return f.endsWith('.vert.wgsl') && !s.includes('@invariant') ? withInvariantPosition(s) : s;
  };
  const r = g.genAll(JSON.parse(readFileSync(CORPUS, 'utf8')), read);
  const dir = tmpDir('omw-genlampshadow-'), { naga } = findTools();
  const text = /kLampShadowWgsl = R"\(([\s\S]*?)\)";/.exec(readFileSync(HEADER, 'utf8'))![1]!;
  try {
    const exe = join(dir, 'shadow'), a = join(dir, 'a.wgsl'), b = join(dir, 'b');
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-o', exe, join(WG, 'test', 'gen_lampshadow_test.cpp')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 3000));
    let withLamps = 0;
    for (const [id, m] of r.modules as Map<string, { wgsl: string }>) {
      writeFileSync(a, m.wgsl);
      const x = spawnSync(exe, ['wgsl', a, b], { encoding: 'utf8' });
      assert.equal(x.status, 0, `${id}: ${x.stdout}${x.stderr}`);
      const list = readFileSync(`${b}.list.wgsl`, 'utf8');
      if (!m.wgsl.includes('gen_groupLights')) { assert.equal(list, m.wgsl); continue; }
      withLamps++;
      const back = list.replace(`var<private> gen_lamp: u32;\n${text}`, '').replace(/return gen_lampShadow\(\(\*\w+\)\);/, 'return 1f;')
        .replace('gen_lamp = (pair >> ((u32(i) & 1u) * 16u)) & 0xffffu;\nreturn gen_lamp;', 'return (pair >> ((u32(i) & 1u) * 16u)) & 0xffffu;');
      assert.ok(back === m.wgsl, `${id}: something else changed`);
      for (const kind of naga ? ['list', 'cell'] : []) {
        const v = spawnSync(naga, [`${b}.${kind}.wgsl`], { encoding: 'utf8' });
        assert.equal(v.status, 0, `${id} (${kind}): naga refuses it: ${v.stderr.slice(0, 1500)}`);
      }
    }
    assert.ok(withLamps >= 20, `${withLamps} modules with lamps`);
    t.diagnostic(`${withLamps} modules with lamps, ${naga ? 'all accepted by naga' : 'naga is not here'}`);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

const GLUE = join(WG, 'osg', 'gen_glue.cpp');
test('without ?wglampshadow= there are no maps, no bind group 3 and no question about them', existsSync(GLUE) ? {} : { skip: 'wasm-build/ is not part of the server image' }, () => {
  const glue = readFileSync(GLUE, 'utf8');
  assert.ok(glue.includes('/[?&]wglampshadow=([24])(&|#|$)/.exec('));
  assert.match(glue, /if \(mShadowLamps\)\n\s+\{\n\s+mShadows\.emplace\(\*scene, mShadowLamps\);\n\s+lamps\.shadows = /);
  assert.equal(glue.split('mShadows.emplace(').length, 2);
  const lines = glue.split('\n'); // each use stands behind the question whether it is there
  lines.forEach((line, i) => {
    if (line.includes('mShadows->')) assert.match(lines.slice(Math.max(0, i - 12), i + 1).join('\n'), /if \(mShadows\)|if \(mShadows &&|mShadows \?|mShadows\.emplace/, `gen_glue.cpp:${i + 1}`);
  });
  // drawn between two frames: after an open one was refused, and after the world's changes
  const refused = glue.indexOf('return no("a frame is still open")'), changes = glue.indexOf('hand(frame.changes);'), drawn = glue.indexOf('mShadows->draw(');
  assert.ok(refused > 0 && changes > refused && drawn > changes);
});

const WEBGPU_H = process.env['OMW_WEBGPU_INCLUDE'] ?? ''; // comes with the toolchain's emdawnwebgpu port, not in the repository
test('the maps against a played card: drawn when something changed and only then (gen_lampshadow_mock.cpp)', {
  skip: !existsSync(HEADER) ? 'wasm-build/ is not part of the server image' : spawnSync(CXX, ['--version']).status !== 0 ? `no host C++ compiler (${CXX})`
    : !WEBGPU_H || !existsSync(join(WEBGPU_H, 'webgpu', 'webgpu.h')) ? 'no webgpu.h here (OMW_WEBGPU_INCLUDE)' : false,
}, () => {
  const dir = tmpDir('omw-genlampshadow-');
  try {
    const exe = join(dir, 'maps');
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-fsanitize=address,undefined', '-I', WEBGPU_H, '-o', exe, join(WG, 'test', 'gen_lampshadow_mock.cpp')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
    const r = spawnSync(exe, { encoding: 'utf8', timeout: 60_000 });
    assert.equal(r.status, 0, `${r.stdout.slice(0, 1500)}${r.stderr.slice(0, 2500)}`);
    assert.match(r.stdout, /^\d+ checks, 0 failed$/m);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
