// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-247 (WG5): the offline GLSL ES 3.00 -> WGSL bake (wasm-build/webgpu/wgsl-bake.mjs, the
// binding-layout prep wgsl-prep.mjs, the host permutations permutations.mjs).
// Always: the corpus format, the GLSL prep and the WG5 layout (uniform blocks with WGSL offsets,
// split samplers, specialised sampler functions, matrix varyings, shared varying locations, the
// .reflect sidecar), the omwfx re-assembly, the coverage check against the real shader tree and
// techniques, the pinned tool fetch, and that the default build never sees any of it. With the
// pinned tools (fetch-shader-tools.sh) present: a fixture translates, and the HOST corpus (every
// permutation the web engine builds, expanded by its own ShaderManager compiled for the host) is
// all valid GLSL ES 3.00 and translates, validates and passes WG6's own sidecar parser. With a
// captured corpus (wasm-build/webgpu/wgsl/corpus.json) present too: every captured shader does.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const BAKE = join(ROOT, 'wasm-build', 'webgpu', 'wgsl-bake.mjs');
const SHADERS = join(ROOT, 'openmw', 'files', 'shaders');
const opts = existsSync(BAKE) && existsSync(SHADERS) ? {} : { skip: 'wasm-build/ and openmw/ are not part of the server image' };
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const load = async (): Promise<Any> => import(BAKE);
const PREP = join(ROOT, 'wasm-build', 'webgpu', 'wgsl-prep.mjs');
const PERMS = join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs');
const loadPrep = async (): Promise<Any> => import(PREP);
const loadPerms = async (): Promise<Any> => import(PERMS);

const VERT = `#version 300 es
precision highp float;
precision highp int;
uniform mat4 osg_ModelViewProjectionMatrix;
uniform mat4 osg_ModelViewMatrix;
in vec4 osg_Vertex;
in vec4 osg_MultiTexCoord0;
out vec2 diffuseMapUV;
out float linearDepth;
#line 0 1
vec4 modelToClip(vec4 pos) { return osg_ModelViewProjectionMatrix * pos; }
#line 12 0
void main()
{
    gl_Position = modelToClip(osg_Vertex);
    diffuseMapUV = osg_MultiTexCoord0.xy;
    linearDepth = -(osg_ModelViewMatrix * osg_Vertex).z;
}
`;
const FRAG = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DShadow;
uniform sampler2D diffuseMap;
uniform sampler2DShadow shadowTexture0;
uniform vec4 osg_FrontMaterial_diffuse;
uniform float alphaRef;
in vec2 diffuseMapUV;
in float linearDepth;
out vec4 omw_FragColor;
void main()
{
    vec4 c = texture(diffuseMap, diffuseMapUV) * osg_FrontMaterial_diffuse;
    if (c.a < alphaRef) discard;
    float lit = texture(shadowTexture0, vec3(diffuseMapUV, linearDepth * 0.001));
    omw_FragColor = vec4(c.rgb * lit, c.a);
}
`;

test('prepForGlslang: ES 300 -> ES 310 for a Vulkan target, body untouched; anything else refused', opts, async () => {
  const b = await load();
  const out = b.prepForGlslang(VERT);
  assert.ok(out.startsWith('#version 310 es\nprecision highp float;\n'));
  assert.equal(out.slice('#version 310 es\n'.length), VERT.slice('#version 300 es\n'.length));
  assert.throws(() => b.prepForGlslang('#version 120\nvoid main(){}'), /300 es/);
  assert.throws(() => b.prepForGlslang('void main(){}\n#version 300 es\n'), /300 es/);
});

test('loadCorpus: format checked, GL stage enums mapped, sources deduplicated by content, hashes verified', opts, async () => {
  const b = await load();
  const c = b.loadCorpus(JSON.stringify({
    format: 'omw-shaderlog/1',
    keys: ['compatibility/objects.vert|forcePPL=0', 'compatibility/objects.vert|forcePPL=0', 'compatibility/objects.frag|forcePPL=0'],
    sources: [{ stage: 35633, source: VERT }, { stage: 35632, source: FRAG }, { stage: 35633, source: VERT }],
  }));
  assert.equal(c.keys.length, 2);
  assert.equal(c.sources.length, 2);
  assert.equal(c.sources[0].stage, 'vert');
  assert.equal(c.sources[1].stage, 'frag');
  srcMatch(c.sources[0].hash, /^[0-9a-f]{16}$/);
  assert.notEqual(c.sources[0].hash, c.sources[1].hash);
  assert.throws(() => b.loadCorpus('{"format":"other"}'), /omw-shaderlog/);
  assert.throws(() => b.loadCorpus(JSON.stringify({ format: 'omw-shaderlog/1', sources: [{ stage: 1, source: '' }] })), /stage/);
  assert.throws(() => b.loadCorpus(JSON.stringify({ format: 'omw-shaderlog/1', sources: [{ stage: 35633, source: VERT, hash: '0000000000000000' }] })), /mismatch/);
  assert.equal(b.templateOfKey('compatibility/water.frag|refraction_enabled=1|x=2'), 'compatibility/water.frag');
});

test('omwfxPasses: every pass each shipped technique lists is found, by name', opts, async () => {
  const b = await load();
  const dir = join(ROOT, 'openmw', 'files', 'data', 'shaders');
  const files = readdirSync(dir).filter((f) => f.endsWith('.omwfx')).sort();
  assert.deepEqual(files, ['adjustments.omwfx', 'bloomlinear.omwfx', 'cloudshade.omwfx', 'contact.omwfx', 'debug.omwfx', 'edgeaa.omwfx', 'eyeadapt.omwfx', 'godrays.omwfx', 'internal_distortion.omwfx', 'smaa.omwfx', 'ssao.omwfx']);
  for (const f of files) {
    const text = readFileSync(join(dir, f), 'utf8');
    const listed = /passes\s*=\s*([^;]+);/.exec(text)![1]!.split(',').map((s) => s.trim());
    const found = b.omwfxPasses(text).map((p: Any) => p.name);
    assert.deepEqual(found.slice().sort(), listed.slice().sort(), f);
    for (const p of b.omwfxPasses(text)) assert.ok(b.passFingerprint(p.body).length > 0, `${f}:${p.name} has a body`);
  }
});

test('coverage: names every scene template the walk never requested and every omwfx pass it never compiled', opts, async () => {
  const b = await load();
  const all: string[] = b.sceneTemplates();
  assert.ok(all.includes('compatibility/objects.vert') && all.includes('compatibility/water.frag'));
  assert.ok(!all.some((t) => t.startsWith('lib/')), 'lib/ pieces are #included, not requested');
  for (const t of Object.keys(b.NOT_ON_WEB)) assert.ok(all.includes(t), `NOT_ON_WEB lists ${t}, which is not a template`);
  const want = all.filter((t) => !(t in b.NOT_ON_WEB));
  // Synthesize what a capture of the four techniques looks like: each pass body lands inside a
  // fragment source with fx/pass.cpp's omw. -> omw_ rewrite applied.
  const dir = join(ROOT, 'openmw', 'files', 'data', 'shaders');
  const fx: string[] = [];
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.omwfx'))) {
    for (const p of b.omwfxPasses(readFileSync(join(dir, f), 'utf8'))) fx.push('#version 300 es\n' + p.body.replaceAll('omw.', 'omw_'));
  }
  const corpus = (keys: string[], frags: string[]) => ({ keys, sources: frags.map((source, i) => ({ hash: String(i), stage: 'frag', source })) });

  const full = b.coverage(corpus(want.map((t) => `${t}|a=1`), fx));
  assert.deepEqual(full.missingTemplates, []);
  assert.deepEqual(full.missingPasses, []);

  const gaps = b.coverage(corpus(want.filter((t) => t !== 'compatibility/water.frag'), fx.filter((s) => !/color\.rgb = \(color\.rgb - vec3\(0\.5\)\) \* uContrast \+ 0\.5;/.test(s))));
  assert.deepEqual(gaps.missingTemplates, ['compatibility/water.frag']);
  assert.deepEqual(gaps.missingPasses, ['adjustments.omwfx:main']);
});

test('default build untouched: no build script runs the bake, no WGSL in fsroot, the capture is ?shaderlog=1 only', opts, () => {
  for (const f of [['Dockerfile'], ['wasm-build', 'link-openmw.sh']]) {
    srcNoMatch(read(...f), /wgsl-bake|fetch-shader-tools|shaderlog|permutations\.mjs|wgsl-prep|shader_expand|corpus\.host/, f.join('/'));
  }
  // OT3-1500: build-prod.sh rebakes the WGSL on the host before the engine build, but ONLY for an
  // OMW_WEBGPU=1 build; outside that block it runs no shader tooling, so a WebGL2-only build is untouched (OT3-2124: 1 is build-prod's default).
  const bp = read('deploy', 'build-prod.sh');
  const gated = /\n(\s*)if \[ "\$OMW_WEBGPU" = 1 \]; then\n[\s\S]*?\n\1fi\n/.exec(bp);
  assert.ok(gated && /wgsl-bake\.mjs/.test(gated[0]), 'build-prod.sh rebakes the WGSL inside the OMW_WEBGPU=1 block');
  srcNoMatch(bp.replace(gated![0], '\n'), /wgsl-bake|fetch-shader-tools|shaderlog|permutations\.mjs|wgsl-prep|shader_expand|corpus\.host/, 'deploy/build-prod.sh outside the OMW_WEBGPU=1 block');
  // The host tooling (and the >1 GB .tools/ with the Rust toolchain) never reaches the docker
  // build context; the WGSL the OMW_WEBGPU=1 link ships (wgsl/pack, wgsl/templates) does, and wgsl/out, which it compares.
  const di = read('.dockerignore').split('\n').map((l) => l.trim());
  for (const p of ['wasm-build/webgpu/.tools', 'wasm-build/webgpu/tools', 'wasm-build/webgpu/permutations.mjs',
    'wasm-build/webgpu/wgsl-prep.mjs', 'wasm-build/webgpu/wgsl-pack.mjs', 'wasm-build/webgpu/wgsl/corpus.host.json', 'wasm-build/webgpu/wgsl/captured-keys.txt']) assert.ok(di.includes(p), `.dockerignore lacks ${p}`);
  // OT3-2589: the host tools of the new path's folder stay out too, its C++ does not.
  for (const p of ['*.mjs', 'tools', 'thread-test']) assert.ok(di.includes(`wasm-build/webgpu/gen/${p}`), `.dockerignore lacks gen/${p}`);
  assert.ok(!di.some((l) => /^wasm-build\/webgpu\/(gen|osg)(\/?|\/\*|.*pp)$/.test(l)), 'the C++ of gen/ and osg/ must stay in the context');
  assert.ok(!di.some((l) => /^wasm-build\/webgpu\/wgsl\/?(out|pack|templates)?\/?$/.test(l)), 'wgsl/out, wgsl/pack and wgsl/templates must stay in the context');
  srcMatch(read('.gitignore'), /\nwasm-build\/webgpu\/wgsl\/corpus\.host\.json\n/);
  const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [e.name]));
  if (existsSync(join(ROOT, 'fsroot'))) assert.equal(walk(join(ROOT, 'fsroot')).filter((n) => n.endsWith('.wgsl')).length, 0);
  const html = read('play', 'index.html');
  srcMatch(html, /if \(\/\[\?&\]shaderlog=1\(&\|\$\)\/\.test\(location\.search\) && window\.WebGL2RenderingContext\) \(function\(\)\{/);
  assert.equal(html.match(/P\.shaderSource = /g)?.length, 1, 'the one wrapper, inside the guarded block');
  srcMatch(read('.gitignore'), /\nwasm-build\/webgpu\/\.tools\/?\nwasm-build\/webgpu\/wgsl\/out\//);
});

const tools = async () => (await load()).findTools();

test('translate: a fixture shaped like the engine output goes GLSL ES -> SPIR-V -> WGSL and validates', opts, async (t) => {
  const b = await load();
  const tl = await tools();
  if (!tl.glslang || !tl.naga) { t.skip('glslang/naga not built: flock /tmp/omw-build.lock bash wasm-build/webgpu/fetch-shader-tools.sh'); return; }
  const work = tmpDir('wgsl-test-');
  try {
    for (const [stage, source] of [['vert', VERT], ['frag', FRAG]] as const) {
      const r = await b.translate({ hash: b.hashSource(source), stage, source }, tl, work);
      assert.equal(r.error, undefined, `${stage}: ${r.step}: ${r.error}`);
      srcMatch(r.wgsl, stage === 'vert' ? /@vertex/ : /@fragment/);
      // OT3-921: GL GLSL's clip space is WebGPU's (y up). naga's SPIR-V reader negates
      // gl_Position.y unless told to keep the coordinate space, which would draw every canvas
      // pass upside down and cancel the bridge's render-texture flip.
      srcNoMatch(r.wgsl, /gl_Position(\.y|\[1u?\])\s*=\s*-/, `${stage}: naga negated clip y`);
    }
    assert.ok(b.NAGA_SPV_ARGS.includes('--keep-coordinate-space'));
  } finally { rmSync(work, { recursive: true, force: true }); }
});

test('the bake runs several translators at once, keeps the order, and gives up on a tool that hangs, not on a slow machine', opts, async () => {
  const b = await load();
  let now = 0, most = 0;
  const out = await b.inParallel([30, 1, 20, 1, 10, 1], async (ms: number) => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, ms)); now--; return ms * 2; }, 3);
  assert.deepEqual([out, most], [[60, 2, 40, 2, 20, 2], 3]);
  assert.deepEqual(await b.inParallel([], async () => 1), []);
  assert.deepEqual([b.bakeJobs({ OMW_WGSL_JOBS: '5' }), b.bakeJobs({}) >= 1, b.bakeJobs({}) <= 16], [5, true, true]);
  const ok = await b.runTool(process.execPath, ['-e', 'console.log(1);console.error(2);process.exit(3)']);
  assert.deepEqual([ok.status, ok.stdout.trim(), ok.stderr.trim()], [3, '1', '2']);
  const hung = await b.runTool(process.execPath, ['-e', 'setInterval(()=>{},1000)'], 500);
  assert.ok(hung.status !== 0 && /no answer in 0\.5 s/.test(hung.stderr), JSON.stringify(hung));
  assert.notEqual((await b.runTool('/nonexistent-tool', [])).status, 0);
});

test('the captured corpus: every scene shader and omwfx pass translates (lists every one that does not)', opts, async (t) => {
  const b = await load();
  if (!existsSync(b.DEFAULT_CORPUS)) { t.skip('no capture yet: ?shaderlog=1 walk, omwShaderDump() -> wasm-build/webgpu/wgsl/corpus.json (docs/WEBGPU.md WG5)'); return; }
  const tl = await tools();
  if (!tl.glslang || !tl.naga) { t.skip('glslang/naga not built: wasm-build/webgpu/fetch-shader-tools.sh'); return; }
  const corpus = b.loadCorpus(readFileSync(b.DEFAULT_CORPUS, 'utf8'));
  const cov = b.coverage(corpus);
  const r = await b.bake(corpus, tl, null);
  const lines = [
    ...cov.missingTemplates.map((x: string) => `uncovered template ${x}`),
    ...cov.missingPasses.map((x: string) => `uncovered omwfx pass ${x}`),
    ...r.failed.map((f: Any) => `untranslatable ${f.hash}.${f.stage} at ${f.step}: ${f.error.split('\n')[0]}`),
  ];
  assert.equal(lines.length, 0, `${lines.length} problem(s):\n${lines.join('\n')}`);
});

// ---- the WG5 binding layout (wgsl-prep.mjs) -----------------------------------------------------
// Preprocessed (glslang -E) GLSL shaped like the engine's: loose uniforms incl. a mat2 and a vec3
// array, a shadow sampler read through a helper taking a sampler2DShadow (textureProj), a depth
// texture read as a float, a mat3 varying, a reserved ES 3.10 word, OSG vertex inputs.
const PRE_VERT = `#version 310 es
precision highp float;
precision highp int;
in vec4 osg_Vertex;
in vec3 osg_Normal;
in vec4 osg_MultiTexCoord0;
in vec4 aOffset;
uniform mat4 osg_ModelViewProjectionMatrix;
uniform mat3 osg_NormalMatrix;
uniform float alphaRef;
uniform vec3 positions[4];
out vec2 diffuseMapUV;
centroid out vec3 passLighting;
out mat3 normalToViewMatrix;
out float unusedByFragment;
void main()
{
    gl_Position = osg_ModelViewProjectionMatrix * (osg_Vertex + aOffset);
    diffuseMapUV = osg_MultiTexCoord0.xy;
    passLighting = positions[1] * alphaRef;
    normalToViewMatrix = osg_NormalMatrix;
    unusedByFragment = 1.0;
}
`;
const PRE_FRAG = `#version 310 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp sampler2DShadow;
layout(location = 0) out vec4 _fragData0;
uniform sampler2D diffuseMap;
uniform sampler2DShadow shadowTexture0;
uniform sampler2D opaqueDepthTex;
uniform mat2 bumpMapMatrix;
uniform float alphaRef;
uniform bool particleFade;
in vec2 diffuseMapUV;
centroid in vec3 passLighting;
in mat3 normalToViewMatrix;
vec4 omw_shadow2DProj(sampler2DShadow s, vec4 c) { return vec4(textureProj(s, c)); }
float depthAt(sampler2D d, vec2 uv) { return texture(d, uv).r; }
void main()
{
    vec4 sample = texture(diffuseMap, diffuseMapUV);
    vec2 b = bumpMapMatrix * diffuseMapUV;
    float s = omw_shadow2DProj(shadowTexture0, vec4(b, 0.5, 1.0)).r;
    float d = depthAt(opaqueDepthTex, diffuseMapUV);
    if (sample.a < alphaRef) discard;
    _fragData0 = vec4(normalToViewMatrix * passLighting * s * d, particleFade ? sample.a : 1.0);
}
`;

test('wgsl-prep layoutBlock: WGSL uniform layout, the one scene_logic.cpp computes (ripples blobber block)', opts, async () => {
  const p = await loadPrep();
  // scene_logic_test.cpp checks the hand-written blobber sidecar against its layoutBlock for
  // { vec4[100], int, float, vec2 }: the JS layout must give the same offsets and size.
  const reflect = read('wasm-build', 'webgpu', 'wgsl', 'templates', 'core', 'ripples_blobber.comp.wgsl.reflect');
  const want = [...reflect.matchAll(/^uniform \d+ \d+ (\d+) /gm)].map((m) => Number(m[1]));
  const size = Number(/^block \d+ \d+ (\d+)/m.exec(reflect)![1]);
  const l = p.layoutBlock([{ type: 'vec4', arrayCount: 100 }, { type: 'int', arrayCount: 0 }, { type: 'float', arrayCount: 0 }, { type: 'vec2', arrayCount: 0 }]);
  assert.deepEqual(l.offsets, want);
  assert.equal(l.size, size);
  // vec3 then float packs into the vec3's last 4 bytes; mat3 is three 16-byte columns.
  assert.deepEqual(p.layoutBlock([{ type: 'vec3', arrayCount: 0 }, { type: 'float', arrayCount: 0 }, { type: 'mat3', arrayCount: 0 }, { type: 'bool', arrayCount: 0 }]),
    { offsets: [0, 12, 16, 64], size: 80 });
  assert.throws(() => p.layoutBlock([{ type: 'mat2', arrayCount: 0 }]), /mat2/);
});

test('wgsl-prep: the fragment stage gets one uniform block, split samplers, specialised sampler functions', opts, async () => {
  const p = await loadPrep();
  const { glsl, meta } = p.prepareForWgsl(PRE_FRAG, 'frag', new Map([['diffuseMapUV', 0], ['normalToViewMatrix_c0', 1],
    ['normalToViewMatrix_c1', 2], ['normalToViewMatrix_c2', 3], ['passLighting', 4]]));
  // one std140 block at group 0 binding 1, mat2 widened to a vec4 read back as mat2(v.xy, v.zw)
  srcMatch(glsl, /layout\(std140, set = 0, binding = 1\) uniform OmwFragmentUniforms \{\n\s+vec4 omw_m2_bumpMapMatrix;\n\s+float alphaRef;\n\s+bool particleFade;\n\};/);
  srcMatch(glsl, /mat2\(omw_m2_bumpMapMatrix\.xy, omw_m2_bumpMapMatrix\.zw\) \* diffuseMapUV/);
  srcNoMatch(glsl, /^\s*uniform (float|bool|mat2) /m);
  assert.deepEqual(meta.block, { group: 0, binding: 1, size: 32, members: [
    { name: 'bumpMapMatrix', type: 'vec4', arrayCount: 0, offset: 0 }, { name: 'alphaRef', type: 'float', arrayCount: 0, offset: 16 },
    { name: 'particleFade', type: 'bool', arrayCount: 0, offset: 20 }] });
  // samplers: texture + sampler pairs at group 1, bindings 2i / 2i+1; uses construct the pair
  srcMatch(glsl, /layout\(set = 1, binding = 0\) uniform highp texture2D diffuseMap;\nlayout\(set = 1, binding = 1\) uniform highp sampler diffuseMap_smp;/);
  srcMatch(glsl, /layout\(set = 1, binding = 3\) uniform highp samplerShadow shadowTexture0_smp;/);
  srcMatch(glsl, /texture\(sampler2D\(diffuseMap, diffuseMap_smp\), diffuseMapUV\)/);
  // a helper taking a sampler is copied per global sampler (naga cannot type a depth texture or
  // comparison sampler that arrives as a parameter); textureProj on a shadow sampler divides by w
  srcMatch(glsl, /omw_shadow2DProj__shadowTexture0\(\s*vec4 c\)\{ return vec4\(texture\(sampler2DShadow\(shadowTexture0, shadowTexture0_smp\), omw_projShadow\( c\)\)\); \}/);
  srcMatch(glsl, /omw_shadow2DProj__shadowTexture0\(vec4\(b, 0\.5, 1\.0\)\)/);
  srcMatch(glsl, /vec3 omw_projShadow\(highp vec4 c\) \{ return c\.xyz \/ c\.w; \}/);
  srcMatch(glsl, /depthAt__opaqueDepthTex\(diffuseMapUV\)/);
  srcNoMatch(glsl, /\bomw_shadow2DProj\(|sampler2DShadow s\b|\bdepthAt\(/);
  assert.deepEqual(meta.textures.map((t: Any) => `${t.binding} ${t.unit} ${t.dim} ${t.sample} ${t.name}`),
    ['0 0 2d float diffuseMap', '2 1 2d depth shadowTexture0', '4 2 2d unfilterable opaqueDepthTex']);
  assert.deepEqual(meta.samplers.map((s: Any) => `${s.binding} ${s.kind} ${s.name}`),
    ['1 filtering diffuseMap', '3 comparison shadowTexture0', '5 nonfiltering opaqueDepthTex']);
  // the mat3 varying arrives as three columns at the caller's locations, rebuilt before main
  srcMatch(glsl, /layout\(location = 1\) in vec3 normalToViewMatrix_c0;/);
  srcMatch(glsl, /layout\(location = 4\) centroid in vec3 passLighting;/);
  srcMatch(glsl, /void main\(\)\n\{\n    normalToViewMatrix = mat3\(normalToViewMatrix_c0, normalToViewMatrix_c1, normalToViewMatrix_c2\);\n    omw_wgsl_main\(\);\n\}/);
  // `sample` is reserved in GLSL ES 3.10 (the Vulkan GLSL glslang compiles)
  srcMatch(glsl, /vec4 omw_es310_sample = /);
  srcNoMatch(glsl, /\bsample\b/);
});

test('wgsl-prep: the copy of a sampler function keeps its whole body, also with `if (...) {` in it', opts, async () => {
  const p = await import(PREP) as any;
  const pre = `#version 310 es
precision highp float;
uniform sampler2D map1;
in vec2 uv;
out vec4 color;
float grain(sampler2D map, vec2 at, float amount)
{
    float fine;
    if (amount > 1.5)
    {
        fine = texture(map, at).x;
    }
    else
    {
        fine = texture(map, at * 2.0).x;
    }
    return fine;
}
void main() { color = vec4(grain(map1, uv, 2.0)); }
`;
  const { glsl } = p.prepareForWgsl(pre, 'frag', new Map([['uv', 0]]));
  const copy = glsl.slice(glsl.indexOf('float grain__map1('));
  srcMatch(copy, /^float grain__map1\(\s*vec2 at, float amount\)\s*\{\s*float fine;\s*if \(amount > 1\.5\)\s*\{/);
  assert.equal(glsl.match(/float fine;/g)?.length, 1, 'the original is gone, its copy is whole');
});

test('wgsl-prep: the vertex stage gets fixed input locations, widened arrays, and only the varyings a fragment reads', opts, async () => {
  const p = await loadPrep();
  const locs = new Map([['diffuseMapUV', 0], ['normalToViewMatrix_c0', 1], ['normalToViewMatrix_c1', 2], ['normalToViewMatrix_c2', 3], ['passLighting', 4]]);
  const { glsl, meta } = p.prepareForWgsl(PRE_VERT, 'vert', locs);
  srcMatch(glsl, /layout\(location = 0\) in vec4 osg_Vertex;/);
  srcMatch(glsl, /layout\(location = 1\) in vec3 osg_Normal;/);
  srcMatch(glsl, /layout\(location = 8\) in vec4 osg_MultiTexCoord0;/);
  srcMatch(glsl, /layout\(location = 6\) in vec4 aOffset;/); // groundcover.cpp addBindAttribLocation
  assert.deepEqual(meta.inputs.map((i: Any) => `${i.location} ${i.slot} ${i.name}`),
    ['0 position osg_Vertex', '1 normal osg_Normal', '6 attrib6 aOffset', '8 texcoord0 osg_MultiTexCoord0']);
  // vec3 array -> vec4 array read through .xyz; reflected as vec3 (16-byte stride either way)
  srcMatch(glsl, /vec4 positions\[4\];/);
  srcMatch(glsl, /positions\[1\]\.xyz \* alphaRef/);
  const pos = meta.block.members.find((m: Any) => m.name === 'positions');
  // OT3-1029 (round 7): the matrices went to the shared draw block (SHARED_BLOCKS), so the stage's own
  // block is alphaRef then the array, aligned to 16
  assert.deepEqual(pos, { name: 'positions', type: 'vec3', arrayCount: 4, offset: 16 });
  assert.equal(meta.block.binding, 0);
  assert.deepEqual(meta.block.members.map((m: Any) => m.name), ['alphaRef', 'positions']);
  assert.deepEqual(meta.shared, [{ group: 0, binding: 2, size: 176, members: [
    { name: 'osg_ModelViewMatrix', type: 'mat4', arrayCount: 0, offset: 0 },
    { name: 'osg_ModelViewProjectionMatrix', type: 'mat4', arrayCount: 0, offset: 64 },
    { name: 'osg_NormalMatrix', type: 'mat3', arrayCount: 0, offset: 128 }] }]);
  srcMatch(glsl, /layout\(std140, set = 0, binding = 2\) uniform OmwDrawUniforms \{\n    highp mat4 osg_ModelViewMatrix;\n    highp mat4 osg_ModelViewProjectionMatrix;\n    highp mat3 osg_NormalMatrix;\n\};/);
  // a vertex output no paired fragment reads keeps no location: a private, not an interface value
  srcMatch(glsl, /^float unusedByFragment;$/m);
  srcMatch(glsl, /layout\(location = 4\) centroid out vec3 passLighting;/);
  srcMatch(glsl, /void main\(\)\n\{\n    omw_wgsl_main\(\);\n    normalToViewMatrix_c0 = normalToViewMatrix\[0\];\n    normalToViewMatrix_c1 = normalToViewMatrix\[1\];\n    normalToViewMatrix_c2 = normalToViewMatrix\[2\];\n\}/);
  assert.throws(() => p.prepareForWgsl('#version 310 es\nin vec4 mystery;\nvoid main(){ gl_Position = mystery; }\n', 'vert'), /mystery has no location/);
});

// OT3-1029 (round 7): the per-draw matrices and the light list each in a block of their own, one
// binding both stages share, in a fixed layout both agree on whatever each declares.
test('wgsl-prep SHARED_BLOCKS: the matrices and the light list leave the stage blocks for shared bindings with one layout', opts, async () => {
  const p = await loadPrep();
  assert.deepEqual(p.SHARED_BLOCKS.map((b: Any) => [b.binding, b.name]), [[2, 'OmwDrawUniforms'], [3, 'OmwLightUniforms']]);
  const head = '#version 310 es\nprecision highp float;\nprecision highp int;\n';
  const vert = head + 'in vec4 osg_Vertex;\nuniform mat4 osg_ModelViewMatrix;\nuniform mat4 projectionMatrix;\nuniform mat4 LightBuffer[32];\nuniform int PointLightCount;\nout vec4 c;\n' +
    'void main(){ gl_Position = projectionMatrix * osg_ModelViewMatrix * osg_Vertex; c = LightBuffer[PointLightCount][0]; }\n';
  const frag = head + 'layout(location = 0) out vec4 o;\nin vec4 c;\nuniform mat3 osg_NormalMatrix;\nuniform int PointLightCount;\nuniform float alphaRef;\n' +
    'void main(){ o = vec4(osg_NormalMatrix * c.xyz, float(PointLightCount) * alphaRef); }\n';
  const v = p.prepareForWgsl(vert, 'vert', new Map([['c', 0]])).meta;
  const f = p.prepareForWgsl(frag, 'frag', new Map([['c', 0]])).meta;
  const at = (m: Any, binding: number) => m.shared.find((b: Any) => b.binding === binding);
  // the draw block: every matrix declared in both stages, at the same offsets
  assert.deepEqual(at(v, 2), at(f, 2));
  assert.equal(at(v, 2).size, 176);
  // the light list: the count first, the array last, so a stage without the array agrees on the count
  assert.deepEqual(at(v, 3).members.map((m: Any) => `${m.offset} ${m.name}`), ['0 PointLightCount', '16 LightBuffer']);
  assert.equal(at(v, 3).size, 16 + 64 * 32);
  assert.deepEqual(at(f, 3).members.map((m: Any) => `${m.offset} ${m.name}`), ['0 PointLightCount']);
  // what stays in each stage's own block (round 12: projectionMatrix went to the frame block, FRAME_BLOCK)
  assert.equal(v.block, null);
  assert.deepEqual(at(v, 4).members.map((m: Any) => m.name), ['projectionMatrix']);
  assert.deepEqual(f.block.members.map((m: Any) => m.name), ['alphaRef']);
  // the sidecar lists every block the WGSL declares
  const text = p.reflectText(v, '@group(0) @binding(2) var<uniform> b: B;\n@group(0) @binding(3) var<uniform> c: C;\n@group(0) @binding(4) var<uniform> d: D;\n', '');
  assert.deepEqual(text.split('\n').filter((l: string) => l.startsWith('block')), ['block 0 2 176', 'block 0 3 2064', 'block 0 4 512']);
  assert.ok(text.includes('uniform 0 3 16 mat4 32 LightBuffer'));
  // another shape (a vec4 light array) stays in the stage's block; so do omwfx-only uniforms
  const odd = p.prepareForWgsl(head + 'uniform vec4 LightBuffer[8];\nuniform int PointLightCount;\nlayout(location = 0) out vec4 o;\nvoid main(){ o = LightBuffer[PointLightCount]; }\n', 'frag').meta;
  assert.deepEqual(odd.shared, []);
  assert.deepEqual(odd.block.members.map((m: Any) => m.name), ['LightBuffer', 'PointLightCount']);
  assert.deepEqual(p.prepareForWgsl(PRE_FX_VERT.replace('layout(location = 0) ', ''), 'vert').meta.shared, []);
});

// OT3-1029 (round 12): the frame uniforms (sun, fog, projection, view and shadow matrices, screen, near/far...)
// leave every stage block for ONE block at binding 4, in one fixed layout for every program: a material block
// then holds only its material's values and stays byte-identical between frames.
test('wgsl-prep FRAME_BLOCK: the frame uniforms leave the stage blocks for one fixed layout at binding 4, pads unreflected', opts, async () => {
  const p = await loadPrep();
  assert.equal(p.FRAME_BLOCK.binding, 4);
  assert.equal(p.FRAME_BLOCK.name, 'OmwFrameUniforms');
  for (const n of ['projectionMatrix', 'osg_ViewMatrixInverse', 'shadowSpaceMatrix0', 'sun_position', 'osg_Fog_color', 'near', 'far', 'screenRes', 'clipPlane'])
    assert.ok(p.FRAME_BLOCK.members.some(([m]: [string]) => m === n), n);
  // no material value is a frame value
  for (const n of ['osg_FrontMaterial_diffuse', 'colorMode', 'alphaRef', 'emissiveMult', 'osg_TextureMatrix0', 'envMapColor'])
    assert.ok(!p.FRAME_BLOCK.members.some(([m]: [string]) => m === n), n);
  const head = '#version 310 es\nprecision highp float;\nprecision highp int;\n';
  const vert = head + 'in vec4 osg_Vertex;\nuniform mat4 osg_ModelViewMatrix;\nuniform mat4 projectionMatrix;\nuniform vec4 sun_position;\nuniform vec4 osg_FrontMaterial_diffuse;\n' +
    'uniform mediump float near;\nout vec4 c;\nvoid main(){ gl_Position = projectionMatrix * osg_ModelViewMatrix * osg_Vertex; c = sun_position * osg_FrontMaterial_diffuse * near; }\n';
  const frag = head + 'layout(location = 0) out vec4 o;\nin vec4 c;\nuniform vec4 osg_Fog_color;\nuniform float far;\nuniform float alphaRef;\nuniform vec4 sun_position;\n' +
    'void main(){ o = c * osg_Fog_color * far * alphaRef + sun_position; }\n';
  const vp = p.prepareForWgsl(vert, 'vert', new Map([['c', 0]]));
  const fp = p.prepareForWgsl(frag, 'frag', new Map([['c', 0]]));
  const at = (m: Any, binding: number) => m.shared.find((b: Any) => b.binding === binding);
  const vf = at(vp.meta, 4), ff = at(fp.meta, 4);
  // one size for every stage and program; each name at its fixed offset in both stages
  assert.equal(vf.size, ff.size);
  const fixed = p.frameBlockOf(p.FRAME_BLOCK.members.map(([name, type]: [string, string]) => ({ name, type, arrayCount: 0 })));
  assert.equal(vf.size, fixed.size);
  const offsetOf = new Map(fixed.list.map((m: Any) => [m.name, m.offset]));
  for (const m of [...vf.members, ...ff.members]) assert.equal(m.offset, offsetOf.get(m.name), m.name);
  assert.ok(fixed.list.every((m: Any) => !m.pad));
  // only what the stage declares is reflected (the pads are never asked or written)
  assert.deepEqual(vf.members.map((m: Any) => m.name).sort(), ['near', 'projectionMatrix', 'sun_position']);
  assert.deepEqual(ff.members.map((m: Any) => m.name).sort(), ['far', 'osg_Fog_color', 'sun_position']);
  // the material values stay in the stage blocks
  assert.deepEqual(vp.meta.block.members.map((m: Any) => m.name), ['osg_FrontMaterial_diffuse']);
  assert.deepEqual(fp.meta.block.members.map((m: Any) => m.name), ['alphaRef']);
  // the GLSL declares the whole block in both stages, the stage's names in place, the rest as pads
  for (const g of [vp.glsl, fp.glsl]) {
    srcMatch(g, /layout\(std140, set = 0, binding = 4\) uniform OmwFrameUniforms \{\n/);
    assert.equal((g.match(/^    highp /gm) || []).length >= p.FRAME_BLOCK.members.length, true);
  }
  srcMatch(vp.glsl, /    highp mat4 projectionMatrix;\n    highp mat4 omw_framePad_osg_ViewMatrix;\n/);
  srcMatch(fp.glsl, /    highp mat4 omw_framePad_projectionMatrix;\n/);
  srcMatch(vp.glsl, /    highp float near;\n/); // (one precision in both stages)
  // a frame name declared with another type stays in the stage's block; its frame slot is a pad
  const odd = p.prepareForWgsl(head + 'uniform vec3 sun_position;\nuniform float near;\nlayout(location = 0) out vec4 o;\nvoid main(){ o = vec4(sun_position, near); }\n', 'frag').meta;
  assert.deepEqual(odd.block.members.map((m: Any) => m.name), ['sun_position']);
  assert.deepEqual(at(odd, 4).members.map((m: Any) => m.name), ['near']);
  srcMatch(p.prepareForWgsl(head + 'uniform vec3 sun_position;\nuniform float near;\nlayout(location = 0) out vec4 o;\nvoid main(){ o = vec4(sun_position, near); }\n', 'frag').glsl,
    /highp vec4 omw_framePad_sun_position;/);
  // none declared: no frame block; omwfx passes keep theirs
  assert.equal(p.frameBlockOf([{ name: 'alphaRef', type: 'float', arrayCount: 0 }]), null);
  assert.deepEqual(p.prepareForWgsl(PRE_FX_VERT_FRAME, 'vert').meta.shared, []);
  // the sidecar: the frame block with the stage's names only
  const text = p.reflectText(vp.meta, '@group(0) @binding(0) var<uniform> a: A;\n@group(0) @binding(2) var<uniform> b: B;\n@group(0) @binding(4) var<uniform> d: D;\n', '');
  assert.ok(text.includes(`block 0 4 ${fixed.size}`));
  assert.ok(text.includes(`uniform 0 4 0 mat4 0 projectionMatrix`));
  assert.ok(!text.includes('omw_framePad_'));
});

test('wgsl-bake checkBlocks: each sidecar block matches its WGSL struct, and both stages of a program agree on a shared binding', opts, async () => {
  const b = await load();
  const wgsl = 'struct F {\n    projectionMatrix: mat4x4<f32>,\n    gridSize: vec3<f32>,\n    near: f32,\n    screenRes: vec2<f32>,\n    shadowSpaceMatrix0_: mat4x4<f32>,\n}\n' +
    'struct M {\n    omw_m2_bump: vec4<f32>,\n    colorMode: i32,\n}\n' +
    '@group(0) @binding(4) \nvar<uniform> f: F;\n@group(0) @binding(1) \nvar<uniform> m: M;\n';
  const l = b.wgslUniformLayouts(wgsl);
  assert.deepEqual([...l.get('0:4').members], [['projectionMatrix', 0], ['gridSize', 64], ['near', 76], ['screenRes', 80], ['shadowSpaceMatrix0', 96]]);
  assert.equal(l.get('0:4').size, 160);
  assert.equal(l.get('0:1').size, 32);
  const reflect = (lines: string[]) => ['omw-wgsl-reflect 1', 'stage fragment', 'entry main', ...lines].join('\n') + '\n';
  const good = reflect(['block 0 4 160', 'uniform 0 4 0 mat4 0 projectionMatrix', 'uniform 0 4 76 float 0 near', 'uniform 0 4 96 mat4 0 shadowSpaceMatrix0',
    'block 0 1 32', 'uniform 0 1 0 vec4 0 bump', 'uniform 0 1 16 int 0 colorMode']);
  const vgood = reflect(['block 0 4 160', 'uniform 0 4 64 vec3 0 gridSize']);
  const files: Record<string, [string, string]> = { v: [wgsl, vgood], f: [wgsl, good] };
  const run = () => b.checkBlocks([['v', 'f']], (h: string) => files[h]![0], (h: string) => files[h]![1]);
  assert.deepEqual(run(), []);
  // a member at another offset than naga's, a size off, a name the struct lacks, the stages disagreeing
  files.f = [wgsl, good.replace('uniform 0 4 76 float 0 near', 'uniform 0 4 72 float 0 near')];
  srcMatch(run().join('\n'), /near at 76 in the WGSL, 72 in the sidecar/);
  files.f = [wgsl, good.replace('block 0 4 160', 'block 0 4 176')];
  srcMatch(run().join('\n'), /block 0:4 is 160 bytes in the WGSL, 176 in the sidecar/);
  srcMatch(run().join('\n'), /block 0:4 is 160 bytes in the vertex stage, 176 in the fragment stage/);
  files.f = [wgsl, good + 'uniform 0 4 128 float 0 far\n'];
  srcMatch(run().join('\n'), /far is reflected in block 0:4 but not in its struct/);
  files.f = [wgsl, good];
  files.v = [wgsl, reflect(['block 0 4 160', 'uniform 0 4 0 mat4 0 near'])];
  srcMatch(run().join('\n'), /near in block 0:4 at 0 and 76/);
});

// An omwfx vertex stage (its omw_* uniforms are no frame block's).
const PRE_FX_VERT_FRAME = `#version 310 es
precision highp float;
precision highp int;
uniform mat4 omw_projectionMatrix;
uniform float uGamma;
in vec2 _omw_Vertex;
out vec2 omw_TexCoord;
void main()
{
    gl_Position = omw_projectionMatrix * vec4(_omw_Vertex.xy * uGamma, 0.0, 1.0);
    omw_TexCoord = gl_Position.xy;
}
`;

// OT3-252 (WG10): the omwfx vertex stages write clip space from _omw_Vertex with no projection
// matrix, so the bridge's render-texture y flip (done through the projection uniforms) cannot
// reach them: they get omw_wgFlipY, last in the block, and main() negates y when it is non-zero.
const PRE_FX_VERT = `#version 310 es
precision highp float;
precision highp int;
uniform mat4 omw_projectionMatrix;
uniform float uGamma;
layout(location = 0) in vec2 _omw_Vertex;
out vec2 omw_TexCoord;
void main()
{
    gl_Position = vec4(_omw_Vertex.xy, 0.0, 1.0);
    omw_TexCoord = gl_Position.xy * 0.5 + 0.5;
}
`;

test('wgsl-prep clipFlip: omwfx vertex stages get omw_wgFlipY last in their block and a main() that flips clip y by it', opts, async () => {
  const p = await loadPrep();
  assert.equal(p.CLIP_FLIP_UNIFORM, 'omw_wgFlipY');
  assert.equal(p.needsClipFlip({ stage: 'vert', template: 'omwfx/adjustments.omwfx:main.vert' }), true);
  assert.equal(p.needsClipFlip({ stage: 'frag', template: 'omwfx/adjustments.omwfx:main.frag' }), false);
  assert.equal(p.needsClipFlip({ stage: 'vert', template: 'compatibility/objects.vert' }), false); // projection-driven: flipped by the bridge
  const plain = p.prepareForWgsl(PRE_FX_VERT.replace('layout(location = 0) ', ''), 'vert');
  const { glsl, meta } = p.prepareForWgsl(PRE_FX_VERT.replace('layout(location = 0) ', ''), 'vert', null, { clipFlip: true });
  // every other member keeps its offset; the flag comes last
  const names = meta.block.members.map((m: Any) => `${m.offset} ${m.type} ${m.name}`);
  assert.deepEqual(names, [...plain.meta.block.members.map((m: Any) => `${m.offset} ${m.type} ${m.name}`), '68 float omw_wgFlipY']);
  srcMatch(glsl, /void omw_wgsl_flip_main\(\)/);
  srcMatch(glsl, /void main\(\)\n\{\n    omw_wgsl_flip_main\(\);\n    if \(omw_wgFlipY != 0\.0\)\n        gl_Position\.y = -gl_Position\.y;\n\}/);
  // the texcoord is computed from the unflipped position inside the original main
  assert.ok(glsl.indexOf('omw_TexCoord = gl_Position.xy') < glsl.indexOf('omw_wgsl_flip_main();'));
  // a stage without any uniform still gets a block for the flag
  const bare = p.prepareForWgsl('#version 310 es\nin vec2 _omw_Vertex;\nvoid main(){ gl_Position = vec4(_omw_Vertex, 0.0, 1.0); }\n', 'vert', null, { clipFlip: true });
  assert.deepEqual(bare.meta.block.members.map((m: Any) => m.name), ['omw_wgFlipY']);
  srcMatch(bare.glsl, /uniform OmwVertexUniforms \{\n    highp float omw_wgFlipY;\n\};[\s\S]*void omw_wgsl_flip_main/);
  assert.throws(() => p.prepareForWgsl(PRE_FX_VERT, 'frag', null, { clipFlip: true }), /vertex stage option/);
});

test('wgsl-prep pairLocations: one table per program group, from the fragment inputs, at most 16', opts, async () => {
  const p = await loadPrep();
  const inputs: Record<string, string[]> = { f1: ['uv', 'color'], f2: ['uv', 'depth'], f3: ['n'] };
  const t = p.pairLocations([['v1', 'f1'], ['v1', 'f2'], ['v2', 'f3']], (f: string) => new Set(inputs[f]));
  assert.deepEqual([...t.get('v1')], [['color', 0], ['depth', 1], ['uv', 2]]);
  assert.equal(t.get('f2'), t.get('v1')); // the shared vertex shader agrees with both fragments
  assert.deepEqual([...t.get('f3')], [['n', 0]]);
  assert.throws(() => p.pairLocations([['v', 'f']], () => new Set(Array.from({ length: 17 }, (_, i) => `x${i}`))), /17 inter-stage locations/);
  assert.deepEqual([...p.declaredVaryings(PRE_FRAG, 'frag')].sort(),
    ['diffuseMapUV', 'normalToViewMatrix_c0', 'normalToViewMatrix_c1', 'normalToViewMatrix_c2', 'passLighting']);
});

test('wgsl-prep reflectText: the sidecar lists what the WGSL declares (naga drops unused globals) and the entry point inputs', opts, async () => {
  const p = await loadPrep();
  const { meta } = p.prepareForWgsl(PRE_FRAG, 'frag');
  const wgsl = '@group(0) @binding(1) var<uniform> u: U;\n@group(1) @binding(0) var diffuseMap: texture_2d<f32>;\n@group(1) @binding(1) var diffuseMap_smp: sampler;\n';
  const text = p.reflectText(meta, wgsl, 'compatibility/objects.frag');
  assert.equal(text, ['omw-wgsl-reflect 1', '# compatibility/objects.frag', 'stage fragment', 'entry main', 'block 0 1 32',
    'uniform 0 1 0 vec4 0 bumpMapMatrix', 'uniform 0 1 16 float 0 alphaRef', 'uniform 0 1 20 bool 0 particleFade',
    'texture 1 0 0 2d float diffuseMap', 'sampler 1 1 0 filtering diffuseMap', ''].join('\n'));
  const v = p.prepareForWgsl(PRE_VERT, 'vert').meta;
  const vt = p.reflectText(v, '@vertex \nfn main(@location(0) osg_Vertex: vec4<f32>, @location(8) t: vec4<f32>) -> VertexOutput {', '');
  assert.deepEqual(vt.split('\n').filter((l: string) => l.startsWith('input')), ['input 0 position osg_Vertex', 'input 8 texcoord0 osg_MultiTexCoord0']);
});

test('wgsl-bake checkPrograms: a fragment input the vertex stage lacks, or types differently, is a problem', opts, async () => {
  const b = await load();
  const vert = 'struct VertexOutput {\n    @builtin(position) gl_Position: vec4<f32>,\n    @location(0) member: vec2<f32>,\n    @location(1) member_1: vec3<f32>,\n}\n@vertex \nfn main(@location(0) osg_Vertex: vec4<f32>) -> VertexOutput {\n}';
  const frag = (params: string) => `@fragment \nfn main(@builtin(position) gl_FragCoord: vec4<f32>, ${params}) -> FragmentOutput {\n}`;
  assert.deepEqual([...b.stageInterface(vert, 'vert')], [[0, 'vec2<f32>'], [1, 'vec3<f32>']]);
  const w: Record<string, string> = { v: vert, ok: frag('@location(1) a: vec3<f32>'), lost: frag('@location(2) a: vec3<f32>'), type: frag('@location(0) a: vec4<f32>') };
  assert.deepEqual(b.checkPrograms([['v', 'ok']], (h: string) => w[h]), []);
  srcMatch(b.checkPrograms([['v', 'lost']], (h: string) => w[h])[0], /@location\(2\) the vertex stage does not write/);
  srcMatch(b.checkPrograms([['v', 'type']], (h: string) => w[h])[0], /vec2<f32> in the vertex stage, vec4<f32> in the fragment stage/);
});

test('permutations: key, spec and shader_expand framing; every web template is requested with its define map', opts, async () => {
  const m = await loadPerms();
  assert.equal(m.permutationKey('water.frag', { b: '1', a: '0' }), 'compatibility/water.frag|a=0|b=1');
  assert.equal(m.permutationKey('compatibility/gui.vert', {}), 'compatibility/gui.vert');
  assert.equal(m.specText({ useGLES: '1' }, [['gui.vert', {}, 'gui'], ['sky.frag', { numViews: '1' }, 'sky']]), '@useGLES=1\n>gui.vert\n.\n>sky.frag\nnumViews=1\n.\n');
  const out = Buffer.from('=== 0 ok 3\nabc\n=== 1 fail 0\n\n=== 2 ok 5\nx\ny\nz\n');
  assert.deepEqual(m.parseExpandOutput(out).map((x: Any) => [x.index, x.ok, x.source]), [[0, true, 'abc'], [1, false, ''], [2, true, 'x\ny\nz']]);
  const b = await load();
  const perms = m.permutations();
  const requested = new Set(perms.map(([t, d]: [string, Record<string, string>]) => b.templateOfKey(m.permutationKey(t, d))));
  const missing = b.sceneTemplates().filter((t: string) => !(t in b.NOT_ON_WEB) && !requested.has(t));
  assert.deepEqual(missing, []);
  // the web settings (play/index.html settingsCfg): shadows on, per-pixel lighting, radial fog, GLES
  assert.equal(m.GLOBAL_DEFINES.useGLES, '1');
  assert.equal(m.GLOBAL_DEFINES.shadows_enabled, '1');
  assert.equal(m.GLOBAL_DEFINES.forcePPL, '1');
  // every program pairs one vertex and one fragment permutation
  const ends = new Map<number, string[]>();
  for (const [t, , , ids] of perms) for (const id of ids) ends.set(id, [...(ends.get(id) || []), t.slice(t.lastIndexOf('.') + 1)]);
  for (const [id, st] of ends) assert.deepEqual(st.sort(), ['frag', 'vert'], `program ${id}`);
});

test('permutations: the omwfx passes re-assembled from fx/pass.cpp cover every shipped pass', opts, async () => {
  const m = await loadPerms();
  const b = await load();
  const flat = 'uniform mat4 omw_projectionMatrix;\nuniform float omw_near;\n';
  const techs = m.omwfxSources(flat);
  assert.deepEqual(techs.map((t: Any) => t.name), ['adjustments.omwfx', 'bloomlinear.omwfx', 'cloudshade.omwfx', 'contact.omwfx', 'debug.omwfx', 'edgeaa.omwfx', 'eyeadapt.omwfx', 'godrays.omwfx', 'internal_distortion.omwfx', 'smaa.omwfx', 'ssao.omwfx']);
  const sources: Any[] = [];
  for (const t of techs) {
    for (const ps of t.passes) {
      for (const src of [ps.vert, ps.frag]) {
        assert.ok(src.startsWith('#version 300 es\nprecision highp float;\nprecision highp int;\n'), `${t.name}:${ps.name}`);
        srcNoMatch(src, /@[a-zA-Z]+\b(?![^\n]*")/, 'no placeholder left');
        srcNoMatch(src, /\bomw\./, 'omw. -> omw_ (fx/pass.cpp finalizeSource)');
      }
      srcMatch(ps.frag, /#define OMW_FRAGMENT_STAGE 1/);
      srcMatch(ps.vert, /#define OMW_FRAGMENT_STAGE 0/);
      srcMatch(ps.frag, /uniform mat4 omw_projectionMatrix;/);
      sources.push({ hash: b.hashSource(ps.frag), stage: 'frag', source: ps.frag });
    }
  }
  const adj = techs[0].passes[0].frag;
  srcMatch(adj, /uniform float uGamma;/); // static = false
  srcMatch(adj, /const float uContrast=1\.000000;/); // static by default: a const
  srcMatch(techs[1].passes[1].frag, /uniform sampler2D RT_NoMipmap;/); // rt1 of bloomlinear:horizontal
  // debug.omwfx asks for pass_normals, but the web engine compiles every pass with OMW_NORMALS 0
  // (OT3-252: the bake's OMW_NORMALS 1 missed the browser's debug module, "wgsl miss: main c63a1583ea230662")
  for (const t of techs) for (const ps of t.passes) for (const src of [ps.vert, ps.frag]) srcMatch(src, /#define OMW_NORMALS 0\n/, `${t.name}:${ps.name}`);
  assert.deepEqual(b.coverage({ keys: [], sources }, { shaderDir: SHADERS, notOnWeb: Object.fromEntries(b.sceneTemplates().map((t: string) => [t, 'x'])) }).missingPasses, []);
});

test('OT3-252: the omwfx normals rule is the engine\'s: none on the web, where postprocessor.cpp nulls glDisablei', opts, async () => {
  const m = await loadPerms();
  assert.equal(m.webSupportsNormalsRT(), false, 'postprocessor.cpp: ext->glDisablei = nullptr under __EMSCRIPTEN__');
  const guard = '#if defined(ANDROID) || defined(__EMSCRIPTEN__)\n        if (getenv("OMW_FORCE_NORMALS_RT") == nullptr)\n            ext->glDisablei = nullptr;\n#endif\n';
  const set = '        if (ext->glDisablei)\n            mNormalsSupported = true;\n';
  assert.equal(m.webSupportsNormalsRT(guard + set), false);
  assert.equal(m.webSupportsNormalsRT(set), true, 'without the web guard a technique gets its normals');
  assert.throws(() => m.webSupportsNormalsRT('nothing'), /normals rule changed/);
  // Technique::getNormals is mNormals && mSupportsNormals, from PostProcessor's mNormalsSupported.
  const tech = read('openmw', 'components', 'fx', 'technique.hpp');
  srcMatch(tech, /bool getNormals\(\) const \{ return mNormals && mSupportsNormals; \}/);
  srcMatch(read('openmw', 'components', 'fx', 'pass.cpp'), /\{ "@normals", technique\.getNormals\(\) \? "1" : "0" \}/);
  srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'postprocessor.cpp'), /path, std::move\(name\), renderWidth\(\), renderHeight\(\), mUBO, mNormalsSupported\);/);
});

// ---- OT3-248: the bake hashes what the browser compiles -------------------------------------------
// The first OMW_WEBGPU=1 boot in the world (2026-11-24) missed every scene module: the bake read
// openmw/files/shaders, but the engine loads the fsroot/resources copies (two header lines fewer,
// so every '#line' differs), and the browser runs with reverse-z (Chrome's EXT_clip_control) and
// the post-processor's distorionRTRatio global.
const stripHeader = (t: string) => t.replace(/^\/\/ Modified by Virtastic \(https:\/\/virtastic\.app\) for OpenTES3, 2025-2026\.\n\/\/ See WASM_ADAPTATIONS\.md at the repository root for details of the changes\.\n/, '');

test('OT3-248: the bake reads the shader trees link-openmw.sh packs, which match openmw/files but for the header', opts, async () => {
  const b = await load();
  assert.equal(b.SHADER_DIR, join(ROOT, 'fsroot', 'resources', 'shaders'));
  assert.equal(b.OMWFX_DIR, join(ROOT, 'fsroot', 'resources', 'vfs', 'shaders'));
  srcMatch(read('wasm-build', 'link-openmw.sh'), /--preload-file "\$ROOT\/fsroot@\/"/);
  const walk = (d: string, rel = ''): string[] => readdirSync(join(d, rel), { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(d, join(rel, e.name)) : [join(rel, e.name)]));
  for (const [copy, up] of [[b.SHADER_DIR, b.UPSTREAM_SHADER_DIR], [b.OMWFX_DIR, b.UPSTREAM_OMWFX_DIR]]) {
    const files = walk(up).filter((f) => !f.endsWith('CMakeLists.txt'));
    assert.deepEqual(walk(copy).sort(), files.sort(), copy);
    const differ = files.filter((f) => stripHeader(readFileSync(join(up, f), 'utf8')) !== stripHeader(readFileSync(join(copy, f), 'utf8')));
    assert.deepEqual(differ, [], `fsroot copy out of step with ${up} (copy the file over, keep the copy header-free)`);
  }
  const m = await loadPerms();
  assert.equal(m.GLOBAL_DEFINES.reverseZ, '1', 'Chrome exposes EXT_clip_control: depth.cpp turns reverse-z on');
  assert.equal(m.GLOBAL_DEFINES.distorionRTRatio, '0.250000');
  assert.ok(m.fxDefines({ fragOut: true, hdr: false, normals: false, flat: '' }).some(([k, v]: [string, string]) => k === '@reverseZ' && v === '1'));
});

test('OT3-248: OSG import_defines insertion (withOsgDefines) as the bridge does it (scene_logic withShaderDefines)', opts, async () => {
  const m = await loadPerms();
  assert.equal(m.withOsgDefines('#version 300 es\nprecision highp float;\n', ''), '#version 300 es\nprecision highp float;\n');
  assert.equal(m.withOsgDefines('#version 300 es\nprecision highp float;\n', '#define FORCE_OPAQUE 1\n'),
    '#version 300 es\n#define FORCE_OPAQUE 1\n// following version spec has been automatically reassigned to start of source list: #version 300 es\nprecision highp float;\n');
  assert.equal(m.withOsgDefines('\n  #version 300 es\r\nvoid main(){}', '#define A\n'),
    '#version 300 es \n#define A\n\n  // following version spec has been automatically reassigned to start of source list: #version 300 es \nvoid main(){}');
  assert.equal(m.withOsgDefines('void main(){}\n', '#define A 1\n'), '#define A 1\nvoid main(){}\n');
  // the character preview's objects.frag variants are programs of their own, and so is the
  // distortion bin's (OT3-963, s1020)
  const fo = m.permutations().filter((p: Any) => p[4]);
  assert.ok(fo.length >= 10 && fo.every((p: Any) => p[0] === 'objects.frag' && /^#define (FORCE_OPAQUE [01]|DISTORTION 1)\n$/.test(p[4])));
  assert.ok(fo.filter((p: Any) => /FORCE_OPAQUE/.test(p[4])).length >= 10);
});

test('OT3-248: captured permutation keys pair into programs; lone stages, stereo-only and known keys are left out', opts, async () => {
  const m = await loadPerms();
  const base = 'additiveBlending=0|alphaFunc=519|diffuseMap=1|normalMapUV=1';
  assert.deepEqual(m.parseKey(`compatibility/objects.vert|${base}`), ['objects.vert', { additiveBlending: '0', alphaFunc: '519', diffuseMap: '1', normalMapUV: '1' }]);
  const warned: string[] = [];
  const got = m.capturedPermutations([
    `compatibility/objects.vert|${base}`, `compatibility/objects.frag|${base}`, `compatibility/objects.frag|${base}`,
    'compatibility/terrain.frag|blendMap=7', 'compatibility/multiview_resolve.vert', 'compatibility/multiview_resolve.frag', 'compatibility/gui.vert',
  ], [['gui.vert', {}, 'gui', [0]]], 40, { warn: (w: string) => warned.push(w) });
  assert.deepEqual(got.map((p: Any) => [p[0], p[3]]), [['objects.vert', [40]], ['objects.frag', [40]]]);
  assert.deepEqual(warned, ['captured key without its other stage, left out: compatibility/terrain.frag|blendMap=7']);
  assert.throws(() => m.capturedPermutations(['compatibility/objects.vert|b=1|a=0'], []), /not in ShaderManager's order/);
  // the committed file only holds keys the built-in list lacks, every one paired
  const file = m.readCapturedKeys();
  const all = new Set(m.permutations().map(([t, d]: [string, Record<string, string>]) => m.permutationKey(t, d)));
  for (const k of file) assert.ok(all.has(k), k);
});

test('OT3-248: the bridge hashes define variants and never reads a released image as a render target; the smoke saves the capture', opts, () => {
  const br = read('wasm-build', 'webgpu', 'osg', 'osg_wgpu_bridge.cpp');
  srcMatch(br, /DefineAccess::defineString\(const_cast<osg::State&>\(state\), sh->getShaderDefines\(\)\)/);
  srcMatch(br, /info\.source = withShaderDefines\(std::move\(info\.source\), defineStr\);\n\s+if \(!info\.source\.empty\(\)\)\n\s+info\.hash16 = sha256Hex/);
  const unref = br.indexOf('if (!first && tex->getUnRefImageDataAfterApply())');
  assert.ok(unref > 0 && unref < br.indexOf('s.renderTarget = true;'), 'released images are refused before the RTT branch');
  srcMatch(read('openmw', 'apps', 'openmw', 'mwgui', 'savegamedialog.cpp'), /#ifndef OMW_WEBGPU[^\n]*\n\s*texture->setUnRefImageDataAfterApply\(true\);\n#endif/);
  const sc = read('wasm-build', 'webgpu', 'wgpu_scene.cpp');
  // (OT3-1023: the members are written straight into the program's mirror, wg_uniforms.hpp.)
  srcMatch(sc, /std::uint8_t\* block = plan\.last\.data\(\);\n\s+bool changed = false;/, 'a block starts from the program\'s last values (GL keeps uniforms per program)');
  // the counters line also every 600 frames; missing textures and render targets are named
  // (OT3-1841: CountersLogGate, host-tested in scene_logic_test.cpp.)
  srcMatch(sc, /I\.countersLog\.due\(I\.frameNumber, I\.last\.skipped != 0, I\.missCounts\.missingSet\(\), everySecond\)/);
  srcMatch(sc, /"\[gpu\] texture missing: sampler '"/);
  srcMatch(sc, /" unsupported: '" \+ src->name/);
  // uniforms as GL holds them: the program's last applied value, then the leaf StateSet RenderLeaf
  // applies without keeping (wgw5: osg_FrontMaterial_*, colorMode and every sampler unit unset)
  // (OT3-983: by the name resolved once per scene name id)
  // (OT3-1025: a batch's asks through the program's slots found once, else programUniform.)
  // (OT3-1029: and the location the answer came from.)
  srcMatch(br, /const osg::Uniform\* u = asks && asks->slots && n\.sceneId != omw::wg::perf::NameTable::kNone\s*\? slotUniform\(\*asks, n, token, location\)\s*: programUniform\(mState, n\);\n\s+if \(!u\)\n\s+\{\n\s+token = 0;\n\s+u = leafUniform\(mState, n\.name, fromLeaf\);/);
  // UA1 step 2 (OT3-1510): the one explicit instantiation lives in fast_uniforms.cpp, never in the header.
  srcMatch(read('wasm-build', 'webgpu', 'osg', 'fast_uniforms.cpp'), /template struct ExposeMember<LastAppliedUniformsTag, &osg::Program::PerContextProgram::_lastAppliedUniformList>;/);
  srcNoMatch(read('wasm-build', 'webgpu', 'osg', 'fast_uniforms.hpp'), /template struct ExposeMember/);
  srcMatch(br, /gLeaf = mLeaf\.get\(\);\n\s+gRecorder\.record\(info, drawable\);\n\s+gLeaf = nullptr;/);
  // self-culling terrain reaches the recorder (OMW_WEBGPU only in the engine)
  srcMatch(br, /namespace Terrain::WebGpu\n\{\n\s+void onCull\(osg::Drawable& drawable\)/);
  const td = read('openmw', 'components', 'terrain', 'terraindrawable.cpp');
  srcMatch(td, /#ifdef OMW_WEBGPU\n\s+WebGpu::onCull\(\*this\);\n#endif\n\s+cull\(static_cast<osgUtil::CullVisitor\*>\(&nv\)\);/);
  assert.equal(td.match(/OMW_WEBGPU/g)?.length, 2);
  srcMatch(sc, /\/\[\?&\]wgdump=1\(&\|\$\)\/\.test\(location\.search\)/, '?wgdump=1 only');
  const smoke = read('wasm-build', 'smoke.mjs');
  srcMatch(smoke, /globalThis\.__omwWgslMisses/);
  srcMatch(smoke, /A\.click = function \(\) \{\};/, 'the dump\'s download click must not navigate the page away');
  srcMatch(smoke, /'-shaders\.json'/);
});

test('OT3-248: fragment modules turn WGSL derivative uniformity off (Tint rejected the shadow compare under a distance test)', opts, async () => {
  const b = await load();
  const w = 'fn main() {}\n';
  assert.equal(b.withDerivativeUniformityOff(w, 'frag'), 'diagnostic(off, derivative_uniformity);\n' + w);
  assert.equal(b.withDerivativeUniformityOff(b.withDerivativeUniformityOff(w, 'frag'), 'frag'), 'diagnostic(off, derivative_uniformity);\n' + w);
  assert.equal(b.withDerivativeUniformityOff(w, 'vert'), w);
  srcMatch(read('wasm-build', 'webgpu', 'wgsl-bake.mjs'), /writeFileSync\(base \+ '\.wgsl', withDerivativeUniformityOff\(withReturnAfterDiscard\(readFileSync\(base \+ '\.wgsl', 'utf8'\)\), entry\.stage\)\);\n\s+const v = await runTool\(tools\.naga, \[base \+ '\.wgsl'\]/);
});

test('OT3-2593: a vertex module marks its position @invariant, once, in what main returns; the bake stops at anything else', opts, async () => {
  const b = await load();
  const priv = 'struct gl_PerVertex {\n    @builtin(position) gl_Position: vec4<f32>,\n    gl_PointSize: f32,\n}\n';
  const mod = (out: string) => `${priv}struct VertexOutput {\n    @location(1) member: vec4<f32>,\n${out}}\n@vertex \nfn main(@location(0) osg_Vertex: vec4<f32>) -> VertexOutput {\n    return VertexOutput();\n}\n`;
  const pos = '    @builtin(position) gl_Position: vec4<f32>,\n';
  assert.equal(b.withInvariantPosition(mod(pos)), mod(pos.replace('@builtin', '@invariant @builtin')));
  assert.deepEqual([...b.stageInterface(b.withInvariantPosition(mod(pos)), 'vert')], [...b.stageInterface(mod(pos), 'vert')]);
  for (const bad of [mod(''), mod(pos + pos.replace('gl_', 'other_')), 'fn main() {}\n']) assert.throws(() => b.withInvariantPosition(bad), /positions, not 1/);
  const translate = /export async function translate[\s\S]*?\n\}/.exec(read('wasm-build', 'webgpu', 'wgsl-bake.mjs'))![0];
  assert.ok(translate.indexOf('withInvariantPosition(') > translate.indexOf("'naga spv->wgsl'"), 'on what naga wrote');
  assert.ok(translate.indexOf('withInvariantPosition(') < translate.indexOf('clipDistancesVariant('), 'so the clip variant has it too');
});

test('OT3-2640: a function that ends in discard gets a return (naga\'s own, indented output): naga takes it without one, Chrome refuses the module', opts, async () => {
  const b = await load();
  const never = 'fn alphaTest(alpha: ptr<function, f32>, ref_: ptr<function, f32>) -> f32 {\n    discard;\n}\nfn main_1() {\n    if a {\n        discard;\n    }\n    return;\n}\n';
  assert.equal(b.withReturnAfterDiscard(never), never.replace('-> f32 {\n    discard;\n}', '-> f32 {\n    discard;\nreturn f32();\n}'));
  assert.equal(b.withReturnAfterDiscard('fn c() -> vec4<f32> {\n    if a {\n        discard;\n    }\n    discard;\n}\n'), 'fn c() -> vec4<f32> {\n    if a {\n        discard;\n    }\n    discard;\nreturn vec4<f32>();\n}\n');
  for (const fine of ['fn a() {\ndiscard;\n}\n', 'fn a() -> f32 {\n    if x {\n        discard;\n    }\n    return 1f;\n}\n', 'fn a() -> f32 {\nreturn 1f;\n}\nfn b() {\ndiscard;\n}\n']) assert.equal(b.withReturnAfterDiscard(fine), fine);
});

test('OT3-248 retail: terrain middle layers (blendmap, no normals written), pre-OT3-923 keys at head, depth-stencil sampled by depth, harness capture', opts, async () => {
  const m = await loadPerms();
  const keys = new Set(m.permutations().map(([t, d]: [string, Record<string, string>]) => m.permutationKey(t, d)));
  const terrain = (d: Record<string, string>) => m.permutationKey('terrain.frag', m.terrainDefines(d));
  assert.ok(keys.has(terrain({ blendMap: true, writeNormals: false } as Any)), 'blended middle layer (s988 Seyda Neen miss 81bdb31ecd57db31)');
  assert.ok(keys.has(terrain({ normalMap: true, blendMap: true, writeNormals: false } as Any)));
  const old = 'compatibility/terrain.frag|blendMap=1|normalMap=0|numViews=1|parallax=0|reconstructNormalZ=0|specularMap=0|useOVR_multiview=0|writeNormals=0';
  assert.equal(m.keyAtHead(old), 'compatibility/terrain.frag|blendMap=1|normalMap=0|numViews=1|parallax=0|reconstructNormalZ=0|specularMap=0|textureMatrixUniforms=0,1|useOVR_multiview=0|writeNormals=0');
  assert.ok(keys.has(m.keyAtHead(old)));
  assert.equal(m.keyAtHead('compatibility/sky.vert|numViews=1|useOVR_multiview=0'), 'compatibility/sky.vert|numViews=1|textureMatrixUniforms=0|useOVR_multiview=0');
  assert.equal(m.keyAtHead('compatibility/gui.vert'), 'compatibility/gui.vert');
  const sc = read('wasm-build', 'webgpu', 'wgpu_scene.cpp');
  srcMatch(sc, /vd\.aspect = hasStencil\(format\) \? WGPUTextureAspect_DepthOnly : WGPUTextureAspect_All;/);
  const h = read('wasm-build', 'mp-harness.mjs');
  srcMatch(h, /process\.env\.HARNESS_SHADERLOG === '1' && opts\.rawPath === undefined && opts\.url === undefined\) extraParams \+= '&shaderlog=1&wgdump=1'/);
  srcMatch(h, /if \(process\.env\.HARNESS_SHADERLOG === '1'\) await saveShaderCapture\(handle, logs\)/);
  srcMatch(read('ci', 'jenkins', 'run-harness.sh'), /for v in HARNESS_SHADERLOG /);
});

test('OT3-248: every ShaderManager source of a WebGPU world capture has the hash permutations.mjs gives it', { ...opts, timeout: 300_000 }, async (t) => {
  if (Object.keys(opts).length) return;
  const m = await loadPerms();
  try { m.buildExpander(); } catch (e) { t.skip(`no host expander: ${(e as Error).message.split('\n')[0]}`); return; }
  const fx = JSON.parse(read('wasm-build', 'webgpu', 'test', 'fixtures', 'capture-hashes-2026-11-24.json'));
  assert.equal(fx.format, 'omw-capture-hashes/1');
  const perms = fx.entries.filter((e: Any) => e.key).map((e: Any) => [...m.parseKey(e.key), e.key, [], e.osgDefines]);
  const x = m.expandAll(perms);
  assert.deepEqual(x.failed, []);
  const have = new Set(x.sources.map((s: Any) => s.hash));
  assert.deepEqual(fx.entries.filter((e: Any) => !have.has(e.hash)).map((e: Any) => e.key || e.omwfx), [], 'captured sources the host expansion does not reproduce');
  // and the full host list (what the bake translates) holds all of them
  const all = new Set(m.expandAll().sources.map((s: Any) => s.hash));
  assert.deepEqual(fx.entries.filter((e: Any) => !all.has(e.hash)).map((e: Any) => e.key || e.omwfx), [], 'captured sources the host corpus lacks');
});

test('fetch-shader-tools.sh: every download is pinned by sha256 and checked before use; no docker', opts, () => {
  const sh = read('wasm-build', 'webgpu', 'fetch-shader-tools.sh');
  srcNoMatch(sh, /^\s*docker /m);
  const fetches = [...sh.matchAll(/^\s*fetch (.+)$/gm)].map((m) => m[1]!);
  assert.equal(fetches.length, 4, 'glslang, the rust components, the naga crate and the GLES headers go through fetch()');
  for (const f of fetches) srcMatch(f, / "\$\{?[A-Z0-9_]+(\[[^\]]+\])?\}?"$/, `the expected hash is a pinned variable: ${f}`);
  srcNoMatch(sh.replace(/^fetch\(\) \{[\s\S]*?\n\}/m, ''), /curl /, 'no download outside fetch()');
  for (const m of sh.matchAll(/^(GLSLANG_SHA256|NAGA_SHA256)=(\S+)$/gm)) srcMatch(m[2]!, /^[0-9a-f]{64}$/);
  for (const m of sh.matchAll(/^\s+\[[^\]]+\]=(\S+)$/gm)) srcMatch(m[1]!, /^[0-9a-f]{64}$/);
  srcMatch(sh, /got="\$\(sha256sum "\$file" \| cut -d' ' -f1\)"\n\s+if \[ "\$got" != "\$want" \]; then\n\s+rm -f "\$file"/);
  srcMatch(sh, /cargo" install --locked --path/);
  srcNoMatch(sh, /curl[^\n]*\| *(ba)?sh/);
});

// OT3-2081: live, 199 of ~230 WebGPU sessions logged these two hashes with an empty template name: OSG's
// own program, which draws a cell you enter into the world map's overlay. The world map stayed blank.
test('OT3-2081: the bake carries the program OSG gives a drawable without one (the world map overlay)', opts, async (t) => {
  const m = await loadPerms();
  const b = await load();
  assert.ok(m.osgDefaultSources, "permutations.mjs lists OSG's default program");
  const src = m.osgDefaultSources();
  assert.deepEqual(src.map((s: Any) => [s.stage, s.hash]), [['vert', 'e99c0390334dd4ab'], ['frag', '089591c421cc5b5a']], 'the hashes the live clients miss');
  // OSG's own text, where its source is on this machine
  const osg = [join(ROOT, 'deps'), join(ROOT, '..', '..', '..', 'deps')].map((d) => join(d, 'src', 'osg', 'src', 'osg', 'StateSet.cpp')).find((p) => existsSync(p));
  if (osg) {
    const cpp = readFileSync(osg, 'utf8');
    for (const [stage, name] of [['vert', 'gl3_VertexShader'], ['frag', 'gl3_FragmentShader']] as const) {
      const body = new RegExp(`static const char\\* ${name} = \\{([\\s\\S]*?)\\n\\};`).exec(cpp)![1]!;
      const text = [...body.replaceAll('GLSL_VERSION_STR', '"300 es"').matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((x) => x[1]).join('').replaceAll('\\n', '\n');
      assert.equal(m.OSG_DEFAULT_PROGRAM[stage], text, `${name} as ${osg} has it`);
    }
  }
  // the world map draws with it: nothing in globalmap.cpp names a program
  srcNoMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'globalmap.cpp'), /osg::Program|getProgram\(|ShaderVisitor/, 'the overlay quad has a program of its own now: this test needs its permutation');
  srcMatch(readFileSync(PERMS, 'utf8'), /sources\.push\(\.\.\.osg\);/);
  const tl = b.findTools();
  if (!tl.glslang || !tl.naga) { t.diagnostic('glslang/naga not built: not translated here'); return; }
  const out = tmpDir('wgsl-osg-');
  const corpus = b.loadCorpus(JSON.stringify(m.toCorpus({ keys: [], sources: src, programs: [src.map((s: Any) => s.hash)] })));
  const r = await b.bake(corpus, tl, out);
  assert.deepEqual([r.failed, r.ok.length], [[], 2]);
  srcMatch(readFileSync(join(out, 'e99c0390334dd4ab.vert.wgsl.reflect'), 'utf8'), /osg_ModelViewProjectionMatrix/);
  srcMatch(readFileSync(join(out, '089591c421cc5b5a.frag.wgsl.reflect'), 'utf8'), /baseTexture/);
});

// ---- with the pinned tools: the host corpus end to end -------------------------------------------
// Known: bloomlinear.omwfx names a variable `sample`, a word GLSL ES 3.00 reserves, so WebGL2
// should reject those three passes today (OT3-918); the bake renames it and translates them.
const NOT_ES300 = new Set(['omwfx/bloomlinear.omwfx:nomipmap.frag', 'omwfx/bloomlinear.omwfx:horizontal.frag', 'omwfx/bloomlinear.omwfx:vertical.frag']);

test('the host corpus: every web permutation expands (engine ShaderManager), is GLSL ES 3.00, translates, validates and parses as WG6 reads it', opts, async (t) => {
  if (Object.keys(opts).length) return;
  const b = await load();
  const m = await loadPerms();
  const tl = b.findTools();
  if (!tl.glslang || !tl.naga) { t.skip('glslang/naga not built: bash wasm-build/webgpu/fetch-shader-tools.sh'); return; }
  let x: Any;
  try { m.buildExpander(); } catch (e) { t.skip(`no host expander: ${(e as Error).message.split('\n')[0]}`); return; }
  x = m.expandAll();
  assert.deepEqual(x.failed, [], 'every permutation expands without an undefined @define');
  const corpus = b.loadCorpus(JSON.stringify(m.toCorpus(x)));
  assert.ok(corpus.sources.length >= 100 && corpus.programs.length >= 60, `${corpus.sources.length} sources, ${corpus.programs.length} programs`);
  const work = tmpDir('wgsl-host-');
  // no limit on the whole: a loaded machine took 25 minutes for it. Each tool run has its own (TOOL_TIMEOUT_MS).
  const bad = await b.inParallel(corpus.sources, async (e: Any) => {
    const f = join(work, `es-${e.hash}.${e.stage}`);
    writeFileSync(f, e.source);
    return (await b.runTool(tl.glslang, [f])).status !== 0;
  });
  const notEs = corpus.sources.filter((e: Any, i: number) => bad[i] && !NOT_ES300.has(e.template)).map((e: Any) => e.template);
  assert.deepEqual(notEs, [], 'the host expansion is valid GLSL ES 3.00 (what WebGL2 compiles)');
  const cov = b.coverage(corpus);
  assert.deepEqual([cov.missingTemplates, cov.missingPasses], [[], []]);
  const out = join(work, 'out');
  mkdirSync(out);
  const r = await b.bake(corpus, tl, out);
  assert.deepEqual(r.failed.map((f: Any) => `${f.hash}.${f.stage} ${f.step}: ${f.error.split('\n')[0]}`), []);
  assert.equal(r.ok.length, corpus.sources.length);
  assert.ok(r.ok.filter((o: Any) => !o.paired).length === 0, 'every module belongs to a program');
  // WG6's own parser (scene_logic.cpp parseReflection) reads every sidecar, within WebGPU's limits
  const exe = join(work, 'reflect_check');
  const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++17', '-O1', '-o', exe, join(ROOT, 'wasm-build', 'webgpu', 'test', 'reflect_check.cpp')], { encoding: 'utf8' });
  assert.equal(cc.status, 0, cc.stderr);
  const sidecars = readdirSync(out).filter((f) => f.endsWith('.reflect')).map((f) => join(out, f));
  const clips = r.ok.filter((o: Any) => o.clip);
  assert.equal(sidecars.length, corpus.sources.length + clips.length, 'one sidecar per module and per clip variant');
  // OT3-250 (WG8): every vertex module that hands passClipDist to its fragment stage (objects,
  // terrain, groundcover: the scene the water RTT cameras draw) has a hardware clip variant.
  const clipTemplates = new Set(clips.map((o: Any) => o.template));
  for (const tpl of ['compatibility/objects.vert', 'compatibility/terrain.vert', 'compatibility/groundcover.vert']) assert.ok(clipTemplates.has(tpl), `${tpl} has a .clip variant`);
  for (const o of clips) {
    assert.equal(o.stage, 'vert');
    const w = readFileSync(join(out, `${o.hash}.vert.clip.wgsl`), 'utf8');
    assert.ok(w.startsWith('enable clip_distances;\n') && /@builtin\(clip_distances\) omw_clip_distances: array<f32, 1>,/.test(w), o.template);
    srcMatch(readFileSync(join(out, `${o.hash}.vert.clip.wgsl.reflect`), 'utf8'), /^clipdistances$/m);
    srcNoMatch(readFileSync(join(out, `${o.hash}.vert.wgsl`), 'utf8'), /clip_distances/, 'the base module is the one WebGL2-shaped devices run');
  }
  for (const o of r.ok.filter((x: Any) => !x.clip && x.stage === 'vert')) assert.ok(!existsSync(join(out, `${o.hash}.vert.clip.wgsl`)));
  const rc = spawnSync(exe, sidecars, { encoding: 'utf8' });
  assert.equal(rc.status, 0, rc.stdout.slice(-4000));
  // OT3-921: no module negates clip y; OT3-252: exactly the omwfx vertex modules carry the flip flag
  for (const o of r.ok) {
    const w = readFileSync(join(out, `${o.hash}.${o.stage}.wgsl`), 'utf8');
    const x = readFileSync(join(out, `${o.hash}.${o.stage}.wgsl.reflect`), 'utf8');
    // OT3-248: Tint (Chrome) enforces derivative uniformity where naga does not
    assert.equal(w.startsWith('diagnostic(off, derivative_uniformity);\n'), o.stage === 'frag', `${o.template}: derivative_uniformity directive`);
    const flips = /^uniform 0 0 \d+ float 0 omw_wgFlipY$/m.test(x);
    assert.equal(flips, o.stage === 'vert' && /^omwfx\//.test(o.template), `${o.template}: omw_wgFlipY ${flips}`);
    if (!flips) srcNoMatch(w, /gl_Position(\.y|\[1u?\])\s*=\s*-/, `${o.template} negates clip y`);
  }
  const cost = b.downloadCost(out, r.ok);
  assert.ok(cost.brotli > 0 && cost.brotli < cost.wgsl / 3 && cost.unique <= cost.files, JSON.stringify(cost));
});

// ---- OT3-923: the web terrain tiles its layers -----------------------------------------------------
// The GLES rewrite turned every gl_TextureMatrix[n] into mat4(1.0), but the terrain tiles each layer
// texture by its unit 0 TexMat (LayerTexMat) and nudges the blendmap by unit 1's (BlendmapTexMat),
// and the clouds scroll by unit 0's: on WebGL2 and WebGPU every layer was stretched once over a chunk.
test('OT3-923: terrain and sky list their texture matrix units, and the call sites always set the uniforms', opts, async () => {
  const m = await loadPerms();
  const perms = m.permutations();
  const keysOf = (tpl: string) => perms.filter(([t]: [string]) => t.startsWith(tpl + '.')).map(([, d]: [string, Record<string, string>]) => d.textureMatrixUniforms);
  for (const v of [...keysOf('terrain'), ...keysOf('terrain_composite')]) assert.equal(v, '0,1');
  for (const v of keysOf('sky')) assert.equal(v, '0');
  // OT3-1242: the maps that follow a scrolling diffuse list the diffuse's unit too.
  for (const [t, d, label] of perms) if (t.startsWith('objects.') && !/\(UV animated\)|\(UV animated diffuse\)|\(follows a scrolling diffuse\)/.test(label)) assert.equal(d.textureMatrixUniforms, undefined, `${label}: only UV-animated objects list units (OT3-924)`);
  const mat = read('openmw', 'components', 'terrain', 'material.cpp');
  srcMatch(mat, /constexpr const char\* sTextureMatrixUnits = "0,1";/);
  assert.equal(mat.match(/\["textureMatrixUniforms"\] = sTextureMatrixUnits;/g)?.length, 3, 'terrain, terrain_composite and the grouped layer passes (OT3-1073)');
  for (const v of keysOf('terrain_layers')) assert.equal(v, '0,1');
  srcMatch(mat, /stateset->addUniform\(TexMatUniform::value\(0, layerTexMat\)\);\n\s+stateset->addUniform\(TexMatUniform::value\(1, blendmapTexMat\)\);/);
  const sky = read('openmw', 'apps', 'openmw', 'mwrender', 'sky.cpp');
  srcMatch(sky, /defines\["textureMatrixUniforms"\] = "0";\n\s+mEarlyRenderBinRoot->getOrCreateStateSet\(\)->addUniform\(new osg::Uniform\("osg_TextureMatrix0", osg::Matrixf\(\)\)\);/);
  const su = read('openmw', 'apps', 'openmw', 'mwrender', 'skyutil.cpp');
  srcMatch(su, /stateset->addUniform\(new osg::Uniform\("osg_TextureMatrix0", mTexMat\)\);/);
  srcMatch(su, /stateset->getUniform\("osg_TextureMatrix0"\)->set\(mTexMat\);/);
  srcMatch(read('openmw', 'components', 'shader', 'shadermanager.cpp'), /defines\.find\("textureMatrixUniforms"\)/);
});

test('OT3-923: the expansion reads osg_TextureMatrixN for the listed units and identity for the rest', { ...opts, timeout: 300_000 }, async (t) => {
  if (Object.keys(opts).length) return;
  const m = await loadPerms();
  try { m.buildExpander(); } catch (e) { t.skip(`no host expander: ${(e as Error).message.split('\n')[0]}`); return; }
  const terrain = m.terrainDefines({ blendMap: true });
  const x = m.expandAll([
    ['terrain.frag', terrain, 'terrain', []],
    ['terrain_composite.frag', { blendMap: '1', textureMatrixUniforms: '0,1' }, 'composite', []],
    ['sky.vert', { numViews: '1', useOVR_multiview: '0', textureMatrixUniforms: '0' }, 'sky', []],
    ['terrain.frag', { ...terrain, textureMatrixUniforms: '1' }, 'unit 1 only', []],
  ]);
  assert.deepEqual(x.failed, []);
  const src = (label: string) => x.sources.find((s: Any) => s.labels.includes(label))!.source as string;
  for (const label of ['terrain', 'composite']) {
    const s = src(label);
    srcMatch(s, /^uniform mat4 osg_TextureMatrix0;\nuniform mat4 osg_TextureMatrix1;$/m, label);
    srcMatch(s, /vec2 adjustedUV = \(osg_TextureMatrix0 \* vec4\(uv, 0\.0, 1\.0\)\)\.xy;/, label);
    srcMatch(s, /vec2 blendMapUV = \(osg_TextureMatrix1 \* vec4\(uv, 0\.0, 1\.0\)\)\.xy;/, label);
    srcNoMatch(s, /mat4\(1\.0\)|gl_TextureMatrix/, label);
  }
  srcMatch(src('sky'), /diffuseMapUV = \(osg_TextureMatrix0 \* osg_MultiTexCoord0\)\.xy;/);
  const one = src('unit 1 only');
  srcMatch(one, /vec2 adjustedUV = \(mat4\(1\.0\) \* vec4/);
  srcMatch(one, /blendMapUV = \(osg_TextureMatrix1 \*/);
  srcNoMatch(one, /uniform mat4 osg_TextureMatrix0;/);
  // a template that lists no unit keeps the old identity rewrite byte for byte (its hash is unchanged)
  const obj = m.expandAll([['objects.vert', m.materialDefines({}), 'objects', []]]);
  const o = obj.sources.find((s: Any) => s.labels.includes('objects'))!.source as string;
  srcMatch(o, /diffuseMapUV = \(mat4\(1\.0\) \* osg_MultiTexCoord0\)\.xy;/);
  srcNoMatch(o, /osg_TextureMatrix/);
});

// ---- OT3-924: web objects play their NIF UV animation ---------------------------------------------
// objects.vert reads gl_TextureMatrix[@xxxMapUV], identity on the web, so a NIF UVController (lava,
// waterfalls, magic effects) and static UV transforms were ignored on WebGL2 and WebGPU.
test('OT3-924: ShaderVisitor lists the TexMat units of a drawable, UVController animates osg_TextureMatrixN, the loader seeds it', opts, async () => {
  const sv = read('openmw', 'components', 'shader', 'shadervisitor.cpp');
  srcMatch(sv, /stateset->getTextureAttribute\(unit, osg::StateAttribute::TEXMAT\)\);\n\s+if \(!texMat\)\n\s+continue;\n\s+mRequirements\.back\(\)\.mTexMatUnits \|= 1u << unit;/);
  srcMatch(sv, /writableStateSet->addUniform\(new osg::Uniform\(name\.c_str\(\), osg::Matrixf\(texMat->getMatrix\(\)\)\)\);/, 'a static TexMat gets its uniform beside it');
  srcMatch(sv, /for \(const auto& \[unit, name\] : reqs\.mTextures\)\n\s+\{\n\s+if \(unit < 0 \|\| unit >= 32 \|\| !\(reqs\.mTexMatUnits & \(1u << unit\)\)\)/, 'only units of the drawable\'s own textures');
  srcMatch(sv, /if \(!units\.empty\(\)\)\n\s+defineMap\["textureMatrixUniforms"\] = units;/, 'no define without a TexMat: other objects unchanged');
  const web = (src: string, re: RegExp) => {
    const at = src.search(re);
    assert.ok(at >= 0, String(re));
    const before = src.slice(0, at);
    assert.ok(before.lastIndexOf('#ifdef __EMSCRIPTEN__') > before.lastIndexOf('#endif'), `${re} is web only`);
  };
  web(sv, /defineMap\["textureMatrixUniforms"\] = units;/);
  web(sv, /writableStateSet->addUniform\(new osg::Uniform\(name\.c_str\(\)/);
  const c = read('openmw', 'components', 'nifosg', 'controller.cpp');
  srcMatch(c, /stateset->addUniform\(new osg::Uniform\(textureMatrixUniformName\(unit\)\.c_str\(\), osg::Matrixf\(\)\)\);/, 'setDefaults: one uniform per unit and stateset');
  srcMatch(c, /if \(osg::Uniform\* uniform = stateset->getUniform\(textureMatrixUniformName\(unit\)\)\)\n\s+uniform->set\(mat\);/, 'apply keeps it equal to the TexMat');
  web(c, /stateset->addUniform\(new osg::Uniform\(textureMatrixUniformName/);
  web(c, /uniform->set\(mat\);/);
  const l = read('openmw', 'components', 'nifosg', 'nifloader.cpp');
  srcMatch(l, /setupController\(niuvctrl, uvctrl, animflags\);\n#ifdef __EMSCRIPTEN__\n(\s+\/\/.*\n)+\s+uvctrl->setDefaults\(node->getOrCreateStateSet\(\)\);\n#endif/, 'the visitor sees the unit before the first update');
});

test('OT3-924: permutations carry the UV-animated objects; their expansion reads osg_TextureMatrix0, the rest identity', { ...opts, timeout: 300_000 }, async (t) => {
  const m = await loadPerms();
  const perms = m.permutations();
  const animated = perms.filter(([tp, , label]: [string, Any, string]) => tp.startsWith('objects.') && /\(UV animated\)/.test(label));
  assert.equal(animated.length, 2 * m.OBJECT_TEXMAT_MATERIALS.length);
  for (const [, d] of animated) assert.equal(d.textureMatrixUniforms, m.texMatUnits(d));
  assert.equal(m.texMatUnits(m.materialDefines({})), '0');
  assert.equal(m.texMatUnits(m.materialDefines({ maps: { diffuseMap: 0, darkMap: 1 } })), '0,1');
  if (Object.keys(opts).length) return;
  try { m.buildExpander(); } catch (e) { t.skip(`no host expander: ${(e as Error).message.split('\n')[0]}`); return; }
  const d = m.materialDefines({});
  const x = m.expandAll([
    ['objects.vert', { ...d, textureMatrixUniforms: '0' }, 'animated', []],
    ['objects.vert', d, 'static', []],
  ]);
  assert.deepEqual(x.failed, []);
  const src = (label: string) => x.sources.find((s: Any) => s.labels.includes(label))!.source as string;
  const a = src('animated');
  srcMatch(a, /^uniform mat4 osg_TextureMatrix0;$/m);
  srcMatch(a, /diffuseMapUV = \(osg_TextureMatrix0 \* osg_MultiTexCoord0\)\.xy;/);
  srcNoMatch(a, /gl_TextureMatrix/);
  srcMatch(src('static'), /diffuseMapUV = \(mat4\(1\.0\) \* osg_MultiTexCoord0\)\.xy;/);
});

// ---- OT3-250 (WG8): water on WebGPU -----------------------------------------------------------------
// naga's output shape for a vertex module that hands the GLES water clip distance to its fragment
// stage (objects.vert after glslang -> naga): a private passClipDist copied into the output struct.
const NAGA_CLIP_VERT = `struct VertexOutput {
    @builtin(position) gl_Position: vec4<f32>,
    @location(0) member: f32,
    @location(1) member_1: vec2<f32>,
}

var<private> passClipDist: f32;
var<private> uv: vec2<f32>;
var<private> unnamed: vec4<f32>;

fn main_1() {
    passClipDist = 1f;
    uv = vec2<f32>(0f);
    unnamed = vec4<f32>(0f, 0f, 0f, 1f);
    return;
}

@vertex 
fn main(@location(0) osg_Vertex: vec4<f32>) -> VertexOutput {
    main_1();
    let _e3 = unnamed;
    let _e4 = passClipDist;
    let _e5 = uv;
    return VertexOutput(_e3, _e4, _e5);
}
`;

test('OT3-250: the bake derives a hardware clip-distances variant from every vertex module that outputs passClipDist', opts, async (t) => {
  const p = await loadPrep();
  const v: string = p.clipDistancesVariant(NAGA_CLIP_VERT);
  assert.ok(v.startsWith('enable clip_distances;\n'));
  srcMatch(v, /struct VertexOutput \{\n[\s\S]*@location\(1\) member_1: vec2<f32>,\n    @builtin\(clip_distances\) omw_clip_distances: array<f32, 1>,\n\}/);
  srcMatch(v, /return VertexOutput\(_e3, _e4, _e5, array<f32, 1>\(_e4\)\);/);
  // purely additive: the base module's text is all still there, in order (the same bindings,
  // locations and sidecar, so WG6 binds both the same way)
  const undo = v.replace('enable clip_distances;\n', '').replace('\n    @builtin(clip_distances) omw_clip_distances: array<f32, 1>,', '').replace(', array<f32, 1>(_e4))', ')');
  assert.equal(undo, NAGA_CLIP_VERT);
  assert.equal(p.clipDistancesReflect('omw-wgsl-reflect 1\nstage vertex\nentry main\n'), 'omw-wgsl-reflect 1\nstage vertex\nentry main\nclipdistances\n');
  // no variant: the fragment stage does not read the distance (it stays a private), or the
  // extra slot would pass maxInterStageShaderVariables
  assert.equal(p.clipDistancesVariant(NAGA_CLIP_VERT.replace('    let _e4 = passClipDist;\n', '').replace('_e3, _e4, _e5', '_e3, _e5')), null);
  const full = NAGA_CLIP_VERT.replace('    @location(1) member_1: vec2<f32>,\n',
    Array.from({ length: 15 }, (_, i) => `    @location(${i + 1}) m${i}: f32,\n`).join(''));
  assert.equal(p.MAX_INTER_STAGE_VARIABLES, 16);
  assert.equal(p.clipDistancesVariant(full), null);
  // not shaped as naga writes it: fail loudly rather than drop the variants
  assert.throws(() => p.clipDistancesVariant(NAGA_CLIP_VERT.replace('return VertexOutput(_e3, _e4, _e5);', 'return VertexOutput(_e3, _e3, _e5);')), /copied but not returned/);
  assert.throws(() => p.clipDistancesVariant('fn main() {}'), /no @vertex main/);
  assert.throws(() => p.clipDistancesVariant(v), /already writes clip_distances/);
  // the bake writes <hash>.vert.clip.wgsl + .reflect beside the base module, and counts them
  const bake = read('wasm-build', 'webgpu', 'wgsl-bake.mjs');
  srcMatch(bake, /writeFileSync\(join\(outDir, `\$\{e\.hash\}\.\$\{e\.stage\}\.clip\.wgsl`\), compactWgsl\(r\.clip\.wgsl\)\);/);
  srcMatch(bake, /writeFileSync\(join\(outDir, `\$\{e\.hash\}\.\$\{e\.stage\}\.clip\.wgsl\.reflect`\), r\.clip\.reflect\);/);
  srcMatch(bake, /if \(entry\.stage === 'vert'\) \{[\s\S]*?await runTool\(tools\.naga, \[base \+ '\.clip\.wgsl'\]/);
  // ...under the name WG6 looks up first, and WG6 reads the directive
  const logic = read('wasm-build', 'webgpu', 'scene_logic.cpp');
  srcMatch(logic, /if \(clipDistances\)\n\s+out\.push_back\(base \+ "\.clip\.wgsl"\);\n\s+out\.push_back\(base \+ "\.wgsl"\);/);
  srcMatch(logic, /else if \(word == "clipdistances"\)\n\s+out\.writesClipDistances = true;/);
  // naga accepts the variant (the WGSL front end and validator the bake runs)
  const tl = await tools();
  if (!tl.naga) { t.skip('naga not built: bash wasm-build/webgpu/fetch-shader-tools.sh'); return; }
  const work = tmpDir('wgsl-clip-');
  try {
    for (const [name, text] of [['base', NAGA_CLIP_VERT], ['clip', v]] as const) {
      const f = join(work, `${name}.wgsl`);
      writeFileSync(f, text);
      const r = spawnSync(tl.naga, [f], { encoding: 'utf8' });
      assert.equal(r.status, 0, `${name}: ${r.stderr}`);
    }
  } finally { rmSync(work, { recursive: true, force: true }); }
});

test('OT3-250: only water RTT passes on a clip-distances device take the variant; WebGL2 and every other pass are unchanged', opts, async () => {
  const scene = read('wasm-build', 'webgpu', 'wgpu_scene.cpp');
  // (OT3-983: looked up when the draw's shaders or clip variant differ from the previous draw's)
  srcMatch(scene, /const bool clipHw = I\.passClip && omw::wg::hasFeature\(WGPUFeatureName_ClipDistances\);\n[\s\S]{0,2800}?&& pm\.clip == clipHw\)\)\s*\{\s*auto vsp = I\.moduleFor\(draw\.vertex, clipHw, true\);\n\s+auto fsp = I\.moduleFor\(draw\.fragment, false, true\);/); // OT3-1801: quiet, the fallback logs
  srcMatch(scene, /I\.passClip = t\.clipPlane;/);
  assert.equal(scene.match(/I\.passClip = false;/g)?.length, 1, 'the post scene pass never clips');
  // the bridge flags exactly the cameras water.cpp gives a clipPlane uniform (not the root default)
  srcMatch(read('wasm-build', 'webgpu', 'osg', 'osg_wgpu_bridge.cpp'), /t\.clipPlane = cam->getStateSet\(\) && cam->getStateSet\(\)->getUniform\("clipPlane"\);/);
  const water = read('openmw', 'apps', 'openmw', 'mwrender', 'water.cpp');
  assert.equal(water.match(/#ifdef __EMSCRIPTEN__\n(\s+\/\/.*\n)*\s+camera->getOrCreateStateSet\(\)->addUniform\(new osg::Uniform\("clipPlane"/g)?.length, 2, 'refraction + reflection');
  srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp'), /mRootNode->getOrCreateStateSet\(\)->addUniform\(new osg::Uniform\("clipPlane", osg::Vec4f\(0\.f, 0\.f, 0\.f, 0\.f\)\)\);/);
  // clip-distances is optional: a device without it still starts and runs the discard
  srcMatch(read('wasm-build', 'webgpu', 'omw_webgpu.cpp'), /\{ WGPUFeatureName_ClipDistances, "clip-distances", false, false \},/);
  // WebGL2 never sees WGSL: wgsl/pack (base + .clip modules) and wgsl/templates are preloaded
  // only by the OMW_WEBGPU=1 link, and the GLSL the browser compiles still discards by passClipDist
  const link = read('wasm-build', 'link-openmw.sh');
  const gated = /if \[ "\$\{OMW_WEBGPU:-0\}" = 1 \]; then[\s\S]*?\nfi\n/.exec(link)![0];
  srcMatch(gated, /WGSL_PRELOAD\+=\(--preload-file "\$ROOT\/wasm-build\/webgpu\/wgsl\/\$d@\$dst"\)/);
  assert.equal(link.match(/wasm-build\/webgpu\/wgsl\//g)?.length, gated.match(/wasm-build\/webgpu\/wgsl\//g)?.length);
  for (const f of ['objects', 'terrain', 'groundcover']) {
    srcMatch(read('fsroot', 'resources', 'shaders', 'compatibility', `${f}.frag`), /#if @useGLES\n\s+if \(passClipDist < 0\.0\)\n\s+discard;/);
    srcNoMatch(read('fsroot', 'resources', 'shaders', 'compatibility', `${f}.vert`), /clip_distances|gl_ClipDistance/);
  }
});

test('OT3-250: the hand-written ripple compute modules validate (naga) and match their GLSL and sidecars', opts, async (t) => {
  const dir = join(ROOT, 'wasm-build', 'webgpu', 'wgsl', 'templates', 'core');
  for (const n of ['ripples_blobber', 'ripples_simulate']) {
    const w = readFileSync(join(dir, `${n}.comp.wgsl`), 'utf8');
    const x = readFileSync(join(dir, `${n}.comp.wgsl.reflect`), 'utf8');
    const glsl = read('openmw', 'files', 'shaders', 'core', `${n}.comp`);
    // upstream's workgroup (ripples.cpp dispatches sRTTSize / 16 per axis), rgba16f images
    srcMatch(glsl, /layout \(local_size_x=16, local_size_y=16\) in;/);
    srcMatch(w, /@compute @workgroup_size\(16, 16, 1\)/);
    srcMatch(x, /^workgroup 16 16 1$/m);
    srcMatch(x, /^storage 0 \d+ 0 rgba16float write imageOut$/m);
    srcMatch(x, /^storage 0 \d+ 1 rgba16float read imageIn$/m);
    srcMatch(w, /var imageOut: texture_storage_2d<rgba16float, write>;/);
    srcMatch(w, /var imageIn: texture_storage_2d<rgba16float, read>;/);
    srcNoMatch(w, /Not yet validated by naga/);
  }
  srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'ripples.hpp'), /static constexpr size_t sRTTSize = 1024;/);
  const tl = await tools();
  if (!tl.naga) { t.skip('naga not built: bash wasm-build/webgpu/fetch-shader-tools.sh'); return; }
  for (const n of ['ripples_blobber', 'ripples_simulate']) {
    const r = spawnSync(tl.naga, [join(dir, `${n}.comp.wgsl`)], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${n}: ${r.stderr}`);
  }
});

test('OT3-249: weather particles (rain, NIF snow/ash/blight) have their permutations: particle + simpleLighting; rain and snow also with particleOcclusion (OT3-1148)', opts, async () => {
  const m = await loadPerms();
  const keys = new Set<string>(m.permutations().map(([t, d]: [string, Record<string, string>]) => m.permutationKey(t, d)));
  const has = (want: Record<string, string>) => [...keys].filter((k) => k.startsWith('compatibility/objects.frag|')
    && Object.entries(want).every(([n, v]) => k.split('|').includes(`${n}=${v}`)));
  // sky.cpp: every precipitation system is lit simply; the rain has no soft effect, the NIF effects
  // one from the loader. Before OT3-249 no permutation had simpleLighting=1 with particle=1.
  assert.ok(has({ particle: '1', simpleLighting: '1', softParticles: '0', particleOcclusion: '0', additiveBlending: '0' }).length >= 1, 'rain');
  assert.ok(has({ particle: '1', simpleLighting: '1', softParticles: '1', particleOcclusion: '0', additiveBlending: '0' }).length >= 1, 'NIF weather effect');
  assert.ok(has({ particle: '1', simpleLighting: '1', softParticles: '1', additiveBlending: '1' }).length >= 1, 'additive NIF weather effect');
  // OT3-1148, ?shelter=1: the same two materials with the map of the roofs, and nothing else with it.
  for (const softParticles of ['0', '1']) assert.ok(has({ particle: '1', simpleLighting: '1', softParticles, particleOcclusion: '1', additiveBlending: '0' }).length >= 1, `under roofs, softParticles ${softParticles}`);
  assert.deepEqual(has({ particleOcclusion: '1' }).filter((k) => !k.includes('|simpleLighting=1|')), []);
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweather particle occlusion = false\n/);
  const sky = read('openmw', 'apps', 'openmw', 'mwrender', 'sky.cpp');
  srcMatch(sky, /mRainParticleSystem->setUserValue\("simpleLighting", true\);/);
  srcMatch(sky, /ps->setUserValue\("simpleLighting", true\);/);
  srcMatch(read('openmw', 'components', 'shader', 'shadervisitor.cpp'),
    /defineMap\["particleOcclusion"\] = particleOcclusion && mWeatherParticleOcclusion \? "1" : "0";/);
});

// OT3-1500 FX1: FXC (D3D12 on older Windows drivers) refuses an implicit-derivative sample in a loop it
// cannot unroll; OT3-1498's bloomlinear and edge-AA took WebGPU away from those machines. The bake now
// fails on such a module (OMW_WGSL_FXC_CHECK=warn prints instead), and the baked corpus is checked here.
const FXC_SAMPLER = `@group(0) @binding(0) var t: texture_2d<f32>;
@group(0) @binding(1) var s: sampler;
@group(0) @binding(2) var sc: sampler_comparison;
@group(0) @binding(3) var sh: texture_depth_2d;
`;
test('FX1 fxcLoopSamples: implicit samples in loops, direct or through helpers; the explicit forms pass', opts, async () => {
  const { fxcLoopSamples } = await load();
  // bloomlinear's shape (naga output: loop { ... textureSample ... continuing { } })
  const bloom = FXC_SAMPLER + `fn main_1() {
    var i: i32 = 0;
    var acc: vec3<f32>;
    loop {
        if !((i < 8)) { break; }
        { let _e68 = textureSample(t, s, vec2<f32>(f32(i), 0.0)); acc = acc + _e68.xyz; }
        continuing { i = i + 1; }
    }
}`;
  assert.deepEqual(fxcLoopSamples(bloom), [{ fn: 'main_1', via: 'textureSample' }]);
  // edge-AA's shape: two helpers deep
  const ea = FXC_SAMPLER + `fn omw_GetLastShader_u0028_vf2_u003b(uv: ptr<function, vec2<f32>>) -> vec4<f32> {
    let _e3 = textureSample(t, s, (*uv));
    return _e3;
}
fn eaLumaAt_u0028_vf2_u003b(uv_1: ptr<function, vec2<f32>>) -> f32 {
    var p: vec2<f32> = (*uv_1);
    let _e5 = omw_GetLastShader_u0028_vf2_u003b((&p));
    return _e5.y;
}
fn main_1() {
    var u: vec2<f32>;
    var k: i32 = 0;
    loop {
        if (k >= 12) { break; }
        let l = eaLumaAt_u0028_vf2_u003b((&u));
        continuing { k = k + 1; }
    }
    let outside = textureSample(t, s, u);
}`;
  assert.deepEqual(fxcLoopSamples(ea), [{ fn: 'main_1', via: 'eaLumaAt_u0028_vf2_u003b>omw_GetLastShader_u0028_vf2_u003b>textureSample' }]);
  // for / while, Bias and Compare are implicit too
  assert.deepEqual(fxcLoopSamples(FXC_SAMPLER + `fn f() { for (var i = 0; i < 4; i++) { let a = textureSampleBias(t, s, vec2<f32>(0.0), 1.0); } }`),
    [{ fn: 'f', via: 'textureSampleBias' }]);
  assert.deepEqual(fxcLoopSamples(FXC_SAMPLER + `fn g() { var i = 0; while (i < 4) { let d = textureSampleCompare(sh, sc, vec2<f32>(0.0), 0.5); i++; } }`),
    [{ fn: 'g', via: 'textureSampleCompare' }]);
  // the allowed forms in a loop; implicit samples outside loops; a helper that samples but is called outside
  const clean = FXC_SAMPLER + `fn helper() -> vec4<f32> { return textureSample(t, s, vec2<f32>(0.0)); }
fn safe() -> f32 { return textureSampleLevel(t, s, vec2<f32>(0.0), 0.0).x; }
fn main_1() {
    let a = textureSample(t, s, vec2<f32>(0.5));
    let b = helper();
    var i: i32 = 0;
    loop {
        if (i >= 8) { break; }
        let c = textureSampleLevel(t, s, vec2<f32>(0.0), 0.0);
        let d = textureSampleCompareLevel(sh, sc, vec2<f32>(0.0), 0.5);
        let e = textureSampleGrad(t, s, vec2<f32>(0.0), vec2<f32>(0.0), vec2<f32>(0.0));
        let f = textureLoad(t, vec2<i32>(0), 0);
        let g = safe();
        // textureSample(t, s, uv) in a comment is not code
        continuing { i = i + 1; }
    }
}`;
  assert.deepEqual(fxcLoopSamples(clean), []);
});

test('OT3-1865: a baked module carries no indentation, and nothing else of it changes', opts, async () => {
  const { compactWgsl } = await load();
  const w = 'diagnostic(off, derivative_uniformity);\n\nstruct A {\n    a: f32,\n\tb: f32,\n}\n\n@group(0) @binding(1) \nvar<uniform> u: A;\n    if (x - y) > 1f {\n        return;\n    }\n';
  const c = compactWgsl(w);
  assert.equal(c, 'diagnostic(off, derivative_uniformity);\nstruct A {\na: f32,\nb: f32,\n}\n@group(0) @binding(1) \nvar<uniform> u: A;\nif (x - y) > 1f {\nreturn;\n}\n');
  assert.equal(c.replace(/\s+/g, ' '), w.replace(/\s+/g, ' '), 'the same tokens in the same order');
  const src = read('wasm-build', 'webgpu', 'wgsl-bake.mjs');
  assert.equal(src.match(/\.wgsl`\), compactWgsl\(/g)?.length, 2, 'the base and the clip module');
});

test('FX1 the bake fails on a hit unless OMW_WGSL_FXC_CHECK=warn', opts, async () => {
  const { fxcCheckMode } = await load();
  assert.equal(fxcCheckMode({}), 'fail');
  assert.equal(fxcCheckMode({ OMW_WGSL_FXC_CHECK: 'warn' }), 'warn');
  assert.equal(fxcCheckMode({ OMW_WGSL_FXC_CHECK: '1' }), 'fail');
  const src = read('wasm-build', 'webgpu', 'wgsl-bake.mjs');
  const bakeFn = src.slice(src.indexOf('export async function bake('), src.indexOf('export function downloadCost('));
  srcMatch(bakeFn, /if \(e\.stage === 'frag'\) \{ \/\/ OT3-1500 FX1\s+for \(const h of fxcLoopSamples\(r\.wgsl\)\)/, 'every translated fragment module is checked');
  srcMatch(bakeFn, /failed\.push\(\{ hash: e\.hash, stage: e\.stage, step: 'fxc loop sample', error \}\)/, 'a hit is a bake failure (main() exits 1)');
});

test('FX1 the baked corpus (wasm-build/webgpu/wgsl/out, when present): no fragment module samples implicitly in a loop', opts, async (t) => {
  const out = join(ROOT, 'wasm-build', 'webgpu', 'wgsl', 'out');
  if (!existsSync(join(out, 'manifest.json'))) { t.skip('no local WGSL bake (wasm-build/webgpu/wgsl/out is gitignored)'); return; }
  const { fxcLoopSamples } = await load();
  const man = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
  const bad: string[] = [];
  for (const s of man.shaders.filter((x: Any) => x.stage === 'frag')) {
    const f = join(out, `${s.hash}.frag.wgsl`);
    if (!existsSync(f)) { bad.push(`${s.hash} ${s.template || ''}: in the manifest, and its file is not there`); continue; }
    for (const h of fxcLoopSamples(readFileSync(f, 'utf8'))) bad.push(`${s.hash} ${s.template || ''} ${h.fn}: ${h.via}`);
  }
  assert.deepEqual(bad, [], 'rebake (node wasm-build/webgpu/wgsl-bake.mjs) after fixing the source: these modules fail on FXC');
});
