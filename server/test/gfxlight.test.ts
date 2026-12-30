// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The light, shadow and interior looks (children of OT3-1065). For each: what the page writes on each tier, that its
// own ?switch and the server's [fx] off list turn it off, that a native build and the sim peer keep it off, and the
// engine sites the look depends on. The maths runs in the host tests; the pictures are s2005's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import vm from 'node:vm';
import { srcMatch } from './srcassert';
import { withPageFns } from './pagecut';
import { FX_EFFECTS } from '../src/config';

const root = join(import.meta.dirname, '..', '..');
const engine = existsSync(join(root, 'openmw', 'files', 'data')) ? {} : { skip: 'openmw/ is not part of the server image' };
const page = existsSync(join(root, 'play', 'index.html')) ? {} : { skip: 'play/ is not part of the server image' };
const read = (...p: string[]): string => readFileSync(join(root, ...p), 'utf8');

// Compiles and runs wasm-build/<name>-hosttest/test.cpp against the engine's own header.
const gxx = existsSync(join(root, 'openmw', 'components')) && spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0
  ? {} : { skip: 'no openmw/ or no host g++' };
function hostTest(name: string, ...include: string[]): void {
  const dir = mkdtempSync(join(tmpdir(), `${name}-`));
  try {
    const exe = join(dir, name);
    execFileSync('g++', ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', ...['openmw', ...include].flatMap((d) => ['-I', join(root, d)]),
      join(root, 'wasm-build', `${name}-hosttest`, 'test.cpp'), '-o', exe], { stdio: ['ignore', 'pipe', 'pipe'] });
    const run = spawnSync(exe, [], { encoding: 'utf8', maxBuffer: 1 << 20 });
    assert.equal(run.status, 0, String(run.stdout).split('\n').filter((l) => l.startsWith('FAIL')).slice(0, 5).join('\n'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// The page's own settings writer, run with a query string (and the server's [fx] off list): "Section/key" -> value.
function pageSettings(search: string, fxOff: string[] = []): Map<string, string> {
  const html = read('play', 'index.html');
  const at = html.indexOf('var rW = (typeof window!==');
  const end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  assert.ok(at > 0 && end > at, 'index.html has the settings block');
  const ctx: Record<string, unknown> = {
    window: { __omwFxOff: fxOff }, navigator: { deviceMemory: 8, hardwareConcurrency: 8 }, location: { search },
    ENV: { OPENMW_MP_URL: 'wss://x/w/vvardenfell' }, append: () => {},
    StreamFS: { engineOpts: () => [], applySetting: (s: string) => s },
    OMW_FX_EFFECTS: [...FX_EFFECTS], // the page's list is the server's (fx-killlist.test.ts)
  };
  vm.runInNewContext(`${withPageFns(html, html.slice(at, end))}\nthis.__out = settingsCfg;`, ctx);
  const out = new Map<string, string>();
  let section = '';
  for (const line of String(ctx.__out).split('\n')) {
    const s = /^\[(.+)\]$/.exec(line.trim());
    if (s) { section = s[1]!; continue; }
    const kv = /^([^=]+?)\s*=\s*(.*)$/.exec(line);
    if (kv) out.set(`${section}/${kv[1]}`, kv[2]!);
  }
  return out;
}

test('OT3-2059: interior lamps carry an ambient share, smaller where no tone curve rolls it off', page, () => {
  const key = 'Shaders/web lamp ambient';
  for (const tier of ['mid', 'high']) assert.equal(pageSettings(`?tier=${tier}&hdr=1`).get(key), '0.12', `${tier} with the HDR scene`);
  assert.equal(pageSettings('?tier=high&lampamb=0.2').get(key), '0.2');
  assert.equal(pageSettings('?tier=high&lampamb=0.9').get(key), '0.3', 'capped');
  assert.equal(pageSettings('?tier=high&lampamb=0.2', ['lampamb']).get(key), '0.2', 'an explicit ?lampamb= wins');
});

test('OT3-2059: only an interior lamp one can see, at the flame\'s mean brightness; off outside the page', engine, () => {
  const s = read('openmw', 'components', 'sceneutil', 'lightutil.cpp');
  srcMatch(s, /if \(share > 0\.f && !isExterior && !esmLight\.mNegative\s*&& \(!esmLight\.mModelless \|\| isLavaLamp\(/); // lava with its look on (OT3-2792)
  srcMatch(s, /createLightSource\(esmLight, lightMask, isExterior, lampAmbient\(esmLight, isExterior\)\)/);
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb lamp ambient = 0\.0\n/);
  // A lamp fades out with distance whole. Its ambient has no controller to write it again each frame, so the fade starts
  // from the light's own, never from last frame's.
  srcMatch(read('openmw', 'components', 'sceneutil', 'lightmanager.cpp'),
    /light->setDiffuse\(light->getDiffuse\(\) \* fade\);\s*light->setSpecular\(light->getSpecular\(\) \* fade\);\s*light->setAmbient\(transform\.mLightSource->getOwnAmbient\(\) \* fade\);/);
  // The term the look relies on, in the shader both renderers run.
  for (const tree of [['openmw', 'files', 'shaders'], ['fsroot', 'resources', 'shaders']])
    srcMatch(read(...tree, 'lib', 'light', 'util.glsl'), /ambientLight \+= light\.ambient\.xyz \* attenuation;/);
});

test('OT3-1178: where the lamps send the shadows: host test of lampaim.hpp', gxx, () => hostTest('lampaim'));

test('OT3-1178: only the shadow map turns, the room keeps its light; no light is kept past its frame; off outdoors and outside the page', engine, () => {
  const rm = read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp');
  const fn = /void RenderingManager::updateLampShadows\(float dt\)\n {4}\{[\s\S]*?\n {4}\}\n/.exec(rm)?.[0] ?? '';
  srcMatch(fn, /if \(!Settings::shaders\(\)\.mWebLampShadow/);
  srcMatch(fn, /mShadowManager->setIndoorLight\(/);
  assert.ok(!/mSunLight|setSunPos|setSunVec/.test(fn), 'the directional light itself is not touched');
  srcMatch(rm, /updateLampShadows\(paused \? 0\.f : dt\);/);
  const sh = read('openmw', 'components', 'sceneutil', 'shadow.cpp');
  srcMatch(sh, /void ShadowManager::enableOutdoorMode\(\)\s*\{\s*mOutdoors = true;\s*mShadowTechnique->setCastDirection\(\{\}\);/);
  srcMatch(read('openmw', 'components', 'sceneutil', 'mwshadowtechnique.cpp'),
    /ld->setLightData\([^;]*\);\s*if \(ld->directionalLight && mCastDirection\.length2\(\) > 0\.0\)\s*ld->lightDir = mCastDirection;/);
  srcMatch(read('openmw', 'components', 'sceneutil', 'lightmanager.cpp'), /mLampSum\.add\(\{ pos\.x\(\), pos\.y\(\), pos\.z\(\) \}, lightSource->getLampStrength\(\),/);
  assert.ok(!/LightSource|\*\s*m[A-Z]/.test(read('openmw', 'components', 'sceneutil', 'lampaim.hpp').replace(/\/\/.*$/gm, '')), 'the sum holds numbers, not lights');
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb lamp shadow = false\n/);
});

test('OT3-1178: no hard line where a body turns from the lamp: host test of lampbias.glsl', gxx, () => hostTest('lampbias'));

test('OT3-1178: the shadow look-up moves toward the lamp only in a room lit by lamps, for a vertex, never a pixel or a shader key', engine, () => {
  const strip = (t: string): string => t.replace(/^(\/\/ (?:Modified by|See WASM).*\n)+/, '');
  for (const f of ['compatibility/shadows_vertex.glsl', 'lib/light/lampbias.glsl'])
    assert.equal(strip(read('openmw', 'files', 'shaders', f)), strip(read('fsroot', 'resources', 'shaders', f)), `${f}: the two shader trees match`);
  const vert = read('openmw', 'files', 'shaders', 'compatibility', 'shadows_vertex.glsl');
  srcMatch(vert, /#if SHADOWS\n[^]*?uniform float shadowLampBias;[^]*?#include "lib\/light\/lampbias\.glsl"\n#endif/);
  srcMatch(vert, /#if SHADOWS\n(?:\s*\/\/.*\n)*\s*if \(shadowLampBias > 0\.0\)\s*viewPos\.xyz \+= lampShadowOffset\(viewNormal, vec3\(shadowSpaceMatrix0\[0\]\.z, shadowSpaceMatrix0\[1\]\.z, shadowSpaceMatrix0\[2\]\.z\), shadowLampBias\);\s*vec4 shadowOffset;/, 'before any map is looked up');
  assert.ok(!/@/.test(read('openmw', 'files', 'shaders', 'lib', 'light', 'lampbias.glsl')), 'no define, so no shader key');
  srcMatch(read('openmw', 'files', 'shaders', 'CMakeLists.txt'), /lib\/light\/lampbias\.glsl/);
  // 0 outdoors, with ?lampshadow=0 and on the peer: nothing calls setIndoorLight there
  const sh = read('openmw', 'components', 'sceneutil', 'shadow.cpp');
  srcMatch(sh, /mLampBias\(new osg::Uniform\("shadowLampBias", 0\.f\)\)/);
  srcMatch(sh, /shadowedState->addUniform\(mLampBias\);/);
  srcMatch(sh, /void ShadowManager::enableOutdoorMode\(\)[^]{0,120}?mLampBias->set\(0\.f\);/);
  srcMatch(sh, /void ShadowManager::setIndoorLight[^]*?if \(mOutdoors\)\s*return;[^]*?mLampBias->set\(LampAim::sOwnShade\);/);
  // one float in the block every program shares: it still fits one 512-byte slice
  srcMatch(read('wasm-build', 'webgpu', 'wgsl-prep.mjs'), /\['shadowLampBias', 'float'\],\n {2}\],/);
});

test('OT3-1672: no shadows indoors on low, as they were on medium and high; ?indoorshadow=0|1 decides for one boot', page, () => {
  const key = 'Shadows/enable indoor shadows';
  for (const tier of ['low', 'mid', 'high']) {
    assert.equal(pageSettings(`?tier=${tier}`).get(key), tier === 'low' ? 'false' : undefined, tier);
    assert.equal(pageSettings(`?tier=${tier}&indoorshadow=1`).get(key), undefined, `${tier} ?indoorshadow=1`);
    assert.equal(pageSettings(`?x=1&indoorshadow=0&tier=${tier}`).get(key), 'false', `${tier} ?indoorshadow=0`);
  }
  assert.deepEqual(['low', 'mid'].map((t) => pageSettings(`?tier=${t}&indoorshadow=01`).get(key)), ['false', undefined], 'not a value of the switch: the tier decides');
});

test('OT3-1672: the engine default the page leaves alone: indoor shadows on', engine, () => {
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nenable indoor shadows = true\n/);
});

test('OT3-1133: contact shadows leave the post chain string alone; ?contact=1 works on low', page, () => {
  const key = 'Post Processing/web contact shadows';
  assert.equal(pageSettings('?tier=low&contact=1').get(key), 'true');
  assert.equal(pageSettings('?tier=high').get('Post Processing/chain'), 'ssao,godrays,adjustments', 'the chain string is as it was');
});

test('OT3-1133: the engine draws contact shadows before the chain, as an internal technique; off outside the page', engine, () => {
  srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'postprocessor.cpp'),
    /if \(Settings::postProcessing\(\)\.mWebContactShadows\)\s*\{\s*auto technique = loadTechnique\(sContactTechnique\);\s*technique->setInternal\(true\);\s*mTechniques\.push_back[^]*?for \(const std::string& techniqueName : Settings::postProcessing\(\)\.mChain/);
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb contact shadows = false\n/);
});
