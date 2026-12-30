// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1196 (WR3), ?ripplebody=1: the ring a body makes in the water fits its size and its speed; a rat, a guar and an
// arrow all made the same one. Checks: the rule (mwrender/ripplebody.hpp) compiled and run on the host, that the
// engine asks it for every body and every arrow and without the setting stamps what it always did, and that the
// strength reaches the water in all three shaders (WebGL2, desktop compute, WebGPU). That the page writes the setting
// is in outdoorlooks.test.ts. How it looks is for the eye: s2009, look ripplebody.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { srcMatch, srcNoMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..'), MW = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender');
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
const opts = existsSync(MW) ? {} : { skip: 'openmw/ is not part of the server image' };

test('the rule: size from the body, strength from the speed, nothing thinner than the map can show', opts, (t) => {
  const cxx = process.env['CXX'] || 'c++';
  if (spawnSync(cxx, ['--version']).status !== 0) return t.skip('no host C++ compiler');
  const dir = tmpDir('ripplebody-'), file = join(dir, 't.cpp'), exe = join(dir, 't');
  writeFileSync(file, `#include "${join(MW, 'ripplebody.hpp')}"
#include <cstdio>
using namespace MWRender::RippleBody;
static void say(const char* n, Stamp s) { std::printf("%s %.2f %.3f\\n", n, s.mRadius, s.mStrength); }
int main() {
  say("person-stands", body(29.3f, 28.5f, 0.f, 2.5f)); say("person-walks", body(29.3f, 28.5f, 100.f, 2.5f)); say("person-runs", body(29.3f, 28.5f, 400.f, 2.5f));
  say("long", body(20.f, 70.f, 200.f, 2.5f)); say("queen", body(164.f, 90.f, 0.f, 2.5f)); say("small", body(5.f, 4.f, 200.f, 2.5f)); say("small-low", body(5.f, 4.f, 200.f, 5.f));
  say("no-body", body(0.f, 0.f, 200.f, 2.5f)); say("arrow", arrow(2.5f)); say("arrow-low", arrow(5.f)); say("same", sSame);
  // 200 units a second at 60 frames; the same with a place that is new only every fourth of 120 frames; then a stop.
  Speed a, b; float s = 0;
  std::printf("first %.1f\\n", a.update(5000.f, 7000.f, 0.016f));
  for (int i = 1; i <= 60; ++i) s = a.update(5000.f, 7000.f + 200.f * i / 60.f, 1.f / 60.f);
  std::printf("steady %.1f\\n", s);
  std::printf("paused %.1f\\n", a.update(5000.f, 9000.f, 0.f));
  std::printf("teleport %.1f\\n", a.update(-90000.f, 40000.f, 1.f / 60.f));
  float lo = 1e9f, hi = 0.f;
  for (int i = 0; i <= 240; ++i) { s = b.update(200.f * (i / 4 * 4) / 120.f, 0.f, 1.f / 120.f); if (i > 180) { lo = std::min(lo, s); hi = std::max(hi, s); } }
  std::printf("steps %.1f %.1f\\n", lo, hi);
  for (int i = 0; i < 60; ++i) s = b.update(400.f, 0.f, 1.f / 120.f);
  std::printf("stopped %.1f\\n", s);
}
`);
  const cc = spawnSync(cxx, ['-std=c++17', '-O0', '-Wall', '-Werror', '-o', exe, file], { encoding: 'utf8' });
  assert.equal(cc.status, 0, cc.stderr);
  const got = Object.fromEntries(spawnSync(exe, [], { encoding: 'utf8' }).stdout.trim().split('\n').map((l) => { const [n, ...v] = l.split(' '); return [n, v.map(Number)]; }));
  const want: Record<string, number[]> = { 'person-stands': [17.58, 0.35], 'person-walks': [17.58, 0.675], 'person-runs': [17.58, 1], long: [42, 1], queen: [60, 0.35],
    small: [6, 1], 'small-low': [10, 1], 'no-body': [12, 1], arrow: [5, 1], 'arrow-low': [10, 1], same: [12, 1], first: [0] };
  for (const [n, v] of Object.entries(want)) assert.deepEqual(got[n], v, n);
  assert.ok(got['steady']![0]! > 190 && got['steady']![0]! <= 200, `steady ${got['steady']}`);
  for (const n of ['paused', 'teleport']) assert.deepEqual(got[n], got['steady'], `${n}: nobody swam that`);
  assert.ok(got['steps']![0]! > 170 && got['steps']![1]! < 230, `a place that comes in steps: ${got['steps']}`);
  assert.ok(got['stopped']![0]! < 40, `stopped half a second ago: ${got['stopped']}`);
});

test('every body in the water and every arrow asks the rule; without the setting the ring is the old one', opts, () => {
  const sim = readFileSync(join(MW, 'ripplesimulation.cpp'), 'utf8');
  srcMatch(sim, /mBodies\(Settings::water\(\)\.mWebRippleBodies\)/);
  srcMatch(sim, /const float speed = mBodies \? emitter\.mSpeed\.update\(currentPos\.x\(\), currentPos\.y\(\), dt\) : 0\.f;[\s\S]{0,900}bool shouldEmit/);
  srcMatch(sim, /RippleBody::Stamp stamp = RippleBody::sSame;\s*if \(mBodies\)\s*\{\s*const osg::Vec3f half = world->getHalfExtents\(ptr\);\s*stamp = RippleBody::body\(half\.x\(\), half\.y\(\), speed, mRipples->mRipples->getWorldScaleFactor\(\)\);\s*\}\s*emitRipple\(currentPos, stamp\);/);
  srcMatch(sim, /mBodies && mRipples \? RippleBody::arrow\(mRipples->mRipples->getWorldScaleFactor\(\)\) : RippleBody::sSame\);/);
  srcMatch(sim, /mRipples->emit\(osg::Vec3f\(pos\.x\(\), pos\.y\(\), 0\.f\), stamp\.mRadius, stamp\.mStrength\);/);
  srcNoMatch(sim, /particleRippleSizeInUnits/);
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb ripple bodies = false\n/);
  srcMatch(read('openmw', 'components', 'settings', 'categories', 'water.hpp'), /SettingValue<bool> mWebRippleBodies\{ mIndex, "Water", "web ripple bodies" \};/);
});

test('the strength reaches the water: four numbers a ring from the engine to all three shaders', opts, () => {
  const cpp = readFileSync(join(MW, 'ripples.cpp'), 'utf8');
  srcMatch(cpp, /new osg::Uniform\(osg::Uniform::Type::FLOAT_VEC4, "positions", 100\)/);
  srcMatch(cpp, /pos \/= worldScale;\s*positions->setElement\(static_cast<unsigned>\(i\), osg::Vec4f\(pos, stamp\.w\(\)\)\);/); // the radius is in texels, the strength is not
  srcMatch(cpp, /mPositions\[mPositionCount\] = osg::Vec4f\(pos\.x\(\), pos\.y\(\), sizeInCellUnits, strength\);/);
  // The wake of the held clock (OT3-1193), which only a test build compiles, has a strength as well: without it no test image builds.
  srcMatch(cpp, /still\.wake\(spot\)\)\s*emit\(osg::Vec3f\(from\.x\(\) \+ spot\.mX, from\.y\(\) \+ spot\.mY, 0\.f\), 12\.f, 1\.f\);/);
  for (const tree of ['openmw/files/shaders', 'fsroot/resources/shaders']) for (const f of ['compatibility/ripples_blobber.frag', 'core/ripples_blobber.comp']) {
    const s = read(tree, f);
    srcMatch(s, /uniform vec4 positions\[MAX_POSITIONS\];/, `${tree}/${f}`);
    srcMatch(s, /color\.rg = mix\(vec2\(-positions\[i\]\.w\), color\.rg, displace\);/, `${tree}/${f}`);
  }
  if (!existsSync(join(ROOT, 'wasm-build', 'webgpu'))) return;
  const wgsl = 'wasm-build/webgpu/wgsl/templates/core/ripples_blobber.comp.wgsl';
  srcMatch(read(wgsl), /positions: array<vec4<f32>, 100>,/);
  srcMatch(read(wgsl), /mix\(vec2<f32>\(-p\.positions\[i\]\.w\), color\.rg, vec2<f32>\(displace\)\)/);
  srcMatch(read(`${wgsl}.reflect`), /^uniform 0 0 0 vec4 100 positions$/m);
});
