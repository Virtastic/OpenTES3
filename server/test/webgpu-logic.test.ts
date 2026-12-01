// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-251..254 (WG9-WG12): the pure logic of the WebGPU helpers (wasm-build/webgpu/wg_*.hpp) is
// plain C++17 without webgpu.h, so every wasm-build/webgpu/test/*_test.cpp is compiled with the
// host c++ and run here. The WebGPU glue (wg_*.cpp) is checked only by an OMW_WEBGPU=1 bake.
// Skips when wasm-build/ is absent (the server image) or no host compiler is installed.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'webgpu');
const TESTS = join(DIR, 'test');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const opts = !existsSync(TESTS)
  ? { skip: 'wasm-build/ is not part of the server image' }
  : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};
const files = existsSync(TESTS) ? readdirSync(TESTS).filter((f) => f.endsWith('_test.cpp')).sort() : [];
// OT3-1029 (round 11): under AddressSanitizer and UndefinedBehaviorSanitizer whenever the host compiler can
// build and run with them (a probe; OMW_WG_SANITIZE=0 turns them off), so an out-of-bounds read or an
// undefined operation in a helper fails its test instead of passing by luck.
const SANITIZE = ['-g', '-fsanitize=address,undefined', '-fno-sanitize-recover=all'];
function sanitizersWork(): boolean {
  if (!haveCxx || process.env.OMW_WG_SANITIZE === '0') return false;
  const dir = tmpDir('omw-wg-san-');
  try {
    const exe = join(dir, 'probe');
    const src = join(dir, 'probe.cpp');
    writeFileSync(src, '#include <vector>\nint main() { std::vector<int> v(3, 1); return v[2] - 1; }\n');
    return spawnSync(CXX, ['-std=c++17', ...SANITIZE, '-o', exe, src], { encoding: 'utf8' }).status === 0
      && spawnSync(exe, [], { encoding: 'utf8', timeout: 20_000 }).status === 0;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
const sanitize = existsSync(TESTS) && sanitizersWork() ? SANITIZE : [];

for (const file of files) {
  test(`wasm-build/webgpu/test/${file} compiles and passes on the host`, opts, () => {
    const out = tmpDir('omw-wg-');
    try {
      const exe = join(out, file.replace(/\.cpp$/, ''));
      const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', ...sanitize, '-o', exe, join(TESTS, file)], { encoding: 'utf8' });
      assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
      const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
      assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}${(run.stderr || '').slice(-1000)}`);
      assert.match(run.stdout, /\d+ checks, 0 failed/);
    } finally {
      rmSync(out, { recursive: true, force: true });
    }
  });
}

const SHADOW = join(ROOT, 'openmw', 'components', 'sceneutil', 'mwshadowtechnique.cpp');
test('WG9: wg_shadows.hpp mirrors the web stabilisation still in mwshadowtechnique.cpp', existsSync(SHADOW) ? opts : { skip: 'openmw/ is not present' }, () => {
  const src = readFileSync(SHADOW, 'utf8');
  const hpp = readFileSync(join(DIR, 'wg_shadows.hpp'), 'utf8');
  // Each line below is in both: if mwshadowtechnique.cpp changes its stabilisation, wg_shadows.hpp
  // (and its host test) must follow, and the reverse.
  const both = [
    'double ciLog = n * pow(f / n, i / m);',
    'double ciUniform = n + (f - n) * i / m;',
    'if (std::abs(positionedLight.lightDir * worldUp) > 0.99) // light ~parallel to up (noon sun)',
    'half = std::pow(2.0, std::ceil(std::log2(half)));',
    'if (mapRes < 1.0) mapRes = 1024.0;',
    'cx = std::floor(cx / texelSize) * texelSize;',
    'cx = std::floor(cx / texel) * texel;',
    'static std::map<const osg::Camera*, double> sStableBaseHalf;',
    'static std::map<const osg::Camera*, double> sStableCropHalf;',
    '_texture->setInternalFormat(GL_DEPTH_COMPONENT24);',
    'double ci = (1.0 - ratio) * maxDistance * i / m + bias;', // OT3-1048 webCascadeSplit / webSplitDistance
  ];
  for (const line of both) assert.ok(src.includes(line), `mwshadowtechnique.cpp lost: ${line}`);
  for (const line of both.slice(-1)) assert.ok(hpp.includes(line), `wg_shadows.hpp lost: ${line}`);
  assert.match(hpp, /ratio \* ciLog \+ \(1\.0 - ratio\) \* ciUniform \+ bias/);
  assert.match(hpp, /if \(std::abs\(dot\(lightDir, worldUp\)\) > 0\.99\)/);
  assert.match(hpp, /return std::pow\(2\.0, std::ceil\(std::log2\(half\)\)\);/);
  assert.match(hpp, /mapRes = 1024\.0;/);
  assert.match(hpp, /std::floor\(c \/ texel\) \* texel/);
  assert.match(hpp, /case GL_DEPTH_COMPONENT24:/);
  // The stabilisation stays renderer-independent: no WebGPU guard around it in the engine.
  assert.doesNotMatch(src, /OMW_WEBGPU/);
});

test('WG9 (OT3-251): the recorded depth decision -- shadow casters stay standard Z with their polygon offset unmirrored, the bridge imposes no reverse of its own', existsSync(SHADOW) ? opts : { skip: 'openmw/ is not present' }, () => {
  const src = readFileSync(SHADOW, 'utf8');
  // The caster state set forces GL's standard clip depth and the polygon offset (WebGL2 and WebGPU alike).
  assert.match(src, /new osg::ClipControl\(osg::ClipControl::LOWER_LEFT, osg::ClipControl::NEGATIVE_ONE_TO_ONE\);\s*_shadowCastingStateSet->setAttribute\(clipcontrol, osg::StateAttribute::ON\|osg::StateAttribute::OVERRIDE\);/);
  assert.match(src, /_shadowCastingStateSet->setAttribute\(_polygonOffset\.get\(\), osg::StateAttribute::ON \| osg::StateAttribute::OVERRIDE\);\s*_shadowCastingStateSet->setMode\(GL_POLYGON_OFFSET_FILL, osg::StateAttribute::ON \| osg::StateAttribute::OVERRIDE\);/);
  // A cascade pass is a texture pass: no bridge-imposed reverse (only a surface could get one, and
  // sceneDepthConvention imposes none), so derivePipelineState never mirrors the caster bias.
  const hpp = readFileSync(join(DIR, 'wgpu_scene.hpp'), 'utf8');
  assert.match(hpp, /c\.reversedZ = t\.surface && omw::wg::shadows::sceneDepthConvention\(\)\.reversed;/);
  const sh = readFileSync(join(DIR, 'wg_shadows.hpp'), 'utf8');
  assert.match(sh, /inline DepthConvention sceneDepthConvention\(\)\s*\{\s*return DepthConvention\{ false, 1\.0, false \};/);
  assert.match(sh, /inline DepthConvention shadowDepthConvention\(\)\s*\{\s*return DepthConvention\{ false, 1\.0, false \};/);
  const logic = readFileSync(join(DIR, 'scene_logic.cpp'), 'utf8');
  assert.match(logic, /s\.depthBias = static_cast<std::int32_t>\(std::lround\(gl\.offsetUnits\)\);\s*s\.depthBiasSlopeScale = gl\.offsetFactor;/);
  // The shadow map is depth32float (bias in units of its own step; docs/WEBGPU.md WG9 item 7).
  assert.match(readFileSync(join(DIR, 'wg_shadows.cpp'), 'utf8'), /td\.format = WGPUTextureFormat_Depth32Float;/);
});

const PINGPONG = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender', 'pingpongcanvas.cpp');
test('WG10: wg_post.hpp plans the same ping-pong as pingpongcanvas.cpp, and WebGL2 keeps single-sample under post', existsSync(PINGPONG) ? opts : { skip: 'openmw/ is not present' }, () => {
  const src = readFileSync(PINGPONG, 'utf8');
  const hpp = readFileSync(join(DIR, 'wg_post.hpp'), 'utf8');
  // The selection the plan mirrors: the buffers table, the resolve rule, the two rotations.
  assert.match(src, /\{ GL_COLOR_ATTACHMENT1_EXT, GL_COLOR_ATTACHMENT2_EXT \},\s*\{ GL_COLOR_ATTACHMENT0_EXT, GL_COLOR_ATTACHMENT2_EXT \},\s*\{ GL_COLOR_ATTACHMENT0_EXT, GL_COLOR_ATTACHMENT1_EXT \}/);
  assert.match(src, /else if \(pass\.mResolve && index == filtered\.back\(\)\)/);
  assert.match(src, /lastDraw = buffer\[0\];\s*lastShader = buffer\[0\];[\s\S]{0,200}buffer = buffers\[lastShader - GL_COLOR_ATTACHMENT0_EXT\];/);
  assert.match(src, /lastDraw = buffer\[0\];\s*std::swap\(buffer\[0\], buffer\[1\]\);/);
  assert.match(hpp, /buffers = \{ \{ \{ 1, 2 \}, \{ 0, 2 \}, \{ 0, 1 \} \} \};/);
  assert.match(hpp, /buffer = buffers\[lastShader\];/);
  assert.match(hpp, /std::swap\(buffer\[0\], buffer\[1\]\);/);
  // WebGL2's rule that the plan reproduces for Renderer::WebGL2.
  const pp = readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender', 'postprocessor.cpp'), 'utf8');
  assert.match(pp, /#ifdef __EMSCRIPTEN__[\s\S]{0,900}const int effectiveSamples = 1;/);
});

test('WG10 (OT3-252, after OT3-922): the MSAA depth resolve under post keeps the nearest sample of the ENGINE\'s depth convention (reverse-Z in the browser)', opts, () => {
  const scene = readFileSync(join(DIR, 'wgpu_scene.cpp'), 'utf8');
  const hpp = readFileSync(join(DIR, 'wgpu_scene.hpp'), 'utf8');
  const bridge = readFileSync(join(DIR, 'osg', 'osg_wgpu_bridge.cpp'), 'utf8');
  const post = readFileSync(join(DIR, 'wg_post.cpp'), 'utf8');
  // The plan of the post targets follows the config, never a hard-wired standard Z.
  const ensure = scene.slice(scene.indexOf('bool ensurePostTargets('), scene.indexOf('void Scene::beginPostScenePass('));
  assert.match(ensure, /planPostScene\(cfg\.requestedSamples, cfg\.normals, cfg\.reversedZ\)/);
  assert.doesNotMatch(ensure, /\/\*reversedZ\*\/ false/);
  // The config carries the engine's convention, and a change recreates the targets.
  assert.match(hpp, /bool reversedZ = false;[\s\S]*?&& normals == o\.normals && reversedZ == o\.reversedZ;/);
  const cfg = bridge.slice(bridge.indexOf('PostSceneConfig postSceneConfig('), bridge.indexOf('bool Recorder::beginPostScene('));
  assert.match(cfg, /c\.reversedZ = SceneUtil::AutoDepth::isReversed\(\);/);
  // The scene pass clears to the camera's own depth (0 under reverse-Z), and the resolve shader is
  // the min/max select planPostScene's DepthResolve picks (resolveNearest is its CPU twin).
  assert.match(scene, /sceneAttachments\(I\.post, ops, camera\.clearRGBA, camera\.clearDepthValue, colour, depth, views\)/);
  assert.match(post, /d = select\(min\(d, x\), max\(d, x\), NEAREST_IS_MAX\);/);
  // OT3-984: the pass is encodeResolveInto (shared with the opaque depth); the post resolve still
  // hands it the plan's direction.
  assert.match(post, /encodeResolveInto\(enc, t\.depthMs, t\.depth, t\.plan\.depth == DepthResolve::NearestMax\)/);
  assert.match(post, /!ensureDepthResolvePipeline\(nearestIsMax\)/);
  // The engine sets that clear value itself (depth.cpp), on the viewer camera the post scene is.
  const depth = join(ROOT, 'openmw', 'components', 'sceneutil', 'depth.cpp');
  if (existsSync(depth)) assert.match(readFileSync(depth, 'utf8'), /camera->setClearDepth\(AutoDepth::isReversed\(\) \? 0\.0 : 1\.0\);/);
  const rm = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp');
  if (existsSync(rm)) assert.match(readFileSync(rm, 'utf8'), /SceneUtil::setCameraClearDepth\(mViewer->getCamera\(\)\);/);
});

test('WG10 (OT3-252): an omwfx pass with a render_target draws into its FBO attachment, the texture GL draws into and the later passes sample, never the SubPass clone', opts, () => {
  const bridge = readFileSync(join(DIR, 'osg', 'osg_wgpu_bridge.cpp'), 'utf8');
  const slice = (from: string, to: string) => bridge.slice(bridge.indexOf(from), bridge.indexOf(to, bridge.indexOf(from)));
  // The chooser: the FBO's colour attachment first, mRenderTexture only without one.
  const pick = slice('const osg::Texture* postRenderTarget(', 'const osg::Program* stateSetProgram(');
  assert.match(pick, /if \(pass\.mRenderTarget\)\s*if \(const osg::Texture\* t = pass\.mRenderTarget->getAttachment\(osg::Camera::COLOR_BUFFER0\)\.getTexture\(\)\)\s*return t;\s*return pass\.mRenderTexture\.get\(\);/);
  // recordPostPass uses it (webgpu-b7c6786 drew into pass.mRenderTexture: bloomlinear added nothing).
  const rec = slice('void Recorder::recordPostPass(', 'void Recorder::recordPostCanvas(');
  assert.match(rec, /const osg::Texture\* rt = postRenderTarget\(pass\);/);
  assert.doesNotMatch(rec, /const osg::Texture\* rt = pass\.mRenderTexture\.get\(\);/);
  // Why: the canvas's passes are copies of the template, and the SubPass copy clones the texture
  // while the FBO (and so its attachment) and the statesets (the rt1..rt3 samplers) stay shallow.
  const tech = join(ROOT, 'openmw', 'components', 'fx', 'technique.hpp');
  const pp = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender', 'postprocessor.cpp');
  if (existsSync(tech) && existsSync(pp)) {
    const t = readFileSync(tech, 'utf8');
    assert.match(t, /mRenderTarget = new osg::FrameBufferObject\(\*other\.mRenderTarget, copyOp\);/);
    assert.match(t, /mRenderTexture = new osg::Texture2D\(\*other\.mRenderTexture, copyOp\);/);
    const p = readFileSync(pp, 'utf8');
    assert.match(p, /setPasses\(Fx::DispatchArray\(mTemplateData\)\)/);
    assert.match(p, /osg::FrameBufferAttachment\(subPass\.mRenderTexture\)\);/);
    assert.match(p, /subPass\.mStateSet->setTextureAttribute\(subTexUnit, renderTarget\.mTarget\);/);
  }
});

const MYGUI = join(ROOT, 'openmw', 'components', 'myguiplatform', 'myguirendermanager.cpp');
test('WG11: the GUI vertex layout matches what myguirendermanager.cpp feeds GL, and MyGUI clips on the CPU', existsSync(MYGUI) ? opts : { skip: 'openmw/ is not present' }, () => {
  const src = readFileSync(MYGUI, 'utf8');
  const hpp = readFileSync(join(DIR, 'wg_gui.hpp'), 'utf8');
  assert.match(src, /glVertexAttribPointer\(\s*emPosLoc, 3, GL_FLOAT, GL_FALSE, sizeof\(MyGUI::Vertex\), reinterpret_cast<char\*>\(0\)\)/);
  assert.match(src, /glVertexAttribPointer\(\s*emColLoc, 4, GL_UNSIGNED_BYTE, GL_TRUE, sizeof\(MyGUI::Vertex\), reinterpret_cast<char\*>\(12\)\)/);
  assert.match(src, /glVertexAttribPointer\(\s*emUvLoc, 2, GL_FLOAT, GL_FALSE, sizeof\(MyGUI::Vertex\), reinterpret_cast<char\*>\(16\)\)/);
  assert.match(src, /glDrawArrays\(GL_TRIANGLES,/);
  assert.match(hpp, /kPositionOffset = 0;[\s\S]*kColourOffset = 12;[\s\S]*kUvOffset = 16;/);
  // No scissor in the platform: the WebGPU GUI path needs only the viewport (wg_gui.hpp).
  assert.doesNotMatch(src, /[Ss]cissor/);
});

test('WG12: one async readback path, no per-cell map readback, no GLctx in harness JS, CDP screenshots stay compositor-level', opts, () => {
  const cpp = readFileSync(join(DIR, 'wg_readback.cpp'), 'utf8');
  // copyTextureToBuffer + mapAsync, spontaneous callbacks, never a blocking wait.
  assert.match(cpp, /wgpuCommandEncoderCopyTextureToBuffer\(/);
  assert.match(cpp, /wgpuBufferMapAsync\(/);
  assert.match(cpp, /WGPUCallbackMode_AllowSpontaneous/);
  assert.doesNotMatch(cpp, /wgpuInstanceWaitAny\(|emscripten_sleep\(/);
  // OT3-521 removed the local-map GPU readback diagnostic: WG12 must not bring a per-cell one back.
  const localmap = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender', 'localmap.cpp');
  if (existsSync(localmap)) assert.doesNotMatch(readFileSync(localmap, 'utf8'), /glReadPixels|readPixels\(/);
  for (const f of readdirSync(DIR).filter((n) => n.endsWith('.cpp'))) {
    const text = readFileSync(join(DIR, f), 'utf8');
    if (/CopyTextureToBuffer|MapAsync/.test(text)) assert.doesNotMatch(text, /localmap|LocalMap/, `${f} must not read back local-map cells`);
  }
  // No harness or page JS reaches into the WebGL context to read pixels (the old selftest.mjs and
  // f10-gate.html probes are gone); harness screenshots go through CDP, which works on WebGPU.
  const wb = join(ROOT, 'wasm-build');
  for (const f of readdirSync(wb).filter((n) => /\.(mjs|html)$/.test(n))) {
    assert.doesNotMatch(readFileSync(join(wb, f), 'utf8'), /GLctx\.readPixels|GLctx\b/, `${f} uses GLctx`);
  }
  assert.match(readFileSync(join(wb, 'mp-harness.mjs'), 'utf8'), /Page\.captureScreenshot/);
});

test('WG12: the synchronous readers (F12, save thumbnails) reach WebGPU through glReadPixels, WebGL2 unchanged, openmw/ untouched', opts, () => {
  const rp = join(DIR, 'wg_readpixels.cpp');
  assert.ok(existsSync(rp), 'wasm-build/webgpu/wg_readpixels.cpp defines glReadPixels for the WebGPU bake');
  const src = readFileSync(rp, 'utf8');
  // It defines glReadPixels and, with no WebGPU device, forwards the very same call to emscripten's
  // GL (the first thing the function does): a WebGL2 run of the dual engine reads what it did.
  const body = src.slice(src.indexOf('extern "C" void glReadPixels('));
  assert.ok(body.length > 0, 'glReadPixels is defined');
  assert.match(body, /^extern "C" void glReadPixels\([^)]*\)\s*\{\s*if \(omw::wg::device\(\) == nullptr\)\s*\{[^}]*emscripten_glReadPixels\(x, y, width, height, format, type, pixels\);\s*return;/);
  // A canvas read is answered from the newest grab, never by waiting for mapAsync.
  assert.match(body, /latestGrab\(kServeMaxAgeFrames/);
  assert.match(body, /serveFromGrab\(/);
  assert.match(body, /requestCanvasGrab\(\)/);
  assert.doesNotMatch(src, /wgpuInstanceWaitAny\(|emscripten_sleep\(|ASYNCIFY/);
  // The grabs are kept warm from the moment the page starts WebGPU, and only then.
  assert.match(readFileSync(join(DIR, 'omw_webgpu.cpp'), 'utf8'), /omw_webgpu_start\(\)[\s\S]*readback::armWarmGrabs\(\)/);
  assert.match(readFileSync(join(DIR, 'wg_readback.cpp'), 'utf8'), /if \(gWarm && warmGrabDue\(/);
  // The thumbnail's reader is an empty drawable's draw callback: on WebGPU the bridge runs it
  // instead of recording the drawable, or the save gets no pixels.
  const bridge = readFileSync(join(DIR, 'osg', 'osg_wgpu_bridge.cpp'), 'utf8');
  assert.match(bridge, /ReadImageFromFramebufferCallback/);
  // (OT3-983: judged once per callback, mReadback = original && isReadbackCallback(*original))
  assert.match(bridge, /mReadback\(original && isReadbackCallback\(\*original\)\)/);
  assert.match(bridge, /if \(mReadback\)\s*\{[^}]*?beginThumbnailRead\(\);\s*mOriginal->drawImplementation\(info, drawable\);\s*omw::wg::readback::endThumbnailRead\(\);/);
  // The readers in openmw/ stay as they were (the default engine is byte-identical): no WebGPU
  // branch in screenshotmanager.cpp or screencapture.cpp.
  for (const f of ['apps/openmw/mwrender/screenshotmanager.cpp', 'components/sceneutil/screencapture.cpp']) {
    const p = join(ROOT, 'openmw', f);
    if (existsSync(p)) assert.doesNotMatch(readFileSync(p, 'utf8'), /OMW_WEBGPU|webgpu|wg_readback/i, `${f} must not branch on WebGPU`);
  }
  // Only the OMW_WEBGPU=1 bake compiles it: link-openmw.sh's loop over wasm-build/webgpu/*.cpp
  // sits inside the OMW_WEBGPU branch (webgpu-build.test.ts runs the default expansion).
  const link = readFileSync(join(ROOT, 'wasm-build', 'link-openmw.sh'), 'utf8');
  assert.match(link, /if \[ "\$\{OMW_WEBGPU:-0\}" = 1 \]; then[\s\S]*for src in "\$ROOT"\/wasm-build\/webgpu\/\*\.cpp; do[\s\S]*?\nfi\n/);
});

test('WG12 (OT3-254): the thumbnail is the scene before the GUI, and the global map cpuCopy is read back from WebGPU', opts, () => {
  const bridge = readFileSync(join(DIR, 'osg', 'osg_wgpu_bridge.cpp'), 'utf8');
  const scene = readFileSync(join(DIR, 'wgpu_scene.cpp'), 'utf8');
  const rb = readFileSync(join(DIR, 'wg_readback.cpp'), 'utf8');
  const rp = readFileSync(join(DIR, 'wg_readpixels.cpp'), 'utf8');
  // WebGL2 reads the thumbnail at the HUD camera's bin 100, before the GUI camera; on WebGPU the
  // GUI is drawn on the same canvas, so the first MyGUI batch of a frame is the pre-GUI point.
  const gui = bridge.slice(bridge.indexOf('bool Recorder::recordGuiBatch('));
  assert.match(gui, /ensureFrameAndPass\(info\)\)\s*return false;[\s\S]*?if \(!preGuiDone\)\s*\{\s*preGuiDone = true;\s*Scene::instance\(\)\.preGuiPoint\(\);/);
  assert.match(bridge, /frameFailed = !scene\.beginFrame\(f\);[^\n]*\n\s*preGuiDone = false;/, 'reset per scene frame (the screenshot renders a second one with the same number)');
  assert.ok(gui.indexOf('preGuiPoint()') < gui.indexOf('Scene::instance().draw(d)'), 'before the batch is drawn');
  const pre = scene.slice(scene.indexOf('bool Scene::preGuiPoint()'));
  assert.match(pre, /if \(!omw::wg::readback::preGuiWanted\(\)\)[^\n]*\n\s*return false;\s*const bool resume[\s\S]*?endPass\(\);\s*omw::wg::readback::encodePreGui\(/);
  assert.match(pre, /again\.clearColor = again\.clearDepth = false;/, 'the GUI pass reopens with loads');
  // Both kinds of grab are kept warm; the thumbnail read is served the pre-GUI one (pickGrab).
  assert.match(rb, /requestKind\(gWhole, kGrabCookie, Stage::EndOfFrame\)/);
  assert.match(rb, /requestKind\(gPreGui, kPreGuiCookie, Stage::PreGui\)/);
  assert.match(rb, /pickGrab\(gThumbnailReads > 0,/);
  assert.match(rp, /latestGrab\(kServeMaxAgeFrames, gw, gh, gch, preGui\)/);
  // cpuCopy: the overlay camera's image is filled from a readback of its texture at the end of the
  // camera's pass; OSG's FBO read of it is skipped; copyResult waits for the pixels.
  assert.match(bridge, /watchCpuCopy\(cam, t, frame\);/);
  const watch = bridge.slice(bridge.indexOf('void Recorder::watchCpuCopy('));
  assert.match(watch, /_image\.valid\(\) \|\| !att->second\._texture\.valid\(\)/);
  assert.match(watch, /claimDestination\(r\.claimed\)/);
  assert.match(watch, /requestTexture\(src->id, t\.viewport\[0\], t\.viewport\[1\], t\.viewport\[2\], t\.viewport\[3\], 4,/);
  assert.match(watch, /cam->setUpdateCallback\(new HoldForCpuCopy\(update, id\)\)/);
  assert.match(watch, /scene\.readAfterPass\(src\)/);
  assert.match(bridge, /holdForRtt\(it->second\.state, it->second\.requestFrame, now\)\)\s*return true;/);
  assert.match(rp, /c\.claimedDestination = isClaimedDestination\(pixels\);/);
  assert.match(rp, /if \(route == ReadRoute::Rtt\)\s*\{[^}]*return;\s*\}/);
  // The scene encodes a pass's reads once the pass is over, and before the frame's hooks and submit.
  assert.match(scene, /endPass\(\);\s*(?:\/\/[^\n]*\n\s*)+if \(!I\.pendingReads\.empty\(\) && I\.pendingReadsPass != t\.id\)\s*I\.flushReads\(\);/);
  const end = scene.slice(scene.indexOf('void Scene::endFrame()'));
  assert.ok(end.indexOf('I.flushReads();') > 0 && end.indexOf('I.flushReads();') < end.indexOf('runBeforeSubmitHooks('));
  // globalmap.cpp and the render manager are untouched: the default engine is byte-identical.
  const gm = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender', 'globalmap.cpp');
  if (existsSync(gm)) assert.doesNotMatch(readFileSync(gm, 'utf8'), /OMW_WEBGPU|webgpu/i);
});

test('OT3-959: GL formats without alpha sample alpha 1 on WebGPU too (render targets held opaque, uploads forced); WebGL2 untouched', opts, () => {
  const scene = readFileSync(join(DIR, 'wgpu_scene.cpp'), 'utf8');
  const bridge = readFileSync(join(DIR, 'osg', 'osg_wgpu_bridge.cpp'), 'utf8');
  // A render target (or image-less texture) whose GL format has no alpha is created opaque black
  // in a command buffer of its own (textureFor may run with the frame's pass open).
  assert.match(scene, /t\.opaqueAlpha = forcesOpaqueAlpha\(src->internalFormat, f\);\s*if \(t\.opaqueAlpha\)\s*clearOpaque\(t, /);
  const init = scene.slice(scene.indexOf('void clearOpaque('), scene.indexOf('bool uploadLayer('));
  assert.match(init, /for \(std::uint32_t m = 0; m < mips; \+\+m\)\s*for \(std::uint32_t l = 0; l < layers; \+\+l\)/);
  assert.match(init, /ca\.loadOp = WGPULoadOp_Clear;[\s\S]*ca\.clearValue = \{ 0\.0, 0\.0, 0\.0, 1\.0 \};/);
  assert.match(init, /wgpuCommandEncoderFinish\(enc, nullptr\);\s*wgpuQueueSubmit\(omw::wg::queue\(\), 1, &cb\);/);
  // Every pass into it clears alpha to 1, and no pipeline writes its alpha.
  const begin = scene.slice(scene.indexOf('void Scene::beginPass('), scene.indexOf('void Scene::generateMips('));
  assert.match(begin, /I\.passOpaqueAlpha = 0;/);
  assert.match(begin, /if \(tex->opaqueAlpha\)\s*I\.passOpaqueAlpha \|= static_cast<std::uint8_t>\(1u << I\.passColorCount\);/);
  assert.match(begin, /targetClearAlpha\(t\.clearRGBA\[3\], \(I\.passOpaqueAlpha >> i\) & 1u\)/);
  assert.match(scene, /key\.opaqueAlphaTargets = I\.passOpaqueAlpha;/);
  assert.match(scene, /targets\[i\]\.writeMask = targetWriteMask\(s\.writeMask, \(key\.opaqueAlphaTargets >> i\) & 1u\);/);
  const post = scene.slice(scene.indexOf('void Scene::beginPostScenePass('));
  assert.match(post, /I\.passColorCount = static_cast<std::uint8_t>\(n\);\s*I\.passOpaqueAlpha = 0;/);
  // Images: the upload forces alpha 255 after the conversion; the texture's own internal format wins.
  assert.match(scene, /convertToRgba8\(plan\.conversion, d\.data, d\.size, w, h, rgba\.data\(\)\)\)\s*return false;\s*if \(plan\.forceOpaque\)[^\n]*\n\s*forceOpaqueAlpha8\(rgba\.data\(\), /);
  assert.match(bridge, /s\.internalFormat = uploadInternalFormat\(static_cast<std::uint32_t>\(first->getInternalTextureFormat\(\)\),\s*static_cast<std::uint32_t>\(tex->getInternalFormat\(\)\),\s*tex->getInternalFormatMode\(\) == osg::Texture::USE_USER_DEFINED_FORMAT\);/);
  // WebGL2 untouched: the engine still allocates these as GL_RGB, and the fix lives only in
  // wasm-build/webgpu, which only the OMW_WEBGPU=1 bake compiles (the WG12 test pins link-openmw.sh).
  const engine = [
    ['components', 'myguiplatform', 'myguirendermanager.cpp'],
    ['apps', 'openmw', 'mwgui', 'loadingscreen.cpp'],
    ['apps', 'openmw', 'mwgui', 'savegamedialog.cpp'],
    ['apps', 'openmw', 'mwrender', 'precipitationocclusion.cpp'],
  ];
  for (const parts of engine) {
    const p = join(ROOT, 'openmw', ...parts);
    if (existsSync(p)) assert.ok(readFileSync(p, 'utf8').includes('setInternalFormat(GL_RGB);'), `${parts.at(-1)} changed its GL_RGB texture`);
  }
  for (const parts of [['apps', 'openmw', 'mwgui', 'loadingscreen.cpp'], ['apps', 'openmw', 'mwrender', 'precipitationocclusion.cpp']]) {
    const p = join(ROOT, 'openmw', ...parts);
    if (existsSync(p)) assert.doesNotMatch(readFileSync(p, 'utf8'), /OMW_WEBGPU|webgpu/i);
  }
});

test('OT3-248: a depth-stencil render target is sampled through a depth-only view in the depth format, attached with both aspects', opts, () => {
  const scene = readFileSync(join(DIR, 'wgpu_scene.cpp'), 'utf8');
  const create = scene.slice(scene.indexOf('Tex createTexture('), scene.indexOf('void writeLevel('));
  // s988 at 17eabffd: the DepthOnly view kept the texture's Depth24PlusStencil8 format, which
  // WebGPU rejects; the view, its bind groups and the frame's command buffer were invalid.
  assert.match(create, /vd\.aspect = hasStencil\(format\) \? WGPUTextureAspect_DepthOnly : WGPUTextureAspect_All;\s*vd\.format = toWgpu\(sampledViewFormat\(format\)\);\s*t\.view = wgpuTextureCreateView\(t\.texture, &vd\);/);
  // The attachment view (both aspects) names the texture's own format again.
  assert.match(create, /WGPUTextureViewDescriptor av = vd;\s*av\.format = d\.format;[^\n]*\n\s*av\.aspect = WGPUTextureAspect_All;/);
});

const GROUNDCOVER = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender', 'groundcover.cpp');
test('OT3-248: instanced draws (groundcover) step their divisor arrays per instance and read per-draw/constant inputs with stride 0; WebGL2 untouched', opts, () => {
  const scene = readFileSync(join(DIR, 'wgpu_scene.cpp'), 'utf8');
  const bridge = readFileSync(join(DIR, 'osg', 'osg_wgpu_bridge.cpp'), 'utf8');
  // The bridge takes each generic array's divisor from the applied osg::VertexAttribDivisor.
  assert.match(bridge, /getLastAppliedAttribute\(osg::StateAttribute::VERTEX_ATTRIB_DIVISOR, index\)/);
  assert.match(bridge, /d\.streams\.back\(\)\.divisor = attribDivisor\(state, i\);/);
  assert.match(bridge, /fillGeometry\(d, g, dynamic, &state\);/);
  // The scene interleaves those into a per-instance buffer (stepMode instance) ...
  const build = scene.slice(scene.indexOf('bool buildGeometry('), scene.indexOf('WGPURenderPipeline pipelineFor('));
  assert.match(build, /const StreamRate rate = streamRate\(s\.overall, s\.divisor\);/);
  assert.match(build, /fill\(iStreams, iPlans, iOff, L\.instanceStride, L\.instanceCount, PerInstanceBuffer,/);
  const pipe = scene.slice(scene.indexOf('WGPURenderPipeline pipelineFor('), scene.indexOf('void dumpDraw('));
  assert.match(pipe, /WGPUVertexBufferLayout buffers\[VertexBufferCount\] = \{\};/);
  assert.match(pipe, /: b == PerVertexBuffer\s*\? WGPUVertexStepMode_Vertex\s*: WGPUVertexStepMode_Instance;/);
  assert.match(pipe, /d\.vertex\.bufferCount = VertexBufferCount;/);
  // ... and an instanced draw binds per-draw and constant inputs with stride 0 and draws the
  // clamped instance count.
  const draw = scene.slice(scene.indexOf('bool Scene::draw('), scene.indexOf('bool Scene::dispatch('));
  assert.match(draw, /d\.stride = vertexBufferStride\(d\.buffer, d\.stride, instanced\);/);
  assert.match(draw, /I\.passSetVertexBuffer\(PerInstanceBuffer, ibuf, ioff, WGPU_WHOLE_SIZE\);/);
  // (OT3-1029 round 8: a recorded draw keeps the count its record derived this way.)
  assert.match(draw, /(const std::uint32_t )?instances = drawInstanceCount\(p\.instances, usesInstance, layout\.instanceCount\);/);
  // (OT3-1020: from the geometry's first index/vertex, 0 in buffers of its own; instanced geometry stays out of the arena.)
  assert.match(draw, /I\.passDrawIndexed\(ib->count, instances, ib->firstIndex, baseVertex, 0\);/);
  assert.match(draw, /I\.passDraw\(p\.count, instances, p\.first \+ static_cast<std::uint32_t>\(baseVertex\), 0\);/);
  assert.doesNotMatch(draw, /std::max\(1u, p\.instances\)/);
  // What the mirror assumes of the engine, which stays renderer-independent.
  if (existsSync(GROUNDCOVER)) {
    const gc = readFileSync(GROUNDCOVER, 'utf8');
    assert.match(gc, /new osg::VertexAttribDivisor\(6, 1\)/);
    assert.match(gc, /new osg::VertexAttribDivisor\(7, 1\)/);
    assert.match(gc, /setNumInstances\(static_cast<int>\(mInstances\.size\(\)\)\)/);
    assert.match(gc, /setVertexAttribArray\(6, transforms\.get\(\), osg::Array::BIND_PER_VERTEX\)/);
    assert.doesNotMatch(gc, /OMW_WEBGPU|webgpu/i);
  }
});

const RIG = join(ROOT, 'openmw', 'components', 'sceneutil', 'riggeometry.cpp');
const MORPH = join(ROOT, 'openmw', 'components', 'sceneutil', 'morphgeometry.cpp');
test('OT3-248: skinned and morphed meshes are recorded as their per-frame output geometry, re-uploaded when its arrays are dirtied', existsSync(RIG) && existsSync(MORPH) ? opts : { skip: 'openmw/ is not present' }, () => {
  const bridge = readFileSync(join(DIR, 'osg', 'osg_wgpu_bridge.cpp'), 'utf8');
  // The cull visitor never applies a RigGeometry/MorphGeometry itself: no branch for them (the
  // old one never ran), the output is an ordinary osg::Geometry.
  assert.doesNotMatch(bridge, /dynamic_cast<const SceneUtil::(Rig|Morph)Geometry\*>\(drawable\)/);
  assert.match(bridge, /if \(const auto\* g = dynamic_cast<const osg::Geometry\*>\(drawable\)\)\s*\{\s*(if \()?recordGeometry\(state, \*g, false\)/);
  // A rewritten array changes the geometry version, so the cached buffer is re-written.
  assert.match(bridge, /version = version \* 1000003ull \+ reinterpret_cast<std::uintptr_t>\(a\) \+ a->getModifiedCount\(\);/);
  // What that relies on in the engine: cull() applies the output geometry and dirties its arrays.
  const rig = readFileSync(RIG, 'utf8');
  const rigCull = rig.slice(rig.indexOf('void RigGeometry::cull('), rig.indexOf('void RigGeometry::updateBounds('));
  assert.match(rigCull, /positionDst->dirty\(\);/);
  assert.match(rigCull, /normalDst->dirty\(\);/);
  assert.match(rigCull, /nv->pushOntoNodePath\(&geom\);\s*nv->apply\(geom\);/);
  const morph = readFileSync(MORPH, 'utf8');
  const morphCull = morph.slice(morph.indexOf('void MorphGeometry::cull('));
  assert.match(morphCull, /positionDst->dirty\(\);/);
  assert.match(morphCull, /nv->apply\(geom\);/);
  assert.doesNotMatch(rig + morph, /OMW_WEBGPU/);
});

const S988 = join(ROOT, 'wasm-build', 'mp-scenarios', 's988-vista.mjs');
test('OT3-248: s988 fails a WebGPU vista on a WebGPU validation error and reads the warm-up probes the engine exports', existsSync(S988) ? opts : { skip: 'scenarios not present' }, () => {
  const s988 = readFileSync(S988, 'utf8');
  const scene = readFileSync(join(DIR, 'wgpu_scene.cpp'), 'utf8');
  const device = readFileSync(join(DIR, 'omw_webgpu.cpp'), 'utf8');
  // The line it looks for is the one the device's error callback prints.
  assert.match(device, /std::printf\("\[gpu\] error type=%d: %s\\n"/);
  assert.match(s988, /\.filter\(\(l\) => \/\\\[gpu\\\] error type=\/\.test\(l\)\)/);
  assert.match(s988, /assert\.equal\(gpu\.length, 0, `\$\{tier\}: WebGPU reported a validation error while drawing the vista`\);/);
  assert.match(s988, /const onWebGpu = c\.renderer\?\.chosen === 'webgpu';/);
  // Every probe it calls is exported (EMSCRIPTEN_KEEPALIVE) under that name.
  for (const fn of ['omw_wgpu_mark_warm', 'omw_wgpu_last_draws', 'omw_wgpu_pipelines_after_warmup']) {
    assert.match(scene, new RegExp(`EMSCRIPTEN_KEEPALIVE (void|double) ${fn}\\(\\)`));
    assert.ok(s988.includes(`_${fn}`), `s988 does not call _${fn}`);
  }
});

test('OT3-967: a full uniform or vertex ring chains another buffer mid-frame instead of skipping draws, consolidated at the next frame start; WebGL2 untouched', opts, () => {
  const scene = readFileSync(join(DIR, 'wgpu_scene.cpp'), 'utf8');
  const logic = readFileSync(join(DIR, 'scene_logic.hpp'), 'utf8');
  // 17eabffd s988 frame 28: draws=421 skipped=836 -- the 1 MiB uniform ring refused every block
  // past its end ("ring full this frame; it grows next frame").
  assert.doesNotMatch(scene, /ring full this frame/);
  assert.match(logic, /std::optional<RingSlice> alloc\(std::uint64_t size\);/);
  assert.match(logic, /RingAllocator\(std::uint64_t capacity, std::uint32_t alignment, std::uint64_t maxChunk, std::uint64_t maxTotal\);/);
  // Every dynamic offset stays 256-aligned (minUniformBufferOffsetAlignment), and the ring starts
  // at the 4 MiB a retail exterior needed.
  assert.match(scene, /GpuRing uniformRing\{ RingAllocator\(4u << 20, 256, /);
  // Uniform blocks: the slice's own chunk buffer is bound (and keys the bind group), its offset is
  // the dynamic offset.
  const bind = scene.slice(scene.indexOf('bool bindResources('), scene.indexOf('// ---- indices'));
  assert.match(bind, /const std::optional<RingSlice> off = ringAlloc\(uniformRing, b\.size\);/);
  // (OT3-983: or the slice this block already wrote this frame with the same bytes)
  assert.match(bind, /chunk = off->chunk;\s*offset = off->offset;/);
  assert.match(bind, /WGPUBuffer ringBuffer = uniformRing\.buffers\[chunk\];/);
  assert.match(bind, /std::memcpy\(uniformRing\.mirrors\[off->chunk\]\.data\(\) \+ off->offset, block, b\.size\);/);
  assert.match(bind, /dynamicOffsets\.push_back\(static_cast<std::uint32_t>\(offset\)\);/);
  assert.match(bind, /key\.push_back\(reinterpret_cast<std::uintptr_t>\(ringBuffer\)\);/);
  // (OT3-1025: the entry is built from the key, only for a new bind group: groupEntries.)
  assert.match(scene, /e\.buffer = reinterpret_cast<WGPUBuffer>\(key\[k\+\+\]\);/);
  // Streamed vertices: each block from its own chunk.
  const draw = scene.slice(scene.indexOf('bool Scene::draw('), scene.indexOf('bool Scene::dispatch('));
  for (const [o, b] of [['o1', 'vbuf'], ['o2', 'dbuf'], ['o3', 'ibuf']]) {
    assert.match(draw, new RegExp(`const auto ${o} = I\\.ringAlloc\\(I\\.vertexRing, `));
    assert.match(draw, new RegExp(`${b} = I\\.vertexRing\\.buffers\\[${o}->chunk\\];`));
  }
  // A chained chunk gets its buffer right after the alloc that added it; the frame start replaces a
  // chain by its consolidated buffer and drops the bind groups that named the old ones; the frame
  // end writes every chunk the frame used.
  const ring = scene.slice(scene.indexOf('void syncRing('), scene.indexOf('void ensureRings('));
  assert.match(ring, /while \(r\.buffers\.size\(\) < r\.alloc\.chunkCount\(\)\)/);
  assert.match(ring, /if \(r\.alloc\.beginFrame\(\) && !r\.buffers\.empty\(\)\)[\s\S]*?wgpuBufferRelease\(b\);[\s\S]*?if \(bindGroupsNameIt\)\s*dropBindGroups\(\);/);
  assert.match(ring, /if \(s\)\s*syncRing\(r\);/);
  assert.match(ring, /writeBuffer\(r\.buffers\[i\], 0, r\.mirrors\[i\]\.data\(\), alignUp64\(used, 4\)\);/);
  assert.match(scene, /beginRingFrame\(uniformRing, true\);\s*beginRingFrame\(vertexRing, false\);/);
  assert.match(scene, /I\.uploadRing\(I\.uniformRing\);\s*I\.uploadRing\(I\.vertexRing\);/);
  // WebGL2 untouched: the rings exist only in wasm-build/webgpu, which only the OMW_WEBGPU=1 bake
  // compiles.
  const link = readFileSync(join(ROOT, 'wasm-build', 'link-openmw.sh'), 'utf8');
  assert.match(link, /if \[ "\$\{OMW_WEBGPU:-0\}" = 1 \]; then[\s\S]*?for src in "\$ROOT"\/wasm-build\/webgpu\/\*\.cpp; do/);
  const bridge = readFileSync(join(DIR, 'osg', 'osg_wgpu_bridge.cpp'), 'utf8');
  assert.doesNotMatch(bridge, /RingAllocator|RingSlice/);
});

test('OT3-982: render-to-texture passes clear as OSG clears their stage (the inherited fog colour), and the frame line names what went without a value', opts, () => {
  const bridge = readFileSync(join(DIR, 'osg', 'osg_wgpu_bridge.cpp'), 'utf8');
  const scene = readFileSync(join(DIR, 'wgpu_scene.cpp'), 'utf8');
  const hpp = readFileSync(join(DIR, 'wgpu_scene.hpp'), 'utf8');
  // The clear of a pass is the stage's (resolveStageClear over RenderInfo's camera stack, the
  // CullSettings inheritance bits), not the camera's own never-set colour: the sky RTT and the
  // water RTTs cleared black and the sky blend drew the far land black.
  const target = bridge.slice(bridge.indexOf('StageClear stageClearOf('), bridge.indexOf('// ---- uniforms'));
  assert.match(target, /s\.inheritColor = \(inherit & osg::CullSettings::CLEAR_COLOR\) != 0;/);
  assert.match(target, /s\.inheritMask = \(inherit & osg::CullSettings::CLEAR_MASK\) != 0;/);
  assert.match(target, /getCameraStack\(\)/);
  assert.match(target, /return resolveStageClear\(stack\);/);
  assert.match(target, /const StageClear clear = stageClearOf\(cam, info\);/);
  assert.doesNotMatch(target, /cam->getClearColor\(\);\s*t\.clearRGBA/, 'the pass never reads the camera colour directly');
  assert.match(bridge, /const PassTarget t = targetFor\(cam, state, &info\);/);
  assert.match(bridge, /scene\.beginPostScenePass\(targetFor\(master, state, &info\), cfg\);/);
  // Every render-to-texture camera says once what it got and drew.
  assert.match(bridge, /"\[gpu\] rtt pass '%s' %s: %u draws\\n"/);
  assert.match(bridge, /openRttReport\(cam, t\);/);
  // A name without a value is classified by the GL program (no location = unused there; never
  // applied = GL's default; else a real miss) and the counters count only real misses.
  assert.match(hpp, /virtual GlBinding glBinding\(std::string_view name\) const/);
  assert.match(bridge, /GlBinding glBinding\(std::string_view name\) const override/);
  assert.match(bridge, /if \(location < 0\)\s*return GlBinding::Inactive;/);
  // Classified once (per module uniform / per texture key, OT3-983's first-miss path), counted
  // per draw by name id only; names are looked up when the line is printed.
  assert.match(scene, /const MissKind kind = classifyMiss\(inputs\.glBinding\(u\.name\)\);/);
  assert.match(scene, /noteMiss\(false, static_cast<MissKind>\(seen - 1\), id\);/);
  assert.match(scene, /noteMiss\(true, kind, id\);/);
  assert.match(scene, /void noteMiss\(bool texture, MissKind kind, std::uint32_t id\)/);
  assert.match(scene, /I\.missCounts\.tally\(\[&\]\(std::uint32_t id\) -> const std::string& \{ return I\.names\.name\(id\); \}\)\.line\(8\)/);
  assert.match(scene, /I\.clearMisses\(\);/);
  assert.doesNotMatch(scene, /\+\+stats\.missing(Uniforms|Textures)/, 'only noteMiss counts misses');
  assert.match(scene, /glDefaultUniforms=%llu unusedUniforms=%llu "\s*"glDefaultTextures=%llu unusedTextures=%llu\\n"/);
  assert.match(scene, /"\[gpu\] frame %llu by name: %s\\n"/);
  assert.match(scene, /I\.last\.missingUniforms \|\| I\.last\.missingTextures/, 'printed once a second while real misses last');
  // A texture replaced mid-frame is destroyed after the submit, not under this frame's commands.
  assert.match(scene, /if \(frameOpen\)\s*texGraveyard\.push_back\(t\.texture\);/);
  assert.match(scene, /I\.destroyShadowGraveyard\(\);[^\n]*\n\s*I\.destroyTexGraveyard\(\);/);
  // OSG still gives a nested camera the previous stage's clear colour when it never set one, and
  // the cameras it matters for still never set one (the premise of the fix).
  const cv = join(ROOT, 'deps', 'src', 'osg', 'src', 'osgUtil', 'CullVisitor.cpp');
  if (existsSync(cv)) {
    assert.match(readFileSync(cv, 'utf8'), /rtts->setClearColor\(\(camera\.getInheritanceMask\(\) & CLEAR_COLOR\) \? previous_stage->getClearColor\(\) : camera\.getClearColor\(\)\);/);
  }
  const mw = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender');
  if (existsSync(join(mw, 'sky.cpp'))) {
    for (const f of ['sky.cpp', 'water.cpp']) assert.doesNotMatch(readFileSync(join(mw, f), 'utf8'), /setClearColor/, `${f}: its RTT inherits the fog colour`);
    assert.match(readFileSync(join(ROOT, 'openmw', 'components', 'sceneutil', 'rtt.cpp'), 'utf8'), /camera->setClearMask\(GL_DEPTH_BUFFER_BIT \| GL_COLOR_BUFFER_BIT \| GL_STENCIL_BUFFER_BIT\);/);
  }
});
