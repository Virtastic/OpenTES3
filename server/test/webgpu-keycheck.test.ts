// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1833: every shader the engine can ask for on WebGPU is in the WGSL corpus (wasm-build/webgpu/keycheck.mjs).
// WebGPU has no compiler: a key nobody baked draws with the nearest one, and where there is none the page
// reloads on WebGL2. Hotfix 13's live logs held 16 such sessions of 199; every cause the logs named is a rule
// here. Pure text work, no host tools. Skips when wasm-build/, openmw/ or play/ is absent (the server image).
//
// The scan of the retail meshes the rules start from is nif-materials.json (tools/nif-scan.mjs, offline).
//
// When this fails:
//  - "keys ... not in the corpus": add the material to permutations.mjs, then re-bake (permutations.mjs, wgsl-bake.mjs);
//  - "allow entries that are baked now": delete those lines from keycheck.json;
//  - "is not classified": say in keycheck.json what the new ?switch or TIER field does to the shader defines.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const CHECK = join(ROOT, 'wasm-build', 'webgpu', 'keycheck.mjs');
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
const opts = [CHECK, join(ROOT, 'play', 'index.html'), join(ROOT, 'openmw', 'components', 'shader', 'shadervisitor.cpp'), join(ROOT, 'fsroot', 'resources', 'shaders')].every((p) => existsSync(p))
  ? {} : { skip: 'wasm-build/, openmw/, play/ or fsroot/ is not part of the server image' };
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const load = async (): Promise<Any> => import(CHECK);
const perms = async (): Promise<Any> => import(join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs'));

test('OT3-1833: every key a retail mesh, the engine and the page tiers can produce is baked or draws with a nearest key', opts, async () => {
  const k = await load();
  const text = k.report(k.check());
  assert.equal(text, '', `\n${text}\n(node wasm-build/webgpu/keycheck.mjs --all lists everything)`);
});

test('OT3-1833: the checker sees a missing key, set, switch and tier field, a stale allowance and an impossible key', opts, async () => {
  const k = await load(), m = await perms();
  const all = m.permutations(), html = read('play', 'index.html'), config = JSON.parse(read('wasm-build', 'webgpu', 'keycheck.json'));
  // The live miss 25b2a31c2f592700 (hotfix 13): mesh-fixed alpha-tested gear on the character preview.
  const bare = (p: Any) => p[4] === '#define FORCE_OPAQUE 1\n' && p[1].alphaFunc === '516' && p[1].glowMap === '0' && p[1].reconstructNormalZ === '0';
  assert.equal(all.filter(bare).length, 1);
  const r = k.check({ perms: all.filter((p: Any) => !bare(p)) });
  assert.deepEqual(r.missing.map((x: Any) => [x.id, x.fallback]), [['objects.frag diffuseMap0 alphaFunc 516 adjustCoverage FORCE_OPAQUE 1', false]]);
  srcMatch(k.report(r), /1 keys the engine can ask for are not in the corpus \(1 without a nearest-key fallback/);
  // The live miss 78ef62b4218a676a: an enchanted item that blends and tests. The world has a nearest key for it.
  const worn = (p: Any) => p[0] === 'objects.frag' && !p[4] && p[1].alphaFunc === '516' && p[1].adjustCoverage === '0' && p[1].glowMap === '1' && p[1].reconstructNormalZ === '0';
  assert.deepEqual(k.check({ perms: all.filter((p: Any) => !worn(p)) }).missing.map((x: Any) => [x.id, x.fallback]), [['objects.frag diffuseMap0+glowMap1 alphaFunc 516', true]]);
  // A define set of the page nobody bakes (the HDR scene before OT3-1110).
  srcMatch(k.check({ sets: m.GLOBAL_DEFINE_SETS.filter((g: Any) => g.sceneDither === '1') }).problems[0], /the mid tier can run with shadows 0,1, pbr 1, dither 0/);
  // A tier that generates maps with one shadow map has no baked key for them (generatesMaps).
  const low = html.replace(/(low: {2}\{ vd: .*?genNormals: )0/, (_, a) => `${a}1`);
  assert.notEqual(low, html);
  assert.ok(k.check({ html: low }).missing.some((x: Any) => !x.fallback && /generated normal/.test(x.rule)));
  // Water has no nearest key, so a missing one is every session of that tier on WebGL2: the low tier's ripple map
  // (the vertex shader's half) and the realistic water of the others (the fragment shader's).
  const water = (f: (d: Any) => boolean) => k.check({ perms: all.filter((p: Any) => !/^water/.test(p[0]) || !f(p[1])) }).missing.map((x: Any) => [x.id, x.fallback]);
  // The page can write them for low: two ring grids (?rainlite=1, OT3-2503) and the realistic water (?shore=1, OT3-2489).
  const ids = (reals: string[], size: number, rain: string) => reals.flatMap((real) => [' refraction blur', ' refraction', ' blur', ''].map((x) => [`water.frag ${size}${real}${x}${rain}`, false]));
  const sorted = (x: Any[]) => [...x].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const sparse = ids(['', ' realistic'], 512, ' sparse rain');
  assert.deepEqual(sorted(water((d) => d.rippleMapSize === '512.0')), sorted([['water.vert 512 refraction blur', false], ...sparse]));
  assert.deepEqual(sorted(water((d) => d.rainRippleDetail === '1')), sorted(sparse));
  // The realistic half without refraction (an Option) is one fragment shader for both ripple maps.
  assert.deepEqual(sorted(water((d) => d.webWaterRealism === '1' && d.waterRefraction === '0' && d.rainRippleDetail === '2')), sorted(ids([' realistic'], 512, '').slice(2)));
  // Terrain: a middle layer once shared the last layer's entry, and Seyda Neen drew holes (OT3-248).
  const middle = (p: Any) => p[0] === 'terrain.frag' && p[1].blendMap === '1' && p[1].writeNormals === '0' && p[1].normalMap === '0';
  assert.deepEqual(k.check({ perms: all.filter((p: Any) => !middle(p)) }).missing.map((x: Any) => x.id), ['terrain.frag blend']);
  const lint = (h: string, c = config) => k.switchLint(h, c);
  assert.deepEqual(lint(html), []);
  assert.deepEqual(lint(html + "\n if (/[?&]newfog=1/.test(location.search)) x();\n // [?&]comment= does not count\n"), ['?newfog= is not classified']);
  assert.deepEqual(lint(html.replace(/, bloom: true \}\n/, ', bloom: true, newThing: 2 }\n')), ['TIER.newThing is not classified']);
  const extra = { ...config, allow: [...config.allow, { id: 'objects.frag diffuseMap0', why: 'x', ticket: 'none' }] };
  const s = k.check({ config: extra });
  assert.deepEqual(s.stale, ['objects.frag diffuseMap0']);
  assert.deepEqual(s.problems, ['allow entry without a ticket: objects.frag diffuseMap0']);
  assert.deepEqual(k.impossiblePermutations([['objects.vert', m.materialDefines({ maps: { diffuseMap: 0, normalMap: 0 } }), 'two on one unit', [0]]]), ['two on one unit']);
});

test('OT3-1833: effective keys: only what a template (with its includes) reads tells two keys apart', opts, async () => {
  const k = await load(), m = await perms();
  const frag = k.templateDefines('objects.frag'), vert = k.templateDefines('objects.vert');
  for (const n of ['alphaFunc', 'glowMap', 'shadow_texture_unit_list', 'maxLights', 'sceneDither']) assert.ok(frag.has(n), `objects.frag reads ${n} (through an include)`);
  for (const n of ['normalMapUV', 'textureMatrixUniforms', 'normalMapFollowsDiffuse']) { assert.ok(vert.has(n), n); assert.ok(!frag.has(n), `objects.frag does not read ${n}`); }
  assert.ok(!vert.has('glowMapUV') && !frag.has('glowMapUV'), 'the glow reads the sphere map coordinates: its unit is a uniform, never a key');
  const d = (maps: Record<string, number>) => m.materialDefines({ maps });
  assert.equal(k.effectiveKey('objects.frag', d({ diffuseMap: 0, normalMap: 1 })), k.effectiveKey('objects.frag', d({ diffuseMap: 0, normalMap: 2 })));
  assert.notEqual(k.effectiveKey('objects.vert', d({ diffuseMap: 0, normalMap: 1 })), k.effectiveKey('objects.vert', d({ diffuseMap: 0, normalMap: 2 })));
  assert.notEqual(k.effectiveKey('objects.frag', d({ diffuseMap: 0 }), '#define FORCE_OPAQUE 1\n'), k.effectiveKey('objects.frag', d({ diffuseMap: 0 })));
});

test('OT3-1833: the rules for added maps, the enchant glow and the preview are the engine\'s', opts, async () => {
  const k = await load();
  const helm = { maps: { diffuseMap: 0 }, alphaFunc: 519, blend: false, additive: false, particle: false, texmat: '', example: 'a', doll: 'a', gen: 'a', dollGen: 'a', item: 'a', itemGen: 'a', glow: 'a' };
  const got = k.requiredMaterials([helm]).filter((r: Any) => r.osg).map((r: Any) => k.gapId('objects.frag', r).replace('objects.frag ', ''));
  const rg = 'reconstructNormalZ FORCE_OPAQUE 1';
  assert.deepEqual(got, ['diffuseMap0 FORCE_OPAQUE 1', 'diffuseMap0+glowMap1 FORCE_OPAQUE 1',
    `diffuseMap0+normalMap1 ${rg}`, `diffuseMap0+glowMap2+normalMap1 ${rg}`,
    `diffuseMap0+normalMap1+specularMap2 ${rg}`, `diffuseMap0+glowMap3+normalMap1+specularMap2 ${rg}`,
    `diffuseMap0+specularMap1 ${rg}`, `diffuseMap0+glowMap2+specularMap1 ${rg}`]);
  // The sites the rules quote. A change there needs the same change in keycheck.mjs.
  const sv = read('openmw', 'components', 'shader', 'shadervisitor.cpp');
  assert.equal(sv.match(/int unit = static_cast<int>\(texAttributes\.size\(\)\);/g)?.length, 2, 'both added maps take the length of the list they were given');
  srcMatch(sv, /const osg::StateSet::TextureAttributeList& texAttributes = stateset->getTextureAttributeList\(\);/);
  srcMatch(read('openmw', 'components', 'resource', 'scenemanager.cpp'), /shaderVisitor->setAllowedToModifyStateSets\(false\);/);
  srcMatch(read('openmw', 'components', 'sceneutil', 'util.cpp'), /std::max\(mLowestUnusedTexUnit, int\(stateset->getTextureAttributeList\(\)\.size\(\)\)\)/);
  const cp = read('openmw', 'apps', 'openmw', 'mwrender', 'characterpreview.cpp');
  srcMatch(cp, /stateset->setDefine\("FORCE_OPAQUE", "1", osg::StateAttribute::ON\);/);
  srcMatch(cp, /getMode\(GL_BLEND\) & osg::StateAttribute::ON\)[\s\S]{0,500}newStateSet->setDefine\("FORCE_OPAQUE", "0", osg::StateAttribute::ON\);/);
  srcMatch(read('openmw', 'components', 'nifosg', 'nifloader.cpp'), /boundTextures\.resize\(3\); \/\/ Dummy vector for attachNiSourceTexture/, 'a sphere map is on unit 3');
  srcMatch(read('openmw', 'components', 'nif', 'meshfixes.cpp'), /constexpr std::uint16_t greater = 4 << 10;/, 'the mesh fixes test GREATER');
  srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'waterlook.hpp'), /return caustics \|\| colour >= 2 \|\| foam;/, 'requiredWorld: realism');
  srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'ripplestep.hpp'), /if \(requestedSize > 0 && requestedSize <= 512\)/, 'requiredWorld: ripple size');
  // the nearest-key chain, read from the bridge's own table
  assert.deepEqual(k.fallbackDefines({ diffuseMap: '1', normalMap: '1', normalMapUV: '1', glowMap: '1', glowMapUV: '2' }).map((d: Any) => `${d.normalMap}${d.normalMapUV}${d.glowMap}${d.glowMapUV}`), ['0012', '0000']);
});

test('OT3-1833: a new global or material define in the engine must be in the permutation list too', opts, async () => {
  const m = await perms();
  const rm = read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp'), sv = read('openmw', 'components', 'shader', 'shadervisitor.cpp');
  const names = (s: string, re: RegExp) => [...new Set([...s.matchAll(re)].map((x) => x[1] ?? ''))];
  assert.deepEqual(names(rm, /globalDefines\["(\w+)"\]/g).filter((n) => !(n in m.GLOBAL_DEFINES)), [], 'permutations.mjs GLOBAL_DEFINES');
  const mat = m.materialDefines({ alphaFunc: 516, simpleLighting: true });
  // textureMatrixUniforms: only with a TexMat; disableNormals: never on the web (webSupportsNormalsRT)
  assert.deepEqual(names(sv, /defineMap\["(\w+)"\]/g).filter((n) => !(n in mat) && !['textureMatrixUniforms', 'disableNormals'].includes(n)), [], 'permutations.mjs materialDefines');
});

test('OT3-1833: nif-materials.json is the scan\'s, with what the rules need of each material', opts, async () => {
  const j = JSON.parse(read('wasm-build', 'webgpu', 'nif-materials.json'));
  assert.equal(j.format, 'omw-nif-materials/2');
  assert.ok(j.tuples.length >= 24);
  for (const t of j.tuples) for (const f of ['doll', 'gen', 'dollGen', 'item', 'itemGen', 'glow']) assert.equal(typeof t[f], 'string', `${t.example}: ${f}`);
  // the mesh fixes' alpha test (171 entries) is in the scan: no retail file tests without blending
  assert.ok(j.tuples.some((t: Any) => t.alphaFunc === 516 && !t.blend && t.doll), 'the mesh-fixed gear');
});
