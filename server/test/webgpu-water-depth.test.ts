// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1012: WebGPU water at the shore (s989 seyda-neen grazing on b7c67860: a dotted bright fringe
// on the waterline, greyer shallow water, a shadow seam through it; WebGL2 smooth and blue). The
// refraction depth texture is RTTNode's LINEAR depth attachment; GLES 3.0 3.8.13 makes a depth
// texture with no compare mode and a non-NEAREST filter incomplete, so WebGL2 reads (0,0,0,1) --
// the far plane under the web's reverse-Z -- and its water never finds a shore. WebGPU read the
// real depth. The bridge now binds what WebGL2 reads. Code-shape checks here; the rule
// (glReadsIncompleteDepth) is host-tested in wasm-build/webgpu/test/scene_logic_test.cpp
// (webgpu-logic.test.ts compiles and runs it). Skips when wasm-build/ or openmw/ is absent.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'webgpu');
const OPENMW = join(ROOT, 'openmw');
const opts = existsSync(DIR) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const engineOpts = existsSync(DIR) && existsSync(join(OPENMW, 'components'))
  ? {} : { skip: 'wasm-build/ or openmw/ is not present' };
const read = (p: string) => readFileSync(p, 'utf8');

function body(src: string, signature: string): string {
  const start = src.indexOf(signature);
  assert.ok(start >= 0, `missing: ${signature}`);
  const lineStart = src.lastIndexOf('\n', start) + 1;
  const indent = src.slice(lineStart, start).match(/^\s*/)![0];
  const end = src.indexOf(`\n${indent}}`, start);
  assert.ok(end > start, `no end for: ${signature}`);
  return src.slice(start, end);
}

test('OT3-1012: a depth texture WebGL2 reads as incomplete binds as (0,0,0,1) on WebGPU, after the sample-type guard', opts, () => {
  const scene = read(join(DIR, 'wgpu_scene.cpp'));
  const bind = body(scene, 'bool bindResources(const Program& prog, const DrawInputs& inputs, WGPURenderPassEncoder rp,');
  const loop = bind.slice(bind.indexOf('for (std::size_t ti = 0; ti < info.textures.size(); ++ti)'),
    bind.indexOf('for (std::size_t si = 0; si < info.samplers.size(); ++si)'));
  const guard = loop.indexOf('else if (!sampleTypeAccepts(t.sample, tex->format))');
  const rule = loop.indexOf('else if (src && glReadsIncompleteDepth(t.sample, tex->format, src->shadowCompare, src->sampler))');
  assert.ok(guard > 0, 'OT3-984 guard present');
  assert.ok(rule > guard, 'the GL-incomplete rule follows the sample-type guard in the same chain');
  assert.match(loop.slice(rule), /tex = &glIncompleteTexture\(t\.dim\);/);
  // (OT3-1025: the key holds the view; the entries come from it for a new bind group.)
  assert.ok(loop.indexOf('key.push_back(reinterpret_cast<std::uintptr_t>(tex->view));') > rule, 'the bound view is the replaced one');
  // (0,0,0,1) RGBA8, what GL samples from an incomplete texture (the default float texture is white).
  const inc = body(scene, 'const Tex& glIncompleteTexture(TextureDim dim)');
  assert.match(inc, /TexFormat::RGBA8Unorm/);
  assert.match(inc, /const std::uint8_t black\[4\] = \{ 0, 0, 0, 255 \};/);
  // The rule itself: not a comparison binding, a depth format, no compare mode, filter not NEAREST.
  const logic = body(read(join(DIR, 'scene_logic.cpp')), 'bool glReadsIncompleteDepth(');
  assert.match(logic, /declared == TextureSample::Depth \|\| !isDepth\(f\) \|\| shadowCompare != 0/);
  assert.match(logic, /s\.mag == FilterMode::Nearest && nearestMin/);
});

test('OT3-1012: the premise -- water.frag reads the refraction RTT depth, which RTTNode makes LINEAR with no compare mode, through a sampler2D', engineOpts, () => {
  const rtt = read(join(OPENMW, 'components', 'sceneutil', 'rtt.cpp'));
  const create = body(rtt, 'osg::Texture2D* RTTNode::createTexture(GLint internalFormat)');
  assert.match(create, /texture->setFilter\(osg::Texture::MIN_FILTER, osg::Texture::LINEAR\);/);
  assert.match(create, /texture->setFilter\(osg::Texture::MAG_FILTER, osg::Texture::LINEAR\);/);
  assert.doesNotMatch(create, /setShadowComparison/);
  const water = read(join(OPENMW, 'apps', 'openmw', 'mwrender', 'water.cpp'));
  assert.match(water, /setDepthBufferInternalFormat\(GL_DEPTH24_STENCIL8\);/);
  assert.match(water, /stateset->setTextureAttributeAndModes\(3, mRefraction->getDepthTexture\(cv\), osg::StateAttribute::ON\);/);
  const frag = read(join(OPENMW, 'files', 'shaders', 'compatibility', 'water.frag'));
  assert.match(frag, /float depthSample = linearizeDepth\(sampleRefractionDepthMap\(screenCoords\), near, far\);/);
  // WG5 bakes refractionDepthMap as an unfilterable float texture (the binding this rule replaces).
  assert.match(read(join(DIR, 'wgsl-prep.mjs')), /DEPTH_AS_FLOAT = new Set\(\[[^\]]*'refractionDepthMap'/);
  // The LINEAR above is desktop's. OT3-1014 made the web RTT depth NEAREST after it (as OT3-962 did
  // for the post depth targets; webgl2-water-shore.test.ts): WebGL2 reads the real depth, and so
  // does WebGPU with no change here, since the rule follows the filter (scene_logic_test OT3-1014).
});
