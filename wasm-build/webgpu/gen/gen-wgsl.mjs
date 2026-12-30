#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// The WebGPU engine rebuild, part material, step 1 (docs/webgpu-engine/material.md): a second copy of each baked
// `objects` module that solid statics use, for the new path. The copy computes what the original computes; only
// WHERE a value comes from changes:
//
//   today                                          the new path
//   OmwFrameUniforms        group 0, binding 4     group 0, binding 0 (the same 512 bytes)
//   material block: weather, hour, place           group 0, binding 1: GpuFrameBlock2
//   OmwDrawUniforms         one slice a draw       group 0, binding 2: GpuGroupMatrices[], by the group's number
//   OmwLightUniforms        one slice a light list group 0, binding 3: GpuLight[]; binding 4: GpuGroupLights[]
//   material block: the material's own             group 1, binding 0: GpuMaterial (gen_material.hpp)
//   the material's textures group 1                group 1, bindings 1 + 2n (texture) and 2 + 2n (sampler), fixed
//   shadow maps, sky        group 1                group 2, bindings 2n and 2n + 1, fixed
//
// It works on the finished WGSL (after naga), as text, because then "nothing else changed" can be shown and not
// argued: restored() puts the old names back, and every function must come out byte for byte as it was. That is
// checked for each module each time, not only in the test. Anything not known here is an error, never a guess:
// a new member of the material block has to be given a place in MATERIAL or FRAME2 by somebody.
//
//   node wasm-build/webgpu/gen/gen-wgsl.mjs --pack play/gen-wgsl.txt      after wgsl-bake.mjs, from its output: the file a
//                                                                        release ships, and its .br beside it. The ground's
//                                                                        copies (OT3-2602) go to <file>.ground: only a page
//                                                                        with ?wgenground=1 fetches them. Those of cut-outs
//                                                                        (OT3-2589) go to <file>.cutout, for ?wgencut=1
//   ... [--in <baked wgsl folder>] [--corpus <corpus.host.json>] [--out <folder for the single modules>]

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants as Z } from 'node:zlib';
import { findTools, inParallel, runTool } from '../wgsl-bake.mjs';
import { MAX_INTER_STAGE_VARIABLES } from '../wgsl-prep.mjs';
import { takesCutout } from './gen-cutout.mjs';
import { GROUND_BASE, GROUND_MAPS, GROUND_MORE, groundPrograms } from './gen-ground.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));

// ---- the contract (gen_types.hpp BindGroup, gen_material.hpp; the test compares them) ---------------------------
export const BINDING = { frame: [0, 0], frame2: [0, 1], groups: [0, 2], lights: [0, 3], groupLights: [0, 4], material: [1, 0] };
export const GROUP_INPUT = 7; // vertex input: the group's number. Free in every objects module (checked)
export const GROUP_VARYING = 15; // and on its way to the fragment stage

// GpuFrameBlock2: members of today's material block that are not the material's.
export const FRAME2 = [
  ['aerialHaze', 'vec4<f32>'], ['pbrState', 'vec4<f32>'], ['pbrEnvSky', 'vec3<f32>'], ['viewmodelShade', 'f32'], ['pbrEnvHorizon', 'vec3<f32>'],
  ['pbrEnvGround', 'vec3<f32>'], ['viewmodelDepth', 'vec2<f32>'], ['webDayCap', 'f32'], ['sunDirectness', 'f32'],
];
// GpuMaterial, in its order. The names are naga's (it ends a name in a digit with '_').
export const MATERIAL = [
  ['osg_FrontMaterial_emission', 'vec4<f32>'], ['osg_FrontMaterial_ambient', 'vec4<f32>'],
  ['osg_FrontMaterial_diffuse', 'vec4<f32>'], ['osg_FrontMaterial_specular', 'vec4<f32>'],
  ['matF0_', 'vec4<f32>'], ['matParams', 'vec4<f32>'],
  ['osg_FrontMaterial_shininess', 'f32'], ['alphaRef', 'f32'], ['distortionStrength', 'f32'], ['emissiveMult', 'f32'],
  ['specStrength', 'f32'], ['skinAmount', 'f32'], ['selfGrain', 'f32'], ['colorMode', 'i32'],
  ['windowGlow', 'vec3<f32>'], // the lamp behind a pane (OT3-1245): 0 in every shape taken here, a lit pane is drawn by the old path
  ['whiteWater', 'f32'], // falling water (OT3-1264); 0 where nobody sets it, and always on the ground
  ['ghostLook', 'vec2<f32>'],
  ['flameBreath', 'f32'], // a flame that moves with its lamp (OT3-1240): only on particles, which the old path draws; 0 here
];
export const MATERIAL_MAPS = ['diffuseMap', 'normalMap', 'detailMap', 'decalMap', 'emissiveMap', 'specularMap'];
export const PASS_MAPS = ['shadowTexture0', 'shadowTexture1', 'sky'];

// This module stays on the old path. Not a fault: the group it belongs to answers Never.
export class Unsupported extends Error {}

const FRAME2_TYPE = new Map(FRAME2);
// What a module draws decides what its block and its maps are: a solid surface, a cut-out, or the ground (gen_ground.hpp Surface).
const SURFACES = { solid: { members: MATERIAL, maps: MATERIAL_MAPS }, cutout: { members: MATERIAL, maps: MATERIAL_MAPS }, ground: { members: [...MATERIAL, ...GROUND_MORE], maps: GROUND_MAPS } };
for (const s of Object.values(SURFACES)) s.types = new Map(s.members);
const plain = (name) => name.replace(/_$/, '');
const struct = (name, members) => `struct ${name} {\n${members.map(([m, t]) => `${m}: ${t},\n`).join('')}}\n`;

const DECLS = {
  frame2: { type: struct('GenFrame2', FRAME2), decl: 'var<uniform> gen_frame2: GenFrame2;' },
  groups: {
    type: struct('GenGroup', [['osg_ModelViewMatrix', 'mat4x4<f32>'], ['osg_NormalMatrix', 'mat3x3<f32>']]),
    decl: 'var<storage, read> gen_groups: array<GenGroup>;',
  },
  lights: {
    type: struct('GenLight', [['column', 'mat4x4<f32>'], ['id', 'u32'], ['flags', 'u32'], ['shadowSlot', 'i32'], ['steady', 'f32']]),
    decl: 'var<storage, read> gen_lights: array<GenLight>;',
  },
  groupLights: { type: struct('GenGroupLights', [['count', 'u32'], ['pairs', 'array<u32, 16>']]), decl: 'var<storage, read> gen_groupLights: array<GenGroupLights>;' },
  material: { type: (surface) => struct('GenMaterial', SURFACES[surface].members), decl: 'var<uniform> gen_material: GenMaterial;' },
};
// The i-th light of the group: its place in the frame's lights, two to a word, the lower half first.
const LIGHT_FN = 'fn gen_light(i: i32) -> u32 {\nlet pair = gen_groupLights[gen_group].pairs[u32(i) >> 1u];\nreturn (pair >> ((u32(i) & 1u) * 16u)) & 0xffffu;\n}\n';

// The declarations at the head of a module, as naga writes them (compactWgsl), and the functions after them.
function parse(wgsl) {
  if (/\bgen_/.test(wgsl)) throw new Error('already has gen_ names');
  const at = wgsl.search(/^(?:fn |@(?:vertex|fragment))/m);
  if (at < 0) throw new Error('no function');
  const items = [];
  let rest = wgsl.slice(0, at);
  while (rest) {
    let m;
    if ((m = /^struct (\w+) \{\n([\s\S]*?)\n\}\n/.exec(rest))) items.push({ kind: 'struct', name: m[1], text: m[0], members: m[2].split('\n').map((l) => {
      const x = /^((?:@[^ ]+(?:\([^)]*\))? )*)(\w+): (.+),$/.exec(l);
      if (!x) throw new Error(`struct ${m[1]}: member not understood: ${l}`);
      return [x[2], x[3]];
    }) });
    else if ((m = /^@group\((\d+)\) @binding\((\d+)\) ?\nvar(?:<([^>]+)>)? (\w+): ([^;]+);\n/.exec(rest))) items.push({ kind: 'binding', text: m[0], space: m[3], name: m[4], type: m[5] });
    else if ((m = /^(?:var<private> |const |diagnostic\(|enable )[^;]*;\n/.exec(rest))) items.push({ kind: 'other', text: m[0] });
    else throw new Error(`declaration not understood: ${rest.slice(0, 80)}`);
    rest = rest.slice(m[0].length);
  }
  const fns = wgsl.slice(at);
  if (/^(?:struct|var|const|@group|override|alias)\b/m.test(fns.replace(/^(?:var|const) \w+(?:: [^;=]+)?(?: = [^;]+)?;$/gm, ''))) throw new Error('a declaration after the first function');
  return { items, fns };
}

function blocksOf(items) {
  const structs = new Map(items.filter((i) => i.kind === 'struct').map((i) => [i.name, i])), of = {};
  for (const b of items) {
    if (b.kind !== 'binding' || b.space === undefined) continue;
    const key = { OmwFrameUniforms: 'frame', OmwDrawUniforms: 'draw', OmwLightUniforms: 'light', OmwVertexUniforms: 'own', OmwFragmentUniforms: 'own' }[b.type];
    if (!key || b.space !== 'uniform') throw new Error(`block not known: ${b.type}`);
    of[key] = { name: b.name, struct: structs.get(b.type) };
  }
  return of;
}

// { wgsl, uses } of the copy; `uses`: what of BINDING it reads. Throws Unsupported or, for a fault, Error.
export function genModule(source, stage, surface = 'solid') {
  const types = SURFACES[surface].types, ground = surface === 'ground';
  if (/^enable /m.test(source)) throw new Unsupported('needs an optional feature');
  const { items, fns } = parse(source), blocks = blocksOf(items);
  // Its maps first: which it reads, and whether each has a place.
  const read = (name) => new RegExp(`(?<![\\w.])${name}\\b`).test(fns);
  const maps = new Map();
  for (const i of items) {
    if (i.kind !== 'binding' || i.space !== undefined || !read(i.name)) continue; // never read: it would only want a binding
    const smp = i.name.endsWith('_smp'), name = plain(i.name.replace(/_?smp$/, '')), p = mapPlace(name, surface);
    if (!p) throw new Unsupported(`reads ${name}`);
    maps.set(i, `@group(${p[0]}) @binding(${p[1] + (smp ? 1 : 0)})`);
  }
  const members = new Map(blocks.own ? blocks.own.struct.members : []);
  if (!ground && [...members.keys()].some((m) => /^osg_TextureMatrix\d/.test(m))) throw new Unsupported('a texture that moves');
  for (const [m, t] of members) {
    const want = FRAME2_TYPE.get(m) ?? types.get(m);
    if (!want) throw new Error(`the material block has a member nobody placed: ${m}: ${t}`);
    if (want !== t) throw new Error(`${m} is ${t}, not ${want}`);
  }
  const uses = new Set();
  let body = fns;
  const each = (block, fn) => {
    if (!block) return;
    body = body.replace(new RegExp(`(?<![\\w.])${block.name}\\b(?:\\.(\\w+))?`, 'g'), (all, m) => {
      if (!m) throw new Error(`${block.struct.name} used as a whole`);
      return fn(m);
    });
  };
  each(blocks.own, (m) => {
    const to = FRAME2_TYPE.has(m) ? 'frame2' : 'material';
    if (ground && to === 'material' && !GROUND_BASE.includes(plain(m)) && !GROUND_MORE.some(([x]) => x === m)) throw new Error(`the ground reads ${m}, which nobody fills`);
    uses.add(to);
    return `gen_${to}.${m}`;
  });
  each(blocks.draw, (m) => {
    if (m !== 'osg_ModelViewMatrix' && m !== 'osg_NormalMatrix') throw new Unsupported(`reads ${m}`);
    uses.add('groups');
    return `gen_groups[gen_group].${m}`;
  });
  // A count and an index are whole tokens of naga's: LightBuffer[<name>], never an expression.
  if (blocks.light) {
    const v = blocks.light.name;
    body = body.replace(new RegExp(`(?<![\\w.])${v}\\.LightBuffer\\[(\\w+)\\]`, 'g'), (_, i) => { uses.add('lights').add('groupLights'); return `gen_lights[gen_light(${i})].column`; });
    body = body.replace(new RegExp(`(?<![\\w.])${v}\\.PointLightCount\\b`, 'g'), () => { uses.add('groupLights'); return 'i32(gen_groupLights[gen_group].count)'; });
    each(blocks.light, (m) => { throw new Error(`OmwLightUniforms.${m} used in a way not known`); });
  }
  if (blocks.frame && new RegExp(`(?<![\\w.])${blocks.frame.name}\\.`).test(body)) uses.add('frame');

  // The entry point: the group's number in, and on to the fragment stage.
  const once = (re, to, what) => {
    let n = 0;
    body = body.replace(re, (...a) => { ++n; return to(...a); });
    if (n !== 1) throw new Error(`${what}: ${n} times, not once`);
  };
  let out = null;
  const flat = `@location(${GROUP_VARYING}) @interpolate(flat) gen_g: u32`, param = stage === 'vert' ? `@location(${GROUP_INPUT}) gen_g: u32` : flat;
  once(/(@(?:vertex|fragment) ?\nfn main\()([^{]*)(\) -> (\w+) \{\n)/, (_, a, params, c, ret) => {
    const taken = [...params.matchAll(/@location\((\d+)\)/g)].map((m) => Number(m[1]));
    if (taken.includes(stage === 'vert' ? GROUP_INPUT : GROUP_VARYING)) throw new Unsupported('the place of the group number is taken');
    out = ret;
    // front_facing, sample_index and sample_mask take a place too (WebGPU, "validating inter-stage interfaces").
    if (stage === 'frag' && taken.length + 1 + (params.match(/@builtin\((?:front_facing|sample_index|sample_mask)\)/g) || []).length > MAX_INTER_STAGE_VARIABLES)
      throw new Unsupported('no place left between the stages');
    return `${a}${params}, ${param}${c}gen_group = gen_g;\n`;
  }, 'entry point');
  let head = '';
  for (const i of items) {
    if (i.kind === 'struct') {
      if (i === blocks.own?.struct || i === blocks.draw?.struct || i === blocks.light?.struct) continue;
      if (stage === 'vert' && i.name === out) {
        const places = (i.text.match(/@location\(\d+\)/g) || []).map((x) => Number(/\d+/.exec(x)[0]));
        if (places.includes(GROUP_VARYING) || places.length + 1 > MAX_INTER_STAGE_VARIABLES) throw new Unsupported('no place left between the stages');
        head += i.text.replace(/\n\}\n$/, `\n${flat},\n}\n`);
      } else head += i.text;
    } else if (i.kind === 'other') head += i.text;
    else if (i.space !== undefined) { if (i.type === 'OmwFrameUniforms') head += i.text.replace(/^@group\(\d+\) @binding\(\d+\)/, at('frame')); }
    else if (maps.has(i)) head += i.text.replace(/^@group\(\d+\) @binding\(\d+\)/, maps.get(i));
  }
  // The depth pass, the main pass and layers drawn where the depth is equal rely on it (OT3-2593). A copy without the mark
  // would be right on some cards only, so a bake from before the mark is a fault and not a program to leave out.
  if (stage === 'vert' && items.find((i) => i.kind === 'struct' && i.name === out)?.text.split('\n@invariant @builtin(position) ').length !== 2)
    throw new Error('the position is not marked @invariant once (a bake from before OT3-2593?)');
  if (stage === 'vert') once(new RegExp(`return ${out}\\(([^;]*)\\);`), (_, args) => `return ${out}(${args}, gen_g);`, 'the vertex stage\'s return');
  // The new declarations go behind the directives, which must stay first.
  const directives = /^(?:(?:diagnostic|enable)\b[^;]*;\n)*/.exec(head)[0];
  let decls = '';
  for (const k of ['frame2', 'groups', 'lights', 'groupLights', 'material']) if (uses.has(k)) decls += `${typeof DECLS[k].type === 'string' ? DECLS[k].type : DECLS[k].type(surface)}${at(k)} \n${DECLS[k].decl}\n`;
  decls += 'var<private> gen_group: u32;\n';
  if (uses.has('lights')) decls += LIGHT_FN;
  const wgsl = directives + decls + head.slice(directives.length) + body;
  if (restored(wgsl, source) !== fns) throw new Error('a function changed');
  return { wgsl, uses };
}
const at = (k) => `@group(${BINDING[k][0]}) @binding(${BINDING[k][1]})`;
// [group, binding of the texture]; its sampler is the next one. null: no place for it here.
export function mapPlace(name, surface = 'solid') {
  const m = SURFACES[surface].maps.indexOf(name), p = PASS_MAPS.indexOf(name);
  return m >= 0 ? [1, 1 + 2 * m] : p >= 0 ? [2, 2 * p] : null;
}

// The functions of a copy with today's names put back. Equal to the source's functions: no expression changed.
export function restored(copy, source) {
  const b = blocksOf(parse(source).items), name = (k) => b[k]?.name ?? '?';
  let t = copy.replace(LIGHT_FN, '');
  t = t.slice(t.search(/^(?:fn |@(?:vertex|fragment))/m));
  return t.replace(/, @location\(\d+\)(?: @interpolate\(flat\))? gen_g: u32\)/, ')').replace('gen_group = gen_g;\n', '').replace(/, gen_g\);/, ');')
    .replace(/gen_lights\[gen_light\((\w+)\)\]\.column/g, `${name('light')}.LightBuffer[$1]`)
    .replaceAll('i32(gen_groupLights[gen_group].count)', `${name('light')}.PointLightCount`)
    .replaceAll('gen_groups[gen_group].', `${name('draw')}.`)
    .replaceAll('gen_frame2.', `${name('own')}.`).replaceAll('gen_material.', `${name('own')}.`);
}

// The copy's `.reflect` sidecar, in today's format (scene_logic.hpp parseReflection reads it). Its storage buffers are
// the contract's and always the same, so they are named in comments only.
const WORD = { f32: 'float', i32: 'int', 'vec2<f32>': 'vec2', 'vec3<f32>': 'vec3', 'vec4<f32>': 'vec4', 'mat4x4<f32>': 'mat4' };
const SIZE = { f32: [4, 4], i32: [4, 4], 'vec2<f32>': [8, 8], 'vec3<f32>': [16, 12], 'vec4<f32>': [16, 16], 'mat4x4<f32>': [16, 64] };
export function layout(members) { // WGSL's rules for a uniform block of these types
  let off = 0;
  const places = members.map(([name, type]) => {
    const [a, s] = SIZE[type];
    const o = Math.ceil(off / a) * a;
    off = o + s;
    return { name: plain(name), type: WORD[type], offset: o };
  });
  return { size: Math.ceil(off / 16) * 16, places };
}
export function genReflect(reflect, uses, wgsl, surface = 'solid') {
  const out = [], tail = [];
  const block = (k, members) => {
    const l = layout(members), [g, b] = BINDING[k];
    out.push(`block ${g} ${b} ${l.size}`, ...l.places.map((p) => `uniform ${g} ${b} ${p.offset} ${p.type} 0 ${p.name}`));
  };
  const has = (g, b) => wgsl.includes(`@group(${g}) @binding(${b})`);
  for (const line of reflect.split('\n')) {
    const w = line.split(' ');
    if (w[0] === 'block' || w[0] === 'uniform') { if (w[1] === '0' && w[2] === '4') out.push([w[0], ...BINDING.frame, ...w.slice(3)].join(' ')); }
    else if (w[0] === 'texture' || w[0] === 'sampler') {
      const p = mapPlace(w.at(-1), surface), b = p && p[1] + (w[0] === 'sampler' ? 1 : 0);
      if (p && has(p[0], b)) tail.push([w[0], p[0], b, ...w.slice(3)].join(' '));
    } else if (w[0] === 'input') tail.push(line);
    else if (line) out.push(line);
  }
  if (/^stage vertex$/m.test(reflect)) tail.push(`input ${GROUP_INPUT} attrib${GROUP_INPUT} gen_g`);
  if (uses.has('frame2')) block('frame2', FRAME2);
  if (uses.has('material')) block('material', SURFACES[surface].members);
  for (const k of ['groups', 'lights', 'groupLights']) if (uses.has(k)) tail.push(`# storage ${BINDING[k].join(' ')} ${k}`);
  return [...out, ...tail].join('\n') + '\n';
}

// The programs of the corpus that a solid static may be drawn with: opaque, no alpha test, nothing that blends, moves or is
// seen through. Maps are not judged here: genModule says which it cannot place. `takes`: which alpha tests, by its defines.
export function solidPrograms(corpus, takes = (d) => d.get('alphaFunc') === '519') {
  const byHash = new Map(corpus.sources.map((s) => [s.hash, s]));
  return corpus.programs.filter(([, f]) => {
    const s = byHash.get(f);
    if (s?.template !== 'compatibility/objects.frag' || s.labels.every((l) => /preview|distortion/.test(l))) return false;
    const d = new Map(s.key.split('|').slice(1).map((x) => { const i = x.indexOf('='); return [x.slice(0, i), x.slice(i + 1)]; }));
    if (d.has('simpleLighting') || d.has('textureMatrixUniforms')) return false;
    if ((d.get('normalMap') === '1' || d.get('specularMap') === '1') && d.get('reconstructNormalZ') !== '1') return false;
    return takes(d) && ['additiveBlending', 'particle', 'softParticles', 'parallax'].every((k) => d.get(k) === '0');
  });
}

// Every program of a baked folder that draws such a surface: { modules: Map('hash.stage' -> { wgsl, reflect }), programs, left: Map(reason -> n) }.
export function genAll(corpus, read, surface = 'solid') {
  const modules = new Map(), refused = new Map(), left = new Map(), programs = [];
  const make = (hash, stage) => {
    const id = `${hash}.${stage}`;
    if (!modules.has(id) && !refused.has(id)) {
      try {
        const r = genModule(read(`${id}.wgsl`), stage, surface);
        modules.set(id, { wgsl: r.wgsl, uses: r.uses, reflect: genReflect(read(`${id}.wgsl.reflect`), r.uses, r.wgsl, surface) });
      } catch (e) {
        if (!(e instanceof Unsupported)) throw new Error(`${id}: ${e.message}`);
        refused.set(id, e.message);
      }
    }
    return refused.get(id);
  };
  const kept = new Set();
  for (const [v, f] of surface === 'ground' ? groundPrograms(corpus) : surface === 'cutout' ? solidPrograms(corpus, takesCutout) : solidPrograms(corpus)) {
    const why = make(v, 'vert') ?? make(f, 'frag');
    if (why) left.set(why, (left.get(why) ?? 0) + 1);
    else { programs.push([v, f]); kept.add(`${v}.vert`).add(`${f}.frag`); }
  }
  for (const id of modules.keys()) if (!kept.has(id)) modules.delete(id); // its other half stays on the old path
  return { modules, programs, left };
}

/** All of it as the one file the page fetches when the new path is on (read by ShaderPack, gen_pack.hpp). `stamp`: content.hash of the bake. */
export function packText(r, stamp) {
  if (!/^\S+$/.test(stamp)) throw new Error('no content.hash beside the baked modules');
  const size = (t) => Buffer.byteLength(t, 'utf8');
  let out = `omw-gen-wgsl 1 ${stamp} ${r.programs.length} ${r.modules.size}\n`;
  for (const [v, f] of r.programs) out += `p ${v} ${f}\n`;
  for (const id of [...r.modules.keys()].sort()) {
    const m = r.modules.get(id);
    out += `m ${id.replace('.', ' ')} ${size(m.wgsl)} ${size(m.reflect)}\n${m.wgsl}${m.reflect}\n`;
  }
  return out;
}

async function main(argv) {
  const arg = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
  const dir = arg('--in') ?? join(HERE, '..', 'wgsl', 'out'), corpus = arg('--corpus') ?? join(HERE, '..', 'wgsl', 'corpus.host.json');
  const pack = arg('--pack'), keep = arg('--out');
  if (!pack && !keep) { console.error('usage: gen-wgsl.mjs [--pack <file>] [--out <folder>] [--in <baked wgsl folder>] [--corpus <corpus.host.json>]'); return 2; }
  if (pack) for (const f of [pack, `${pack}.ground`, `${pack}.cutout`]) for (const x of [f, `${f}.br`]) rmSync(x, { force: true }); // a failure must not leave the file of another build
  const out = keep ?? mkdtempSync(join(tmpdir(), 'gen-wgsl-'));
  try { return await write(dir, corpus, out, pack); } finally { if (!keep) rmSync(out, { recursive: true, force: true }); }
}
async function write(dir, corpus, out, pack) {
  const programs = JSON.parse(readFileSync(corpus, 'utf8')), read = (f) => readFileSync(join(dir, f), 'utf8');
  const bad = await writeOne(genAll(programs, read), dir, out, 'gen-programs.txt', pack);
  // The ground and the cut-outs have a file and a switch of their own each: what goes wrong with one takes nothing from the others.
  for (const [surface, what, flag] of [['ground', 'the ground', 'wgenground'], ['cutout', 'cut-outs', 'wgencut']]) try {
    console.log(`${what}:`);
    const r = genAll(programs, read, surface);
    if (!r.programs.length) throw new Error(`no program of ${what} in this bake`);
    if (await writeOne(r, dir, out, `gen-programs-${surface}.txt`)) throw new Error('naga refused a copy');
    if (pack) writePack(r, dir, `${pack}.${surface}`);
  } catch (e) { console.error(`WARN: no shader copies of ${what}, ?${flag}=1 will draw nothing new: ${e.message}`); }
  return bad;
}
function writePack(r, dir, pack) {
  const text = Buffer.from(packText(r, readFileSync(join(dir, 'content.hash'), 'utf8').trim()));
  writeFileSync(pack, text);
  // Served precompressed, as every other text beside the page.
  writeFileSync(`${pack}.br`, brotliCompressSync(text, { params: { [Z.BROTLI_PARAM_QUALITY]: 11, [Z.BROTLI_PARAM_LGWIN]: 22, [Z.BROTLI_PARAM_SIZE_HINT]: text.length } }));
}
async function writeOne(r, dir, out, list, pack) {
  mkdirSync(out, { recursive: true });
  let bytes = 0;
  for (const [id, m] of r.modules) {
    writeFileSync(join(out, `${id}.gen.wgsl`), m.wgsl);
    writeFileSync(join(out, `${id}.gen.wgsl.reflect`), m.reflect);
    bytes += m.wgsl.length;
  }
  writeFileSync(join(out, list), r.programs.map((p) => p.join(' ')).join('\n') + '\n');
  if (pack) writePack(r, dir, pack);
  const tools = findTools();
  let bad = 0;
  if (tools.naga) for (const x of await inParallel([...r.modules.keys()], async (id) => [id, await runTool(tools.naga, [join(out, `${id}.gen.wgsl`)])], 4))
    if (x[1].status !== 0 && ++bad <= 5) console.error(`${x[0]}: ${String(x[1].stderr).slice(0, 1200)}`);
  console.log(`${r.programs.length} programs, ${r.modules.size} modules, ${(bytes / 1024).toFixed(0)} KiB; ${tools.naga ? `${bad} refused by naga` : 'naga not here: not validated'}`);
  for (const [why, n] of r.left) console.log(`stays on the old path: ${n} programs: ${why}`);
  return bad ? 1 : 0;
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = await main(process.argv.slice(2));
