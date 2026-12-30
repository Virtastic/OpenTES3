// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2654, the second half: when a change of weather ends, the picture that was faded in becomes the current one. It was
// read, uploaded and given its mips a second time in that frame; now the layer hands it over (SkyManager::setWeather).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SKY = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwrender', 'sky.cpp');
const skip = existsSync(SKY) ? false : 'openmw/ is not in this build context';

test('OT3-2654: the end of a change of weather reads no cloud picture', { skip }, () => {
  const cpp = readFileSync(SKY, 'utf8');
  const from = cpp.indexOf('const auto loadClouds'), to = cpp.indexOf('if (mCloudBlendFactor != weather.mCloudBlendFactor)');
  assert.ok(from > 0 && to > from, 'setWeather: both cloud layers read their picture through loadClouds');
  const part = cpp.slice(from, to);
  const current = part.indexOf('if (mClouds != weather.mCloudTexture)'), next = part.indexOf('if (mNextClouds != weather.mNextCloudTexture)');
  // The current layer looks at the next one before that is told its new picture, or there is nothing left to hand over.
  assert.ok(current > 0 && next > current, 'the current layer comes first');
  assert.ok(/fadedIn = mClouds == mNextClouds && mNextCloudUpdater->getTexture\(\) != nullptr;\s+mCloudUpdater->setTexture\(fadedIn \? mNextCloudUpdater->getTexture\(\) : loadClouds\(mClouds\)\);/
    .test(part.slice(current, next)), 'the same picture is handed over');
  assert.equal(part.split('getImage(').length - 1, 1, 'one place reads a cloud picture');
});
