// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-251..254 (WG9-WG12): the pure logic of the WebGPU helpers (wasm-build/webgpu/wg_*.hpp) is
// plain C++17 without webgpu.h, so every wasm-build/webgpu/test/*_test.cpp is compiled with the
// host c++ and run here. The WebGPU glue (wg_*.cpp) is checked only by an OMW_WEBGPU=1 bake.
// Skips when wasm-build/ is absent (the server image) or no host compiler is installed.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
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

for (const file of files) {
  test(`wasm-build/webgpu/test/${file} compiles and passes on the host`, opts, () => {
    const out = tmpDir('omw-wg-');
    try {
      const exe = join(out, file.replace(/\.cpp$/, ''));
      const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-o', exe, join(TESTS, file)], { encoding: 'utf8' });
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
  ];
  for (const line of both) assert.ok(src.includes(line), `mwshadowtechnique.cpp lost: ${line}`);
  assert.match(hpp, /ratio \* ciLog \+ \(1\.0 - ratio\) \* ciUniform \+ bias/);
  assert.match(hpp, /if \(std::abs\(dot\(lightDir, worldUp\)\) > 0\.99\)/);
  assert.match(hpp, /return std::pow\(2\.0, std::ceil\(std::log2\(half\)\)\);/);
  assert.match(hpp, /mapRes = 1024\.0;/);
  assert.match(hpp, /std::floor\(c \/ texel\) \* texel/);
  assert.match(hpp, /case GL_DEPTH_COMPONENT24:/);
  // The stabilisation stays renderer-independent: no WebGPU guard around it in the engine.
  assert.doesNotMatch(src, /OMW_WEBGPU/);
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
  assert.match(bridge, /isReadbackCallback\(\*mOriginal\)\)\s*\{\s*mOriginal->drawImplementation\(info, drawable\);/);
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
