// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1073: the web draws a terrain chunk's texture layers four at a time. Upstream draws a chunk
// once per layer (2.4 layers a quarter-cell chunk, 3.7 a half cell, 5.6 a whole cell on the retail
// land, counted from the masters' VTEX), and every pass runs the whole terrain fragment shader
// (32 point lights, the shadow lookup, fog). terrain/material.cpp createGroupedPasses binds up to
// four layers and their blendmaps and terrain_layers.frag sums them before lighting once. These pin
// that the grouped passes give the per-layer result (the blend algebra, with the shader's formulas),
// and the engine, shader, page and WebGPU corpus wiring. The shader's expansion, GLSL ES 3.00
// validity and WGSL translation are in webgpu-wgsl.test.ts's host corpus test.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { glslCut, hasGpp, runGlsl } from './glslhost';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const material = join(root, 'openmw', 'components', 'terrain', 'material.cpp');
const trees = [join(root, 'openmw', 'files', 'shaders'), join(root, 'fsroot', 'resources', 'shaders')];
const engine = existsSync(material) && trees.every((d) => existsSync(d)) ? {} : { skip: 'openmw/ or fsroot/ is not part of the server image' };
const read = (p: string): string => readFileSync(p, 'utf8');

type V3 = [number, number, number];
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const had = (a: V3, b: V3): V3 => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
const mix = (a: V3, b: V3, t: number): V3 => add(mul(a, 1 - t), mul(b, t));

/** A deterministic generator (the test must not flake). */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
}

interface Pixel { tex: V3[]; w: number[]; lighting: V3; specular: V3; fogColor: V3; fog: number; vertexAlpha: number }

/** One pass's fragment (terrain.frag or terrain_layers.frag): rgb lit and fogged, alpha. */
function shade(colour: V3, alpha: number, p: Pixel): { rgb: V3; a: number } {
  const lit = add(had(colour, p.lighting), p.specular);
  return { rgb: mix(lit, p.fogColor, p.fog), a: alpha * p.vertexAlpha };
}

/** The framebuffer after the passes: SRC_ALPHA, ZERO for the first, SRC_ALPHA, ONE after (material.cpp). */
function blend(passes: { rgb: V3; a: number }[]): V3 {
  let dst: V3 = [0, 0, 0];
  passes.forEach((s, k) => { dst = k === 0 ? mul(s.rgb, s.a) : add(dst, mul(s.rgb, s.a)); });
  return dst;
}

/** Upstream: a pass per layer, terrain.frag: rgb = tex, alpha = w. */
const perLayer = (p: Pixel): V3 => blend(p.tex.map((t, i) => shade(t, p.w[i]!, p)));

/** OT3-1073: a pass per group of 4, terrain_layers.frag: rgb = sum(w t) / max(W, 1e-5), alpha = W. */
function grouped(p: Pixel, per = 4): { out: V3; passes: number } {
  const passes: { rgb: V3; a: number }[] = [];
  for (let first = 0; first < p.tex.length; first += per) {
    let sum: V3 = [0, 0, 0], cov = 0;
    for (let i = first; i < Math.min(p.tex.length, first + per); i++) { sum = add(sum, mul(p.tex[i]!, p.w[i]!)); cov += p.w[i]!; }
    passes.push(shade(mul(sum, 1 / Math.max(cov, 0.00001)), cov, p));
  }
  return { out: blend(passes), passes: passes.length };
}

function pixel(r: () => number, n: number, zeros = false): Pixel {
  // A chunk's blend weights sum to 1 (bilinear samples of one layer index per texel); some layers
  // absent here (weight 0), so a whole group can be 0 at a pixel.
  const raw = Array.from({ length: n }, (_, i) => (zeros && i % 3 !== 0 ? 0 : r()));
  const tot = raw.reduce((a, b) => a + b, 0) || 1;
  const v3 = (): V3 => [r(), r(), r()];
  return { tex: Array.from({ length: n }, v3), w: raw.map((x) => x / tot), lighting: mul(v3(), 1.6), specular: mul(v3(), 0.2),
    fogColor: v3(), fog: r(), vertexAlpha: 1 };
}

test('OT3-1073: four layers a pass give the per-layer passes\' picture (lighting, specular, fog), in ceil(n/4) draws', () => {
  const r = rng(1073);
  let worst = 0;
  for (let n = 1; n <= 15; n++) {
    for (let k = 0; k < 200; k++) {
      const p = pixel(r, n, k % 2 === 1);
      const a = perLayer(p), g = grouped(p);
      worst = Math.max(worst, ...a.map((x, i) => Math.abs(x - g.out[i]!)));
      assert.equal(g.passes, Math.ceil(n / 4));
    }
  }
  // Exact but where a group's weights sum below the guard (1e-5): then off by at most ~1e-5 of the
  // light, far under one 8-bit level (1/255).
  assert.ok(worst < 1e-4, `largest difference ${worst}`);
  // A group none of whose layers lies at a pixel adds nothing (and no NaN reaches the blend).
  const p = pixel(rng(7), 6);
  p.w = [0.5, 0.5, 0, 0, 0, 0];
  const g = grouped(p);
  assert.ok(g.out.every(Number.isFinite));
  assert.ok(g.out.every((x, i) => Math.abs(x - perLayer(p)[i]!) < 1e-9));
  // The draws of the retail land's near chunks (mean layers 2.4 quarter cell, 3.7 half, 5.6 whole):
  // ceil(n/4) is 1 up to 4 layers, 2 up to 8 (the quarter-cell max and the half-cell p95 are 8 and 7).
  assert.deepEqual([1, 2, 3, 4, 5, 7, 8, 13, 15].map((n) => Math.ceil(n / 4)), [1, 1, 1, 1, 2, 2, 2, 4, 4]);
});

test('OT3-1073: material.cpp groups four layers a pass on the web, only for plain layers, with a QA switch back', engine, () => {
  const src = read(material);
  srcMatch(src, /constexpr std::size_t kLayersPerPass = 4;/);
  const elig = src.slice(src.indexOf('bool groupedLayersApply('), src.indexOf('static std::vector<osg::ref_ptr<osg::StateSet>> createGroupedPasses('));
  srcMatch(elig, /if \(isComposite \|\| esm4terrain \|\| layers\.size\(\) < 2 \|\| blendmaps\.size\(\) != layers\.size\(\)\)\s*return false;/);
  srcMatch(elig, /if \(layer\.mSpecular \|\| layer\.mParallax\)\s*return false;/);
  srcMatch(elig, /if \(layer\.mNormalMap\s+&& !\(Settings::terrain\(\)\.mWebGroundOnePass && Settings::shadows\(\)\.mEnableShadows\s+&& Settings::shadows\(\)\.mNumberOfShadowMaps > 1 && isTwoChannel\(\*layer\.mNormalMap\)\s+&& mappedGroupFits\(layers\.size\(\), freeUnits\)\)\)\s*return false;/, 'two channels only, and only where a shader is baked and has room');
  srcMatch(elig, /std::getenv\("OMW_TERRAIN_MULTIPASS"\)/);
  const grouped = src.slice(src.indexOf('static std::vector<osg::ref_ptr<osg::StateSet>> createGroupedPasses('), src.indexOf('std::vector<osg::ref_ptr<osg::StateSet>> createPasses(Resource::SceneManager*'));
  // the per-layer path's blending, depth and bins, group by group
  srcMatch(grouped, /if \(firstPass\)\s*\{\s*stateset->setAttributeAndModes\(BlendFuncFirst::value\(\), osg::StateAttribute::ON\);\s*stateset->setAttributeAndModes\(LequalDepth::value\(\)/);
  srcMatch(grouped, /stateset->setAttributeAndModes\(BlendFunc::value\(\), osg::StateAttribute::ON\);\s*stateset->setAttributeAndModes\(EqualDepth::value\(\)/);
  // units: the group's first layer on 0/1 (the TexMat units), the others on 2k+1/2k+2 (unit 2 free)
  srcMatch(grouped, /const unsigned int diffuseUnit = k == 0 \? 0 : static_cast<unsigned int>\(2 \* k \+ 1\);/);
  srcMatch(grouped, /const unsigned int blendUnit = k == 0 \? 1 : static_cast<unsigned int>\(2 \* k \+ 2\);/);
  srcMatch(grouped, /getConstUniform\("diffuseMap" \+ suffix/);
  srcMatch(grouped, /getConstUniform\("blendMap" \+ suffix/);
  // the vertex shader is the per-layer blended layer's; the fragment adds the layer count
  srcMatch(grouped, /defineMap\["writeNormals"\] = lastPass \? "1" : "0";/);
  srcMatch(grouped, /fragDefines\["layerCount"\] = std::to_string\(count\);/);
  srcMatch(grouped, /getShader\("terrain\.vert", defineMap, osg::Shader::VERTEX\)/);
  srcMatch(grouped, /getShader\("terrain_layers\.frag", fragDefines, osg::Shader::FRAGMENT\)/);
  // web only, before the per-layer loop
  srcMatch(src, /#ifdef __EMSCRIPTEN__\s*if \(groupedLayersApply\(layers, blendmaps, isComposite, esm4terrain,\s*sceneManager->getShaderManager\(\)\.getAvailableTextureUnits\(\)\)\)\s*return createGroupedPasses\(/);
});

test('OT3-1073: terrain_layers.frag sums the group before lighting, guards an empty group, in both trees and the install list', engine, () => {
  const strip = (s: string): string => s.replace(/^\/\/ Modified by Virtastic[^\n]*\n\/\/ See WASM_ADAPTATIONS[^\n]*\n/, '');
  const [a, b] = trees.map((d) => read(join(d, 'compatibility', 'terrain_layers.frag')));
  assert.equal(strip(a!), strip(b!), 'the two copies are the same shader');
  for (let k = 1; k <= 3; k++) {
    srcMatch(a!, new RegExp(`#if @layerCount > ${k}\\nuniform sampler2D diffuseMap${k};\\nuniform sampler2D blendMap${k};`));
    srcMatch(a!, new RegExp(`weight = texture2D\\(blendMap${k}, blendMapUV\\)\\.a;\\n\\s+layers \\+= texture2D\\(diffuseMap${k}, adjustedUV\\)\\.xyz \\* weight \\* selfGrainScale\\(diffuseMap${k}, adjustedUV, uvDx, uvDy, weight > 0\\.0 \\? layerGrain\\.${'xyzw'[k]} : 0\\.0\\);\\n\\s+coverage \\+= weight;`));
  }
  srcMatch(a!, /#if @normalMap\n#include "lib\/util\/dither\.glsl"\n#endif/);
  srcMatch(a!, /passViewPos\);\n\n#if @normalMap && @sceneDither\n[^\n]*\n\s+gl_FragData\[0\]\.rgb \+= omw_dither\(gl_FragCoord\.xy\);\n#endif/, 'after the fog, as terrain.frag has it');
  // [Terrain] web ground one pass: with normal maps the weights come in one texture and each layer brings its normal
  for (let k = 1; k <= 3; k++) {
    const c = 'xyzw'[k];
    srcMatch(a!, new RegExp(`#if @layerCount > ${k}\\nuniform sampler2D diffuseMap${k};\\nuniform sampler2D normalMap${k};\\n#endif`));
    srcMatch(a!, new RegExp(`#if @layerCount > ${k}\\n\\s+layers \\+= texture2D\\(diffuseMap${k}, adjustedUV\\)\\.xyz \\* weights\\.${c} \\* selfGrainScale\\(diffuseMap${k}, adjustedUV, uvDx, uvDy, weights\\.${c} > 0\\.0 \\? layerGrain\\.${c} : 0\\.0\\);\\n#endif`));
    srcMatch(a!, new RegExp(`#if @layerCount > ${k}\\n\\s+normal \\+= layerNormal\\(texture2D\\(normalMap${k}, adjustedUV\\)\\.xy, layerRelief\\.${c}\\) \\* weights\\.${c};\\n#endif`));
  }
  srcMatch(a!, /gl_FragData\[0\] = vec4\(layers \/ max\(coverage, 0\.00001\), coverage\);/);
  srcMatch(a!, /float shadowing = unshadowedLightRatio\(euclideanDepth\);/, 'the radial shadow fade (OT3-1042)');
  srcMatch(a!, /gl_FragData\[0\] = applyFogAtDistView\(gl_FragData\[0\], euclideanDepth, linearDepth, far, passViewPos\);/ /* OT3-1186 */);
  // lit once, after the layers are summed
  assert.ok(a!.indexOf('doLighting(') > a!.indexOf('coverage += weight;'));
  assert.equal((a!.match(/doLighting\(/g) ?? []).length, 1);
  srcMatch(read(join(root, 'openmw', 'files', 'shaders', 'CMakeLists.txt')), /compatibility\/terrain_layers\.frag/);
});

test('OT3-1073: the page\'s ?terrainpasses=multi A/B and the WebGPU corpus\'s grouped permutations', { skip: existsSync(join(root, 'wasm-build', 'webgpu', 'permutations.mjs')) && existsSync(join(root, 'play', 'index.html')) ? false : 'wasm-build/ or play/ is not part of the server image' }, async () => {
  srcMatch(read(join(root, 'play', 'index.html')), /if \(\/\[\?&\]terrainpasses=multi\\b\/\.test\(location\.search\)\) ENV\.OMW_TERRAIN_MULTIPASS='1';/);
  const m = await import(join(root, 'wasm-build', 'webgpu', 'permutations.mjs'));
  const perms = m.permutations();
  const frag = perms.filter(([t]: [string]) => t === 'terrain_layers.frag');
  assert.deepEqual([...new Set(frag.map(([, d]: [string, Record<string, string>]) => d.layerCount))].sort(), ['1', '2', '3', '4']);
  for (const [, d, , ids] of frag) {
    const vert = perms.find(([t, , , i]: [string, unknown, unknown, number[]]) => t === 'terrain.vert' && i[0] === ids[0]);
    assert.ok(vert, `program ${ids[0]} pairs terrain.vert`);
    const { layerCount: _l, ...rest } = d;
    assert.deepEqual(vert[1], rest, 'the vertex shader is the per-layer blended layer\'s (same defines, same hash)');
    const mapped = d.normalMap === '1';
    assert.deepEqual(vert[1], m.terrainDefines({ blendMap: true, writeNormals: vert[1].writeNormals === '1', normalMap: mapped, reconstructNormalZ: mapped }));
  }
  // The key with normal maps reads its weights from one texture: were it missing, WebGPU would take the one without
  // and read them from textures that are not there. So all eight are baked, for every define set that makes maps.
  const sets = m.GLOBAL_DEFINE_SETS.filter((g: Record<string, string>) => m.generatesMaps(g));
  assert.ok(sets.length > 0);
  for (const g of sets) for (const normalMap of ['0', '1'])
    assert.equal(frag.filter((e: unknown[]) => (e[1] as Record<string, string>).normalMap === normalMap && (!e[5] || (e[5] as (x: unknown) => boolean)(g))).length, 8, `normalMap ${normalMap}`);
});

test('OT3-1073: with normal maps: one texture on the ground gives the per-layer normal; where two meet, the light is within a few levels', { skip: engine.skip ?? (hasGpp ? false : 'no g++') }, () => {
  const src = read(join(trees[0]!, 'compatibility', 'terrain_layers.frag'));
  srcMatch(src, /vec4 weights = texture2D\(blendMap, blendMapUV\);/, 'the weights in one texture');
  srcMatch(src, /normal = normalize\(vec3\(normal\.xy \* \(1\.0 - smoothstep\(6000\.0, 8192\.0, euclideanDepth\)\), normal\.z \+ 0\.00001\)\);/);
  const [line] = runGlsl(glslCut(src, 'vec3 layerNormal', 'layerNormal'), `
  auto r = [s = 1u]() mutable { s = s * 1664525u + 1013904223u; return float(s >> 8) / float(1 << 24); };
  auto code = [&](float steep) { float a = 6.2832f * r(), l = steep * r(); return vec2(0.5f + 0.5f * l * cos(a), 0.5f + 0.5f * l * sin(a)); };
  auto perLayer = [](vec2 c, float fade) { vec3 n(c.x * 2 - 1, c.y * 2 - 1, 0); n.z = sqrt(1 - n.x * n.x - n.y * n.y); return normalize(vec3(n.x * fade, n.y * fade, n.z)); };
  float one = 0, flat = 0, most = 0, sum = 0; const int N = 20000;
  vec3 none = normalize(vec3(0, 0, 0) + vec3(0, 0, 0.00001f));
  for (int i = 0; i < N; i++) {
    vec2 a = code(0.7f), b = code(0.7f); float fade = r(), w = r(), sun = 1.5708f * r();
    vec3 g = layerNormal(a, 1); one = max(one, length(normalize(vec3(g.x * fade, g.y * fade, g.z + 0.00001f)) - perLayer(a, fade)));
    flat = max(flat, length(layerNormal(a, 0) - vec3(0, 0, 1)));
    vec3 light(cos(sun), 0, sin(sun)), m = layerNormal(a, 1) * w + layerNormal(b, 1) * (1 - w);
    float each = w * max(dot(perLayer(a, 1), light), 0.f) + (1 - w) * max(dot(perLayer(b, 1), light), 0.f), both = max(dot(normalize(m), light), 0.f);
    most = max(most, std::fabs(each - both)); sum += std::fabs(each - both); }
  printf("%g %g %g %g %g\\n", one, flat, most, sum / N, none.z);`);
  const [one, flat, most, mean, none] = line!.split(' ').map(Number) as number[];
  assert.ok(one! < 2e-5 && flat! === 0 && none === 1, `${line}`);
  console.log(`two textures at any mix, slopes up to 44 degrees: the light differs by ${(mean! * 100).toFixed(1)}% of full sun on average, ${(most! * 100).toFixed(1)}% at most`);
  assert.ok(mean! < 0.04 && most! < 0.3, `${line}`);
});

test('OT3-1073: never a seventeenth texture: what the shader names is counted, and where it would not fit the old way is taken', { skip: engine.skip ?? (hasGpp ? false : 'no g++') }, () => {
  // The names of the shared text: one more here has to be counted in material.cpp too.
  const glsl = (...p: string[]) => read(join(trees[0]!, ...p)), names = (s: string) => [...s.matchAll(/^\s*uniform sampler\w+ (\w+)/gm)].map((m) => m[1]!);
  const shared = glsl('lib', 'core', 'fragment.glsl').replace(/#if @waterRefraction[\s\S]*?#endif/, '');
  assert.deepEqual(names(shared), ['reflectionMap', 'lastShader', 'sky', 'opaqueDepthTex']);
  srcMatch(shared, /#if @skyBlending\s+uniform sampler2D sky;/);
  assert.deepEqual(names(glsl('lib', 'material', 'wet.glsl')), ['wetCoverMap']);
  const own = glsl('compatibility', 'terrain_layers.frag');
  const includes = [...own.matchAll(/#include "([^"]+)"/g)].map((m) => m[1]!).filter((f) => !/wet\.glsl|shadows_fragment/.test(f));
  for (const f of includes) assert.deepEqual(names(existsSync(join(trees[0]!, f)) ? glsl(f) : glsl('compatibility', f)), [], f);
  const mapped = own.slice(own.indexOf('uniform sampler2D diffuseMap;'), own.indexOf('vec3 layerNormal(')); // four layers with maps
  assert.equal(names(mapped).length, 9);

  const src = read(material), at = src.indexOf('constexpr std::size_t kNamedWithoutUnit'), rule = src.slice(at, src.indexOf('bool groupedLayersApply('));
  // Kept for others: the depth always; the sky; the roofs with PBR; the shadow maps (reserveGlobalTextureUnits, shadermanager.cpp).
  const out = runGlsl(`constexpr std::size_t kLayersPerPass = 4;\n${rule}`, `
  int kept[][2] = { { 5, 4 }, { 5, 3 }, { 6, 4 }, { 6, 3 }, { 4, 4 }, { 1, 9 }, { 8, 2 }, { 9, 2 }, { 15, 2 } };
  for (auto& k : kept) printf("%d ", int(mappedGroupFits(k[1], 16 - k[0])));`);
  // mid and high: two shadow maps, roofs, sky, depth = 5 kept, 9 for the ground, 2 only named: 16, it fits. A third shadow map: four layers do not, three do.
  assert.equal(out[0]!.trim(), '1 1 0 1 1 1 1 1 0');
  srcMatch(read(join(root, 'openmw', 'apps', 'openmw', 'engine.cpp')), /mMaxTextureImageUnits = std::min\(mMaxTextureImageUnits, 16\);/, 'no card counts for more than 16');
});
