#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-247 (WG5): the shader permutation set of the web engine, WITHOUT a browser capture.
//
// A ?shaderlog=1 walk (docs/WEBGPU.md WG5) records the exact sources a WebGL2 run compiles. This
// file produces the same kind of corpus on the host: the define maps the engine's call sites build
// (each entry cites its site) with the settings the web page writes (play/index.html settingsCfg),
// expanded by the engine's OWN ShaderManager code compiled for the host (tools/shader_expand.cpp:
// shadermanager.cpp with __EMSCRIPTEN__, then OSG's builtin conversion). The output has the
// capture's format (omw-shaderlog/1: keys + sources), so wgsl-bake.mjs takes either.
//
// The set is the realistic one, not the full cross product: every template the web build
// requests, with the material/texture combinations retail Morrowind meshes and the web settings
// produce. keycheck.mjs (OT3-1833) derives those combinations from the retail mesh scan, the engine's rules
// and the page, and server/test/webgpu-keycheck.test.ts fails when one is missing here.
//
// Usage: node wasm-build/webgpu/permutations.mjs [--out F]   (default wgsl/corpus.host.json)
// Needs g++ and the GLES headers fetch-shader-tools.sh puts in .tools/gles. Never part of a build.

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_HOST_CORPUS, NOT_ON_WEB, OMWFX_DIR, SHADER_DIR, ROOT, TOOLS_DIR, hashSource, templateOfKey } from './wgsl-bake.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
export const EXPAND_SRC = join(HERE, 'tools', 'shader_expand.cpp');
export const EXPAND_BIN = join(TOOLS_DIR, 'build', 'shader_expand');
export const GLES_INCLUDE = join(TOOLS_DIR, 'gles', 'include');
export { DEFAULT_HOST_CORPUS } from './wgsl-bake.mjs';
const GL = { NEVER: 512, LESS: 513, EQUAL: 514, LEQUAL: 515, GREATER: 516, NOTEQUAL: 517, GEQUAL: 518, ALWAYS: 519 };
const f = (x) => x.toFixed(6); // std::to_string(float)

// ShaderManager's global defines as the web engine sets them (renderingmanager.cpp:237-270):
// getDefaultDefines, then the shadow, lighting and settings overrides, with the values
// play/index.html writes into settings.cfg (and settings-default.cfg for the rest).
export const GLOBAL_DEFINES = {
  // Shader::getDefaultDefines (shadermanager.cpp)
  forcePPL: '0', clamp: '1', preLightEnv: '0', radialFog: '0', exponentialFog: '0', reverseZ: '0',
  waterRefraction: '0', classicFalloff: '1', skyBlending: '0', disableNormals: '1', useGPUShader4: '0',
  glowMap: '0', glowMapUV: '0', // OT3-1170
  normalMapFollowsDiffuse: '0', specularMapFollowsDiffuse: '0', // OT3-1242
  useOVR_multiview: '0', distorionRTRatio: '0', numViews: '1', particle: '0', particlePointLighting: '1', rainPointLighting: '0', useGLES: '0', sceneDither: '0', weatherLight: '0',
  // ShadowManager::getShadowDefines (shadow.cpp): enable shadows = true, number of shadow maps = 1
  // (low; mid and high write 2 since OT3-1048: GLOBAL_DEFINE_SETS below expands both),
  // orthographic hint, normal offset distance 1.0, maximum shadow map distance > 0
  shadows_enabled: '1', shadow_texture_unit_list: '0', useShadowDebugOverlay: '0', perspectiveShadowMaps: '0',
  disableNormalOffsetShadows: '0', shadowNormalOffset: f(1.0), limitShadowMapDistance: '1',
  // [Shaders] force per pixel lighting = true, clamp lighting = false, apply lighting to environment
  // maps = true, classic falloff = false (default); [Fog] radial fog = true, exponential fog = false,
  // sky blending = true; particle point lighting = true
  // (renderingmanager.cpp:244-252)
  // LightManager::getLightDefines (lightmanager.cpp): per-object lighting, [Shaders] max lights as
  // play/index.html writes it (32 since OT3-1045; shadingpop.test.ts keeps the two equal)
  maxLights: '32', lightingMethodClustered: '0', simpleLighting: '0',
  // groundcover rendering distance 6144, stomp mode 2, stomp intensity 1 (settings-default.cfg)
  // (finding 1351: the start is a product of floats, 5529.599609, not 5529.6)
  groundcoverFadeStart: f(Math.fround(6144 * Math.fround(0.9))), groundcoverFadeEnd: f(6144), groundcoverStompMode: '2', groundcoverStompIntensity: '1',
};
Object.assign(GLOBAL_DEFINES, {
  forcePPL: '1', clamp: '0', preLightEnv: '1', classicFalloff: '0', radialFog: '1', exponentialFog: '0',
  skyBlending: '1', particlePointLighting: '1', useGPUShader4: '0' /* std::to_string(clustered) */, useGLES: '1',
  // OT3-248, from a ?shaderlog=1 capture on Chrome (Arc, 2026-11-24): [Camera] reverse z = true
  // and Chrome's WebGL2 exposes EXT_clip_control, so depth.cpp logs "Using reverse-z depth buffer"
  // and AutoDepth::isReversed() is true in the browser (renderingmanager.cpp:264; the omwfx
  // header's @reverseZ reads the same flag). PostProcessor's constructor adds distorionRTRatio =
  // std::to_string(DistortionRatio 0.25) to the globals (postprocessor.cpp:181).
  reverseZ: '1', distorionRTRatio: f(0.25),
  // OT3-1104: [Shaders] web scene dither = true (settings-default.cfg; the page writes nothing unless
  // ?dither=), so renderingmanager.cpp defines sceneDither 1 on the web. The WGSL corpus is baked
  // with the default and, since the HDR default (OT3-1110), also with 0 (GLOBAL_DEFINE_SETS below).
  sceneDither: '1',
  // OT3-1175 (O1): [Shaders] weather light = true (settings-default.cfg; ?wxlight=0 sets the uniform to 1 instead,
  // the WebGPU modules keep the define: lib/light/skylight.glsl, lighting_fragment_impl.glsl).
  weatherLight: '1',
  // OT3-1199: [Shaders] pbr lite = false (settings-default.cfg; renderingmanager.cpp defines pbrLite).
  // The page turns it on per tier (play/index.html TIER.pbr): GLOBAL_DEFINE_SETS expands both.
  pbrLite: '0',
  // OT3-1238: [Shaders] web dry under roofs = false (?dryroof=1): only the value players have is baked, so ?dryroof=1 plays on
  // WebGL2. When the look goes on for players this becomes '1', and the WebGPU rebuild needs a place for wetCoverMap first
  // (rebuildcheck.mjs).
  dryRoofs: '0',
  // OT3-1188 FL1: [Shaders] web particle clamp = true (settings-default.cfg; renderingmanager.cpp defines
  // webParticleClamp, lib/light/clamp.glsl). ?pclamp=0 is a WebGL2 A/B switch only: the corpus has 1.
  webParticleClamp: '1',
});

const STEREO = { useOVR_multiview: '0', numViews: '1' }; // Stereo::shaderStereoDefines, no multiview on the web
// OT3-1170: glowMap is the enchantment glow's own slot (shadervisitor.cpp defaultTextures).
const TEXTURES = ['diffuseMap', 'normalMap', 'emissiveMap', 'darkMap', 'detailMap', 'envMap', 'specularMap', 'decalMap', 'bumpMap', 'glossMap', 'glowMap'];

// ShaderVisitor::createProgram (shadervisitor.cpp:608-803) for one material. `maps` is
// { name: uvSet }. GL_EXT_gpu_shader4 counts as supported on WebGL2 (OSG reports GL 3.0 for
// "OpenGL ES 3.0"), so alpha-tested materials get useGPUShader4=1; [Shaders] antialias alpha
// test = true only converts with MSAA (antialiasing > 1), so both alphaToCoverage values occur;
// adjust coverage for alpha test = true (settings-default.cfg).
let normalsRTMemo = null;
const normalsRT = () => (normalsRTMemo ??= webSupportsNormalsRT());

export function materialDefines({ maps = { diffuseMap: 0 }, alphaFunc = GL.ALWAYS, additive = false, alphaBlend = false,
  particle = false, simpleLighting = false, soft = false, a2c = false, diffuseParallax = false, parallax = false,
  reconstructNormalZ = false, particleOcclusion = false, rainLamps = false, normalFollows = false, specularFollows = false } = {}) {
  const d = {};
  for (const t of TEXTURES) { d[t] = '0'; d[t + 'UV'] = '0'; }
  for (const [t, uv] of Object.entries(maps)) { d[t] = '1'; d[t + 'UV'] = String(uv); }
  // OT3-1242 (WF0): createProgram's mapFollowsDiffuse, on every ShaderVisitor key.
  d.normalMapFollowsDiffuse = normalFollows ? '1' : '0';
  d.specularMapFollowsDiffuse = specularFollows ? '1' : '0';
  d.diffuseParallax = diffuseParallax ? '1' : '0';
  d.parallax = parallax ? '1' : '0';
  d.reconstructNormalZ = reconstructNormalZ ? '1' : '0';
  d.alphaFunc = String(alphaFunc);
  d.additiveBlending = additive ? '1' : '0';
  d.alphaToCoverage = '0';
  d.adjustCoverage = '0';
  if (alphaFunc !== GL.ALWAYS) {
    if (a2c && !alphaBlend) d.alphaToCoverage = '1';
    if (!alphaBlend) d.adjustCoverage = '1';
    d.useGPUShader4 = '1';
  }
  d.particle = particle ? '1' : '0';
  if (simpleLighting) d.simpleLighting = '1';
  if (rainLamps) d.rainPointLighting = '1';
  if (simpleLighting || particle) d.forcePPL = '0';
  d.particleOcclusion = particleOcclusion ? '1' : '0'; // weather particle occlusion = false (default)
  // shadervisitor.cpp sets disableNormals only when reqs.mAlphaBlend && mSupportsNormalsRT, and the
  // web build never supports the normals target (webSupportsNormalsRT: postprocessor.cpp nulls
  // ext->glDisablei under __EMSCRIPTEN__), so no web key carries it (OT3-1029 round 10: s1000's ash
  // key on 0b1ef2a7; every key of both renderers' captures, additive particles included, lacks it).
  if (alphaBlend && soft && normalsRT()) d.disableNormals = '1';
  d.softParticles = soft ? '1' : '0';
  Object.assign(d, STEREO);
  return d;
}

// OT3-1800 (coverage gaps 2 and 3, webgpu-coverage-gaps.md): createProgram writes xxxMapUV = the texture
// UNIT, and nifosg binds a NIF's slots on consecutive units (attachTexture: unit = boundTextures.size()),
// shadervisitor puts an auto (_n/_spec file) or OT3-1157 generated map on unit texAttributes.size(): after
// every NIF slot. So a second slot sits on unit 1 and an added normal map on the next free unit. A
// generated map is RG8 (reconstructNormalZ); with no scrolling diffuse it has no TexMat and does not
// follow (normalMapFollowsDiffuse 0), a key the list lacked: every object whose map finished generating
// drew nothing on WebGPU the next time its cell was built. Level 2 (high) adds the generated gloss map
// on the unit after.
function STATIONARY_UNIT_MATERIALS() {
  const out = {
    'diffuse+decal1': { maps: { diffuseMap: 0, decalMap: 1 } },
    'diffuse+specular1': { maps: { diffuseMap: 0, specularMap: 1 } },
    'diffuse+normal1+specular2': { maps: { diffuseMap: 0, normalMap: 1, specularMap: 2 } },
    'alpha-tested+glow1': { maps: { diffuseMap: 0, emissiveMap: 1 }, alphaFunc: GL.GEQUAL },
    'alpha-tested+normal1': { maps: { diffuseMap: 0, normalMap: 1 }, alphaFunc: GL.GEQUAL },
  };
  const gen = (label, maps, extra = {}) => {
    const n = Object.keys(maps).length;
    out[`${label}+generated normal${n}`] = { maps: { ...maps, normalMap: n }, reconstructNormalZ: true, ...extra };
    out[`${label}+generated normal${n}+gloss${n + 1}`] = { maps: { ...maps, normalMap: n, specularMap: n + 1 }, reconstructNormalZ: true, ...extra };
  };
  gen('diffuse', { diffuseMap: 0 });
  gen('alpha-tested', { diffuseMap: 0 }, { alphaFunc: GL.GEQUAL });
  gen('alpha-tested greater', { diffuseMap: 0 }, { alphaFunc: GL.GREATER });
  gen('alpha-blended+tested geq', { diffuseMap: 0 }, { alphaBlend: true, alphaFunc: GL.GEQUAL }); // flora: OT3-1157 generates for this class
  gen('alpha-blended+tested', { diffuseMap: 0 }, { alphaBlend: true, alphaFunc: GL.GREATER });
  gen('diffuse+dark1', { diffuseMap: 0, darkMap: 1 });
  gen('diffuse+detail1', { diffuseMap: 0, detailMap: 1 });
  gen('diffuse+glow1', { diffuseMap: 0, emissiveMap: 1 });
  gen('diffuse+decal1', { diffuseMap: 0, decalMap: 1 });
  // pass 312 G8: an env map with the generated map after it (envMap 1 as G8 lists it), and the NIF
  // NiTextureEffect env on unit 3 with the generated map on the drawable's next unit (1).
  gen('diffuse+env1', { diffuseMap: 0, envMap: 1 });
  out['diffuse+env3+generated normal1'] = { maps: { diffuseMap: 0, normalMap: 1, envMap: 3 }, reconstructNormalZ: true };
  out['diffuse+env3+generated normal1+gloss2'] = { maps: { diffuseMap: 0, normalMap: 1, specularMap: 2, envMap: 3 }, reconstructNormalZ: true };
  return out;
}

// OT3-1834: the enchantment glow over a generated map. Worn gear is where the two meet: an enchanted item's
// instance keeps the template's maps and the glow goes on the unit after them. 'late' is an instance dressed
// after its maps were ready from a template built before: ShaderVisitor may not write the shared stateset
// there, both added maps get the same unit and the gloss map replaces the normal map (keycheck.mjs
// generatedMaps, `again`). [base label, material] of retail gear (nif-materials.json `item`).
const GEAR_MATERIALS = {
  'diffuse': { maps: { diffuseMap: 0 } },
  'alpha-tested greater': { maps: { diffuseMap: 0 }, alphaFunc: GL.GREATER }, // meshfixes.yaml `alpha: test`
  'alpha-blended': { maps: { diffuseMap: 0 }, alphaBlend: true },
  'alpha-blended+tested': { maps: { diffuseMap: 0 }, alphaBlend: true, alphaFunc: GL.GREATER },
  'diffuse+env3': { maps: { diffuseMap: 0, envMap: 3 } }, // the ebony gear
};
// Held items with particles (a torch, a lantern, the ice mace): on the character preview only.
const HELD_PARTICLES = {
  'particle': { maps: { diffuseMap: 0 }, particle: true, alphaBlend: true, soft: true },
  'particle additive': { maps: { diffuseMap: 0 }, particle: true, alphaBlend: true, additive: true, soft: true },
  'particle+glow1': { maps: { diffuseMap: 0, emissiveMap: 1 }, particle: true, alphaBlend: true, soft: true },
};
// { 'generated': m, 'generated+gloss': m, 'late': m } of a material, and with the glow.
export function generatedVariants(m) {
  const n = Object.values(m.maps).filter((u, i) => Object.keys(m.maps)[i] !== 'envMap').length;
  const with_ = (maps) => ({ ...m, maps: { ...m.maps, ...maps }, reconstructNormalZ: true });
  const out = { 'generated': with_({ normalMap: n }), 'generated+gloss': with_({ normalMap: n, specularMap: n + 1 }), 'late generated': with_({ specularMap: n }) };
  for (const [k, v] of Object.entries(out)) out[`${k}+enchant`] = { ...v, maps: { ...v.maps, glowMap: Math.max(...Object.values(v.maps)) + 1 } };
  return out;
}

// OT3-1800: every material tuple a retail NIF produces (nif-materials.json, tools/nif-scan.mjs:
// texture slots on their units, NiAlphaProperty blend/additive/test function, particle, NiUVController
// units). permutations() emits each one the hand list below lacks, so a rescan (or a mod pack's scan) is
// a regeneration of that file, not a hand edit. Particles get the soft effect (soft particles = true).
export const NIF_MATERIALS = join(HERE, 'nif-materials.json');
export function nifMaterialDefines(t) {
  const d = materialDefines({ maps: t.maps, alphaFunc: t.alphaFunc, alphaBlend: t.blend, additive: t.additive, particle: t.particle, soft: t.particle });
  return t.texmat ? { ...d, textureMatrixUniforms: t.texmat } : d;
}
export function readNifMaterials(path = NIF_MATERIALS) {
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')).tuples : [];
}

// The materials retail Morrowind meshes produce (NIF texture slots -> ShaderVisitor names; auto
// use object normal/specular maps = true adds normalMap/specularMap where a _n/_spec file exists).
export const OBJECT_MATERIALS = {
  'diffuse': {},
  'untextured': { maps: {} },
  // OT3-1834: xxxMapUV is the texture's unit and a unit holds one map, so an added _n/_nh/_spec map is on
  // unit 1 or higher ('diffuse+normal1' and STATIONARY_UNIT_MATERIALS below). The entries that had two maps
  // on unit 0 named keys no material can produce; keycheck.mjs refuses them now.
  'diffuse+normal1(parallax)': { maps: { diffuseMap: 0, normalMap: 1 }, parallax: true },
  'diffuse+dark': { maps: { diffuseMap: 0, darkMap: 1 } },
  'diffuse+detail': { maps: { diffuseMap: 0, detailMap: 1 } },
  // OT3-1800: xxxMapUV is the texture unit (shadervisitor.cpp createProgram): a NIF glow slot is on unit 1
  // or higher, a NiTextureEffect env map on unit 3 (nifloader.cpp handleEffect's 3-slot dummy list).
  'diffuse+glow': { maps: { diffuseMap: 0, emissiveMap: 1 } },
  'diffuse+env': { maps: { diffuseMap: 0, envMap: 3 } },
  'diffuse+env+bump': { maps: { diffuseMap: 0, bumpMap: 1, envMap: 3 } },
  'diffuse+gloss': { maps: { diffuseMap: 0, glossMap: 1 } },
  // OT3-1170 (G1): the enchantment glow (SceneUtil::addEnchantedGlow) on the lowest unused unit:
  // enchanted gear and items, the spell-cast flash on an actor, enchanted projectiles; with a
  // normal map (a replacer), and beside a NIF's own env-map shine (enviro 01: Fireblade, the
  // staves, the silver claymores) where the two used to share the envMap slot.
  'diffuse+enchant': { maps: { diffuseMap: 0, glowMap: 1 } },
  'untextured+enchant': { maps: { glowMap: 0 } },
  'diffuse+normal1+enchant': { maps: { diffuseMap: 0, normalMap: 1, glowMap: 2 } },
  'diffuse+env+enchant': { maps: { diffuseMap: 0, envMap: 3, glowMap: 4 } }, // OT3-1834: after the longest texture list (util.cpp FindLowestUnusedTexUnitVisitor), so past the env map
  'alpha-tested+enchant': { maps: { diffuseMap: 0, glowMap: 1 }, alphaFunc: GL.GEQUAL },
  'alpha-tested greater+enchant': { maps: { diffuseMap: 0, glowMap: 1 }, alphaFunc: GL.GREATER },
  'alpha-blended+enchant': { maps: { diffuseMap: 0, glowMap: 1 }, alphaBlend: true },
  'alpha-blended+tested+enchant': { maps: { diffuseMap: 0, glowMap: 1 }, alphaBlend: true, alphaFunc: GL.GREATER }, // OT3-1834: live miss 78ef62b4218a676a
  'alpha-tested': { alphaFunc: GL.GEQUAL },
  'alpha-tested+a2c': { alphaFunc: GL.GEQUAL, a2c: true },
  'alpha-tested greater': { alphaFunc: GL.GREATER },
  'alpha-blended': { alphaBlend: true },
  'alpha-blended+tested': { alphaBlend: true, alphaFunc: GL.GREATER },
  // OT3-1800 (pass 306 row 1): dead trees and flora (1,007 drawables in 72 retail meshes) blend AND test GEQUAL.
  'alpha-blended+tested geq': { alphaBlend: true, alphaFunc: GL.GEQUAL },
  // OT3-1800 (pass 307): spell shells: Frost/Lightning Shield and the Mysticism area (additive dark map,
  // both units scrolled: OBJECT_TEXMAT_MATERIALS), the Alteration area ring (additive env map on unit 3).
  'additive+dark': { maps: { diffuseMap: 0, darkMap: 1 }, alphaBlend: true, additive: true },
  'additive+env': { maps: { diffuseMap: 0, envMap: 3 }, alphaBlend: true, additive: true },
  'additive': { alphaBlend: true, additive: true },
  'particle': { particle: true, alphaBlend: true, soft: true },
  'particle additive': { particle: true, alphaBlend: true, additive: true, soft: true },
  'particle alpha-tested': { particle: true, alphaBlend: true, alphaFunc: GL.GREATER, soft: true },
  // OT3-249 (WG7): weather particles. sky.cpp gives every precipitation system simpleLighting
  // (the rain, createRain; the NIF snow/ash/blight/... effects, mParticleNode), and particleOcclusion,
  // whose define is 0 unless [Shaders] weather particle occlusion is on (?shelter=1, OT3-1148: the two
  // `under roofs` entries, rain, and snow with the flakes of a storm (OT3-1305); nothing else asks for it. shadervisitor.cpp `particleOcclusion && mWeatherParticleOcclusion`). The rain
  // is built in code without a soft effect; the NIF effects get one from the loader (soft particles =
  // true on the page). The old entry (particleOcclusion=1, no simpleLighting) matched no system, so
  // rain and weather effects had no module on WebGPU.
  // OT3-1834: a glow on the rock slide (its only slot is a dark map; additive, finding 1354): no map can be
  // dropped that leads to a baked key.
  'particle additive dark0+enchant': { maps: { darkMap: 0, glowMap: 1 }, particle: true, alphaBlend: true, additive: true, soft: true },
  'weather particle (rain)': { particle: true, alphaBlend: true, simpleLighting: true },
  'weather particle (rain), under roofs': { particle: true, alphaBlend: true, simpleLighting: true, particleOcclusion: true },
  // OT3-1232, ?rainlamps=1: the rain that lamps light, without and with ?shelter=1.
  'weather particle (rain), lamps': { particle: true, alphaBlend: true, simpleLighting: true, rainLamps: true },
  'weather particle (rain), lamps, under roofs': { particle: true, alphaBlend: true, simpleLighting: true, rainLamps: true, particleOcclusion: true },
  'weather particle': { particle: true, alphaBlend: true, simpleLighting: true, soft: true },
  'weather particle, under roofs': { particle: true, alphaBlend: true, simpleLighting: true, soft: true, particleOcclusion: true },
  'weather particle additive': { particle: true, alphaBlend: true, additive: true, simpleLighting: true, soft: true },
  'weather particle alpha-tested': { particle: true, alphaBlend: true, alphaFunc: GL.GREATER, simpleLighting: true, soft: true },
  'simple lighting': { simpleLighting: true },
  // OT3-1800 (coverage gap 5): the three materials the 2026-11-24 browser captures held that the list
  // lacked (wgsl/captured-keys.txt, now empty: its keys predate glowMap/normalMapFollowsDiffuse and never
  // matched head): a particle system without the soft effect and an auto normal map on unit 1 (their
  // envMapUV=1 key was the pre-OT3-1170 enchant glow, now 'diffuse+enchant').
  'particle (no soft effect)': { particle: true, alphaBlend: true },
  'diffuse+normal1': { maps: { diffuseMap: 0, normalMap: 1 } },
  ...STATIONARY_UNIT_MATERIALS(),
};

// OT3-923: the web terrain reads the layer tiling (unit 0) and the blendmap nudge (unit 1) from
// osg_TextureMatrix0/1 (material.cpp sTextureMatrixUnits), the sky's clouds unit 0 (sky.cpp).
export const TERRAIN_TEXMAT = { textureMatrixUniforms: '0,1' };
export const SKY_TEXMAT = { textureMatrixUniforms: '0' };

// OT3-924: objects whose textures carry a TexMat (a NIF UVController: lava, waterfalls, flowing
// water, magic effects, glowing runes; or a static UV transform) get textureMatrixUniforms from
// ShaderVisitor::createProgram: the units of their textures (the xxxMapUV values) with a TexMat.
// A UVController covers every texture on its UV set, so all the material's units are listed.
// OT3-963: the materials the distortion bin's DISTORTION 1 variant is baked for (permutations()).
export const DISTORTION_MATERIALS = ['diffuse', 'alpha-tested', 'alpha-blended', 'additive'];
export const OBJECT_FOLLOW_MATERIALS = {
  'diffuse+auto normal': { maps: { diffuseMap: 0, normalMap: 1 }, normalFollows: true },
  'diffuse+auto specular': { maps: { diffuseMap: 0, specularMap: 1 }, specularFollows: true },
  'diffuse+auto normal+specular': { maps: { diffuseMap: 0, normalMap: 1, specularMap: 2 }, normalFollows: true, specularFollows: true },
  'additive+auto normal': { maps: { diffuseMap: 0, normalMap: 1 }, alphaBlend: true, additive: true, normalFollows: true },
  // OT3-1157 (on by default since 2026-12-10, row 34): a generated map is RG8 (reconstructNormalZ)
  // and named after the diffuse, so under a scrolling diffuse it follows it like an auto map; level 2
  // (high) adds the generated gloss map, which follows too.
  'diffuse+generated normal': { maps: { diffuseMap: 0, normalMap: 1 }, reconstructNormalZ: true, normalFollows: true },
  'diffuse+generated normal+gloss': { maps: { diffuseMap: 0, normalMap: 1, specularMap: 2 }, reconstructNormalZ: true, normalFollows: true, specularFollows: true },
};
// OT3-1844: what somebody sees of the looks keycheck.json allowed to be drawn with the nearest key. Read from the retail
// files: the enchantment glow reaches worn and held items, scrolls, doors, chests and objects that cast (never the body
// of a creature), so it meets a flame on Hopesfire (Almalexia fights with it) and Trueflame, the steam of the Mace of
// Aevar Stone-Singer, and the three scrolling gates of the Mortrag Glacier (a spell that opens or locks, Telekinesis).
// Without its own module the flame lost the glow its blade kept, the steam that and its own bright map, and a gate its glow and its generated relief for as
// long as it should have glowed. The ice wall of the Halls of Penumbra blends additively and gets a generated relief.
const GATE = { maps: { diffuseMap: 0 }, alphaBlend: true }, ICE_WALL = { maps: { diffuseMap: 0, normalMap: 1 }, alphaBlend: true, additive: true, reconstructNormalZ: true, normalFollows: true };
export const SEEN_MATERIALS = { // label: [material, units with a TexMat]
  'enchanted flame': [{ maps: { diffuseMap: 0, glowMap: 1 }, particle: true, alphaBlend: true, additive: true, soft: true }, ''],
  'enchanted steam': [{ maps: { diffuseMap: 0, emissiveMap: 1, glowMap: 2 }, particle: true, alphaBlend: true, soft: true }, ''],
  'glowing gate (UV animated diffuse)': [{ ...GATE, maps: { diffuseMap: 0, glowMap: 1 } }, '0'],
  'glowing gate+generated normal (UV animated diffuse)': [{ ...GATE, maps: { diffuseMap: 0, normalMap: 1, glowMap: 2 }, reconstructNormalZ: true, normalFollows: true }, '0'],
  'glowing gate+generated normal+gloss (UV animated diffuse)': [{ ...GATE, maps: { diffuseMap: 0, normalMap: 1, specularMap: 2, glowMap: 3 }, reconstructNormalZ: true, normalFollows: true, specularFollows: true }, '0'],
  'glowing gate+late generated (UV animated diffuse)': [{ ...GATE, maps: { diffuseMap: 0, specularMap: 1, glowMap: 2 }, reconstructNormalZ: true, specularFollows: true }, '0'],
  'ice wall+generated normal (UV animated diffuse)': [ICE_WALL, '0'],
  'ice wall+generated normal+gloss (UV animated diffuse)': [{ ...ICE_WALL, maps: { ...ICE_WALL.maps, specularMap: 2 }, specularFollows: true }, '0'],
};
export const OBJECT_TEXMAT_MATERIALS = ['diffuse', 'diffuse+glow', 'alpha-tested', 'alpha-blended', 'alpha-blended+tested', 'additive', 'additive+dark'];
export function texMatUnits(defines) {
  const units = new Set();
  for (const t of TEXTURES) if (defines[t] === '1') units.add(Number(defines[t + 'UV']));
  return [...units].sort((a, b) => a - b).join(',');
}

// Terrain (terrain/material.cpp createPasses): per layer, writeNormals only on the last layer.
export function terrainDefines({ normalMap = false, blendMap = false, specularMap = false, parallax = false, writeNormals = true, reconstructNormalZ = false }) {
  const b = (x) => (x ? '1' : '0');
  return { normalMap: b(normalMap), blendMap: b(blendMap), specularMap: b(specularMap), parallax: b(parallax),
    writeNormals: b(writeNormals), reconstructNormalZ: b(reconstructNormalZ), ...STEREO, ...TERRAIN_TEXMAT };
}

// realism: OT3-1306/1315/1147's webWaterRealism ([Water] web caustics / web water colour 2 / web shore
// foam: on for mid and high once the tier defaults are on, off on low, whose shader stays as it was).
// OT3-1174: the ripple map's layout per [Water] ripple map size (ripplestep.hpp layoutFor): 1024 at
// 2.5 units a texel on mid and high, 512 at 5 on low (play/index.html TIER).
export const RIPPLE_LAYOUTS = { 1024: { size: '1024.0', scale: f(2.5) }, 512: { size: '512.0', scale: f(5) } };
export const waterDefines = (refraction, realism = false, ripple = RIPPLE_LAYOUTS[1024], blur = true, rain = '2') => ({ // water.cpp:710-742, [Water] refraction = true, rain ripple detail = 2
  waterRefraction: refraction ? '1' : '0', rainRippleDetail: rain, rippleMapWorldScale: ripple.scale, rippleMapSize: ripple.size,
  sunlightScattering: '1', wobblyShores: '1', webWaterRealism: realism ? '1' : '0', reflectionBlurEnabled: blur ? '1' : '0', reflectionBlur: '0.006', ...STEREO,
});

// OT3-1834: generated maps (OT3-1157) exist only where the tier makes them, mid and high, and those write two
// shadow maps (play/index.html TIER.genNormals, .shadowMaps; keycheck.mjs pageDefineSets holds the two
// together). So the keys that carry one are baked for the two-map sets only. ?gennormals= on the low tier is a
// debugging switch: the world then draws with the nearest key (OT3-1801).
export const generatesMaps = (globals) => globals.shadow_texture_unit_list !== '0';

// Every permutation: [template, defines, label, programIds, StateSet defines, when]. `when` (globals ->
// bool), if present, says which global define sets it is expanded under. A program pairs one vertex and one
// fragment permutation (the bake gives a program's two modules matching varying locations); a
// shader several programs share (fullscreen_tri.vert, shadowcasting.vert) lists them all.
export function permutations() {
  const out = [];
  let nextId = 0;
  const program = (name, defines, label) => { const id = nextId++; out.push([`${name}.vert`, defines, label, [id]], [`${name}.frag`, defines, label, [id]]); };
  const have = new Set(); // objects.vert keys: the same material from two lists is one program
  const object = (m, label) => {
    const d = materialDefines(m), k = permutationKey('objects.vert', d);
    if (have.has(k)) return;
    have.add(k);
    program('objects', d, label);
  };
  for (const [label, m] of Object.entries(OBJECT_MATERIALS)) object(m, `objects ${label}`);
  for (const [base, m] of Object.entries(GEAR_MATERIALS)) for (const [v, g] of Object.entries(generatedVariants(m))) object(g, `objects ${base}+${v}`);
  // OT3-1800 (pass 307): the Alteration ring's NiUVController scrolls uvSet 0 only, so only unit 0 (the diffuse)
  // has a TexMat, not the env map's unit 3 (texMatUnits would list both).
  program('objects', { ...materialDefines(OBJECT_MATERIALS['additive+env']), textureMatrixUniforms: '0' }, 'objects additive+env (UV animated diffuse)');
  { // OT3-1800: the retail NIF tuples the hand list lacks
    const listed = new Set(out.map(([t, d]) => permutationKey(t, d)));
    for (const t of readNifMaterials()) {
      const d = nifMaterialDefines(t);
      if (listed.has(permutationKey('objects.vert', d))) continue;
      listed.add(permutationKey('objects.vert', d));
      program('objects', d, `objects nif ${JSON.stringify(t.maps)} func=${t.alphaFunc}${t.blend ? ' blend' : ''}${t.additive ? ' add' : ''}${t.particle ? ' particle' : ''}${t.texmat ? ` tm[${t.texmat}] (UV animated diffuse)` : ''} (${t.example})`);
    }
  }
  for (const label of OBJECT_TEXMAT_MATERIALS) { // OT3-924
    const d = materialDefines(OBJECT_MATERIALS[label]);
    program('objects', { ...d, textureMatrixUniforms: texMatUnits(d) }, `objects ${label} (UV animated)`);
  }
  // OT3-1242 (WF0): an auto normal / specular map (its own unit, no TexMat) under a scrolling diffuse
  // reads the diffuse's coordinates; only the diffuse's unit is listed.
  for (const [label, m] of Object.entries(OBJECT_FOLLOW_MATERIALS)) program('objects', { ...materialDefines(m), textureMatrixUniforms: '0' }, `objects ${label} (follows a scrolling diffuse)`);
  // objects.frag imports two StateSet defines (#pragma import_defines(FORCE_OPAQUE, DISTORTION)),
  // which OSG inserts after the expansion (withOsgDefines): the character preview sets
  // FORCE_OPAQUE 1 on its root and 0 on blended parts (characterpreview.cpp:141, :252). The
  // vertex shader imports nothing, so these programs share the material's vertex source.
  // DISTORTION (postprocessor.cpp:170) needs a NIF distortion property retail meshes lack (below).
  // OT3-1834: a preview key has no nearest-key fallback (the bridge knows no permutation key for a
  // shader with StateSet defines), so a missing one takes the whole page to WebGL2. Every item, body part
  // and carried light of the retail files is here (keycheck.mjs, rules 'preview ...'), plus mods' GEQUAL test.
  const preview = (m, label) => {
    const force = m.alphaBlend ? '0' : '1';
    const d = materialDefines(m), id = nextId++, l = `objects ${label} (character preview FORCE_OPAQUE ${force})`;
    out.push(['objects.vert', d, l, [id]], ['objects.frag', d, l, [id], `#define FORCE_OPAQUE ${force}\n`]);
  };
  for (const label of ['diffuse', 'untextured', 'untextured+enchant', 'diffuse+normal1', 'diffuse+normal1+specular2', 'diffuse+env', 'diffuse+glow',
    'alpha-tested', 'alpha-tested+a2c', 'alpha-tested+normal1', 'alpha-tested greater', 'alpha-blended', 'alpha-blended+tested', 'alpha-blended+tested geq', 'additive',
    'diffuse+enchant', 'diffuse+env+enchant', 'alpha-tested+enchant', 'alpha-tested greater+enchant', 'alpha-blended+enchant', 'alpha-blended+tested+enchant',
    'alpha-tested+generated normal1', 'alpha-tested+generated normal1+gloss2', 'diffuse+glow1+generated normal2']) preview(OBJECT_MATERIALS[label], label);
  // No retail item: the one state the nearest key could not serve (finding 1354, webgpu-keyfallback.test.ts).
  preview({ maps: {}, alphaBlend: true }, 'untextured blended');
  for (const [base, m] of Object.entries(HELD_PARTICLES)) {
    preview(m, base);
    preview({ ...m, maps: { ...m.maps, glowMap: Object.keys(m.maps).length } }, `${base}+enchant`);
  }
  for (const [base, m] of Object.entries({ ...GEAR_MATERIALS, 'particle+glow1': HELD_PARTICLES['particle+glow1'] })) for (const [v, g] of Object.entries(generatedVariants(m))) preview(g, `${base}+${v}`);
  // OT3-963: the distortion bin's own variant (DISTORTION 1 from the bin prototype's stateset,
  // postprocessor.cpp:170), for the materials a mod's distortion mesh takes: 'diffuse' is s1020's
  // fixture (_distort.mjs), the others are the usual glass / haze / heat shimmer setups. Without
  // these the bin's draws have no module on WebGPU ("[gpu] wgsl miss" and nothing drawn).
  for (const label of DISTORTION_MATERIALS) {
    const d = materialDefines(OBJECT_MATERIALS[label]), id = nextId++, l = `objects ${label} (distortion bin DISTORTION 1)`;
    out.push(['objects.vert', d, l, [id]], ['objects.frag', d, l, [id], '#define DISTORTION 1\n']);
  }
  // groundcover: ShaderVisitor with the "groundcover" prefix (mwrender/groundcover.cpp), alpha-tested grass
  for (const [label, m] of Object.entries({ 'grass': { alphaFunc: GL.GEQUAL }, 'grass+a2c': { alphaFunc: GL.GEQUAL, a2c: true },
    'grass+normal': { maps: { diffuseMap: 0, normalMap: 1 }, alphaFunc: GL.GEQUAL }, 'grass opaque': {} })) {
    program('groundcover', materialDefines(m), `groundcover ${label}`);
  }
  // finding 1351: a clump whose normal map (high: and gloss map) the page made
  for (const [label, g] of Object.entries(generatedVariants({ maps: { diffuseMap: 0 }, alphaFunc: GL.GEQUAL })))
    if (!label.includes('enchant')) program('groundcover', materialDefines(g), `groundcover grass+${label}`);
  for (const [label, t] of Object.entries({
    // material.cpp: writeNormals only on the LAST layer, a blendmap on every layer but the first.
    // 'blended layer' (a middle layer) was written without writeNormals: false, i.e. the same
    // permutation as 'blended last layer', so every retail chunk with three or more layers drew
    // its middle layers with a missing module (s988 Seyda Neen, OT3-248).
    'base layer': { writeNormals: false }, 'last layer': {}, 'blended layer': { blendMap: true, writeNormals: false },
    'blended last layer': { blendMap: true }, 'normal': { normalMap: true }, 'normal+blend': { normalMap: true, blendMap: true },
    'normal+blend middle layer': { normalMap: true, blendMap: true, writeNormals: false },
    'normal+specular+blend middle layer': { normalMap: true, specularMap: true, blendMap: true, writeNormals: false },
    'normal(parallax)+blend middle layer': { normalMap: true, parallax: true, blendMap: true, writeNormals: false },
    'normal(rg)+blend middle layer': { normalMap: true, reconstructNormalZ: true, blendMap: true, writeNormals: false },
    'normal+specular+blend': { normalMap: true, specularMap: true, blendMap: true },
    'normal(parallax)+blend': { normalMap: true, parallax: true, blendMap: true },
    'normal(rg)+blend': { normalMap: true, reconstructNormalZ: true, blendMap: true },
    // OT3-1157: a generated terrain normal map (RG8) on a one-layer chunk and on the base layer.
    'normal(rg)': { normalMap: true, reconstructNormalZ: true },
    'base layer normal(rg)': { normalMap: true, reconstructNormalZ: true, writeNormals: false },
    'base layer normal': { normalMap: true, writeNormals: false }, 'base layer specular': { normalMap: true, specularMap: true, writeNormals: false },
  })) program('terrain', terrainDefines(t), `terrain ${label}`);
  // OT3-1073: the grouped layer passes (material.cpp createGroupedPasses): terrain.vert as the
  // blended layer above, byte for byte, with terrain_layers.frag for 2-4 layers of a group (a group
  // of 1 is a chunk whose layer count is 1 more than a multiple of 4), last group or not.
  for (const layerCount of ['1', '2', '3', '4']) {
    for (const writeNormals of [false, true]) {
      const d = terrainDefines({ blendMap: true, writeNormals }), id = nextId++;
      const l = `terrain ${layerCount} layers in one pass${writeNormals ? ' (last pass)' : ''}`;
      out.push(['terrain.vert', d, l, [id]], ['terrain_layers.frag', { ...d, layerCount }, l, [id]]);
      // The same with the normal maps the page makes ([Terrain] web ground one pass). All eight or none: such a key
      // must never fall back to the one without normalMap (terrain_layers.frag says why).
      const n = terrainDefines({ normalMap: true, reconstructNormalZ: true, blendMap: true, writeNormals }), nid = nextId++;
      const nl = `terrain ${layerCount} layers with normal maps in one pass${writeNormals ? ' (last pass)' : ''}`;
      out.push(['terrain.vert', n, nl, [nid]], ['terrain_layers.frag', { ...n, layerCount }, nl, [nid]]);
    }
  }
  for (const blend of ['0', '1']) program('terrain_composite', { blendMap: blend, ...TERRAIN_TEXMAT }, `terrain composite blendMap=${blend}`); // material.cpp createPasses
  program('sky', { ...STEREO, ...SKY_TEXMAT }, 'sky'); // sky.cpp
  program('rainsplash', { ...STEREO }, 'rain splashes'); // OT3-1256: sky.cpp createRainSplashes, ?splash=1
  program('rainfar', { ...STEREO }, 'far rain'); // OT3-1228: sky.cpp createFarRain, ?farrain=1
  program('water', waterDefines(true), 'water refraction'); // water.cpp:744
  program('water', waterDefines(false), 'water no refraction');
  program('water', waterDefines(true, true), 'water refraction realistic (OT3-1306)');
  program('water', waterDefines(false, true), 'water no refraction realistic (OT3-1306)');
  program('water', waterDefines(true, false, RIPPLE_LAYOUTS[512]), 'water refraction, 512 ripple map (low)'); // OT3-1174
  program('water', waterDefines(false, false, RIPPLE_LAYOUTS[512]), 'water no refraction, 512 ripple map (low)');
  // OT3-1692 (WS1): water.cpp drops the 5-tap reflection blur when the reflection is sky only (exterior at
  // reflection detail 0, every web tier), so each water program also exists with the single tap.
  for (const r of [true, false]) {
    const tag = r ? 'water refraction' : 'water no refraction';
    program('water', waterDefines(r, false, RIPPLE_LAYOUTS[1024], false), `${tag}, sky-only reflection`);
    program('water', waterDefines(r, true, RIPPLE_LAYOUTS[1024], false), `${tag} realistic, sky-only reflection`);
    program('water', waterDefines(r, false, RIPPLE_LAYOUTS[512], false), `${tag}, 512 ripple map (low), sky-only reflection`);
  }
  // Low: ?rainlite=1 (OT3-2503) writes rain ripple detail = 1, and ?shore=1 (OT3-2489) the realistic water.
  // Low has one shadow map, the dithered scene and no PBR-lite: 8 more fragment shaders.
  const lowSets = (g) => !generatesMaps(g) && g.sceneDither === '1' && g.pbrLite === '0';
  for (const real of [false, true]) for (const rain of ['2', '1']) for (const r of [true, false]) for (const blur of [true, false]) {
    if (!real && rain === '2') continue; // above
    program('water', waterDefines(r, real, RIPPLE_LAYOUTS[512], blur, rain), `water ${r ? 'refraction' : 'no refraction'}${real ? ' realistic' : ''}, 512 ripple map (low)${blur ? '' : ', sky-only reflection'}${rain === '1' ? ', sparse rain' : ''}`);
    for (const e of out.slice(-2)) { e[4] = ''; e[5] = lowSets; }
  }
  // OT3-3601: ?rainlite=1 on medium and high, their 1024 map and their two shadow maps.
  for (const real of [false, true]) for (const r of [true, false]) for (const blur of [true, false]) {
    program('water', waterDefines(r, real, RIPPLE_LAYOUTS[1024], blur, '1'), `water ${r ? 'refraction' : 'no refraction'}${real ? ' realistic' : ''}${blur ? '' : ', sky-only reflection'}, sparse rain`);
    for (const e of out.slice(-2)) { e[4] = ''; e[5] = generatesMaps; }
  }
  // shadow casting (mwshadowtechnique.cpp:937-947): one vertex shader, a fragment per alpha func
  const casting = [];
  for (let a = GL.NEVER; a <= GL.ALWAYS; ++a) {
    const id = nextId++;
    casting.push(id);
    out.push(['shadowcasting.frag', { alphaFunc: String(a), alphaToCoverage: '0', adjustCoverage: '1', useGPUShader4: '1' }, `shadow casting alphaFunc=${a}`, [id]]);
  }
  out.push(['shadowcasting.vert', {}, 'shadow casting', casting]);
  program('gui', {}, 'gui'); // myguirendermanager.cpp:464
  program('debug', {}, 'debug draw'); // debugdraw.cpp:375
  program('depthclipped', {}, 'precipitation occlusion'); // precipitationocclusion.cpp:60
  program('depthclipped', { ...STEREO }, 'transparent pass depth'); // transparentpass.cpp:43
  // fullscreen_tri.vert with every fragment drawn over a fullscreen triangle
  const fullscreen = [];
  const fsFrag = (t, d, label) => { const id = nextId++; fullscreen.push(id); out.push([t, d, label, [id]]); };
  fsFrag('fullscreen_tri.frag', {}, 'post fallback'); // pingpongcanvas.cpp:40
  const lum = { hdrExposureTime: f(0.9) }; // luminancecalculator.cpp:14, auto exposure speed = 0.9
  fsFrag('luminance/luminance.frag', lum, 'luminance');
  fsFrag('luminance/resolve.frag', lum, 'luminance resolve');
  for (const [n, l] of Object.entries(RIPPLE_LAYOUTS)) { // ripples.cpp setupFragmentPipeline (the WebGL2 fragment path); OT3-1174: 512 on low
    const ripple = { rippleMapSize: l.size };
    fsFrag('ripples_blobber.frag', ripple, n === '1024' ? 'ripples blobber' : `ripples blobber ${n}`);
    fsFrag('ripples_simulate.frag', ripple, n === '1024' ? 'ripples simulate' : `ripples simulate ${n}`);
  }
  out.push(['fullscreen_tri.vert', {}, 'fullscreen triangle', fullscreen]);
  for (const [label, [m, texmat]] of Object.entries(SEEN_MATERIALS)) // OT3-1844
    program('objects', { ...materialDefines(m), ...(texmat ? { textureMatrixUniforms: texmat } : {}) }, `objects ${label} (OT3-1844)`);
  // what browser captures added (wgsl/captured-keys.txt): the define maps above cannot predict
  // every material a mesh produces (a normal map on UV set 1, a particle system without the soft
  // effect, ...), a ?shaderlog=1 run lists exactly what the engine asked for.
  out.push(...capturedPermutations(readCapturedKeys(), out, nextId));
  for (const e of out) if (e[1].reconstructNormalZ === '1') { e[4] ??= ''; e[5] = generatesMaps; } // OT3-1834: RG8 = a generated map
  return out;
}

// ---- captured permutation keys (OT3-248) ----------------------------------------------------------
// wgsl/captured-keys.txt holds ShaderManager permutation keys (globalThis.__omwShaderKeys, which a
// ?shaderlog=1 capture saves as `keys`), one per line, '#' comments. They are expanded on the host
// like every entry above, with GLOBAL_DEFINES, so the corpus stays reproducible from the tree and
// a vertex and a fragment key with the same template and defines pair into one program (the bake
// needs programs to give both modules the same varying locations). Add a capture with
//   node wasm-build/webgpu/permutations.mjs --add-capture <omw-<label>-shaders.json | omw-shaderlog.json>
export const CAPTURED_KEYS = join(HERE, 'wgsl', 'captured-keys.txt');

export function readCapturedKeys(path = CAPTURED_KEYS) {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
}

// 'compatibility/objects.vert|a=1|b=0' -> ['objects.vert', { a: '1', b: '0' }] (permutationKey's inverse)
export function parseKey(key) {
  const [t, ...kv] = key.split('|');
  const d = {};
  for (const x of kv) {
    const i = x.indexOf('=');
    if (i <= 0) throw new Error(`bad permutation key part '${x}' in ${key}`);
    d[x.slice(0, i)] = x.slice(i + 1);
  }
  return [t.startsWith('compatibility/') ? t.slice('compatibility/'.length) : t, d];
}

// The captured keys the built-in list lacks, as permutations: vertex + fragment pairs with equal
// defines become programs; a lone stage whose template has no other source in the list is
// reported and left out (a module without a program cannot share varying locations).
export function capturedPermutations(keys, existing = [], firstId = 0, { notOnWeb = NOT_ON_WEB, warn = (m) => console.error(m) } = {}) {
  const have = new Set(existing.map(([t, d]) => permutationKey(t, d)));
  const groups = new Map();
  for (const key of new Set(keys)) {
    if (have.has(key)) continue;
    const [t, d] = parseKey(key);
    const full = permutationKey(t, d);
    if (full !== key) throw new Error(`permutation key not in ShaderManager's order: ${key}`);
    if (templateOfKey(key) in notOnWeb) continue;
    const dot = t.lastIndexOf('.');
    const g = `${t.slice(0, dot)}|${key.slice(key.indexOf('|') + 1 || key.length)}`;
    if (!groups.has(g)) groups.set(g, {});
    groups.get(g)[t.slice(dot + 1)] = [t, d];
  }
  const out = [];
  let id = firstId;
  for (const [g, st] of groups) {
    if (st.vert && st.frag) {
      const label = `captured ${g.split('|', 1)[0]} #${id}`;
      out.push([st.vert[0], st.vert[1], label, [id]], [st.frag[0], st.frag[1], label, [id]]);
      ++id;
    } else warn(`captured key without its other stage, left out: ${permutationKey(...(st.vert || st.frag || st.comp))}`);
  }
  return out;
}

// A key captured on an engine before OT3-923 lacks the textureMatrixUniforms define that
// terrain, terrain_composite and sky permutations carry now: the same material as the tree builds it.
export function keyAtHead(key) {
  const [t, d] = parseKey(key);
  const extra = /^terrain(_composite)?\.(vert|frag)$/.test(t) ? TERRAIN_TEXMAT : /^sky\.(vert|frag)$/.test(t) ? SKY_TEXMAT : null;
  if (!extra || d.textureMatrixUniforms !== undefined) return key;
  return permutationKey(t, { ...d, ...extra });
}

// Appends the keys of a capture the corpus does not have yet; returns them.
export function addCapture(capture, path = CAPTURED_KEYS, label = '') {
  const keys = ((capture.shaderlog ? capture.shaderlog.keys : capture.keys) || []).map(keyAtHead);
  const before = readCapturedKeys(path);
  const known = new Set([...permutations().map(([t, d]) => permutationKey(t, d)), ...before]);
  const fresh = [...new Set(keys)].filter((k) => !known.has(k) && !(templateOfKey(k) in NOT_ON_WEB));
  if (fresh.length) {
    const head = existsSync(path) ? readFileSync(path, 'utf8') : CAPTURED_HEADER;
    writeFileSync(path, head.replace(/\n*$/, '\n') + `# ${new Date().toISOString().slice(0, 10)} ${label}\n` + fresh.join('\n') + '\n');
  }
  return fresh;
}

const CAPTURED_HEADER = `# ShaderManager permutation keys seen in browser captures that permutations.mjs's own list lacks.
# Written by: node wasm-build/webgpu/permutations.mjs --add-capture <capture.json>  (docs/WEBGPU.md WG5)
# Expanded on the host with GLOBAL_DEFINES like every other permutation; vert+frag pairs = programs.
`;

// ---- OSG's own program ---------------------------------------------------------------------------
// OT3-2081: osg::StateSet::setGlobalDefaults (deps/src/osg/src/osg/StateSet.cpp, gl3_VertexShader and
// gl3_FragmentShader for GLSL ES 3.00) gives every drawable without a program these two. They carry no
// name, so the bridge logs a miss with an empty template. In the game: the quad that copies a cell's
// local map into the world map's overlay, and a save's overlay at load (globalmap.cpp). Byte for byte as
// OSG has them: the module is found by the hash of the source.
export const OSG_DEFAULT_PROGRAM = {
  vert: `#version 300 es
// gl3_VertexShader
#ifdef GL_ES
    precision highp float;
#endif
in vec4 osg_Vertex;
in vec4 osg_Color;
in vec4 osg_MultiTexCoord0;
uniform mat4 osg_ModelViewProjectionMatrix;
out vec2 texCoord;
out vec4 vertexColor;
void main(void)
{
    gl_Position = osg_ModelViewProjectionMatrix * osg_Vertex;
    texCoord = osg_MultiTexCoord0.xy;
    vertexColor = osg_Color;${' '}
}
`,
  frag: `#version 300 es
// gl3_FragmentShader
#ifdef GL_ES
    precision highp float;
#endif
uniform sampler2D baseTexture;
in vec2 texCoord;
in vec4 vertexColor;
out vec4 color;
void main(void)
{
    color = vertexColor * texture(baseTexture, texCoord);
}
`,
};
export function osgDefaultSources() {
  return Object.entries(OSG_DEFAULT_PROGRAM).map(([stage, source]) => ({ hash: hashSource(source), stage, source,
    template: `osg/default.${stage}`, key: `osg/default.${stage}`, labels: ['a drawable without a program (OSG)'] }));
}

// ---- omwfx post-processing passes ----------------------------------------------------------------
// fx/pass.cpp getPassHeader + Pass::compile, re-assembled for the web build (its __EMSCRIPTEN__
// branches): the header template and the default vertex shader are read from pass.cpp itself, the
// flat omw_* uniforms come from the engine's StateUpdater (shader_expand --fx-flat), each
// technique's uniforms follow Types::UniformBase::getGLSL (default values, static unless
// `static = false`). The structure is the engine's; the bytes may differ from a WebGL capture
// (#line numbers), so a capture's omwfx sources win when both exist. FX_DEFINES lists every
// placeholder; a template placeholder it lacks fails the run (the template changed).
export { OMWFX_DIR } from './wgsl-bake.mjs'; // fsroot/resources/vfs/shaders, as the engine loads them
const PASS_CPP = join(ROOT, 'openmw', 'components', 'fx', 'pass.cpp');
const POSTPROCESSOR_CPP = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender', 'postprocessor.cpp');

// Technique::getNormals() is `pass_normals = true && mSupportsNormals`, and PostProcessor hands the
// technique mNormalsSupported, which the web build never sets: under __EMSCRIPTEN__ the constructor
// nulls ext->glDisablei (the WebGL2 indexed-blend smoke bug), so every web pass is compiled with
// OMW_NORMALS 0 whatever the technique asks for. Read from the engine, as the header is: the bake
// once emitted OMW_NORMALS 1 for debug.omwfx (pass_normals = true), so its hash never matched what
// the browser compiled and the WebGPU chain fell back to a copy (OT3-252, s1010/s1012 on
// webgpu-b7c6786: "wgsl miss: main c63a1583ea230662").
export function webSupportsNormalsRT(cpp = readFileSync(POSTPROCESSOR_CPP, 'utf8')) {
  for (const m of cpp.matchAll(/#if defined\(ANDROID\) \|\| defined\(__EMSCRIPTEN__\)([\s\S]*?)#endif/g))
    if (/ext->glDisablei = nullptr;/.test(m[1])) return false;
  if (!/mNormalsSupported = true;/.test(cpp)) throw new Error('postprocessor.cpp: mNormalsSupported is never set: the normals rule changed');
  return true;
}

const rawString = (cpp, start) => {
  const i = cpp.indexOf(start);
  if (i < 0) throw new Error(`fx/pass.cpp: no ${start}`);
  const b = i + start.length, e = cpp.indexOf(')GLSL"', b);
  return cpp.slice(b, e);
};

export function fxDefines({ fragOut, hdr, normals, flat, reverseZ = GLOBAL_DEFINES.reverseZ }) {
  return [ // fx/pass.cpp getPassHeader, in its order (each replaced everywhere, in turn)
    ['@pointLightCount', String(40 * 3)], // SceneUtil::PPLightBuffer::sMaxPPLightsArraySize
    ['@apiVersion', '5'], // OPENMW_POSTPROCESSING_API_REVISION (CMakeLists.txt)
    ['@version', '300'], ['@multiview', '0'], ['@fragmentStage', fragOut ? '1' : '0'], ['@builtinSampler', 'sampler2D'],
    ['@profile', 'es'], ['@extensions', ''], ['@uboStruct', flat], ['@structUniform', ''], ['@ubo', '0'],
    ['@normals', normals ? '1' : '0'], ['@reverseZ', reverseZ], ['@radialFog', '1'], ['@exponentialFog', '0'], ['@hdr', hdr ? '1' : '0'],
    ['@in', 'in'], ['@out', 'out'], ['@position', 'gl_Position'], ['@texture1D', 'texture'], ['@texture2DArray', 'texture'],
    ['@texture2D', 'texture'], ['@texture3D', 'texture'], ['@vertex', '_omw_Vertex'], ['@fragColor', '_omw_FragColor'],
    ['@useBindings', '1'], ['@fragBinding', 'out vec4 omw_FragColor;'],
  ];
}

function braceBody(text, open) {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return { body: text.slice(open + 1, i), end: i };
  }
  throw new Error('unbalanced omwfx block');
}
const lineOf = (text, i) => text.slice(0, i).split('\n').length - 1;
const fmtF = (x) => Number(x).toFixed(6);

// One technique file -> { name, passes: [{ name, vert, frag }] } (fragment passes; the shipped
// techniques have no compute pass).
export function assembleTechnique(file, flat) {
  const text = readFileSync(join(OMWFX_DIR, file), 'utf8');
  const cpp = readFileSync(PASS_CPP, 'utf8');
  const header = rawString(cpp, 'std::string header = R"GLSL(');
  const defaultVertex = rawString(cpp, 'constexpr char s_DefaultVertex[] = R"GLSL(');
  const uniforms = [];
  for (const m of text.matchAll(/(^|\n)\s*uniform_(float|int|bool|vec2|vec3|vec4|sampler_1d|sampler_2d|sampler_3d)\s+([A-Za-z_]\w*)\s*\{/g)) {
    const { body } = braceBody(text, m.index + m[0].length - 1);
    const dflt = /\bdefault\s*=\s*([^;]+);/.exec(body);
    if (/\bsize\s*=/.test(body)) throw new Error(`${file}: array uniform ${m[3]} is not handled`);
    const type = m[2], name = m[3], isStatic = !/\bstatic\s*=\s*false/.test(body);
    if (type.startsWith('sampler_')) { uniforms.push(`uniform sampler${type.slice(8).toUpperCase()} ${name};`); continue; }
    const v = dflt ? dflt[1].trim() : '';
    if (!isStatic) { uniforms.push(`uniform ${type} ${name};`); continue; }
    if (type === 'float') uniforms.push(`const float ${name}=${fmtF(v || 0)};`);
    else if (type === 'int') uniforms.push(`const int ${name}=${parseInt(v || '0', 10)};`);
    else if (type === 'bool') uniforms.push(`const bool ${name}=${v === 'true' ? 'true' : 'false'};`);
    else {
      const n = Number(type.slice(3));
      const parts = (/\(([^)]*)\)/.exec(v) || [, ''])[1].split(',').map((x) => x.trim()).filter(Boolean);
      uniforms.push(`const ${type} ${name}=${type}(${Array.from({ length: n }, (_, k) => fmtF(parts[k] ?? 0)).join(',')});`);
    }
  }
  let preamble = '';
  const sh = /(^|\n)\s*shared\s*\{/.exec(text);
  if (sh) { const open = sh.index + sh[0].length - 1; preamble = `\n#line ${lineOf(text, open) + 1}\n${braceBody(text, open).body}\n`; }
  const tech = /(^|\n)\s*technique\s*\{/.exec(text);
  const techBody = tech ? braceBody(text, tech.index + tech[0].length - 1).body : '';
  const flag = (k) => new RegExp(`\\b${k}\\s*=\\s*true`).test(techBody);
  const hdr = flag('hdr'), normals = flag('pass_normals') && webSupportsNormalsRT();
  const passes = [];
  for (const m of text.matchAll(/(^|\n)\s*(fragment|vertex|compute)\s+([A-Za-z_]\w*)\s*(\(([^)]*)\))?\s*\{/g)) {
    if (m[2] !== 'fragment') throw new Error(`${file}: ${m[2]} passes are not handled`);
    const open = m.index + m[0].length - 1;
    const block = `\n#line ${lineOf(text, open) + 1}\n${braceBody(text, open).body}\n`;
    const rts = [];
    for (const kv of (m[5] || '').split(',')) { const r = /^\s*rt[123]\s*=\s*([A-Za-z_]\w*)\s*$/.exec(kv); if (r) rts.push(r[1]); }
    const build = (fragOut, body) => {
      let h = header;
      for (const [d, val] of fxDefines({ fragOut, hdr, normals, flat })) for (let p = h.indexOf(d); p >= 0; p = h.indexOf(d)) h = h.slice(0, p) + val + h.slice(p + d.length);
      const left = /@[A-Za-z_]\w*/.exec(h);
      if (left) throw new Error(`fx/pass.cpp header placeholder ${left[0]} is not in FX_DEFINES`);
      if (fragOut) for (const t of rts) h += `uniform sampler2D ${t};`;
      for (const u of uniforms) h += u;
      h += preamble;
      const v = h.indexOf('#version'); // __EMSCRIPTEN__: #version first, then the precision lines
      if (v > 0) h = h.slice(v);
      const eol = h.indexOf('\n');
      let prec = 'precision highp float;\nprecision highp int;\n';
      if (fragOut) prec += 'precision highp sampler2D;\nprecision highp sampler2DShadow;\nprecision highp sampler2DArray;\n';
      h = h.slice(0, eol + 1) + prec + h.slice(eol + 1);
      return (h + body).replaceAll('omw.', 'omw_'); // Pass::compile finalizeSource
    };
    passes.push({ name: m[3], vert: build(false, defaultVertex), frag: build(true, block) });
  }
  return { name: file, passes };
}

export function omwfxSources(flat) {
  return readdirSync(OMWFX_DIR).filter((f) => f.endsWith('.omwfx')).sort().map((f) => assembleTechnique(f, flat));
}

// The permutation key ShaderManager::getShader publishes: 'compatibility/<t>|k=v|...' over the
// per-shader defines in std::map (byte) order.
export function permutationKey(template, defines) {
  const t = template.includes('/') && /^(compatibility|core)\//.test(template) ? template : `compatibility/${template}`;
  return [t, ...Object.keys(defines).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).map((k) => `${k}=${defines[k]}`)].join('|');
}

// scene_logic.cpp variantKey: '#define FORCE_OPAQUE 1\n' -> '|#FORCE_OPAQUE=1'
export const variantKey = (osgDefines = '') => [...osgDefines.matchAll(/^#define (\S+)(?: (\S+))?$/gm)].map((m) => `|#${m[1]}=${m[2] ?? ''}`).join('');

export function specText(globals, perms) {
  const lines = Object.entries(globals).map(([k, v]) => `@${k}=${v}`);
  for (const [t, d] of perms) {
    lines.push(`>${t}`);
    for (const [k, v] of Object.entries(d)) lines.push(`${k}=${v}`);
    lines.push('.');
  }
  return lines.join('\n') + '\n';
}

// Parses shader_expand's output: '=== <index> <ok|fail> <bytes>\n<source>\n' per block.
export function parseExpandOutput(buf) {
  const out = [];
  let i = 0;
  while (i < buf.length) {
    const nl = buf.indexOf(10, i);
    const head = /^=== (\d+) (ok|fail) (\d+)$/.exec(buf.subarray(i, nl).toString('utf8'));
    if (!head) throw new Error(`bad shader_expand output at byte ${i}`);
    const len = Number(head[3]);
    out.push({ index: Number(head[1]), ok: head[2] === 'ok', source: buf.subarray(nl + 1, nl + 1 + len).toString('utf8') });
    i = nl + 1 + len + 1;
  }
  return out;
}

export function buildExpander({ force = false } = {}) {
  const deps = [EXPAND_SRC, join(ROOT, 'openmw', 'components', 'shader', 'shadermanager.cpp'),
    join(ROOT, 'openmw', 'components', 'shader', 'glesrewrite.hpp')];
  if (!force && existsSync(EXPAND_BIN) && deps.every((d) => statSync(d).mtimeMs <= statSync(EXPAND_BIN).mtimeMs)) return EXPAND_BIN;
  const osgInclude = [join(ROOT, 'deps', 'wasm64', 'include'), join(ROOT, '..', '..', '..', 'deps', 'wasm64', 'include')]
    .find((p) => existsSync(join(p, 'osg', 'Program')));
  if (!osgInclude) throw new Error('no OSG headers (deps/wasm64/include): see CLAUDE.md "Gitignored build inputs"');
  if (!existsSync(join(GLES_INCLUDE, 'GLES2', 'gl2.h'))) throw new Error('no GLES headers: run wasm-build/webgpu/fetch-shader-tools.sh');
  mkdirSync(dirname(EXPAND_BIN), { recursive: true });
  const fresh = `${EXPAND_BIN}.${process.pid}`; // renamed into place: another process may be running the old one, or building too
  const r = spawnSync('g++', ['-std=c++20', '-O1', '-w', '-I', join(HERE, 'tools', 'stub'), '-I', GLES_INCLUDE,
    '-I', join(ROOT, 'openmw'), '-I', join(ROOT, 'openmw', 'components'), '-I', osgInclude, EXPAND_SRC, '-o', fresh,
    '-no-pie', '-Wl,--unresolved-symbols=ignore-all'], { encoding: 'utf8' });
  if (r.status !== 0) { rmSync(fresh, { force: true }); throw new Error(`shader_expand build failed:\n${(r.stderr || '').slice(0, 4000)}`); }
  renameSync(fresh, EXPAND_BIN);
  return EXPAND_BIN;
}

// OSG's StateSet define insertion (deps/src/osg Shader.cpp PerContextShader::compileShader), as
// scene_logic.cpp withShaderDefines does it for the bridge's hash: CRLF -> ' \n', the first
// '#version' line moved in front of the defines and commented out in place.
export function withOsgDefines(source, defineStr) {
  if (!defineStr) return source;
  let src = source.replaceAll('\r\n', ' \n'), version = '', prev = 0;
  while (prev !== -1) {
    const m = /[^ \t]/.exec(src.slice(prev));
    if (!m) break;
    const start = prev + m.index;
    const nl = src.slice(start).search(/[\n\r]/);
    if (nl < 0) break;
    const end = start + nl;
    if (end - start >= 8 && src.startsWith('#version', start)) {
      version = src.slice(start, end + 1);
      if (!version.endsWith('\n')) version += '\n';
      src = src.slice(0, start) + '// following version spec has been automatically reassigned to start of source list: ' + src.slice(start);
      break;
    }
    prev = end + 1 < src.length ? end + 1 : -1;
  }
  return version + defineStr + src;
}

// OT3-1048: the page writes [Shadows] number of shadow maps = 1 on low and 2 on mid and high
// (play/index.html TIER.shadowMaps), and ShadowManager::getShadowDefines turns that into
// shadow_texture_unit_list "0" or "0,1": every shadowed scene shader exists twice, with one hash
// each. The corpus holds both (a source WebGPU has no module for is a skipped draw).
export const SHADOW_MAP_COUNTS = [1, 2];
export const shadowUnitList = (n) => Array.from({ length: n }, (_, i) => String(i)).join(',');
// OT3-1199: [Shaders] pbr lite is a define too, and a player may opt in or out on any tier (?pbr=),
// so every shadow map count is expanded with PBR-lite off and on.
export const PBR_LITE_VALUES = ['0', '1'];
// OT3-1110: the HDR scene is on by default on mid and high with a discrete GPU (maintainer 2026-12-09,
// play/index.html OMW_HDR_TIER_DEFAULTS), and WebGPU always has an RGBA16F target, so
// renderingmanager.cpp defines sceneDither 0 there (WebScene::sceneDither: the float target keeps
// the levels); ?hdr=0 and the low tier keep 1. Every set is expanded with both, or a WebGPU HDR boot
// has no module for any scene shader.
export const SCENE_DITHER_VALUES = ['1', '0'];
export const GLOBAL_DEFINE_SETS = SHADOW_MAP_COUNTS.flatMap((n) => PBR_LITE_VALUES.flatMap((pbr) => SCENE_DITHER_VALUES.map((dither) =>
  ({ ...GLOBAL_DEFINES, shadow_texture_unit_list: shadowUnitList(n), pbrLite: pbr, sceneDither: dither }))));

// Expands every permutation under each global define set (GLOBAL_DEFINE_SETS: one per shadow map
// count the page writes; a single object is one set) and merges them by source hash; returns
// { keys, sources: [{hash, stage, source, template, key, labels}], programs, failed, log }.
export function expandAll(perms = permutations(), globals = GLOBAL_DEFINE_SETS, work = join(TOOLS_DIR, 'build')) {
  const sets = Array.isArray(globals) ? globals : [globals];
  const parts = sets.map((g, k) => expandWith(perms.filter((p) => !p[5] || p[5](g)), g, work, k === 0, k));
  if (parts.length === 1) return parts[0];
  const keys = [...new Set(parts.flatMap((x) => x.keys))];
  const byHash = new Map();
  for (const x of parts) {
    for (const e of x.sources) {
      if (byHash.has(e.hash)) { const l = byHash.get(e.hash).labels; for (const x of e.labels) if (!l.includes(x)) l.push(x); }
      else byHash.set(e.hash, { ...e, labels: [...e.labels] });
    }
  }
  const programs = [...new Set(parts.flatMap((x) => x.programs.map(([v, f]) => `${v}:${f}`)))].map((p) => p.split(':'));
  return { keys, sources: [...byHash.values()], programs, failed: parts.flatMap((x) => x.failed), log: parts.map((x) => x.log).join(''),
    keyIndex: parts.flatMap((x) => x.keyIndex) };
}

// One global define set (expandAll); the omwfx passes and OSG's own program (globals-independent) only
// with `withFx`.
function expandWith(perms, globals, work, withFx, set = 0) {
  const bin = buildExpander();
  // names of this process's own: two runs sharing one tools folder would read each other's
  const spec = join(work, `permutations.${process.pid}.spec`), out = join(work, `permutations.${process.pid}.out`);
  writeFileSync(spec, specText(globals, perms));
  const r = spawnSync(bin, [SHADER_DIR + '/', spec, out], { encoding: 'utf8' });
  if (r.status !== 0 && r.status !== 1) throw new Error(`shader_expand: ${r.stderr}`);
  const blocks = parseExpandOutput(readFileSync(out));
  for (const f of [spec, out]) rmSync(f, { force: true });
  // OT3-1801: [set, hash, key] of every ShaderManager source, for the bridge's
  // nearest-key fallback (wgsl-bake.mjs writes the translated ones to wgsl/out/fallback.idx).
  const failed = [], sources = [], seen = new Map(), keys = [], ends = new Map(), keyIndex = [];
  for (const b of blocks) {
    const [t, d, label, ids, osgDefines] = perms[b.index];
    const key = permutationKey(t, d);
    if (!b.ok) { failed.push({ key, label }); continue; }
    keys.push(key);
    const stage = t.endsWith('.vert') ? 'vert' : t.endsWith('.frag') ? 'frag' : 'comp';
    b.source = withOsgDefines(b.source, osgDefines);
    const hash = hashSource(b.source);
    keyIndex.push([set, hash, key + variantKey(osgDefines)]); // finding 1354: with its StateSet define, if it has one
    for (const id of ids || []) {
      if (!ends.has(id)) ends.set(id, {});
      ends.get(id)[stage] = hash;
    }
    if (seen.has(hash)) { seen.get(hash).labels.push(label); continue; }
    const e = { hash, stage, source: b.source, template: key.split('|', 1)[0], key, labels: [label] };
    seen.set(hash, e);
    sources.push(e);
  }
  // omwfx passes (a technique's passes share one vertex source)
  const flat = withFx ? spawnSync(bin, ['--fx-flat'], { encoding: 'utf8' }).stdout : '';
  let fxId = -1;
  for (const t of withFx ? omwfxSources(flat) : []) {
    for (const p of t.passes) {
      const ends1 = {};
      for (const [stage, source] of [['vert', p.vert], ['frag', p.frag]]) {
        const hash = hashSource(source);
        ends1[stage] = hash;
        const label = `omwfx ${t.name}:${p.name}`;
        if (seen.has(hash)) { seen.get(hash).labels.push(label); continue; }
        const e = { hash, stage, source, template: `omwfx/${t.name}:${p.name}.${stage}`, key: `omwfx/${t.name}:${p.name}.${stage}`, labels: [label] };
        seen.set(hash, e);
        sources.push(e);
      }
      ends.set(fxId--, ends1);
    }
  }
  if (withFx) { // OSG's own program: no defines either
    const osg = osgDefaultSources();
    sources.push(...osg);
    ends.set(fxId--, Object.fromEntries(osg.map((e) => [e.stage, e.hash])));
  }
  const programs = [...new Set([...ends.values()].filter((p) => p.vert && p.frag).map((p) => `${p.vert}:${p.frag}`))].map((s) => s.split(':'));
  return { keys, sources, programs, failed, log: r.stderr, keyIndex };
}

// The corpus in the capture's format (wgsl-bake.mjs loadCorpus), plus where each source came from.
export function toCorpus(x) {
  return {
    format: 'omw-shaderlog/1', origin: 'host permutations (wasm-build/webgpu/permutations.mjs)', keys: x.keys, programs: x.programs,
    keyIndex: x.keyIndex || [],
    sources: x.sources.map((s) => ({ hash: s.hash, stage: s.stage === 'vert' ? 35633 : 35632, template: s.template, key: s.key, labels: s.labels, source: s.source })),
  };
}

/** OT3-1189: a setting players have by default whose shader is not in this list ends the bake here, and so does a check
 *  that breaks (the page's settings lines use something its sandbox lacks). (Imported here: keycheck.mjs imports this file.) */
export async function mayBake(outPath, { warn = false, load = () => import('./keycheck.mjs') } = {}) {
  let why = '';
  try {
    const { checkAll, report, stopsBake } = await load();
    const checked = checkAll(), text = report(checked);
    if (text) console.log(text);
    if (stopsBake(checked)) why = 'players could ask WebGPU for shaders this list lacks (above)';
  } catch (e) {
    const at = /^\s*at .*/m.exec((e && e.stack) || '');
    why = `the check itself broke, so nothing is known about the list: ${(e && e.message) || e}${at ? ` (${at[0].trim()})` : ''}. Mend wasm-build/webgpu/pagestarts.mjs or keycheck.mjs`;
  }
  if (!why) return true;
  console.error(`KEYCHECK FAILED: ${why}. ${warn ? 'OMW_KEYCHECK=warn: baking all the same.' : 'OMW_KEYCHECK=warn bakes all the same.'}`);
  if (!warn) rmSync(outPath, { force: true }); // wgsl-bake.mjs must not go on with an older one
  return warn;
}

async function main(argv) {
  const a = argv.indexOf('--add-capture');
  if (a >= 0) {
    const f = argv[a + 1];
    const fresh = addCapture(JSON.parse(readFileSync(f, 'utf8')), CAPTURED_KEYS, f.split('/').pop());
    console.log(`${fresh.length} new permutation keys -> ${CAPTURED_KEYS}`);
    for (const k of fresh) console.log(`  ${k}`);
    return 0;
  }
  const i = argv.indexOf('--out');
  const outPath = i >= 0 ? argv[i + 1] : DEFAULT_HOST_CORPUS;
  if (!await mayBake(outPath, { warn: process.env.OMW_KEYCHECK === 'warn' })) return 1;
  const x = expandAll();
  for (const fl of x.failed) console.log(`EXPAND FAILED ${fl.label}: ${fl.key}`);
  if (x.log.trim()) console.log(x.log.trim());
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(toCorpus(x), null, 1) + '\n');
  console.log(`${x.keys.length} permutations, ${x.sources.length} distinct sources -> ${outPath}`);
  return x.failed.length ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => { console.error(e); process.exitCode = 1; });
