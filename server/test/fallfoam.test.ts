// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1257 (WF3), ?fallfoam=1: a waterfall ended at the water without a mark; now the water churns white there. Checks: where the
// feet of the falls are and which of them count (mwrender/fallfoot.hpp, compiled here), the froth of lib/water/fallfoam.glsl run on
// the host, that the engine hears of every fall that comes and goes, and that there is no define.
// The page's part: outdoorlooks.test.ts. How it looks: s2009, look fallfoam.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { bootPage } from './outdoorpage';
import { glslCut, hasGpp, runGlsl } from './glslhost';
import { srcMatch, srcNoMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..'), MW = ['openmw', 'apps', 'openmw', 'mwrender'] as const;
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
const TREES = [['openmw', 'files', 'shaders'], ['fsroot', 'resources', 'shaders']] as const;
const opts = existsSync(join(ROOT, 'openmw', 'files', 'shaders')) ? {} : { skip: 'openmw/ is not part of the server image' };
const gpp = hasGpp ? opts : { skip: 'no g++' };
const page = existsSync(join(ROOT, 'play', 'index.html')) && existsSync(join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs')) ? opts : { skip: 'play/ and wasm-build/ are not part of the server image' };

test('the feet: a fall of Vivec lands in the canal before its wall; which falls count, and how much', gpp, () => {
  const dir = tmpDir('fallfoot-'), file = join(dir, 't.cpp'), exe = join(dir, 't');
  writeFileSync(file, `#include "${join(ROOT, ...MW, 'fallfoot.hpp')}"
#include <cstdio>
using namespace MWRender::FallFoot;
int main() {
  for (const char* n : { "meshes/x/ex_vivec_waterfall_01.nif", "ex_vivec_waterfall_05.nif", "meshes/i/in_om_waterfall_small.nif", "meshes/x/ex_waterfall_mist_01.nif", "meshes/x/xex_vivec_waterfall_01.nif", "" }) std::printf("%d ", find(n) != nullptr);
  const Foot& one = *find("ex_vivec_waterfall_01.nif");
  for (float turn : { 0.f, 1.5708f, 3.1416f, 4.7124f }) { const Fall f = place(one, 1000, 2000, 112, turn, 1); std::printf("\\n%.1f %.1f %.1f %.1f", f.mX, f.mY, f.mZ, f.mHalf); }
  const Fall small = place(one, 0, 0, 0, 0, 0.5f); std::printf("\\n%.1f %.1f %.1f %.1f\\n", small.mX, small.mY, small.mZ, small.mHalf);
  auto run = [](auto falls, float eye) { Nearest<2> n(eye, 0, 0, 1000, 2000); for (const Fall& f : falls) n.add(f); const size_t c = n.finish(); for (size_t i = 0; i < c; ++i) std::printf("%.0f:%.2f ", n.at(i).mFall.mX, n.at(i).mShare); std::printf("\\n"); };
  using L = std::initializer_list<Fall>;
  run(L{ { 900, 0, 0, 72 }, { 300, 0, 30, 72 }, { 100, 0, 41, 72 }, { 50, 0, -300, 72 } }, 0); // two over and under the water
  run(L{ { 1500, 0, 0, 72 }, { 2000, 0, 0, 72 } }, 0);
  run(L{ { 800, 0, 0, 72 }, { 500, 0, 0, 72 }, { 600, 0, 0, 72 }, { 550, 0, 0, 72 } }, 0); // the third is 50 behind the second
  run(L{}, 0);
  // on a walk along a row of falls nothing jumps: the share of each, step by step
  float worst = 0; float last[12] = {};
  for (float eye = 0; eye < 6000; eye += 5) { Foams n(eye, 0, 0, sFoamFrom, sFoamTo); for (int i = 0; i < 12; ++i) n.add({ i * 512.f, 200, 0, 72 });
    float now[12] = {}; const size_t c = n.finish(); for (size_t i = 0; i < c; ++i) now[int(n.at(i).mFall.mX / 512)] = n.at(i).mShare;
    for (int i = 0; i < 12; ++i) { if (eye > 0) worst = std::max(worst, std::abs(now[i] - last[i])); last[i] = now[i]; } }
  std::printf("%.3f %zu\\n", worst, sFoams);
}
`);
  const cc = spawnSync('g++', ['-std=c++20', '-O1', '-Wall', '-Werror', '-o', exe, file], { encoding: 'utf8' });
  assert.equal(cc.status, 0, cc.stderr);
  const out = spawnSync(exe, [], { encoding: 'utf8' }).stdout.trim().split('\n').map((l) => l.trim());
  assert.equal(out[0], '1 1 1 0 0 0');
  const places = out.slice(1, 6).map((l) => l.split(' ').map(Number));
  // turned by nothing it falls toward the south; a quarter turn is clockwise, seen from above
  [[1000, 1930, 0, 72], [930, 2000, 0, 72], [1000, 2070, 0, 72], [1070, 2000, 0, 72], [0, -35, -56, 36]].forEach((w, i) => w.forEach((v, k) => assert.ok(Math.abs(places[i]![k]! - v) < 0.11, `${i}: ${places[i]}`)));
  assert.equal(out[6], '300:1.00 900:1.00');
  assert.equal(out[7], '1500:0.50');
  assert.equal(out[8], '500:0.40 550:0.20');
  assert.equal(out[9], '');
  const [worst, most] = out[10]!.split(' ').map(Number);
  assert.ok(worst! <= 0.05, `a step of 5 units changes a foam by ${worst}`);
  for (const t of TREES) srcMatch(read(...t, 'lib', 'water', 'fallfoam.glsl'), new RegExp(`uniform vec4 fallFoam\\[${most}\\];[\\s\\S]*for \\(int i = 0; i < ${most}; \\+\\+i\\)`), t[0]);
});

test('the froth: whole in the middle, flecks at the rim, nothing outside, and no beat', gpp, () => {
  const glsl = glslCut(read(...TREES[1], 'lib', 'water', 'fallfoam.glsl'), 'uniform vec4 fallFoam', 'omw_fallFroth').replace('#if @useGLES', '#if 1');
  const pre = `#define uniform
struct sampler2D {}; vec2 textureSize(sampler2D, int) { return vec2(128.0, 128.0); } float log2(float v) { return std::log2(v); }
vec4 textureLod(sampler2D, vec2 uv, float lod) { float k = 0.09 * std::exp2(-lod); return vec4(0.5 + k * std::sin(uv.x * 25.13) * std::cos(uv.y * 12.57), 0.5 + k * std::sin(uv.y * 25.13 + uv.x * 6.283), 1.0, 1.0); }
`;
  const [shares, frames, places] = runGlsl(`${pre}\n${glsl}`, `
  sampler2D nm; vec2 seed(0.3f, 0.7f);
  auto mean = [&](float s) { float m = 0; int n = 0; for (int x = -40; x <= 40; x += 4) for (int y = -40; y <= 40; y += 4) for (int t = 0; t < 8; t++, n++) m += omw_fallFroth(nm, vec3(x, y, s), seed, 1, t * 0.37f, 0); return m / n; };
  printf("%f %f %f %f %f\\n", mean(1), mean(0.5f), mean(0.2f), mean(0.01f), omw_fallFroth(nm, vec3(10, 10, 0.5f), seed, 1, 1, 1) - omw_fallFroth(nm, vec3(10, 10, 0.5f), seed, 1, 1, 0));
  float jump = 0, most = 0; for (int x = -60; x <= 60; x += 20) { float last = omw_fallFroth(nm, vec3(x, 25, 0.6f), seed, 1, 0, 0); for (int i = 1; i < 2400; i++) { float now = omw_fallFroth(nm, vec3(x, 25, 0.6f), seed, 1, i / 600.f, 0); jump = max(jump, std::fabs(now - last)); most = max(most, now); last = now; } }
  printf("%f %f\\n", jump, most);
  fallFoam[0] = vec4(100, 0, 90, 1); fallFoam[1] = vec4(200, 0, 90, 0.5f); fallFoam[2] = vec4(0, 0, 90, 1); fallFoamCount = 2;
  for (vec2 p : { vec2(100, 0), vec2(100, 20), vec2(200, 10), vec2(0, 0), vec2(100, 91) }) { vec3 f = omw_fallFoamAt(p); printf("%.0f %.0f %.2f  ", f.x, f.y, f.z); }
  printf("\\n");`) as [string, string, string];
  const [mid, half, rim, edge, crest] = shares.split(' ').map(Number) as [number, number, number, number, number];
  assert.ok(mid > 0.6 && mid <= 0.8, `the middle: ${shares}`);
  assert.ok(half < mid && rim < half * 0.6 && edge < 0.02, `thinner outward: ${shares}`);
  assert.ok(crest >= 0, 'a ring that stands high never takes froth away');
  const [jump, most] = frames.split(' ').map(Number);
  assert.ok(jump! < 0.12, `a layer that starts again must not be seen: ${jump} in 1/600 s`);
  assert.ok(most! <= 0.8001);
  assert.equal(places.trim(), '0 0 1.00  0 20 1.00  0 10 0.50  0 0 0.00  0 0 0.00', 'the third is not counted, and past the rim there is none');
});

test('water.frag: behind the realistic water, from above only, no texture in the loop, lit like the shore foam', opts, () => {
  for (const t of TREES) {
    const frag = read(...t, 'compatibility', 'water.frag'), lib = read(...t, 'lib', 'water', 'fallfoam.glsl');
    srcMatch(frag, /#if @webWaterRealism\n#include "lib\/water\/caustics\.glsl"\n#include "lib\/water\/fallfoam\.glsl"\n/, t[0]);
    const block = frag.slice(frag.lastIndexOf('#if @waterRefraction && @webWaterRealism'), frag.indexOf('#if @radialFog'));
    srcMatch(block, /if \(fallFoamCount > 0 && cameraPos\.z >= 0\.0\)\s*\{\s*float fallStep = max\(fwidth\(worldPos\.x\), fwidth\(worldPos\.y\)\);/); // the derivative before anything that differs by pixel
    srcMatch(block, /vec3 frothLight = sun\.diffuse\.rgb \* max\(sunWorldDir\.z, 0\.0\) \* shadow \+ sun\.ambient\.rgb;/);
    srcNoMatch(lib.slice(lib.indexOf('vec3 omw_fallFoamAt'), lib.indexOf('float omw_fallFroth')).replace(/\/\/.*/g, ''), /texture/i);
    srcNoMatch(lib.replace(/\/\/.*/g, ''), /fwidth\(|texture2D\(/);
    assert.equal(frag.match(/texture2D\(rippleMap/g)?.length, 1, 'the ripple map is still read once');
  }
  assert.equal(read(...TREES[0], 'lib', 'water', 'fallfoam.glsl'), read(...TREES[1], 'lib', 'water', 'fallfoam.glsl'));
  srcMatch(read(...TREES[0], 'CMakeLists.txt'), /lib\/water\/fallfoam\.glsl/);
});

test('the engine: every fall that comes into the scene is known, and forgotten with its cell or when it goes', opts, () => {
  srcMatch(read('openmw', 'apps', 'openmw', 'mwworld', 'scene.cpp'), /rendering\.addWaterRippleEmitter\(ptr\);\s*else\s*rendering\.addWaterfall\(ptr, model\.value\(\)\);/);
  srcMatch(read(...MW, 'renderingmanager.cpp'), /void RenderingManager::removeObject\([\s\S]{0,220}mWater->removeWaterfall\(ptr\);/);
  const water = read(...MW, 'water.cpp');
  srcMatch(water, /void Water::removeCell\([\s\S]{0,120}std::erase_if\(mWaterfalls, [^\n]*getCell\(\) == store/);
  srcMatch(water, /void Water::addWaterfall\([^)]*\)\s*\{\s*if \(!Settings::water\(\)\.mWebFallFoam && !Settings::water\(\)\.mWebFallRipples\)/, 'without one of the settings there is no list');
  srcMatch(water, /new osg::Uniform\("fallFoamCount", 0\)/);
  srcMatch(water, /getUniform\("fallFoamCount"\)->set\(static_cast<int>\(count\)\);/);
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb fall foam = false\n/);
});

test('the switch writes one settings line, and WebGPU needs no shader more', page, async () => {
  for (const tier of ['low', 'mid', 'high']) {
    const [off, on] = [0, 1].map((v) => bootPage(`?stream&tier=${tier}&fallfoam=${v}`).text.split('\n'));
    assert.deepEqual([on!.filter((l) => !off!.includes(l)), off!.filter((l) => !on!.includes(l))], [['web fall foam = true'], []], tier);
  }
  const m = await import(join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs')) as { GLOBAL_DEFINES: object; permutations: () => [string, object][] };
  assert.deepEqual([...Object.keys(m.GLOBAL_DEFINES), ...m.permutations().flatMap((p) => Object.keys(p[1]))].filter((d) => /fall(?!off)/i.test(d)), []);
});
