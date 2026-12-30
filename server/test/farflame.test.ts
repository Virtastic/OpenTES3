// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1195 (FL2), ?farflame=1: a small flame far off keeps a least width on the screen and gives off the same light in all; as it was,
// a candle across a hall was a speck of a pixel that crawled and winked. Checks: the rule (nifosg/leastsize.hpp) compiled and run on
// the host, that both renderers ask it and WebGL2 puts the particles back, that only what shines is picked and no weather, and that it
// is off as shipped. That the page writes the setting is in outdoorlooks.test.ts. How it looks is for the eye: s2005, look farflame.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..'), NIF = join(ROOT, 'openmw', 'components', 'nifosg');
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
const opts = existsSync(NIF) ? {} : { skip: 'openmw/ is not part of the server image' };

test('the rule: wide enough stays exactly as it is, narrower grows to three pixels and no more than four times, the light stays', opts, (t) => {
  const cxx = process.env['CXX'] || 'c++';
  if (spawnSync(cxx, ['--version']).status !== 0) return t.skip('no host C++ compiler');
  const dir = tmpDir('farflame-'), file = join(dir, 't.cpp'), exe = join(dir, 't');
  // 1080 lines at a field of view of 60 degrees: 935 pixels for a unit at depth 1. A candle's particle is 5 units wide.
  writeFileSync(file, `#include "${join(NIF, 'leastsize.hpp')}"
#include <cstdio>
using namespace NifOsg::LeastSize;
static void say(const char* n, float depth, float size = 2.5f, float scale = 1.f, float least = 3.f, float focal = 935.f) {
  const float w = widen(least, size, scale, focal, depth);
  std::printf("%s %.3f %.3f %.3f %d\\n", n, w, 2.f * size * scale * focal / depth * w, w * w * dim(w), w == 1.f);
}
int main() {
  say("near", 500.f); say("edge", 1558.f); say("hall", 3000.f); say("far", 6000.f); say("cap", 20000.f);
  say("big", 3000.f, 25.f); say("scaled", 3000.f, 2.5f, 2.f); say("mirror", 1500.f, 2.5f, 1.f, 3.f, 443.f);
  say("off", 3000.f, 2.5f, 1.f, 0.f); say("behind", -3000.f); say("nosize", 3000.f, 0.f);
  // bySource, added, over, alphaTest, vertexAlpha, emission
  std::printf("fits %d %d %d %d %d %d %d %d\\n", fits(true, true, false, false, true, 0.f), fits(true, false, true, false, true, 1.f), fits(true, false, true, false, true, 0.f),
    fits(true, true, false, true, true, 1.f), fits(true, true, false, false, false, 1.f), fits(false, true, false, false, true, 1.f), fits(true, false, false, false, true, 1.f),
    fits(false, false, false, false, true, 1.f));
}
`);
  const cc = spawnSync(cxx, ['-std=c++17', '-O0', '-Wall', '-Werror', '-o', exe, file], { encoding: 'utf8' });
  assert.equal(cc.status, 0, cc.stderr);
  const got = Object.fromEntries(spawnSync(exe, [], { encoding: 'utf8' }).stdout.trim().split('\n').map((l) => { const [n, ...v] = l.split(' '); return [n!, v.map(Number)]; }));
  for (const n of ['near', 'edge', 'big', 'off', 'behind', 'nosize']) assert.equal(got[n]![3], 1, `${n}: untouched, to the bit`);
  for (const [n, wider] of [['hall', 1.925], ['far', 3.85], ['mirror', 2.032]] as const) {
    assert.ok(Math.abs(got[n]![0]! - wider) < 0.005, `${n}: ${got[n]}`);
    assert.ok(Math.abs(got[n]![1]! - 3) < 0.005, `${n} is three pixels wide: ${got[n]}`);
  }
  assert.equal(got['cap']![0], 4);
  assert.equal(got['scaled']![0], 1, 'a model twice the size: its flame is 3.1 pixels wide already');
  for (const n of ['hall', 'far', 'cap', 'mirror']) assert.ok(Math.abs(got[n]![2]! - 1) < 0.002, `${n}: the same light in all`);
  assert.deepEqual(got['fits'], [1, 1, 0, 0, 0, 0, 0, 0],
    'added; laid over and shining; smoke; an alpha test; a colour that is not used; ONE, ONE (the frost spell: it would only get brighter); a multiplying blend; not blended');
});

test('both renderers draw it wider and dimmer, and WebGL2 puts the particles back', opts, () => {
  const cpp = readFileSync(join(NIF, 'particle.cpp'), 'utf8');
  srcMatch(cpp, /const float wider = getWiden\(state\);\s*if \(wider <= 1\.f\)\s*\{\s*osgParticle::ParticleSystem::drawImplementation\(renderInfo\);\s*return;\s*\}/);
  srcMatch(cpp, /size \*= wider;\s*alpha \*= dim;\s*\}\s*osgParticle::ParticleSystem::drawImplementation\(renderInfo\);\s*for \(int i = 0; i < numParticles\(\); \+\+i\)\s*\{\s*ParticleLook::size\(\*self\.getParticle\(i\)\) = sKept\[i\]\.x\(\);\s*ParticleLook::alpha\(\*self\.getParticle\(i\)\) = sKept\[i\]\.y\(\);\s*\}/);
  srcMatch(cpp, /projection\(2, 3\) == 0\.0\)\s*return 1\.f;/); // the local map has no perspective
  const gpu = join(ROOT, 'wasm-build', 'webgpu', 'osg', 'osg_wgpu_bridge.cpp');
  if (!existsSync(gpu)) return;
  const bridge = readFileSync(gpu, 'utf8');
  srcMatch(bridge, /const float wider = nifSystem \? nifSystem->getWiden\(state\) : 1\.f;/);
  srcMatch(bridge, /q\.halfExtent = p->getCurrentSize\(\) \* detailScale \* wider;/);
  srcMatch(bridge, /q\.rgba\[3\] = c\.a\(\) \* p->getCurrentAlpha\(\) \* dim;/);
});

test('only what shines is picked, a copy of the model keeps it, weather never has it, and it is off as shipped', opts, () => {
  srcMatch(readFileSync(join(NIF, 'nifloader.cpp'), 'utf8'), /mWebParticleMinPixels; least > 0\.f\)[^]*?LeastSize::fits\(blend && blend->getSource\(\) == osg::BlendFunc::SRC_ALPHA,\s*blend && blend->getDestination\(\) == osg::BlendFunc::ONE,\s*blend && blend->getDestination\(\) == osg::BlendFunc::ONE_MINUS_SRC_ALPHA,[^]*?partsys->setLeastPixels\(least\);/);
  srcMatch(readFileSync(join(NIF, 'particle.cpp'), 'utf8'), /, mQuota\(copy\.mQuota\)\s*, mLeastPixels\(copy\.mLeastPixels\)/);
  srcMatch(readFileSync(join(NIF, 'particle.hpp'), 'utf8'), /float mLeastPixels = 0\.f;/);
  srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'sky.cpp'), /dynamic_cast<NifOsg::ParticleSystem\*>\(ps\)\)\s*nifSystem->setLeastPixels\(0\.f\);/);
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb particle min pixels = 0\n/);
  srcMatch(read('openmw', 'components', 'settings', 'categories', 'shaders.hpp'), /SettingValue<float> mWebParticleMinPixels\{ mIndex, "Shaders", "web particle min pixels", makeClampSanitizerFloat\(0, 8\) \};/);
});
