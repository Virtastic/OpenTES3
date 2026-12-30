// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-983: the CPU cost of the WebGPU recording. On the Arc A750 an exterior WebGPU frame cost 3-7x
// the WebGL2 one (s992 on 833e1eaf: balmora-port p50 194 ms vs 26 ms at 2785 draws, ~60 us of CPU
// per draw, the engine's own frame time tracking it). The host logic is tested by
// wasm-build/webgpu/test/wg_perf_test.cpp (webgpu-logic.test.ts compiles it); the device code
// (wgpu_scene.cpp) and the OSG bridge only build in an OMW_WEBGPU=1 bake, so these guards read
// their source: what each fix removed must not come back.
// Skips when wasm-build/ is absent (the server image).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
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
  srcMatch(scene, /#include "wg_perf\.hpp"/);
  srcMatch(scene, /omw::wg::perf::PerfWindow perfWindow\{ 5000\.0 \};/);
  const end = body(scene, 'void Scene::endFrame()');
  srcMatch(end, /I\.perfWindow\.add\(I\.perf\);/);
  srcMatch(end, /w\.line\(I\.frameNumber, now\)/);
  srcMatch(end, /globalThis\.__omwWgpuPerf = \(\{ frame: \$0/);
  const begin = body(scene, 'bool Scene::beginFrame(std::uint64_t frameNumber)');
  srcMatch(begin, /I\.perf = omw::wg::perf::FramePerf\(\);/);
  srcMatch(begin, /\+\+I\.frameSerial;/);
  // What it counts: the recording's time, creations, uploads, uniform asks, encoder calls.
  const draw = body(scene, 'bool Scene::draw(const DrawSource& draw)');
  srcMatch(draw, /DrawTimer[\s\S]*I\.perf\.drawMs/);
  srcMatch(draw, /\+\+I\.perf\.draws;/);
  srcMatch(scene, /pipelineStats\.onSyncCreate\(\);\s*\+\+perf\.pipelinesCreated;/);
  srcMatch(scene, /bg = wgpuDeviceCreateBindGroup\(omw::wg::device\(\), &d\);\s*\+\+perf\.bindGroupsCreated;/);
  srcMatch(body(scene, 'void writeBuffer(WGPUBuffer b'), /\+\+perf\.writeBuffers;/);
  // The format the harness logs carry (wg_perf_test.cpp checks the exact text).
  srcMatch(read('wg_perf.hpp'), /"\[gpu\] perf frame %llu \(%llu frames, %\.1f s\): per frame draws=/);
});

test('OT3-983: s989 reads the breakdown per WebGPU spot and logs it (renderer-ab.mjs wgpuPerfLine)', opts, async () => {
  const s = readFileSync(join(ROOT, 'wasm-build', 'mp-scenarios', 's989-renderer-ab.mjs'), 'utf8');
  srcMatch(s, /globalThis\.__omwWgpuPerf/);
  srcMatch(s, /wgpu perf \$\{wgpuPerfLine\(wgpuPerf\)\}/);
  const { wgpuPerfLine } = await import(join(ROOT, 'wasm-build', 'renderer-ab.mjs'));
  const line = wgpuPerfLine({ draws: 2785, drawMs: 40.123, frameMs: 60.5, maxFrameMs: 80, submitMs: 2, lookups: 147605,
    encoder: 20000, skipped: 5000, uniformKiB: 8000.04, reused: 570, writeBuffers: 3, writeBufferKiB: 8100, pipelines: 0, bindGroups: 0.25 });
  assert.equal(line, 'draws 2785, recording 40.12 of 60.5 ms (max 80), submit 2 ms, uniform lookups 147605, encoder calls 20000 '
    + '(5000 skipped), uniform 8000 KiB (570 blocks reused), writeBuffer 3 / 8100 KiB, created: pipelines 0, bind groups 0.25');
  srcMatch(wgpuPerfLine({}), /^draws \?, recording \? of \? ms/);
  // OT3-1017: the pass replays, when the engine publishes them.
  srcMatch(wgpuPerfLine({ replays: 11.5, batched: 7100, batching: 1 }), /, pass replays 11\.5 \(7100 calls\)$/);
  srcMatch(wgpuPerfLine({ replays: 0, batched: 0, batching: 0 }), /, pass replays 0 \(0 calls, batching off\)$/);
  srcNoMatch(line, /pass replays/);
  // OT3-1025: unchanged members and the answers kept, when the engine publishes them.
  srcMatch(wgpuPerfLine({ same: 41000, kept: 30500.25 }), /, uniforms unchanged 41000 \(30500\.3 not asked\)$/);
  srcNoMatch(line, /uniforms unchanged/);
});

test('OT3-983: every uniform of a draw is asked by the scene\'s name id, resolved once per name by the bridge', opts, () => {
  const scene = read('wgpu_scene.cpp');
  const bind = body(scene, 'bool bindResources(const Program& prog, const DrawInputs& inputs');
  // 2785 draws x ~66 by-name asks (53 uniforms, 10 sampler units, the missing-texture re-ask) a
  // frame went through std::string + osg::Uniform::getNameID (global mutex, a std::map<std::string>
  // of every uniform name) per ask. Now: ids, interned when a module loads.
  srcNoMatch(bind, /inputs\.uniform\(/, 'bindResources asks by id only');
  // OT3-1025: a block's uniforms in one batch (UniformAsk: the id and the name), the sampler units one by one.
  srcMatch(bind, /inputs\.uniformsId\(plan\.asks\.data\(\), asked, plan\.answers\.data\(\), plan\.found\.get\(\), plan\.batch\);/);
  srcMatch(scene, /plan\.asks\.push_back\(UniformAsk\{ mem\.id, mem\.m->reflection\.uniforms\[mem\.ui\]\.name \}\);/);
  srcMatch(bind, /inputs\.uniformId\(id, name, v\)/);
  srcMatch(body(scene, 'std::shared_ptr<Module> loadModule(const std::string& rel)'), /m->uniformIds\.push_back\(names\.intern\(u\.name\)\);/);
  // The per-draw loop no longer filters every uniform of both modules by (group, binding).
  srcNoMatch(bind, /u\.group != g \|\| u\.binding != b\.binding/);
  srcNoMatch(scene, /lastBlocks|std::set<std::string, std::less<>> everSet/);
  // A miss builds its strings once, not per draw (17720 missing uniforms and 9451 missing
  // textures a frame at balmora-port each built a key and a line before logOnce said "seen").
  // OT3-982: the miss is classified then too, its kind cached (uniformLogged holds kind + 1; the
  // texture's in missKinds under the same key), and every miss is counted by name id.
  srcMatch(bind, /std::uint8_t& seen = m->uniformLogged\[ui\];\s*if \(!seen\)\s*\{\s*const MissKind kind = classifyMiss\(inputs\.glBinding\(u\.name\)\);\s*seen = [^;]+;\s*logOnce\("uniform:"/);
  srcMatch(bind, /noteMiss\(false, static_cast<MissKind>\(seen - 1\), id\);/);
  srcMatch(bind, /const MissKind kind = missKinds\.get\(omw::wg::perf::mixKey\(/);
  srcMatch(bind, /if \(firstMiss\)\s*\{\s*UniformValue uv;/);
  srcMatch(bind, /noteMiss\(true, kind, id\);/);
  // A sampler named as its texture reuses the texture's unit and source.
  srcMatch(bind, /memo\[k\]\.id == id && memo\[k\]\.reflected == s\.unit/);

  const hpp = read('wgpu_scene.hpp');
  srcMatch(hpp, /virtual bool uniformId\(std::uint32_t id, std::string_view name, UniformValue& out\) const\s*\{\s*\(void\)id;\s*return uniform\(name, out\);/);

  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  const prog = body(bridge, 'const osg::Uniform* programUniform(const osg::State& state, const UniformName& name)');
  srcMatch(prog, /pcp->getUniformLocation\(name\.osgId\)/, 'the location by OSG\'s name id, not by string');
  srcMatch(bridge, /omw::wg::perf::IdSlots<UniformName> gUniformNames;/);
  // (5e0d6f72 follow-up: the record carries its id, the key of the per-program slots.)
  srcMatch(bridge, /return lookup\(gUniformNames\.get\(id,\s*\[&\] \{\s*UniformName n = makeUniformName\(name\);\s*n\.sceneId = id;\s*return n;\s*\}\),\s*out\);/);
  // The builtin matrices are an enum switch, not four string compares per ask.
  srcMatch(body(bridge, 'bool lookup(const UniformName& n, UniformValue& out, const ProgramAsks* asks = nullptr,'), /if \(n\.builtin != BuiltinUniform::None\)\s*return builtin\(n\.builtin, out\);/);
  srcMatch(body(bridge, 'bool builtin(BuiltinUniform b, UniformValue& out) const'), /switch \(b\)/);
  srcNoMatch(bridge, /programUniform\(mState, std::string\(name\)\)|leafUniform\(mState, std::string\(name\)/);
  // The subclasses' own values go through special(), asked first on both paths: a subclass that
  // overrode uniform() would be bypassed by the scene's uniformId() path.
  for (const cls of ['CompositeInputs', 'PostInputs']) {
    const c = body(bridge, `class ${cls} : public StateInputs`);
    srcMatch(c, /bool special\(std::string_view name, UniformValue& out\) const override/, cls);
    srcNoMatch(c, /bool uniform\(std::string_view/, `${cls} must not override uniform()`);
  }
  const si = body(bridge, 'class StateInputs : public DrawInputs');
  srcMatch(si, /bool uniformId\(std::uint32_t id, std::string_view name, UniformValue& out\) const override\s*\{\s*if \(special\(name, out\)\)/);
  srcMatch(si, /bool uniform\(std::string_view name, UniformValue& out\) const override\s*\{\s*if \(special\(name, out\)\)/);
});

test('OT3-983: a render pass skips set* calls for what it already has bound, and the cache forgets on every release', opts, () => {
  const scene = read('wgpu_scene.cpp');
  const draw = body(scene, 'bool Scene::draw(const DrawSource& draw)');
  // Before: setPipeline per draw (the "current" pipeline was a per-draw local), the constant
  // attribute and both geometry slots per draw, setIndexBuffer per primitive.
  srcNoMatch(draw, /WGPURenderPipeline current = nullptr;/);
  // (OT3-1017: through the scene pass's recorder, I.passSet*, which issues or records the call.)
  srcMatch(draw, /if \(I\.encState\.pipeline\(pipe\)\)\s*I\.passSetPipeline/);
  for (const slot of ['PerVertexBuffer', 'PerDrawBuffer', 'ConstantBuffer', 'PerInstanceBuffer'])
    srcMatch(draw, new RegExp(`I\\.encState\\.vertexBuffer\\(${slot}, [^)]*\\)\\)\\s*I\\.passSetVertexBuffer\\(${slot},`), slot);
  // (OT3-1020: the primitive set's own buffer or its format's index arena, I.indexBufferOf.)
  srcMatch(draw, /WGPUBuffer indices = I\.indexBufferOf\(\*ib\);\s*if \(I\.encState\.indexBuffer\(indices, .*WGPU_WHOLE_SIZE\)\)\s*I\.passSetIndexBuffer/);
  const set = (draw.match(/I\.passSet(Pipeline|VertexBuffer|IndexBuffer)\(/g) ?? []).length;
  const guarded = (draw.match(/I\.encState\.(pipeline|vertexBuffer|indexBuffer)\(/g) ?? []).length;
  assert.equal(guarded, set, 'every pipeline / vertex / index set in Scene::draw is guarded');
  const bind = body(scene, 'bool bindResources(const Program& prog, const DrawInputs& inputs');
  srcMatch(bind, /if \(encState\.bindGroup\(g, bg, dynamicOffsets\.data\(\), dynamicOffsets\.size\(\)\)\)\s*passSetBindGroup/);
  // Every new pass encoder starts empty; a released buffer or bind group may come back at its address.
  const passes = (scene.match(/I\.pass = wgpuCommandEncoderBeginRenderPass\(I\.encoder, &d\);\n\s*I\.encState\.reset\(\);/g) ?? []).length;
  assert.equal(passes, (scene.match(/I\.pass = wgpuCommandEncoderBeginRenderPass/g) ?? []).length);
  srcMatch(body(scene, 'void dropBindGroups()'), /encState\.reset\(\);/);
  srcMatch(body(scene, 'void purgeReleasedViews()'), /encState\.reset\(\);/);
  srcMatch(body(scene, 'void releaseBuffer(WGPUBuffer b)'), /bufGraveyard\.drop\(b, frameOpen\);\s*encState\.reset\(\);/);
  // Vertex and index buffers the pass may hold are released only through releaseBuffer (the rings
  // are consolidated at the frame start, before any pass).
  const bare = scene.split('\n').filter((l) => /wgpuBufferRelease\(/.test(l) && !/wgpuBufferRelease\(b\);/.test(l));
  assert.deepEqual(bare, [], 'no other bare wgpuBufferRelease');
});

test('OT3-983: a uniform block with the bytes it already put in this frame\'s ring binds that slice again', opts, () => {
  const bind = body(read('wgpu_scene.cpp'), 'bool bindResources(const Program& prog, const DrawInputs& inputs');
  // OT3-1023: "the same bytes" is the members' writes saying no byte changed (wg_uniforms.hpp), which
  // is what the full-block memcmp said.
  srcMatch(bind, /if \(plan\.memo\.reusable\(frameSerial, !changed\)\)/);
  srcMatch(bind, /\+\+perf\.uniformBlocksReused;/);
  srcMatch(bind, /plan\.memo\.remember\(frameSerial, chunk, offset\);/);
  // The serial, not OSG's frame number: a screenshot renders a second scene frame with the same
  // number, and the ring rewinds at every beginFrame.
  srcMatch(body(read('wgpu_scene.cpp'), 'bool Scene::beginFrame(std::uint64_t frameNumber)'), /\+\+I\.frameSerial;/);
});

test('OT3-983: a texture released by streaming drops only the bind groups naming its views, purged before the next lookup', opts, () => {
  const scene = read('wgpu_scene.cpp');
  // Before: forgetObject and a replaced texture version called dropBindGroups(): every bind group
  // of the scene recreated after any texture release.
  const forget = body(scene, 'void Scene::forgetObject(const void* id)');
  srcMatch(forget, /I\.releaseTexKeepingBindGroups\(it->second\);\s*I\.textures\.erase\(it\);/);
  srcNoMatch(forget.slice(0, forget.indexOf('vertexBuffers')), /dropBindGroups/);
  const tex = body(scene, 'const Tex* textureFor(const TextureSource* src)');
  srcMatch(tex, /if \(it != textures\.end\(\)\)\s*releaseTexKeepingBindGroups\(it->second\);/);
  srcNoMatch(tex, /dropBindGroups/);
  const keep = body(scene, 'void releaseTexKeepingBindGroups(Tex& t)');
  srcMatch(keep, /releasedViews\.insert\(reinterpret_cast<std::uintptr_t>\(t\.view\)\);/);
  srcMatch(keep, /releasedViews\.insert\(reinterpret_cast<std::uintptr_t>\(t\.attachView\)\);/);
  // Purged right before the lookup: a view created in this bind (textureFor) may reuse a released address.
  // (OT3-1029 round 11: the lookup is bindGroupFor, shared with Scene::drawKept.)
  srcMatch(body(scene, 'bool bindResources(const Program& prog, const DrawInputs& inputs'), /const WGPUBindGroup bg = bindGroupFor\(prog, g, info, key, entries\);/);
  const bind = body(scene, 'WGPUBindGroup bindGroupFor(const Program& prog, std::uint32_t g, const BindGroupLayoutInfo& info,');
  // (OT3-1023: the program group's memo first, stale once any bind group was released.)
  srcMatch(bind, /purgeReleasedViews\(\);\s*WGPUBindGroup bg;[\s\S]*?Program::GroupMemo& gm = prog\.groupMemos\[g\];[\s\S]*?else if \(auto it = bindGroups\.find\(key\);/);
});

test('OT3-983: a draw of unchanged geometry reuses its layout, the pipeline key is encoded once, a run of one material skips the module lookups', opts, () => {
  const scene = read('wgpu_scene.cpp');
  const draw = body(scene, 'bool Scene::draw(const DrawSource& draw)');
  // Before: buildGeometry (a dozen std::vectors and the interleave plans) ran on every draw, even
  // when the cached buffer was current; now only for an upload or a streamed draw.
  srcMatch(draw, /if \(upload\)\s*\{\s*Impl::GeometryLayout& L = draw\.dynamic \? I\.scratchLayout : cached\.layout;\s*L\.clear\(\);\s*if \(!I\.buildGeometry\(draw, L, &vbytes, &dbytes, &ibytes, vertexCount\)\)/);
  assert.equal((draw.match(/buildGeometry\(/g) ?? []).length, 1);
  srcMatch(draw, /else\s*vertexCount = cached\.vertexCount;/);
  srcMatch(draw, /cached\.version = ~draw\.geometryVersion; \/\/ the next draw builds it again/);
  srcNoMatch(draw, /std::vector<std::uint8_t> vbytes, dbytes, ibytes;/);
  // (OT3-1029 round 8: built only for a draw without a kept record, after the record's branch.)
  srcMatch(draw, /PipelineKey& key = I\.scratchKey;[^\n]*\n[\s\S]*?\n\s*key\.attributes\.clear\(\);/);
  // Pipelines: one encode per primitive, compared as bytes (hash() and operator== encoded both
  // keys: 1 + 2 per bucket entry).
  const pipe = body(scene, 'WGPURenderPipeline pipelineFor(const PipelineKey& key, const Program& prog, PipelineNeed need)');
  // (5e0d6f72 follow-up: into kept capacity, PipelineKey::encodeInto, not a fresh vector.)
  assert.equal((pipe.match(/\.encode(Into)?\(/g) ?? []).length, 1);
  srcNoMatch(pipe, /key\.hash\(\)|k == key\b/);
  srcMatch(pipe, /if \(slot\.key == scratchKeyBytes\)/);
  // The previous draw's modules and program, keyed by both shader ids and the clip variant;
  // forgotten with any OSG object (a new shader can reuse the address).
  srcMatch(draw, /pm\.vsId == draw\.vertex\.id && pm\.fsId == draw\.fragment\.id\s*&& pm\.clip == clipHw/);
  srcMatch(body(scene, 'void Scene::forgetObject(const void* id)'), /I\.programMemo = Impl::ProgramMemo\(\);/);
  // The water clip line no longer builds two strings per draw of a clipped pass.
  srcMatch(draw, /if \(!I\.clipLogged\[m\]\)/);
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
  srcMatch(bridge, /#include <components\/terrain\/terraindrawable\.hpp>/);
  srcMatch(bridge, /, mReadback\(original && isReadbackCallback\(\*original\)\)/);
  srcMatch(body(bridge, 'void drawImplementation(osg::RenderInfo& info, const osg::Drawable* drawable) const override'), /if \(mReadback\)/);
});

test('OT3-983 (11-30): a draw asks only for the uniforms GL reads, finds its shaders by GL program, and reuses its DrawSource; ShaderSource holds views', opts, () => {
  const scene = read('wgpu_scene.cpp');
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  // A uniform the GL compiler dropped is not asked for (the GL verdict once per program and
  // module, GlBindingCache), wgsl-prep's own omw_wg* uniforms always are (scene_logic skipUniformAsk).
  const bind = body(scene, 'bool bindResources(const Program& prog, const DrawInputs& inputs, WGPURenderPassEncoder rp,');
  // OT3-1023: the verdict is kept in the member's plan (BlockPlan::Member::gl), asked until known.
  // OT3-1025: the verdicts make the block's batch (listBlock), rebuilt while one is unknown.
  const list = body(scene, 'void listBlock(BlockPlan& plan, const DrawInputs& inputs)');
  const skip = list.indexOf('if (mem.gl == static_cast<std::uint8_t>(GlBinding::Inactive) && !mem.webgpuOnly)');
  assert.ok(skip > 0 && skip < list.indexOf('plan.asks.push_back('), 'the GL verdict before the ask is listed');
  srcMatch(list, /if \(mem\.gl == 0\)\s*mem\.gl = static_cast<std::uint8_t>\(inputs\.glBinding\(mem\.m->reflection\.uniforms\[mem\.ui\]\.name\)\);/);
  srcMatch(list, /if \(mem\.gl == 0\)\s*\+\+plan\.unknown;/);
  srcMatch(bind, /if \(!plan\.listed \|\| plan\.unknown\)\s*(?:\{[^{}]*?)?listBlock\(plan, inputs\);/);
  srcMatch(scene, /mem\.webgpuOnly = uniformReadByWebGpuOnly\(u\.name\);/);
  // The shader records of a draw by its PerContextProgram (no define string built per draw),
  // checked against the program's shaders and the PCP's define string, dropped with a shader.
  const sources = body(bridge, 'bool programSources(osg::State& state, DrawSource& d)');
  srcMatch(sources, /gLastShaders->matches\(\*pcp, vs, fs\)/);
  srcMatch(sources, /ProgramShaders& p = gProgramShaders\[pcp\];/);
  assert.ok(sources.indexOf('shaderInfo(vs, state)') > sources.indexOf('if (!p.matches(*pcp, vs, fs))'), 'shaderInfo only for a new PCP');
  srcMatch(bridge, /return vs == v && fs == f && defines == pcp\.getDefineString\(\);/);
  srcMatch(bridge, /forgetProgramShaders\(object\); \/\/ OT3-983: before its records go/);
  // No per-draw std::string copies of the shader's names.
  const hpp = read('wgpu_scene.hpp');
  const ss = hpp.slice(hpp.indexOf('struct ShaderSource'), hpp.indexOf('};', hpp.indexOf('struct ShaderSource')));
  srcMatch(ss, /std::string_view templateName;/);
  srcMatch(ss, /std::string_view hash16;/);
  srcMatch(ss, /std::string_view stage;/);
  // One DrawSource for the run (its vectors keep their capacity), and a hashed watch set.
  const rec = body(bridge, 'bool Recorder::recordGeometry(osg::State& state, const osg::Geometry& g, bool dynamic)');
  srcMatch(rec, /static DrawSource scratch;/);
  srcMatch(rec, /d\.streams\.clear\(\);\s*d\.primitives\.clear\(\);/);
  srcNoMatch(rec, /^\s*DrawSource d;/m);
  srcMatch(bridge, /std::unordered_set<const void\*> mWatched;/);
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
    srcMatch(list, new RegExp(`X\\(${name}\\)`), name);
  // Never anything that creates, sizes, binds an object or queries: those must still reach GL.
  for (const name of ['glBindTexture', 'glActiveTexture', 'glBindBuffer', 'glBindFramebuffer', 'glGetUniformLocation', 'glLinkProgram', 'glTexStorage2D', 'glViewport'])
    srcNoMatch(list, new RegExp(`X\\(${name}\\)`), name);
  srcMatch(hpp, /class QuietExtensions/);

  // The direct calls: native definitions that forward unless quiet (wg_readpixels.cpp's mechanism).
  const cpp = read('wg_glquiet.cpp');
  for (const [name, args] of [['glEnable', 'cap'], ['glDisable', 'cap'], ['glDepthFunc', 'func'], ['glDepthMask', 'flag'],
    ['glDepthRangef', 'n, f'], ['glCullFace', 'mode'], ['glFrontFace', 'mode'], ['glColorMask', 'r, g, b, a'],
    ['glPolygonOffset', 'factor, units'], ['glBlendFunc', 'sfactor, dfactor'], ['glStencilFunc', 'func, ref, mask'],
    ['glStencilOp', 'fail, zfail, zpass'], ['glStencilMask', 'mask'], ['glLineWidth', 'width']])
    srcMatch(cpp, new RegExp(`void ${name}\\([^)]*\\)\\s*\\{\\s*OMW_WG_QUIET_DIRECT\\(emscripten_${name}\\(${args}\\)\\);`), name);
  srcMatch(cpp, /if \(gStateQuiet\)\s*\\\s*\{\s*\\\s*\+\+omw::wg::glquiet::gSkippedStateCalls;\s*\\\s*return;/);
  // Quiet from the install on, loud again on a loss.
  srcMatch(cpp, /gInstalled = true;\s*gStateQuiet = true;/);
  srcMatch(body(cpp, 'void hiddenGlLoud()'), /gStateQuiet = false;/);
  srcMatch(body(cpp, 'bool hiddenGlQuiet()'), /return gStateQuiet;/);

  // The bridge swaps the context's GLExtensions pointers at each frame start and each swap.
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  srcMatch(bridge, /omw::wg::glquiet::QuietExtensions<osg::GLExtensions> gQuietExtensions;/);
  const sync = body(bridge, 'void syncGlQuiet(osg::State* state)');
  srcMatch(sync, /osg::GLExtensions::Get\(state->getContextID\(\), false\)/);
  srcMatch(sync, /gQuietExtensions\.silence\(\*ext\);/);
  srcMatch(sync, /gQuietExtensions\.restore\(\*ext\);/);
  srcMatch(body(bridge, 'bool Recorder::ensureFrame(osg::RenderInfo& info)'), /syncGlQuiet\(&state\);/);
  srcMatch(body(bridge, 'void swapBuffersImplementation(osg::GraphicsContext* gc) override'), /syncGlQuiet\(gc->getState\(\)\);/);

  // Counted per frame on the perf line.
  const perf = read('wg_perf.hpp');
  srcMatch(perf, /std::uint64_t glSkipped = 0;/);
  srcMatch(perf, /opaqueDepth=%\.2f glSkipped=%\.1f osgFinds=%\.1f "/);
  const end = body(read('wgpu_scene.cpp'), 'void Scene::endFrame()');
  srcMatch(end, /I\.perf\.glSkipped = glSkipped - I\.glSkippedSeen;/);
  srcMatch(end, /globalThis\.__omwWgpuPerf\.glSkipped = \$0;/);
});

test('OT3-983 (b7c67860): the bridge casts state attributes by dynamic type and builds the draw matrices on first ask', opts, () => {
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  // glStateOf: nine dynamic_casts per draw before (osg::Object's virtual base: the runtime's slow path).
  srcMatch(body(bridge, 'GlDrawState glStateOf(const osg::State& state)'), /return glStateFrom\(StateReads::of\(state\)\);/); // OT3-2587
  const gs = body(bridge, 'GlDrawState glStateFrom(Reads& r)');
  srcNoMatch(gs, /dynamic_cast/);
  for (const c of ['blendFunc', 'blendEquation', 'depth', 'autoDepth', 'cullFace', 'frontFace', 'colorMask', 'polygonOffset'])
    srcMatch(gs, new RegExp(`gCasts\\.${c}\\.cast\\(`), c);
  srcMatch(bridge, /Cache<SceneUtil::AutoDepth, osg::Depth> autoDepth;/);
  srcNoMatch(body(bridge, 'std::uint32_t attribDivisor(const osg::State* state, unsigned index)'), /dynamic_cast/);
  const si = body(bridge, 'class StateInputs : public DrawInputs');
  srcNoMatch(si, /dynamic_cast/);
  srcMatch(si, /gCasts\.clipControl\.cast\(/);
  srcMatch(si, /gCasts\.texture\.cast\(a\)/);
  // The cull visitor asks twice per culled drawable whether it has the recorder's callback.
  srcNoMatch(bridge, /dynamic_cast<RecorderCallback\*>/);
  srcMatch(bridge, /class RecorderCallback final : public osg::Drawable::DrawCallback/);
  srcMatch(bridge, /typeid\(\*cb\) == typeid\(RecorderCallback\) \? static_cast<RecorderCallback\*>\(cb\) : nullptr/);

  // The constructor copies the two matrices and computes nothing (before: remap, a matrix product,
  // an inverse and 57 double->float conversions per draw, asked or not).
  const ctor = si.slice(si.indexOf('StateInputs(osg::State& state, const PassConvention& conv)'), si.indexOf('static void remap('));
  srcNoMatch(ctor, /invert|remap\(|toFloats|\* proj/);
  srcMatch(ctor, /mModelViewD\(state\.getModelViewMatrix\(\)\)/);
  srcMatch(ctor, /mProjectionGl\(state\.getProjectionMatrix\(\)\)/);
  const b = body(bridge, 'bool builtin(BuiltinUniform b, UniformValue& out) const');
  srcMatch(b, /if \(!\(mHave & kHaveMvp\)\)/);
  // OT3-1023: keyed by the 13 elements the inverse reads (not the translation).
  srcMatch(b, /mNormal = gNormalMemo\.get\(key, \[&\] \{/);
  srcMatch(body(bridge, 'const RemappedProjection& projection() const'), /remapped\(gProjectionMemo, mProjectionGl\.ptr\(\), mProjection\);/);
  // OpenMW's projectionMatrix uniform goes through its own memo (the same per camera).
  // (OT3-3491: in a function of its own, which a kept draw's shared block asks too.)
  srcMatch(body(bridge, 'bool lookup(const UniformName& n, UniformValue& out, const ProgramAsks* asks = nullptr,'), /return projectionOf\(\*u, out\);/);
  srcMatch(body(bridge, 'bool projectionOf(const osg::Uniform& u, UniformValue& out) const'), /remapped\(gProjectionUniformMemo, gl, mProjectionUniform\)/);
});

test('OT3-983 (b7c67860): a draw binds the per-draw and per-vertex slots only when its pipeline reads them', opts, () => {
  const draw = body(read('wgpu_scene.cpp'), 'bool Scene::draw(const DrawSource& draw)');
  // (OT3-1029 round 8: a recorded draw has `reads` from its record.)
  srcMatch(draw, /(const std::uint32_t )?reads = vertexBuffersRead\(key\.attributes\);/);
  srcMatch(draw, /if \(readsVertexBuffer\(reads, PerVertexBuffer\) && I\.encState\.vertexBuffer\(PerVertexBuffer,/);
  srcMatch(draw, /if \(readsVertexBuffer\(reads, PerDrawBuffer\) && I\.encState\.vertexBuffer\(PerDrawBuffer,/);
  // An unread slot is a hole in the pipeline (stepMode Undefined, no attributes): nothing to bind.
  const scene = read('wgpu_scene.cpp');
  const pipe = scene.slice(scene.indexOf('WGPURenderPipeline pipelineFor('), scene.indexOf('void dumpDraw('));
  srcMatch(pipe, /buffers\[b\]\.stepMode = attrs\[b\]\.empty\(\) \? WGPUVertexStepMode_Undefined/);
});

test('OT3-983 (5e0d6f72 follow-up): a uniform ask finds its program location and last-applied entry once per program link, not by two std::map searches', opts, () => {
  // b7c67860: ~36 asks a draw after skipUniformAsk, each PerContextProgram::getUniformLocation (a
  // std::map<nameID>) and the last-applied list (a std::map<location>): ~70 tree walks a draw.
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  const pu = body(bridge, 'const osg::Uniform* programUniform(const osg::State& state, const UniformName& name)');
  // OT3-1025: the owner's slots found once (OwnerSlots::of; uniformsId: once a batch), then each id (in).
  const fast = pu.indexOf('slotUniform(ProgramAsks{ pcp, gPcpUniforms.of(pcp, gLinkCounter.links()) }, name, token)');
  assert.ok(fast > 0, 'per-program slots by the scene name id, in the link epoch');
  assert.ok(fast < pu.indexOf('const GLint location = pcp->getUniformLocation(name.osgId);'), 'before the searching path');
  const su = body(bridge, 'const osg::Uniform* slotUniform(const ProgramAsks& a, const UniformName& name, std::uint64_t& token');
  srcMatch(su, /PcpUniform& slot = gPcpUniforms\.in\(a\.slots, name\.sceneId, fresh\);/);
  srcMatch(su, /if \(fresh\)\s*\{\s*slot\.location = a\.pcp->getUniformLocation\(name\.osgId\);/);
  srcMatch(su, /slot\.applied\.find\(appliedListOf\(a\.pcp\), static_cast<unsigned int>\(slot\.location\)\)/);
  srcMatch(pu, /name\.sceneId != omw::wg::perf::NameTable::kNone && gLinkCounter\.installed\(\)/);
  srcMatch(bridge, /omw::wg::perf::OwnerSlots<PcpUniform> gPcpUniforms;/);
  srcMatch(bridge, /omw::wg::glquiet::LinkCounter<osg::GLExtensions> gLinkCounter;/);
  // The id reaches the name record; the counter is installed at a frame start; a GL-path draw (whose
  // DebugCustomDraw may resetAppliedUniforms without a link) moves the epoch.
  srcMatch(body(bridge, 'bool uniformId(std::uint32_t id, std::string_view name, UniformValue& out) const override'), /n\.sceneId = id;/);
  const ef = body(bridge, 'bool Recorder::ensureFrame(osg::RenderInfo& info)');
  srcMatch(ef, /if \(!gLinkCounter\.installed\(\)\)\s*if \(osg::GLExtensions\* ext = osg::GLExtensions::Get\(state\.getContextID\(\), false\)\)\s*if \(gLinkCounter\.install\(\*ext\)\)/);
  const cb = body(bridge, 'void drawImplementation(osg::RenderInfo& info, const osg::Drawable* drawable) const override');
  assert.ok(cb.indexOf('LinkCounter<osg::GLExtensions>::bump();') > cb.indexOf('if (Scene::instance().ready())'), 'bumped on the GL path');
  // The counter wraps glLinkProgram and glProgramBinary (PerContextProgram::linkProgram's two calls).
  const hpp = read('wg_glquiet.hpp');
  const lc = hpp.slice(hpp.indexOf('class LinkCounter'), hpp.indexOf('static inline std::uint64_t sLinks'));
  srcMatch(lc, /e\.glLinkProgram = &Link::call;/);
  srcMatch(lc, /e\.glProgramBinary = &Binary::call;/);
  srcMatch(lc, /\+\+LinkCounter::sLinks;\s*return original\(a\.\.\.\);/);
});

test('OT3-983 (5e0d6f72 follow-up): glStateOf, the clip control, the texture units and the divisors read osg::State through kept stack nodes', opts, () => {
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  // ~20 State::getLastApplied* calls a draw, each out of line with a std::map find.
  srcMatch(body(bridge, 'GlDrawState glStateOf(const osg::State& state)'), /return glStateFrom\(StateReads::of\(state\)\);/); // OT3-2587
  const gs = body(bridge, 'GlDrawState glStateFrom(Reads& r)');
  srcNoMatch(gs, /state\.getLastApplied/);
  assert.equal((gs.match(/r\.mode\(r\./g) ?? []).length, 5);
  assert.equal((gs.match(/r\.attribute\(r\./g) ?? []).length, 7);
  const si = body(bridge, 'class StateInputs : public DrawInputs');
  srcNoMatch(si, /getLastAppliedAttribute|getLastAppliedTextureAttribute/);
  srcMatch(si, /StateReads::of\(mState\)\.texture\(unit\)/);
  srcMatch(si, /reads\.attribute\(reads\.clipControl, osg::StateAttribute::CLIPCONTROL\)/);
  srcMatch(body(bridge, 'std::uint32_t attribDivisor(const osg::State* state, unsigned index)'), /StateReads::of\(\*state\)\.divisor\(index\)/);
  // The same answers as State's calls: the stack's last applied value / attribute, false / null without one.
  const sr = bridge.slice(bridge.indexOf('class StateReads'), bridge.indexOf('// ---- OT3-983 (b7c67860 follow-up): the per-draw matrices'));
  srcMatch(sr, /return ms && ms->last_applied_value;/);
  srcMatch(sr, /return as \? as->last_applied_attribute : nullptr;/);
  srcMatch(sr, /using ModeMemo = omw::wg::perf::FindMemo<StateAccess::Modes>;/);
  // Every memo starts over at each frame start (State::releaseGLObjects can only clear between frames).
  srcMatch(body(bridge, 'bool Recorder::ensureFrame(osg::RenderInfo& info)'), /StateReads::of\(state\)\.reset\(\);/);
  // The composite-map set is hashed (asked for every texture of every draw).
  srcMatch(bridge, /std::unordered_set<const osg::Texture\*> gCompositeTextures;/);
});

test('OT3-983 (5e0d6f72 follow-up): a cached geometry keeps its pipeline attribute list per vertex module; the previous primitive\'s pipeline is found by its key bytes', opts, () => {
  const scene = read('wgpu_scene.cpp');
  const draw = body(scene, 'bool Scene::draw(const DrawSource& draw)');
  srcMatch(draw, /if \(ap\.valid && ap\.vertexModule == vs->pathHash && ap\.instanced == instanced\)/);
  assert.ok(draw.indexOf('key.attributes = plan->attributes;') < draw.indexOf('for (const ReflectedVertexInput& in : vs->reflection.inputs)'));
  // Dropped with every upload of the geometry (a new layout), never kept for streamed geometry.
  srcMatch(draw, /for \(Impl::VertexBuf::AttributePlan& ap : cached\.plans\)\s*ap\.valid = false; \/\/ a new layout/);
  srcMatch(draw, /if \(!draw\.dynamic\)\s*for \(Impl::VertexBuf::AttributePlan& ap : cached\.plans\)/);
  const pipe = body(scene, 'WGPURenderPipeline pipelineFor(const PipelineKey& key, const Program& prog, PipelineNeed need)');
  srcMatch(pipe, /key\.encodeInto\(scratchKeyBytes\);\s*if \(const WGPURenderPipeline\* last = lastPipeline\.get\(scratchKeyBytes\)\)/);
  assert.ok(pipe.indexOf('lastPipeline.get(') < pipe.indexOf('wordHash('), 'the memo before the hash'); // OT3-1029: 8 bytes a step
  assert.equal((pipe.match(/lastPipeline\.remember\(scratchKeyBytes, (slot\.pipeline|p)\);/g) ?? []).length, 2, 'found and created');
  srcNoMatch(scene, /scratchKeyBytes = key\.encode\(\);/);
  // Counted on the perf line and in __omwWgpuPerf.
  const end = body(scene, 'void Scene::endFrame()');
  srcMatch(end, /I\.perf\.osgFinds = omw::wg::perf::gOsgFinds - I\.osgFindsSeen;/);
  srcMatch(end, /osgFinds: \$0, plans: \$1, keyMemo: \$2/);
});

// ---- OT3-1017: the scene pass's encoder calls, recorded and replayed by one JS call -------------------

/** The body of an EM_JS from its head to the brace closing it (the C preprocessor makes it one line). */
function emJsBody(src: string, head: string): string {
  const at = src.indexOf(head);
  assert.ok(at >= 0, `missing: ${head}`);
  let depth = 1;
  let i = at + head.length;
  const start = i;
  for (; i < src.length && depth > 0; ++i) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') depth--;
  }
  return src.slice(start, i - 1);
}

type Replay = (passPtr: bigint | number, wordsPtr: bigint | number, count: number) => number;

/** The replay as the browser runs it: emdawnwebgpu's object table and enum table, the wasm heap. */
function replayer(objects: Map<number, unknown>, heap: Uint32Array, webgpu = true) {
  const src = read('wgpu_scene.cpp');
  const oneLine = emJsBody(src, 'EM_JS(int, omw_wg_pass_replay_js, (const void* passPtr, const void* wordsPtr, int count), {')
    .replace(/\s*\n\s*/g, ' ');
  assert.ok(!/\/\/|\/\*/.test(oneLine), 'no comments inside the EM_JS body');
  const WebGPU = webgpu ? { getJsObject: (p: number) => (p ? objects.get(p) : undefined), IndexFormat: [undefined, 'uint16', 'uint32'] } : undefined;
  const fn = new Function('WebGPU', 'wasmMemory', `return function (passPtr, wordsPtr, count) { ${oneLine} };`)(WebGPU, { buffer: heap.buffer });
  return fn as Replay;
}

/** A pass that logs each call the way the direct path's emdawnwebgpu wrappers would make it. */
function fakePass(log: string[]) {
  const name = (o: any) => (o && o.name) || String(o);
  return {
    setPipeline: (p: unknown) => log.push(`pipeline ${name(p)}`),
    setBindGroup: (...a: any[]) => log.push(a.length === 2 ? `group ${a[0]} ${name(a[1])}` :
      `group ${a[0]} ${name(a[1])} ${Array.from((a[2] as Uint32Array).subarray(a[3], a[3] + a[4])).join(' ')}`),
    setVertexBuffer: (s: number, b: unknown, o: number, z: number | undefined) => log.push(`vertex ${s} ${name(b)} ${o} ${z}`),
    setIndexBuffer: (b: unknown, f: string, o: number, z: number | undefined) => log.push(`index ${name(b)} ${f} ${o} ${z}`),
    draw: (...a: number[]) => log.push(`draw ${a.join(' ')}`),
    drawIndexed: (...a: number[]) => log.push(`drawIndexed ${a.join(' ')}`),
    setViewport: (...a: number[]) => log.push(`viewport ${a.join(' ')}`),
    beginOcclusionQuery: (q: number) => log.push(`beginQuery ${q}`),
    endOcclusionQuery: () => log.push('endQuery'),
  };
}

test('OT3-1017: the replay makes exactly the calls of the direct path, in order, from the recorded words (wg_perf.hpp PassCommands format)', opts, () => {
  const heap = new Uint32Array(1024);
  const f32 = new Float32Array(heap.buffer);
  const PASS = 0x100, PIPE = 0x1234, GROUP = 0x1_8000_0010, VBUF = 0x40, IBUF = 0x80; // GROUP above 4 GiB (MEMORY64)
  const log: string[] = [];
  const objects = new Map<number, unknown>([[PASS, fakePass(log)], [PIPE, { name: 'P' }], [GROUP, { name: 'G' }], [VBUF, { name: 'V' }], [IBUF, { name: 'I' }]]);
  const lo = (v: number) => v % 2 ** 32, hi = (v: number) => Math.floor(v / 2 ** 32);
  const W: number[] = [];
  const at = 64; // word index of the list in the heap
  const vp = [0, 0, 1280, 720.5, 0, 1];
  W.push(7, 0, 0, 0, 0, 0, 0);
  W.push(1, lo(PIPE), hi(PIPE));
  W.push(2, 0, lo(GROUP), hi(GROUP), 2, 256, 0xffffff00);
  W.push(2, 1, lo(GROUP), hi(GROUP), 0);
  W.push(3, 0, VBUF, 0, 0, 0, 0xffffffff, 0xffffffff);
  W.push(3, 3, VBUF, 0, 512, 0, 16, 0);
  W.push(4, IBUF, 0, 1, 0, 0, 0xffffffff, 0xffffffff);
  W.push(8, 7);
  W.push(6, 36, 1, 0, (-4) >>> 0, 0);
  W.push(9);
  W.push(5, 3, 2, 1, 0);
  heap.set(W, at);
  vp.forEach((v, k) => { f32[at + 1 + k] = v; });
  const replay = replayer(objects, heap);
  // emdawnwebgpu passes MEMORY64 pointers as BigInt to an EM_JS: both forms work.
  assert.equal(replay(BigInt(PASS), BigInt(at * 4), W.length), 11);
  assert.deepEqual(log, ['viewport 0 0 1280 720.5 0 1', 'pipeline P', 'group 0 G 256 4294967040', 'group 1 G',
    'vertex 0 V 0 undefined', 'vertex 3 V 512 16', 'index I uint16 0 undefined', 'beginQuery 7', 'drawIndexed 36 1 0 -4 0',
    'endQuery', 'draw 3 2 1 0']);
  // Refused, never half-read: an unknown op, a command cut short, offsets past the end; nothing called.
  log.length = 0;
  heap.set([42], 0);
  assert.equal(replay(PASS, 0, 1), -4);
  assert.equal(replay(PASS, at * 4, 2), -4, 'the viewport cut after its first value');
  heap.set([2, 0, lo(GROUP), hi(GROUP), 3, 256], 0);
  assert.equal(replay(PASS, 0, 6), -4);
  assert.deepEqual(log, []);
  // No emdawnwebgpu table (-1), no such pass (-2), a call that throws (-3, named once): the scene turns batching off.
  assert.equal(replayer(objects, heap, false)(PASS, at * 4, W.length), -1);
  assert.equal(replay(0x999, at * 4, W.length), -2);
  objects.set(PASS, { ...fakePass(log), setPipeline: () => { throw new TypeError('bad pipeline'); } });
  const g = globalThis as { __omwWgpuReplayError?: string };
  delete g.__omwWgpuReplayError;
  const err = console.error;
  console.error = () => {};
  try {
    assert.equal(replay(PASS, at * 4, W.length), -3);
  } finally {
    console.error = err;
  }
  srcMatch(g.__omwWgpuReplayError ?? '', /bad pipeline/);
  delete g.__omwWgpuReplayError;
});

test('OT3-1017: every call on the scene pass goes through its recorder, which replays before the pass ends and before any handle it holds is released', opts, () => {
  const scene = read('wgpu_scene.cpp');
  // Before: Scene::draw, bindResources and beginPass called emdawnwebgpu on I.pass directly (one
  // wasm -> JS crossing per call). Now the only such calls are the direct fallback of the pass* methods.
  const calls = /wgpuRenderPassEncoder(Set\w+|Draw\w*|BeginOcclusionQuery|EndOcclusionQuery)\(/g;
  const methods = scene.slice(scene.indexOf('// ---- OT3-1017: the scene pass\'s encoder calls'), scene.indexOf('// ---- shader modules'));
  assert.equal((methods.match(calls) ?? []).length, 9, 'pipeline, bind group, vertex, index, draw, drawIndexed, viewport, query begin/end');
  for (const m of methods.matchAll(/void pass(\w+)\([^)]*\)\s*\{\s*if \(batching\(\)\)\s*passCmds\.\w+\([^;]*\);\s*else\s*wgpuRenderPassEncoder(\w+)\(pass,/g))
    assert.equal(m[1], m[2], `pass${m[1]} records or issues the same call`);
  assert.equal([...methods.matchAll(/void pass(\w+)\(/g)].length, 9);
  const outside = scene.replace(methods, '');
  const stray = (outside.match(new RegExp(`${calls.source.replace('\\(', '\\((I\\.)?pass\\b')}`, 'g')) ?? []);
  assert.deepEqual(stray, [], 'no direct call on the scene pass outside its recorder');
  // Replayed before the pass ends, before a buffer or bind group it may name is released, and when full.
  const end = body(scene, 'void Scene::endPass()');
  assert.ok(end.indexOf('I.flushPass();') >= 0 && end.indexOf('I.flushPass();') < end.indexOf('wgpuRenderPassEncoderEnd(I.pass);'));
  srcMatch(body(scene, 'void releaseBuffer(WGPUBuffer b)'), /flushPass\(\);[^\n]*\n\s*bufGraveyard\.drop\(b, frameOpen\);/);
  srcMatch(body(scene, 'void dropBindGroups()'), /flushPass\(\);[^\n]*\n\s*for \(auto& \[k, bg\] : bindGroups\)/);
  const purge = body(scene, 'void purgeReleasedViews()');
  assert.ok(purge.indexOf('flushPass();') >= 0 && purge.indexOf('flushPass();') < purge.indexOf('wgpuBindGroupRelease'));
  srcMatch(body(scene, 'void beginRingFrame(GpuRing& r, bool bindGroupsNameIt)'), /flushPass\(\);[^\n]*\n\s*for \(WGPUBuffer b : r\.buffers\)/);
  srcMatch(body(scene, 'bool Scene::draw(const DrawSource& draw)'), /if \(I\.passCmds\.full\(\)\)\s*I\.flushPass\(\);/);
  // Every other bind group or buffer release in the scene goes through those (or is not on a pass's path).
  const releases = scene.split('\n').filter((l) => /wgpu(BindGroup|Buffer)Release\(|bufGraveyard\.drop\(/.test(l)).map((l) => l.trim());
  // (OT3-1020: the fifth, a grown-out arena buffer, goes in retireArenas after the frame's submit: no pass is open.)
  // (Finding 1041: a buffer goes through bufGraveyard, whose DestroyBuffer has the one release.)
  assert.deepEqual(releases, ['bufGraveyard.drop(b, frameOpen);', 'wgpuBindGroupRelease(bg);', 'wgpuBindGroupRelease(it->second);',
    'wgpuBufferRelease(b);', 'bufGraveyard.drop(b, frameOpen);', 'bufGraveyard.drop(b, false);']);
  srcMatch(body(scene, 'void retireArenas()'), /for \(WGPUBuffer b : a->retired\)\s*bufGraveyard\.drop\(b, false\);/);
  // A failed replay turns batching off for good (direct calls), logged once.
  const flush = body(scene, 'void flushPass()');
  srcMatch(flush, /if \(n != static_cast<int>\(calls\)\)\s*\{\s*passBatching = 0;/);
  srcMatch(flush, /\+\+perf\.passReplays;\s*perf\.passCommands \+= calls;/);
});

test('OT3-1017: batching is on unless ?wgbatch=0 or __omwWgpuBatch === false; the perf line and __omwWgpuPerf count the replays', opts, () => {
  const scene = read('wgpu_scene.cpp');
  const begin = body(scene, 'bool Scene::beginFrame(std::uint64_t frameNumber)');
  const re = /var m = (\/\[\?&\]wgbatch=\(\[01\]\)\(&\|#\|\$\)\/)\.exec/.exec(begin);
  assert.ok(re, 'the wgbatch query parameter');
  const rx = new Function(`return ${re![1]};`)() as RegExp;
  const url = (q: string) => { const m = rx.exec(q); return m ? (m[1] === '1' ? 1 : 0) : -1; };
  assert.equal(url('?renderer=webgpu&wgbatch=0'), 0);
  assert.equal(url('?wgbatch=1'), 1);
  assert.equal(url('?renderer=webgpu'), -1);
  assert.equal(url('?xwgbatch=0'), -1);
  assert.equal(url('?wgbatch=00'), -1);
  srcMatch(begin, /I\.passBatching = omw::wg::perf::passBatchingWanted\(url, flag\) \? 1 : 0;/);
  srcMatch(begin, /\[gpu\] pass command batching: %s/);
  const end = body(scene, 'void Scene::endFrame()');
  srcMatch(end, /replays: \$0, batched: \$1, batching: \$2/);
  // (OT3-1020 appends arena= and the frame split after batched=.)
  assert.ok(read('wg_perf.hpp').includes('"plans=%.1f keyMemo=%.1f replays=%.1f batched=%.1f '), 'replays= and batched= on the perf line');
  // An A/B on one bake: HARNESS_WGBATCH=0 reaches the harness container and every game page's query.
  srcMatch(readFileSync(join(ROOT, 'ci', 'jenkins', 'run-harness.sh'), 'utf8'), /for v in HARNESS_SHADERLOG [^\n]*\bHARNESS_WGBATCH\b/);
  srcMatch(readFileSync(join(ROOT, 'wasm-build', 'mp-harness.mjs'), 'utf8'),
    /if \(\/\^\[01\]\$\/\.test\(process\.env\.HARNESS_WGBATCH \?\? ''\) && opts\.rawPath === undefined && opts\.url === undefined\) extraParams \+= `&wgbatch=\$\{process\.env\.HARNESS_WGBATCH\}`;/);
});

test('OT3-1020: static geometry and index lists live in shared arenas bound once per pass; each draw starts at its firstIndex/baseVertex', opts, () => {
  const scene = read('wgpu_scene.cpp');
  srcMatch(scene, /#include "wg_arena\.hpp"/);
  // One vertex arena and one index arena per format, each at most WebGPU's default maxBufferSize.
  const arenas: [string, string][] = [['vertexArena', 'omw-vertex-arena'], ['index16Arena', 'omw-index16-arena'], ['index32Arena', 'omw-index32-arena']];
  for (const [name, label] of arenas)
    srcMatch(scene, new RegExp(`GpuArena ${name}\\{ \\{\\}, nullptr, WGPUBufferUsage_\\w+, "[^"]+", "${label}", \\d+u << 20, 256u << 20, \\{\\} \\};`), name);
  const draw = body(scene, 'bool Scene::draw(const DrawSource& draw)');
  // Before: every cached geometry had its own GPUBuffer bound per draw, every primitive set its own
  // index buffer, and every draw started at index 0 / vertex 0 of them.
  srcNoMatch(draw, /I\.passDrawIndexed\(ib->count, instances, 0, 0, 0\);/);
  srcNoMatch(draw, /vbuf = dbuf = ibuf = cached\.buffer;/);
  srcMatch(draw, /I\.passDrawIndexed\(ib->count, instances, ib->firstIndex, baseVertex, 0\);/);
  srcMatch(draw, /I\.passDraw\(p\.count, instances, p\.first \+ static_cast<std::uint32_t>\(baseVertex\), 0\);/);
  srcMatch(draw, /vbuf = dbuf = ibuf = I\.vertexBufferOf\(cached\);/);
  // The arena is bound from its start (the encoder cache skips it for the rest of the pass).
  srcMatch(draw, /if \(cached\.range\.valid\(\)\)\s*\{[^}]*voff = 0;\s*baseVertex = omw::wg::arena::baseVertexOf\(cached\.range\.offset, cached\.stride\);\s*doff = cached\.range\.offset \+ cached\.perDrawAt;\s*\+\+I\.perf\.arenaDraws;/);
  // Placed at a multiple of the stride; dynamic and instanced geometry keep the old paths.
  srcMatch(draw, /omw::wg::arena::vertexArenaEligible\(false, !layout\.perInstance\.empty\(\), layout\.vertexStride,/);
  srcMatch(draw, /I\.arenaAlloc\(I\.vertexArena, arenaSize, layout\.vertexStride\)/);
  // A geometry in the arena has no buffer of its own: it is not uploaded again every frame.
  srcMatch(draw, /const bool upload = draw\.dynamic \|\| cached\.version != draw\.geometryVersion \|\| !\(cached\.buffer \|\| cached\.range\.valid\(\)\);/);
  const idx = body(scene, 'const IndexBuf* indicesFor(const PrimitiveSource& p)');
  srcMatch(idx, /arenaAlloc\(indexArena\(b\.format\), padded, 4\)/);
  srcMatch(idx, /b\.firstIndex = omw::wg::arena::firstIndexOf\(b\.range\.offset, b\.format == IndexFormat::Uint32 \? 4 : 2\);/);
  srcMatch(idx, /writeBuffer\(indexArena\(b\.format\)\.buffer, b\.range\.offset, bytes\.data\(\), bytes\.size\(\)\);/);
  // Rewritten in place only in the same format and when it fits.
  srcMatch(idx, /old->range\.valid\(\) && old->format == b\.format && old->range\.size >= padded/);
});

test('OT3-1020: a freed arena range waits for the frame\'s submit; growth copies on the GPU and retires the old buffer after the submit', opts, () => {
  const scene = read('wgpu_scene.cpp');
  // queue.writeBuffer lands before the frame's commands run: a range reused in the same frame would
  // overwrite what an earlier draw of the frame reads. Frees go to the allocator's quarantine ...
  const frees: [string, string][] = [['void freeVertexStorage(VertexBuf& v)', 'vertexArena'], ['void freeIndexStorage(IndexBuf& b)', 'indexArena\\(b\\.format\\)']];
  for (const [fn, arena] of frees) {
    const f = body(scene, fn);
    srcMatch(f, new RegExp(`if \\((v|b)\\.range\\.valid\\(\\)\\)\\s*${arena}\\.alloc\\.free\\(`), fn);
    srcMatch(f, /else if \((v|b)\.buffer\)\s*releaseBuffer\((v|b)\.buffer\);/, fn);
  }
  // ... released only after the submit, with the buffers a growth replaced.
  const retire = body(scene, 'void retireArenas()');
  srcMatch(retire, /a->alloc\.release\(\);/);
  const end = body(scene, 'void Scene::endFrame()');
  assert.ok(end.indexOf('I.retireArenas();') > end.indexOf('wgpuQueueSubmit(omw::wg::queue(), 1, &cmd);'), 'after the frame\'s submit');
  const forget = body(scene, 'void Scene::forgetObject(const void* id)');
  srcMatch(forget, /I\.freeVertexStorage\(it->second\);\s*I\.vertexBuffers\.erase\(it\);/);
  srcMatch(forget, /I\.freeIndexStorage\(it->second\);\s*I\.indexBuffers\.erase\(it\);/);
  // Growth: a bigger buffer with the old contents copied by a copy submitted at once (after every
  // writeBuffer queued so far), the old buffer retired (draws recorded before still name it).
  const grow = body(scene, 'std::optional<omw::wg::arena::Range> arenaAlloc(GpuArena& a, std::uint64_t size, std::uint64_t align)');
  srcMatch(grow, /omw::wg::arena::grownCapacity\(a\.alloc\.capacity\(\), a\.alloc\.used\(\), size, a\.initial, a\.max\)/);
  srcMatch(grow, /createBuffer\(cap, a\.usage \| WGPUBufferUsage_CopySrc, a\.label\)/);
  const copy = grow.indexOf('wgpuCommandEncoderCopyBufferToBuffer(enc, a.buffer, 0, grown, 0, a.alloc.capacity());');
  const submit = grow.indexOf('wgpuQueueSubmit(omw::wg::queue(), 1, &cmd);');
  const retired = grow.indexOf('a.retired.push_back(a.buffer);');
  const swap = grow.indexOf('a.buffer = grown;');
  assert.ok(copy > 0 && submit > copy && retired > submit && swap > retired, 'copy, submit, retire, then the new buffer');
  assert.ok(grow.indexOf('a.alloc.grow(cap);') > swap);
  // createBuffer gives CopyDst to every buffer (writeBuffer and the growth copy's target).
  srcMatch(body(scene, 'WGPUBuffer createBuffer(std::uint64_t size, WGPUBufferUsage usage, const char* label)'), /d\.usage = usage \| WGPUBufferUsage_CopyDst;/);
});

test('OT3-1020: arenas are on unless ?wgarena=0 or __omwWgpuArena === false; the perf line splits the recorded frame (gather, bind, replay)', opts, async () => {
  const scene = read('wgpu_scene.cpp');
  const begin = body(scene, 'bool Scene::beginFrame(std::uint64_t frameNumber)');
  const re = /var m = (\/\[\?&\]wgarena=\(\[01\]\)\(&\|#\|\$\)\/)\.exec/.exec(begin);
  assert.ok(re, 'the wgarena query parameter');
  const rx = new Function(`return ${re![1]};`)() as RegExp;
  const url = (q: string) => { const m = rx.exec(q); return m ? (m[1] === '1' ? 1 : 0) : -1; };
  assert.equal(url('?renderer=webgpu&wgarena=0'), 0);
  assert.equal(url('?wgarena=1&wgbatch=0'), 1);
  assert.equal(url('?wgbatch=0'), -1);
  assert.equal(url('?wgarena=01'), -1);
  srcMatch(begin, /I\.arenaMode = omw::wg::arena::arenaWanted\(url, flag\) \? 1 : 0;/);
  srcMatch(begin, /\[gpu\] geometry arenas: %s/);
  // Where the frame goes: the bridge stamps the start of a draw's gathering, Scene::draw times
  // bindResources, flushPass the replay (the GPURenderPassEncoder calls themselves).
  const draw = body(scene, 'bool Scene::draw(const DrawSource& draw)');
  srcMatch(draw, /I\.perf\.gatherMs \+= timer\.start - draw\.gatherStartMs;/);
  // (OT3-1023: on the timed draws, DrawTimeSampler.)
  srcMatch(draw, /const bool bound = I\.bindResources\(\*prog, \*draw\.inputs, I\.pass, nullptr\);\s*if \(timed\)\s*I\.perf\.bindMs \+= emscripten_get_now\(\) - bindStart;/);
  srcMatch(body(scene, 'void flushPass()'), /const double replayStart = emscripten_get_now\(\);[^\n]*\n\s*const int n = pass \? omw_wg_pass_replay_js\([^\n]*\n\s*perf\.replayMs \+= emscripten_get_now\(\) - replayStart;/);
  const bridge = readFileSync(join(DIR, 'osg', 'osg_wgpu_bridge.cpp'), 'utf8');
  srcMatch(body(bridge, 'bool Recorder::recordGeometry(osg::State& state, const osg::Geometry& g, bool dynamic)'), /d\.gatherStartMs = scene\.drawTimedNext\(\) \? emscripten_get_now\(\) : 0\.0;/);
  srcMatch(read('wgpu_scene.hpp'), /double gatherStartMs = 0;/);
  srcMatch(read('wg_perf.hpp'), /"plans=%\.1f keyMemo=%\.1f replays=%\.1f batched=%\.1f arena=%\.1f gatherMs=%\.2f bindMs=%\.2f replayMs=%\.2f "/);
  srcMatch(body(scene, 'void Scene::endFrame()'), /arena: \$0, arenaDraws: \$1, gatherMs: \$2, bindMs: \$3, replayMs: \$4,\s*arenaMiB: \$5/);
  // s989 names them; an A/B of one bake with HARNESS_WGARENA=0.
  const { wgpuPerfLine } = await import(join(ROOT, 'wasm-build', 'renderer-ab.mjs'));
  srcMatch(wgpuPerfLine({ arena: 1, arenaDraws: 1400, arenaMiB: 42.25, gatherMs: 9, bindMs: 6.5, replayMs: 1.25 }),
    /, arena 1400 draws \/ 42\.3 MiB, gather 9 ms, bind 6\.5 ms, replay 1\.25 ms$/);
  srcMatch(wgpuPerfLine({ arena: 0, gatherMs: 9, bindMs: 6.5, replayMs: 1.25 }), /, arena off, gather 9 ms/);
  srcNoMatch(wgpuPerfLine({ draws: 1 }), /arena/);
  srcMatch(readFileSync(join(ROOT, 'ci', 'jenkins', 'run-harness.sh'), 'utf8'), /for v in HARNESS_SHADERLOG [^\n]*\bHARNESS_WGBATCH HARNESS_WGARENA\b/);
  srcMatch(readFileSync(join(ROOT, 'wasm-build', 'mp-harness.mjs'), 'utf8'),
    /if \(\/\^\[01\]\$\/\.test\(process\.env\.HARNESS_WGARENA \?\? ''\) && opts\.rawPath === undefined && opts\.url === undefined\) extraParams \+= `&wgarena=\$\{process\.env\.HARNESS_WGARENA\}`;/);
});

test('OT3-1023: a uniform block member is planned once and written straight into the program mirror (no scratch block, no full-block memcmp)', opts, () => {
  const scene = read('wgpu_scene.cpp');
  srcMatch(scene, /#include "wg_uniforms\.hpp"/);
  const bind = body(scene, 'bool bindResources(const Program& prog, const DrawInputs& inputs');
  const blocks = bind.slice(bind.indexOf('for (std::size_t bi = 0; bi < info.blocks.size(); ++bi)'), bind.indexOf('bindSlice(bi, b, plan, chunk, offset);', bind.indexOf('omw::wg::uniforms::writeAnswer(')));
  // Before: blockScratch.assign(plan.last...) per block per draw, packUniform* scalar by scalar,
  // memcmp of the whole block (~1.4 KiB, 4 bytes a step), then a swap.
  const noComments = (t: string) => t.replace(/\/\/[^\n]*/g, '');
  srcNoMatch(noComments(blocks), /blockScratch\.assign|std::memcmp|packUniformFloats|packUniformInts|plan\.last\.swap/);
  srcMatch(blocks, /std::uint8_t\* block = plan\.last\.data\(\);/);
  // (OT3-1025: through writeAnswer, which keeps the answer's value token: writeFloats, else writeInts.)
  srcMatch(blocks, /changed \|= omw::wg::uniforms::writeAnswer\(u, mem\.layout, mem\.token, v\.floats, v\.ints, v\.count,\s*v\.token, block, b\.size, blockScratch\.data\(\)\);/);
  const answerWrite = body(read('wg_uniforms.hpp'), 'inline bool writeAnswer(');
  srcMatch(answerWrite, /if \(floats\)\s*changed = writeFloats\(u, l, floats, n, block, blockSize, scratch\);\s*else if \(ints\)\s*changed = writeInts\(u, l, ints, n, block, blockSize, scratch\);/);
  srcMatch(blocks, /if \(plan\.memo\.reusable\(frameSerial, !changed\)\)/);
  // `last` moved on before a failed ring allocation: no slice may stand for it.
  srcMatch(blocks, /if \(!off\)\s*\{\s*plan\.memo = omw::wg::perf::BlockMemo\(\);[^\n]*\n\s*return false;/);
  // Planned once per program (programFor): the layout, the name id, whether it is wgsl-prep's own.
  const plan = scene.slice(scene.indexOf('BlockPlan::Member mem;'), scene.indexOf('plans[bi].members.push_back(mem);'));
  srcMatch(plan, /mem\.id = m->uniformIds\[ui\];/);
  srcMatch(plan, /mem\.layout = omw::wg::uniforms::memberLayout\(u, info\.blocks\[bi\]\.size\);/);
  srcMatch(scene, /blockScratch\.resize\(info\.blocks\[bi\]\.size\); \/\/ OT3-1023/);
  // The header is host-tested against the old path (wg_uniforms_test.cpp: same bytes, same verdict).
  const hdr = read('wg_uniforms.hpp');
  srcMatch(hdr, /return detail::packed\(u, l, v, n, block, blockSize, scratch, &OmwWgpu::packUniformFloats\);/);
  srcMatch(read(join('test', 'wg_uniforms_test.cpp')), /CHECK\(a == b\);\s*CHECK\(oldBlock == newBlock\);/);
});

test('OT3-1023: one Scene::draw in eight is timed (performance.now through JS ~0.11 us a call, five a draw before); the frame sums are scaled', opts, () => {
  const scene = read('wgpu_scene.cpp');
  const draw = body(scene, 'bool Scene::draw(const DrawSource& draw)');
  srcMatch(draw, /const bool timed = I\.drawTimes\.tick\(I\.perf\);/);
  srcMatch(draw, /timer\{ timed \? &I\.perf\.drawMs : nullptr, timed \? emscripten_get_now\(\) : 0\.0 \};/);
  srcMatch(draw, /const double bindStart = timed \? emscripten_get_now\(\) : 0\.0;/);
  // Every emscripten_get_now() of a draw is behind `timed`.
  for (const line of draw.split('\n').filter((l) => /emscripten_get_now\(\)/.test(l)))
    srcMatch(line, /timed \?|\*sum \+= emscripten_get_now\(\) - start;|bindMs \+= emscripten_get_now\(\) - bindStart;/, line.trim());
  const end = body(scene, 'void Scene::endFrame()');
  assert.ok(end.indexOf('omw::wg::perf::DrawTimeSampler::scale(I.perf);') < end.indexOf('I.perfWindow.add(I.perf);'), 'scaled before it is averaged');
  srcMatch(end, /timed: \$0, bgMemo: \$1/);
  srcMatch(body(scene, 'bool Scene::drawTimedNext() const'), /return mImpl->drawTimes\.timedNext\(\);/);
  const perf = read('wg_perf.hpp');
  srcMatch(perf, /static constexpr std::uint64_t kEvery = 8;/);
  srcMatch(perf, /"timed=%\.1f bgMemo=%\.1f( same=%\.1f kept=%\.1f( leaves=%\.1f( texMemo=%\.1f( sparse=%\.1f( applied=%\.1f direct=%\.1f records=%\.1f(?: "\s*"slices=%\.1f sameGraph=%\.1f sameMesh=%\.1f(?: keptDraws=%\.1f keepMiss=%\.1f keepRecords=%\.1f)?)?)?)?)?)?)?(?: "\s*"fastBinds=%\.1f fastBlocks=%\.1f fastGroups=%\.1f)?"/);
  // The bridge stamps the gathering's start only on a timed draw.
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  const rec = body(bridge, 'bool Recorder::recordGeometry(osg::State& state, const osg::Geometry& g, bool dynamic)');
  srcMatch(rec, /d\.gatherStartMs = scene\.drawTimedNext\(\) \? emscripten_get_now\(\) : 0\.0;/);
  srcMatch(rec, /return scene\.draw\(d\);|const bool drew = scene\.draw\(d\);/); // (round 11: the kept record after)
});

test('OT3-1023: a program group binds its previous bind group by key (stale after any release); defaults, samplers and the pipeline key are found without maps or per-field pushes', opts, () => {
  const scene = read('wgpu_scene.cpp');
  const bind = body(scene, 'WGPUBindGroup bindGroupFor(const Program& prog, std::uint32_t g, const BindGroupLayoutInfo& info,');
  srcMatch(bind, /if \(gm\.bg && gm\.epoch == bindGroupEpoch && gm\.key\.size\(\) == key\.size\(\)\s*&& std::equal\(key\.begin\(\), key\.end\(\), gm\.key\.begin\(\)\)\)/);
  srcMatch(bind, /\+\+perf\.bindGroupMemo;/);
  // Every bind group release moves the epoch (a memo may hold that group).
  const releases = scene.split('\n').map((l, i) => [l, i] as const).filter(([l]) => /wgpuBindGroupRelease\(/.test(l));
  assert.equal(releases.length, 2);
  srcMatch(body(scene, 'void dropBindGroups()'), /bindGroups\.clear\(\);\s*\+\+bindGroupEpoch;/);
  srcMatch(body(scene, 'void purgeReleasedViews()'), /it = bindGroups\.erase\(it\);\s*\+\+bindGroupEpoch;/);
  // The default texture of a dropped sampler (~4 an objects draw) from a flat table.
  const def = body(scene, 'const Tex& defaultTexture(TextureDim dim, TextureSample sample)');
  assert.ok(def.indexOf('if (flat && defaultFast[di][si])') < def.indexOf('defaults.find(key)'), 'the table before the map');
  assert.ok(body(scene, 'WGPUSampler samplerFor(const SamplerDesc& s, bool comparison)').indexOf('for (const SamplerMemo& m : samplerMemo)')
    < body(scene, 'WGPUSampler samplerFor(const SamplerDesc& s, bool comparison)').indexOf('samplers.find(key)'));
  srcNoMatch(scene, /wgpuSamplerRelease/, 'a remembered sampler is never released');
  // The pipeline key: a cursor into a stack buffer, assigned once (a push_back or an insert per field before).
  const logic = readFileSync(join(DIR, 'scene_logic.cpp'), 'utf8');
  const enc = body(logic, 'void PipelineKey::encodeInto(std::vector<std::uint8_t>& b) const');
  srcNoMatch(enc.replace(/\/\/[^\n]*/g, ''), /push_back|b\.insert/);
  srcMatch(enc, /std::uint8_t local\[512\];/);
  srcMatch(enc, /b\.assign\(local, o\);/);
});

test('OT3-1023: the bridge finds watched objects and texture records without hash searches, and shares a normal matrix across translations', opts, () => {
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  const watch = body(bridge, 'void watch(const osg::Referenced* r)');
  assert.ok(watch.indexOf('if (recent == r)') < watch.indexOf('mWatched.insert(r)'), 'the recent slot before the set');
  srcMatch(body(bridge, 'void objectDeleted(void* object) override'), /mWatched\.erase\(object\);\s*if \(const void\*& recent = mRecent\[recentSlot\(object\)\]; recent == object\)\s*recent = nullptr;/);
  const ts = body(bridge, 'const TextureSource* textureSource(const osg::Texture* tex)');
  srcMatch(ts, /if \(memo\.tex != tex \|\| memo\.gen != gTextureMemoGen\)/);
  srcMatch(ts, /TextureEntry& e = \*memo\.entry;/);
  // Every change of gTextures (erase) or gCompositeTextures empties the memo.
  srcMatch(bridge, /gCompositeTextures\.erase\(static_cast<const osg::Texture\*>\(object\)\);\s*\+\+gTextureMemoGen;/);
  srcMatch(bridge, /if \(texture && gCompositeTextures\.insert\(texture\)\.second\)\s*\{\s*\+\+gTextureMemoGen;/);
  assert.equal((bridge.match(/gTextures\.erase\(/g) || []).length, 1);
  assert.equal((bridge.match(/gCompositeTextures\.(insert|erase)\(/g) || []).length, 2);
  // setTrans(0, 0, 0) zeroes 12..14 before the inverse: the memo keys the 13 elements it reads.
  srcMatch(bridge, /omw::wg::perf::ValueMemo<13, NormalMatrix> gNormalMemo;/);
  srcMatch(body(bridge, 'bool builtin(BuiltinUniform b, UniformValue& out) const'), /std::memcpy\(key, mv, sizeof\(double\) \* 12\);\s*key\[12\] = mv\[15\];/);
});

test('OT3-1025: a block\'s uniforms are asked in one batch, and a member answered with its last write\'s value token is neither compared nor copied', opts, () => {
  // 01b9445b: ~37 virtual asks a draw (two each: uniformId, then special()), and every answered
  // member compared with the mirror (the LightBuffer: 1 KiB, in both blocks of an objects draw).
  const hpp = read('wgpu_scene.hpp');
  const value = hpp.slice(hpp.indexOf('struct UniformValue'), hpp.indexOf('};', hpp.indexOf('struct UniformValue')));
  srcMatch(value, /std::uint64_t token = 0;/);
  srcMatch(hpp, /struct UniformAsk\s*\{\s*std::uint32_t id = 0;\s*std::string_view name;\s*\};/);
  srcMatch(hpp, /struct UniformBatchMemo/);
  srcMatch(hpp, /virtual void uniformsId\(\s*const UniformAsk\* asks, std::size_t n, UniformValue\* out, bool\* found, UniformBatchMemo& memo\) const/);
  const scene = read('wgpu_scene.cpp');
  const bind = body(scene, 'bool bindResources(const Program& prog, const DrawInputs& inputs');
  const blocks = bind.slice(bind.indexOf('for (std::size_t bi = 0; bi < info.blocks.size(); ++bi)'), bind.indexOf('bindSlice(bi, b, plan, chunk, offset);', bind.indexOf('omw::wg::uniforms::writeAnswer(')));
  const noComments = (t: string) => t.replace(/\/\/[^\n]*/g, '');
  srcNoMatch(noComments(blocks), /inputs\.uniformId\(/, 'no ask per member');
  const batch = blocks.indexOf('inputs.uniformsId(');
  const same = blocks.indexOf('if (found && omw::wg::uniforms::sameToken(mem.token, v.token))');
  const write = blocks.indexOf('omw::wg::uniforms::writeAnswer(');
  assert.ok(batch > 0 && batch < same && same < write, 'one batch, then the token check before any write');
  srcMatch(blocks, /\+\+same;\s*(continue|return);/);
  srcMatch(blocks, /perf\.uniformsSame \+= same;/);
  // The batch's arrays and the inputs' memo are reset whenever the asks are listed again.
  const list = body(scene, 'void listBlock(BlockPlan& plan, const DrawInputs& inputs)');
  srcMatch(list, /plan\.batch = UniformBatchMemo\(\);/);
  // (OT3-1029 round 9: the unused names never set are listed once per program setGen, their draws
  // counted and added per name at the frame's end: the same counts.)
  srcMatch(blocks, /for \(const std::uint32_t id : plan\.unused\)\s*if \(!prog\.wasSet\(id\)\)\s*plan\.unusedLive\.push_back\(id\);/);
  srcMatch(body(scene, 'void flushUnused(BlockPlan& plan)'), /missCounts\.add\(false, MissKind::Unused, id, static_cast<std::uint32_t>\(n\)\);[\s\S]*stats\.unusedUniforms \+= n \* plan\.unusedLive\.size\(\);/);
  // Host-tested: same bytes and same block verdict as writing every answer (wg_uniforms_test testTokens).
  const hdr = read('wg_uniforms.hpp');
  srcMatch(body(hdr, 'inline bool sameToken(std::uint64_t last, std::uint64_t token)'), /return token != 0 && token == last;/);
  srcMatch(body(hdr, 'inline bool writeAnswer('), /lastToken = token;/);
  const t = read(join('test', 'wg_uniforms_test.cpp'));
  srcMatch(t, /testTokens\(\);/);
  srcMatch(t, /CHECK\(oldBlock == newBlock\);\s*CHECK\(oldChanged == newChanged\);/);
  // The bench (tools/scene-bench) proves it on the real Scene::draw: every buffer write checksummed.
  srcMatch(read(join('tools', 'scene-bench', 'stubs.cpp')), /writeBuffer checksum %016llx over %llu bytes/);
});

test('OT3-1025: the bridge answers a batch with value tokens, holds each token\'s uniform, and keeps a block\'s answers while no non-builtin glUniform was applied', opts, () => {
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  // Tokens: per (program, uniform) slot, the uniform held (a ref_ptr: no ABA on a freed light list).
  srcMatch(bridge, /omw::wg::perf::SourceToken<osg::ref_ptr<const osg::Uniform>> token;/);
  const su = body(bridge, 'const osg::Uniform* slotUniform(const ProgramAsks& a, const UniformName& name, std::uint64_t& token');
  srcMatch(su, /token = u \? slot\.token\.of\(u, u->getModifiedCount\(\)\) : 0;/);
  const lookup = body(bridge, 'bool lookup(const UniformName& n, UniformValue& out, const ProgramAsks* asks = nullptr,');
  srcMatch(lookup, /token = 0;\s*u = leafUniform\(mState, n\.name, fromLeaf\);/, 'a leaf\'s answer has no token');
  srcMatch(body(bridge, 'bool projectionOf(const osg::Uniform& u, UniformValue& out) const'), /out\.token = front\.remapped\.token;/, 'projectionMatrix: the remap memo\'s token (values and convention; round 8: through its front memo)');
  const perf = read('wg_perf.hpp');
  srcMatch(body(perf, 'std::uint64_t of(T* source, unsigned sourceVersion)'), /if \(token == 0 \|\| held\.get\(\) != source \|\| version != sourceVersion\)\s*\{\s*held = source;\s*version = sourceVersion;\s*token = newValueToken\(\);/);
  // The batch: the program's slots once; no special() unless a subclass has values of its own.
  const ids = body(bridge, 'void uniformsId(const UniformAsk* asks, std::size_t n, UniformValue* out, bool* found,');
  srcMatch(ids, /const ProgramAsks program = programAsks\(mState\);/);
  srcMatch(body(bridge, 'bool answer(const UniformAsk& a, UniformValue& o, const ProgramAsks& program, bool& fromLeaf,'), /if \(mSpecial && special\(a\.name, o\)\)/);
  for (const cls of ['CompositeInputs', 'PostInputs'])
    srcMatch(body(bridge, `class ${cls} : public StateInputs`), /mSpecial = true;/, cls);
  // Kept answers: quiet, the same program, no counted glUniform and no link since; a leaf's answer
  // or a special one keeps nothing; the builtins, projectionMatrix and the unanswered are asked again.
  srcMatch(ids, /const bool keepable = !mSpecial && program\.slots && hiddenGlQuietNow\(\) && n <= 256;/);
  srcMatch(ids, /if \(keepable && memo\.owner == program\.pcp && memo\.applies == applies && memo\.epoch == epoch/);
  srcMatch(ids, /keep = keep && !fromLeaf;/);
  srcMatch(ids, /const bool isVolatile = !found\[i\] \|\| out\[i\]\.token == 0 \|\| askedEveryDraw\(asks\[i\]\);/);
  srcMatch(body(bridge, 'static bool askedEveryDraw(const UniformAsk& a)'), /return (?:n|nameOf\(a\))\.builtin != BuiltinUniform::None(?: \|\| n\.projectionUniform)?;/);
  // A double uniform's converted values: one buffer per ask of a batch (answered before any is read).
  srcMatch(bridge, /mutable std::list<std::vector<float>> mScratch;/);
  // The quiet stubs count every glUniform* but the State's builtin matrices'; quiet on and off move it.
  const q = read('wg_glquiet.hpp');
  srcMatch(q, /e\.name = stubFor<uniformCall\(#name\), decltype\(e\.name\)>\(\);/);
  srcMatch(q, /if \(e\.name == stubFor<uniformCall\(#name\), decltype\(e\.name\)>\(\)\)/);
  srcMatch(body(q, 'static R call(A... a)'), /if \(!values \|\| !builtinUniformData\(values\)\)\s*\+\+gUniformApplies;/);
  assert.equal((q.match(/\+\+gUniformApplies; \/\/ OT3-1025/g) || []).length, 2, 'silence() and restore()');
  const sync = body(bridge, 'void syncGlQuiet(osg::State* state)');
  assert.ok(sync.indexOf('registerBuiltinUniforms(*state);') < sync.indexOf('return;'), 'the builtin arrays every frame');
  srcMatch(body(bridge, 'void registerBuiltinUniforms(osg::State& state)'), /state\.getModelViewMatrixUniform\(\), state\.getModelViewProjectionMatrixUniform\(\),\s*state\.getNormalMatrixUniform\(\), state\.getProjectionMatrixUniform\(\)/);
  srcMatch(read(join('test', 'wg_glquiet_test.cpp')), /uniformApplies\(\);/);
  srcMatch(read(join('test', 'wg_perf_test.cpp')), /sourceTokens\(\);/);
});

test('OT3-1025: bind group entries are built only for a new group, and an empty unit\'s sampler is found once per program group', opts, () => {
  const scene = read('wgpu_scene.cpp');
  const bind = body(scene, 'bool bindResources(const Program& prog, const DrawInputs& inputs');
  srcNoMatch(bind.replace(/\/\/[^\n]*/g, ''), /entries\.push_back|WGPUBindGroupEntry e = \{\}/);
  const lookup = body(scene, 'WGPUBindGroup bindGroupFor(const Program& prog, std::uint32_t g, const BindGroupLayoutInfo& info,');
  const create = lookup.indexOf('bg = wgpuDeviceCreateBindGroup(omw::wg::device(), &d);');
  const entries = lookup.indexOf('groupEntries(info, key, entries);');
  assert.ok(entries > 0 && entries < create && entries > lookup.indexOf('else if (auto it = bindGroups.find(key); it != bindGroups.end())'), 'on a miss only');
  // The key's order is the entries' order: blocks, textures, samplers, storage textures.
  const ge = body(scene, 'static void groupEntries(const BindGroupLayoutInfo& info, const std::vector<std::uintptr_t>& key,');
  const order = ['for (const ReflectedBlock& b : info.blocks)', 'for (const ReflectedTexture& t : info.textures)',
    'for (const ReflectedSampler& s : info.samplers)', 'for (const ReflectedStorageTexture& s : info.storage)'].map((m) => ge.indexOf(m));
  assert.ok(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1]!)), 'entries in key order');
  const keyOrder = ['key.push_back(reinterpret_cast<std::uintptr_t>(ringBuffer));', 'for (std::size_t ti = 0; ti < info.textures.size(); ++ti)',
    'for (std::size_t si = 0; si < info.samplers.size(); ++si)', 'for (const ReflectedStorageTexture& s : info.storage)'].map((m) => bind.indexOf(m));
  assert.ok(keyOrder.every((v, i) => v > 0 && (i === 0 || v > keyOrder[i - 1]!)), 'the key in the same order');
  srcMatch(bind, /WGPUSampler\* fixed = src \? nullptr : &prog\.unboundSampler\(g, si\);/);
  srcNoMatch(scene, /wgpuSamplerRelease/, 'a remembered sampler is never released');
  // The perf line and __omwWgpuPerf say how many members were unchanged and how many answers were kept.
  srcMatch(read('wg_perf.hpp'), /"timed=%\.1f bgMemo=%\.1f same=%\.1f kept=%\.1f/);
  srcMatch(body(scene, 'void Scene::endFrame()'), /same: \$0, kept: \$1/);
});

test('OT3-1029: the WebGPU draw traversal draws its own leaves: no builtin matrix uniforms, OSG\'s State::apply with the uniforms applied through per-program slots', opts, () => {
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  srcMatch(bridge, /#include "\.\.\/wg_leaf\.hpp"/);
  // Every leaf the cull visitor hands out is the bridge's.
  srcMatch(bridge, /class WgRenderLeaf final : public osgUtil::RenderLeaf/);
  const reset = body(bridge, 'void reset() override');
  srcMatch(reset, /osgUtil::CullVisitor::reset\(\);/);
  srcMatch(reset, /if \(typeid\(\*list\[i\]\) != typeid\(WgRenderLeaf\)\)\s*list\[i\] = new WgRenderLeaf;/);
  srcMatch(reset, /while \(list\.size\(\) < want\)\s*list\.push_back\(new WgRenderLeaf\);/);
  // Its render: OSG's own unless the scene records into a quiet context with counted links; the
  // builtins refreshed before OSG's runs again; the fast path sets the matrices without uniforms, and
  // never applies them.
  const render = body(bridge, 'void render(osg::RenderInfo& renderInfo, osgUtil::RenderLeaf* previous) override');
  // (OT3-1029 round 11: OSG's leaf after kept leaves under the same StateGraph applies the StateSet first.)
  srcMatch(render, /if \(!fastLeafNow\(\)\)\s*\{\s*(?:gLastDrawnLeaf = nullptr;[^\n]*\s*)?if \(gBuiltinsStale\.takeStale\(\)\)\s*static_cast<FastState&>\(state\)\.refreshBuiltins\(\);[\s\S]*?osgUtil::RenderLeaf::render\(renderInfo, previous\);/);
  srcMatch(render, /fast\.setMatrices\(_projection\.get\(\), _modelview\.get\(\)\);/);
  const fastPart = render.slice(render.indexOf('if (state.getAbortRendering())'));
  srcNoMatch(fastPart, /applyModelViewAndProjectionUniformsIfRequired|applyModelViewMatrix|applyProjectionMatrix|state\.apply\(/);
  // every StateSet RenderLeaf::render applies (round 11: once, unless the leaf is kept)
  assert.equal((fastPart.match(/fast\.applyFast\(/g) || []).length, 1);
  srcMatch(fastPart, /if \(needApply\)\s*fast\.applyFast\(_parent->getStateSet\(\)\);/);
  srcMatch(render, /_drawable->draw\(renderInfo\);/);
  srcMatch(body(bridge, 'bool fastLeafNow()'), /gLeafMode > 0 && gQuietExtensions\.quiet\(\) && gLinkCounter\.installed\(\) && omw::wg::hiddenGlQuiet\(\)/);
  const set = body(bridge, 'void setMatrices(const osg::RefMatrix* projection, const osg::RefMatrix* modelView)');
  srcNoMatch(set, /Uniform|updateModelViewAndProjectionMatrixUniforms/);
  assert.equal((set.match(/gBuiltinsStale\.skipped\(\);/g) || []).length, 2);
  srcMatch(body(bridge, 'void refreshBuiltins()'), /_projectionMatrixUniform->set\(\*_projection\);[\s\S]*_modelViewMatrixUniform->set\(\*_modelView\);[\s\S]*updateModelViewAndProjectionMatrixUniforms\(\);/);
  // OSG's State::apply(const StateSet*), its uniforms through the slots (never OSG's map walk).
  // (UA1 step 1, OT3-1510: the OSG-generic half lives in osg/fast_uniforms.hpp, the WebGPU half in WgUniformHooks.)
  const fu = read(join('osg', 'fast_uniforms.hpp'));
  srcMatch(bridge, /#include "fast_uniforms\.hpp"/);
  srcMatch(bridge, /struct FastState : omw::fastuniforms::FastUniformState<WgUniformHooks>/);
  const apply = body(fu, 'void applyFast(const osg::StateSet* dstate)');
  for (const call of ['applyModeListOnTexUnit(', 'applyAttributeListOnTexUnit(', 'applyModeMapOnTexUnit(', 'applyAttributeMapOnTexUnit(',
    'applyModeList(_modeMap, dstate->getModeList());', 'pushDefineList(_defineMap, dstate->getDefineList());',
    'applyAttributeList(_attributeMap, dstate->getAttributeList());', '_lastAppliedProgramObject->getProgram()->apply(*this);',
    'applyShaderComposition();', 'popDefineList(_defineMap, dstate->getDefineList());', '_stateStateStack.pop_back();'])
    assert.ok(apply.includes(call), call);
  srcNoMatch(apply, /applyUniformList|applyUniformMap/);
  assert.equal((apply.match(/applyUniformsFast\(/g) || []).length, 4);
  const fast = body(fu, 'void applyUniformsFast(const osg::StateSet::UniformList* list)');
  const hooks = body(bridge, 'struct WgUniformHooks');
  srcMatch(hooks, /owner\(gAppliedSlots\.of\(pcp, gLinkCounter\.links\(\)\)\)/);
  srcMatch(hooks, /return gAppliedSlots\.in\(owner, id, fresh\);/);
  srcMatch(fast, /omw::wg::leaf::applyThrough\(/);
  srcMatch(fast, /hooks\.issue\(u, ext, location\);/);
  srcMatch(hooks, /u\.apply\(ext, location\);/);
  srcMatch(fast, /byId\.merge\(_uniformMap, \*list, osg::StateAttribute::OVERRIDE, osg::StateAttribute::PROTECTED, apply\);/);
  srcNoMatch(fast, /->apply\(|getUniformLocation\(u\.getNameID\(\)\)\s*;/, 'no PerContextProgram::apply');
  srcNoMatch(hooks, /->apply\(/, 'no PerContextProgram::apply');
  // The setting, and the perf line's count of the leaves drawn this way.
  srcMatch(body(bridge, 'int leafMode()'), /\/\[\?&\]wgleaf=\(\[01\]\)\(&\|#\|\$\)\//);
  srcMatch(body(bridge, 'int leafMode()'), /globalThis\.__omwWgpuLeaf/);
  srcMatch(readFileSync(join(ROOT, 'ci', 'jenkins', 'run-harness.sh'), 'utf8'), /for v in HARNESS_SHADERLOG [^\n]*\bHARNESS_WGBATCH HARNESS_WGARENA HARNESS_WGLEAF\b/);
  srcMatch(readFileSync(join(ROOT, 'wasm-build', 'mp-harness.mjs'), 'utf8'), /extraParams \+= `&wgleaf=\$\{process\.env\.HARNESS_WGLEAF\}`;/);
  srcMatch(render, /\+\+omw::wg::perf::gFastLeaves;/);
  const perf = read('wg_perf.hpp');
  srcMatch(perf, /kept=%\.1f leaves=%\.1f( texMemo=%\.1f( sparse=%\.1f( applied=%\.1f direct=%\.1f records=%\.1f(?: "\s*"slices=%\.1f sameGraph=%\.1f sameMesh=%\.1f(?: keptDraws=%\.1f keepMiss=%\.1f keepRecords=%\.1f)?)?)?)?)?(?: "\s*"fastBinds=%\.1f fastBlocks=%\.1f fastGroups=%\.1f)?"/);
  srcMatch(body(read('wgpu_scene.cpp'), 'void Scene::endFrame()'), /same: \$0, kept: \$1, leaves: \$2/);
  // wg_leaf.hpp is host-tested against OSG's own code.
  const t = read(join('test', 'wg_leaf_test.cpp'));
  for (const f of ['mergeOrder();', 'applyThroughLikeOsg();', 'keptAnswers();', 'switches();']) assert.ok(t.includes(f), f);
});

test('OT3-1029: a kept batch asks again only the answers whose program location the WebGPU leaf applied since', opts, () => {
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  const ids = body(bridge, 'void uniformsId(const UniformAsk* asks, std::size_t n, UniformValue* out, bool* found,');
  srcMatch(ids, /const std::uint64_t applies = omw::wg::glquiet::gUniformApplies - gLeafUniformApplies;/);
  srcMatch(ids, /&& \(memo\.leafApplies == leafApplies \|\| memo\.located\)\)/);
  // (round 7: refreshApplied, in apply order, falling back to refreshChanged)
  srcMatch(ids, /omw::wg::leaf::refreshApplied\(\*gens, memo\.leafApplies, memo\.location, n,/);
  srcMatch(ids, /return found\[i\] && out\[i\]\.token != 0 && !fromLeaf && location >= 0 \? location : -2;/);
  srcMatch(ids, /memo\.location\[i\] = static_cast<std::int16_t>\(isVolatile \? -1 : location\);/);
  // The leaf's applies are counted by location, and its share of the quiet stubs' count kept apart.
  const fast = body(bridge, 'struct WgUniformHooks');
  srcMatch(fast, /const std::uint64_t before = omw::wg::glquiet::gUniformApplies;\s*u\.apply\(ext, location\);\s*gLeafUniformApplies \+= omw::wg::glquiet::gUniformApplies - before;\s*(\/\/[^\n]*\s*)*gens\.issued\(location(, &u, omw::wg::perf::newValueToken\(\))?\);/);
  srcMatch(body(bridge, 'const osg::Uniform* slotUniform(const ProgramAsks& a, const UniformName& name, std::uint64_t& token'), /if \(location && u\)\s*\*location = slot\.location;/);
  const hpp = read('wgpu_scene.hpp');
  srcMatch(body(hpp, 'struct UniformBatchMemo'), /static constexpr std::size_t kAsks = 64;[\s\S]*std::int16_t location\[kAsks\]/);
});

test('OT3-1029: the cull keeps a drawable\'s leaf StateSet without re-referencing it, and the watch memo covers an exterior', opts, () => {
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  srcMatch(body(bridge, 'void setLeaf(const osg::StateSet* leaf)'), /if \(mLeaf\.get\(\) != leaf\)\s*mLeaf = leaf;/);
  srcMatch(bridge, /static constexpr std::size_t kRecent = 65536;/);
  // The tool that measured all of it builds the real OSG, bridge and scene.
  const tool = readFileSync(join(DIR, 'tools', 'osg-bench', 'build.sh'), 'utf8');
  for (const f of ['osg_wgpu_bridge.cpp', 'libosgUtil.a', 'libosg.a', 'wg_glquiet', 'pre.js']) assert.ok(tool.includes(f), f);
});

test('OT3-1029 (round 7): a texture group asks its units in one batch and binds the bind group kept for the same sources, stale on any texture or cascade change', opts, () => {
  const scene = read('wgpu_scene.cpp');
  const bind = body(scene, 'bool bindResources(const Program& prog, const DrawInputs& inputs, WGPURenderPassEncoder rp,');
  // Only the scene pass's texture-only groups, their units asked as a block's (one batch, a memo).
  srcMatch(bind, /if \(rp && info\.blocks\.empty\(\) && info\.storage\.empty\(\) && !info\.textures\.empty\(\)\)/);
  srcMatch(bind, /inputs\.uniformsId\(tp->asks\.data\(\), n, tp->answers\.data\(\), tp->found\.get\(\), tp->batch\);/);
  // A hit: one find by the sources and both generations; the misses replayed; no texture or sampler lookup.
  const hit = bind.slice(bind.indexOf('tp->memo.find('), bind.indexOf('keepGroup = true;'));
  srcMatch(hit, /tp->memo\.find\(tp->now\.data\(\), n, texGen, bindGroupEpoch\)/);
  // (round 9: replayed per run of the same notes, flushTextureNotes)
  srcMatch(hit, /flushTextureNotes\(\*tp\);/);
  srcMatch(hit, /\+\+perf\.textureGroupMemo;/);
  for (const banned of ['textureFor(', 'samplerFor(', 'bindGroups.find(', 'shadowTexture(']) assert.ok(!hit.includes(banned), banned);
  // Kept only when nothing in it can change without a version: no post target or opaque copy, no
  // sampler on a unit of its own; at the generations after the lookups.
  srcMatch(bind, /if \(volatileSource\(src\)\)\s*keepGroup = false;/);
  srcMatch(bind, /src = inputs\.texture\(unitOf\(id, s\.name, s\.unit\)\);\s*keepGroup = false;/);
  srcMatch(bind, /noteRecord = nullptr;\s*if \(keepGroup\)\s*tp->memo\.keep\(tp->now\.data\(\), tp->asks\.size\(\), texGen, bindGroupEpoch, bg, tp->notes\);/);
  // The texture generation moves with every texture created or released and every cascade change.
  srcMatch(body(scene, 'void releaseTex(Tex& t)'), /\+\+texGen;/);
  srcMatch(body(scene, 'const Tex* textureFor(const TextureSource* src)'), /slot = t;\s*\+\+texGen;/);
  const cascade = body(scene, 'const Tex* cascadeTarget(const TextureSource& src)');
  srcMatch(cascade, /if \(!had \|\| before\.group != slot\.group \|\| before\.layer != slot\.layer\)\s*\{\s*\+\+texGen;/);
  srcMatch(cascade, /\+\+texGen; \/\/ OT3-1029: the group's layers are other views now/);
  srcMatch(body(scene, 'void retireShadowArray(int group)'), /\+\+texGen;/);
  srcMatch(body(scene, 'void Scene::forgetObject(const void* id)'), /I\.cascades\.find\(id, slot\)\)\s*\{\s*\+\+I\.texGen;/);
  // A comparison sampler the GL compiler dropped is inactive as any other (no ask by name).
  srcMatch(body(scene, 'GlBinding samplerVerdict('), /if \(t\.sample == TextureSample::Depth && gl != GlBinding::Inactive\)\s*return GlBinding::Unknown;/);
  // The perf line and __omwWgpuPerf say how many texture groups the memo bound.
  srcMatch(read('wg_perf.hpp'), /leaves=%\.1f texMemo=%\.1f( sparse=%\.1f)?( applied=%\.1f direct=%\.1f records=%\.1f(?: "\s*"slices=%\.1f sameGraph=%\.1f sameMesh=%\.1f(?: keptDraws=%\.1f keepMiss=%\.1f keepRecords=%\.1f)?)?)?(?: "\s*"fastBinds=%\.1f fastBlocks=%\.1f fastGroups=%\.1f)?"/);
  srcMatch(scene, /texMemo: \$3/);
  srcMatch(read(join('test', 'wg_perf_test.cpp')), /textureBindMemo\(\);/);
});

test('OT3-1029 (round 7): a kept batch is refreshed in apply order and gone through at its answered asks; the matrices and the light list have blocks of their own', opts, () => {
  const leaf = read('wg_leaf.hpp');
  // The apply log and the batch's location index: a refresh visits the locations applied since.
  srcMatch(leaf, /static constexpr std::size_t kLog = 64;/);
  srcMatch(body(leaf, 'bool appliedSince(std::uint64_t since, F&& f) const'), /if \(since > mCounter \|\| mCounter - since > kLog\)\s*return false;/);
  srcMatch(leaf, /long refreshApplied\(const LocationGenerations& gens, std::uint64_t since, std::int16_t\* location, std::size_t n,/);
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  const ids = body(bridge, 'void uniformsId(const UniformAsk* asks, std::size_t n, UniformValue* out, bool* found,');
  srcMatch(ids, /omw::wg::leaf::refreshApplied\(\*gens, memo\.leafApplies, memo\.location, n, memo\.indexed,/);
  srcMatch(ids, /memo\.sparse = answeredCount <= UniformBatchMemo::kAsks;/);
  srcMatch(ids, /memo\.sparse = false; \/\/ every ask answered/);
  // The scene: sparse only when the inputs said so this call, and the unfound asks still counted.
  const scene = read('wgpu_scene.cpp');
  const bind = body(scene, 'bool bindResources(const Program& prog, const DrawInputs& inputs, WGPURenderPassEncoder rp,');
  srcMatch(bind, /plan\.batch\.sparse = false; \/\/ OT3-1029: only an implementation that kept the batch says so/);
  srcMatch(bind, /if \(asked && plan\.batch\.sparse && plan\.tracked\)/);
  srcMatch(bind, /for \(const std::uint32_t k : plan\.unfound\)\s*member\(k, true\);/);
  srcMatch(bind, /same = plan\.foundCount - written;/);
  // The maps' hash 8 bytes a step, and the watch memo sized for an exterior.
  srcMatch(read('wg_perf.hpp'), /inline std::uint64_t wordHash\(const void\* data, std::size_t n\)/);
  srcMatch(body(scene, 'WGPURenderPipeline pipelineFor(const PipelineKey& key, const Program& prog, PipelineNeed need)'), /omw::wg::perf::wordHash\(scratchKeyBytes\.data\(\), scratchKeyBytes\.size\(\)\)/);
  srcMatch(read('wg_perf.hpp'), /texMemo=%\.1f sparse=%\.1f( applied=%\.1f direct=%\.1f records=%\.1f(?: "\s*"slices=%\.1f sameGraph=%\.1f sameMesh=%\.1f(?: keptDraws=%\.1f keepMiss=%\.1f keepRecords=%\.1f)?)?)?(?: "\s*"fastBinds=%\.1f fastBlocks=%\.1f fastGroups=%\.1f)?"/);
  srcMatch(read(join('test', 'wg_leaf_test.cpp')), /appliedRefresh\(\);/);
});

test('OT3-1029 (round 7): the per-draw matrices and the light list have uniform blocks of their own, shared by both stages', opts, () => {
  const scene = read('wgpu_scene.cpp');
  // A block both stages declare (wgsl-prep SHARED_BLOCKS) is planned once per member.
  srcMatch(scene, /return x\.id == id && x\.layout\.offset == u\.offset;/);
  const prep = readFileSync(join(DIR, 'wgsl-prep.mjs'), 'utf8');
  srcMatch(prep, /\{ binding: 2, name: 'OmwDrawUniforms', members: \[\['osg_ModelViewMatrix', 'mat4'\], \['osg_ModelViewProjectionMatrix', 'mat4'\], \['osg_NormalMatrix', 'mat3'\]\] \}/);
  srcMatch(prep, /\{ binding: 3, name: 'OmwLightUniforms', members: \[\['PointLightCount', 'int'\], \['LightBuffer', 'mat4', 'array'\]\] \}/);
  // The bench measures today's shaders before and after (reflect-lb32, reflect-shared).
  for (const set of ['reflect-lb32', 'reflect-shared'])
    assert.ok(existsSync(join(DIR, 'tools', 'osg-bench', set, 'pairs.txt')), set);
});

test('OT3-1029 (round 8): a kept batch answers the locations the leaf applied from its record of the apply, and the matrix block needs no batch', opts, () => {
  const leaf = read('wg_leaf.hpp');
  // The leaf records what it applied at each location, with a token taken then.
  srcMatch(body(leaf, 'void issued(int location, const void* value = nullptr, std::uint64_t token = 0)'), /mApplied\[static_cast<std::size_t>\(location\)\] = Applied\{ value, token \};/);
  srcMatch(leaf, /Applied appliedAt\(int location\) const/);
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  const fast = body(bridge, 'struct WgUniformHooks');
  srcMatch(fast, /gens\.issued\(location, &u, omw::wg::perf::newValueToken\(\)\);/);
  // A refresh reads the record (no name, slot or list search), the uniform's values as lookup() gives them.
  const ids = body(bridge, 'void uniformsId(const UniformAsk* asks, std::size_t n, UniformValue* out, bool* found,');
  srcMatch(ids, /const omw::wg::leaf::LocationGenerations::Applied rec = gens->appliedAt\(memo\.location\[i\]\);\s*(?:\/\/[^\n]*\n\s*)?if \(rec\.value(?: && !nameOf\(asks\[i\]\)\.projectionUniform)?\s*&& valuesOf\(\*static_cast<const osg::Uniform\*>\(rec\.value\), out\[i\]\)\)\s*\{\s*out\[i\]\.token = rec\.token;(?:\s*\/\/[^\n]*\n\s*out\[i\]\.source = rec\.value;\s*out\[i\]\.version = [^\n]*)?\s*found\[i\] = true;\s*location = memo\.location\[i\];/);
  srcMatch(body(bridge, 'static bool valuesOf(const osg::Uniform& u, UniformValue& out)'), /getFloatArray\(\)[\s\S]*getIntArray\(\)[\s\S]*getUIntArray\(\)[\s\S]*return false;/);
  // The per-draw matrices' block straight from the state; a subclass with values of its own asks.
  const hpp = read('wgpu_scene.hpp');
  srcMatch(hpp, /virtual bool drawMatrices\(DrawMatrices& out\) const\s*\{\s*\(void\)out;\s*return false;\s*\}/);
  srcMatch(body(bridge, 'bool drawMatrices(DrawMatrices& out) const override'), /if \(mSpecial\)\s*return false;[\s\S]*BuiltinUniform::ModelView[\s\S]*BuiltinUniform::ModelViewProjection[\s\S]*BuiltinUniform::Normal[\s\S]*out\.normalToken = v\.token;/);
  const scene = read('wgpu_scene.cpp');
  const bind = body(scene, 'bool bindResources(const Program& prog, const DrawInputs& inputs, WGPURenderPassEncoder rp,');
  srcMatch(bind, /if \(asked && plan\.matrices && inputs\.drawMatrices\(dm\)\)/);
  srcMatch(bind, /v\.token = which == 2 \? dm\.normalToken : 0;/);
  srcMatch(bind, /plan\.batch\.owner = nullptr;\s*\+\+perf\.drawBlocksDirect;/);
  srcMatch(body(scene, 'void listBlock(BlockPlan& plan, const DrawInputs& inputs)'), /plan\.matrices = !plan\.asks\.empty\(\)/);
  // The perf line says how many of each.
  srcMatch(read('wg_perf.hpp'), /applied=%\.1f direct=%\.1f records=%\.1f(?: "\s*"slices=%\.1f sameGraph=%\.1f sameMesh=%\.1f(?: keptDraws=%\.1f keepMiss=%\.1f keepRecords=%\.1f)?)?(?: "\s*"fastBinds=%\.1f fastBlocks=%\.1f fastGroups=%\.1f)?"/);
  srcMatch(scene, /applied: \$0, direct: \$1, records: \$2/);
  srcMatch(read(join('test', 'wg_leaf_test.cpp')), /appliedRecords\(\);/);
});

test('OT3-1029 (round 8): a geometry keeps its draw record (modules, program, buffers read, pipelines, index lists) and a draw like it binds them without deriving', opts, () => {
  const scene = read('wgpu_scene.cpp');
  // What a record must match: everything the derivations read.
  const match = body(scene, 'const VertexBuf::DrawRecord* matchRecord(const VertexBuf& v, const DrawSource& d, bool clip) const');
  srcMatch(match, /if \(v\.version != d\.geometryVersion \|\| !\(v\.buffer \|\| v\.range\.valid\(\)\)\)\s*return nullptr;/);
  for (const k of ['!recordHolds(r)', 'r.geometryVersion != d.geometryVersion', 'r.vsId != d.vertex.id', 'r.fsId != d.fragment.id',
    'r.clip != clip', 'r.primCount != d.primitives.size()', '!recordPassMatches(r)', '!sameGlState(r.gl, d.gl)'])
    assert.ok(match.includes(k), k);
  srcMatch(match, /q\.id == p\.id && q\.version == p\.version && q\.glMode == p\.glMode && q\.first == p\.first\s*&& q\.count == p\.count && q\.instances == p\.instances/);
  const pass = body(scene, 'bool recordPassMatches(const VertexBuf::DrawRecord& r) const');
  for (const k of ['passColorCount', 'passOpaqueAlpha', 'passSamples', 'passDepth', 'passConv.reversedZ', 'passConv.flipY', 'passColor[i]'])
    assert.ok(pass.includes(k), k);
  // Never for streamed geometry, an occlusion query or a dump; stale on any forgetObject.
  const draw = body(scene, 'bool Scene::draw(const DrawSource& draw)');
  srcMatch(draw, /const bool recordable = !draw\.dynamic && !draw\.occlusion\.geometry && draw\.vertex\.id && draw\.fragment\.id/);
  srcMatch(draw, /&& !I\.dumping\(\);/);
  srcMatch(body(scene, 'void Scene::forgetObject(const void* id)'), /\+\+I\.recordEpoch;/);
  // A recorded primitive is drawn with its kept pipeline and index list: no derivation in that branch.
  const hit = draw.slice(draw.indexOf('if (rec)\n            {\n                const Impl::VertexBuf::DrawRecord::Prim& rp'), draw.indexOf('Impl::VertexBuf::DrawRecord::Prim* kp'));
  srcMatch(hit, /pipe = rp\.pipeline;\s*ib = rp\.indices;\s*instances = rp\.drawInstances;/);
  for (const banned of ['indicesFor(', 'pipelineFor(', 'derivePipelineState(']) assert.ok(!hit.includes(banned), banned);
  // The record is written only after every primitive was gone through.
  srcMatch(draw, /keep->primCount = static_cast<std::uint8_t>\(draw\.primitives\.size\(\)\);[\s\S]*keep->valid = true;/);
  // sameGlState compares every field (scene_logic_test).
  srcMatch(read(join('test', 'scene_logic_test.cpp')), /sameGlState tells every field apart/);
});

test('OT3-1029 (round 8): osg-bench gives each reflection its own GLSL and times the cull; OT3-1162 is measured with OSG\'s leaves too', opts, () => {
  const bench = readFileSync(join(DIR, 'tools', 'osg-bench', 'osg_bench.cpp'), 'utf8');
  srcMatch(bench, /\+ \(bench_env_int\("BENCH_SHARED_MODULES", 0\) \? std::string\(\) : "\/\/ " \+ hash \+ "\\n"\);/);
  srcMatch(bench, /osg-bench: SceneView::cull %\.3f ms a frame, cull %\.3f us a draw/);
  srcMatch(readFileSync(join(DIR, 'tools', 'osg-bench', 'pre.js'), 'utf8'), /process\.env\.BENCH_WGLEAF === '0'\)\s*globalThis\.__omwWgpuLeaf = false;/);
});

test('OT3-1029 (round 9): a uniform block binds a slice of the frame whose members were written from the same sources; the perf line counts same-state and same-mesh leaves', opts, () => {
  const perf = read('wg_perf.hpp');
  // A member's ident: the answer's source and version, else its token; {} never written (zero bytes).
  srcMatch(perf, /struct ValueIdent\s*\{\s*const void\* source = nullptr;\s*std::uint64_t version = 0;/);
  srcMatch(body(perf, 'inline std::uint64_t identShare(std::size_t member, const ValueIdent& v)'), /if \(!v\.source && !v\.version\)\s*return 0;/);
  // The frame's slices: another serial is never found, every hit checked member by member.
  const find = body(perf, 'const Slice* find(std::uint32_t layout, std::uint64_t hash, const ValueIdent* idents, std::size_t n,');
  srcMatch(find, /if \(!layout \|\| serial != mSerial\)\s*return nullptr;/);
  srcMatch(find, /if \(mArena\[e\.at \+ i\] != idents\[i\]\)\s*return nullptr;/);
  // The bridge names the uniform an answer's values come from (and its modified count), on both paths.
  const hpp = read('wgpu_scene.hpp');
  srcMatch(hpp, /const void\* source = nullptr;\s*std::uint32_t version = 0;\s*\};/);
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  srcMatch(bridge, /out\.source = u;\s*out\.version = u->getModifiedCount\(\);/);
  srcMatch(bridge, /out\[i\]\.source = rec\.value;\s*out\[i\]\.version = static_cast<const osg::Uniform\*>\(rec\.value\)->getModifiedCount\(\);/);
  srcMatch(body(bridge, 'bool answer(const UniformAsk& a, UniformValue& o, const ProgramAsks& program, bool& fromLeaf,'), /o\.token = 0;\s*o\.source = nullptr;/);
  // The scene: the idents first, then the frame's slices; a hit takes the slice's bytes into the mirror
  // and writes nothing; a new slice is kept for the blocks of its layout.
  const scene = read('wgpu_scene.cpp');
  const bind = body(scene, 'bool bindResources(const Program& prog, const DrawInputs& inputs, WGPURenderPassEncoder rp,');
  srcMatch(bind, /for \(const std::uint32_t k : pending\)\s*noteIdent\(plan, plan\.asked\[k\], plan\.answers\[k\]\);\s*if \(\(!pending\.empty\(\) \|\| plan\.memo\.serial != frameSerial\) && plan\.sliceable\(\)\)\s*hit = blockSlices\.find\(/);
  srcMatch(bind, /std::memcpy\(block, uniformRing\.mirrors\[hit->chunk\]\.data\(\) \+ hit->offset, b\.size\);/);
  srcMatch(bind, /plan\.memo\.remember\(frameSerial, chunk, offset\);\s*\+\+perf\.uniformSlices;/);
  srcMatch(bind, /if \(plan\.sliceable\(\)\)[^\n]*\n\s*blockSlices\.keep\(plan\.layoutId, plan\.identHash/);
  assert.equal(bind.split('writeAnswer(').length, 2, 'one write path, after the slices were looked at');
  const note = body(scene, 'static void noteIdent(BlockPlan& plan, std::uint32_t i, const UniformValue& v)');
  srcMatch(note, /if \(!v\.floats && !v\.ints\)\s*return;/);
  srcMatch(note, /const std::uint8_t opaque = !v\.source && !v\.token \? 1 : 0;/);
  srcMatch(scene, /bool sliceable\(\) const \{ return layoutId != 0 && !matrices && opaqueMembers == 0; \}/);
  // The leaves under the previous leaf's StateGraph, and with its drawable.
  const render = body(bridge, 'void render(osg::RenderInfo& renderInfo, osgUtil::RenderLeaf* previous) override');
  srcMatch(render, /if \(previous && previous->_parent == _parent\)\s*\{\s*\+\+omw::wg::perf::gSameGraphLeaves;\s*if \(previous->_drawable == _drawable\)\s*\+\+omw::wg::perf::gSameMeshLeaves;/);
  srcMatch(perf, /records=%\.1f "\s*"slices=%\.1f sameGraph=%\.1f sameMesh=%\.1f(?: keptDraws=%\.1f keepMiss=%\.1f keepRecords=%\.1f)?(?: "\s*"fastBinds=%\.1f fastBlocks=%\.1f fastGroups=%\.1f)?"/);
  srcMatch(scene, /slices: \$0, sameGraph: \$1, sameMesh: \$2/);
  srcMatch(read(join('test', 'wg_perf_test.cpp')), /blockSlices\(\);/);
});

test('OT3-1029 (round 9): a block\'s unused names never set are counted per draw and added per name, before the frame\'s counts are read', opts, () => {
  const scene = read('wgpu_scene.cpp');
  const bind = body(scene, 'bool bindResources(const Program& prog, const DrawInputs& inputs, WGPURenderPassEncoder rp,');
  // Listed again when the program sets a name the first time (setGen) or the block is listed again,
  // the draws counted before with the names they had.
  srcMatch(bind, /if \(plan\.unusedGen != prog\.setGen\)\s*\{\s*flushUnused\(plan\);/);
  srcMatch(bind, /flushUnused\(plan\); \/\/ \(counted with the names it had\)\s*plan\.unusedGen = 0;\s*listBlock\(plan, inputs\);/);
  srcMatch(bind, /if \(!plan\.unusedLive\.empty\(\) && plan\.unusedDraws\+\+ == 0\)\s*unusedPlans\.push_back\(&plan\);/);
  assert.ok(!bind.includes('noteMiss(false, MissKind::Unused, id)'), 'no per-draw noteMiss for an unused name');
  srcMatch(scene, /if \(!everSet\[id\]\)\s*\+\+setGen;/);
  // At the frame's end before the counts are copied; dropped with a frame that never ended.
  const end = body(scene, 'void Scene::endFrame()');
  srcMatch(end, /I\.flushAllUnused\(\);[^\n]*\n\s*I\.last = I\.stats;/);
  srcMatch(scene, /p->unusedDraws = 0;[^\n]*\n\s*\}?\s*I\.unusedPlans\.clear\(\);[\s\S]{0,400}I\.stats = FrameStats\(\);/);
  srcMatch(read('scene_logic.hpp'), /void add\(bool texture, MissKind kind, std::uint32_t id, std::uint32_t n = 1\)/);
  srcMatch(read(join('test', 'scene_logic_test.cpp')), /CHECK_EQ\(many\.tally\(nameOf\)\.line\(5\), one\.tally\(nameOf\)\.line\(5\)\);/);
});

test('OT3-1029 (round 9): a kept texture group\'s notes are replayed once per run of the same notes, as many times as draws', opts, () => {
  const scene = read('wgpu_scene.cpp');
  const bind = body(scene, 'bool bindResources(const Program& prog, const DrawInputs& inputs, WGPURenderPassEncoder rp,');
  srcMatch(bind, /if \(!\(tp->pendingDraws && tp->pendingNotes == e->notes\)\)\s*\{\s*flushTextureNotes\(\*tp\);\s*tp->pendingNotes = e->notes;\s*\}/);
  srcMatch(bind, /if \(!e->notes\.empty\(\) && tp->pendingDraws\+\+ == 0 && !tp->queued\)/);
  assert.ok(!/for \(const std::uint64_t note : e->notes\)\s*noteMiss/.test(bind), 'no per-draw replay');
  const flush = body(scene, 'void flushTextureNotes(Program::TextureGroupPlan& tp)');
  srcMatch(flush, /missCounts\.add\(true, kind, id, static_cast<std::uint32_t>\(n\)\);/);
  srcMatch(flush, /stats\.missingTextures[\s\S]*stats\.glDefaultTextures[\s\S]*stats\.unusedTextures\)\s*\+= n;/);
  srcMatch(body(scene, 'void flushAllUnused()'), /flushTextureNotes\(tp\);\s*tp\.queued = false;/);
  srcMatch(scene, /tp\.pendingDraws = 0;\s*tp\.queued = false;\s*\}\s*I\.notedGroups\.clear\(\);/);
});

test('OT3-1029 (round 9): OpenMW\'s projectionMatrix is kept in a batch answered in the same clip convention, and refreshed remapped', opts, () => {
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  const every = body(bridge, 'static bool askedEveryDraw(const UniformAsk& a)');
  srcMatch(every, /return nameOf\(a\)\.builtin != BuiltinUniform::None;/);
  assert.ok(!every.includes('projectionUniform'), 'the projection uniform is no longer volatile');
  const ids = body(bridge, 'void uniformsId(const UniformAsk* asks, std::size_t n, UniformValue* out, bool* found,');
  srcMatch(ids, /const std::uint8_t convention = static_cast<std::uint8_t>\(conventionKey\(\)\);/);
  srcMatch(ids, /memo\.epoch == epoch\s*&& memo\.convention == convention/);
  srcMatch(ids, /if \(rec\.value && !nameOf\(asks\[i\]\)\.projectionUniform\s*&& valuesOf\(/);
  srcMatch(ids, /memo\.located = locate;\s*memo\.convention = convention;/);
  srcMatch(read('wgpu_scene.hpp'), /std::uint8_t convention = 0;/);
});

test('OT3-1875: every leaf of a drawable has its own record, and the records of leaves no longer drawn go', opts, () => {
  // the policy itself: wg_keep_test.cpp slots() (webgpu-logic.test.ts builds and runs it)
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  srcMatch(bridge, /mutable omw::wg::keep::SlotTable<KeepSlot> mKeep;/);
  srcMatch(bridge, /return mKeep\.take\(structure, camera, gKeepFrame, \[&\]\(KeepSlot& slot\) \{\s*flushKeepReplay\(slot\.record\);/);
  // between two frames, when no replay is pending and nothing recorded is unsubmitted
  srcMatch(bridge, /endFrame\(\);\s*frame = f;\s*\+\+gKeepFrame;[^\n]*\n\s*sweepKeptDraws\(\);/);
  // a drawable freed on another thread leaves the list before its records go
  srcMatch(bridge, /~RecorderCallback\(\) override\s*\{\s*keepOwners\(\)\.remove\(this\);/);
});

test('OT3-2277: every leaf not kept counts one reason, and a line names them', opts, () => {
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp')), scene = read('wgpu_scene.cpp');
  const kd = body(bridge, 'bool keepDraw(osg::RenderInfo& info, FastState& state, osgUtil::RenderLeaf& leaf)');
  // the ways out before the slot say theirs, the ways out after it say the slot's
  for (const why of ['Kind', 'Bin', 'Depth', 'Slot']) srcMatch(kd, new RegExp(`return unkept\\(Unkept::${why}\\);`), why);
  srcMatch(kd, /auto record = \[&\]\(\) \{\s*omw::wg::perf::unkept\(slot->why\);/);
  assert.equal((kd.match(/return false;/g) ?? []).length, 3, 'off, no frame, and the helper that counted');
  // a record given up on says why, and one made is only new
  const ck = body(bridge, 'void completeKeep(KeepSlot& slot, const osgUtil::StateGraph* graph, osg::State& state, const osg::Geometry& g,');
  assert.doesNotMatch(ck, /refused\(\)/);
  srcMatch(ck, /return refused\(static_cast<Unkept>\(slot\.scene\.refused\)\);/);
  srcMatch(ck, /slot\.why = Unkept::New;/);
  // the scene's half, and the line
  srcMatch(scene, /kr->refused = static_cast<std::uint8_t>\(pipelinePending \? Unkept::Pipeline : I\.recordWhy\);/);
  srcMatch(scene, /"\[gpu\] draws not kept a frame: %s\\n"/);
  srcMatch(scene, /__omwWgpuPerf\.unkept = UTF8ToString\(\$0\)/);
});

test('OT3-2250: a render bin\'s own StateSet rules its draws out only when it holds something', opts, () => {
  // what counts as something: wg_keep_test.cpp binStates() (webgpu-logic.test.ts builds and runs it)
  const bins = body(read(join('osg', 'osg_wgpu_bridge.cpp')), 'bool keepableBins(osg::RenderInfo& info)');
  srcMatch(bins, /bin->getStateSet\(\) : nullptr\)\s*if \(!omw::wg::keep::holdsNothing\(\*ss\)\)\s*return false;/);
});

test('OT3-1029 (round 11): an unchanged leaf\'s draw is kept from its record: checked without applying, held objects, the scene\'s side drawn again', opts, () => {
  const keep = read('wg_keep.hpp');
  // What is checked: the epoch, the geometry, the chain's structure, the textures read, then only the
  // levels that moved (another StateSet or uniform objects: found again by name; other modified counts).
  const check = body(keep, 'Verdict check(Record& r, const Chain& c, std::uint64_t geometry, std::uint64_t epoch, Ops& ops,');
  const order = ['return Verdict::Epoch;', 'return Verdict::Geometry;', 'return Verdict::Chain;', 'return Verdict::Texture;',
    'const bool refind = c.sets[l] != r.sets[l] || c.uniforms[l] != r.uniforms[l];'].map((m) => check.indexOf(m));
  assert.ok(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1]!)), 'checked in that order');
  srcMatch(check, /if \(!refind && c\.versions\[l\] == r\.versions\[l\]\)\s*continue;/);
  srcMatch(check, /const void\* u = refind \? ops\.uniformAt\(c\.sets\[l\], s\.name\) : s\.uniform;/);
  srcMatch(check, /if \(s\.projection\)\s*return Verdict::Uniform;/);
  // a refusal changes nothing in the record: the sources are updated after every level was gone through
  assert.ok(check.indexOf('r.sources[i].uniform = r.found[i].uniform;') > check.lastIndexOf('return Verdict::Uniform;'));
  // the structure: uniform names (by name id) and override values, attributes with their contents, not
  // the texture attributes (per unit) nor the uniform objects (their own hash and modified counts)
  const hash = body(keep, 'SetHash hashSet(const Set& s, unsigned textureType, Content&& content)');
  srcMatch(hash, /st = mix\(st, content\(entry\.first\.get\(\)\)\);/);
  srcMatch(hash, /if \(static_cast<unsigned>\(key\.first\) == textureType\)\s*continue;/);
  srcMatch(hash, /ver = mix\(ver, entry\.first\.get\(\) \? static_cast<std::uint64_t>\(entry\.first->getModifiedCount\(\)\) : 0\);/);
  // the per-pass memo never moves a value within a serial
  srcMatch(keep, /std::vector<V> mPool = std::vector<V>\(kSlots \/ 4\); \/\/ never resized/);
  // The bridge: the frame (and pass) first, the chain, the slot by structure, the check, the moved levels
  // held, the moved values handed over, the scene; then the applies replayed lazily.
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  const kd = body(bridge, 'bool keepDraw(osg::RenderInfo& info, FastState& state, osgUtil::RenderLeaf& leaf)');
  const steps = ['if (!gRecorder.ensureFrameAndPass(info))', 'const omw::wg::keep::Chain& chain = keepChain(leaf._parent);',
    'KeepSlot* slot = cb->keepSlot(chain.structure, camera);', 'omw::wg::keep::check(slot->record, chain,',
    'pinLevel(*slot, l, static_cast<const osg::StateSet*>(chain.sets[l]));', 'if (!StateInputs::valuesOf(*u, value))',
    'if (!Scene::instance().drawKept(slot->scene, matrices))', 'slot->record.pending = pcp;'].map((m) => kd.indexOf(m));
  assert.ok(steps.every((v, i) => v > 0 && (i === 0 || v > steps[i - 1]!)), 'keepDraw in that order');
  srcMatch(kd, /if \(type != typeid\(osg::Geometry\) && type != typeid\(Terrain::TerrainDrawable\)\)\s*return unkept\(Unkept::Kind\);/);
  srcMatch(kd, /if \(!cb \|\| cb->readback\(\) \|\| cb->owner\(\) != drawable\)[^\n]*\s*return unkept\(Unkept::Kind\);\s*if \(!keepableBins\(info\)\)\s*return unkept\(Unkept::Bin\);/);
  srcMatch(kd, /opaqueDepthFor\(gOpaqueDepth\.mark, tex,/);
  // the leaf: OSG's stack moves always, the StateSet applied unless kept, and owed to the next full leaf
  const render = body(bridge, 'void render(osg::RenderInfo& renderInfo, osgUtil::RenderLeaf* previous) override');
  srcMatch(render, /needApply = needApply \|\| gOwedApply;/);
  srcMatch(render, /if \(keepDraw\(renderInfo, fast, \*this\)\)\s*\{\s*gOwedApply = needApply;/);
  srcMatch(render, /if \(gOwedApply && previous && previous->_parent == _parent\)\s*state\.apply\(_parent->getStateSet\(\)\);/);
  // what a record compares by address is held; records are made after the full draw, by the draw's chain
  // (round 13: through pinSet, which the shared blocks use too)
  srcMatch(body(bridge, 'void pinLevel(KeepSlot& slot, std::uint32_t l, const osg::StateSet* ss)'), /pinSet\(slot\.pins\[l\], ss\);/);
  srcMatch(body(bridge, 'void pinSet(std::vector<osg::ref_ptr<const osg::Referenced>>& pins, const osg::StateSet* ss)'), /pins\.emplace_back\(ss\);/);
  const complete = body(bridge, 'void completeKeep(KeepSlot& slot, const osgUtil::StateGraph* graph, osg::State& state, const osg::Geometry& g,');
  srcMatch(complete, /if \(ks\.value\.source != top \|\| ks\.value\.version != top->getModifiedCount\(\)\)\s*return refused\(Unkept::Value\);/);
  srcMatch(complete, /pinGeometry\(slot, g\);/);
  // the replay before the program's next applies and at the frame's end; the StateSet memos per pass
  srcMatch(body(bridge, 'struct WgUniformHooks'), /flushKeepReplay\(\*pending->record\);/);
  srcMatch(bridge, /flushKeepReplays\(\); \/\/ OT3-1029 \(round 11\)/);
  srcMatch(bridge, /passOpen = true;\s*(?:\+\+passesOpened;\s*)?\+\+gKeepSerial;/);
  srcMatch(body(bridge, 'int keepMode()'), /\/\[\?&\]wgkeep=\(\[01\]\)\(&\|#\|\$\)\//);
  // The scene: recorded by the full draw, drawn again with every check before the first call.
  const scene = read('wgpu_scene.cpp');
  const draw = body(scene, 'bool Scene::draw(const DrawSource& draw)');
  srcMatch(draw, /I\.recording = kr && recordable \? kr : nullptr;/);
  srcMatch(draw, /if \(I\.recording && drew && !I\.recordFail && !pipelinePending && kr->groups\.size\(\) == prog->groups\.size\(\)\)/);
  const block = body(scene, 'void recordKeptBlock(const Program& prog, std::uint32_t g, std::size_t bi, const ReflectedBlock& b,');
  srcMatch(block, /else if \(prog\.wasSet\(mem\.id\)\)\s*\{\s*recordFail = true;/);
  const kept = body(scene, 'bool Scene::drawKept(KeptDraw& k, const DrawInputs& matrices)');
  const first = ['I.purgeReleasedViews();', '!I.keptHolds(k)',
    'cached.version != k.geometryVersion', 'if (!matrices.drawMatrices(dm))', 'const bool timed = I.drawTimes.tick(I.perf);'].map((m) => kept.indexOf(m));
  assert.ok(first.every((v, i) => v > 0 && (i === 0 || v > first[i - 1]!)), 'drawKept checks before it binds');
  assert.ok(kept.indexOf('I.passSetBindGroup(') > kept.indexOf('const bool timed'), 'nothing bound before the checks');
  srcMatch(kept, /I\.blockSlices\.find\(kb\.layoutId, kb\.identHash, kb\.idents\.data\(\), kb\.idents\.size\(\), I\.frameSerial\)/);
  srcMatch(kept, /for \(const std::uint32_t i : kb\.unpacked\)/);
  // the perf line, the bench and the host test
  srcMatch(read('wg_perf.hpp'), /sameMesh=%\.1f keptDraws=%\.1f keepMiss=%\.1f keepRecords=%\.1f(?: "\s*"fastBinds=%\.1f fastBlocks=%\.1f fastGroups=%\.1f)?"/);
  srcMatch(scene, /keptDraws: \$0, keepMiss: \$1, keepRecords: \$2/);
  const bench = read(join('tools', 'osg-bench', 'osg_bench.cpp'));
  for (const v of ['BENCH_LIGHT_FRESH', 'BENCH_ANIMATE', 'BENCH_UNIFORM_EVERY', 'BENCH_TEXSWAP', 'BENCH_STATE_EVERY', 'BENCH_MOVE', 'BENCH_HIDE'])
    assert.ok(bench.includes(`"${v}"`), v);
  srcMatch(read(join('tools', 'osg-bench', 'pre.js')), /process\.env\.BENCH_KEEP === '0'/);
  const t = read(join('test', 'wg_keep_test.cpp'));
  for (const f of ['stateChanges();', 'textureSwaps();', 'lightChanges();', 'animated();', 'unchangedAndMoving();', 'culledThenVisible();'])
    assert.ok(t.includes(f), f);
});

test('OT3-1029 (round 12): the frame uniforms have one block of their own (binding 4), the bake checks the blocks, the bench measures it by name', opts, () => {
  // wgsl-prep: one fixed layout at binding 4 for every program, split by frameBlockOf (the bench's reflections too).
  const prep = read('wgsl-prep.mjs');
  srcMatch(prep, /export const FRAME_BLOCK = \{\s*binding: 4, name: 'OmwFrameUniforms', members: \[/);
  srcMatch(prep, /export function frameBlockOf\(members\)/);
  srcMatch(prep, /const frame = frameBlockOf\(/);
  srcMatch(prep, /members: b\.members\.filter\(\(m\) => !m\.pad\)/);
  // the bake: each sidecar block against naga's struct, both stages of a program alike
  const bake = read('wgsl-bake.mjs');
  srcMatch(bake, /export function checkBlocks\(programs, wgslOf, reflectOf\)/);
  srcMatch(bake, /for \(const p of checkBlocks\(corpus\.programs \|\| \[\], \(h\) => wgslByHash\.get\(h\), \(h\) => reflectByHash\.get\(h\)\)\)/);
  // the bench: reflect-frame made from reflect-shared by the bake's own split, built and copied
  srcMatch(read(join('tools', 'osg-bench', 'frame-reflect.mjs')), /import \{ FRAME_BLOCK, UNIFORM_GROUP, frameBlockOf, layoutBlock \} from '\.\.\/\.\.\/wgsl-prep\.mjs';/);
  assert.ok(existsSync(join(DIR, 'tools', 'osg-bench', 'reflect-frame', 'pairs.txt')));
  srcMatch(read(join('tools', 'osg-bench', 'build.sh')), /for set in reflect-lb32 reflect-shared reflect-frame; do/);
  for (const f of readdirSync(join(DIR, 'tools', 'osg-bench', 'reflect-frame')).filter((f) => f.endsWith('.reflect'))) {
    const text = read(join('tools', 'osg-bench', 'reflect-frame', f));
    srcMatch(text, /^block 0 4 512$/m, f);
    srcNoMatch(text, /^uniform 0 [01] \d+ \w+ \d+ (sun_position|projectionMatrix|osg_Fog_color|near|screenRes)$/m, f);
  }
  // the checksum by name: every reflected member of a group's blocks, in both the full and the kept path
  const scene = read('wgpu_scene.cpp');
  assert.equal((scene.match(/omw::wg::perf::namedMember\(mem\.m->reflection\.uniforms\[mem\.ui\]\.name,/g) || []).length, 2);
  assert.equal((scene.match(/omw::wg::perf::namedFold\(\);/g) || []).length, 2);
  srcMatch(read(join('tools', 'osg-bench', 'osg_bench.cpp')), /osg-bench: named contents checksum %016llx/);
  // the host test of a root uniform set every frame
  assert.ok(read(join('test', 'wg_keep_test.cpp')).includes('frameUniformsEveryFrame();'));
});

test('OT3-1029 (round 13): a kept draw\'s frame and light-list blocks are shared by the records reading them from the same uniforms, synced once and bound from one slice', opts, () => {
  // the scene's frame block is wgsl-prep's FRAME_BLOCK (group 0, binding 4), its light block OmwLightUniforms
  const prep = read('wgsl-prep.mjs');
  const binding = /export const FRAME_BLOCK = \{\s*binding: (\d+),/.exec(prep);
  const light = /\{ binding: (\d+), name: 'OmwLightUniforms'/.exec(prep);
  assert.ok(binding && light);
  const hpp = read('wgpu_scene.hpp');
  srcMatch(hpp, new RegExp(`constexpr std::uint32_t kFrameBlockBinding = ${binding[1]};`));
  srcMatch(hpp, new RegExp(`constexpr std::uint32_t kLightBlockBinding = ${light[1]};`));
  srcMatch(hpp, /constexpr std::uint32_t kFrameBlockGroup = 0;/);
  // wg_keep.hpp: the shared sources leave the record's level loop and are synced in check(), once in sync
  const keep = read('wg_keep.hpp');
  srcMatch(keep, /struct Shared\s*\{/);
  srcMatch(keep, /bool sync\(Shared& s, const Chain& c, Ops& ops, std::uint64_t& refound\)/);
  srcMatch(keep, /for \(Shared\* s : r\.shared\)\s*\{\s*if \(!s \|\| !s->valid \|\| \(!s->inSync\(c\) && !ops\.syncShared\(\*s, c\)\)\)\s*return Verdict::Uniform;/);
  srcMatch(keep, /while \(i < own && sources\[i\]\.level < l\)/);
  srcMatch(keep, /const Source& s = r\.current\(own\);/);
  // the scene: a frame block with every member answered may be shared; a shared one binds its cached slice
  const scene = read('wgpu_scene.cpp');
  srcMatch(scene, /kb\.shareable = g == kFrameBlockGroup && \(b\.binding == kFrameBlockBinding \|\| b\.binding == kLightBlockBinding\)\s*&& !unsetHere;/);
  const kept = body(scene, 'bool Scene::drawKept(KeptDraw& k, const DrawInputs& matrices)');
  srcMatch(kept, /if \(kb\.shared\)\s*\{[\s\S]*?if \(sh\.sliceSerial == I\.frameSerial && sh\.sliceGen == sh\.gen\)/);
  assert.ok(kept.indexOf('if (kb.shared)') < kept.indexOf('else if (kb.matrices)'));
  // the bridge: joined in completeKeep before the sources are sorted, synced through KeepOps, swept
  const bridge = read(join('osg', 'osg_wgpu_bridge.cpp'));
  const complete = body(bridge, 'void completeKeep(KeepSlot& slot, const osgUtil::StateGraph* graph, osg::State& state, const osg::Geometry& g,');
  assert.ok(complete.indexOf('shareKeptBlocks(slot, chain, inputs);') > 0 && complete.indexOf('shareKeptBlocks(slot, chain, inputs);') < complete.indexOf('r.sortSources()'));
  srcMatch(complete, /r\.shared\.clear\(\);[^\n]*\n\s*slot\.shared\.clear\(\);/);
  srcMatch(bridge, /bool syncShared\(omw::wg::keep::Shared& sh, const omw::wg::keep::Chain& c\) const/);
  srcMatch(bridge, /e\.scene\.moved\(src\.scene, value\);/);
  // a block two light lists pull apart in one pass: the second record moves to the block of its own sets
  srcMatch(bridge, /if \(sh\.seen == gKeepSerial\)/);
  srcMatch(bridge, /conflict = &sh;\s*return false;/);
  srcMatch(bridge, /if \(rejoinShared\(\*slot, \*conflict, chain, matrices\)\)\s*v = omw::wg::keep::check\(/);
  srcMatch(read('wg_keep.hpp'), /s->seen = ops\.pass\(\);/);
  srcMatch(bridge, /sweepSharedBlocks\(\); \/\/ OT3-1029 \(round 13\)/);
  srcMatch(bridge, /gens\.issued\(s\.location, r\.current\(s\)\.uniform,/);
  // OT3-3491: a moved projection does not give the block up: remapped once, by the draw's own pass convention
  // (another convention's block is refused before anything in it moves), and copied, as the bridge's buffer is
  // the next camera's by the time the block is written. A record's own projection still refuses.
  const syncShared = body(bridge, 'bool syncShared(omw::wg::keep::Shared& sh, const omw::wg::keep::Chain& c) const');
  srcMatch(syncShared, /if \(e\.projects && e\.convention != inputs\.conventionKey\(\)\)\s*return false;/);
  assert.ok(syncShared.indexOf('e.convention !=') < syncShared.indexOf('omw::wg::keep::sync('), 'before the sync');
  srcMatch(syncShared, /src\.projection \? inputs\.projectionOf\(\*u, value\) : StateInputs::valuesOf\(\*u, value\)/);
  srcMatch(body(bridge.slice(bridge.lastIndexOf('bool rejoinShared(')), 'bool rejoinShared('), /\(old\.projects && e->convention != old\.convention\)\)[^\n]*\s*continue;/);
  srcMatch(bridge, /e->projects = old\.projects;\s*e->convention = old\.convention;/);
  assert.ok(!body(keep, 'bool sync(Shared& s, const Chain& c, Ops& ops, std::uint64_t& refound)').includes('projection'));
  srcMatch(body(keep, 'Verdict check(Record& r, const Chain& c, std::uint64_t geometry, std::uint64_t epoch, Ops& ops,'),
    /if \(s\.projection\)\s*return Verdict::Uniform;/);
  srcMatch(hpp, /s\.held = !v\.source && v\.floats && v\.count <= 16;/);
  srcMatch(kept, /writeAnswer\(src\.uniform, src\.layout, token, src\.floats\(\),/);
  // the host test and the bench's counters
  assert.ok(read(join('test', 'wg_keep_test.cpp')).includes('sharedFrameBlock();'));
  srcMatch(read(join('tools', 'osg-bench', 'osg_bench.cpp')), /osg-bench: shared blocks: %llu joins, %llu made, %\.2f syncs a frame/);
});
