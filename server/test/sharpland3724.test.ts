// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3724: on medium, and on high with built-in graphics, the land from 8,192 units on has its real textures, not a picture of a whole cell (?sharpland=1, off).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { bootPage } from './outdoorpage';

const REPO = join(import.meta.dirname, '..', '..'), TERRAIN = join(REPO, 'openmw', 'components', 'terrain');
const opts = existsSync(TERRAIN) && existsSync(join(REPO, 'play', 'index.html')) ? {} : { skip: 'the engine and the page are not part of the server image' };
const level = (q: string): string | undefined => bootPage(`?stream${q}`).cfg.get('Terrain/composite map level');

test('off: nothing is written; on: pieces of one cell keep their layers; ?complevel= wins', opts, () => {
  for (const tier of ['low', 'mid', 'high']) {
    assert.equal(level(`&tier=${tier}`), tier === 'mid' ? '1' : undefined, `${tier}: on for medium (the maintainer, 2026-12-27)`);
    assert.equal(level(`&tier=${tier}&sharpland=0`), undefined, tier);
    assert.equal(level(`&tier=${tier}&sharpland=1`), '1', tier);
  }
  assert.equal(level('&tier=mid&sharpland=1&complevel=0'), '0');
  srcMatch(readFileSync(join(TERRAIN, 'chunkmanager.cpp'), 'utf8'), /bool useCompositeMap = chunkSize >= mCompositeMapLevel;/);
  srcMatch(readFileSync(join(REPO, 'openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp'), 'utf8'), /const float compMapLevel = static_cast<float>\(std::pow\(2, compMapPower\)\);/);
});

test('where it helps: on medium, and on high with built-in graphics, the picture is drawn too large; on high with a card it is not; neither sees a piece of two cells', opts, () => {
  // how many screen pixels (1,080 lines) one texel of the picture covers where such pieces begin
  const mid = bootPage('?stream&tier=mid').cfg, high = bootPage('?stream&tier=high').cfg, builtIn = bootPage('?stream', { gl: 'ANGLE (Intel, Intel(R) UHD Graphics 630, OpenGL 4.6)' }).cfg;
  const magnified = (cfg: Map<string, string>): number => {
    const texel = 8192 / Number(cfg.get('Terrain/composite map resolution') ?? 512);
    return texel * (540 / Math.tan(Math.PI / 6)) / (8192 * Number(cfg.get('Terrain/lod factor')));
  };
  assert.ok(magnified(high) < 1, String(magnified(high)));
  // RenderingManager stretches the distance the land is built to by the field of view (60 degrees)
  for (const cfg of [mid, builtIn]) {
    assert.ok(magnified(cfg) > 1.7 && magnified(cfg) < 1.9, String(magnified(cfg)));
    assert.ok(Number(cfg.get('Camera/viewing distance')) / Math.cos(Math.PI / 6) < 2 * 8192);
  }
});

test('the far pieces ask for no relief map: the shader has faded it to nothing where they begin, and without it four textures are one draw', opts, () => {
  const cpp = readFileSync(join(TERRAIN, 'chunkmanager.cpp'), 'utf8'), frag = readFileSync(join(REPO, 'openmw', 'files', 'shaders', 'compatibility', 'terrain.frag'), 'utf8');
  srcMatch(cpp, /if \(!forCompositeMap && chunkSize < 1\.f && !it->mNormalMap\.empty\(\)\)\s*textureLayer\.mNormalMap = mTextureManager->getTexture\(it->mNormalMap\);\s*textureLayer\.mParallax = it->mParallax && textureLayer\.mNormalMap;/);
  srcMatch(frag, /normal\.xy \* \(1\.0 - smoothstep\(6000\.0, 8192\.0, euclideanDepth\)\)/);
});
