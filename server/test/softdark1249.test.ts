// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1249 (?softdark=1): the game's 334 lights that darken took their light from everything, per pixel, so a wall near one
// had a round black hole. Now they take a share of the room's own light, softly. The shader's own function runs on the host.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { glslCut, hasGpp, runGlsl } from './glslhost';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (...p: string[]): string => readFileSync(join(ROOT, ...p), 'utf8');
const TREES = [['openmw', 'files', 'shaders'], ['fsroot', 'resources', 'shaders']];
const engine = { skip: existsSync(join(ROOT, 'openmw', 'components', 'sceneutil', 'webclamps.hpp')) ? false : 'no engine tree here' };

test('a light that darkens: darkest at its middle, never black, nothing at its radius, no edge; two together leave light too', { skip: engine.skip || (hasGpp ? false : 'no g++') }, () => {
  const strength = Number(/return (0\.\d+)f \* std::clamp\(std::max\(\{ red, green, blue \}\)/.exec(read('openmw', 'components', 'sceneutil', 'webclamps.hpp'))![1]);
  for (const tree of TREES) {
    const glsl = read(...tree, 'lib', 'light', 'util.glsl');
    const [share] = [runGlsl(`${glslCut(glsl, 'float fade(', 'fade')}\n${glslCut(glsl, 'float darkShare(', 'darkShare')}`,
      `for (int i = 0; i <= 64; ++i) std::printf("%.5f\\n", darkShare(${strength}f, 2.f * i, 128.f));`).map(Number)];
    assert.ok(Math.abs(share[0]! - (1 - strength)) < 1e-4 && share[0]! >= 0.1, `${tree[0]}: ${share[0]} of the room's light is left at the middle`);
    assert.equal(share[64], 1);
    for (let i = 1; i <= 64; i++) assert.ok(share[i]! >= share[i - 1]! && share[i]! - share[i - 1]! < 0.03, `${tree[0]}: soft at ${2 * i}`);
    // The page's darkest room has 0.25. What the light below zero left of it, half a radius away: nothing.
    assert.ok(0.25 - 1 / (3 * 0.5) < 0 && 0.25 * share[32]! * share[32]! > 0.05, `${tree[0]}: two at once, half way out`);
  }
});

test('both loops and the vertex one take it from the ambient light alone, before anything of a lamp is added for it', engine, () => {
  for (const tree of TREES) {
    const util = read(...tree, 'lib', 'light', 'util.glsl'), frag = read(...tree, 'lib', 'core', 'lighting_fragment_impl.glsl'), vert = read(...tree, 'lib', 'core', 'lighting_vertex_impl.glsl');
    const point = util.slice(util.indexOf('void calcPointLighting('));
    assert.match(point, /if \(light\.ambient\.x < 0\.0\)\s*\{\s*roomShare \*= darkShare\(-light\.ambient\.x, lightDistance, light\.radius\);\s*return;\s*\}[\s\S]*diffuseLight \+=/);
    assert.equal((frag.match(/ambientLight \*= roomShare;/g) ?? []).length, 2, 'doLighting and doLightingPbr');
    assert.match(frag, /roomShare \*= darkShare\(-light\.ambient\.x, lightDistance, light\.radius\);\s*continue;/);
    // The cap on the lamps that shine on people does not count what the darkness took.
    assert.match(frag, /vec3 sunAmbient = ambientLight;[\s\S]*dayCapPoint\(diffuseLight - sunDiffuse, sunDiffuse \+ sunAmbient \* roomShare\)/);
    assert.equal((vert.match(/ambientLight \*= roomShare;/g) ?? []).length, 1);
  }
});

test('the engine: only a light with the game\'s own mark, only with the switch on, kept from the effects\' list of lamps; off by default', engine, () => {
  const s = read('openmw', 'components', 'sceneutil', 'lightutil.cpp');
  assert.match(s, /if \(esmLight\.mNegative && Settings::shaders\(\)\.mWebSoftDarkness\)\s*\{[\s\S]*?diffuse = osg::Vec4f\(0, 0, 0, 1\);\s*light->setAmbient\(osg::Vec4f\(-strength, -strength, -strength, 1\)\);\s*lightSource->setRadius\(WebClamps::modellessReach\(/);
  assert.ok(s.indexOf('mWebSoftDarkness') < s.indexOf('lightSource->setLight(light);'), 'before the light source copies it');
  assert.match(read('openmw', 'components', 'sceneutil', 'lightmanager.cpp'), /getDiffuse\(\)\.x\(\) < 0\.f\s*\|\| light->getAmbient\(\)\.x\(\) < 0\.f\)\s*continue;/);
  assert.match(read('openmw', 'files', 'settings-default.cfg'), /\nweb soft darkness = false\n/);
});
