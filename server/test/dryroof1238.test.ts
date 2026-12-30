// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1238 (?dryroof=1): rain made the floor under a roof as dark and shiny as the street. The shader's own functions run on
// the host against a map with one roof in it, written with the engine's own numbers; the rest pins the wiring.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..');
const OMW = join(ROOT, 'openmw');
const CXX = process.env.CXX || 'g++';
const engine = existsSync(OMW) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = !existsSync(OMW) ? engine : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };
const read = (...p: string[]): string => readFileSync(join(ROOT, ...p), 'utf8');
const WET = ['lib', 'material', 'wet.glsl'];

// The few words of GLSL the two functions use.
const GLSL = `#include "components/sceneutil/wetground.hpp"
#include <cstdio>
struct vec2 { float x, y; vec2(float a, float b) : x(a), y(b) {} };
struct vec3 { float x, y, z; };
struct vec4 { float x, y, z, w; explicit vec4(float a) : x(a), y(a), z(a), w(a) {} vec4(float a, float b, float c, float d) : x(a), y(b), z(c), w(d) {} };
vec2 operator+(vec2 a, vec2 b) { return { a.x + b.x, a.y + b.y }; }
vec2 operator+(vec2 a, float b) { return { a.x + b, a.y + b }; }
vec2 operator-(vec2 a, vec2 b) { return { a.x - b.x, a.y - b.y }; }
vec2 operator-(float a, vec2 b) { return { a - b.x, a - b.y }; }
vec2 operator*(vec2 a, vec2 b) { return { a.x * b.x, a.y * b.y }; }
vec2 operator*(float a, vec2 b) { return { a * b.x, a * b.y }; }
vec2 operator/(vec2 a, float b) { return { a.x / b, a.y / b }; }
vec4 operator-(vec4 a, vec4 b) { return { a.x - b.x, a.y - b.y, a.z - b.z, a.w - b.w }; }
vec2 xy(vec3 v) { return { v.x, v.y }; }
vec2 floor(vec2 v) { return { std::floor(v.x), std::floor(v.y) }; }
float dot(vec2 a, vec2 b) { return a.x * b.x + a.y * b.y; }
float mix(float a, float b, float t) { return a + (b - a) * t; }
float smoothstep(float a, float b, float x) { const float t = std::clamp((x - a) / (b - a), 0.f, 1.f); return t * t * (3.f - 2.f * t); }
vec4 smoothstep(vec4 a, vec4 b, vec4 x) { return { smoothstep(a.x, b.x, x.x), smoothstep(a.y, b.y, x.y), smoothstep(a.z, b.z, x.z), smoothstep(a.w, b.w, x.w) }; }
using namespace SceneUtil::WetGround;
unsigned char map[sCoverSize * sCoverSize * 2]; // as mwrender/raincover.cpp writes it: low byte, high byte
int wetCoverMap;
vec2 textureLod(int, vec2 at, float) { // nearest, repeating
  const int x = coverIndex(int(std::floor(at.x * sCoverSize))), y = coverIndex(int(std::floor(at.y * sCoverSize)));
  const unsigned char* p = map + (y * sCoverSize + x) * 2;
  return { p[0] / 255.f, p[1] / 255.f };
}
`;

test('under a roof dry, on it and in the open wet, soft between, open where the map ends', host, () => {
  const glsl = read('openmw', 'files', 'shaders', ...WET).replace('uniform sampler2D wetCoverMap;', '').replace('#if @useGLES', '#if 1')
    .replaceAll('worldPos.xy', 'xy(worldPos)').replace('0.0).xy;', '0.0);');
  // Hla Oad's awning: its roof 400 up over ground at 230, from point -750,-600 to -742,-592 (64 units a point).
  const main = `
int main() {
  for (int y = -600; y <= -592; ++y) for (int x = -750; x <= -742; ++x) {
    const std::uint16_t code = coverCode(400.f);
    unsigned char* p = map + (coverIndex(y) * sCoverSize + coverIndex(x)) * 2;
    p[0] = code & 0xff; p[1] = code >> 8;
  }
  float x, y, z, d;
  while (std::scanf("%f %f %f %f", &x, &y, &z, &d) == 4) std::printf("%.4f\\n", wetOpenSky({ x, y, z }, d));
}`;
  const dir = tmpDir('omw-dryroof-'), src = join(dir, 'a.cpp'), exe = join(dir, 'a');
  writeFileSync(src, GLSL + glsl + main);
  const cc = spawnSync(CXX, ['-std=c++20', '-I', OMW, '-o', exe, src], { encoding: 'utf8' });
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
  const open = (...points: number[][]) => spawnSync(exe, [], { encoding: 'utf8', input: points.map((p) => p.join(' ')).join('\n') }).stdout.trim().split('\n').map(Number);
  const x = -746 * 64 + 10, y = -596 * 64 + 10, edge = -742 * 64;
  assert.deepEqual(open([x, y, 230, 300]), [0], 'the ground under it');
  assert.deepEqual(open([x, y, 400, 300], [x, y, 395, 300]), [1, 1], 'the roof itself gets wet');
  assert.deepEqual(open([edge + 65, y, 230, 300], [x, y + 4096, 230, 300]), [1, 1], 'beside it, and where nothing stands');
  const soft = open([edge + 16, y, 230, 300], [edge + 32, y, 230, 300], [edge + 48, y, 230, 300]);
  assert.ok(0 < soft[0]! && soft[0]! < soft[1]! && soft[1]! < soft[2]! && soft[2]! < 1, `soft: ${soft}`);
  const far = open([x, y, 230, 2900], [x, y, 230, 3350], [x, y, 230, 3800]);
  assert.ok(far[0] === 0 && far[1]! > 0 && far[1]! < 1 && far[2] === 1, `the map lets go before its end: ${far}`);
});

test('all three shaders ask it where something is wet and the switch is on, in both trees', engine, () => {
  for (const [f, eye] of [['objects', 'length(passViewPos)'], ['terrain', 'euclideanDepth'], ['terrain_layers', 'euclideanDepth']] as const) {
    const s = read('openmw', 'files', 'shaders', 'compatibility', `${f}.frag`);
    const fog = s.indexOf('#include "fog.glsl"'), wet = s.indexOf('#if PBR_LITE && @dryRoofs\n#include "lib/material/wet.glsl"\n#endif');
    assert.ok(fog > 0 && wet > fog, `${f}: after fog.glsl, which has the camera's matrix`);
    const at = s.indexOf('float pbrWet = pbrWetness('), use = s.indexOf(`#if @dryRoofs\n    // OT3-1238: not under a roof.\n    if (min(pbrWet, pbrState.w) > 0.0)\n        pbrWet *= wetOpenSky((osg_ViewMatrixInverse * vec4(passViewPos, 1.0)).xyz, ${eye});\n#endif`);
    assert.ok(at > 0 && use > at && use < s.indexOf('PBR_WET_DARKEN * pbrWet'), `${f}: before the wetness is used`);
    const web = read('fsroot', 'resources', 'shaders', 'compatibility', `${f}.frag`);
    assert.ok(s.endsWith(web), `${f}: the page's copy is the same`);
  }
  assert.ok(read('fsroot', 'resources', 'shaders', ...WET) === read('openmw', 'files', 'shaders', ...WET), 'wet.glsl: the page\'s copy is the same');
  srcMatch(read('openmw', 'files', 'shaders', 'CMakeLists.txt'), /^\s+lib\/material\/wet\.glsl$/m);
});

test('the engine: the map stands at the root, is kept only while it is wet and the switch is on, and the numbers are the shader\'s', engine, () => {
  const rm = read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp');
  srcMatch(rm, /if \(Settings::shaders\(\)\.mPbrLite && Settings::shaders\(\)\.mWebDryUnderRoofs\)[^\n]*\s*\{\s*mRainCover = std::make_unique<RainCover>\(\);/);
  srcMatch(rm, /rootNode->getOrCreateStateSet\(\)->setTextureAttribute\(unit, mRainCover->texture\(\)\);\s*rootNode->getOrCreateStateSet\(\)->addUniform\(new osg::Uniform\("wetCoverMap", unit\)\);/);
  srcMatch(rm, /const bool dryRoofs = mRainCover != nullptr;\s*if \(dryRoofs && wet > 0\.f\)/);
  srcMatch(rm, /mPbrGlass \? 1\.f : 0\.f,\s*dryRoofs \? \(treeShade \? 2\.f : 1\.f\) : \(treeShade \? -1\.f : 0\.f\)\);\s*mSharedUniformStateUpdater->setPbr/);
  srcMatch(read('openmw', 'apps', 'openmw', 'CMakeLists.txt'), /\braincover\b/);
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /^web dry under roofs = false$/m);
  const hpp = read('openmw', 'components', 'sceneutil', 'wetground.hpp'), glsl = read('openmw', 'files', 'shaders', ...WET);
  for (const [cpp, name] of [['sCoverSize', 'WET_COVER_SIZE'], ['sCoverStep', 'WET_COVER_STEP'], ['sCoverLowest', 'WET_COVER_LOWEST']]) {
    const a = new RegExp(`${cpp} = ([\\d.]+)`).exec(hpp)?.[1], b = new RegExp(`${name} = ([\\d.]+)`).exec(glsl)?.[1];
    assert.ok(a && b && Number.parseFloat(a) === Number.parseFloat(b), `${cpp} ${a} is ${name} ${b}`);
  }
});

const PLAN = join(ROOT, 'wasm-build', 'outdoor-looks.mjs');
test('its pair is taken on wet ground, also in a run that has the wet look\'s own pair, and not on low', existsSync(PLAN) ? {} : { skip: 'wasm-build/ is not part of the server image' }, async () => {
  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  const m: any = await import(PLAN);
  const mine = (looks: string[]) => m.outdoorPlan({ looks }).filter((c: { base: string }) => c.base === '&wet=1').map((c: { side: string; query: string }) => [c.side, c.query]);
  for (const looks of [['dryroof'], ['dryroof', 'wet']])
    assert.deepEqual(mine(looks), [['before', '&tier=high&wet=1&dryroof=0'], ['after', '&tier=high&wet=1&dryroof=1']], looks.join('+'));
  assert.deepEqual(m.outdoorPlan({ looks: ['dryroof'], tiers: ['low'] }), []);
  // Its define is not baked while the look is off: on WebGPU the page would start again on WebGL2, and the pair compare renderers.
  const on = (renderer: string) => m.outdoorPlan({ renderer }).some((c: { on: string[] }) => c.on.includes('dryroof'));
  assert.deepEqual([on('webgl2'), on('webgpu')], [true, false]);
  assert.throws(() => m.outdoorPlan({ looks: ['dryroof'], renderer: 'webgpu' }), /OUTDOOR_RENDERER=webgl2/);
  srcMatch(read('wasm-build', 'mp-scenarios', 's2009-outdoor-looks-ab.mjs'), /outdoorPlan\(\{[^;]*renderer: RENDERER \}\)/);
});
