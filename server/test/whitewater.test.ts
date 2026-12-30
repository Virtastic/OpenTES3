// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1264 (WF4), ?whitewater=1: a waterfall was lit like the stone behind it. Its shaded side now takes light from round the
// edge and from behind, and its streaks glint. Checks: which textures are water (sceneutil/whitewater.hpp, compiled here), the two
// functions of lib/material/whitewater.glsl run on the host, who calls them, that every draw has a value, and that there is no define.
// The page's part: outdoorlooks.test.ts. How it looks: s2009, look whitewater.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { bootPage } from './outdoorpage';
import { glslCut, hasGpp, runGlsl } from './glslhost';
import { srcMatch, srcNoMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
const TREES = [['openmw', 'files', 'shaders'], ['fsroot', 'resources', 'shaders']] as const;
const opts = existsSync(join(ROOT, 'openmw', 'files', 'shaders')) ? {} : { skip: 'openmw/ is not part of the server image' };
const gpp = hasGpp ? opts : { skip: 'no g++' };
const page = existsSync(join(ROOT, 'play', 'index.html')) && existsSync(join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs')) ? opts : { skip: 'play/ and wasm-build/ are not part of the server image' };

test('the names: the two sheets of the falls, the palace pools at a half, nothing else', gpp, () => {
  const dir = tmpDir('whitewater-'), file = join(dir, 't.cpp'), exe = join(dir, 't');
  writeFileSync(file, `#include "${join(ROOT, 'openmw', 'components', 'sceneutil', 'whitewater.hpp')}"
#include <cstdio>
int main() { for (const char* n : { "tx_waterfall_01", "tx_waterfall_02", "tx_v_water_01", "tx_waterfall_mist_01", "tx_waterfall_0", "tx_wall_stone_01", "" }) std::printf("%g ", SceneUtil::WhiteWater::amount(n)); }
`);
  const cc = spawnSync('g++', ['-std=c++20', '-O0', '-Wall', '-Werror', '-o', exe, file], { encoding: 'utf8' });
  assert.equal(cc.status, 0, cc.stderr);
  assert.equal(spawnSync(exe, [], { encoding: 'utf8' }).stdout.trim(), '1 1 0.5 0 0 0 0');
});

test('the light: nothing more where the sun stands before it, a share round the edge and behind, less in a shadow, no step anywhere', gpp, () => {
  const src = read(...TREES[1], 'lib', 'material', 'whitewater.glsl');
  const glsl = glslCut(src, 'const float WHITE_WATER_WRAP', 'whiteWaterScatter');
  const [nums, edge] = runGlsl(glsl, `
  for (float n : { 1.f, 0.5f, 0.f, -0.3f, -0.6f, -1.f }) printf("%.3f ", whiteWaterScatter(n, 1.f)); printf("%.3f\\n", whiteWaterScatter(-0.3f, 0.f));
  float step = 0, least = 9; for (int i = -1000; i < 1000; i++) { float a = whiteWaterScatter(i / 1000.f, 1), b = whiteWaterScatter((i + 1) / 1000.f, 1); step = max(step, std::fabs(a - b)); least = min(least, a); }
  printf("%f %f\\n", step, least);`) as [string, string];
  const want = [0, 0.1875, 0.375, 0.2925, 0.21, 0.35, 0.1755];
  nums.split(' ').map(Number).forEach((v, i) => assert.ok(Math.abs(v - want[i]!) < 0.0011, `${nums} against ${want.join(' ')}`));
  const [step, least] = edge.split(' ').map(Number);
  assert.ok(step! < 0.002 && least! >= 0, `${edge}: no line across a sheet, and it takes no light away`);
});

test('the streaks: they tilt the normal by at most 36 degrees, an even texture and flat water not at all', gpp, () => {
  const glsl = glslCut(read(...TREES[1], 'lib', 'material', 'whitewater.glsl'), 'const float WHITE_WATER_WRAP', 'whiteWaterNormal').replace('#if @useGLES', '#if 1');
  const tex = `struct sampler2D { float rough; }; vec2 textureSize(sampler2D, int) { return vec2(256.0, 256.0); }
vec3 cross(vec3 a, vec3 b) { return vec3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x); }
float log2(float v) { return std::log2(v); }
vec4 textureLod(sampler2D t, vec2 uv, float lod) { float v = 0.5 + t.rough * std::exp2(-lod) * std::sin(uv.x * 402.0) * std::sin(uv.y * 402.0); return vec4(v, v, v, 1.0); }
`;
  const [line] = runGlsl(`${tex}\n${glsl}`, `
  sampler2D rough{0.5f}, even{0.f}; vec3 up(0.f, 0.f, 1.f), wall(0.f, -1.f, 0.f);
  auto turned = [&](sampler2D t, vec3 n, float u, float px, float amount) { vec3 m = whiteWaterNormal(t, vec2(u, u * 0.7f), vec2(px / 256, px / 256), n, up, amount); return std::acos(clamp(dot(m, n), -1, 1)) * 57.29578f; };
  float near = 0, far = 0, same = 0, flat = 0, half = 0;
  for (int i = 0; i < 3000; i++) { float u = i * 0.00137f; near = max(near, turned(rough, wall, u, 0.5f, 1)); far = max(far, turned(rough, wall, u, 32, 1));
    half = max(half, turned(rough, wall, u, 0.5f, 0.1f)); same = max(same, turned(even, wall, u, 0.5f, 1)); flat = max(flat, turned(rough, up, u, 0.5f, 1)); }
  printf("%f %f %f %f %f\\n", near, far, half, same, flat);`) as [string];
  const [near, far, half, same, flat] = line.split(' ').map(Number) as [number, number, number, number, number];
  assert.ok(near > 10 && near < 36, `close by: ${near} degrees`);
  assert.ok(far < near / 3, `far off the streaks blur: ${far}`);
  assert.ok(half < near, 'and it goes with the amount');
  assert.ok(same < 0.1 && flat < 0.1, `an even sheet ${same}, flat water ${flat}`);
});

test('the shaders: only in the PBR branch, by a uniform, the same in both trees', opts, () => {
  for (const tree of TREES) {
    const obj = read(...tree, 'compatibility', 'objects.frag'), light = read(...tree, 'lib', 'core', 'lighting_fragment_impl.glsl');
    srcMatch(obj, /#elif PBR_LITE\n[^#]*#if @diffuseMap\n[^#]*vec2 whiteStep = fwidth\(diffuseMapUV\);\s*if \(whiteWater > 0\.0\)\s*viewNormal = whiteWaterNormal\(/, tree[0]);
    assert.ok(obj.indexOf('whiteWaterNormal(diffuseMap') < obj.indexOf('pbrAlpha(pbrRough, viewNormal)'), 'before the highlight is softened by how fast the normal turns');
    srcMatch(light, /void doLightingPbr\([\s\S]*?if \(whiteWater > 0\.0\)\s*\{\s*float scatter = whiteWater \* whiteWaterScatter\(dot\(viewNormal, sunDir\), shadowing\);\n#if @weatherLight\s*scatter \*= sunDirectness;[^\n]*\n#endif\s*diffuseLight \+= sun\.diffuse\.xyz \* scatter;/, tree[0]);
    srcNoMatch(read(...tree, 'lib', 'material', 'whitewater.glsl').replace(/\/\/.*/g, ''), /fwidth\(|dFdx|texture2D\(/, 'it runs inside a branch');
    srcNoMatch(obj + light, /@\w*[wW]hiteWater/);
  }
  assert.equal(read(...TREES[0], 'lib', 'material', 'whitewater.glsl'), read(...TREES[1], 'lib', 'material', 'whitewater.glsl'));
  srcMatch(read('openmw', 'files', 'shaders', 'CMakeLists.txt'), /lib\/material\/whitewater\.glsl/);
});

test('every draw has a value: 0 at the scene root and on the inventory figure, water only with the setting on, and taken back below', opts, () => {
  const mw = ['openmw', 'apps', 'openmw', 'mwrender'] as const;
  srcMatch(read(...mw, 'renderingmanager.cpp'), /sceneRoot->getOrCreateStateSet\(\)->addUniform\(new osg::Uniform\("whiteWater", 0\.f\)\)/);
  srcMatch(read(...mw, 'renderingmanager.cpp'), /setWhiteWater\(Settings::shaders\(\)\.mWebWhiteWater\)/);
  srcMatch(read(...mw, 'characterpreview.cpp'), /\("whiteWater", 0\.f\)/);
  const visitor = read('openmw', 'components', 'shader', 'shadervisitor.cpp');
  srcMatch(visitor, /const float white = mWhiteWater \? SceneUtil::WhiteWater::amount\([\s\S]{0,220}: 0\.f;/);
  srcMatch(visitor, /const bool whiteChanged = white != mRequirements\.back\(\)\.mWhiteWater;\s*if \(whiteChanged\)[\s\S]{0,220}Uniform\("whiteWater", white\)\);\s*mRequirements\.back\(\)\.mWhiteWater = white;/);
  srcMatch(visitor, /if \(whiteChanged \|\| f0 != SceneUtil::kPbrDefaultF0 \|\| params != SceneUtil::kPbrDefaultParams\)/); // a plain part below a fall is not left with its shine
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb white water = false\n/);
});

test('the switch writes one settings line, and WebGPU needs no shader more', page, async () => {
  for (const tier of ['low', 'mid', 'high']) {
    const [off, on] = [0, 1].map((v) => bootPage(`?stream&tier=${tier}&whitewater=${v}`).text.split('\n'));
    assert.deepEqual([on!.filter((l) => !off!.includes(l)), off!.filter((l) => !on!.includes(l))], [['web white water = true'], []], tier);
  }
  const m = await import(join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs')) as { GLOBAL_DEFINES: object; permutations: () => [string, object][] };
  assert.deepEqual([...Object.keys(m.GLOBAL_DEFINES), ...m.permutations().flatMap((p) => Object.keys(p[1]))].filter((d) => /white/i.test(d)), []);
});
