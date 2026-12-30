// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1260 (SP3): the soft weather particles (storm puffs) get the near-eye fade in sky.cpp, so a
// puff fades out over its last 450 units instead of popping at the near plane.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
const opts = existsSync(join(ROOT, 'openmw', 'apps')) ? {} : { skip: 'openmw/ is not part of the server image' };

test('OT3-1260: sky.cpp gives the loader-soft weather systems the eye fade before recreateShaders', opts, () => {
  const sky = read('openmw', 'apps', 'openmw', 'mwrender', 'sky.cpp');
  const at = sky.indexOf('ps->setUserValue("simpleLighting", true);');
  const fade = sky.indexOf('.mFalloff = true', at);
  const rec = sky.indexOf('mSceneManager->recreateShaders(mParticleNode);', at);
  assert.ok(at > 0 && fade > at && rec > fade, 'set up in the loop, before the shaders are chosen');
  const block = sky.slice(at, rec);
  srcMatch(block, /Settings::shaders\(\)\.mWeatherParticleEyeFade\s*&& ps->getUserValue\(Misc::OsgUserValues::sXSoftEffect, soft\) && soft/);
  srcMatch(block, /new osg::StateSet\(\*shared, osg::CopyOp::SHALLOW_COPY\)/);
  srcMatch(block, /\.mFalloffDepth = full \? 0\.5f \* size : sWeatherEyeFadeDepth/); // full: OT3-2838, fulldust2838.test.ts
  srcMatch(sky, /constexpr float sWeatherEyeFadeDepth = 450\.f;/);
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweather particle eye fade = true\n/);
  // The shader's fade by the distance: 1 at 450+ units, 0 at the eye. (By the angle as well: OT3-2838.)
  const quickstep = (x: number) => { x = Math.min(Math.max(x, 0), 1); return x * x * (3 - 2 * x); };
  const bias = (d: number) => 1 * quickstep(d / 450) * (1 - Math.pow(0, 1.3));
  assert.equal(bias(0), 0);
  assert.equal(bias(450), 1);
  assert.ok(bias(100) < 0.2);
  srcMatch(read('openmw', 'files', 'shaders', 'lib', 'particle', 'soft.glsl'), /quickstep\(euclidianDepth \/ abs\(softFalloffDepth\)\)/);
});

test('OT3-2473: the drops of rain stay out of the depth, or ambient occlusion shades their cards as grey rectangles on the sky', opts, () => {
  const sky = read('openmw', 'apps', 'openmw', 'mwrender', 'sky.cpp'), at = sky.indexOf('void SkyManager::createRain()');
  const rain = sky.slice(at, sky.indexOf('void SkyManager::destroyRain()'));
  srcMatch(rain, /depth = new SceneUtil::AutoDepth;\s*depth->setWriteMask\(false\);\s*stateset->setAttributeAndModes\(depth\);/);
  assert.ok(rain.indexOf('setAttributeAndModes(depth)') < rain.indexOf('recreateShaders(mRainNode)'));
});
