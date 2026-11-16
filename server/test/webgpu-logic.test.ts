// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-251..254 (WG9-WG12): the pure logic of the WebGPU helpers (wasm-build/webgpu/wg_*.hpp) is
// plain C++17 without webgpu.h, so every wasm-build/webgpu/test/*_test.cpp is compiled with the
// host c++ and run here. The WebGPU glue (wg_*.cpp) is checked only by an OMW_WEBGPU=1 bake.
// Skips when wasm-build/ is absent (the server image) or no host compiler is installed.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'webgpu');
const TESTS = join(DIR, 'test');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const opts = !existsSync(TESTS)
  ? { skip: 'wasm-build/ is not part of the server image' }
  : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};
const files = existsSync(TESTS) ? readdirSync(TESTS).filter((f) => f.endsWith('_test.cpp')).sort() : [];

for (const file of files) {
  test(`wasm-build/webgpu/test/${file} compiles and passes on the host`, opts, () => {
    const out = mkdtempSync(join(tmpdir(), 'omw-wg-'));
    try {
      const exe = join(out, file.replace(/\.cpp$/, ''));
      const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-o', exe, join(TESTS, file)], { encoding: 'utf8' });
      assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
      const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
      assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}${(run.stderr || '').slice(-1000)}`);
      assert.match(run.stdout, /\d+ checks, 0 failed/);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
}

const SHADOW = join(ROOT, 'openmw', 'components', 'sceneutil', 'mwshadowtechnique.cpp');
test('WG9: wg_shadows.hpp mirrors the web stabilisation still in mwshadowtechnique.cpp', existsSync(SHADOW) ? opts : { skip: 'openmw/ is not present' }, () => {
  const src = readFileSync(SHADOW, 'utf8');
  const hpp = readFileSync(join(DIR, 'wg_shadows.hpp'), 'utf8');
  // Each line below is in both: if mwshadowtechnique.cpp changes its stabilisation, wg_shadows.hpp
  // (and its host test) must follow, and the reverse.
  const both = [
    'double ciLog = n * pow(f / n, i / m);',
    'double ciUniform = n + (f - n) * i / m;',
    'if (std::abs(positionedLight.lightDir * worldUp) > 0.99) // light ~parallel to up (noon sun)',
    'half = std::pow(2.0, std::ceil(std::log2(half)));',
    'if (mapRes < 1.0) mapRes = 1024.0;',
    'cx = std::floor(cx / texelSize) * texelSize;',
    'cx = std::floor(cx / texel) * texel;',
    'static std::map<const osg::Camera*, double> sStableBaseHalf;',
    'static std::map<const osg::Camera*, double> sStableCropHalf;',
    '_texture->setInternalFormat(GL_DEPTH_COMPONENT24);',
  ];
  for (const line of both) assert.ok(src.includes(line), `mwshadowtechnique.cpp lost: ${line}`);
  assert.match(hpp, /ratio \* ciLog \+ \(1\.0 - ratio\) \* ciUniform \+ bias/);
  assert.match(hpp, /if \(std::abs\(dot\(lightDir, worldUp\)\) > 0\.99\)/);
  assert.match(hpp, /return std::pow\(2\.0, std::ceil\(std::log2\(half\)\)\);/);
  assert.match(hpp, /mapRes = 1024\.0;/);
  assert.match(hpp, /std::floor\(c \/ texel\) \* texel/);
  assert.match(hpp, /case GL_DEPTH_COMPONENT24:/);
  // The stabilisation stays renderer-independent: no WebGPU guard around it in the engine.
  assert.doesNotMatch(src, /OMW_WEBGPU/);
});
