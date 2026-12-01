// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-963: on WebGPU the Distortion render bin (bin 14, DISTORTION=1) drew into the open scene pass,
// because MWRender::DistortionCallback switches FBO_Primary -> FBO_Distortion with raw GL the
// recording never sees; the post chain's omw_SamplerDistortion read the neutral texture. The plan
// (planDistortionPass, planInnerResume, InnerTargetMark) and the post unit (sourceForUnit) are
// host-tested by scene_logic_test.cpp / wg_post_test.cpp (webgpu-logic.test.ts compiles them); the
// device code, the OSG bridge and the engine hook only build in an OMW_WEBGPU=1 bake, so these
// guards read their source.
// Skips when wasm-build/ or openmw/ is absent (the server image).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'webgpu');
const DISTORTION = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender', 'distortion.cpp');
const opts = existsSync(join(DIR, 'wgpu_scene.cpp')) && existsSync(DISTORTION)
  ? {} : { skip: 'wasm-build/ or openmw/ is not part of the server image' };
const read = (p: string) => readFileSync(join(DIR, p), 'utf8');

/** The body of a C++ function from its signature to the brace closing it. */
function body(src: string, signature: string): string {
  const at = src.indexOf(signature);
  assert.ok(at >= 0, `missing: ${signature}`);
  const open = src.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(open, i + 1);
  }
  throw new Error(`unbalanced: ${signature}`);
}

test('OT3-963: DistortionCallback hands its bin to the WebGPU bridge before any GL FBO switch (OMW_WEBGPU only)', opts, () => {
  const src = readFileSync(DISTORTION, 'utf8');
  assert.match(src, /#ifdef OMW_WEBGPU\s*\/\/[\s\S]*?namespace MWRender::WebGpu\s*\{\s*bool drawDistortionBin\(\s*osgUtil::RenderBin\* bin, osg::RenderInfo& renderInfo, osgUtil::RenderLeaf\*& previous, const osg::Texture\* target\);\s*\}\s*#endif/);
  const draw = body(src, 'void DistortionCallback::drawImplementation(');
  const check = draw.indexOf('postProcessor->getPrimaryFbo(frameId)');
  const hook = draw.indexOf('WebGpu::drawDistortionBin(bin, renderInfo, previous,');
  const glSwitch = draw.indexOf('mFBO[frameId]->apply(*state);');
  assert.ok(check > 0 && hook > check && glSwitch > hook, 'after the primary-FBO check, before the GL switch');
  // The target is this frame's FBO_Distortion colour attachment (Tex_Distortion), and the hook is
  // compiled only into the WebGPU engine.
  const block = draw.slice(draw.lastIndexOf('#ifdef OMW_WEBGPU', hook), draw.indexOf('#endif', hook));
  assert.match(block, /mFBO\[frameId\]->getAttachment\(osg::FrameBufferObject::BufferComponent::COLOR_BUFFER0\)\.getTexture\(\)/);
  assert.match(block, /\)\)\s*return;/);
});

test('OT3-963: the bridge records the bin into its target in an inner pass, never into the scene pass', opts, () => {
  const bridge = read('osg/osg_wgpu_bridge.cpp');
  const hook = body(bridge, 'bool drawDistortionBin(');
  assert.match(hook, /if \(!Scene::instance\(\)\.ready\(\)\)\s*return false;\s*gRecorder\.recordDistortionBin\(bin, renderInfo, previous, target\);\s*return true;/);
  const rec = body(bridge, 'void Recorder::recordDistortionBin(');
  // The camera's pass (with its clears) is open before it is suspended.
  assert.ok(rec.indexOf('ensureFrameAndPass(info)') < rec.indexOf('scene.beginInnerPass(t)'));
  assert.match(rec, /planDistortionPass\(hasDraws, dst && dst->renderTarget, false\)/);
  assert.match(rec, /if \(!plan\.split\)\s*return;/);
  // DistortionCallback's clear: glClearColor(0, 0, 0, 1) on the colour target.
  assert.match(rec, /t\.color = \{ dst \};/);
  assert.match(rec, /t\.clearColor = true;/);
  assert.match(rec, /t\.clearRGBA\[0\] = t\.clearRGBA\[1\] = t\.clearRGBA\[2\] = 0\.f;\s*t\.clearRGBA\[3\] = 1\.f;/);
  // The bin's leaves draw only between beginInnerPass and endInnerPass (the old path drew them
  // wherever the scene pass was): exactly one drawImplementation, inside.
  const begin = rec.indexOf('scene.beginInnerPass(t)');
  const drawAt = rec.indexOf('bin->drawImplementation(info, previous);');
  const end = rec.indexOf('scene.endInnerPass();');
  assert.ok(begin > 0 && drawAt > begin && end > drawAt);
  assert.equal((rec.match(/drawImplementation\(/g) ?? []).length, 1);
  assert.match(rec.slice(end), /distortionMark\.mark\(target, frame\);/);
});

test('OT3-963: the post chain binds the recorded Tex_Distortion of this frame, the neutral texture otherwise', opts, () => {
  const bridge = read('osg/osg_wgpu_bridge.cpp');
  const canvas = body(bridge, 'void Recorder::recordPostCanvas(');
  assert.match(canvas, /pp->getTexture\(MWRender::PostProcessor::Tex_Distortion, frame % 2\)\.get\(\)/);
  assert.match(canvas, /distortionMark\.holds\(distortionTex, frame\) \? textureSource\(distortionTex\) : nullptr/);
  assert.match(canvas, /recordPostPass\(state, p, plan\[k\+\+\], distortion\);/);
  assert.match(body(bridge, 'void Recorder::recordPostPass('), /PostInputs inputs\(state, passConvention\(t\), io, distortion\);/);
  const tex = body(bridge, 'const TextureSource* texture(std::uint32_t unit) const override\n        {\n            using omw::wg::post::UnitSource;');
  assert.match(tex, /sourceForUnit\(unit, mIo, false, mDistortion != nullptr\)/);
  assert.match(tex, /if \(src == UnitSource::Distortion\)\s*return mDistortion;/);
  const post = read('wg_post.hpp');
  assert.match(post, /case kUnitDistortion:[\s\S]*?return distortion \? UnitSource::Distortion : UnitSource::Neutral;/);
  // Not a post-target slot: Scene::postTexture never wraps it (postSlot covers SceneColour..Neutral).
  assert.match(read('wgpu_scene.cpp'), /static constexpr int kPostSlots = 7; \/\/ UnitSource::SceneColour \.\. ::Neutral/);
  assert.match(post, /Neutral, \/\/[^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*Distortion,\s*\};/);
});

test('OT3-963: Scene::beginInnerPass/endInnerPass suspend the camera pass and reopen it with loads', opts, () => {
  const scene = read('wgpu_scene.cpp');
  const begin = body(scene, 'bool Scene::beginInnerPass(const PassTarget& target)');
  assert.match(begin, /if \(!I\.frameOpen \|\| I\.inner\.open\)\s*return false;/);
  assert.match(begin, /I\.inner\.resume = planInnerResume\(I\.pass != nullptr, I\.postScenePass\);/);
  assert.match(begin, /I\.inner\.camera = I\.lastTarget;\s*I\.inner\.camera\.clearColor = I\.inner\.camera\.clearDepth = false;/);
  // The camera's WG12 reads are kept for its real end (beginPass would flush them for another id).
  assert.ok(begin.indexOf('I.inner.pendingReads.swap(I.pendingReads);') < begin.indexOf('beginPass(target);'));
  const end = body(scene, 'void Scene::endInnerPass()');
  assert.match(end, /endPass\(\);\s*I\.pendingReads\.swap\(I\.inner\.pendingReads\);/);
  assert.match(end, /if \(I\.inner\.resume\.postScene\)\s*beginPostScenePass\(I\.inner\.camera, I\.postCfg\);[^\n]*\n\s*else\s*beginPass\(I\.inner\.camera\);/);
  assert.match(body(scene, 'bool Scene::beginFrame(std::uint64_t frameNumber)'), /I\.inner = Impl::InnerPass\(\);/);
  const hpp = read('wgpu_scene.hpp');
  assert.match(hpp, /bool beginInnerPass\(const PassTarget& target\);\s*void endInnerPass\(\);/);
});

test('OT3-963: docs/WEBGPU.md no longer lists the distortion bin as not on WebGPU', opts, () => {
  const doc = readFileSync(join(ROOT, 'docs', 'WEBGPU.md'), 'utf8');
  assert.doesNotMatch(doc, /the distortion bin\s*\(`DistortionCallback`, raw GL FBO switches\) draws into the scene pass instead of its target/);
  assert.match(doc, /OT3-963/);
});
