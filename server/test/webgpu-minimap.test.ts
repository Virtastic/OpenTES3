// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-982: the WebGPU local minimap and the far land. Code-shape checks of the three causes found
// in the 79e64d78 s992 client logs (rc-wg644 harness-out/client-walk-*.log); the pure logic
// (samplerChoice, GlBindingCache, clearAtCull) is host-tested in
// wasm-build/webgpu/test/scene_logic_test.cpp (webgpu-logic.test.ts compiles and runs it).
// Skips when wasm-build/ is absent (the server image).

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'webgpu');
const MW = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender');
const opts = existsSync(DIR) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const read = (p: string) => readFileSync(p, 'utf8');

// The text of a function from its signature to its closing brace at the same indent.
function body(src: string, signature: string): string {
  const start = src.indexOf(signature);
  assert.ok(start >= 0, `missing: ${signature}`);
  const lineStart = src.lastIndexOf('\n', start) + 1;
  const indent = src.slice(lineStart, start).match(/^\s*/)![0];
  const end = src.indexOf(`\n${indent}}`, start);
  assert.ok(end > start, `no end for: ${signature}`);
  return src.slice(start, end);
}

test('OT3-982: a sampler GL never reads binds the default, an unset one unit 0 -- never the depth target another stateset left on its declaration index', opts, () => {
  const scene = read(join(DIR, 'wgpu_scene.cpp'));
  const bind = body(scene, 'bool bindResources(const Program& prog, const DrawInputs& inputs, WGPURenderPassEncoder rp,');
  const loop = bind.slice(bind.indexOf('for (std::size_t ti = 0; ti < info.textures.size(); ++ti)'), bind.indexOf('for (std::size_t si = 0; si < info.samplers.size(); ++si)'));
  assert.ok(loop.length > 0);
  // The GL program's verdict comes first, once per program (GlBindingCache), shadow samplers apart.
  // OT3-1029 (round 7): through samplerVerdict (or the group plan that listed it), which keeps the
  // shadow path for a comparison sampler GL reads and makes one it dropped inactive as any other.
  srcMatch(loop, /const GlBinding gl = tp \? tp->gl\[ti\] : samplerVerdict\(prog, g, ti, t, inputs\);/);
  const verdict = body(scene, 'GlBinding samplerVerdict(');
  assert.ok(verdict.includes('prog.samplerGl.get(g, ti, [&] { return inputs.glBinding(t.name); })'), 'asks the GL program through the per-program cache');
  srcMatch(verdict, /if \(t\.sample == TextureSample::Depth && gl != GlBinding::Inactive\)\s*return GlBinding::Unknown;/);
  // Unread: the declared type's default, no unit, no texture lookup, counted as unused.
  const inactive = loop.slice(loop.indexOf('if (gl == GlBinding::Inactive)'), loop.indexOf('UniformValue unitValue;'));
  // (OT3-1025: into the key; the entries come from it for a new bind group.)
  srcMatch(inactive, /key\.push_back\(reinterpret_cast<std::uintptr_t>\(defaultTexture\(t\.dim, t\.sample\)\.view\)\);/);
  srcMatch(inactive, /noteMiss\(true, MissKind::Unused, id\);/);
  srcMatch(inactive, /memo\[memoCount\+\+\] = \{ id, t\.unit, nullptr \};/);
  srcMatch(inactive, /continue;/);
  srcNoMatch(inactive, /inputs\.texture\(/);
  // Otherwise the unit is samplerChoice's (GL's default 0 for a never-set sampler), not the old
  // declaration-index fallback of unitOf.
  srcMatch(loop, /samplerChoice\(t\.unit, haveUnit, haveUnit \? unitValue\.ints\[0\] : -1, gl\)\.unit;/);
  assert.ok(loop.indexOf('src = inputs.texture(unit);') > loop.indexOf('samplerChoice('));
  srcNoMatch(loop, /unitOf\(id, t\.name, t\.unit\)/);
  // OT3-984's guard stays behind it.
  srcMatch(loop, /else if \(!sampleTypeAccepts\(t\.sample, tex->format\)\)/);
  srcMatch(scene, /mutable GlBindingCache samplerGl;/);
  // The bridge says Unknown (not "inactive") for a program GL did not link: no location at all.
  const bridge = read(join(DIR, 'osg', 'osg_wgpu_bridge.cpp'));
  srcMatch(body(bridge, 'GlBinding glBinding(std::string_view name) const override'), /if \(!pcp \|\| !pcp->isLinked\(\)\)\s*return GlBinding::Unknown;/);
});

test('OT3-982: the premise -- the local map draws the simple water under the stateset that puts the refraction depth on unit 3', { skip: existsSync(join(MW, 'water.cpp')) ? false : 'openmw/ is not present' }, () => {
  const water = read(join(MW, 'water.cpp'));
  srcMatch(water, /geom2->setNodeMask\(Mask_SimpleWater\);/);
  srcMatch(water, /mWaterNode->addChild\(geom2\);/);
  srcMatch(water, /stateset->setTextureAttributeAndModes\(3, mRefraction->getDepthTexture\(cv\), osg::StateAttribute::ON\);/);
  srcMatch(read(join(MW, 'localmap.cpp')), /Mask_Scene \| Mask_SimpleWater \| Mask_Terrain/);
  const frag = read(join(ROOT, 'openmw', 'files', 'shaders', 'lib', 'core', 'fragment.glsl'));
  srcMatch(frag, /uniform sampler2D reflectionMap;/);
  srcMatch(frag, /uniform sampler2D lastShader;/);
});

test('OT3-982: a pre-render stage clears with what OSG gave it at cull (the fog colour), not with its own unset colour', opts, () => {
  const bridge = read(join(DIR, 'osg', 'osg_wgpu_bridge.cpp'));
  // Taken where OSG takes it: CullVisitor::apply(osg::Camera&)'s previous_stage.
  const cull = body(bridge, 'void apply(osg::Camera& camera) override');
  srcMatch(cull, /camera\.getRenderOrder\(\) != osg::Camera::NESTED_RENDER/);
  srcMatch(cull, /\(previous = bin->getStage\(\)\)/);
  srcMatch(cull, /previous->getClearColor\(\)/);
  srcMatch(cull, /previous->getClearMask\(\)/);
  srcMatch(cull, /observer\(\)\.watch\(&camera\);/);
  assert.ok(cull.indexOf('gCulledInClear.try_emplace') < cull.indexOf('osgUtil::CullVisitor::apply(camera);'), 'recorded before OSG culls the camera');
  // Used before the camera stack, which never holds a top-level pre-render stage's parent.
  const of = body(bridge, 'StageClear stageClearOf(osg::Camera* cam, const osg::RenderInfo* info)');
  assert.ok(of.indexOf('return clearAtCull(setting(cam), it->second);') > 0);
  assert.ok(of.indexOf('return clearAtCull(') < of.indexOf('getCameraStack()'));
  srcMatch(bridge, /gCulledInClear\.erase\(static_cast<const osg::Camera\*>\(object\)\);/);
  // The premise: SceneView draws the pre-render stages before the stage that pushes the camera.
  const sv = join(ROOT, 'deps', 'src', 'osg', 'src', 'osgUtil', 'SceneView.cpp');
  if (existsSync(sv)) srcMatch(read(sv), /_renderStage->drawPreRenderStages\(_renderInfo,previous\);\s*_renderStage->draw\(_renderInfo,previous\);/);
  const rs = join(ROOT, 'deps', 'src', 'osg', 'src', 'osgUtil', 'RenderStage.cpp');
  if (existsSync(rs)) srcMatch(read(rs), /if \(_camera\.valid\(\)\) renderInfo\.pushCamera\(_camera\.get\(\)\);/);
});

test('OT3-982: local map cameras keep their frames until the WebGPU device records them, and rtt pass lines count fast-path draws', opts, () => {
  const lm = read(join(MW, 'localmap.cpp'));
  const cb = body(lm, 'void CameraLocalUpdateCallback::operator()(LocalMapRenderToTexture* node, osg::NodeVisitor* nv)');
  const hold = cb.search(/if \(\(MWRender::WebGpu::holdOneShotRtt\(\) \|\| MWRender::WebGpu::rttIncomplete\(node->getCamera\(nullptr\)\)\)\s*&& node->mFramesHeld < kMaxFramesHeld\)/);
  assert.ok(hold > 0 && hold < cb.indexOf('node->mFramesLeft--'), 'held before the countdown');
  srcMatch(cb, /#ifdef OMW_WEBGPU[\s\S]*holdOneShotRtt[\s\S]*#endif/);
  srcMatch(lm, /#ifdef OMW_WEBGPU\s*\n[^#]*namespace MWRender::WebGpu\s*\{\s*bool holdOneShotRtt\(\);[^}]*\}\s*#endif/);
  const bridge = read(join(DIR, 'osg', 'osg_wgpu_bridge.cpp'));
  srcMatch(body(bridge, 'bool holdOneShotRtt()'), /return omw::wg::deviceStarting\(\);/);
  srcMatch(read(join(DIR, 'omw_webgpu.cpp')), /bool deviceStarting\(\)\s*\{\s*return g\.state == State::Requesting \|\| \(g\.state == State::Running && g\.firstLoad\);\s*\}/);
  srcMatch(read(join(DIR, 'wg_device.hpp')), /bool deviceStarting\(\);/);
  // The exact-type fast path (OT3-983) counts its draws for the "[gpu] rtt pass" line.
  const rec = body(bridge, 'void Recorder::record(osg::RenderInfo& info, const osg::Drawable* drawable)');
  const fast = rec.slice(0, rec.indexOf('dynamic_cast<'));
  srcMatch(fast, /recordGeometry\(\*info\.getState\(\), \*static_cast<const osg::Geometry\*>\(drawable\), false\) && rttOpen\)\s*\+\+rttDraws;/);
});
