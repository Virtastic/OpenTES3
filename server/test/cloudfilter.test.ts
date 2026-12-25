// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1292: both cloud pictures (this weather's and the next one's) get the game's anisotropic filter.
// Skips without openmw/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const SKY = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwrender', 'sky.cpp');

test('OT3-1292: each cloud texture is filtered before the clouds take it', existsSync(SKY) ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const parts = readFileSync(SKY, 'utf8').split('osg::ref_ptr<osg::Texture2D> cloudTex').slice(1);
  assert.equal(parts.length, 2, 'this weather and the next');
  for (const [i, p] of parts.entries()) {
    const filter = p.indexOf('mSceneManager->applyFilterSettings(cloudTex);'), taken = p.indexOf('setTexture(std::move(cloudTex))');
    assert.ok(filter > 0 && taken > filter, `cloud texture ${i + 1}`);
  }
});
