// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1157: normal (and gloss) maps generated in the browser from the player's own diffuse
// textures, so stone, wood and metal get relief under light without new art. Checks: the
// generator (openmw/components/resource/normalgen.cpp, G1-G5 of the OT3-1065 note) compiled and run
// on the host (wasm-build/normalgen-hosttest), the store and its hooks (the auto-use lookups ask the
// VFS first, then the store; terrain layer info is not cached while a map is pending), the web-only
// creation and the idle-time pump, the settings and the page's switches (off by default), the CM3
// terrain fade, and the WebGPU permutations of an RG normal map.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { tmpDir } from './tmpdirs';
import { withPageFns } from './pagecut';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
const RES = ['openmw', 'components', 'resource'];
const engine = existsSync(join(ROOT, ...RES, 'imagemanager.cpp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const page = existsSync(join(ROOT, 'play', 'index.html')) ? {} : { skip: 'play/ is not part of the server image' };
const hasGxx = spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0;
const host = Object.keys(engine).length ? engine : hasGxx ? {} : { skip: 'no host g++' };

test('OT3-1157: the generator host test passes (classes, gain to the class target, wrap per axis, no cutout rim, fading mips, DXT input, gloss)', host, () => {
  const dir = tmpDir('normalgen-');
  const exe = join(dir, 'normalgen');
  execFileSync('g++', ['-std=c++20', '-O2', '-Wall', '-Wextra', '-Werror', '-I', join(ROOT, 'openmw'),
    join(ROOT, 'wasm-build', 'normalgen-hosttest', 'test.cpp'), join(ROOT, ...RES, 'normalgen.cpp'), join(ROOT, ...RES, 'normalgenold.cpp'), join(ROOT, ...RES, 's3tcdecode.cpp'), '-o', exe],
  { stdio: ['ignore', 'pipe', 'pipe'] });
  const run = spawnSync(exe, [], { encoding: 'utf8', maxBuffer: 1 << 20 });
  const out = String(run.stdout ?? '');
  assert.equal(run.status, 0, `normalgen host test failed:\n${out.split('\n').filter((l) => l.startsWith('FAIL')).join('\n') || out.slice(-2000)}`);
  srcMatch(out, /^0 failure\(s\)$/m);
  for (const line of ['median tilt hits the stone target', 'no seam ridge', 'the cut edge is no cliff', 'relief fades down the chain',
    'a 256 px DXT1 decodes', 'a flat image gets no map', 'heads are off', 'Toksvig',
    'a smooth wall stays smooth', 'the joints carry the relief, not the grain', 'a light joint of the list lies in the wall too',
    'a painted edge of another colour is no cliff', 'no metal slope passes 18 deg', 'the old relief has its cliff']) {
    srcMatch(out, new RegExp(`^ok {3}${line}`, 'm'), line);
  }
});

test('OT3-1157: the auto-use lookups take a generated map only where no real one exists; getImage answers it before the VFS', engine, () => {
  const sv = read('openmw', 'components', 'shader', 'shadervisitor.cpp');
  // _nh (parallax) stays a file-only lookup; _n and _spec also ask the store.
  srcMatch(sv, /if \(mImageManager\.getVFS\(\)->exists\(normalHeightMapPath\)\)/);
  srcMatch(sv, /if \(mImageManager\.namesakeMapExists\(normalMapPath\)\)/);
  srcMatch(sv, /if \(mImageManager\.namesakeMapExists\(specularMapPath\)\)/);
  const im = read(...RES, 'imagemanager.cpp');
  srcMatch(im, /bool ImageManager::namesakeMapExists\(VFS::Path::NormalizedView path\) const\s*\{\s*if \(mVFS->exists\(path\)\)\s*return true;\s*return mGeneratedMaps && mGeneratedMaps->request\(path\) == GeneratedMaps::State::Ready;/,
    'a real file wins; a pending map reads false (renders as today)');
  const gi = im.slice(im.indexOf('osg::ref_ptr<osg::Image> ImageManager::getImage('));
  assert.ok(gi.indexOf('mGeneratedMaps->find(path)') > 0 && gi.indexOf('mGeneratedMaps->find(path)') < gi.indexOf('mCache->getRefFromObjectCache(path)'),
    'the store is asked before the object cache');
  assert.ok(gi.indexOf('if (sHeadless)') < gi.indexOf('mGeneratedMaps->find(path)'), 'headless (the peer) never reaches it');
  // Terrain: the layer info is not cached while a map is pending, so the next chunk build asks again.
  const st = read('openmw', 'components', 'esmterrain', 'storage.cpp');
  srcMatch(st, /else if \(mGeneratedMaps != nullptr\)\s*\{[\s\S]*?switch \(mGeneratedMaps->request\(normalMap\)\)/);
  srcMatch(st, /if \(generatedPending\)\s*return info;\s*mLayerInfoMap\.emplace_hint\(it, texture, info\);/);
  // The atlas keeps a generatable diffuse out (the visitor finds its map by the file name).
  srcMatch(read(...RES, 'scenemanager.cpp'), /\|\| \(mAutoUseNormalMaps && generated != nullptr && generated->mayGenerate\(fileName\)\)/);
  srcMatch(read('openmw', 'components', 'CMakeLists.txt'), / s3tcdecode normalgen normalgenold mapworker generatedmaps( mappack)?( materials materialsvfs)?\n/);
});

test('OT3-1157: the store hands over one diffuse a frame at most, rests after a costly read, within a memory cap (the thread: mapworker.test.ts)', engine, () => {
  const g = read(...RES, 'generatedmaps.cpp');
  const upd = g.slice(g.indexOf('bool GeneratedMaps::update('), g.indexOf('GeneratedMaps::prepare('));
  assert.equal((upd.match(/prepare\(/g) ?? []).length, 1, 'one diffuse per update');
  srcMatch(upd, /mCooldown = cooldownFrames\(ms\);/, 'rests after a costly read: the average added frame time stays under kAverageMs');
  srcMatch(read(...RES, 'generatedmaps.hpp'), /static constexpr double kAverageMs = 2\.0;/);
  srcMatch(g, /options\.mDownscale = mConfig\.mLevel >= 2 \? 1 : 2;\s*options\.mMaxSize = mConfig\.mLevel >= 2 \? 256 : 128;\s*options\.mGloss = mConfig\.mLevel >= 2;/);
  // OT3-2512: in PBR-lite the gloss map's shininess replaces the roughness uniform, so both come from one number.
  srcMatch(g, /options\.mRoughness = effectiveRoughness\(material, mConfig\.mPainted\);\s*options\.mLightIsLow = material\.mLightJoints;/);
  srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp'), /config\.mPainted = Settings::shaders\(\)\.mPbrPainted;/);
  srcMatch(g, /if \(!fromStore && mBytes \+ bytes > mConfig\.mBudgetBytes\)\s*evictTo\(/);
  srcMatch(g, /e\.mNormal->referenceCount\(\) <= 1/, 'only maps no texture holds are dropped');
  srcMatch(g, /makeImage\(result\.mNormal, GL_RG8, GL_RG,/, 'RG8: the visitor sets reconstructNormalZ');
  // OT3-1181: the class comes from materials.yaml's normal: field, else the name heuristic.
  srcMatch(g, /if \(normalClassOf\(diffuse\) == NormalGen::MaterialClass::Off\)\s*return State::None;/);
});

test('OT3-2511: ?relief=old is one boot with the generator and the material table before: both are in the engine, and one setting picks both', engine, () => {
  const g = read(...RES, 'generatedmaps.cpp');
  srcMatch(read(...RES, 'mapworker.cpp'), /generate = job\.mOldRelief \? &NormalGen::Old::generate : &NormalGen::generate;/);
  srcMatch(g, /job\.mOldRelief = mConfig\.mOldRelief;/);
  srcMatch(g, /if \(mConfig\.mOldRelief\)\s*options\.mRoughness = material\.mMatched \? std::optional\(material\.mRoughness\) : std::nullopt;/);
  srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp'), /config\.mOldRelief = !Settings::shaders\(\)\.mWebNewRelief;/);
  srcMatch(read('openmw', 'apps', 'openmw', 'engine.cpp'), /sharedMaterials\(mVFS\.get\(\),\s*Settings::shaders\(\)\.mWebNewRelief \? "materials\/materials\.yaml" : "materials\/materials-old\.yaml",\s*Settings::shaders\(\)\.mWebAgedIron\);/);
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb new relief = true\n/);
  // the web build packs only what the link script copies
  srcMatch(read('wasm-build', 'link-openmw.sh'), /cp "\$ROOT\/openmw\/files\/data\/materials\/materials-old\.yaml" "\$ROOT\/fsroot\/resources\/vfs\/materials\/materials-old\.yaml"/);
  const old = read('openmw', 'files', 'data', 'materials', 'materials-old.yaml'), now = read('openmw', 'files', 'data', 'materials', 'materials.yaml');
  assert.ok(!old.includes('\nlight-joints:') && now.includes('\nlight-joints:'));
  // the grain up close is another look: its list is the same in both
  const grain = (s: string) => /\ngrain:\n((?: {2}- \S+\n)+)/.exec(s)?.[1];
  assert.ok(grain(now) && grain(now) === grain(old), 'one grain list');
});

test('OT3-1157: created on the web build only, with the setting on and auto-use on; pumped every frame; terrain gets it', engine, () => {
  const rm = read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp');
  const at = rm.indexOf('if (Settings::shaders().mWebGeneratedNormalMaps > 0');
  assert.ok(at > 0);
  const before = rm.slice(0, at);
  assert.ok(before.lastIndexOf('#ifdef __EMSCRIPTEN__') > before.lastIndexOf('#endif'), 'inside #ifdef __EMSCRIPTEN__: never on the native sim peer');
  srcMatch(rm, /mTerrainStorage->setGeneratedMaps\(mGeneratedMaps\);/);
  srcMatch(rm, /mGeneratedMaps->update\(dt \* 1000\.0\);/);
  // EM_ASM takes at most 16 arguments.
  const em = rm.slice(rm.indexOf('globalThis.__omwGenMaps'));
  const args = em.slice(em.indexOf('},') + 2, em.indexOf(');')).split(/,(?![^(]*\))/).length;
  assert.ok(args <= 16, `EM_ASM args ${args}`);
  const hpp = read('openmw', 'components', 'settings', 'categories', 'shaders.hpp');
  srcMatch(hpp, /SettingValue<int> mWebGeneratedNormalMaps\{ mIndex, "Shaders", "web generated normal maps",\s*makeClampSanitizerInt\(0, 2\) \};/);
  const cfg = read('openmw', 'files', 'settings-default.cfg');
  const sec = cfg.slice(cfg.indexOf('[Shaders]'), cfg.indexOf('\n[', cfg.indexOf('[Shaders]') + 1));
  srcMatch(sec, /\nweb generated normal maps = 0\n/, 'off by default');
  srcMatch(sec, /\nweb generated maps budget = 48\n/);
  srcMatch(sec, /\nweb generated maps frame ms = 20\n/);
});

/** The page's [Shaders] settings for a query (the settings block run in a sandbox, as scenedither.test.ts). */
function pageShaders(search: string): Map<string, string> {
  const html = read('play', 'index.html');
  const at = html.indexOf('var rW = (typeof window!==');
  const end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  assert.ok(at > 0 && end > at, 'index.html has the settings block');
  const ctx: Record<string, unknown> = {
    window: {}, navigator: { deviceMemory: 8, hardwareConcurrency: 8 }, location: { search },
    ENV: { OPENMW_MP_URL: 'wss://x/w/vvardenfell' }, append: () => {},
    StreamFS: { engineOpts: () => [], applySetting: (s: string) => s },
  };
  vm.runInNewContext(`${withPageFns(html, html.slice(at, end))}\nthis.__out = settingsCfg;`, ctx);
  const out = new Map<string, string>();
  let sec = '';
  for (const raw of String(ctx['__out']).split('\n')) {
    const line = raw.trim();
    const m = /^\[(.+)\]$/.exec(line);
    if (m) { sec = m[1] ?? ''; continue; }
    const eq = line.indexOf('=');
    if (eq > 0 && sec === 'Shaders') out.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim());
  }
  return out;
}

test('OT3-1157: on by default at the tier\'s level (maintainer 2026-12-10, row 34: low none, mid 1, high 2); ?gennormals=, ?genmaps= and [fx] off switch it', page, () => {
  const g = (q: string) => { const s = pageShaders(q); return [s.get('web generated normal maps'), s.get('web generated maps budget'), s.get('web generated maps frame ms')]; };
  assert.equal(pageShaders('?tier=low').has('web generated normal maps'), false, 'low: none by default');
  assert.deepEqual(g('?tier=mid'), ['1', '48', '20'], 'mid: level 1 by default');
  assert.deepEqual(g('?tier=high'), ['2', '96', '18'], 'high: level 2 by default');
  // [fx] off "gennormals" (OT3-1743) is ?gennormals=0; an explicit ?gennormals= / ?genmaps=1 still wins.
  assert.equal(pageShaders('?tier=high&gennormals=0&x=1').has('web generated normal maps'), false);
  assert.deepEqual(g('?tier=high&gennormals=2'), ['2', '96', '18']);
  assert.deepEqual(g('?tier=mid&gennormals=1'), ['1', '48', '20']);
  assert.deepEqual(g('?tier=low&gennormals=1'), ['1', '16', '25'], 'low: a 16 MB cap');
  assert.deepEqual(g('?tier=high&genmaps=1'), ['2', '96', '18'], '?genmaps=1: the tier\'s level');
  assert.deepEqual(g('?tier=mid&genmaps=1'), ['1', '48', '20']);
  assert.deepEqual(g('?tier=low&genmaps=1'), ['1', '16', '25'], 'at least 1 when asked for');
  for (const q of ['?tier=high&gennormals=0', '?tier=high&genmaps=0', '?tier=low&gennormals=3', '?tier=low&genmaps=2']) assert.equal(pageShaders(q).has('web generated normal maps'), false, q);
  // They ride on the auto-use lookups: ?nomaps=1 drops those (and the engine creates no store then).
  const nomaps = pageShaders('?tier=high&gennormals=2&nomaps=1');
  assert.equal(nomaps.has('auto use object normal maps'), false);
});

test('OT3-1157 CM3: the terrain normal map fades out before the composite border, in both shader trees', engine, () => {
  for (const p of [['openmw', 'files', 'shaders'], ['fsroot', 'resources', 'shaders']]) {
    const f = read(...p, 'compatibility', 'terrain.frag');
    const fade = f.indexOf('normal = normalize(vec3(normal.xy * (1.0 - smoothstep(6000.0, 8192.0, euclideanDepth)), normal.z));');
    assert.ok(fade > f.indexOf('normal.z = sqrt(1.0 - dot(normal.xy, normal.xy));') && fade < f.indexOf('vec3 viewNormal = normalToView(normal);'), p.join('/'));
  }
});

test('OT3-1157: the WebGPU corpus has the RG normal map permutations a generated map makes', engine, async () => {
  const m = await import(join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs'));
  // OT3-1834: the added maps are on the units after the diffuse (one unit holds one map)
  assert.deepEqual(m.OBJECT_MATERIALS['diffuse+generated normal1+gloss2'], { maps: { diffuseMap: 0, normalMap: 1, specularMap: 2 }, reconstructNormalZ: true });
  assert.equal(m.OBJECT_MATERIALS['alpha-tested+generated normal1'].reconstructNormalZ, true);
  const keys = new Set(m.permutations().map(([t, d]: [string, Record<string, string>]) => m.permutationKey(t, d)));
  const terrain = (d: Record<string, boolean>) => m.permutationKey('terrain.frag', m.terrainDefines(d));
  assert.ok(keys.has(terrain({ normalMap: true, reconstructNormalZ: true })), 'one-layer terrain chunk with a generated map');
  assert.ok(keys.has(terrain({ normalMap: true, reconstructNormalZ: true, writeNormals: false })), 'base layer');
  assert.ok(keys.has(terrain({ normalMap: true, reconstructNormalZ: true, blendMap: true })), 'blended layer');
});
