// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1792: the WebGPU loading-screen pipeline prewarm (follow-up to OT3-1789, plan OT3-1649).
// Pipelines made in a session are recorded per engine version; the next boot creates them with
// createRenderPipelineAsync before the first visible frame, and the loading screen waits for them at
// most 3 s. The key decode, the list format and the in-flight / hold rules are host-tested in
// wasm-build/webgpu/test/scene_logic_test.cpp; these guards read the device and engine source.
// Skips when wasm-build/ or openmw/ is absent (the server image).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const SCENE = join(ROOT, 'wasm-build', 'webgpu', 'wgpu_scene.cpp');
const LOGIC = join(ROOT, 'wasm-build', 'webgpu', 'scene_logic.hpp');
const LOADING = join(ROOT, 'openmw', 'apps', 'openmw', 'mwgui', 'loadingscreen.cpp');
const WM = join(ROOT, 'openmw', 'apps', 'openmw', 'mwgui', 'windowmanagerimp.cpp');
const opts = [SCENE, LOGIC, LOADING, WM].every(existsSync) ? {} : { skip: 'wasm-build/ or openmw/ is not here' };
const read = (p: string) => readFileSync(p, 'utf8');

function body(src: string, signature: string): string {
  const at = src.indexOf(signature);
  assert.ok(at >= 0, `missing: ${signature}`);
  const open = src.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(open, i + 1);
  }
  return src.slice(open);
}

test('OT3-1792: the prewarm starts each frame and builds the same descriptor as pipelineFor, async only', opts, () => {
  const s = read(SCENE);
  assert.match(body(s, 'bool Scene::beginFrame'), /prewarmTick\(\)/);
  assert.match(body(s, 'void Scene::endFrame()'), /prewarmSave\(/);
  const tick = body(s, 'void prewarmTick()');
  assert.match(tick, /parsePrewarmList\(/);
  assert.match(tick, /decodePipelineKey\(/);
  assert.match(tick, /withDescriptor\(/);
  assert.match(tick, /startAsync\([^;]*true\)/);
  assert.doesNotMatch(tick, /wgpuDeviceCreateRenderPipeline\(/, 'the prewarm never compiles on the main thread');
  assert.match(tick, /toStart\(\)/, 'bounded in flight');
  // one descriptor builder: pipelineFor and the prewarm cannot drift apart
  assert.match(body(s, 'WGPURenderPipeline pipelineFor('), /withDescriptor\(/);
  assert.equal((s.match(/WGPURenderPipelineDescriptor d = \{\};/g) ?? []).length, 1);
});

test('OT3-1792: made pipelines are recorded per engine version, prewarm results land in the same map', opts, () => {
  const s = read(SCENE);
  assert.match(body(s, 'WGPURenderPipeline pipelineFor('), /recordPipeline\(/);
  const cb = body(s, 'static void onPipelineAsync(');
  assert.match(cb, /prewarmState\(\)\.onDone\(/);
  assert.match(cb, /I\.pipelines\[pend->hash\]/);
  assert.match(body(s, 'void prewarmSave('), /localStorage\.setItem\("omw\.wgpu\.prewarm\/" \+ v/);
  assert.match(body(s, 'void prewarmTick()'), /localStorage\.getItem\("omw\.wgpu\.prewarm\/" \+ v\)/);
  assert.match(s, /EMSCRIPTEN_KEEPALIVE double omw_wgpu_prewarm\(int which\)/, 'harness probe');
  assert.match(s, /EMSCRIPTEN_KEEPALIVE int omw_wgpu_prewarm_hold\(double heldMs\)/);
});

test('OT3-1792: the loading screen holds for the prewarm, capped, and is released every frame', opts, () => {
  assert.match(read(LOGIC), /kPrewarmHoldMs = 3000\.0/);
  assert.match(read(LOGIC), /kPrewarmInFlight = 8/);
  const l = read(LOADING);
  assert.match(l, /extern "C" int omw_wgpu_prewarm_hold\(double heldMs\) __attribute__\(\(weak\)\);/);
  const off = body(l, 'void LoadingScreen::loadingOff()');
  assert.match(off, /omw_wgpu_prewarm_hold && omw_wgpu_prewarm_hold\(0\.0\)/);
  assert.match(off, /finishLoadingOff\(\)/);
  assert.match(body(l, 'void LoadingScreen::updatePrewarmHold()'), /mTimer\.time_m\(\) - mPrewarmHoldStart/);
  assert.match(body(l, 'void LoadingScreen::loadingOn()'), /if \(mPrewarmHold\)\s*finishLoadingOff\(\);/);
  assert.match(body(read(WM), 'void WindowManager::update(float frameDuration)'), /mLoadingScreen->updatePrewarmHold\(\)/);
});
