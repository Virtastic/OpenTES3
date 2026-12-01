// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-984: on WebGPU Tex_OpaqueDepth (soft particles' and the distortion bin's opaqueDepthTex) was
// never written: TransparentDepthBinCallback's blit before the transparent bin is raw GL the
// recording never sees, so the target stayed zero-filled, the far plane under the engine's
// reverse-Z (soft particles never faded, the distortion mask never occluded), while WebGL2 writes
// it since OT3-962. The plan (planOpaqueDepthCopy, opaqueDepthFor, AncestorFlagScan) and the write
// kind (opaqueDepthWrite) are host-tested by scene_logic_test.cpp / wg_post_test.cpp, the counter by
// wg_perf_test.cpp (webgpu-logic.test.ts compiles them); the device code, the OSG bridge and the
// engine hook only build in an OMW_WEBGPU=1 bake, so these guards read their source.
// Skips when wasm-build/ or openmw/ is absent (the server image).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'webgpu');
const TRANSPARENT = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender', 'transparentpass.cpp');
const opts = existsSync(join(DIR, 'wgpu_scene.cpp')) && existsSync(TRANSPARENT)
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

test('OT3-984: TransparentDepthBinCallback hands the opaque depth to the WebGPU bridge before the GL blit (OMW_WEBGPU only)', opts, () => {
  const src = readFileSync(TRANSPARENT, 'utf8');
  assert.match(src, /#ifdef OMW_WEBGPU\s*\/\/[\s\S]*?namespace MWRender::WebGpu\s*\{\s*bool copyOpaqueDepth\(osgUtil::RenderBin\* bin, osg::RenderInfo& renderInfo, const osg::Texture\* target\);\s*\}\s*#endif/);
  const draw = body(src, 'void TransparentDepthBinCallback::drawImplementation(');
  const valid = draw.indexOf('if (!validFbo)');
  const target = draw.indexOf('PACKED_DEPTH_STENCIL_BUFFER)');
  const hook = draw.indexOf('WebGpu::copyOpaqueDepth(bin, renderInfo, tex)');
  const multiview = draw.indexOf('if (Stereo::getMultiview())');
  const blit = draw.indexOf('ext->glBlitFramebuffer(');
  assert.ok(valid > 0 && target > valid && hook > target && multiview > hook && blit > hook,
    'after the scene-FBO check and the target lookup, before any GL copy');
  // The same target as the blit (this frame's FBO_OpaqueDepth attachment), the bin drawn once, no
  // post-pass (the web never runs it), compiled only into the WebGPU engine.
  const block = draw.slice(draw.lastIndexOf('#ifdef OMW_WEBGPU', hook), draw.indexOf('#endif', hook));
  assert.match(block, /if \(WebGpu::copyOpaqueDepth\(bin, renderInfo, tex\)\)\s*\{\s*bin->drawImplementation\(renderInfo, previous\);\s*return;/);
});

test('OT3-984: the bridge copies only when a later draw samples opaqueDepthTex, and only through the scene', opts, () => {
  const bridge = read('osg/osg_wgpu_bridge.cpp');
  const hook = body(bridge, 'bool copyOpaqueDepth(osgUtil::RenderBin* bin, osg::RenderInfo& renderInfo, const osg::Texture* target)\n    {');
  assert.match(hook, /if \(!Scene::instance\(\)\.ready\(\)\)\s*return false;\s*gRecorder\.copyOpaqueDepth\(bin, renderInfo, target\);\s*return true;/);
  assert.match(bridge, /const std::string kOpaqueDepthUniform = "opaqueDepthTex";/);
  const rec = body(bridge, 'void Recorder::copyOpaqueDepth(');
  assert.match(rec, /opaqueDepthScan\.clear\(\);/);
  assert.match(rec, /binSamplesOpaqueDepth\(bin, opaqueDepthScan\)\s*\|\| \(bin->getStage\(\) && laterBinSamplesOpaqueDepth\(bin->getStage\(\), bin->getBinNum\(\)\)\)/);
  // Nothing wanted: return before any pass is opened or split.
  assert.ok(rec.indexOf('if (!wanted)\n            return;') < rec.indexOf('writeOpaqueDepth(info, target);'));
  // A leaf samples it when a stateset on its StateGraph path carries the uniform (asked once a node).
  const samples = body(bridge, 'bool binSamplesOpaqueDepth(');
  assert.match(samples, /scan\.test\(leaf->_parent, parent, has\)/);
  assert.match(samples, /ss->getUniform\(kOpaqueDepthUniform\)/);
  assert.match(body(bridge, 'bool binLevelSamplesOpaqueDepth('), /b->getStateSet\(\)->getUniform\(kOpaqueDepthUniform\)/);
  assert.match(body(bridge, 'bool laterBinSamplesOpaqueDepth('), /entry\.first > after && binLevelSamplesOpaqueDepth/);
  const write = body(bridge, 'bool Recorder::writeOpaqueDepth(');
  assert.ok(write.indexOf('ensureFrameAndPass(info)') < write.indexOf('Scene::instance().copyOpaqueDepth()'));
  assert.match(write, /gOpaqueDepth\.mark\.mark\(target, frame\);\s*gOpaqueDepth\.written = written;/);
  // The distortion bin copies before its own pass when no transparent bin did this frame.
  const dist = body(bridge, 'void Recorder::recordDistortionBin(');
  assert.match(dist, /pp->getTexture\(MWRender::PostProcessor::Tex_OpaqueDepth, frame % 2\)\.get\(\)/);
  assert.match(dist, /if \(opaque && !gOpaqueDepth\.mark\.holds\(opaque, frame\)\)\s*writeOpaqueDepth\(info, opaque\);/);
  assert.ok(dist.indexOf('writeOpaqueDepth(info, opaque);') < dist.indexOf('scene.beginInnerPass(t)'));
});

test('OT3-984: a draw that binds this frame\'s Tex_OpaqueDepth binds the WebGPU copy; the redirect never spans frames', opts, () => {
  const bridge = read('osg/osg_wgpu_bridge.cpp');
  const tex = body(bridge, 'const TextureSource* texture(std::uint32_t unit) const override\n        {\n            const osg::StateAttribute* a');
  assert.match(tex, /opaqueDepthFor\(\s*gOpaqueDepth\.mark, tex, mState\.getFrameStamp\(\)->getFrameNumber\(\), gOpaqueDepth\.written\)/);
  assert.ok(tex.indexOf('opaqueDepthFor(') < tex.indexOf('return textureSource(tex);'));
  const frame = body(bridge, 'bool Recorder::ensureFrame(osg::RenderInfo& info)');
  assert.match(frame, /frameFailed = !scene\.beginFrame\(f\);[^\n]*\n\s*preGuiDone = false;\s*gOpaqueDepth = OpaqueDepthRedirect\(\);/);
  const logic = read('scene_logic.hpp');
  assert.match(logic, /return written != nullptr && mark\.holds\(tex, frame\) \? written : nullptr;/);
});

test('OT3-984: Scene::copyOpaqueDepth ends the scene pass, writes the depth, reopens it with loads', opts, () => {
  const scene = read('wgpu_scene.cpp');
  const copy = body(scene, 'const TextureSource* Scene::copyOpaqueDepth()');
  assert.match(copy, /planOpaqueDepthCopy\(true, I\.frameOpen && I\.pass != nullptr && I\.postScenePass, I\.inner\.open\)/);
  assert.match(copy, /if \(!plan\.copy\)\s*return nullptr;/);
  assert.match(copy, /PassTarget again = I\.lastTarget;\s*again\.clearColor = again\.clearDepth = false;/);
  const end = copy.indexOf('endPass();');
  const enc = copy.indexOf('omw::wg::post::encodeOpaqueDepth(I.encoder, I.post)');
  const reopen = copy.indexOf('beginPostScenePass(again, I.postCfg);');
  assert.ok(end > 0 && enc > end && reopen > enc, 'end, write, reopen');
  assert.match(copy, /\+\+I\.perf\.opaqueDepthCopies;/);
  assert.match(copy, /I\.wrapOpaqueDepth\(I\.post\.opaqueDepth\);/);
  // Bindable as a render target (generic, unfilterable path), NEAREST, dropped with the targets.
  assert.match(scene, /if \(src == &opaqueSrc\) \/\/ OT3-984: the opaque depth\s*return opaqueTex\.view \? &opaqueTex : nullptr;/);
  const wrap = body(scene, 'void wrapOpaqueDepth(WGPUTexture texture)');
  assert.match(wrap, /opaqueSrc\.renderTarget = true;/);
  assert.match(wrap, /opaqueTex\.format = TexFormat::Depth32Float;/);
  assert.match(body(scene, 'bool ensurePostTargets(const PostSceneConfig& cfg)'), /wrapOpaqueDepth\(nullptr\);[^\n]*\n\s*dropBindGroups\(\);/);
  assert.match(read('wgpu_scene.hpp'), /const TextureSource\* copyOpaqueDepth\(\);/);
});

test('OT3-984: wg_post writes the opaque depth by a whole-texture copy, or the nearest-sample resolve under MSAA', opts, () => {
  const post = read('wg_post.cpp');
  const enc = body(post, 'bool encodeOpaqueDepth(WGPUCommandEncoder enc, PostTargets& t)');
  assert.match(enc, /opaqueDepthWrite\(t\.plan, t\.depth != nullptr, t\.depthMs != nullptr\)/);
  assert.match(enc, /makeTexture\("omw-pp-opaque-depth", t\.width, t\.height, WGPUTextureFormat_Depth32Float, 1,/);
  assert.match(enc, /encodeResolveInto\(enc, t\.depthMs, t\.opaqueDepth, opaqueDepthNearestIsMax\(t\.plan\)\)/);
  assert.match(enc, /src\.aspect = WGPUTextureAspect_All;/);
  assert.match(enc, /wgpuCommandEncoderCopyTextureToTexture\(enc, &src, &dst, &size\);/);
  // The copy's source must be CopySrc; the opaque texture goes with the other targets.
  assert.match(post, /t\.depth = makeTexture\(\s*"omw-pp-depth", w, h, WGPUTextureFormat_Depth32Float, 1, sampledRT \| WGPUTextureUsage_CopySrc\);/);
  assert.match(body(post, 'void destroyPostTargets(PostTargets& t)'), /drop\(t\.opaqueDepth\);/);
  // The post depth resolve is the same pass, unchanged in what it writes.
  assert.match(body(post, 'void encodeDepthResolve(WGPUCommandEncoder enc, const PostTargets& t)'),
    /encodeResolveInto\(enc, t\.depthMs, t\.depth, t\.plan\.depth == DepthResolve::NearestMax\);/);
  assert.match(read('wg_api.hpp'), /WGPUTexture opaqueDepth = nullptr;/);
});

test('OT3-984: the cost is on the [gpu] perf line and __omwWgpuPerf (opaqueDepth copies a frame)', opts, () => {
  const perf = read('wg_perf.hpp');
  assert.match(perf, /std::uint64_t opaqueDepthCopies = 0;/);
  assert.match(perf, /mSum\.opaqueDepthCopies \+= f\.opaqueDepthCopies;/);
  assert.match(perf, /geometryUploads=%\.2f opaqueDepth=%\.2f( glSkipped=%\.1f)?( osgFinds=%\.1f )?"/); // OT3-983 appended glSkipped, then osgFinds..
  const end = body(read('wgpu_scene.cpp'), 'void Scene::endFrame()');
  assert.match(end, /w\.avg\(&FramePerf::opaqueDepthCopies\) \};/);
  // EM_ASM takes at most 16 arguments: the 17th value is set by a call of its own (emasm-args.test.ts).
  assert.match(end, /reused: \$15 \}\);/);
  assert.match(end, /EM_ASM\(\{ globalThis\.__omwWgpuPerf\.opaqueDepth = \$0; \}, v\[16\]\);/);
});

test('OT3-984: docs/WEBGPU.md describes the WebGPU opaque depth and no longer calls it unwritten', opts, () => {
  const doc = readFileSync(join(ROOT, 'docs', 'WEBGPU.md'), 'utf8');
  assert.doesNotMatch(doc, /opaqueDepthTex`, which WebGPU does not write yet/);
  assert.match(doc, /\*\*The opaque depth \(OT3-984/);
});
