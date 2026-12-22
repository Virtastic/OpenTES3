// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2213: up close an even material (rock, soil, wood, plaster) shows its own grain instead of a blur: the texture's fine
// structure again, four times smaller. On for mid and high (outdoorlooks.test.ts holds the tiers); ?grain=0|1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { bootPage } from './outdoorpage';
import { glslCut, hasGpp, runGlsl } from './glslhost';
import { srcMatch, srcNoMatch } from './srcassert';

const ROOT = join(process.cwd(), '..');
const opts = existsSync(join(ROOT, 'openmw', 'files', 'shaders')) ? {} : { skip: 'openmw/ is not part of the server image' };
const page = existsSync(join(ROOT, 'play', 'index.html')) && existsSync(join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs')) ? opts : { skip: 'play/ and wasm-build/ are not part of the server image' };
const gpp = hasGpp ? opts : { skip: 'no g++' };
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');

test('OT3-2213: the list holds whole names, and nothing that shows a small copy of itself', opts, () => {
  const yaml = read('openmw', 'files', 'data', 'materials', 'materials.yaml');
  const names = [...(/^grain:\n((?: {2}- .*\n)+)/m.exec(yaml)?.[1] ?? '').matchAll(/- (.*)/g)].map((m) => m[1]!);
  assert.ok(names.length > 150, `${names.length} names`);
  assert.deepEqual(names.filter((n) => !/^tx_[a-z0-9_]+$/.test(n)), []);
  assert.deepEqual(names.filter((n) => /brick|tile|panel|banner|door|window|wall_stone|stonewall|_small$|^tx_[abcw]_/.test(n)), []);
  // Looked at with the grain on and taken out: letters, carving, rivets, barnacles, cracks, a seam, snow and ice.
  const out = ['tx_mh_floor_02', 'tx_mh_wall_03', 'tx_daed_stone_02', 'tx_dwrv_rustpipe00', 'tx_dwrv_floor00', 'tx_dwe_floor00', 'tx_wood_hull13', 'tx_ai_mudflats_01',
    'tx_bm_ice_03', 'tx_bm_icelayer_01', 'tx_bm_snow_01', 'tx_sewer_wall_01', 'tx_pit_concretefloor', 'tx_bc_rock_04', 'tx_stone_base_07'];
  assert.deepEqual(names.filter((n) => out.includes(n)), []);
  // What the before and after pictures show (s2009 grain-*, s2005 arrille-wall): without these they show nothing.
  for (const n of ['tx_hlaalu_wall2_02', 'tx_wood_wethered', 'tx_wood_docks_01', 'tx_bc_moss', 'tx_bc_mud', 'tx_wall_plaster_interior', 'tx_stone_plain_01']) assert.ok(names.includes(n), n);
});

test('OT3-2213: both ground shaders and the objects shader apply it after the texture read, with no define', opts, () => {
  for (const tree of [['openmw', 'files', 'shaders'], ['fsroot', 'resources', 'shaders']]) {
    const grain = read(...tree, 'lib', 'material', 'grain.glsl').replace(/\/\/.*/g, '');
    srcNoMatch(grain, /fwidth\(|dFdx|texture2D\(/, 'nothing in it needs the neighbour pixels: it runs inside a branch');
    const objects = read(...tree, 'compatibility', 'objects.frag');
    const at = objects.indexOf('selfGrainScale(diffuseMap, diffuseMapUV + offset, fwidth(diffuseMapUV), selfGrain)');
    assert.ok(at > objects.indexOf('texture2D(diffuseMap, diffuseMapUV + offset)') && at < objects.indexOf('getDiffuseColor();\n    gl_FragData[0].a *= diffuseColor.a;'));
    srcMatch(read(...tree, 'compatibility', 'terrain.frag'), /selfGrainScale\(diffuseMap, adjustedUV, fwidth\(adjustedUV\), selfGrain\)/);
    const layers = read(...tree, 'compatibility', 'terrain_layers.frag');
    ['', '1', '2', '3'].forEach((k, i) => assert.ok(layers.includes(`selfGrainScale(diffuseMap${k}, adjustedUV, uvStep, weight > 0.0 ? layerGrain.${'xyzw'[i]} : 0.0)`), `layer ${i}: nothing read where it does not lie`));
    srcNoMatch(objects + layers + grain, /@\w*[gG]rain/);
  }
});

test('OT3-2213: every draw has a value: 0 at the scene root, 1 only for a listed texture while the setting is on', opts, () => {
  const rm = read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp');
  srcMatch(rm, /new osg::Uniform\("selfGrain", 0\.f\)/);
  srcMatch(rm, /new osg::Uniform\("layerGrain", osg::Vec4f\(\)\)/);
  srcMatch(rm, /setSelfGrain\(Settings::shaders\(\)\.mWebSelfGrain\)/);
  // A uniform reaches everything below its node: a part with a texture of its own takes the grain back.
  const visitor = read('openmw', 'components', 'shader', 'shadervisitor.cpp');
  srcMatch(visitor, /if \(mSelfGrain && diffuseMap != nullptr\)[\s\S]{0,260}hasGrain\([\s\S]{0,80}if \(grain != mRequirements\.back\(\)\.mGrain\)/);
  srcMatch(visitor, /sGrainOff = new osg::Uniform\("selfGrain", 0\.f\)/);
  srcMatch(visitor, /addUniform\(grain \? sGrainOn : sGrainOff\)/);
  const ground = read('openmw', 'components', 'terrain', 'material.cpp');
  srcMatch(ground, /grain\[k\] = sceneManager->hasSelfGrain\(layers\[first \+ k\]\.mDiffuseMap\)/);
  srcMatch(ground, /if \(!isComposite && sceneManager->hasSelfGrain\(it->mDiffuseMap\)\)/, 'the far ground is drawn from a small picture of it');
  // The inventory figure is a scene of its own: without a value there it would keep the last wall's.
  const figure = read('openmw', 'apps', 'openmw', 'mwrender', 'characterpreview.cpp');
  srcMatch(figure, /\("selfGrain", 0\.f\)/);
  srcMatch(figure, /\("layerGrain", osg::Vec4f\(\)\)/);
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb self grain = false\n/);
  srcMatch(read('openmw', 'files', 'shaders', 'CMakeLists.txt'), /lib\/material\/grain\.glsl/);
});

test('OT3-2213: the switch makes no shader the WebGPU key list lacks: it writes one settings line, and that line sets uniforms only', page, async () => {
  for (const tier of ['low', 'mid', 'high']) {
    const [off, on] = [0, 1].map((v) => bootPage(`?stream&tier=${tier}&grain=${v}`).text.split('\n'));
    assert.deepEqual(on!.filter((l) => !off!.includes(l)), ['web self grain = true'], `${tier}: on`);
    assert.deepEqual(off!.filter((l) => !on!.includes(l)), [], `${tier}: off`);
  }
  // The setting has one reader, and it hands the value to the scene manager, never to a define.
  const m = await import(join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs')) as Any;
  srcNoMatch(['shadervisitor.cpp', 'shadermanager.cpp'].map((f) => read('openmw', 'components', 'shader', f)).join('\n'), /[dD]efine\w*\["\w*[gG]rain/);
  const known = new Set<string>(Object.keys(m.GLOBAL_DEFINES)), perms = m.permutations() as Any[];
  assert.deepEqual([...known, ...perms.flatMap((p) => Object.keys(p[1]))].filter((d) => /grain/i.test(d)), []);
  const grain = read('openmw', 'files', 'shaders', 'lib', 'material', 'grain.glsl');
  for (const shader of ['objects.frag', 'terrain.frag', 'terrain_layers.frag']) {
    const src = read('openmw', 'files', 'shaders', 'compatibility', shader);
    srcMatch(src, /#include "lib\/material\/grain\.glsl"/);
    const keys = perms.filter((p) => p[0].endsWith(shader));
    assert.ok(keys.length > 0, `${shader} is in the list`);
    // Every define the shader and the grain read is one that each key of the list, or the engine's globals, gives.
    const used = [...new Set([...(src + grain).matchAll(/^\s*#(?:el)?if.*$/gm)].flatMap((l) => [...l[0].matchAll(/@(\w+)/g)].map((x) => x[1]!)))];
    for (const d of used) for (const p of keys) assert.ok(known.has(d) || d in p[1], `${shader}: @${d} missing in ${JSON.stringify(p[1])}`);
  }
});

test('OT3-2213: the factor: nothing at a distance, bounded, never finer than the screen, and it meets itself at a tile border', gpp, () => {
  const glsl = glslCut(read('openmw', 'files', 'shaders', 'lib', 'material', 'grain.glsl'), 'float selfGrainScale', 'selfGrainScale').replace('#if @useGLES', '#if 1');
  // A rough 128x128 texture that repeats; two mips lower it is even. `finest`: texels a screen pixel steps over in the read.
  const tex = `struct sampler2D { float rough; }; float finest = 0, step4 = 0; int reads = 0;
vec2 textureSize(sampler2D, int) { return vec2(128.0, 128.0); }
vec4 textureLod(sampler2D t, vec2 uv, float lod) { reads++; if (reads % 2 == 1) finest = max(finest, step4 / std::exp2(lod));
  float x = fract(uv.x) * 128.0, y = fract(uv.y) * 128.0, v = 0.4 + t.rough * std::exp2(-lod) * std::cos(x * 0.8344855) * std::cos(y * 0.8344855); return vec4(v, v, v, 1.0); }
`;
  const lines = runGlsl(`${tex}\n${glsl}`, `
  sampler2D rough{0.39f}, even{0.0f};
  auto at = [&](sampler2D t, float u, float v, float px, float amount) { step4 = px * 4; return selfGrainScale(t, vec2(u, v), vec2(px / 128, px / 256), amount); };
  float lo = 9, hi = 0, off = 0, far = 0, flat = 0, seam = 0, half = 0, full = 0; int farReads = 0;
  for (int i = 0; i < 4000; i++) { float u = i * 0.00137f, v = i * 0.00211f, px = 0.004f + 0.0001f * i;
    float g = at(rough, u, v, px, 1); lo = min(lo, g); hi = max(hi, g);
    off = max(off, std::fabs(at(rough, u, v, px, 0) - 1)); flat = max(flat, std::fabs(at(even, u, v, px, 1) - 1));
    seam = max(seam, std::fabs(at(rough, 0, v, 0.2f, 1) - at(rough, 1, v, 0.2f, 1)));
    int r = reads; far = max(far, std::fabs(at(rough, u, v, 0.5f + 0.01f * i, 1) - 1)); farReads += reads - r;
    half = max(half, std::fabs(at(rough, u, v, 0.35f, 1) - 1)); full = max(full, std::fabs(at(rough, u, v, 0.25f, 1) - 1)); }
  printf("%f %f %f %f %d %f %f %f %f %f\\n", lo, hi, off, far, farReads, flat, seam, half, full, finest);`);
  const [lo, hi, off, far, farReads, flat, seam, half, full, finest] = lines[0]!.split(' ').map(Number) as number[];
  assert.ok(lo! >= 0.699 && lo! < 0.95 && hi! <= 1.351 && hi! > 1.05, `between ${lo} and ${hi}`);
  assert.equal(off, 0, 'a material that is not listed is untouched');
  assert.deepEqual([far, farReads], [0, 0], 'less than twice stretched: exactly 1, and nothing read');
  assert.ok(flat! < 1e-5, 'an even texture stays as it is');
  assert.ok(seam! < 1e-3, `at a tile border it differs by ${seam}`);
  assert.ok(half! > 0 && half! < full!, `it fades: ${half} at 2.9 times, ${full} at 4 times`);
  assert.ok(finest! <= 1.0001, `a screen pixel steps over ${finest} texels of the finer read: more than one shimmers`);
});
