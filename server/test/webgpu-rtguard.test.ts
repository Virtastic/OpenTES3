// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1821 / OT3-1822: the WebGPU bridge asks the device what it can hold, and every render-target
// creation reports a failure instead of leaving an invalid texture behind. The pure parts run in
// wasm-build/webgpu/test/wg_arena_test.cpp and wg_rtguard_test.cpp (webgpu-logic.test.ts) and in
// rtoom.test.ts; this file pins the calls between them, which only an OMW_WEBGPU=1 bake compiles.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(import.meta.dirname, '..', '..', 'wasm-build', 'webgpu');
const opts = existsSync(DIR) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const read = (f: string) => readFileSync(join(DIR, f), 'utf8');

test('OT3-1821 the geometry arenas are capped by the device, not by a constant', opts, () => {
  const scene = read('wgpu_scene.cpp'), device = read('omw_webgpu.cpp');
  srcMatch(device, /wgpuDeviceGetLimits\(device, &\w+\)/);
  srcMatch(scene, /arena::arenaCap\(omw::wg::maxBufferSize\(\)\)/);
  // set before the first allocation: where the arena mode is read, for all three arenas
  const at = scene.indexOf('arena::arenaCap(');
  const block = scene.slice(scene.lastIndexOf('if (I.arenaMode < 0)', at), at + 200);
  srcMatch(block, /\{ &I\.vertexArena, &I\.index16Arena, &I\.index32Arena \}/);
});

// OT3-1822 (W5) ------------------------------------------------------------------------------------
const ROOT = join(DIR, '..', '..');
const src = (f: string) => readFileSync(join(ROOT, f), 'utf8');
const between = (s: string, from: string, to: string) => {
  const a = s.indexOf(from), b = s.indexOf(to, a + from.length);
  assert.ok(a >= 0 && b > a, `${from} ... ${to}`);
  return s.slice(a, b);
};

test('OT3-1822 no render target is made outside the error scopes', opts, () => {
  for (const f of ['wgpu_scene.cpp', 'wg_post.cpp', 'wg_shadows.cpp'])
    assert.equal(read(f).split('wgpuDeviceCreateTexture(').length - 1, 0, f + ': rtguard::createTarget makes them');
  const g = read('wg_rtguard.cpp');
  // validation outside, out-of-memory inside: both answers belong to the one creation
  srcMatch(between(g, 'void pushCreation()', '\n        }'), /ErrorFilter_Validation\);[\s\S]*ErrorFilter_OutOfMemory\);/);
  assert.equal(between(g, 'void popCreation(', '\n        }').split('pop(onCreation, raw);').length - 1, 2);
  // never blocks: no ASYNCIFY in the engine
  srcMatch(g, /cb\.mode = WGPUCallbackMode_AllowSpontaneous;/);
  assert.ok(!/WaitAny|ProcessEvents/.test(g));
});

test('OT3-1822 the frame scope covers every use of a texture that may be poisoned', opts, () => {
  const scene = read('wgpu_scene.cpp');
  const begin = between(scene, 'bool Scene::beginFrame(', 'void Scene::endFrame()');
  const order = ['rtguard::halted()', 'acquireSurfaceTexture(', 'rtguard::frameOpened()', 'wgpuTextureCreateView(I.surfaceTexture', 'wgpuDeviceCreateCommandEncoder('];
  order.reduce((at, s) => { const i = begin.indexOf(s); assert.ok(i > at, s); return i; }, -1);
  srcMatch(between(scene, 'void Scene::endFrame()', 'void Scene::beginPass('), /wgpuQueueSubmit\([^;]*;\s*omw::wg::rtguard::frameSubmitted\(\)/);
  const bringUp = read('omw_webgpu.cpp');
  const acquire = between(bringUp, 'bool currentTexture(', 'void drawFrame()');
  const inner = ['rtguard::beginSurface()', 'configure(w, h)', 'wgpuSurfaceGetCurrentTexture(', 'rtguard::endSurface(', 'st.status !='];
  inner.reduce((at, s) => { const k = acquire.indexOf(s); assert.ok(k > at, s); return k; }, -1);
  // The bring-up configures the canvas before the scene draws, so the scene's first texture is not a
  // resize: it is guarded all the same, or a canvas too big for the GPU at boot fails unseen.
  srcMatch(bringUp, /int guardedAcquires = 2;/);
  // One way to the canvas: the loading screen's frames fail like the scene's, 60 times a second, and
  // used to reach the 30 errors that mean WebGL2 before the scene had drawn at all.
  assert.equal(bringUp.split('wgpuSurfaceGetCurrentTexture(').length - 1, 1);
  const loading = between(bringUp, 'void drawFrame()', '\n    }\n');
  const steps = ['surfaceHeldUntil', 'currentTexture(w, h, st)', 'rtguard::frameOpened()', 'wgpuTextureCreateView(st.texture', 'wgpuQueueSubmit(', 'rtguard::frameSubmitted()'];
  steps.reduce((at, s) => { const k = loading.indexOf(s); assert.ok(k > at, s); return k; }, -1);
  srcMatch(between(bringUp, 'bool acquireSurfaceTexture(', 'void runBeforeSubmitHooks('), /currentTexture\(w, h, st\)/);
  // The hold does not wait for a scene to be there.
  srcMatch(read('wg_rtguard.cpp'), /c\.target == Target::Surface\)\s*omw::wg::holdSurface\(\);/);
});

test('OT3-1822 the page and the engine mean the same targets and the same steps', { skip: existsSync(DIR) && existsSync(join(ROOT, 'play/index.html')) ? false : 'play/ or wasm-build/ absent' }, () => {
  const page = src('play/index.html'), guard = read('wg_rtguard.hpp');
  const names = [...between(guard, 'targetName(Target t)', 'kGuardMinBytes').matchAll(/return "(\w+)";/g)].map((m) => m[1]!).filter((n) => n !== 'None');
  assert.equal(names.length, 9);
  for (const n of ['Shadow', 'Water']) { assert.ok(names.includes(n)); srcMatch(page, new RegExp(`\\n   ${n}: \\[`)); }
  assert.equal(names.filter((n) => /^Post|^OpaqueDepth$|^Surface$/.test(n)).length, 5, 'the post family');
  srcMatch(guard, /Caps\{ \(mask & \(1 << 1\)\) != 0, \(mask & \(1 << 2\)\) != 0, \(mask & \(1 << 9\)\) != 0 \}/);
  srcMatch(page, /OMW_RT_WHAT = \['', 'MSAA off', 'shadow maps halved', '', 'render scale x0\.75',\s*'water textures halved', 'SSAO and god rays off', 'render scale x0\.5', 'HDR off', 'shadows off'/);
});

test('OT3-1822 a step down never becomes the player\'s saved setting', { skip: existsSync(join(ROOT, 'openmw/apps/openmw/engine.cpp')) ? false : 'openmw/ is not part of the server image' }, () => {
  const fn = between(src('openmw/apps/openmw/engine.cpp'), 'void omw_set_rt_caps(', '\n}');
  assert.ok(!/Settings::/.test(fn), 'omw_set_rt_caps writes no setting');
  const pp = src('openmw/apps/openmw/mwrender/postprocessor.cpp');
  assert.equal(pp.split('mInternalRenderScale * WebRtCaps::sSceneScale').length - 1, 2, 'both sides of the scene');
  assert.ok(!/Settings::/.test(between(pp, 'void PostProcessor::dropScreenEffects()', '\n    }')));
  srcMatch(src('openmw/apps/openmw/mwrender/water.cpp'), /WebRtCaps::waterTextureSize\(Settings::water\(\)\.mRttSize\)/);
  const rm = src('openmw/apps/openmw/mwrender/renderingmanager.cpp');
  srcMatch(between(rm, 'RenderingManager::~RenderingManager()', '\n    }'), /WebRtCaps::sApply = nullptr;/);
});
