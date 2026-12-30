// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1181, 1199, 1208, 1216, 1227, 1243, 1261, 1290, 1299, 1313: PBR-lite materials. Checks: the
// material table (openmw/components/resource/materials.cpp on the shipped materials.yaml) and the
// PBR-lite maths (components/sceneutil/pbrmath.hpp: GGX normalised, energy, Schlick, sphere lights,
// specular AA, env BRDF, hemisphere, the wetness ramp) compiled and run on the host
// (wasm-build/materials-hosttest); the GLSL keeps pbrmath's constants; the shaders are gated by the
// pbrLite define and keep the derivatives out of the light loop (WGSL uniformity); the shader visitor,
// the root defaults and the frame state use the uniform names the GLSL reads; interiors stay dry;
// the NIF sphere map scale; the settings (off by default) and the page's tier table and switches; the
// WebGPU corpus expands PBR-lite off and on; s990 records the cost.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { tmpDir } from './tmpdirs';
import { withPageFns } from './pagecut';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
const O = (...p: string[]) => join(ROOT, 'openmw', ...p);
const engine = existsSync(O('components', 'resource', 'materials.cpp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const page = existsSync(join(ROOT, 'play', 'index.html')) && existsSync(join(ROOT, 'play', 'streamfs.js')) ? {} : { skip: 'play/ is not part of the server image' };
const wb = existsSync(join(ROOT, 'wasm-build', 'look-ab.mjs')) ? {} : { skip: 'wasm-build/ is not part of the server image' };

// yaml-cpp for the host build: the cache wasm-build/nif-hosttest/run.sh fetches (by SHA-512) and builds,
// in this checkout or the main one (a worktree shares it).
function yamlCache(): string | null {
  const roots = [join(ROOT, '.hosttest')];
  const common = spawnSync('git', ['-C', ROOT, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' });
  if (common.status === 0) roots.push(join(String(common.stdout).trim(), '..', '.hosttest'));
  if (process.env.HOSTTEST_CACHE) roots.unshift(process.env.HOSTTEST_CACHE);
  return roots.find((r) => existsSync(join(r, 'yaml', 'include', 'yaml-cpp', 'yaml.h')) && existsSync(join(r, 'obj', 'libs', '.done'))) ?? null;
}
const hasGxx = spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0;
const cache = Object.keys(engine).length || !hasGxx ? null : yamlCache();
const host = Object.keys(engine).length ? engine : !hasGxx ? { skip: 'no host g++' }
  : cache ? {} : { skip: 'no yaml-cpp host cache: run ci/capped.sh 4 -- bash wasm-build/nif-hosttest/run.sh once' };

test('OT3-1181/1199: the material table and the PBR-lite maths pass on the host', host, () => {
  const dir = tmpDir('pbrlite-');
  const exe = join(dir, 'pbrlite');
  const libs = (spawnSync('ls', [join(cache!, 'obj', 'libs')], { encoding: 'utf8' }).stdout ?? '').split('\n')
    .filter((f) => f.endsWith('.o') && !f.startsWith('gtest')).map((f) => join(cache!, 'obj', 'libs', f));
  execFileSync('g++', ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', '-I', join(ROOT, 'openmw'), '-I', join(cache!, 'yaml', 'include'),
    join(ROOT, 'wasm-build', 'materials-hosttest', 'test.cpp'), O('components', 'resource', 'materials.cpp'),
    O('components', 'resource', 'normalgen.cpp'), ...libs, '-o', exe], { stdio: ['ignore', 'pipe', 'pipe'] });
  const run = spawnSync(exe, [O('files', 'data', 'materials', 'materials.yaml')], { encoding: 'utf8', maxBuffer: 1 << 20 });
  const out = String(run.stdout ?? '');
  assert.equal(run.status, 0, `host test failed:\n${out.split('\n').filter((l) => l.startsWith('FAIL')).join('\n') || out.slice(-2000)}`);
  srcMatch(out, /^0 failure\(s\)$/m);
  for (const line of ['tx_a_silver_cuirass is silver gear, painted 0.35', 'tx_dwrv_wall60: Dwemer, not painted, grit', 'grit floors the roughness at 0.55',
    'GGX D is normalised at roughness 0.5', 'energy: f0 1, roughness 0.1, NdotV 0.1 reflects at most 1', 'the default class (0.04, 0.85) adds almost nothing', 'dull edges: rough stone keeps its colour against a low sun', 'dull edges: head-on nothing changes', 'dull edges: soaked ground still shines',
    'aged iron: the bands of doors, with the switch alone', 'aged iron: silver, pewter, brass and the metal of ruins and gear stay', 'aged iron: the same relief',
    'aged iron: another table, another number', 'aged iron: its own paint is what one sees',
    '30 s of rain soaks', '3 minutes after the rain it is dry', 'out of a door into the rain: wet at once', 'a shower that begins and ends is the plain ramp', 'covered (no sky): dry', 'an unlisted stone name falls back']) {
    srcMatch(out, new RegExp(`^ok {3}${line.replace(/[()]/g, '\\$&')}`, 'm'), line);
  }
});

const SH = ['files', 'shaders'];
const glsl = (...p: string[]) => readFileSync(O(...SH, ...p), 'utf8');
const constOf = (src: string, name: string) => Number(new RegExp(`const float ${name} = ([0-9.]+);`).exec(src)?.[1]);
const cppConst = (src: string, name: string) => Number(new RegExp(`constexpr float ${name} = ([0-9.]+)f;`).exec(src)?.[1]);

test('OT3-1199: the GLSL keeps pbrmath.hpp\'s constants and formulas (the host-tested twin)', engine, () => {
  const cpp = read('openmw', 'components', 'sceneutil', 'pbrmath.hpp');
  const lib = glsl('lib', 'light', 'pbrlite.glsl');
  const brdf = glsl('lib', 'light', 'pbrlite_brdf.glsl');
  assert.equal(constOf(brdf, 'PBR_LIGHT_RADIUS'), cppConst(cpp, 'kLightRadius'));
  assert.equal(constOf(lib, 'PBR_SPEC_AA_MAX'), cppConst(cpp, 'kSpecAAMax'));
  assert.equal(constOf(lib, 'PBR_WET_ROUGHNESS'), cppConst(cpp, 'kWetRoughness'));
  assert.equal(constOf(lib, 'PBR_WET_DARKEN'), cppConst(cpp, 'kWetDarken'));
  assert.equal(constOf(lib, 'PBR_GLASS_TRANSMIT'), cppConst(cpp, 'kGlassTransmit'));
  // GGX D, Smith-Schlick visibility with k = alpha / 2, Schlick's fifth power, pi * D * V * F * NdotL.
  srcMatch(brdf, /float D = a2 \/ \(PBR_PI \* d \* d\);/);
  srcMatch(brdf, /float k = alpha \* 0\.5;/);
  srcMatch(brdf, /\(m2 \* m2 \* m\)/);
  srcMatch(brdf, /return F \* \(PBR_PI \* D \* vis \* NdotL\);/);
  srcMatch(lib, /vec4\(-1\.0, -0\.0275, -0\.572, 0\.022\)/, 'Karis env BRDF c0');
  srcMatch(lib, /smoothstep\(0\.3, 0\.9, dot\(viewNormal, upView\)\)/, 'wet floors, not walls');
  // The wetness ramp in C++ (renderingmanager) is pbrmath's: soak 30 s, dry 180 s.
  assert.equal(cppConst(cpp, 'kWetRiseSeconds'), 30);
  assert.equal(cppConst(cpp, 'kDrySeconds'), 180);
});

test('OT3-1199/1227: the shaders are gated by pbrLite, per pixel only, derivatives once per pixel outside the light loop', engine, () => {
  for (const f of ['objects.frag', 'terrain.frag', 'terrain_layers.frag']) {
    const s = glsl('compatibility', f);
    srcMatch(s, /#define PBR_LITE \(@pbrLite && PER_PIXEL_LIGHTING\)/, f);
    srcMatch(s, /#elif PBR_LITE\n\s+\/\/ ---- OT3-1199 PBR-lite \(begin\)[\s\S]*?\/\/ ---- OT3-1199 PBR-lite \(end\)/, `${f}: one delimited block`);
    srcMatch(s, /float pbrA = pbrAlpha\(pbrRough, viewNormal\);/, `${f}: specular AA`);
    srcMatch(s, /if \(pbrState\.x > 0\.0\)\s+specular \+= pbrAmbientSpecular/, `${f}: the hemisphere only where switched on (a per-draw branch)`);
    // The old path is still there for PBR-lite off.
    srcMatch(s, /doLighting\(gl_FragCoord\.xy, passViewPos, viewNormal, shininess, shadowing/, `${f}: Blinn-Phong kept for pbrLite 0`);
  }
  const impl = glsl('lib', 'core', 'lighting_fragment_impl.glsl');
  const block = impl.slice(impl.indexOf('#if @pbrLite'), impl.indexOf('// ---- OT3-1199 PBR-lite (end)'));
  assert.ok(block.includes('void doLightingPbr('), 'doLightingPbr');
  srcNoMatch(block, /dFdx|dFdy|fwidth/, 'no derivatives in the light loop (non-uniform in WGSL)');
  srcMatch(block, /pbrSphereAlpha\(alpha, lightDistance\)/, 'G1 sphere lights per point light');
  srcMatch(block, /if \(glass > 0\.0\)/, 'G2 only for glass');
  srcMatch(glsl('lib', 'core', 'fragment.h.glsl'), /#if @pbrLite\n.*\nvoid doLightingPbr\(/);
  const obj = glsl('compatibility', 'objects.frag');
  srcMatch(obj, /diffuseLight \* \(1\.0 - 0\.5 \* matParams\.y\)/, 'M1 half metal');
  srcMatch(obj, /#if !@envMap\n.*\n\s+if \(pbrState\.x > 0\.0\)/, 'M3: a NIF sphere map keeps its own reflection');
  for (const v of ['objects.vert', 'terrain.vert']) {
    srcMatch(glsl('compatibility', v), /passPbrUp = vec3\(osg_ViewMatrixInverse\[0\]\[2\], osg_ViewMatrixInverse\[1\]\[2\], osg_ViewMatrixInverse\[2\]\[2\]\);/, v);
  }
  // The engine's copies (fsroot) are what the browser loads and the WGSL bake reads.
  for (const f of ['lib/light/pbrlite.glsl', 'lib/light/pbrlite_brdf.glsl']) {
    assert.equal(read('fsroot', 'resources', 'shaders', f), glsl(...f.split('/')), f);
  }
});

test('OT3-1181: the visitor, the root defaults and the frame state use the names the GLSL reads', engine, () => {
  const lib = glsl('lib', 'light', 'pbrlite.glsl');
  for (const u of ['vec4 matF0', 'vec4 matParams', 'vec4 pbrState', 'vec3 pbrEnvSky', 'vec3 pbrEnvHorizon', 'vec3 pbrEnvGround']) {
    srcMatch(lib, new RegExp(`^uniform ${u};`, 'm'), u);
  }
  const sv = read('openmw', 'components', 'shader', 'shadervisitor.cpp');
  srcMatch(sv, /new osg::Uniform\("matF0", f0\)/);
  srcMatch(sv, /new osg::Uniform\("matParams", params\)/);
  srcMatch(sv, /if \(whiteChanged \|\| f0 != SceneUtil::kPbrDefaultF0 \|\| params != SceneUtil::kPbrDefaultParams\)/, 'the default class costs nothing');
  const su = read('openmw', 'components', 'sceneutil', 'stateupdater.cpp');
  for (const n of ['matF0', 'matParams', 'pbrState', 'pbrEnvSky', 'pbrEnvHorizon', 'pbrEnvGround']) srcMatch(su, new RegExp(`new osg::Uniform\\("${n}"`), n);
  // The root default is the YAML's default (f0 0.04, roughness 0.85, wets).
  const d = read('openmw', 'components', 'sceneutil', 'pbrlite.hpp');
  srcMatch(d, /kPbrDefaultF0\(0\.04f, 0\.04f, 0\.04f, 0\.f\)/);
  srcMatch(d, /kPbrDefaultParams\(0\.85f, 0\.f, 1\.f, 1\.f\)/);
  srcMatch(read('openmw', 'files', 'data', 'materials', 'materials.yaml'), /^default: \{f0: 0\.04, roughness: 0\.85, metal: 0, painted: 1, wet: true\}$/m);
  // Shipped like the mesh fix list.
  srcMatch(read('openmw', 'files', 'data', 'CMakeLists.txt'), /^\s+materials\/materials\.yaml$/m);
  srcMatch(read('wasm-build', 'link-openmw.sh'), /cp "\$ROOT\/openmw\/files\/data\/materials\/materials\.yaml" "\$ROOT\/fsroot\/resources\/vfs\/materials\/materials\.yaml"/);
  // One source of truth with the generated normal maps (OT3-1157).
  const gm = read('openmw', 'components', 'resource', 'generatedmaps.cpp');
  srcMatch(gm, /sharedMaterials\(mVFS\)\.lookup\(diffusePath\)\.mNormal\.value_or\(NormalGen::classify\(diffusePath\)\)/);
  // The atlas keeps a highlight class's own texture.
  srcMatch(read('openmw', 'components', 'resource', 'scenemanager.cpp'), /\|\| \(mPbrLite && hasPbrHighlight\(image\.getFileName\(\)\)\)/);
});

test('OT3-1216/1208/1313: wetness follows the rain and only where there is sky; the hemisphere; the NIF sphere map x2.5', engine, () => {
  const rm = read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp');
  const fn = rm.slice(rm.indexOf('void RenderingManager::updatePbrLite('));
  srcMatch(fn, /const bool exposed = mSky->isEnabled\(\);/);
  srcMatch(fn, /const float rain = exposed && mSky->hasRain\(\) \? mSky->getPrecipitationAlpha\(\) : 0\.f;/);
  // OT3-2850: the place can change with a frame; the ramp runs indoors too.
  srcMatch(fn, /mPbrWetness = SceneUtil::Pbr::wetnessAt\(mPbrWetness, mPbrLastRain, rain, mPbrWasExposed, exposed, dt\);\s+mPbrLastRain = rain;\s+mPbrWasExposed = exposed;/);
  srcMatch(fn, /const float wet = Settings::shaders\(\)\.mPbrWetness && exposed && !underwater \? mPbrWetness : 0\.f;/, 'covered interiors stay dry');
  srcMatch(rm, /updatePbrLite\(paused \? 0\.f : dt, fogColor, isUnderwater\);/, 'no drying while paused');
  srcMatch(rm, /globalDefines\["pbrLite"\] = Settings::shaders\(\)\.mPbrLite \? "1" : "0";/);
  srcMatch(rm, /NifOsg::Loader::setEnvMapScale\(Settings::shaders\(\)\.mPbrLite \? SceneUtil::Pbr::kEnvMapScale : 1\.f\);/);
  const nl = read('openmw', 'components', 'nifosg', 'nifloader.cpp');
  srcMatch(nl, /const float envScale = Loader::getEnvMapScale\(\);\s+stateset->addUniform\(new osg::Uniform\("envMapColor", osg::Vec4f\(envScale, envScale, envScale, 1\)\)\);/);
  // The enchantment glow sets its own envMapColor (sceneutil/util.cpp), untouched.
  srcNoMatch(read('openmw', 'components', 'sceneutil', 'util.cpp'), /getEnvMapScale/);
});

test('OT3-1199: settings off by default; [Shaders] pbr lite and its parts', engine, () => {
  const cfg = read('openmw', 'files', 'settings-default.cfg');
  for (const [k, v] of [['pbr lite', 'false'], ['pbr ambient specular', 'false'], ['pbr wetness', 'false'], ['pbr glass', 'false'], ['pbr painted', 'true']]) {
    srcMatch(cfg, new RegExp(`^${k} = ${v}$`, 'm'), k);
  }
  const sh = read('openmw', 'components', 'settings', 'categories', 'shaders.hpp');
  for (const k of ['pbr lite', 'pbr ambient specular', 'pbr wetness', 'pbr glass', 'pbr painted']) assert.ok(sh.includes(`"Shaders", "${k}"`), k);
});

/** The page's settings block run as it is (lookab.test.ts's helper). */
function pageSettings(search: string): Map<string, string> {
  const html = read('play', 'index.html');
  const at = html.indexOf('var rW = (typeof window!==');
  const end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  assert.ok(at > 0 && end > at, 'index.html has the settings block');
  const window: Record<string, unknown> = {};
  vm.runInNewContext(read('play', 'streamfs.js'), { window, location: { search: '' }, navigator: {}, console });
  const ctx: Record<string, unknown> = {
    window: {}, navigator: { deviceMemory: 8, hardwareConcurrency: 8 }, location: { search },
    ENV: { OPENMW_MP_URL: 'wss://x/w/vvardenfell' }, append: () => {}, StreamFS: window.StreamFS,
  };
  vm.runInNewContext(`${withPageFns(html, html.slice(at, end))}\nStreamFS.engineOpts(location.search).forEach(function(o){ settingsCfg = StreamFS.applySetting(settingsCfg, o[0], o[1], o[2]); });\nthis.__out = settingsCfg;`, ctx);
  const out = new Map<string, string>();
  let sec = '';
  for (const raw of String(ctx.__out).split('\n')) {
    const line = raw.trim();
    const m = /^\[(.+)\]$/.exec(line);
    if (m) { sec = m[1] ?? ''; continue; }
    const eq = line.indexOf('=');
    if (eq > 0) out.set(`${sec}/${line.slice(0, eq).trim()}`, line.slice(eq + 1).trim());
  }
  return out;
}

test('OT3-1199: the page -- on by default on mid and high (maintainer 2026-12-10, row 33), none on low; ?pbr=0|1, [fx] off, ?wet, ?pbrambient, ?glass, ?painted switch it', page, () => {
  const k = (c: Map<string, string>, key: string) => c.get(`Shaders/${key}`);
  const parts = ['pbr lite', 'pbr ambient specular', 'pbr wetness', 'pbr glass', 'pbr painted'];
  assert.equal(k(pageSettings('?stream&tier=low'), 'pbr lite'), undefined, 'low: nothing written by default');
  assert.deepEqual(parts.map((x) => k(pageSettings('?stream&tier=mid'), x)), ['true', 'false', 'true', 'true', 'true'], 'mid default: the cheap subset');
  assert.deepEqual(parts.map((x) => k(pageSettings('?stream&tier=high'), x)), ['true', 'true', 'true', 'true', 'true'], 'high default: everything');
  for (const t of ['low', 'mid', 'high']) {
    assert.equal(k(pageSettings(`?stream&tier=${t}&pbr=0`), 'pbr lite'), undefined, `${t}: ?pbr=0 is off`);
  }
  const high = pageSettings('?stream&tier=high&pbr=1');
  assert.deepEqual(['pbr lite', 'pbr ambient specular', 'pbr wetness', 'pbr glass', 'pbr painted'].map((x) => k(high, x)), ['true', 'true', 'true', 'true', 'true'], 'high: everything');
  const mid = pageSettings('?stream&tier=mid&pbr=1');
  assert.deepEqual(['pbr lite', 'pbr ambient specular', 'pbr wetness', 'pbr glass'].map((x) => k(mid, x)), ['true', 'false', 'true', 'true'], 'mid: the cheap subset');
  const low = pageSettings('?stream&tier=low&pbr=1');
  assert.deepEqual(['pbr lite', 'pbr ambient specular'].map((x) => k(low, x)), ['true', 'false'], 'low opted in: mid\'s subset');
  assert.equal(k(pageSettings('?stream&tier=high&pbr=1&wet=0'), 'pbr wetness'), 'false');
  assert.equal(k(pageSettings('?stream&tier=mid&pbr=1&pbrambient=1'), 'pbr ambient specular'), 'true');
  assert.equal(k(pageSettings('?stream&tier=high&pbr=1&glass=0'), 'pbr glass'), 'false');
  assert.equal(k(pageSettings('?stream&tier=high&pbr=1&painted=0'), 'pbr painted'), 'false');
  // The per-tier table: low none, mid the subset, high all.
  const html = read('play', 'index.html');
  srcMatch(html, /low: .*pbr: 0, pbrAmbient: 0, pbrWet: 0, pbrGlass: 0[^}]*\}/);
  srcMatch(html, /mid: .*pbr: 1, pbrAmbient: 0, pbrWet: 1, pbrGlass: 1[^}]*\}/);
  srcMatch(html, /high: .*pbr: 1, pbrAmbient: 1, pbrWet: 1, pbrGlass: 1[^}]*\}/);
  srcMatch(html, /var PBR_TIER_DEFAULTS = true;/);
});

test('OT3-1199: the WebGPU corpus expands PBR-lite off and on for every shadow map count', wb, async () => {
  const m = await import(join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs'));
  assert.equal(m.GLOBAL_DEFINES.pbrLite, '0');
  const sets = [...new Set(m.GLOBAL_DEFINE_SETS.map((g: Record<string, string>) => `${g.shadow_texture_unit_list}|${g.pbrLite}`))].sort();
  assert.deepEqual(sets, ['0,1|0', '0,1|1', '0|0', '0|1']);
  // OT3-1110: and each with the scene dither on (8-bit scene) and off (the HDR float scene).
  const all = m.GLOBAL_DEFINE_SETS.map((g: Record<string, string>) => `${g.shadow_texture_unit_list}|${g.pbrLite}|${g.sceneDither}`);
  assert.equal(new Set(all).size, 8);
  for (const x of sets) for (const d of ['0', '1']) assert.ok(all.includes(`${x}|${d}`), `${x}|${d}`);
});

test('OT3-1199/1216: s990 records PBR-lite and wetness off against on, per tier', wb, async () => {
  const m = await import(join(ROOT, 'wasm-build', 'look-ab.mjs'));
  const t = m.TICKETS.find((x: { id: string }) => x.id === 'OT3-1199');
  assert.deepEqual(t.views, ['balmora-street', 'glass-closeup']);
  assert.equal(t.weather, 'clear');
  assert.deepEqual(t.variants.map((v: { name: string }) => v.name), ['high-base', 'high-pbr0', 'high-pbr1-noambient', 'mid-base', 'mid-pbr0']);
  for (const v of t.variants) if (/pbr0/.test(v.name)) assert.equal(v.params.pbr, 0, `${v.name}: the default page has them on`);
  const w = m.TICKETS.find((x: { id: string }) => x.id === 'OT3-1216');
  assert.equal(w.weather, 'rain');
  assert.deepEqual(w.views, ['balmora-street']);
  assert.ok(w.variants.some((v: { params: Record<string, number> }) => v.params.pbr === 1 && v.params.wet === 0));
  // The glass pieces land ahead of the body along its yaw (90: east, +x).
  const p = m.placements('glass-closeup', { x: 0, y: 0, z: 100 });
  assert.deepEqual(p[0], ['glass_cuirass', 95, 0, 100, 0]);
  assert.equal(p.length, 3);
  const s990 = read('wasm-build', 'mp-scenarios', 's990-look-ab.mjs');
  srcMatch(s990, /runLine\(ctx, c, 'fargoth', `PlaceItem "\$\{rec\}" \$\{x\} \$\{y\} \$\{z\} \$\{rot\}`\)/);
});

test('OT3-2556: the bed of the sea does not get wet in rain, seen from the shore or while diving, and nothing down there mirrors the day sky', engine, () => {
  const rm = read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp'), fn = rm.slice(rm.indexOf('void RenderingManager::updatePbrLite('));
  srcMatch(fn, /const float wet = Settings::shaders\(\)\.mPbrWetness && exposed && !underwater \? mPbrWetness : 0\.f;/, 'the eye under water: dry; the ramp goes on');
  srcMatch(fn, /const osg::Vec3f sky = !exposed\s+\? room\s+: underwater \? horizon\s+:/, 'under water the fog is all there is to mirror');
  const water = read('openmw', 'apps', 'openmw', 'mwrender', 'water.cpp'), refraction = water.slice(water.indexOf('class Refraction :'), water.indexOf('class Reflection :'));
  srcMatch(refraction, /addUniform\(new osg::Uniform\("pbrState",\s+osg::Vec4f\(SceneUtil::pbrHighlightState\(\), 0\.f,\s+Settings::shaders\(\)\.mPbrGlass \? 1\.f : 0\.f, 0\.f\)\)\);/, 'the picture through the surface is dry, and else as the scene');
});

test('OT3-2885: ?dullrock=1 says in a number that was there that rough edges stay dull; off it is the full Schlick', engine, () => {
  const brdf = glsl('lib', 'light', 'pbrlite_brdf.glsl');
  srcMatch(brdf, /return pbrState\.x < 0\.0 \|\| pbrState\.x > 1\.5;/);
  srcMatch(brdf, /vec3 edge = vec3\(1\.0\);\n\s+if \(pbrDullEdge\(\)\)\n\s+edge = max\(vec3\(1\.0 - sqrt\(alpha\)\), f0\);\n\s+vec3 F = f0 \+ \(edge - f0\) \* \(m2 \* m2 \* m\);/);
  // The two files of one merged shader: declared once.
  for (const f of ['pbrlite.glsl', 'pbrlite_brdf.glsl']) srcMatch(glsl('lib', 'light', f), /#ifndef OMW_PBR_STATE\n#define OMW_PBR_STATE\nuniform vec4 pbrState;[^\n]*\n#endif/, f);
  srcMatch(read('openmw', 'components', 'sceneutil', 'stateupdater.cpp'), /if \(Settings::shaders\(\)\.mWebDullEdge\)\n\s+return ambient \? 2\.f : -1\.f;\n\s+return ambient \? 1\.f : 0\.f;/);
  // One rule for the scene, the bed of the sea and the inventory figure.
  for (const f of ['renderingmanager.cpp', 'water.cpp', 'characterpreview.cpp']) {
    const s = read('openmw', 'apps', 'openmw', 'mwrender', f);
    assert.equal(s.match(/SceneUtil::pbrHighlightState\(\)/g)?.length, 1, f);
    srcNoMatch(s, /mPbrAmbientSpecular/, f);
  }
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb dull edge = false\n/);
});

test('OT3-3645: ?agediron=1: both tables have the one rule, it is off by default and counts from the start', engine, () => {
  const block = (f: string) => /\naged-iron: \{class: old-iron, match: \[[^\]]+\]\}\n/.exec(read('openmw', 'files', 'data', 'materials', f))?.[0];
  assert.ok(block('materials.yaml') && block('materials.yaml') === block('materials-old.yaml'), 'the same names in both');
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb aged iron = false\n/);
  srcMatch(read('openmw', 'components', 'resource', 'materialsvfs.cpp'), /table = MaterialTable::parse\(text, agedIron\);/);
  srcMatch(read('openmw', 'apps', 'openmw', 'engine.cpp'), /"materials\/materials-old\.yaml",\s*Settings::shaders\(\)\.mWebAgedIron\);/);
});
