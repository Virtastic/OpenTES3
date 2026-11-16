// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-247 (WG5): the offline GLSL ES 3.00 -> WGSL bake (wasm-build/webgpu/wgsl-bake.mjs).
// Always: the corpus format, the GLSL prep, the coverage check against the real shader tree and
// omwfx techniques, and that the default build never sees any of it. With the pinned tools
// (fetch-shader-tools.sh) present: a fixture shaped like the engine's output translates and
// validates. With a captured corpus (wasm-build/webgpu/wgsl/corpus.json) present too: EVERY
// captured scene shader and omwfx pass translates, and the failure lists each one that did not.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const BAKE = join(ROOT, 'wasm-build', 'webgpu', 'wgsl-bake.mjs');
const SHADERS = join(ROOT, 'openmw', 'files', 'shaders');
const opts = existsSync(BAKE) && existsSync(SHADERS) ? {} : { skip: 'wasm-build/ and openmw/ are not part of the server image' };
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const load = async (): Promise<Any> => import(BAKE);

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
  assert.match(c.sources[0].hash, /^[0-9a-f]{16}$/);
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
  assert.deepEqual(files, ['adjustments.omwfx', 'bloomlinear.omwfx', 'debug.omwfx', 'internal_distortion.omwfx']);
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

  const gaps = b.coverage(corpus(want.filter((t) => t !== 'compatibility/water.frag'), fx.filter((s) => !/omw_GetLastShader\(omw_TexCoord\);\n\s*color\.rgb = \(color\.rgb - vec3\(0\.5\)\)/.test(s))));
  assert.deepEqual(gaps.missingTemplates, ['compatibility/water.frag']);
  assert.deepEqual(gaps.missingPasses, ['adjustments.omwfx:main']);
});

test('default build untouched: no build script runs the bake, no WGSL in fsroot, the capture is ?shaderlog=1 only', opts, () => {
  for (const f of [['Dockerfile'], ['wasm-build', 'link-openmw.sh'], ['deploy', 'build-prod.sh']]) {
    assert.doesNotMatch(read(...f), /wgsl-bake|fetch-shader-tools|shaderlog/, f.join('/'));
  }
  const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [e.name]));
  if (existsSync(join(ROOT, 'fsroot'))) assert.equal(walk(join(ROOT, 'fsroot')).filter((n) => n.endsWith('.wgsl')).length, 0);
  const html = read('play', 'index.html');
  assert.match(html, /if \(\/\[\?&\]shaderlog=1\(&\|\$\)\/\.test\(location\.search\) && window\.WebGL2RenderingContext\) \(function\(\)\{/);
  assert.equal(html.match(/P\.shaderSource = /g)?.length, 1, 'the one wrapper, inside the guarded block');
  assert.match(read('.gitignore'), /\nwasm-build\/webgpu\/\.tools\/\nwasm-build\/webgpu\/wgsl\/out\//);
});

const tools = async () => (await load()).findTools();

test('translate: a fixture shaped like the engine output goes GLSL ES -> SPIR-V -> WGSL and validates', opts, async (t) => {
  const b = await load();
  const tl = await tools();
  if (!tl.glslang || !tl.naga) { t.skip('glslang/naga not built: flock /tmp/omw-build.lock bash wasm-build/webgpu/fetch-shader-tools.sh'); return; }
  const work = tmpDir('wgsl-test-');
  try {
    for (const [stage, source] of [['vert', VERT], ['frag', FRAG]] as const) {
      const r = b.translate({ hash: b.hashSource(source), stage, source }, tl, work);
      assert.equal(r.error, undefined, `${stage}: ${r.step}: ${r.error}`);
      assert.match(r.wgsl, stage === 'vert' ? /@vertex/ : /@fragment/);
    }
  } finally { rmSync(work, { recursive: true, force: true }); }
});

test('the captured corpus: every scene shader and omwfx pass translates (lists every one that does not)', opts, async (t) => {
  const b = await load();
  if (!existsSync(b.DEFAULT_CORPUS)) { t.skip('no capture yet: ?shaderlog=1 walk, omwShaderDump() -> wasm-build/webgpu/wgsl/corpus.json (docs/WEBGPU.md WG5)'); return; }
  const tl = await tools();
  if (!tl.glslang || !tl.naga) { t.skip('glslang/naga not built: wasm-build/webgpu/fetch-shader-tools.sh'); return; }
  const corpus = b.loadCorpus(readFileSync(b.DEFAULT_CORPUS, 'utf8'));
  const cov = b.coverage(corpus);
  const r = b.bake(corpus, tl, null);
  const lines = [
    ...cov.missingTemplates.map((x: string) => `uncovered template ${x}`),
    ...cov.missingPasses.map((x: string) => `uncovered omwfx pass ${x}`),
    ...r.failed.map((f: Any) => `untranslatable ${f.hash}.${f.stage} at ${f.step}: ${f.error.split('\n')[0]}`),
  ];
  assert.equal(lines.length, 0, `${lines.length} problem(s):\n${lines.join('\n')}`);
});
