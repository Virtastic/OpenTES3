// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2602: the ground on the new WebGPU path (?wgen=1&wgenground=1): copies of today's baked `terrain` modules that take their
// values from the ground's block. As in webgpu-genmaterial.test.ts: no expression differs from today's module, both sides put every
// value at the same place, and what is not known is refused. And: without the switch nothing of it is fetched, asked or drawn.
// The baked part needs a folder of modules (OMW_GEN_BAKED=<folder of modules>:<corpus>). A bake from before OT3-2593 lacks the mark
// @invariant; here, and only here, the mark is put on first, so that the rest can be compared. Nothing here runs on a graphics card.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..'), WG = join(ROOT, 'wasm-build', 'webgpu');
const GEN = join(WG, 'gen', 'gen-wgsl.mjs');
const CXX = process.env['CXX'] || 'c++';
const here = existsSync(GEN) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const haveCxx = existsSync(GEN) && spawnSync(CXX, ['--version']).status === 0;
const cxx = !existsSync(GEN) ? here : haveCxx ? {} : { skip: `no host C++ compiler (${CXX})` };
const [OUT = join(WG, 'wgsl', 'out'), CORPUS = join(WG, 'wgsl', 'corpus.host.json')] = process.env['OMW_GEN_BAKED']?.split(':') ?? [];
const baked = existsSync(GEN) && existsSync(OUT) && existsSync(CORPUS) ? {} : { skip: 'no baked modules here (OMW_GEN_BAKED)' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const load = async (): Promise<Any> => import(GEN);

const VERT = `struct OmwVertexUniforms {
osg_TextureMatrix0_: mat4x4<f32>,
osg_TextureMatrix1_: mat4x4<f32>,
colorMode: i32,
}
struct VertexOutput {
@invariant @builtin(position) gl_Position: vec4<f32>,
@location(0) member: vec2<f32>,
}
@group(0) @binding(0) 
var<uniform> unnamed: OmwVertexUniforms;
@vertex 
fn main(@location(0) osg_Vertex: vec4<f32>, @location(8) osg_MultiTexCoord0_: vec4<f32>) -> VertexOutput {
let _e1 = unnamed.osg_TextureMatrix0_;
let _e2 = unnamed.osg_TextureMatrix1_[3];
return VertexOutput((_e1 * osg_Vertex), _e2.xy);
}
`;
const FRAG = `struct OmwFragmentUniforms {
osg_FrontMaterial_diffuse: vec4<f32>,
layerGrain: vec4<f32>,
}
struct FragmentOutput {
@location(0) member: vec4<f32>,
}
@group(0) @binding(1) 
var<uniform> unnamed: OmwFragmentUniforms;
@group(1) @binding(0) 
var diffuseMap: texture_2d<f32>;
@group(1) @binding(1) 
var diffuseMap_smp: sampler;
@group(1) @binding(2) 
var blendMap3_: texture_2d<f32>;
@group(1) @binding(3) 
var blendMap3_smp: sampler;
@fragment 
fn main(@location(0) uv: vec2<f32>) -> FragmentOutput {
let _e1 = textureSample(diffuseMap, diffuseMap_smp, uv);
let _e2 = textureSample(blendMap3_, blendMap3_smp, uv);
let _e3 = unnamed.osg_FrontMaterial_diffuse;
let _e4 = unnamed.layerGrain[3u];
return FragmentOutput(((_e1 * _e2) * (_e3 * _e4)));
}
`;
const REFLECT = `omw-wgsl-reflect 1
# compatibility/terrain_layers.frag
stage fragment
entry main
block 0 1 32
uniform 0 1 16 vec4 0 layerGrain
texture 1 0 0 2d float diffuseMap
texture 1 2 1 2d float blendMap3
sampler 1 1 0 filtering diffuseMap
sampler 1 3 1 filtering blendMap3
`;
const fns = (t: string) => t.slice(t.search(/^(?:fn |@(?:vertex|fragment))/m));

test('a copy of the ground takes its values from the ground\'s block, and its functions are today\'s', here, async () => {
  const g = await load();
  const v = g.genModule(VERT, 'vert', 'ground'), f = g.genModule(FRAG, 'frag', 'ground');
  assert.equal(g.restored(v.wgsl, VERT), fns(VERT));
  assert.equal(g.restored(f.wgsl, FRAG), fns(FRAG));
  for (const s of ['gen_material.osg_TextureMatrix0_;', 'gen_material.osg_TextureMatrix1_[3]']) assert.ok(v.wgsl.includes(s), s);
  for (const s of ['gen_material.layerGrain[3u]', '@group(1) @binding(1) \nvar diffuseMap:', '@group(1) @binding(17) \nvar blendMap3_:', '@group(1) @binding(18) \nvar blendMap3_smp:'])
    assert.ok(f.wgsl.includes(s), s);
  const text: string = g.genReflect(REFLECT, f.uses, f.wgsl, 'ground');
  assert.match(text, /^block 1 0 304$/m);
  assert.match(text, /^uniform 1 0 160 mat4 0 osg_TextureMatrix0$/m);
  assert.match(text, /^uniform 1 0 288 vec4 0 layerGrain$/m);
  assert.match(text, /^texture 1 17 1 2d float blendMap3$/m);
});

test('the statics\' copies do not know the ground, and the ground refuses what nobody fills', here, async () => {
  const g = await load();
  assert.throws(() => g.genModule(VERT, 'vert'), (e: Any) => e instanceof g.Unsupported && /moves/.test(e.message));
  assert.throws(() => g.genModule(FRAG, 'frag'), /layerGrain|blendMap3/);
  assert.throws(() => g.genModule(FRAG.replaceAll('osg_FrontMaterial_diffuse', 'emissiveMult').replace('emissiveMult: vec4<f32>', 'emissiveMult: f32'), 'frag', 'ground'), /the ground reads emissiveMult/);
  assert.throws(() => g.genModule(FRAG.replaceAll('diffuseMap', 'specularMap'), 'frag', 'ground'), (e: Any) => e instanceof g.Unsupported && /specularMap/.test(e.message));
  assert.throws(() => g.genModule(VERT.replace('@invariant ', ''), 'vert', 'ground'), /@invariant/); // later passes test for equal depth
  assert.equal(g.genModule(FRAG.replaceAll('layerGrain', 'matF0_').replaceAll('blendMap3_', 'normalMap_'), 'frag').wgsl.includes('layerGrain'), false);
});

test('OT3-1073: the layers with normal maps of ?groundpass=1 are left out, and everything else of the ground is not', here, async () => {
  const { groundPrograms }: Any = await import(join(WG, 'gen', 'gen-ground.mjs'));
  const s = (hash: string, template: string, normalMap: number, more = '') => ({ hash, template: `compatibility/${template}`, labels: [],
    key: `compatibility/${template}|normalMap=${normalMap}|parallax=0|reconstructNormalZ=1|specularMap=0|textureMatrixUniforms=0,1${more}` });
  const sources = [s('v', 'terrain.vert', 0), s('one', 'terrain.frag', 0), s('oneN', 'terrain.frag', 1), s('four', 'terrain_layers.frag', 0, '|layerCount=4'),
    s('fourN', 'terrain_layers.frag', 1, '|layerCount=4'), s('singleN', 'terrain_layers.frag', 1, '|layerCount=1')];
  const got = groundPrograms({ sources, programs: sources.slice(1).map((x) => ['v', x.hash]) }).map(([, f]: string[]) => f);
  assert.deepEqual(got, ['one', 'oneN', 'four']);
});

const FLAGS = ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-fsanitize=address,undefined', '-fno-sanitize-recover=all'];
function program<T>(use: (exe: string, dir: string) => T): T {
  const dir = tmpDir('omw-genground-');
  try {
    const r = spawnSync(CXX, [...FLAGS, '-o', join(dir, 'x'), join(WG, 'test', 'gen_ground_test.cpp')], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr.slice(0, 3000));
    return use(join(dir, 'x'), dir);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test('the shaders\' block and maps are the C++ side\'s', cxx, async () => {
  const g = await load(), more: Any = await import(join(WG, 'gen', 'gen-ground.mjs'));
  const lines = program((exe) => spawnSync(exe, ['layout'], { encoding: 'utf8' }).stdout.trim().split('\n').map((l) => l.split(' ')));
  const pick = (k: string) => lines.filter((w) => w[0] === k).map((w) => w.slice(1).join(' '));
  const l = g.layout([...g.MATERIAL, ...more.GROUND_MORE]);
  assert.deepEqual(l.places.map((p: Any) => `${p.offset} ${p.name}`), pick('member'));
  assert.equal(String(l.size), pick('size')[0]);
  assert.deepEqual(more.GROUND_BASE, pick('base'));
  // A piece without one of these stays old, so each pass of terrain/material.cpp has to set it: a name too many would keep all of them.
  assert.deepEqual(pick('needed'), ['colorMode', 'osg_TextureMatrix0', 'osg_TextureMatrix1']);
  const material = join(ROOT, 'openmw', 'components', 'terrain', 'material.cpp');
  if (existsSync(material)) {
    const text = readFileSync(material, 'utf8');
    for (const s of ['addUniform(UniformCollection::value().mColorMode)', 'addUniform(TexMatUniform::value(0,', 'addUniform(TexMatUniform::value(1,'])
      assert.equal(text.split(s).length, 3, `${s}: by the pass of one layer and by the pass of four`);
  }
  assert.deepEqual(more.GROUND_MAPS.map((m: string) => { const [a, b] = g.mapPlace(m, 'ground'); return `${a} ${b} ${b + 1} ${m}`; }), pick('map'));
});

test('every baked module of the ground has its copy, function for function', baked, async (t) => {
  const g = await load(), { checkPrograms, findTools, withInvariantPosition }: Any = await import(join(WG, 'wgsl-bake.mjs'));
  let old = 0;
  const read = (f: string) => {
    const s = readFileSync(join(OUT, f), 'utf8');
    if (!f.endsWith('.vert.wgsl') || s.includes('@invariant')) return s;
    ++old;
    return withInvariantPosition(s); // as the bake does it now
  };
  const corpus = JSON.parse(readFileSync(CORPUS, 'utf8')), r = g.genAll(corpus, read, 'ground');
  assert.deepEqual([...r.left], [], 'no program of the ground is left out');
  assert.ok(r.programs.length >= 20, `${r.programs.length} programs`);
  const kind = new Map(corpus.sources.map((s: Any) => [s.hash, s.template]));
  assert.deepEqual([...new Set(r.programs.map((p: string[]) => kind.get(p[1]!)))].sort(), ['compatibility/terrain.frag', 'compatibility/terrain_layers.frag']);
  let same = 0;
  for (const [id, m] of r.modules) if (g.restored(m.wgsl, read(`${id}.wgsl`)) === fns(read(`${id}.wgsl`))) ++same;
  assert.equal(same, r.modules.size, 'functions byte for byte');
  const byHash = new Map<string, string>([...r.modules].map(([id, m]: Any) => [id.split('.')[0], m.wgsl]));
  assert.deepEqual(checkPrograms(r.programs, (h: string) => byHash.get(h)).slice(0, 3), [], 'both stages hand over the same');
  const { naga } = findTools();
  if (naga) {
    const dir = tmpDir('omw-ground-naga-');
    try {
      for (const [id, m] of r.modules) {
        writeFileSync(join(dir, 'm.wgsl'), m.wgsl);
        const n = spawnSync(naga, [join(dir, 'm.wgsl')], { encoding: 'utf8' });
        assert.equal(n.status, 0, `${id}: ${n.stderr.slice(0, 1500)}`);
      }
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
  if (haveCxx) program((exe, dir) => {
    writeFileSync(join(dir, 'pack'), g.packText(r, 'astamp'));
    const p = spawnSync(exe, ['pack', join(dir, 'pack'), 'astamp'], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(p.status, 0, p.stdout.slice(0, 1500) + p.stderr.slice(0, 1500));
  });
  t.diagnostic(`${r.programs.length} programs, ${r.modules.size} modules, ${naga ? 'all accepted by naga' : 'naga is not here'}${old ? '; an old bake: the mark @invariant was put on here' : ''}`);
});

const engine = existsSync(join(ROOT, 'openmw', 'components', 'terrain')) && existsSync(GEN) ? {} : { skip: 'openmw/ is not part of the server image' };
const src = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
test('only the scene camera\'s walk of the main scene passes a claimed piece over; its node mask is nobody\'s to change', engine, () => {
  const cpp = src('openmw', 'components', 'terrain', 'terraindrawable.cpp');
  const accept = cpp.slice(cpp.indexOf('void TerrainDrawable::accept('), cpp.indexOf('inline float distance('));
  assert.match(accept, /if \(mClaimed && drawnByNewPath\([^\n]*\n\s+return;/);
  assert.ok(accept.indexOf('drawnByNewPath(') < accept.indexOf('pushOntoNodePath') && accept.indexOf('drawnByNewPath(') < accept.indexOf('cull('));
  const asks = cpp.slice(cpp.indexOf('static bool drawnByNewPath('), cpp.indexOf('void TerrainDrawable::accept('));
  for (const s of ['wgen->claimedMask()', 'claimed != 0', '(cv.getTraversalMask() & claimed) == 0', '== Constants::SceneCamera']) assert.ok(asks.includes(s), s);
  const ours = src('wasm-build', 'webgpu', 'osg', 'gen_ground_osg.cpp');
  assert.ok(!/setNodeMask|Group_CastsSun|Group_CastsLamp/.test(ours));
});

test('without ?wgenground=1 nothing of the ground is fetched, asked or drawn', engine, () => {
  const glue = src('wasm-build', 'webgpu', 'osg', 'gen_glue.cpp');
  assert.match(glue, /\[\?&\]wgenground=1\(&\|#\|\$\)/);
  assert.match(glue, /if \(ground\)\n\s+mGround\.emplace\(/);
  assert.equal(glue.split('mGround.emplace(').length, 2);
  assert.match(glue, /if \(mGround\)\n\s+fetchPack\(\*mGpu, stamp, Surface::Ground\);/);
  // each use stands behind the question whether it is there
  const lines = glue.split('\n');
  lines.forEach((line, i) => {
    if (!line.includes('mGround->')) return;
    assert.match(lines.slice(Math.max(0, i - 6), i + 1).join('\n'), /if \(mGround\)|if \(!mGround |mGround \?|mGround &&/, `gen_glue.cpp:${i + 1}`);
  });
  const build = src('wasm-build', 'webgpu', 'gen', 'gen-wgsl.mjs');
  assert.ok(build.includes('writePack(r, dir, `${pack}.${surface}`)') && build.includes("['ground', 'the ground', 'wgenground']")
    && /\]\) try \{[\s\S]*?catch \(e\) \{ console\.error\(`WARN: no shader copies of \$\{what\}/.test(build), 'a file of its own; a fault in it leaves the statics\' file');
});
