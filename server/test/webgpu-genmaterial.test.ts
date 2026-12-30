// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2589: the WebGPU engine rebuild, part material, step 1 (docs/webgpu-engine/material.md). The new path draws solid
// statics with copies of today's baked `objects` modules that take their values from other places (gen/gen-wgsl.mjs).
// Shown here: no expression of a copy differs from today's module, every value lies where the C++ side writes it (by the
// tables of both sides, and by the offsets naga gives), and what is not known is refused and not guessed.
//   - with wasm-build/ : on a small pair of modules in naga's shape;
//   - with a host compiler: the C++ structs (test/gen_material_test.cpp; its other checks run in webgpu-logic.test.ts);
//   - with a baked folder (wasm-build/webgpu/wgsl/out and corpus.host.json, or OMW_GEN_BAKED=<folder of modules>:<corpus>):
//     on every module a solid static uses;
//   - with naga (fetch-shader-tools.sh, or NAGA=): it accepts each copy, and its offsets are the ones above.
// Nothing here runs on a graphics card.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const WG = join(import.meta.dirname, '..', '..', 'wasm-build', 'webgpu');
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
const loadBake = async (): Promise<Any> => import(join(WG, 'wgsl-bake.mjs'));

// As naga writes them, cut down to one of everything the pass touches.
const FRAME = 'struct OmwFrameUniforms {\nprojectionMatrix: mat4x4<f32>,\nosg_Fog_color: vec4<f32>,\n}\n';
const DRAW = 'struct OmwDrawUniforms {\nosg_ModelViewMatrix: mat4x4<f32>,\nosg_ModelViewProjectionMatrix: mat4x4<f32>,\nosg_NormalMatrix: mat3x3<f32>,\n}\n';
const LIGHT = 'struct OmwLightUniforms {\nPointLightCount: i32,\nLightBuffer: array<mat4x4<f32>, 32>,\n}\n';
const VERT = `${FRAME}${DRAW}struct OmwVertexUniforms {
osg_FrontMaterial_diffuse: vec4<f32>,
colorMode: i32,
viewmodelDepth: vec2<f32>,
}
${LIGHT}struct VertexOutput {
@location(1) member: vec4<f32>,
@invariant @builtin(position) gl_Position: vec4<f32>,
@location(0) member_1: vec3<f32>,
}
@group(0) @binding(4) 
var<uniform> unnamed: OmwFrameUniforms;
var<private> place: vec4<f32>;
var<private> normal_1: vec3<f32>;
@group(0) @binding(2) 
var<uniform> unnamed_1: OmwDrawUniforms;
@group(0) @binding(0) 
var<uniform> unnamed_2: OmwVertexUniforms;
@group(0) @binding(3) 
var<uniform> unnamed_3: OmwLightUniforms;
fn toClip(v: ptr<function, vec4<f32>>) -> vec4<f32> {
let _e1 = unnamed.projectionMatrix;
let _e2 = unnamed_1.osg_ModelViewMatrix;
let _e3 = (*v);
return (_e1 * (_e2 * _e3));
}
@vertex 
fn main(@location(0) osg_Vertex: vec4<f32>, @location(1) osg_Normal: vec3<f32>) -> VertexOutput {
var v_1: vec4<f32>;
v_1 = osg_Vertex;
let _e5 = toClip((&v_1));
place = _e5;
let _e6 = unnamed_1.osg_NormalMatrix;
normal_1 = (_e6 * osg_Normal);
let _e7 = unnamed_2.viewmodelDepth[1u];
let _e8 = unnamed_2.osg_FrontMaterial_diffuse;
let _e9 = place;
let _e10 = normal_1;
return VertexOutput((_e8 * _e7), _e9, _e10);
}
`;
const FRAG = `diagnostic(off, derivative_uniformity);
struct OmwFragmentUniforms {
osg_FrontMaterial_emission: vec4<f32>,
emissiveMult: f32,
selfGrain: f32,
matF0_: vec4<f32>,
aerialHaze: vec4<f32>,
sunDirectness: f32,
}
${FRAME}${LIGHT}struct FragmentOutput {
@location(0) member: vec4<f32>,
}
@group(0) @binding(1) 
var<uniform> unnamed: OmwFragmentUniforms;
@group(0) @binding(4) 
var<uniform> unnamed_1: OmwFrameUniforms;
@group(1) @binding(0) 
var diffuseMap: texture_2d<f32>;
@group(1) @binding(1) 
var diffuseMap_smp: sampler;
@group(1) @binding(2) 
var shadowTexture0_: texture_depth_2d;
@group(1) @binding(3) 
var shadowTexture0_smp: sampler_comparison;
@group(1) @binding(4) 
var lastShader: texture_2d<f32>;
@group(1) @binding(5) 
var lastShader_smp: sampler;
@group(0) @binding(3) 
var<uniform> unnamed_2: OmwLightUniforms;
var<private> color: vec4<f32>;
fn lamp(at_1: ptr<function, i32>) -> vec3<f32> {
let _e1 = (*at_1);
let _e2 = unnamed_2.LightBuffer[_e1][2];
let _e3 = (*at_1);
let _e4 = unnamed_2.LightBuffer[_e3][0][3u];
return (_e2.xyz * _e4);
}
@fragment 
fn main(@builtin(position) at: vec4<f32>, @location(1) c: vec4<f32>, @location(0) n: vec3<f32>) -> FragmentOutput {
var i: i32 = 0i;
let _e1 = textureSample(diffuseMap, diffuseMap_smp, at.xy);
let _e2 = textureSampleCompare(shadowTexture0_, shadowTexture0_smp, at.xy, 0.5f);
color = ((_e1 * _e2) + vec4<f32>(n, 1f));
let _e3 = unnamed_2.PointLightCount;
i = _e3;
if (_e3 > 0i) {
let _e4 = lamp((&i));
color = vec4<f32>(_e4, 1f);
}
let _e5 = unnamed.osg_FrontMaterial_emission;
let _e6 = unnamed.emissiveMult;
let _e7 = unnamed.selfGrain;
let _e8 = unnamed.matF0_;
let _e9 = unnamed.aerialHaze;
let _e10 = unnamed.sunDirectness;
let _e11 = unnamed_1.osg_Fog_color;
let _e12 = color;
return FragmentOutput((((((_e12 + (_e5 * _e6)) * _e7) + _e8) + (_e9 * _e10)) + (_e11 * c)));
}
`;
const REFLECT = `omw-wgsl-reflect 1
# compatibility/objects.frag
stage fragment
entry main
block 0 1 64
uniform 0 1 0 vec4 0 osg_FrontMaterial_emission
block 0 3 2064
uniform 0 3 0 int 0 PointLightCount
block 0 4 512
uniform 0 4 0 mat4 0 projectionMatrix
texture 1 0 0 2d float diffuseMap
texture 1 2 1 2d depth shadowTexture0
texture 1 4 2 2d float lastShader
sampler 1 1 0 filtering diffuseMap
sampler 1 3 1 comparison shadowTexture0
sampler 1 5 2 filtering lastShader
`;
const fns = (t: string) => t.slice(t.search(/^(?:fn |@(?:vertex|fragment))/m));

test('a copy takes its values from the new places, and its functions are today\'s', here, async () => {
  const g = await load();
  const v = g.genModule(VERT, 'vert'), f = g.genModule(FRAG, 'frag');
  assert.equal(g.restored(v.wgsl, VERT), fns(VERT));
  assert.equal(g.restored(f.wgsl, FRAG), fns(FRAG));
  assert.ok(f.wgsl.startsWith('diagnostic(off, derivative_uniformity);\n'), 'directives stay first');
  for (const s of ['gen_groups[gen_group].osg_ModelViewMatrix', 'gen_groups[gen_group].osg_NormalMatrix', 'gen_frame2.viewmodelDepth[1u]',
    'gen_material.osg_FrontMaterial_diffuse', '@location(1) osg_Normal: vec3<f32>, @location(7) gen_g: u32)', '@location(15) @interpolate(flat) gen_g: u32,\n}',
    'return VertexOutput((_e8 * _e7), _e9, _e10, gen_g);', '\n@invariant @builtin(position) gl_Position: vec4<f32>,\n', '@group(0) @binding(0) \nvar<uniform> unnamed: OmwFrameUniforms;'])
    assert.ok(v.wgsl.includes(s), s);
  for (const s of ['gen_lights[gen_light(_e1)].column[2]', 'gen_lights[gen_light(_e3)].column[0][3u]', '= i32(gen_groupLights[gen_group].count);',
    'gen_material.matF0_;', 'gen_frame2.sunDirectness', '@group(1) @binding(1) \nvar diffuseMap:', '@group(1) @binding(2) \nvar diffuseMap_smp:',
    '@group(2) @binding(0) \nvar shadowTexture0_:', '@group(2) @binding(1) \nvar shadowTexture0_smp:', 'gen_group = gen_g;\n'])
    assert.ok(f.wgsl.includes(s), s);
  // What a stage does not read it does not declare: the vertex stage has one storage buffer.
  assert.ok(!/lastShader|OmwLight|OmwDraw|OmwFragment/.test(f.wgsl));
  assert.equal(v.wgsl.match(/var<storage, read>/g)?.length, 1);
  assert.deepEqual([...f.uses].sort(), ['frame', 'frame2', 'groupLights', 'lights', 'material']);
});

test('OT3-1264: falling water has its value in the block of a solid surface and of the ground, and a tree without it draws as before', here, async () => {
  const g = await load();
  const f = (block: string, use: string) => `struct OmwFragmentUniforms {\n${block}}\nstruct FragmentOutput {\n@location(0) member: vec4<f32>,\n}\n@group(0) @binding(1) \nvar<uniform> unnamed: OmwFragmentUniforms;\n`
    + `@fragment \nfn main() -> FragmentOutput {\nlet _e1 = unnamed.osg_FrontMaterial_diffuse;\n${use}}\n`;
  const src = f('osg_FrontMaterial_diffuse: vec4<f32>,\nwhiteWater: f32,\n', 'let _e2 = unnamed.whiteWater;\nreturn FragmentOutput((_e1 * _e2));\n');
  for (const surface of ['solid', 'ground']) {
    const c = g.genModule(src, 'frag', surface);
    assert.ok(c.wgsl.includes('let _e2 = gen_material.whiteWater;'), surface);
    assert.match(g.genReflect('stage fragment\nentry main\n', c.uses, c.wgsl, surface), /^uniform 1 0 140 float 0 whiteWater$/m, surface);
  }
  // Read by name from the root's state: a tree of before the look has none there, and must not stay old for it.
  assert.match(readFileSync(join(WG, 'osg', 'gen_state_osg.cpp'), 'utf8'), /bool mayLack\([^)]*\)\s*\{\s*return [^;]*name == "whiteWater"/);
});

test('OT3-1245: a pane\'s lamp has its place in the block, and a pane with a lamp of its own stays on the old path, alone', here, async () => {
  const g = await load();
  const src = 'struct OmwFragmentUniforms {\nwindowGlow: vec3<f32>,\nwhiteWater: f32,\n}\nstruct FragmentOutput {\n@location(0) member: vec4<f32>,\n}\n@group(0) @binding(1) \nvar<uniform> unnamed: OmwFragmentUniforms;\n'
    + '@fragment \nfn main() -> FragmentOutput {\nlet _e1 = unnamed.windowGlow;\nlet _e2 = unnamed.whiteWater;\nreturn FragmentOutput(vec4<f32>(_e1, _e2));\n}\n';
  const c = g.genModule(src, 'frag'), r = g.genReflect('stage fragment\nentry main\n', c.uses, c.wgsl);
  assert.ok(c.wgsl.includes('let _e1 = gen_material.windowGlow;'));
  assert.match(r, /^uniform 1 0 128 \S+ 0 windowGlow$/m);
  assert.match(r, /^uniform 1 0 140 float 0 whiteWater$/m, 'twelve bytes, and the next value where it was');
  const osg = (f: string): string => readFileSync(join(WG, 'osg', f), 'utf8');
  assert.match(osg('gen_state_osg.cpp'), /bool mayLack\([^)]*\)\s*\{\s*return [^;]*name == "windowGlow"/, 'a tree of before the look has none at its root');
  // Refused while the chunk is walked, where a shape is judged by itself. Refused later, by its material, it would take the whole merged group with it.
  assert.match(osg('gen_world_osg.cpp'), /bool knownUniform\([^)]*\)\s*\{[^}]*?if \(name == "windowGlow"[^)]*\)\s*return false;/);
});

test('OT3-1240: a flame that moves with its lamp has its place in the block, and nothing that moves so is taken', here, async () => {
  const g = await load();
  const src = 'struct OmwFragmentUniforms {\nghostLook: vec2<f32>,\nflameBreath: f32,\n}\nstruct FragmentOutput {\n@location(0) member: vec4<f32>,\n}\n@group(0) @binding(1) \nvar<uniform> unnamed: OmwFragmentUniforms;\n'
    + '@fragment \nfn main() -> FragmentOutput {\nlet _e1 = unnamed.ghostLook;\nlet _e2 = unnamed.flameBreath;\nreturn FragmentOutput(vec4<f32>(_e1, _e2, _e2));\n}\n';
  const c = g.genModule(src, 'frag'), r = g.genReflect('stage fragment\nentry main\n', c.uses, c.wgsl);
  assert.match(r, /^uniform 1 0 144 \S+ 0 ghostLook$/m, 'where it was');
  assert.match(r, /^uniform 1 0 152 float 0 flameBreath$/m);
  const osg = (f: string): string => readFileSync(join(WG, 'osg', f), 'utf8');
  assert.match(osg('gen_state_osg.cpp'), /bool mayLack\([^)]*\)\s*\{\s*return [^;]*name == "flameBreath"/, 'a tree of before the look has none at its root');
  assert.match(osg('gen_world_osg.cpp'), /bool knownUniform\([^)]*\)\s*\{[^}]*?if \([^)]*name == "flameBreath"\)\s*return false;/);
});

test('OT3-1211: how the arms look up their shade has its place in the frame\'s block, and nothing beside it moves', here, async () => {
  const g = await load();
  const at = (name: string) => g.layout(g.FRAME2).places.find((p: Any) => p.name === name)?.offset;
  assert.deepEqual(['pbrEnvSky', 'viewmodelShade', 'pbrEnvHorizon', 'pbrEnvGround', 'viewmodelDepth', 'webDayCap', 'sunDirectness'].map(at), [32, 44, 48, 64, 80, 88, 92]);
  assert.equal(g.layout(g.FRAME2).size, 96);
  const src = 'struct OmwFragmentUniforms {\nviewmodelShade: f32,\npbrEnvHorizon: vec3<f32>,\n}\nstruct FragmentOutput {\n@location(0) member: vec4<f32>,\n}\n@group(0) @binding(1) \nvar<uniform> unnamed: OmwFragmentUniforms;\n'
    + '@fragment \nfn main() -> FragmentOutput {\nlet _e1 = unnamed.viewmodelShade;\nlet _e2 = unnamed.pbrEnvHorizon;\nreturn FragmentOutput(vec4<f32>(_e2, _e1));\n}\n';
  const c = g.genModule(src, 'frag');
  assert.ok(c.wgsl.includes('let _e1 = gen_frame2.viewmodelShade;'));
  assert.match(g.genReflect('stage fragment\nentry main\n', c.uses, c.wgsl), /^uniform 0 1 44 float 0 viewmodelShade$/m);
});

test('what the pass does not know is refused, never guessed', here, async () => {
  const g = await load();
  const no = (src: string, stage: string, re: RegExp, unsupported: boolean) => {
    assert.throws(() => g.genModule(src, stage), (e: Any) => re.test(e.message) && (e instanceof g.Unsupported) === unsupported, String(re));
  };
  no(FRAG.replace('emissiveMult: f32,', 'emissiveMult: f32,\nnewThing: f32,'), 'frag', /nobody placed: newThing/, false);
  no(FRAG.replace('emissiveMult: f32,', 'emissiveMult: i32,'), 'frag', /emissiveMult is i32/, false);
  no(FRAG.replace('unnamed_2.LightBuffer[_e1][2]', 'unnamed_2.LightBuffer[(_e1 + 1i)][2]'), 'frag', /OmwLightUniforms.LightBuffer used/, false);
  no(FRAG.replace('let _e6 = unnamed.emissiveMult;', 'let _e6 = unnamed;'), 'frag', /used as a whole/, false);
  no(FRAG.replace('OmwLightUniforms;', 'OtherUniforms;'), 'frag', /block not known/, false);
  no(FRAG.replace('color = vec4<f32>(_e4, 1f);', 'color = textureSample(lastShader, lastShader_smp, at.xy);'), 'frag', /reads lastShader/, true);
  no(FRAG.replaceAll('diffuseMap', 'envMap'), 'frag', /reads envMap/, true);
  no(VERT.replace('_e2 = unnamed_1.osg_ModelViewMatrix', '_e2 = unnamed_1.osg_ModelViewProjectionMatrix'), 'vert', /ModelViewProjection/, true);
  no(VERT.replace('colorMode: i32,', 'colorMode: i32,\nosg_TextureMatrix0_: mat4x4<f32>,'), 'vert', /moves/, true);
  no(VERT.replace('@location(1) osg_Normal', '@location(7) osg_Normal'), 'vert', /taken/, true);
  // OT3-2593: the same depth in every pass is promised only for a marked position; a bake without the marks is not copied.
  no(VERT.replace('@invariant @builtin', '@builtin'), 'vert', /not marked @invariant/, false);
  const full = Array.from({ length: 14 }, (_, i) => `@location(${i + 1}) m${i}: f32,`).join('\n');
  g.genModule(VERT.replace('@location(1) member: vec4<f32>,', full), 'vert'); // 15 and the number: 16, the limit
  no(VERT.replace('@location(1) member: vec4<f32>,', full + '\n@location(15) m15: f32,'), 'vert', /no place left/, true);
});

test('the sidecar is one today\'s parser reads: blocks, maps and the group\'s number where they are now', here, async () => {
  const g = await load(), { reflectBlocks } = await loadBake();
  const f = g.genModule(FRAG, 'frag'), text: string = g.genReflect(REFLECT, f.uses, f.wgsl), b = reflectBlocks(text);
  assert.deepEqual([...b.keys()].sort(), ['0:0', '0:1', '1:0']);
  assert.equal(b.get('0:0').size, 512);
  assert.equal(b.get('1:0').members.get('matF0'), 64);
  assert.deepEqual(text.split('\n').filter((l) => /^(texture|sampler)/.test(l)), ['texture 1 1 0 2d float diffuseMap', 'texture 2 0 1 2d depth shadowTexture0',
    'sampler 1 2 0 filtering diffuseMap', 'sampler 2 1 1 comparison shadowTexture0']);
  const v = g.genModule(VERT, 'vert');
  assert.match(g.genReflect('omw-wgsl-reflect 1\nstage vertex\nentry main\ninput 0 position osg_Vertex\n', v.uses, v.wgsl), /^input 7 attrib7 gen_g$/m);
});

// `k`: the i-th light, by the shader's own words. Its operators mean the same in JavaScript for numbers this small.
test('the light list is unpacked as gen_types.hpp packs it: two to a word, the lower half first', here, async () => {
  const g = await load(), w: string = g.genModule(FRAG, 'frag').wgsl;
  const body = /fn gen_light\(i: i32\) -> u32 \{\nlet pair = gen_groupLights\[gen_group\]\.pairs\[(.*)\];\nreturn (.*);\n\}/.exec(w);
  assert.ok(body);
  const js = (s: string) => s.replace(/u32\(i\)/g, 'i').replace(/(\w)u\b/g, '$1');
  const get = new Function('pairs', 'i', `const pair = pairs[${js(body[1]!)}] >>> 0; return (${js(body[2]!)}) >>> 0;`) as (p: Uint32Array, i: number) => number;
  const ids = Array.from({ length: 32 }, (_, i) => (i * 37 + 480) % 512), pairs = new Uint32Array(16);
  ids.forEach((id, i) => { pairs[i >> 1]! |= id << (i & 1 ? 16 : 0); });
  ids.forEach((id, i) => assert.equal(get(pairs, i), id, `light ${i}`));
});

// The C++ side's table: { at: 'block name' -> offset, size, bind, maps, input }.
function cppLayout() {
  const dir = tmpDir('omw-genmat-');
  try {
    const exe = join(dir, 't');
    const cc = spawnSync(CXX, ['-std=c++17', '-o', exe, join(WG, 'test', 'gen_material_test.cpp')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const lines = spawnSync(exe, ['layout'], { encoding: 'utf8' }).stdout.trim().split('\n').map((l) => l.split(' '));
    const pick = (k: string) => lines.filter((w) => w[0] === k).map((w) => w.slice(1));
    return { material: pick('material'), blocks: new Map(['frame2', 'groups', 'lights', 'groupLights'].map((k) => [k, pick(k)])),
      size: new Map(pick('size').map((w) => [w[0]!, Number(w[1])])), bind: new Map(pick('bind').map((w) => [w[0]!, [Number(w[1]), Number(w[2])]])), maps: pick('map'), input: Number(pick('input')[0]![0]) };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
test('the shaders\' tables are the C++ side\'s: members, sizes, bindings', cxx, async () => {
  const g = await load(), c = cppLayout();
  const words: Record<string, string> = { '4 float': 'vec4', '3 float': 'vec3', '2 float': 'vec2', '1 float': 'float', '1 int': 'int' };
  const mat = g.layout(g.MATERIAL), f2 = g.layout(g.FRAME2);
  assert.deepEqual(mat.places.map((p: Any) => [p.offset, p.type, p.name].join(' ')), c.material.map((w) => [w[0], words[`${w[1]} ${w[2]}`], w[3]].join(' ')));
  assert.equal(mat.size, c.size.get('material'));
  assert.deepEqual(f2.places.map((p: Any) => `${p.offset} ${p.name}`), c.blocks.get('frame2')!.map((w) => w.join(' ')));
  assert.equal(f2.size, c.size.get('frame2'));
  for (const [k, v] of Object.entries(g.BINDING)) assert.deepEqual(v, c.bind.get(k), k);
  for (const [group, tex, smp, name] of c.maps) assert.deepEqual([...g.mapPlace(name), Number(smp)], [Number(group), Number(tex), Number(tex) + 1], name);
  assert.equal(c.maps.length, g.MATERIAL_MAPS.length + g.PASS_MAPS.length);
  assert.equal(c.input, g.GROUP_INPUT);
});

// Where naga puts the members: the struct offsets and array strides of the SPIR-V it writes.
function spirvLayout(file: string) {
  const b = readFileSync(file), at = (i: number) => b.readUInt32LE(i * 4), names = new Map<number, string>();
  const offsets = new Map<number, Map<number, number>>(), member = new Map<string, string>(), stride = new Map<number, number>(), element = new Map<number, number>();
  const text = (i: number, end: number) => { const s = b.subarray(i * 4, end * 4); return s.subarray(0, s.indexOf(0)).toString(); };
  for (let i = 5; i < b.length / 4;) {
    const n = at(i) >>> 16, op = at(i) & 0xffff;
    assert.ok(n > 0);
    if (op === 5) names.set(at(i + 1), text(i + 2, i + n));
    else if (op === 6) member.set(`${at(i + 1)}:${at(i + 2)}`, text(i + 3, i + n));
    else if (op === 72 && at(i + 3) === 35) (offsets.get(at(i + 1)) ?? offsets.set(at(i + 1), new Map()).get(at(i + 1))!).set(at(i + 2), at(i + 4));
    else if (op === 71 && at(i + 2) === 6) stride.set(at(i + 1), at(i + 3));
    else if (op === 28 || op === 29) element.set(at(i + 1), at(i + 2));
    i += n;
  }
  const structs = new Map<string, Map<string, number>>(), strides = new Map<string, number>();
  for (const [id, o] of offsets) structs.set(names.get(id) ?? '', new Map([...o].map(([m, off]) => [member.get(`${id}:${m}`) ?? String(m), off])));
  for (const [id, s] of stride) strides.set(names.get(element.get(id)!) ?? '', s);
  return { structs, strides };
}
async function nagaChecks(copies: Iterable<[string, string]>) {
  const { findTools } = await loadBake(), { naga } = findTools(), g = await load();
  if (!naga) return null;
  const c = haveCxx ? cppLayout() : null, dir = tmpDir('omw-genmat-');
  const seen = new Set<string>();
  try {
    for (const [id, wgsl] of copies) {
      const p = join(dir, 'm.wgsl'), spv = join(dir, 'm.spv');
      writeFileSync(p, wgsl);
      const r = spawnSync(naga, ['-g', p, spv], { encoding: 'utf8' });
      assert.equal(r.status, 0, `${id}: naga refuses it: ${r.stderr.slice(0, 1500)}`);
      const l = spirvLayout(spv);
      const expect = (st: string, want: [string, number][]) => {
        const got = l.structs.get(st);
        if (!got) return;
        seen.add(st);
        for (const [m, off] of want) assert.equal(got.get(m), off, `${id}: ${st}.${m}`);
        assert.equal(got.size, want.length, `${id}: ${st}`);
      };
      const places = (m: Any): [string, number][] => g.layout(m).places.map((x: Any, i: number) => [m[i][0], x.offset]);
      expect('GenMaterial', places(g.MATERIAL));
      expect('GenFrame2', places(g.FRAME2));
      if (!c) continue;
      const o = (k: string, m: string) => Number(c.blocks.get(k)!.find((w) => w[1] === m)![0]);
      expect('GenGroup', [['osg_ModelViewMatrix', o('groups', 'modelView')], ['osg_NormalMatrix', o('groups', 'normal')]]);
      expect('GenLight', [['column', o('lights', 'position')], ...['id', 'flags', 'shadowSlot', 'steady'].map((m): [string, number] => [m, o('lights', m)])]);
      expect('GenGroupLights', [['count', o('groupLights', 'count')], ['pairs', o('groupLights', 'packed')]]);
      for (const [st, k] of [['GenGroup', 'groups'], ['GenLight', 'lights'], ['GenGroupLights', 'groupLights']] as const)
        if (l.structs.has(st)) assert.equal(l.strides.get(st), c.size.get(k), `${id}: stride of ${st}`);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
  return seen;
}
test('naga accepts the copies and puts every value where the C++ side writes it', here, async (t) => {
  const g = await load();
  const seen = await nagaChecks([['fixture.vert', g.genModule(VERT, 'vert').wgsl], ['fixture.frag', g.genModule(FRAG, 'frag').wgsl]]);
  if (!seen) return t.skip('naga is not here (fetch-shader-tools.sh)');
  assert.equal(seen.size, haveCxx ? 5 : 2, [...seen].join(' ')); // each struct was really looked at
});

test('every baked module a solid static uses has its copy', baked, async (t) => {
  const g = await load(), { checkPrograms } = await loadBake();
  const read = (f: string) => readFileSync(join(OUT, f), 'utf8');
  const r = g.genAll(JSON.parse(readFileSync(CORPUS, 'utf8')), read); // throws for a member or a shape it does not know
  // Dark, glow, environment and bump maps and textures that move stay on the old path; nothing else may.
  for (const why of r.left.keys()) assert.match(why, /^(reads (dark|glow|env|bump)Map|a texture that moves)$/);
  assert.ok(r.programs.length >= 50, `${r.programs.length} programs`);
  let same = 0;
  for (const [id, m] of r.modules) if (g.restored(m.wgsl, read(`${id}.wgsl`)) === fns(read(`${id}.wgsl`))) ++same;
  assert.equal(same, r.modules.size, 'functions byte for byte');
  const byHash = new Map<string, string>([...r.modules].map(([id, m]: Any) => [id.split('.')[0], m.wgsl]));
  assert.deepEqual(checkPrograms(r.programs, (h: string) => byHash.get(h)).slice(0, 3), [], 'both stages hand over the same');
  const seen = await nagaChecks([...r.modules].map(([id, m]: Any) => [id, m.wgsl]));
  if (seen) assert.equal(seen.size, haveCxx ? 5 : 2, [...seen].join(' '));
  t.diagnostic(`${r.programs.length} programs, ${r.modules.size} modules, ${seen ? 'all accepted by naga' : 'naga is not here'}`);
});

// ---- step 1 in the engine: the file of copies, the layouts, the calls to the card ------------------------------------------
const FLAGS = ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-fsanitize=address,undefined', '-fno-sanitize-recover=all'];
const compile = (src: string, exe: string, more: string[] = []) => {
  const r = spawnSync(CXX, [...FLAGS, ...more, '-o', exe, join(WG, 'test', src)], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr.slice(0, 3000));
};

test('the file of copies is read back by the engine, and every module fits the fixed bind group layouts', haveCxx ? baked : cxx, async (t) => {
  const g = await load(), dir = tmpDir('omw-genpack-');
  try {
    const r = g.genAll(JSON.parse(readFileSync(CORPUS, 'utf8')), (f: string) => readFileSync(join(OUT, f), 'utf8'));
    const file = join(dir, 'gen-wgsl.txt'), exe = join(dir, 'pack');
    writeFileSync(file, g.packText(r, 'astamp'));
    compile('gen_pack_test.cpp', exe);
    const run = (stamp: string) => spawnSync(exe, ['pack', file, stamp], { encoding: 'utf8', timeout: 60_000 });
    const good = run('astamp');
    assert.equal(good.status, 0, `${good.stdout.slice(0, 1500)}${good.stderr.slice(0, 1500)}`);
    assert.match(good.stdout, new RegExp(`^${r.programs.length} programs, ${r.modules.size} modules, .* 0 do not fit$`, 'm'));
    assert.notEqual(run('another').status, 0, 'the copies of another build are refused');
    t.diagnostic(good.stdout.trim());
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// webgpu.h comes with the toolchain's emdawnwebgpu port and is not in the repository.
const HEADER = process.env['OMW_WEBGPU_INCLUDE'] ?? '';
test('the device side against a played card (gen_gpu_mock.cpp)', !haveCxx ? cxx : existsSync(join(HEADER, 'webgpu', 'webgpu.h')) && HEADER ? {} : { skip: 'no webgpu.h here (OMW_WEBGPU_INCLUDE)' }, () => {
  const dir = tmpDir('omw-gengpu-');
  try {
    compile('gen_gpu_mock.cpp', join(dir, 'gpu'), ['-I', HEADER]);
    const r = spawnSync(join(dir, 'gpu'), { encoding: 'utf8', timeout: 60_000 });
    assert.equal(r.status, 0, `${r.stdout.slice(0, 1500)}${r.stderr.slice(0, 2500)}`);
    assert.match(r.stdout, /^\d+ checks, 0 failed$/m);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('nobody downloads the file without the switch, and a failure to make it stops no release', here, () => {
  const src = (f: string) => readFileSync(join(WG, ...f.split('/')), 'utf8');
  const page = join(WG, '..', '..', 'play', 'index.html');
  if (existsSync(page)) assert.ok(!readFileSync(page, 'utf8').includes('gen-wgsl.txt'), 'the page itself does not know it');
  const fetches = src('gen/gen_pack_fetch.cpp');
  assert.match(fetches, /Surface::Ground \? "gen-wgsl\.txt\.ground\?" : surface == Surface::CutOut \? "gen-wgsl\.txt\.cutout\?" : "gen-wgsl\.txt\?";/);
  assert.match(fetches, /file \+ stamp|\(file\) \+ stamp/, 'by the stamp of its bake');
  const calls = ['gen/gen_gpu.cpp', 'osg/gen_state_osg.cpp', 'osg/osg_wgpu_bridge.cpp', 'wgpu_scene.cpp'].filter((f) => /\bfetchPack\(/.test(src(f)));
  assert.deepEqual(calls, [], 'only gen_glue.cpp, behind ?wgen=1');
  const build = join(WG, '..', '..', 'deploy', 'build-prod.sh');
  if (!existsSync(build)) return;
  const sh = readFileSync(build, 'utf8'), bake = sh.indexOf('wgsl-bake.mjs"'), gen = sh.indexOf('gen/gen-wgsl.mjs" --pack'), image = sh.indexOf('docker build');
  assert.ok(bake > 0 && gen > bake && image > gen, 'after the bake it copies from, before the image');
  assert.match(sh.slice(gen, gen + 160), /\\\n\s+\|\| echo "WARN/);
});
