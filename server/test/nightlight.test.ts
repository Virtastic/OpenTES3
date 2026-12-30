// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1142, OT3-1331: by night the light comes from Masser (mwworld/nightlight.hpp), and a night without him has soft
// light and no shadow pass.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const root = join(import.meta.dirname, '..', '..');
const wx = join(root, 'openmw', 'apps', 'openmw', 'mwworld', 'weather.cpp');
const hostTest = join(root, 'wasm-build', 'nightlight-hosttest', 'test.cpp');
const there = existsSync(wx) && existsSync(hostTest);
const hasGxx = spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0;
const read = (...p: string[]): string => readFileSync(join(root, ...p), 'utf8');

test('the host test passes', there && hasGxx ? {} : { skip: 'no openmw/ or no host g++' }, () => {
  const dir = tmpDir('omw-nightlight-');
  try {
    const exe = join(dir, 'nightlight');
    const cc = spawnSync('g++', ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', '-I', join(root, 'openmw'), hostTest, '-o', exe], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const run = spawnSync(exe, [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout.slice(0, 1000));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the weather places the light after the unseen sun, and the shadow gate gets the moon\'s directness', there ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const s = readFileSync(wx, 'utf8');
  const at = (x: string) => { const i = s.indexOf(x); assert.ok(i > 0, x); return i; };
  // setSunDirection and setSunColour write the same light: the moon's must come last, the gate after both.
  assert.ok(at('mRendering.setSunDirection(sunDir,') < at('mRendering.setMoonLight('));
  assert.ok(at('mRendering.setSunColour(mResult.mSunColor') < at('mRendering.setMoonLight('));
  assert.ok(at('mRendering.setMoonLight(') < at('mRendering.setSunDirectness(directness);'));
  srcMatch(s, /if \(Settings::shaders\(\)\.mWebMoonLight\)/);
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb moon light = false\n/, 'a native build and the peer keep today\'s night');
  // Never darker than before on open ground (nightlight.hpp keepGround): it repeats the shader's sky share.
  srcMatch(read('openmw', 'files', 'shaders', 'lib', 'light', 'skylight.glsl'), /#define SKYLIGHT_FILL 0\.75\n/);
  srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp'), /const float lift = MWWorld::NightLight::keepGround\(unseenUp, glare, toMoon\.z\(\), directness, mSkyShare\);/);
});

test('OT3-3617: with ?moonsoft=1 the ground and the shadows are told the smaller beam, the highlights the whole shine; off, both are one number', there ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const s = readFileSync(wx, 'utf8'), rm = read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp');
  srcMatch(s, /if \(night\)\s*\{[^}]*?const float shine = directness \* light\.mDirectness;[^}]*?const bool soft = Settings::shaders\(\)\.mWebMoonSoft && Settings::shaders\(\)\.mWeatherLight;\s*directness = soft \? shine \* NightLight::sSoftBeam : shine;[^}]*?directness, shine, mResult\.mGlareView\);/);
  // The sea reads the colour and the fourth number (water.frag): both keep the shine through setSunDirectness.
  srcMatch(rm, /specular\.w\(\) = 0\.15f \* shine;[^}]*?if \(directness > 0\.f && shine != directness\)\s*for \(int i = 0; i < 3; \+\+i\)\s*specular\[i\] \*= shine \/ directness;/);
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb moon soft = false\n/);
});

test('the direction is the one the moon\'s disc is drawn at', there ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  // nightlight.hpp repeats this maths: if Moon::setState changes, fromMoon must follow.
  srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'skyutil.cpp'),
    /osg::Quat rotX\(radsX, osg::Vec3f\(1\.0f, 0\.0f, 0\.0f\)\);\n\s*osg::Quat rotZ\(radsZ, osg::Vec3f\(0\.0f, 0\.0f, 1\.0f\)\);\n\n\s*osg::Vec3f direction = rotX \* rotZ \* osg::Vec3f\(0\.0f, 1\.0f, 0\.0f\);/);
  srcMatch(read('openmw', 'files', 'shaders', 'compatibility', 'water.frag'), /const float SUN_SPEC_FADING_THRESHOLD = 0\.15;/, 'setMoonLight\'s 0.15');
});
