// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2095: Options > Video "Texture filtering" and "Anisotropy" change the osg::Texture objects in place. On
// WebGL2 the next bind applies that; the WebGPU bridge keeps each texture's sampler with its upload, under a
// stamp of size, image and modified count, so the two options did nothing until a texture was loaded again.
// Skips when wasm-build/ or openmw/ is absent (the server image).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const BRIDGE = join(ROOT, 'wasm-build', 'webgpu', 'osg', 'osg_wgpu_bridge.cpp');
const RM = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp');
const opts = existsSync(BRIDGE) && existsSync(RM) ? {} : { skip: 'wasm-build/ or openmw/ is not part of the server image' };
const fn = (src: string, sig: string): string => {
  const at = src.indexOf(sig);
  assert.ok(at >= 0, `${sig} is gone`);
  return src.slice(at, src.indexOf('\n    }\n', at));
};

test('OT3-2095: a change of the texture filter reaches the samplers of the textures WebGPU already has', opts, () => {
  const apply = fn(readFileSync(RM, 'utf8'), 'void RenderingManager::updateTextureFiltering()');
  const told = apply.search(/#ifdef OMW_WEBGPU\s*\n[^#]*WebGpu::textureFiltersChanged\(\);\s*\n#endif/);
  assert.ok(told > 0, 'the bridge is told');
  // After every cache has its new filter: the scene's textures, the terrain's and the water's.
  for (const change of ['setFilterSettings(', 'mTerrain->updateTextureFiltering();', 'mWater->processChangedSettings({});'])
    assert.ok(apply.indexOf(change) > 0 && apply.indexOf(change) < told, `${change} comes first`);
  const bridge = readFileSync(BRIDGE, 'utf8');
  const changed = fn(bridge, 'void textureFiltersChanged()');
  srcMatch(changed, /for \(auto& \[tex, entry\] : gTextures\)/);
  srcMatch(changed, /const SamplerDesc now = samplerOf\(\*tex\);/);
  srcMatch(changed, /entry\.src\.sampler = now;/);
  // Nothing is uploaded again: the version stays, only what was bound with the old sampler is dropped.
  assert.doesNotMatch(changed, /version|stamp/);
  srcMatch(changed, /if \(changed\)\s*Scene::instance\(\)\.samplersChanged\(\);/);
  const scene = readFileSync(join(ROOT, 'wasm-build', 'webgpu', 'wgpu_scene.cpp'), 'utf8');
  srcMatch(fn(scene, 'void Scene::samplersChanged()'), /\+\+mImpl->texGen;/);
  // texGen is what the kept texture groups, the last bind and the kept draws are checked against.
  srcMatch(scene, /tp->memo\.find\(tp->now\.data\(\), n, texGen, bindGroupEpoch\)/);
  srcMatch(scene, /k\.texGen == texGen\)/); // keptHolds
});
