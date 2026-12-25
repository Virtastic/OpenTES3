// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2486: with the eye above the water the refraction no longer draws the sky ([Water] web refraction sky =
// false), which water.frag covers with the water's own colour. How much of it could still be seen is worked out
// here from water.frag's and fog.glsl's formulas; the engine half is read as text. Skips without openmw/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const OPENMW = join(import.meta.dirname, '..', '..', 'openmw');
const opts = existsSync(join(OPENMW, 'apps')) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (...p: string[]) => readFileSync(join(OPENMW, ...p), 'utf8');

test('the refraction leaves the sky out only while the eye is above the water, by the test the shader uses', opts, () => {
  const cpp = read('apps', 'openmw', 'mwrender', 'water.cpp');
  // the refraction's plane points down: a negative distance is an eye above the surface (water.frag cameraPos.z > 0)
  srcMatch(cpp, /mClipCullNode->setPlane\(osg::Plane\(osg::Vec3d\(0, 0, -1\), osg::Vec3d\(0, 0, waterLevel\)\)\);/);
  srcMatch(read('files', 'shaders', 'compatibility', 'water.frag'), /cameraPos\.z>0\.0/);
  srcMatch(cpp, /if \(\*mHiddenMask != 0 && mCullPlane->distance\(eyePoint\) < 0\)\s+cv->setTraversalMask\(traversalMask & ~\*mHiddenMask\);\s+traverse\(node, cv\);\s+cv->setTraversalMask\(traversalMask\);/);
  srcMatch(cpp, /if \(!Settings::water\(\)\.mWebRefractionSky\)\s+mClipCullNode->setHiddenMask\(Mask_Sky \| Mask_Sun\);/);
  assert.equal(cpp.match(/setHiddenMask\(Mask/g)?.length, 1, 'the refraction only: the reflection is the sky');
  // what no land covers shows the clear colour: the fog's, inherited from the main camera (webgpu-logic.test.ts, OT3-982)
  srcMatch(read('apps', 'openmw', 'mwrender', 'renderingmanager.cpp'), /mViewer->getCamera\(\)->setClearColor\(color\);/);
  srcMatch(read('files', 'settings-default.cfg'), /^web refraction sky = true$/m);
  srcMatch(read('components', 'settings', 'categories', 'water.hpp'), /mWebRefractionSky\{ mIndex, "Water", "web refraction sky" \}/);
});

test('a sky pixel of the refraction is at most 4% of what the player sees, so the change stays under one step of 255', opts, () => {
  const frag = read('files', 'shaders', 'compatibility', 'water.frag');
  const num = (name: string) => Number(new RegExp(`const float ${name} = ([\\d.]+);`).exec(frag)?.[1]);
  const VISIBILITY = num('VISIBILITY'), FADE = num('DEPTH_FADE');
  assert.ok(VISIBILITY > 0 && FADE > 0);
  srcMatch(frag, /float factor = DEPTH_FADE \* DEPTH_FADE \/ \(-0\.5 \* depthCorrection \+ 0\.5 - waterDepthDistorted \/ VISIBILITY\) \+ 0\.5 \* depthCorrection \+ 0\.5;/);
  // the sky sits at the far plane: depth = far - surface. Mirror (fresnel) left out: this is the most it can be.
  const share = (far: number, d: number) => {
    const c = Math.sqrt(1 + 4 * FADE * FADE), factor = (FADE * FADE) / (-0.5 * c + 0.5 - (far - d) / VISIBILITY) + 0.5 * c + 0.5;
    const fog = Math.min(1, Math.max(0, (d - 0.75 * far) / (0.25 * far))); // the page's land fog, clipped to the view distance
    const blend = Math.min(1, (far - d) / (0.1 * far)) ** 2;               // sky blending start = 0.9
    return (1 - Math.min(1, Math.max(0, factor))) * (1 - fog) * blend;
  };
  for (const far of [8192, 4096]) { // low's view distance, and the least the controller goes down to
    let most = 0;
    for (let d = 0; d < far; d += 8) most = Math.max(most, share(far, d));
    assert.ok(most < 0.04, `${far}: ${most}`);
    assert.ok(most * 0.1 * 255 < 1.05, `${far}: sky against fog colour, a tenth apart at the horizon`);
  }
});
