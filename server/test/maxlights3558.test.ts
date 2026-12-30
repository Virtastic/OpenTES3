// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3558: with stable light sets (OT3-1513) the state set of a light list is kept while something uses it, and its
// LightBuffer has room for the "max lights" of the moment it was made. Raising the number in Options (WebGL2; greyed
// out on WebGPU) left the kept ones too small: the lamps beyond the old number were dropped, and still counted.
// LightManager needs a linked OSG, so this reads the source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const LM = join(import.meta.dirname, '..', '..', 'openmw', 'components', 'sceneutil', 'lightmanager.cpp');
const opts = existsSync(LM) ? {} : { skip: 'openmw/ is not part of the server image' };

/** The function that starts at `head`, up to the brace that ends it (four spaces in), without its comments. */
function body(head: string): string {
  const src = readFileSync(LM, 'utf8');
  const at = src.indexOf(head);
  assert.ok(at > 0, `${head} is in lightmanager.cpp`);
  return src.slice(at, src.indexOf('\n    }\n', at)).replace(/\/\/.*$/gm, '');
}

test('OT3-3558: a new number of lights lets go of the light sets made for the old one', opts, () => {
  srcMatch(body('void LightManager::updateMaxLights(int maxLights)'),
    /setMaxLights\(maxLights\);\s*mLightListStateSetCache\.clear\(\);/, 'updateMaxLights clears the kept sets');
});

test('OT3-3558: why it must: a kept set gets its size once, and is kept over the frames', opts, () => {
  srcMatch(body('osg::ref_ptr<osg::StateSet> LightManager::getLightListStateSet('),
    /if \(!entry\.mStateSet\)\s*\{[^}]*entry\.mData = generateLightBufferUniform\(\);/, 'made with the set');
  srcMatch(body('void LightManager::update(size_t frameNum)'), /if \(mStableLightSets\)\s*\{[\s\S]*return;\s*\}\s*mLightListStateSetCache\.clear\(\);/,
    'only the old way clears them every frame');
});
