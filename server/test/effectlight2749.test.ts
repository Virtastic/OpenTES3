// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2749: the flat shapes of a spell effect are drawn no brighter than their texture, as its particles already are
// (OT3-1188): white effect light, emission and sun add up to 2 and more, and the web build had no stop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const root = join(import.meta.dirname, '..', '..');
const read = (...p: string[]) => readFileSync(join(root, 'openmw', ...p), 'utf8');
const opts = existsSync(join(root, 'openmw', 'components')) ? {} : { skip: 'openmw/ is not part of the server image' };

/** clampLighting as the preprocessor leaves it for a surface that is not a particle, run on the CPU. */
function clampOf(light: number, webDayCap: number): number {
  const src = read('files', 'shaders', 'lib', 'light', 'clamp.glsl');
  const fn = src.slice(src.indexOf('void clampLighting('), src.indexOf('// OT3-1269'));
  const body = /#else\n([\s\S]*?)#endif/.exec(fn)?.[1];
  assert.ok(body, 'the branch without @clamp');
  const js = body.replace(/\/\/[^\n]*/g, '').replace(/vec3\(([\d.]+)\)/g, '$1').replace(/\b(max|min)\(/g, 'Math.$1(');
  return new Function('lighting', 'webDayCap', `${js}; return lighting;`)(light, webDayCap) as number;
}

test('the shader: at 2 the light stops at 1, indoors (0) and on a lamp-only day cap (1) it does not', opts, () => {
  // emission 1 and white effect light 1, no sun: most flat shapes of the retail effects
  assert.equal(clampOf(2, 0), 2, 'indoors, without the effect\'s own value');
  assert.equal(clampOf(2, 1), 2);
  assert.equal(clampOf(2, 2), 1);
  assert.equal(clampOf(0.4, 2), 0.4, 'a dim effect is not raised');
});

test('the engine: both kinds of effect and the bolts carry the value, with the particles\' switch', opts, () => {
  const lm = read('components', 'sceneutil', 'lightmanager.cpp');
  const fn = lm.slice(lm.indexOf('void capEffectLight('), lm.indexOf('LightManager* findLightManager('));
  srcMatch(fn, /#ifdef __EMSCRIPTEN__[\s\S]*if \(Settings::shaders\(\)\.mWebParticleClamp\)\s*stateset->getOrCreateUniform\("webDayCap", osg::Uniform::FLOAT\)->set\(sFlameGlow \? WebClamps::sSpellGlow : 2\.f\);[\s\S]*#endif/);
  for (const f of ['effectmanager.cpp', 'animation.cpp'])
    srcMatch(read('apps', 'openmw', 'mwrender', f), /if \(useAmbientLight\)\s*\{[^}]*configureSunAmbientOverride\([^;]*;\s*SceneUtil::capEffectLight\(node->getOrCreateStateSet\(\)\);\s*\}/, f);
  const pm = read('apps', 'openmw', 'mwworld', 'projectilemanager.cpp');
  const make = pm.slice(pm.indexOf('void ProjectileManager::createModel('), pm.indexOf('void ProjectileManager::update(State'));
  const lit = make.indexOf('if (createLight)'), cap = make.indexOf('SceneUtil::capEffectLight(state.mNode->getOrCreateStateSet());');
  assert.ok(lit > 0 && cap > lit && cap < make.indexOf('state.mNode->addCullCallback('), 'bolts only: an arrow keeps the light of the place');
});

test('WebGPU: the value is read per object, not once a frame', opts, (t) => {
  const prep = join(root, 'wasm-build', 'webgpu', 'wgsl-prep.mjs');
  if (!existsSync(prep)) return t.skip('wasm-build/ absent');
  const s = readFileSync(prep, 'utf8'), from = s.lastIndexOf('[', s.indexOf("['sun_position', 'vec4']") - 1);
  const list = s.slice(from, s.indexOf('];', from));
  srcMatch(list, /'sun_ambient'/, 'the list of what the whole frame shares');
  assert.ok(!list.includes('webDayCap'), 'or every effect would get the scene\'s value');
});
