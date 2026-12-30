// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1175 (O1): under a sunless sky there are no hard sun shadows. The weather's Glare_View (OT3-1187
// already feeds it to the shadow manager) splits the sun's light in the lighting shader into a shadowed
// direct part and an unshadowed sky part (lib/light/skylight.glsl). The maths is compiled and run on the
// host (wasm-build/skylight-hosttest); the rest pins the wiring on both renderers and the A/B switch.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const p = (...a: string[]): string => join(root, ...a);
const hostTest = p('wasm-build', 'skylight-hosttest', 'test.cpp');
const there = existsSync(hostTest) && existsSync(p('openmw', 'files', 'shaders'));
const skip = there ? {} : { skip: 'openmw/ is not part of the server image' };
const hasGxx = spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0;
const read = (...a: string[]): string => readFileSync(p(...a), 'utf8');
const strip = (s: string): string => s.replace(/^\/\/ Modified by[^\n]*\n\/\/ See WASM_ADAPTATIONS[^\n]*\n/, '');

test('OT3-1175: the host test of the sky-light split passes (d = 1 bit-for-bit, d = 0 no shadow edge, old code 2.2x)', there && hasGxx ? {} : { skip: 'no openmw/ or no host g++' }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'skylight-'));
  try {
    const exe = join(dir, 'skylight');
    execFileSync('g++', ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', hostTest, '-o', exe], { stdio: ['ignore', 'pipe', 'pipe'] });
    const run = spawnSync(exe, [], { encoding: 'utf8', maxBuffer: 1 << 20 });
    const out = String(run.stdout ?? '');
    assert.equal(run.status, 0, out.split('\n').filter((l) => l.startsWith('FAIL')).slice(0, 5).join('\n'));
    srcMatch(out, /0 failure\(s\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('OT3-1175: both shader trees split the sun behind @weatherLight, the shadow map only on the direct share', skip, () => {
  for (const [file, header] of [[p('openmw', 'files', 'shaders'), true], [p('fsroot', 'resources', 'shaders'), false]] as const) {
    void header;
    const imp = readFileSync(join(file, 'lib', 'core', 'lighting_fragment_impl.glsl'), 'utf8');
    srcMatch(imp, /#if @weatherLight\n#include "lib\/light\/skylight\.glsl"\n[^]*?uniform float sunDirectness;\n#endif\nuniform mat4 osg_ViewMatrix;\n#endif/);
    srcMatch(imp, /#if @weatherLight\n[^]*?vec3 viewUp = worldUp\(\(osg_ViewMatrix \* vec4\(0\.0, 0\.0, 1\.0, 0\.0\)\)\.xyz\);\n\s*diffuseLight = sunSkySplit\(diffuseLight, sun\.diffuse\.xyz, shadowing, sunDirectness, viewNormal, viewUp\);\n(?:\s*ambientLight \*= shadeShape[^\n]*\n)?#else\n\s*diffuseLight \*= shadowing;\n#endif\n\s*specularLight \*= shadowing;/);
  }
  assert.equal(strip(read('openmw', 'files', 'shaders', 'lib', 'light', 'skylight.glsl')), read('fsroot', 'resources', 'shaders', 'lib', 'light', 'skylight.glsl'), 'the two trees carry one file');
  assert.equal(strip(read('openmw', 'files', 'shaders', 'lib', 'core', 'lighting_fragment_impl.glsl')), read('fsroot', 'resources', 'shaders', 'lib', 'core', 'lighting_fragment_impl.glsl'));
  srcMatch(read('openmw', 'files', 'shaders', 'CMakeLists.txt'), /lib\/light\/skylight\.glsl/);
  srcMatch(read('openmw', 'files', 'shaders', 'lib', 'light', 'skylight.glsl'), /direct \* \(shadowing \* directness\) \+ sunColour \* \(SKYLIGHT_FILL \* hemisphere \* \(1\.0 - directness\)\)/);
});

test('OT3-1175: the uniform and the define are fed from the weather and the setting, interiors keep the sun whole', skip, () => {
  const rm = read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp');
  srcMatch(rm, /globalDefines\["weatherLight"\] = Settings::shaders\(\)\.mWeatherLight \? "1" : "0";/);
  srcMatch(rm, /const float beam = Settings::shaders\(\)\.mWeatherLight \? directness : 1\.f;\s*mSharedUniformStateUpdater->setSunDirectness\(beam\);/);
  // OT3-2791: highlights keep the cell's own colour (`specular`, the diffuse as recorded) when the room's shape takes from it.
  srcMatch(rm, /setSunColour\(diffuse, specular, 1\.f\);[^]*?mSharedUniformStateUpdater->setSunDirectness\(1\.f\);/, 'an interior resets it');
  // the value is the interpolated Glare_View, never the night glareFade (Clear nights keep moon shadows)
  srcMatch(read('openmw', 'apps', 'openmw', 'mwworld', 'weather.cpp'), /float directness = mResult\.mGlareView;[^]*?setSunDirectness\(directness\)/);
  const su = read('openmw', 'components', 'sceneutil', 'stateupdater.cpp');
  srcMatch(su, /new osg::Uniform\("sunDirectness", 1\.f\)/);
  srcMatch(su, /setIfChanged\(stateset->getUniform\("sunDirectness"\), mSunDirectness\);/);
  srcMatch(read('openmw', 'components', 'settings', 'categories', 'shaders.hpp'), /SettingValue<bool> mWeatherLight\{ mIndex, "Shaders", "weather light" \};/);
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweather light = true\n/);
  srcMatch(read('openmw', 'components', 'shader', 'shadermanager.cpp'), /\{ "weatherLight", "0" \}/, 'tools that never set it keep the old light');
  assert.ok(!/weatherLight|SkyLight|setSunDirectness/.test(read('openmw', 'components', 'sceneutil', 'mwshadowtechnique.cpp')), 'the light-space fit is untouched');
  assert.ok(!/ssao|occlusion/i.test(read('openmw', 'files', 'shaders', 'lib', 'light', 'skylight.glsl')), 'the AO side is OT3-1192');
});

test('OT3-1175: the page switch ?wxlight=0 writes [Shaders] weather light = false, the default writes nothing', skip, () => {
  const page = read('play', 'index.html');
  srcMatch(page, /\/\[\?&\]wxlight=\(\[01\]\)\(\?:&\|\$\)\/\.test\(location\.search\) \? 'weather light = ' \+ \(RegExp\.\$1 === '1' \? 'true' : 'false'\)/);
});

test('OT3-1175: WebGPU bakes the define on; the corpus carries the split and the setting-off state is the uniform', skip, () => {
  const perm = read('wasm-build', 'webgpu', 'permutations.mjs');
  srcMatch(perm, /sceneDither: '0', weatherLight: '0',/);
  srcMatch(perm, /sceneDither: '1',[^]*?weatherLight: '1',\n[^]*?\}\);/);
});

test('a hidden sun has no highlight: its strength follows the beam, once, after the colour and the moon are set', skip, () => {
  const rm = read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp'), w = read('openmw', 'apps', 'openmw', 'mwworld', 'weather.cpp');
  const body = (name: string): string => { const i = rm.indexOf(`void RenderingManager::${name}(`); return rm.slice(i, rm.indexOf('\n    }', i)); };
  srcMatch(body('setSunDirectness'), /mSunLight->setSpecular\(osg::Vec4f\(specular\.x\(\) \* beam, specular\.y\(\) \* beam, specular\.z\(\) \* beam, specular\.w\(\)\)\);/);
  srcNoMatch(body('setMoonLight'), /getSpecular\(\) \* directness/);
  const order = ['setSunColour(', 'setMoonLight(', 'setSunDirectness('].map((c) => w.indexOf(`mRendering.${c}`));
  assert.ok(order[0]! > 0 && order[0]! < order[1]! && order[1]! < order[2]!, String(order));
});

test('OT3-2884: the ambient light has a shape outdoors with ?shadeshape=1 alone; rooms, the map and the figure keep 1, which is no change', skip, () => {
  for (const tree of [['openmw', 'files', 'shaders'], ['fsroot', 'resources', 'shaders']]) {
    const imp = read(...tree, 'lib', 'core', 'lighting_fragment_impl.glsl');
    // The sun's own ambient light, before the lamps add theirs, in both light loops.
    srcMatch(imp, /calcDirectionalLighting\(sun,[^;]*;\n[^]*?ambientLight \*= shadeShape\(sun\.ambient\.w, sunDirectness, viewNormal, viewUp, normalize\(sun\.position\.xyz\)\);[^]*?vec3 sunAmbient = ambientLight;/);
    srcMatch(imp, /ambientLight \+= sun\.ambient\.xyz;[^]*?ambientLight \*= shadeShape\(sun\.ambient\.w, sunDirectness, viewNormal, viewUp, sunDir\);[^]*?ambientLight \+= light\.ambient\.xyz/);
    assert.equal(imp.match(/shadeShape\(/g)?.length, 2);
  }
  const rm = read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp');
  srcMatch(rm, /setAmbient\(osg::Vec4f\(color\.x\(\), color\.y\(\), color\.z\(\), 1\.f \+ mShadeShape\)\);/);
  srcMatch(rm, /setWebDayCap\(0\.f\);\s+setShadeShape\(0\.f\);/, 'a room, whatever the setting');
  assert.equal(rm.match(/setShadeShape\(Settings::shaders\(\)\.mWebShadeShape\)/g)?.length, 1, 'under the weather');
  // The two cameras with a sun of their own hand it down as it is.
  for (const f of ['localmap.cpp', 'characterpreview.cpp']) {
    const ambients = [...read('openmw', 'apps', 'openmw', 'mwrender', f).matchAll(/setAmbient\(osg::Vec4f?\(([^;]*)\)\);/g)].map((m) => m[1]!);
    assert.ok(ambients.length > 0, f);
    for (const a of ambients) srcMatch(a, /, 1(?:\.0?f?)?$/, `${f}: ${a}`);
  }
  srcMatch(read('openmw', 'components', 'sceneutil', 'lightmanager.cpp'), /if \(ambient\.w\(\) != 1\.f && isMirrored\(\*viewMatrix\)\)\s+ambient\.w\(\) = -ambient\.w\(\);/);
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb shade shape = 0\n/);
});

test('OT3-3579: with ?shadeshape=1 the land in the water\'s mirror is lit from above, and rain wets its ground, not its undersides', skip, () => {
  for (const tree of [['openmw', 'files', 'shaders'], ['fsroot', 'resources', 'shaders']]) {
    const imp = read(...tree, 'lib', 'core', 'lighting_fragment_impl.glsl');
    srcMatch(imp, /vec3 worldUp\(vec3 viewUp\)\n\{\n#if @weatherLight\n\s+return skyOverhead\(sun\.ambient\.w, viewUp\);\n#else\n\s+return viewUp;\n#endif\n\}/);
    // Both light loops, and nobody takes the main camera's up as it is.
    assert.equal(imp.match(/vec3 viewUp = worldUp\(\(osg_ViewMatrix \* vec4\(0\.0, 0\.0, 1\.0, 0\.0\)\)\.xyz\);/g)?.length, 2);
    assert.equal(imp.match(/osg_ViewMatrix \*/g)?.length, 2);
    srcMatch(read(...tree, 'lib', 'core', 'fragment.h.glsl'), /\nvec3 worldUp\(vec3 viewUp\);\n/);
    for (const f of ['objects.frag', 'terrain.frag', 'terrain_layers.frag']) {
      const frag = read(...tree, 'compatibility', f);
      srcMatch(frag, /vec3 pbrUp = worldUp\(passPbrUp\);[^]*?pbrWetness\(viewNormal, pbrUp\)[^]*?pbrAmbientSpecular\([^;]*viewNormal, pbrUp, pbrF0v, pbrRough\)/, f);
      assert.equal(frag.match(/passPbrUp/g)?.length, 2, `${f}: declared, and read in that one place`);
    }
  }
});
