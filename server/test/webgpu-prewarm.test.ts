// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1792: the WebGPU loading-screen pipeline prewarm (follow-up to OT3-1789, plan OT3-1649).
// Pipelines drawn with in a session are recorded per WGSL content (OT3-1836); the next boot creates them with
// createRenderPipelineAsync before the first visible frame, and the loading screen waits for them at
// most 3 s. The key decode, the list format and the in-flight / hold rules are host-tested in
// wasm-build/webgpu/test/scene_logic_test.cpp; these guards read the device and engine source.
// Skips when wasm-build/ or openmw/ is absent (the server image).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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
  assert.match(tick, /prewarmKept\.load\(raw \? raw : ""\)/);
  assert.match(tick, /prewarmList = prewarmKept\.entries\(\)/);
  assert.match(tick, /decodePipelineKey\(/);
  assert.match(tick, /withDescriptor\(/);
  assert.match(tick, /startAsync\([^;]*true\)/);
  assert.doesNotMatch(tick, /wgpuDeviceCreateRenderPipeline\(/, 'the prewarm never compiles on the main thread');
  assert.match(tick, /toStart\(/, 'bounded in flight');
  // one descriptor builder: pipelineFor and the prewarm cannot drift apart
  assert.match(body(s, 'WGPURenderPipeline pipelineFor('), /withDescriptor\(/);
  assert.equal((s.match(/WGPURenderPipelineDescriptor d = \{\};/g) ?? []).length, 1);
});

test('OT3-1792: the pipelines drawn with are recorded, prewarm results land in the same map', opts, () => {
  const s = read(SCENE);
  assert.match(body(s, 'WGPURenderPipeline pipelineFor('), /recordPipeline\(/);
  const cb = body(s, 'static void onPipelineAsync(');
  assert.match(cb, /prewarmState\(\)\.onDone\(/);
  assert.match(cb, /I\.pipelines\[pend->hash\]/);
  assert.match(s, /EMSCRIPTEN_KEEPALIVE double omw_wgpu_prewarm\(int which\)/, 'harness probe');
  assert.match(s, /EMSCRIPTEN_KEEPALIVE int omw_wgpu_prewarm_hold\(double heldMs\)/);
});

// OT3-1836: the list was kept under the engine version (every bake, C++ only ones too, began cold and left the
// old list behind for good), froze at 192 entries, and one failed prewarm hid its draws for the whole session.
test('OT3-1836: the list is kept under the WGSL content hash and the lists of other shaders are removed', opts, () => {
  const s = read(SCENE), tick = body(s, 'void prewarmTick()'), save = body(s, 'void prewarmSave(');
  assert.match(tick, /readFile\(wgslRoot \+ "\/content\.hash", stamp\)/);
  assert.match(tick, /prewarmKey = prewarmStorageKey\(stamp, /);
  assert.match(tick, /localStorage\.getItem\(UTF8ToString\(\$0\)\)[\s\S]*?\}, prewarmKey\.c_str\(\)\)/);
  assert.match(save, /localStorage\.setItem\(mine, UTF8ToString\(\$2\)\)/);
  // run the page side of the save on a fake localStorage
  const js = /EM_ASM\(\{([\s\S]*)\}, prewarmKey/.exec(save)?.[1];
  assert.ok(js);
  const kept = new Map([['omw.wgpu.prewarm/old1', 'a'], ['opentes3.renderer', 'webgpu'], ['omw.wgpu.prewarm/2-aa', 'mine before'], ['omw.wgpu.prewarm/old2', 'b']]);
  const ls = { get length() { return kept.size; }, key: (i: number) => [...kept.keys()][i] ?? null, removeItem: (k: string) => kept.delete(k), setItem: (k: string, v: string) => kept.set(k, v) };
  new Function('localStorage', 'UTF8ToString', '$0', '$1', '$2', js)(ls, (x: string) => x, 'omw.wgpu.prewarm/2-aa', 'omw.wgpu.prewarm/', 'new');
  assert.deepEqual([...kept].sort(), [['omw.wgpu.prewarm/2-aa', 'new'], ['opentes3.renderer', 'webgpu']]);
});

test('OT3-1836: one in-flight limit with the draws first, and a failed prewarm never hides a draw', opts, () => {
  const s = read(SCENE);
  assert.match(body(s, 'void prewarmTick()'), /st\.toStart\(pipelineStats\.asyncPending, fallbackSet >= 0\)/);
  const cb = body(s, 'static void onPipelineAsync(');
  assert.match(cb, /if \(!ok\)\s*\{[^}]*?bucket\.erase\([\s\S]*?prewarmKept\.drop\(pend->key\)[\s\S]*?return;/);
  // a prewarmed pipeline counts as used only when something is drawn with it, else nothing ever ages out
  assert.match(body(s, 'WGPURenderPipeline pipelineFor('), /if \(!slot\.noted\)[^}]*recordPipeline\(/);
});

test('OT3-1836: the bake stamps the content of every module, templates too', { skip: opts.skip }, async () => {
  const { contentHash } = await import(join(ROOT, 'wasm-build', 'webgpu', 'wgsl-bake.mjs'));
  const dir = mkdtempSync(join(tmpdir(), 'omw-wgsl-hash-'));
  try {
    const a = join(dir, 'a'), t = join(dir, 't');
    mkdirSync(a); mkdirSync(t);
    writeFileSync(join(a, '1.frag.wgsl'), 'x'); writeFileSync(join(a, 'manifest.json'), '1'); writeFileSync(join(t, 'r.wgsl'), 'y');
    const h = contentHash([a, t]);
    assert.match(h, /^[0-9a-f]{16}$/);
    writeFileSync(join(a, 'manifest.json'), '2'); // not a module
    assert.equal(contentHash([a, t]), h);
    writeFileSync(join(t, 'r.wgsl'), 'z');
    assert.notEqual(contentHash([a, t]), h);
    writeFileSync(join(t, 'r.wgsl'), 'y'); writeFileSync(join(a, '1.frag.wgsl.reflect'), '');
    assert.notEqual(contentHash([a, t]), h);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  assert.match(read(join(ROOT, 'wasm-build', 'webgpu', 'wgsl-bake.mjs')), /writeFileSync\(join\(outDir, 'content\.hash'\)/);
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
