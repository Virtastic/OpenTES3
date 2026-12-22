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
  srcMatch(elig, /if \(layer\.mNormalMap \|\| layer\.mSpecular \|\| layer\.mParallax\)\s*return false;/);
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
  srcMatch(src, /#ifdef __EMSCRIPTEN__\s*if \(groupedLayersApply\(layers, blendmaps, isComposite, esm4terrain\)\)\s*return createGroupedPasses\(/);
});

test('OT3-1073: terrain_layers.frag sums the group before lighting, guards an empty group, in both trees and the install list', engine, () => {
  const strip = (s: string): string => s.replace(/^\/\/ Modified by Virtastic[^\n]*\n\/\/ See WASM_ADAPTATIONS[^\n]*\n/, '');
  const [a, b] = trees.map((d) => read(join(d, 'compatibility', 'terrain_layers.frag')));
  assert.equal(strip(a!), strip(b!), 'the two copies are the same shader');
  for (let k = 1; k <= 3; k++) {
    srcMatch(a!, new RegExp(`#if @layerCount > ${k}\\nuniform sampler2D diffuseMap${k};\\nuniform sampler2D blendMap${k};`));
    srcMatch(a!, new RegExp(`weight = texture2D\\(blendMap${k}, blendMapUV\\)\\.a;\\n\\s+layers \\+= texture2D\\(diffuseMap${k}, adjustedUV\\)\\.xyz \\* weight \\* selfGrainScale\\(diffuseMap${k}, adjustedUV, uvStep, weight > 0\\.0 \\? layerGrain\\.${'xyzw'[k]} : 0\\.0\\);\\n\\s+coverage \\+= weight;`));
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
    assert.deepEqual(vert[1], m.terrainDefines({ blendMap: true, writeNormals: vert[1].writeNormals === '1' }));
  }
});
