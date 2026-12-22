// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1874: with shadows off (sunless weather, an unshadowed interior, the water, sky, map and doll
// cameras) the programs still declare the shadow uniforms, and WebGPU reads them from the frame block
// every program shares. A member the state gives no value, but an earlier draw set, keeps the program's
// last value, and WebGPU can then keep no draw of any program (wgpu_scene.cpp recordKeptBlock). So
// a state without shadows must answer every uniform the shadow shaders declare. openmw/ is not in the
// peer image's server/ copy: the test skips there.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const UTIL = join(ROOT, 'openmw', 'components', 'sceneutil');
const SHADERS = join(ROOT, 'openmw', 'files', 'shaders', 'compatibility');
const opts = existsSync(UTIL) && existsSync(SHADERS) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (p: string): string => (existsSync(p) ? readFileSync(p, 'utf8') : '');

/** The value uniforms of a shadow shader; the per-map ones without their index, perspective maps left out. */
function shadowUniforms(src: string): string[] {
  const web = src.replace(/#if @perspectiveShadowMaps[\s\S]*?#endif/g, ''); // shadow.cpp: always 0 on the web
  return [...web.matchAll(/^\s*uniform\s+(\w+)\s+(\w+?)(@shadow_texture_unit_index)?;/gm)]
    .filter((m) => !m[1]!.startsWith('sampler'))
    .map((m) => m[2]!);
}

test('OT3-1874: a state without shadows answers every uniform the shadow shaders declare', opts, () => {
  const names = ['shadows_vertex.glsl', 'shadows_fragment.glsl'].flatMap((f) => shadowUniforms(read(join(SHADERS, f))));
  assert.ok(names.includes('shadowSpaceMatrix') && names.includes('maximumShadowMapDistance'), `found: ${names.join(' ')}`);
  const helper = read(join(UTIL, 'noshadowuniforms.hpp'));
  const missing = names.filter((n) => !helper.includes(`"${n}"`));
  assert.deepEqual(missing, [], 'uniforms no value is given');
  // no shadow at any distance: the fragment shader returns before it samples a map
  srcMatch(helper, /"maximumShadowMapDistance", 0\.00001f/);
  srcMatch(helper, /"shadowFadeStart", 0\.f/);
});

test('OT3-1874: both states without shadows use it', opts, () => {
  const technique = read(join(UTIL, 'mwshadowtechnique.cpp'));
  const start = technique.indexOf('_disabledDummyStateSet = new osg::StateSet;');
  srcMatch(technique.slice(start, technique.indexOf('cv.pushStateSet', start)),
    /addNoShadowUniforms\(\*_disabledDummyStateSet, numMaps\);/, 'the placeholder of shadows switched off');
  const shadow = read(join(UTIL, 'shadow.cpp'));
  const at = shadow.indexOf('void ShadowManager::disableShadowsForStateSet');
  srcMatch(shadow.slice(at, shadow.indexOf('ShadowManager::ShadowManager(', at)),
    /addNoShadowUniforms\(stateset, mShadowSettings->getNumShadowMapsPerLight\(\)\);/, 'the cameras drawn without shadows');
});

test('OT3-1874: a uniform that stops draws from being kept is named once in the log', opts, () => {
  const scene = read(join(ROOT, 'wasm-build', 'webgpu', 'wgpu_scene.cpp'));
  srcMatch(scene, /else if \(prog\.wasSet\(mem\.id\)\)\s*\{\s*recordFail = true;\s*noteUnkeepable\(mem\.id, mem\.m->reflection\.uniforms\[mem\.ui\]\.name\);/);
});
