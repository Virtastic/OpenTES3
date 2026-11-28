// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-983: the CPU cost of the WebGPU recording. On the Arc A750 an exterior WebGPU frame cost 3-7x
// the WebGL2 one (s992 on 833e1eaf: balmora-port p50 194 ms vs 26 ms at 2785 draws, ~60 us of CPU
// per draw, the engine's own frame time tracking it). The host logic is tested by
// wasm-build/webgpu/test/wg_perf_test.cpp (webgpu-logic.test.ts compiles it); the device code
// (wgpu_scene.cpp) and the OSG bridge only build in an OMW_WEBGPU=1 bake, so these guards read
// their source: what each fix removed must not come back.
// Skips when wasm-build/ is absent (the server image).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'webgpu');
const opts = existsSync(join(DIR, 'wgpu_scene.cpp')) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const read = (p: string) => readFileSync(join(DIR, p), 'utf8');

/** The body of a C++ function from its signature line to the brace closing it. */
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

test('OT3-983: the scene publishes a per-frame breakdown ("[gpu] perf", globalThis.__omwWgpuPerf) every 5 s', opts, () => {
  const scene = read('wgpu_scene.cpp');
  assert.match(scene, /#include "wg_perf\.hpp"/);
  assert.match(scene, /omw::wg::perf::PerfWindow perfWindow\{ 5000\.0 \};/);
  const end = body(scene, 'void Scene::endFrame()');
  assert.match(end, /I\.perfWindow\.add\(I\.perf\);/);
  assert.match(end, /w\.line\(I\.frameNumber, now\)/);
  assert.match(end, /globalThis\.__omwWgpuPerf = \(\{ frame: \$0/);
  const begin = body(scene, 'bool Scene::beginFrame(std::uint64_t frameNumber)');
  assert.match(begin, /I\.perf = omw::wg::perf::FramePerf\(\);/);
  assert.match(begin, /\+\+I\.frameSerial;/);
  // What it counts: the recording's time, creations, uploads, uniform asks, encoder calls.
  const draw = body(scene, 'bool Scene::draw(const DrawSource& draw)');
  assert.match(draw, /DrawTimer[\s\S]*I\.perf\.drawMs/);
  assert.match(draw, /\+\+I\.perf\.draws;/);
  assert.match(scene, /pipelineStats\.onCreate\(\);\s*\+\+perf\.pipelinesCreated;/);
  assert.match(scene, /bg = wgpuDeviceCreateBindGroup\(omw::wg::device\(\), &d\);\s*\+\+perf\.bindGroupsCreated;/);
  assert.match(body(scene, 'void writeBuffer(WGPUBuffer b'), /\+\+perf\.writeBuffers;/);
  // The format the harness logs carry (wg_perf_test.cpp checks the exact text).
  assert.match(read('wg_perf.hpp'), /"\[gpu\] perf frame %llu \(%llu frames, %\.1f s\): per frame draws=/);
});

test('OT3-983: s989 reads the breakdown per WebGPU spot and logs it (renderer-ab.mjs wgpuPerfLine)', opts, async () => {
  const s = readFileSync(join(ROOT, 'wasm-build', 'mp-scenarios', 's989-renderer-ab.mjs'), 'utf8');
  assert.match(s, /globalThis\.__omwWgpuPerf/);
  assert.match(s, /wgpu perf \$\{wgpuPerfLine\(wgpuPerf\)\}/);
  const { wgpuPerfLine } = await import(join(ROOT, 'wasm-build', 'renderer-ab.mjs'));
  const line = wgpuPerfLine({ draws: 2785, drawMs: 40.123, frameMs: 60.5, maxFrameMs: 80, submitMs: 2, lookups: 147605,
    encoder: 20000, skipped: 5000, uniformKiB: 8000.04, reused: 570, writeBuffers: 3, writeBufferKiB: 8100, pipelines: 0, bindGroups: 0.25 });
  assert.equal(line, 'draws 2785, recording 40.12 of 60.5 ms (max 80), submit 2 ms, uniform lookups 147605, encoder calls 20000 '
    + '(5000 skipped), uniform 8000 KiB (570 blocks reused), writeBuffer 3 / 8100 KiB, created: pipelines 0, bind groups 0.25');
  assert.match(wgpuPerfLine({}), /^draws \?, recording \? of \? ms/);
});

test('OT3-983: every uniform of a draw is asked by the scene\'s name id, resolved once per name by the bridge', opts, () => {
  const scene = read('wgpu_scene.cpp');
  const bind = body(scene, 'bool bindResources(const Program& prog, const DrawInputs& inputs');
  // 2785 draws x ~66 by-name asks (53 uniforms, 10 sampler units, the missing-texture re-ask) a
  // frame went through std::string + osg::Uniform::getNameID (global mutex, a std::map<std::string>
  // of every uniform name) per ask. Now: ids, interned when a module loads.
  assert.doesNotMatch(bind, /inputs\.uniform\(/, 'bindResources asks by id only');
  assert.match(bind, /inputs\.uniformId\(id, u\.name, v\)/);
  assert.match(bind, /inputs\.uniformId\(id, name, v\)/);
  assert.match(body(scene, 'std::shared_ptr<Module> loadModule(const std::string& rel)'), /m->uniformIds\.push_back\(names\.intern\(u\.name\)\);/);
  // The per-draw loop no longer filters every uniform of both modules by (group, binding).
  assert.doesNotMatch(bind, /u\.group != g \|\| u\.binding != b\.binding/);
  assert.doesNotMatch(scene, /lastBlocks|std::set<std::string, std::less<>> everSet/);
  // A miss builds its strings once, not per draw (17720 missing uniforms and 9451 missing
  // textures a frame at balmora-port each built a key and a line before logOnce said "seen").
  assert.match(bind, /if \(!m->uniformLogged\[ui\]\)\s*\{\s*m->uniformLogged\[ui\] = 1;\s*logOnce\("uniform:"/);
  assert.match(bind, /if \(missingTextureSeen\.first\(omw::wg::perf::mixKey\(/);
  // A sampler named as its texture reuses the texture's unit and source.
  assert.match(bind, /memo\[k\]\.id == id && memo\[k\]\.reflected == s\.unit/);

  const hpp = read('wgpu_scene.hpp');
  assert.match(hpp, /virtual bool uniformId\(std::uint32_t id, std::string_view name, UniformValue& out\) const\s*\{\s*\(void\)id;\s*return uniform\(name, out\);/);

  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  const prog = body(bridge, 'const osg::Uniform* programUniform(const osg::State& state, const UniformName& name)');
  assert.match(prog, /pcp->getUniformLocation\(name\.osgId\)/, 'the location by OSG\'s name id, not by string');
  assert.match(bridge, /omw::wg::perf::IdSlots<UniformName> gUniformNames;/);
  assert.match(bridge, /return lookup\(gUniformNames\.get\(id, \[&\] \{ return makeUniformName\(name\); \}\), out\);/);
  // The builtin matrices are an enum switch, not four string compares per ask.
  assert.match(body(bridge, 'bool lookup(const UniformName& n, UniformValue& out) const'), /switch \(n\.builtin\)/);
  assert.doesNotMatch(bridge, /programUniform\(mState, std::string\(name\)\)|leafUniform\(mState, std::string\(name\)/);
  // The subclasses' own values go through special(), asked first on both paths: a subclass that
  // overrode uniform() would be bypassed by the scene's uniformId() path.
  for (const cls of ['CompositeInputs', 'PostInputs']) {
    const c = body(bridge, `class ${cls} : public StateInputs`);
    assert.match(c, /bool special\(std::string_view name, UniformValue& out\) const override/, cls);
    assert.doesNotMatch(c, /bool uniform\(std::string_view/, `${cls} must not override uniform()`);
  }
  const si = body(bridge, 'class StateInputs : public DrawInputs');
  assert.match(si, /bool uniformId\(std::uint32_t id, std::string_view name, UniformValue& out\) const override\s*\{\s*if \(special\(name, out\)\)/);
  assert.match(si, /bool uniform\(std::string_view name, UniformValue& out\) const override\s*\{\s*if \(special\(name, out\)\)/);
});
