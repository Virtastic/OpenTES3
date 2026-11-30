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
  // OT3-982: the miss is classified then too, its kind cached (uniformLogged holds kind + 1; the
  // texture's in missKinds under the same key), and every miss is counted by name id.
  assert.match(bind, /std::uint8_t& seen = m->uniformLogged\[ui\];\s*if \(!seen\)\s*\{\s*const MissKind kind = classifyMiss\(inputs\.glBinding\(u\.name\)\);\s*seen = [^;]+;\s*logOnce\("uniform:"/);
  assert.match(bind, /noteMiss\(false, static_cast<MissKind>\(seen - 1\), id\);/);
  assert.match(bind, /const MissKind kind = missKinds\.get\(omw::wg::perf::mixKey\(/);
  assert.match(bind, /if \(firstMiss\)\s*\{\s*UniformValue uv;/);
  assert.match(bind, /noteMiss\(true, kind, id\);/);
  // A sampler named as its texture reuses the texture's unit and source.
  assert.match(bind, /memo\[k\]\.id == id && memo\[k\]\.reflected == s\.unit/);

  const hpp = read('wgpu_scene.hpp');
  assert.match(hpp, /virtual bool uniformId\(std::uint32_t id, std::string_view name, UniformValue& out\) const\s*\{\s*\(void\)id;\s*return uniform\(name, out\);/);

  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  const prog = body(bridge, 'const osg::Uniform* programUniform(const osg::State& state, const UniformName& name)');
  assert.match(prog, /pcp->getUniformLocation\(name\.osgId\)/, 'the location by OSG\'s name id, not by string');
  assert.match(bridge, /omw::wg::perf::IdSlots<UniformName> gUniformNames;/);
  // (5e0d6f72 follow-up: the record carries its id, the key of the per-program slots.)
  assert.match(bridge, /return lookup\(gUniformNames\.get\(id,\s*\[&\] \{\s*UniformName n = makeUniformName\(name\);\s*n\.sceneId = id;\s*return n;\s*\}\),\s*out\);/);
  // The builtin matrices are an enum switch, not four string compares per ask.
  assert.match(body(bridge, 'bool lookup(const UniformName& n, UniformValue& out) const'), /if \(n\.builtin != BuiltinUniform::None\)\s*return builtin\(n\.builtin, out\);/);
  assert.match(body(bridge, 'bool builtin(BuiltinUniform b, UniformValue& out) const'), /switch \(b\)/);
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

test('OT3-983: a render pass skips set* calls for what it already has bound, and the cache forgets on every release', opts, () => {
  const scene = read('wgpu_scene.cpp');
  const draw = body(scene, 'bool Scene::draw(const DrawSource& draw)');
  // Before: setPipeline per draw (the "current" pipeline was a per-draw local), the constant
  // attribute and both geometry slots per draw, setIndexBuffer per primitive.
  assert.doesNotMatch(draw, /WGPURenderPipeline current = nullptr;/);
  assert.match(draw, /if \(I\.encState\.pipeline\(pipe\)\)\s*wgpuRenderPassEncoderSetPipeline/);
  for (const slot of ['PerVertexBuffer', 'PerDrawBuffer', 'ConstantBuffer', 'PerInstanceBuffer'])
    assert.match(draw, new RegExp(`I\\.encState\\.vertexBuffer\\(${slot}, [^)]*\\)\\)\\s*wgpuRenderPassEncoderSetVertexBuffer\\(I\\.pass, ${slot},`), slot);
  assert.match(draw, /if \(I\.encState\.indexBuffer\(ib->buffer, .*WGPU_WHOLE_SIZE\)\)\s*wgpuRenderPassEncoderSetIndexBuffer/);
  const set = (draw.match(/wgpuRenderPassEncoderSet(Pipeline|VertexBuffer|IndexBuffer)\(/g) ?? []).length;
  const guarded = (draw.match(/I\.encState\.(pipeline|vertexBuffer|indexBuffer)\(/g) ?? []).length;
  assert.equal(guarded, set, 'every pipeline / vertex / index set in Scene::draw is guarded');
  const bind = body(scene, 'bool bindResources(const Program& prog, const DrawInputs& inputs');
  assert.match(bind, /if \(encState\.bindGroup\(g, bg, dynamicOffsets\.data\(\), dynamicOffsets\.size\(\)\)\)\s*wgpuRenderPassEncoderSetBindGroup/);
  // Every new pass encoder starts empty; a released buffer or bind group may come back at its address.
  const passes = (scene.match(/I\.pass = wgpuCommandEncoderBeginRenderPass\(I\.encoder, &d\);\n\s*I\.encState\.reset\(\);/g) ?? []).length;
  assert.equal(passes, (scene.match(/I\.pass = wgpuCommandEncoderBeginRenderPass/g) ?? []).length);
  assert.match(body(scene, 'void dropBindGroups()'), /encState\.reset\(\);/);
  assert.match(body(scene, 'void purgeReleasedViews()'), /encState\.reset\(\);/);
  assert.match(body(scene, 'void releaseBuffer(WGPUBuffer b)'), /wgpuBufferRelease\(b\);\s*encState\.reset\(\);/);
  // Vertex and index buffers the pass may hold are released only through releaseBuffer (the rings
  // are consolidated at the frame start, before any pass).
  const bare = scene.split('\n').filter((l) => /wgpuBufferRelease\(/.test(l) && !/wgpuBufferRelease\(b\);/.test(l));
  assert.deepEqual(bare, [], 'no other bare wgpuBufferRelease');
});

test('OT3-983: a uniform block with the bytes it already put in this frame\'s ring binds that slice again', opts, () => {
  const bind = body(read('wgpu_scene.cpp'), 'bool bindResources(const Program& prog, const DrawInputs& inputs');
  assert.match(bind, /if \(plan\.memo\.reusable\(frameSerial, std::memcmp\(block, plan\.last\.data\(\), b\.size\) == 0\)\)/);
  assert.match(bind, /\+\+perf\.uniformBlocksReused;/);
  assert.match(bind, /plan\.memo\.remember\(frameSerial, chunk, offset\);/);
  // The serial, not OSG's frame number: a screenshot renders a second scene frame with the same
  // number, and the ring rewinds at every beginFrame.
  assert.match(body(read('wgpu_scene.cpp'), 'bool Scene::beginFrame(std::uint64_t frameNumber)'), /\+\+I\.frameSerial;/);
});

test('OT3-983: a texture released by streaming drops only the bind groups naming its views, purged before the next lookup', opts, () => {
  const scene = read('wgpu_scene.cpp');
  // Before: forgetObject and a replaced texture version called dropBindGroups(): every bind group
  // of the scene recreated after any texture release.
  const forget = body(scene, 'void Scene::forgetObject(const void* id)');
  assert.match(forget, /I\.releaseTexKeepingBindGroups\(it->second\);\s*I\.textures\.erase\(it\);/);
  assert.doesNotMatch(forget.slice(0, forget.indexOf('vertexBuffers')), /dropBindGroups/);
  const tex = body(scene, 'const Tex* textureFor(const TextureSource* src)');
  assert.match(tex, /if \(it != textures\.end\(\)\)\s*releaseTexKeepingBindGroups\(it->second\);/);
  assert.doesNotMatch(tex, /dropBindGroups/);
  const keep = body(scene, 'void releaseTexKeepingBindGroups(Tex& t)');
  assert.match(keep, /releasedViews\.insert\(reinterpret_cast<std::uintptr_t>\(t\.view\)\);/);
  assert.match(keep, /releasedViews\.insert\(reinterpret_cast<std::uintptr_t>\(t\.attachView\)\);/);
  // Purged right before the lookup: a view created in this bind (textureFor) may reuse a released address.
  const bind = body(scene, 'bool bindResources(const Program& prog, const DrawInputs& inputs');
  assert.match(bind, /purgeReleasedViews\(\);\s*WGPUBindGroup bg;\s*if \(auto it = bindGroups\.find\(key\);/);
});

test('OT3-983: a draw of unchanged geometry reuses its layout, the pipeline key is encoded once, a run of one material skips the module lookups', opts, () => {
  const scene = read('wgpu_scene.cpp');
  const draw = body(scene, 'bool Scene::draw(const DrawSource& draw)');
  // Before: buildGeometry (a dozen std::vectors and the interleave plans) ran on every draw, even
  // when the cached buffer was current; now only for an upload or a streamed draw.
  assert.match(draw, /if \(upload\)\s*\{\s*Impl::GeometryLayout& L = draw\.dynamic \? I\.scratchLayout : cached\.layout;\s*L\.clear\(\);\s*if \(!I\.buildGeometry\(draw, L, &vbytes, &dbytes, &ibytes, vertexCount\)\)/);
  assert.equal((draw.match(/buildGeometry\(/g) ?? []).length, 1);
  assert.match(draw, /else\s*vertexCount = cached\.vertexCount;/);
  assert.match(draw, /cached\.version = ~draw\.geometryVersion; \/\/ the next draw builds it again/);
  assert.doesNotMatch(draw, /std::vector<std::uint8_t> vbytes, dbytes, ibytes;/);
  assert.match(draw, /PipelineKey& key = I\.scratchKey;[^\n]*\n\s*key\.attributes\.clear\(\);/);
  // Pipelines: one encode per primitive, compared as bytes (hash() and operator== encoded both
  // keys: 1 + 2 per bucket entry).
  const pipe = body(scene, 'WGPURenderPipeline pipelineFor(const PipelineKey& key, const Program& prog)');
  // (5e0d6f72 follow-up: into kept capacity, PipelineKey::encodeInto, not a fresh vector.)
  assert.equal((pipe.match(/\.encode(Into)?\(/g) ?? []).length, 1);
  assert.doesNotMatch(pipe, /key\.hash\(\)|k == key\b/);
  assert.match(pipe, /if \(k == scratchKeyBytes\)/);
  // The previous draw's modules and program, keyed by both shader ids and the clip variant;
  // forgotten with any OSG object (a new shader can reuse the address).
  assert.match(draw, /pm\.vsId == draw\.vertex\.id && pm\.fsId == draw\.fragment\.id\s*&& pm\.clip == clipHw/);
  assert.match(body(scene, 'void Scene::forgetObject(const void* id)'), /I\.programMemo = Impl::ProgramMemo\(\);/);
  // The water clip line no longer builds two strings per draw of a clipped pass.
  assert.match(draw, /if \(!I\.clipLogged\[m\]\)/);
});

test('OT3-983: the bridge records plain geometry and terrain chunks without the special-case casts, and judges a readback callback once', opts, () => {
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  const rec = body(bridge, 'void Recorder::record(osg::RenderInfo& info, const osg::Drawable* drawable)');
  const fast = rec.indexOf('type == typeid(osg::Geometry) || type == typeid(Terrain::TerrainDrawable)');
  assert.ok(fast > 0 && fast < rec.indexOf('dynamic_cast<'), 'the exact-type fast path comes before every dynamic_cast');
  // None of the special cases is exactly one of those two classes (each is its own subclass or
  // no Geometry at all), so the fast path records what the chain would have.
  for (const special of ['MWRender::RipplesSurface', 'MWRender::PingPongCanvas', 'Terrain::CompositeMapRenderer', 'osgParticle::ParticleSystem', 'osg::QueryGeometry'])
    assert.ok(rec.includes(`dynamic_cast<const ${special}*>`), special);
  assert.match(bridge, /#include <components\/terrain\/terraindrawable\.hpp>/);
  assert.match(bridge, /, mReadback\(original && isReadbackCallback\(\*original\)\)/);
  assert.match(body(bridge, 'void drawImplementation(osg::RenderInfo& info, const osg::Drawable* drawable) const override'), /if \(mReadback\)/);
});

test('OT3-983 (11-30): a draw asks only for the uniforms GL reads, finds its shaders by GL program, and reuses its DrawSource; ShaderSource holds views', opts, () => {
  const scene = read('wgpu_scene.cpp');
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  // A uniform the GL compiler dropped is not asked for (the GL verdict once per program and
  // module, GlBindingCache), wgsl-prep's own omw_wg* uniforms always are (scene_logic skipUniformAsk).
  const bind = body(scene, 'bool bindResources(const Program& prog, const DrawInputs& inputs, WGPURenderPassEncoder rp,');
  const uniforms = bind.slice(bind.indexOf('for (const auto& [m, ui] : plan.uniforms)'), bind.indexOf('++perf.uniformBlocks;'));
  const skip = uniforms.indexOf('if (skipUniformAsk(u.name,');
  assert.ok(skip > 0 && skip < uniforms.indexOf('inputs.uniformId(id, u.name, v)'), 'the GL verdict before the ask');
  assert.match(uniforms, /prog\.uniformGl\.get\(m == prog\.fs\.get\(\) \? 1u : 0u, ui, \[&\] \{ return inputs\.glBinding\(u\.name\); \}\)/);
  assert.match(scene, /mutable GlBindingCache uniformGl;/);
  // The shader records of a draw by its PerContextProgram (no define string built per draw),
  // checked against the program's shaders and the PCP's define string, dropped with a shader.
  const sources = body(bridge, 'bool programSources(osg::State& state, DrawSource& d)');
  assert.match(sources, /gLastShaders->matches\(\*pcp, vs, fs\)/);
  assert.match(sources, /ProgramShaders& p = gProgramShaders\[pcp\];/);
  assert.ok(sources.indexOf('shaderInfo(vs, state)') > sources.indexOf('if (!p.matches(*pcp, vs, fs))'), 'shaderInfo only for a new PCP');
  assert.match(bridge, /return vs == v && fs == f && defines == pcp\.getDefineString\(\);/);
  assert.match(bridge, /forgetProgramShaders\(object\); \/\/ OT3-983: before its records go/);
  // No per-draw std::string copies of the shader's names.
  const hpp = read('wgpu_scene.hpp');
  const ss = hpp.slice(hpp.indexOf('struct ShaderSource'), hpp.indexOf('};', hpp.indexOf('struct ShaderSource')));
  assert.match(ss, /std::string_view templateName;/);
  assert.match(ss, /std::string_view hash16;/);
  assert.match(ss, /std::string_view stage;/);
  // One DrawSource for the run (its vectors keep their capacity), and a hashed watch set.
  const rec = body(bridge, 'bool Recorder::recordGeometry(osg::State& state, const osg::Geometry& g, bool dynamic)');
  assert.match(rec, /static DrawSource scratch;/);
  assert.match(rec, /d\.streams\.clear\(\);\s*d\.primitives\.clear\(\);/);
  assert.doesNotMatch(rec, /^\s*DrawSource d;/m);
  assert.match(bridge, /std::unordered_set<const void\*> mWatched;/);
});

test('OT3-983 (b7c67860): OSG\'s per-draw state calls stop before WebGL while the hidden context is quiet', opts, () => {
  // b7c67860: 1540 draws at balmora-street, frameMs 43.0 of which drawMs (Scene::draw) 21.4: about
  // 14 us a draw went to OSG's draw traversal around the recording, mostly its state apply into the
  // hidden WebGL2 context (glUniform* for the matrices and the material, glBindVertexArray with
  // emscripten's getParameter after it, program, mode and blend/depth/cull/mask switches), each a
  // wasm -> JS call that nothing reads while WebGPU owns the scene.
  const hpp = read('wg_glquiet.hpp');
  const list = hpp.slice(hpp.indexOf('#define OMW_WG_QUIET_EXT_CALLS(X)'), hpp.indexOf('inline std::uint64_t gSkippedStateCalls'));
  for (const name of ['glUseProgram', 'glUniform4fv', 'glUniformMatrix4fv', 'glUniformMatrix3fv', 'glUniform1i', 'glUniform1ui',
    'glBindVertexArray', 'glBlendFuncSeparate', 'glBlendEquation', 'glBlendEquationSeparate', 'glBlendColor'])
    assert.match(list, new RegExp(`X\\(${name}\\)`), name);
  // Never anything that creates, sizes, binds an object or queries: those must still reach GL.
  for (const name of ['glBindTexture', 'glActiveTexture', 'glBindBuffer', 'glBindFramebuffer', 'glGetUniformLocation', 'glLinkProgram', 'glTexStorage2D', 'glViewport'])
    assert.doesNotMatch(list, new RegExp(`X\\(${name}\\)`), name);
  assert.match(hpp, /class QuietExtensions/);

  // The direct calls: native definitions that forward unless quiet (wg_readpixels.cpp's mechanism).
  const cpp = read('wg_glquiet.cpp');
  for (const [name, args] of [['glEnable', 'cap'], ['glDisable', 'cap'], ['glDepthFunc', 'func'], ['glDepthMask', 'flag'],
    ['glDepthRangef', 'n, f'], ['glCullFace', 'mode'], ['glFrontFace', 'mode'], ['glColorMask', 'r, g, b, a'],
    ['glPolygonOffset', 'factor, units'], ['glBlendFunc', 'sfactor, dfactor'], ['glStencilFunc', 'func, ref, mask'],
    ['glStencilOp', 'fail, zfail, zpass'], ['glStencilMask', 'mask'], ['glLineWidth', 'width']])
    assert.match(cpp, new RegExp(`void ${name}\\([^)]*\\)\\s*\\{\\s*OMW_WG_QUIET_DIRECT\\(emscripten_${name}\\(${args}\\)\\);`), name);
  assert.match(cpp, /if \(gStateQuiet\)\s*\\\s*\{\s*\\\s*\+\+omw::wg::glquiet::gSkippedStateCalls;\s*\\\s*return;/);
  // Quiet from the install on, loud again on a loss.
  assert.match(cpp, /gInstalled = true;\s*gStateQuiet = true;/);
  assert.match(body(cpp, 'void hiddenGlLoud()'), /gStateQuiet = false;/);
  assert.match(body(cpp, 'bool hiddenGlQuiet()'), /return gStateQuiet;/);

  // The bridge swaps the context's GLExtensions pointers at each frame start and each swap.
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  assert.match(bridge, /omw::wg::glquiet::QuietExtensions<osg::GLExtensions> gQuietExtensions;/);
  const sync = body(bridge, 'void syncGlQuiet(osg::State* state)');
  assert.match(sync, /osg::GLExtensions::Get\(state->getContextID\(\), false\)/);
  assert.match(sync, /gQuietExtensions\.silence\(\*ext\);/);
  assert.match(sync, /gQuietExtensions\.restore\(\*ext\);/);
  assert.match(body(bridge, 'bool Recorder::ensureFrame(osg::RenderInfo& info)'), /syncGlQuiet\(&state\);/);
  assert.match(body(bridge, 'void swapBuffersImplementation(osg::GraphicsContext* gc) override'), /syncGlQuiet\(gc->getState\(\)\);/);

  // Counted per frame on the perf line.
  const perf = read('wg_perf.hpp');
  assert.match(perf, /std::uint64_t glSkipped = 0;/);
  assert.match(perf, /opaqueDepth=%\.2f glSkipped=%\.1f osgFinds=%\.1f "/);
  const end = body(read('wgpu_scene.cpp'), 'void Scene::endFrame()');
  assert.match(end, /I\.perf\.glSkipped = glSkipped - I\.glSkippedSeen;/);
  assert.match(end, /globalThis\.__omwWgpuPerf\.glSkipped = \$0;/);
});

test('OT3-983 (b7c67860): the bridge casts state attributes by dynamic type and builds the draw matrices on first ask', opts, () => {
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  // glStateOf: nine dynamic_casts per draw before (osg::Object's virtual base: the runtime's slow path).
  const gs = body(bridge, 'GlDrawState glStateOf(const osg::State& state)');
  assert.doesNotMatch(gs, /dynamic_cast/);
  for (const c of ['blendFunc', 'blendEquation', 'depth', 'autoDepth', 'cullFace', 'frontFace', 'colorMask', 'polygonOffset'])
    assert.match(gs, new RegExp(`gCasts\\.${c}\\.cast\\(`), c);
  assert.match(bridge, /Cache<SceneUtil::AutoDepth, osg::Depth> autoDepth;/);
  assert.doesNotMatch(body(bridge, 'std::uint32_t attribDivisor(const osg::State* state, unsigned index)'), /dynamic_cast/);
  const si = body(bridge, 'class StateInputs : public DrawInputs');
  assert.doesNotMatch(si, /dynamic_cast/);
  assert.match(si, /gCasts\.clipControl\.cast\(/);
  assert.match(si, /gCasts\.texture\.cast\(a\)/);
  // The cull visitor asks twice per culled drawable whether it has the recorder's callback.
  assert.doesNotMatch(bridge, /dynamic_cast<RecorderCallback\*>/);
  assert.match(bridge, /class RecorderCallback final : public osg::Drawable::DrawCallback/);
  assert.match(bridge, /typeid\(\*cb\) == typeid\(RecorderCallback\) \? static_cast<RecorderCallback\*>\(cb\) : nullptr/);

  // The constructor copies the two matrices and computes nothing (before: remap, a matrix product,
  // an inverse and 57 double->float conversions per draw, asked or not).
  const ctor = si.slice(si.indexOf('StateInputs(osg::State& state, const PassConvention& conv)'), si.indexOf('static void remap('));
  assert.doesNotMatch(ctor, /invert|remap\(|toFloats|\* proj/);
  assert.match(ctor, /mModelViewD\(state\.getModelViewMatrix\(\)\)/);
  assert.match(ctor, /mProjectionGl\(state\.getProjectionMatrix\(\)\)/);
  const b = body(bridge, 'bool builtin(BuiltinUniform b, UniformValue& out) const');
  assert.match(b, /if \(!\(mHave & kHaveMvp\)\)/);
  assert.match(b, /mNormal = gNormalMemo\.get\(mModelViewD\.ptr\(\), \[&\] \{/);
  assert.match(body(bridge, 'const RemappedProjection& projection() const'), /remapped\(gProjectionMemo, mProjectionGl\.ptr\(\), mProjection\);/);
  // OpenMW's projectionMatrix uniform goes through its own memo (the same per camera).
  assert.match(body(bridge, 'bool lookup(const UniformName& n, UniformValue& out) const'), /remapped\(gProjectionUniformMemo, gl, mProjectionUniform\)/);
});

test('OT3-983 (b7c67860): a draw binds the per-draw and per-vertex slots only when its pipeline reads them', opts, () => {
  const draw = body(read('wgpu_scene.cpp'), 'bool Scene::draw(const DrawSource& draw)');
  assert.match(draw, /const std::uint32_t reads = vertexBuffersRead\(key\.attributes\);/);
  assert.match(draw, /if \(readsVertexBuffer\(reads, PerVertexBuffer\) && I\.encState\.vertexBuffer\(PerVertexBuffer,/);
  assert.match(draw, /if \(readsVertexBuffer\(reads, PerDrawBuffer\) && I\.encState\.vertexBuffer\(PerDrawBuffer,/);
  // An unread slot is a hole in the pipeline (stepMode Undefined, no attributes): nothing to bind.
  const scene = read('wgpu_scene.cpp');
  const pipe = scene.slice(scene.indexOf('WGPURenderPipeline pipelineFor('), scene.indexOf('void dumpDraw('));
  assert.match(pipe, /buffers\[b\]\.stepMode = attrs\[b\]\.empty\(\) \? WGPUVertexStepMode_Undefined/);
});

test('OT3-983 (5e0d6f72 follow-up): a uniform ask finds its program location and last-applied entry once per program link, not by two std::map searches', opts, () => {
  // b7c67860: ~36 asks a draw after skipUniformAsk, each PerContextProgram::getUniformLocation (a
  // std::map<nameID>) and the last-applied list (a std::map<location>): ~70 tree walks a draw.
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  const pu = body(bridge, 'const osg::Uniform* programUniform(const osg::State& state, const UniformName& name)');
  const fast = pu.indexOf('gPcpUniforms.at(pcp, name.sceneId, gLinkCounter.links(), fresh)');
  assert.ok(fast > 0, 'per-program slots by the scene name id, in the link epoch');
  assert.ok(fast < pu.indexOf('const GLint location = pcp->getUniformLocation(name.osgId);'), 'before the searching path');
  assert.match(pu, /if \(fresh\)\s*\{\s*slot\.location = pcp->getUniformLocation\(name\.osgId\);/);
  assert.match(pu, /slot\.applied\.find\(pcp->\*get\(LastAppliedUniformsTag\{\}\), static_cast<unsigned int>\(slot\.location\)\)/);
  assert.match(pu, /name\.sceneId != omw::wg::perf::NameTable::kNone && gLinkCounter\.installed\(\)/);
  assert.match(bridge, /omw::wg::perf::OwnerSlots<PcpUniform> gPcpUniforms;/);
  assert.match(bridge, /omw::wg::glquiet::LinkCounter<osg::GLExtensions> gLinkCounter;/);
  // The id reaches the name record; the counter is installed at a frame start; a GL-path draw (whose
  // DebugCustomDraw may resetAppliedUniforms without a link) moves the epoch.
  assert.match(body(bridge, 'bool uniformId(std::uint32_t id, std::string_view name, UniformValue& out) const override'), /n\.sceneId = id;/);
  const ef = body(bridge, 'bool Recorder::ensureFrame(osg::RenderInfo& info)');
  assert.match(ef, /if \(!gLinkCounter\.installed\(\)\)\s*if \(osg::GLExtensions\* ext = osg::GLExtensions::Get\(state\.getContextID\(\), false\)\)\s*if \(gLinkCounter\.install\(\*ext\)\)/);
  const cb = body(bridge, 'void drawImplementation(osg::RenderInfo& info, const osg::Drawable* drawable) const override');
  assert.ok(cb.indexOf('LinkCounter<osg::GLExtensions>::bump();') > cb.indexOf('if (Scene::instance().ready())'), 'bumped on the GL path');
  // The counter wraps glLinkProgram and glProgramBinary (PerContextProgram::linkProgram's two calls).
  const hpp = read('wg_glquiet.hpp');
  const lc = hpp.slice(hpp.indexOf('class LinkCounter'), hpp.indexOf('static inline std::uint64_t sLinks'));
  assert.match(lc, /e\.glLinkProgram = &Link::call;/);
  assert.match(lc, /e\.glProgramBinary = &Binary::call;/);
  assert.match(lc, /\+\+LinkCounter::sLinks;\s*return original\(a\.\.\.\);/);
});

test('OT3-983 (5e0d6f72 follow-up): glStateOf, the clip control, the texture units and the divisors read osg::State through kept stack nodes', opts, () => {
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  // ~20 State::getLastApplied* calls a draw, each out of line with a std::map find.
  const gs = body(bridge, 'GlDrawState glStateOf(const osg::State& state)');
  assert.doesNotMatch(gs, /state\.getLastApplied/);
  assert.equal((gs.match(/r\.mode\(r\./g) ?? []).length, 5);
  assert.equal((gs.match(/r\.attribute\(r\./g) ?? []).length, 7);
  const si = body(bridge, 'class StateInputs : public DrawInputs');
  assert.doesNotMatch(si, /getLastAppliedAttribute|getLastAppliedTextureAttribute/);
  assert.match(si, /StateReads::of\(mState\)\.texture\(unit\)/);
  assert.match(si, /reads\.attribute\(reads\.clipControl, osg::StateAttribute::CLIPCONTROL\)/);
  assert.match(body(bridge, 'std::uint32_t attribDivisor(const osg::State* state, unsigned index)'), /StateReads::of\(\*state\)\.divisor\(index\)/);
  // The same answers as State's calls: the stack's last applied value / attribute, false / null without one.
  const sr = bridge.slice(bridge.indexOf('class StateReads'), bridge.indexOf('// ---- OT3-983 (b7c67860 follow-up): the per-draw matrices'));
  assert.match(sr, /return ms && ms->last_applied_value;/);
  assert.match(sr, /return as \? as->last_applied_attribute : nullptr;/);
  assert.match(sr, /using ModeMemo = omw::wg::perf::FindMemo<StateAccess::Modes>;/);
  // Every memo starts over at each frame start (State::releaseGLObjects can only clear between frames).
  assert.match(body(bridge, 'bool Recorder::ensureFrame(osg::RenderInfo& info)'), /StateReads::of\(state\)\.reset\(\);/);
  // The composite-map set is hashed (asked for every texture of every draw).
  assert.match(bridge, /std::unordered_set<const osg::Texture\*> gCompositeTextures;/);
});

test('OT3-983 (5e0d6f72 follow-up): a cached geometry keeps its pipeline attribute list per vertex module; the previous primitive\'s pipeline is found by its key bytes', opts, () => {
  const scene = read('wgpu_scene.cpp');
  const draw = body(scene, 'bool Scene::draw(const DrawSource& draw)');
  assert.match(draw, /if \(ap\.valid && ap\.vertexModule == vs->pathHash && ap\.instanced == instanced\)/);
  assert.ok(draw.indexOf('key.attributes = plan->attributes;') < draw.indexOf('for (const ReflectedVertexInput& in : vs->reflection.inputs)'));
  // Dropped with every upload of the geometry (a new layout), never kept for streamed geometry.
  assert.match(draw, /for \(Impl::VertexBuf::AttributePlan& ap : cached\.plans\)\s*ap\.valid = false; \/\/ a new layout/);
  assert.match(draw, /if \(!draw\.dynamic\)\s*for \(Impl::VertexBuf::AttributePlan& ap : cached\.plans\)/);
  const pipe = body(scene, 'WGPURenderPipeline pipelineFor(const PipelineKey& key, const Program& prog)');
  assert.match(pipe, /key\.encodeInto\(scratchKeyBytes\);\s*if \(const WGPURenderPipeline\* last = lastPipeline\.get\(scratchKeyBytes\)\)/);
  assert.ok(pipe.indexOf('lastPipeline.get(') < pipe.indexOf('fnv1a64('), 'the memo before the hash');
  assert.equal((pipe.match(/lastPipeline\.remember\(scratchKeyBytes, p\);/g) ?? []).length, 2, 'found and created');
  assert.doesNotMatch(scene, /scratchKeyBytes = key\.encode\(\);/);
  // Counted on the perf line and in __omwWgpuPerf.
  const end = body(scene, 'void Scene::endFrame()');
  assert.match(end, /I\.perf\.osgFinds = omw::wg::perf::gOsgFinds - I\.osgFindsSeen;/);
  assert.match(end, /osgFinds: \$0, plans: \$1, keyMemo: \$2/);
});
