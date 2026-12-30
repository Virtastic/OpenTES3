// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2084: a picture the engine draws once must not lose what is still compiling. Since OT3-1789 the WebGPU
// renderer makes two pipelines a frame at once and the rest off the main thread, skipping their draws until
// they land. The world is drawn again next frame; the inventory doll, a minimap tile, a far-land composite map
// and the world map overlay are not. The rules are in scene_logic (OneShotPasses, webgpu-logic.test.ts);
// this file holds the engine to using them. Skips when wasm-build/ or openmw/ is absent (the server image).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'webgpu');
const MW = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender');
const opts = existsSync(join(DIR, 'scene_logic.hpp')) && existsSync(join(MW, 'localmap.cpp'))
  ? {} : { skip: 'wasm-build/ or openmw/ is not part of the server image' };
const read = (...p: string[]) => readFileSync(join(...p), 'utf8');

/** The text of the function whose signature is `sig`, up to its closing brace. */
function body(src: string, sig: string): string {
  const at = src.indexOf(sig);
  assert.ok(at >= 0, `${sig} is gone`);
  let depth = 0;
  for (let i = src.indexOf('{', at + sig.length - (sig.endsWith('{') ? 1 : 0)); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(at, i + 1);
  }
  throw new Error(`no end of ${sig}`);
}

test('OT3-2084: a draw skipped while its pipeline compiles is counted as waiting, one whose pipeline was refused is made at once', opts, () => {
  const scene = read(DIR, 'wgpu_scene.cpp');
  const of = body(scene, 'WGPURenderPipeline pipelineFor(const PipelineKey& key, const Program& prog, PipelineNeed need)');
  // Still compiling: waiting. Refused off the main thread: made by this draw (finding 825), not waited for.
  // One that has not landed for kPipelineWaitFrames is made by the draw as well: until then it is waited for.
  srcMatch(of, /if \(!slot\.failed && need != PipelineNeed::Now\)[^\n]*\s*\{\s*if \(!slot\.wait\.over\(frameSerial\)\)\s*\{\s*pipelineStats\.onWaitingDraw\(\);[^\n]*\s*return nullptr;/);
  assert.equal(of.split('pipelineStats.onWaitingDraw();').length - 1, 2, 'one in flight already, and one started here');
  srcMatch(body(scene, 'static void onPipelineAsync('), /slot\.failed = !ok;/);
});

test('OT3-2084: the world map overlay makes its pipeline at once, also over one the prewarm has in flight', opts, () => {
  const scene = read(DIR, 'wgpu_scene.cpp');
  const of = body(scene, 'WGPURenderPipeline pipelineFor(const PipelineKey& key, const Program& prog, PipelineNeed need)');
  srcMatch(of, /pipelineStats\.createSync\(need\)/);
  srcMatch(scene, /const PipelineNeed need = draw\.gui \|\| I\.lastTarget\.syncPipelines \? PipelineNeed::Now/);
  // The one in flight lands later: the entry keeps the pipeline kept draws already point at.
  srcMatch(body(scene, 'static void onPipelineAsync('), /if \(slot\.pipeline\)[\s\S]{0,200}wgpuRenderPipelineRelease\(pipeline\);/);
  const bridge = read(DIR, 'osg', 'osg_wgpu_bridge.cpp');
  srcMatch(body(bridge, 'PassTarget targetFor(osg::Camera* cam'), /t\.syncPipelines = cam->getName\(\) == "GlobalMap";/);
  // The premise: globalmap.cpp names the camera and switches it off once it has drawn.
  const gm = read(MW, 'globalmap.cpp');
  srcMatch(gm, /camera->setName\("GlobalMap"\);/);
  srcMatch(gm, /if \(mRendered\)\s*\{\s*if \(mParent->copyResult\(/);
});

test('OT3-2084: the bridge knows which camera\'s last pass waited', opts, () => {
  const bridge = read(DIR, 'osg', 'osg_wgpu_bridge.cpp');
  const open = body(bridge, 'bool Recorder::ensureFrameAndPass(osg::RenderInfo& info)');
  srcMatch(open, /oneShots\.begin\(cam, scene\.waitingDraws\(\), t\.surface \|\| t\.color\.empty\(\) \? nullptr : t\.color\.front\(\)->id\);/);
  srcMatch(open, /oneShots\.lost\(info\.getCurrentCamera\(\)\);\s*return false;/);
  srcMatch(body(bridge, 'void endFrame()\n'), /oneShots\.end\(Scene::instance\(\)\.waitingDraws\(\)\);\s*oneShots\.newFrame\(\);/);
  srcMatch(bridge, /oneShots\.forget\(object\);/);
  srcMatch(body(bridge, 'bool rttIncomplete(const osg::Camera* camera)'), /Scene::instance\(\)\.ready\(\) && gRecorder\.oneShots\.incomplete\(camera\)/);
});

test('OT3-2084: the inventory doll and the race preview are drawn again until they are whole', opts, () => {
  const src = read(MW, 'characterpreview.cpp');
  srcMatch(src, /#ifdef OMW_WEBGPU\s*\n[^#]*namespace MWRender::WebGpu\s*\{[^}]*bool rttIncomplete\(const osg::Camera\* camera\);\s*\}\s*#endif/);
  const cb = body(src, 'void operator()(osg::Node* node, osg::NodeVisitor* nv)');
  srcMatch(cb, /#ifdef OMW_WEBGPU[\s\S]*rttIncomplete[\s\S]*#endif/);
  assert.ok(cb.indexOf('rttIncomplete') < cb.indexOf('if (!mRendered)'), 'asked before the camera is switched off');
  srcMatch(cb, /mFramesHeld < kMaxFramesHeld/); // bounded: it cannot draw for ever
  srcMatch(body(src, 'void redrawNextFrame()'), /mFramesHeld = 0;/);
});

test('OT3-2084: a minimap tile keeps its frames until it is whole', opts, () => {
  const cb = body(read(MW, 'localmap.cpp'), 'void CameraLocalUpdateCallback::operator()(LocalMapRenderToTexture* node, osg::NodeVisitor* nv)');
  srcMatch(cb, /MWRender::WebGpu::rttIncomplete\(node->getCamera\(nullptr\)\)/);
  assert.ok(cb.indexOf('rttIncomplete') < cb.indexOf('node->mFramesLeft--'), 'held before the countdown');
});

test('OT3-2084: a composite map stops at a layer that waits and goes on from it next frame', opts, () => {
  const bridge = read(DIR, 'osg', 'osg_wgpu_bridge.cpp');
  const rec = body(bridge, 'void Recorder::recordCompositeMap(osg::RenderInfo& info, Terrain::CompositeMap& map)');
  const stop = rec.search(/if \(scene\.waitingDraws\(\) != waiting\)/);
  assert.ok(stop > 0 && stop < rec.indexOf('++map.mCompiled;'), 'the layer is not counted as drawn');
  srcMatch(rec, /const bool complete = plan\.complete && map\.mCompiled == map\.mDrawables\.size\(\);/);
  srcMatch(rec, /if \(complete\)\s*map\.mDrawables = /);
  srcMatch(rec, /if \(complete && plan\.generateMips\)/);
  // The premise (OT3-811): the renderer queues a map again that is not finished.
  const cmr = join(ROOT, 'openmw', 'components', 'terrain', 'compositemaprenderer.cpp');
  if (existsSync(cmr)) srcMatch(read(cmr), /if \(node->mCompiled < node->mDrawables\.size\(\)\)\s*mCompileSet\.insert\(node\);/);
});

test('OT3-2084: the world map copies a minimap tile once the tile is whole, not in the tile\'s first frame', opts, () => {
  const gm = read(MW, 'globalmap.cpp');
  const cb = body(gm, 'void operator()(osg::Camera* node, osg::NodeVisitor* nv)');
  const hold = cb.search(/if \(mTile && mFramesHeld < kMaxFramesHeld && MWRender::WebGpu::rttTextureWaiting\(mTile\)\)/);
  assert.ok(hold > 0 && hold < cb.indexOf('mRendered = true;'), 'asked before the only frame it draws');
  // Updated, not culled, while it waits: vismask.hpp keeps Mask_UpdateVisitor out of the view's cull mask.
  srcMatch(cb, /node->setNodeMask\(MWRender::Mask_UpdateVisitor\);[\s\S]*return;[\s\S]*node->setNodeMask\(MWRender::Mask_RenderToTexture\);/);
  srcMatch(read(MW, 'renderingmanager.cpp'), /auto mask = ~\(Mask_UpdateVisitor \| Mask_SimpleWater\);/);
  // Only a tile is waited for: the overlay a save brings is a file image, and a clear has no texture.
  srcMatch(gm, /new CameraUpdateGlobalCallback\(this, texture && !texture->getImage\(\) \? texture : nullptr\)/);
  srcMatch(body(read(DIR, 'osg', 'osg_wgpu_bridge.cpp'), 'bool rttTextureWaiting(const osg::Texture* texture)'),
    /return omw::wg::deviceStarting\(\) \|\| \(Scene::instance\(\)\.ready\(\) && !gRecorder\.oneShots\.whole\(texture\)\);/);
});

test('OT3-2145: a camera with nothing to draw this frame still clears its texture, as GL does', opts, () => {
  const bridge = read(DIR, 'osg', 'osg_wgpu_bridge.cpp');
  // Every pre-render stage the cull makes gets the callback; it draws the stage, then clears what no draw opened.
  // Between the two stands the rebuilt drawing (OT3-2576), behind a pointer that is null unless the address asks for it.
  srcMatch(body(bridge, 'void apply(osg::Camera& camera) override'), /osgUtil::CullVisitor::apply\(camera\);[\s\S]*ClearUndrawnStage::install\(camera, \*previous\);/);
  const cb = body(bridge, 'class ClearUndrawnStage');
  srcMatch(cb, /const std::uint64_t opened = gRecorder\.passesOpened;[\s\S]*?if \(gStageWants && [\s\S]*?gStageDraw\(info\);\s*bin->drawImplementation\(info, previous\);[\s\S]*clearsUndrawnStage\([^;]*opened, gRecorder\.passesOpened\)\)\s*gRecorder\.ensureFrameAndPass\(info\);/);
  srcMatch(body(bridge, 'bool Recorder::ensureFrameAndPass(osg::RenderInfo& info)'), /passOpen = true;\s*\+\+passesOpened;/);
  // The premises: the world map's clear() counts on a camera without a quad, the sky's picture is empty indoors.
  srcMatch(body(read(MW, 'globalmap.cpp'), 'void GlobalMap::clear()'), /requestOverlayTextureUpdate\(0, 0, mWidth, mHeight, osg::ref_ptr<osg::Texture2D>\(\), true, false\);/);
  srcMatch(body(read(MW, 'sky.cpp'), 'void SkyManager::setEnabled(bool enabled)'), /mEarlyRenderBinRoot->setNodeMask\(mask\);/);
});
