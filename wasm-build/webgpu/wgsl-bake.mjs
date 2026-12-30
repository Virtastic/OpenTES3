#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
//
// OT3-247 (WG5): the offline GLSL ES 3.00 -> WGSL bake for the opt-in WebGPU renderer.
//
// Input: a shader corpus in the omw-shaderlog/1 format, either
//   - captured from a real WebGL2 run with ?shaderlog=1 (play/index.html records every source the
//     engine hands to WebGL: scene shaders after ShaderManager's @define/$link/GLES rewrite and
//     OSG's builtin conversion, plus every omwfx pass), saved as wgsl/corpus.json; or
//   - generated on the host by permutations.mjs (the engine's own ShaderManager compiled for the
//     host over the define maps its call sites build with the web settings), wgsl/corpus.host.json,
//     which also lists the programs (vertex + fragment pairs).
// Either way it is the GLSL the browser compiles, so nothing here re-implements the engine's
// template expansion.
//
// Per source: `glslang -E` (resolve #if) -> wgsl-prep.mjs (the WG5 binding layout: loose uniforms
// into one block per stage, combined samplers split, functions taking samplers specialised,
// matrix varyings split, varying locations shared by a program's two stages, vertex input
// locations) -> glslang -V (Vulkan SPIR-V) -> naga (SPIR-V -> WGSL, validating) -> naga again on
// the WGSL (the WGSL front end and validator, the rules the browser's compiler enforces). naga
// runs with --keep-coordinate-space (NAGA_SPV_ARGS): its SPIR-V reader otherwise negates
// gl_Position.y in every vertex entry point (it assumes Vulkan's y-down clip space), but this SPIR-V
// comes from GL GLSL, whose clip space WebGPU shares, so the default would draw every canvas pass
// upside down and undo the bridge's render-texture flip (OT3-921). Then
// every program's stage interface is checked (each fragment input is a vertex output with the
// same location, type and interpolation). Tools: fetch-shader-tools.sh (pinned, sha256-checked)
// into .tools, or GLSLANG= / NAGA=.
//
// Output: <out>/<hash>.<stage>.wgsl, its <hash>.<stage>.wgsl.reflect sidecar (the WG5 <-> WG6
// contract, scene_logic parseReflection) and manifest.json (modules, programs, download cost).
// What the engine ships is wgsl/pack beside it (wgsl-pack.mjs, OT3-1865): the modules in one file, each different
// line once, with fallback.idx and content.hash.
// A vertex module that outputs the water clip distance (passClipDist) also gets
// <hash>.vert.clip.wgsl + .reflect, its hardware clip-distances variant (OT3-250, WG8:
// wgsl-prep.mjs clipDistancesVariant), validated by naga like the base module.
// The run fails (exit 1) and lists
//   - every source that did not translate, with the failing step and the tool's first lines;
//   - every program whose stages do not match;
//   - every scene shader template the corpus never requested and every omwfx pass it never
//     compiled (coverage), unless the template is in NOT_ON_WEB with its reason.
//
// Usage: node wasm-build/webgpu/wgsl-bake.mjs [--corpus F] [--out D] [--coverage-only]
// The default build never runs this and never reads its output (docs/WEBGPU.md "WG5").

import { createHash } from 'node:crypto';
import { execFile, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { brotliCompressSync, constants as zlibConstants } from 'node:zlib';
import { clipDistancesReflect, clipDistancesVariant, declaredVaryings, needsClipFlip, pairLocations, prepareForWgsl, reflectText } from './wgsl-prep.mjs';
import { clearPack, writePack } from './wgsl-pack.mjs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(HERE, '..', '..');
// The shader trees the ENGINE loads: link-openmw.sh preloads fsroot/, so the browser reads
// /resources/shaders and the omwfx techniques from /resources/vfs/shaders, the tracked copies
// under fsroot/resources (OT3-248). openmw/files/shaders is the upstream tree they are copied from;
// the two differ at least by the 'Modified by Virtastic' header lines, and every line a source
// gains or loses moves the '#line' numbers of the expansion, so its hash, so the module lookup:
// a bake from openmw/files missed every scene shader in the world (2026-11-24).
export const SHADER_DIR = join(ROOT, 'fsroot', 'resources', 'shaders');
export const OMWFX_DIR = join(ROOT, 'fsroot', 'resources', 'vfs', 'shaders');
// Where the copies come from (fsroot-shaders.test.ts keeps the two in step, header aside).
export const UPSTREAM_SHADER_DIR = join(ROOT, 'openmw', 'files', 'shaders');
export const UPSTREAM_OMWFX_DIR = join(ROOT, 'openmw', 'files', 'data', 'shaders');
export const DEFAULT_CORPUS = join(HERE, 'wgsl', 'corpus.json');
export const DEFAULT_HOST_CORPUS = join(HERE, 'wgsl', 'corpus.host.json'); // permutations.mjs
export const DEFAULT_OUT = join(HERE, 'wgsl', 'out');
export const DEFAULT_PACK = join(HERE, 'wgsl', 'pack');
export const TOOLS_DIR = join(HERE, '.tools');

// Scene shader templates the web build never requests, so a walk cannot cover them. Anything
// not listed here must show up in the corpus' permutation keys, or the coverage check fails.
export const NOT_ON_WEB = {
  'compatibility/multiview_resolve.vert': 'stereo/VR only: requested at startup (a capture lists its key) but never compiled or drawn, Stereo::getMultiview() is false in the browser',
  'compatibility/multiview_resolve.frag': 'stereo/VR only: requested at startup (a capture lists its key) but never compiled or drawn, Stereo::getMultiview() is false in the browser',
  'compatibility/outline.vert': 'OpenMW-CS selection outline only (apps/opencs)',
  'compatibility/outline.frag': 'OpenMW-CS selection outline only (apps/opencs)',
  'compatibility/bs/default.vert': 'Bethesda Shader properties (Oblivion+ NIFs); retail Morrowind meshes carry none',
  'compatibility/bs/default.frag': 'Bethesda Shader properties (Oblivion+ NIFs); retail Morrowind meshes carry none',
  'compatibility/bs/nolighting.vert': 'Bethesda Shader properties (Oblivion+ NIFs); retail Morrowind meshes carry none',
  'compatibility/bs/nolighting.frag': 'Bethesda Shader properties (Oblivion+ NIFs); retail Morrowind meshes carry none',
  'core/gui.vert': 'core-profile copy; getShader() prefixes every name with compatibility/',
  'core/gui.frag': 'core-profile copy; getShader() prefixes every name with compatibility/',
  'core/ripples_blobber.comp': 'compute: WebGL2 has none (it runs compatibility/ripples_*.frag); WebGPU runs the hand-written wgsl/templates/core/ripples_*.comp.wgsl (WG8)',
  'core/ripples_simulate.comp': 'compute: WebGL2 has none (it runs compatibility/ripples_*.frag); WebGPU runs the hand-written wgsl/templates/core/ripples_*.comp.wgsl (WG8)',
  'core/lighting/cluster.comp': 'compute: clustered lighting is not used on WebGL2',
  'core/lighting/cull.comp': 'compute: clustered lighting is not used on WebGL2',
};

const GL_VERTEX_SHADER = 35633;
const GL_FRAGMENT_SHADER = 35632;
export const STAGES = { [GL_VERTEX_SHADER]: 'vert', [GL_FRAGMENT_SHADER]: 'frag', vert: 'vert', frag: 'frag', comp: 'comp' };

export const hashSource = (src) => createHash('sha256').update(src, 'utf8').digest('hex').slice(0, 16);

// The capture is JSON written by window.omwShaderDump() (play/index.html):
// { format: 'omw-shaderlog/1', keys: ['compatibility/objects.vert|forcePPL=0|...', ...],
//   sources: [{ hash, stage: 35633|35632, source }] }. Sources are deduplicated by content.
export function loadCorpus(text) {
  const j = JSON.parse(text);
  if (!j || j.format !== 'omw-shaderlog/1') throw new Error('not an omw-shaderlog/1 capture');
  const seen = new Map();
  for (const s of j.sources || []) {
    const stage = STAGES[s.stage];
    if (!stage) throw new Error(`unknown shader stage ${s.stage}`);
    if (typeof s.source !== 'string') throw new Error('source without text');
    const hash = hashSource(s.source);
    if (s.hash && s.hash !== hash) throw new Error(`hash mismatch for ${s.hash} (capture edited?)`);
    if (!seen.has(hash)) seen.set(hash, { hash, stage, source: s.source, ...(s.template ? { template: s.template } : {}) });
  }
  // programs: [[vertHash, fragHash]] (host corpora from permutations.mjs; a browser capture has
  // none, and its modules then number their varyings on their own: see translate).
  const programs = (j.programs || []).filter(([v, f]) => seen.has(v) && seen.has(f));
  // OT3-1801: [set, hash, key] per host-expanded source (permutations.mjs), for wgsl/out/fallback.idx.
  const keyIndex = (j.keyIndex || []).filter(([, h]) => seen.has(h));
  return { keys: [...new Set(j.keys || [])], sources: [...seen.values()], programs, keyIndex };
}

// GLSL ES 3.00 as WebGL compiles it -> what glslang accepts for a Vulkan (SPIR-V) target.
// Vulkan GLSL needs ES 310 or later; 310 is a superset of 300 for everything these shaders use.
// The '#line N F' directives the engine emits are kept (glslang reports errors through them).
export function prepForGlslang(source) {
  const m = /^\s*#version\s+300\s+es[ \t]*\r?\n/.exec(source);
  if (!m) throw new Error('expected "#version 300 es" on the first line');
  return '#version 310 es\n' + source.slice(m[0].length);
}

// The permutation key the engine publishes on a cache miss (shadermanager.cpp, getShader):
// 'templateName|k=v|k=v'. The template is the part before the first '|'.
export const templateOfKey = (key) => key.split('|', 1)[0];

function walk(dir, base = dir, out = []) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, base, out);
    else out.push(relative(base, p).split('\\').join('/'));
  }
  return out;
}

// Every shader template the engine can request: .vert/.frag/.comp outside lib/ (lib/ holds the
// #include'd .glsl pieces, which are covered through the templates that include them).
export function sceneTemplates(shaderDir = SHADER_DIR) {
  return walk(shaderDir).filter((f) => /\.(vert|frag|comp)$/.test(f) && !f.startsWith('lib/')).sort();
}

// Brace-matched body of every `fragment|vertex|compute <name>(...) { ... }` block in a technique.
export function omwfxPasses(text) {
  const passes = [];
  const re = /(^|\n)\s*(fragment|vertex|compute)\s+([A-Za-z_][A-Za-z0-9_]*)\s*(\([^)]*\))?\s*\{/g;
  let m;
  while ((m = re.exec(text))) {
    let depth = 1, i = re.lastIndex;
    for (; i < text.length && depth > 0; i++) {
      if (text[i] === '/' && text[i + 1] === '/') { i = text.indexOf('\n', i); if (i < 0) i = text.length; continue; }
      if (text[i] === '{') depth++;
      else if (text[i] === '}') depth--;
    }
    if (depth !== 0) throw new Error(`unterminated ${m[2]} ${m[3]}`);
    passes.push({ kind: m[2], name: m[3], body: text.slice(re.lastIndex, i - 1) });
    re.lastIndex = i;
  }
  return passes;
}

// A pass is in the corpus when one captured source of its stage contains every non-empty line of
// its body, after the rewrite fx/pass.cpp applies on emscripten (`omw.` -> `omw_`).
export function passFingerprint(body) {
  return body.split('\n').map((l) => l.trim().replaceAll('omw.', 'omw_'))
    .filter((l) => l && !l.startsWith('//'));
}

export function coverage(corpus, { shaderDir = SHADER_DIR, omwfxDir = OMWFX_DIR, notOnWeb = NOT_ON_WEB } = {}) {
  const requested = new Set(corpus.keys.map(templateOfKey));
  const missingTemplates = sceneTemplates(shaderDir).filter((t) => !requested.has(t) && !(t in notOnWeb));
  const missingPasses = [];
  const byStage = { vert: [], frag: [], comp: [] };
  for (const s of corpus.sources) byStage[s.stage].push(s.source);
  for (const f of readdirSync(omwfxDir).filter((f) => f.endsWith('.omwfx')).sort()) {
    for (const p of omwfxPasses(readFileSync(join(omwfxDir, f), 'utf8'))) {
      const lines = passFingerprint(p.body);
      const pool = byStage[p.kind === 'fragment' ? 'frag' : p.kind === 'vertex' ? 'vert' : 'comp'];
      if (!pool.some((src) => lines.every((l) => src.includes(l)))) missingPasses.push(`${f}:${p.name}`);
    }
  }
  return { missingTemplates, missingPasses };
}

export function findTools(env = process.env) {
  const pick = (name, envName) => {
    if (env[envName]) return existsSync(env[envName]) ? env[envName] : null;
    const local = join(TOOLS_DIR, 'bin', name);
    if (existsSync(local)) return local;
    const r = spawnSync('sh', ['-c', `command -v ${name}`], { encoding: 'utf8' });
    return r.status === 0 ? r.stdout.trim() : null;
  };
  return { glslang: pick('glslang', 'GLSLANG'), naga: pick('naga', 'NAGA') };
}

// glslang's SPIR-V keeps GL's clip space (y up), which is WebGPU's: naga must not convert it.
export const NAGA_SPV_ARGS = ['--keep-coordinate-space'];

const firstLines = (r) => `${r.stderr || ''}${r.stdout || ''}`.trim().split('\n').filter((l) => l.trim() && !/^\S+\.(glsl|vert|frag|comp)$/.test(l.trim())).slice(0, 6).join('\n');

// How many translators run at once: half the threads (other work runs on this machine too), 16 at most;
// OMW_WGSL_JOBS sets it.
export const bakeJobs = (env = process.env) => Number(env.OMW_WGSL_JOBS) > 0 ? Math.floor(Number(env.OMW_WGSL_JOBS)) : Math.max(1, Math.min(16, availableParallelism() >> 1));
// The bake is bounded by its progress: one tool run (well under a second) that gives no answer in this time
// fails its shader by name. The whole takes as long as the machine needs.
export const TOOL_TIMEOUT_MS = 300_000;

/** One tool run: { status, stdout, stderr }, as spawnSync gives it. */
export const runTool = (bin, args, timeout = TOOL_TIMEOUT_MS) => new Promise((done) => {
  execFile(bin, args, { encoding: 'utf8', maxBuffer: 64 << 20, timeout, killSignal: 'SIGKILL' }, (err, stdout, stderr) => {
    const why = !err ? '' : err.killed ? `no answer in ${timeout / 1000} s` : typeof err.code === 'number' ? '' : err.message;
    done({ status: !err ? 0 : typeof err.code === 'number' ? err.code : -1, stdout, stderr: why ? `${why}\n${stderr}` : stderr });
  });
});

/** fn over items, at most `jobs` at once; the results in the items' order. */
export async function inParallel(items, fn, jobs = bakeJobs()) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(jobs, items.length) }, async () => {
    for (let i = next++; i < items.length; i = next++) out[i] = await fn(items[i]);
  }));
  return out;
}

// glslang -E: the source as the GLSL preprocessor leaves it (#if branches resolved), which the
// WGSL prep (wgsl-prep.mjs) works on. Returns { pre } or { step, error }.
export async function preprocess(entry, tools, work) {
  const base = join(work, entry.hash + '.' + entry.stage);
  let src;
  try { src = prepForGlslang(entry.source); } catch (e) { return { step: 'prep', error: e.message }; }
  writeFileSync(base + '.in.glsl', src);
  const g = await runTool(tools.glslang, ['-E', '-S', entry.stage, base + '.in.glsl']);
  if (g.status !== 0) return { step: 'glslang -E', error: firstLines(g) };
  return { pre: g.stdout };
}

// OT3-248: GLSL lets a fragment shader sample (implicit derivatives, and the shadow compare)
// inside control flow that depends on varyings; WGSL's uniformity analysis rejects it, and
// Chrome's Tint enforces it where naga does not: the first world boot failed every objects
// fragment module with "'textureSampleCompare' must only be called from uniform control flow"
// (shadow lookups under a distance test), which invalidated the frame's command buffer. The
// WGSL standard switch for exactly this, a module-level `diagnostic(off, derivative_uniformity)`,
// gives GL's behaviour (derivatives in divergent quads are undefined there too).
export const DERIVATIVE_UNIFORMITY_OFF = 'diagnostic(off, derivative_uniformity);\n';
export function withDerivativeUniformityOff(wgsl, stage) {
  return stage === 'frag' && !wgsl.startsWith(DERIVATIVE_UNIFORMITY_OFF) ? DERIVATIVE_UNIFORMITY_OFF + wgsl : wgsl;
}

// OT3-2640: WGSL's discard does not end a function. naga leaves out what follows one in GLSL and takes its own
// output; Chrome's Tint refuses it ("missing return at end of function"): alphaTest() of the shadow shader for the
// alpha function "never". tintcheck.mjs puts a whole bake through Tint.
export function withReturnAfterDiscard(wgsl) {
  return wgsl.replace(/^fn [^\n]*\) -> ([^\n{]+) \{\n(?:(?!\})[^\n]*\n)*?[ \t]*discard;\n(?=\})/gm, (m, type) => `${m}return ${type}();\n`);
}

// OT3-2593: WGSL promises two shaders the same position for the same vertex only when both mark it @invariant AND compute it
// by the same data and control flow: the mark alone promises nothing. The ground's later layers are drawn where the depth
// EQUALS the first layer's, with other modules; all of terrain.vert's compute it with the same functions, and must go on
// doing so. Exactly one mark, or the bake fails.
export function withInvariantPosition(wgsl) {
  const type = /@vertex\s*fn\s+main\s*\([\s\S]*?\)\s*->\s*([A-Za-z_]\w*)/.exec(wgsl)?.[1];
  const out = type && new RegExp(`struct\\s+${type}\\s*\\{[\\s\\S]*?\\n\\}`).exec(wgsl);
  const marks = out ? out[0].split('@builtin(position)').length - 1 : 0;
  if (marks !== 1) throw new Error(`the vertex output has ${marks} positions, not 1`);
  return wgsl.slice(0, out.index) + out[0].replace('@builtin(position)', '@invariant @builtin(position)') + wgsl.slice(out.index + out[0].length);
}

// One source: preprocess -> WGSL prep (bindings, samplers, varyings) -> glslang (Vulkan SPIR-V)
// -> naga (SPIR-V -> WGSL) -> naga again (the WGSL front end and validator). `locations` is the
// varying table of the source's program group (pairLocations) or null. Returns
// { wgsl, reflect, meta } or { step, error }.
export async function translate(entry, tools, work, { pre = null, locations = null } = {}) {
  const base = join(work, entry.hash + '.' + entry.stage);
  if (pre === null) {
    const p = await preprocess(entry, tools, work);
    if (p.pre === undefined) return p;
    pre = p.pre;
  }
  let prepared;
  try { prepared = prepareForWgsl(pre, entry.stage, locations, { clipFlip: needsClipFlip(entry) }); } catch (e) { return { step: 'wgsl prep', error: e.message }; }
  writeFileSync(base + '.glsl', prepared.glsl);
  const g = await runTool(tools.glslang, ['-V', '--aml', '-S', entry.stage, '-o', base + '.spv', base + '.glsl']);
  if (g.status !== 0) return { step: 'glslang', error: firstLines(g) };
  const n = await runTool(tools.naga, [...NAGA_SPV_ARGS, base + '.spv', base + '.wgsl']);
  if (n.status !== 0) return { step: 'naga spv->wgsl', error: firstLines(n) };
  if (entry.stage === 'vert') {
    try { writeFileSync(base + '.wgsl', withInvariantPosition(readFileSync(base + '.wgsl', 'utf8'))); } catch (e) { return { step: 'invariant position', error: e.message }; }
  }
  writeFileSync(base + '.wgsl', withDerivativeUniformityOff(withReturnAfterDiscard(readFileSync(base + '.wgsl', 'utf8')), entry.stage));
  const v = await runTool(tools.naga, [base + '.wgsl']);
  if (v.status !== 0) return { step: 'naga wgsl validate', error: firstLines(v) };
  const wgsl = readFileSync(base + '.wgsl', 'utf8');
  const reflect = reflectText(prepared.meta, wgsl, entry.template || '');
  // OT3-250 (WG8): the hardware clip-plane variant, derived from the validated base module.
  let clip = null;
  if (entry.stage === 'vert') {
    let cw;
    try { cw = clipDistancesVariant(wgsl); } catch (e) { return { step: 'clip variant', error: e.message }; }
    if (cw) {
      writeFileSync(base + '.clip.wgsl', cw);
      const c = await runTool(tools.naga, [base + '.clip.wgsl']);
      if (c.status !== 0) return { step: 'naga wgsl validate (clip variant)', error: firstLines(c) };
      clip = { wgsl: cw, reflect: clipDistancesReflect(reflect) };
    }
  }
  return { wgsl, reflect, meta: prepared.meta, clip };
}

// The inter-stage interface of a WGSL module as naga writes it: vertex -> the @location members
// of the entry point's output struct, fragment -> the entry point's @location parameters.
// Returns Map(location -> type, with any @interpolate).
export function stageInterface(wgsl, stage) {
  const out = new Map();
  const field = /@location\((\d+)\)\s*((?:@interpolate\([^)]*\)\s*)?)[A-Za-z_]\w*\s*:\s*([^,)\n]+)/g;
  if (stage === 'vert') {
    const ret = /@vertex\s*fn\s+main\s*\([\s\S]*?\)\s*->\s*([A-Za-z_]\w*)/.exec(wgsl);
    if (!ret) return out;
    const st = new RegExp(`struct\\s+${ret[1]}\\s*\\{([\\s\\S]*?)\\n\\}`).exec(wgsl);
    for (const m of (st ? st[1] : '').matchAll(field)) out.set(Number(m[1]), (m[2] + m[3]).trim());
  } else {
    const fn = /@fragment\s*fn\s+main\s*\(([\s\S]*?)\)\s*(->|\{)/.exec(wgsl);
    for (const m of (fn ? fn[1] : '').matchAll(field)) out.set(Number(m[1]), (m[2] + m[3]).trim());
  }
  return out;
}

// Every program's fragment inputs must be vertex outputs at the same location with the same type
// and interpolation (WebGPU pipeline creation fails otherwise). Returns the problems.
export function checkPrograms(programs, wgslOf) {
  const problems = [];
  for (const [v, f] of programs) {
    const vw = wgslOf(v), fw = wgslOf(f);
    if (vw === undefined || fw === undefined) continue;
    const vo = stageInterface(vw, 'vert'), fi = stageInterface(fw, 'frag');
    for (const [loc, type] of fi) {
      if (!vo.has(loc)) problems.push(`${v}.vert/${f}.frag: fragment reads @location(${loc}) the vertex stage does not write`);
      else if (vo.get(loc) !== type) problems.push(`${v}.vert/${f}.frag: @location(${loc}) is ${vo.get(loc)} in the vertex stage, ${type} in the fragment stage`);
    }
  }
  return problems;
}

// OT3-1029 (round 12): the uniform blocks of a WGSL module as naga laid them out (WGSL's uniform address
// space rules over the struct naga wrote): Map('group:binding' -> { size, members: Map(name -> offset) }),
// the names as naga spells them less a trailing '_' (naga's escape of a name ending in a digit).
const WGSL_LAYOUT = { f32: [4, 4], i32: [4, 4], u32: [4, 4], 'vec2<f32>': [8, 8], 'vec2<i32>': [8, 8], 'vec2<u32>': [8, 8],
  'vec3<f32>': [16, 12], 'vec3<i32>': [16, 12], 'vec3<u32>': [16, 12], 'vec4<f32>': [16, 16], 'vec4<i32>': [16, 16], 'vec4<u32>': [16, 16],
  'mat3x3<f32>': [16, 48], 'mat4x4<f32>': [16, 64] };
const wgslTypeLayout = (t) => {
  const arr = /^array<(.+),\s*(\d+)>$/.exec(t);
  if (arr) { const e = wgslTypeLayout(arr[1]); const stride = Math.ceil(e[1] / 16) * 16; return [Math.max(16, e[0]), stride * Number(arr[2])]; }
  const l = WGSL_LAYOUT[t];
  if (!l) throw new Error(`no uniform layout for WGSL type ${t}`);
  return l;
};
export function wgslUniformLayouts(wgsl) {
  const out = new Map();
  for (const v of wgsl.matchAll(/@group\((\d+)\)\s*@binding\((\d+)\)\s*var<uniform>\s+[A-Za-z_]\w*\s*:\s*([A-Za-z_]\w*)\s*;/g)) {
    const st = new RegExp(`struct\\s+${v[3]}\\s*\\{([\\s\\S]*?)\\n\\}`).exec(wgsl);
    if (!st) throw new Error(`no struct ${v[3]}`);
    let off = 0, align = 16;
    const members = new Map();
    for (const m of st[1].matchAll(/^\s*([A-Za-z_]\w*)\s*:\s*(.+?),?\s*$/gm)) {
      const [a, s] = wgslTypeLayout(m[2].trim().replace(/,$/, ''));
      off = Math.ceil(off / a) * a;
      members.set(m[1].replace(/_$/, ''), off);
      off += s;
      align = Math.max(align, a);
    }
    out.set(`${v[1]}:${v[2]}`, { size: Math.ceil(off / align) * align, members });
  }
  return out;
}
// The `.reflect` sidecar's blocks: Map('group:binding' -> { size, members: Map(name -> offset) }).
export function reflectBlocks(reflect) {
  const out = new Map();
  for (const line of reflect.split('\n')) {
    const w = line.split(' ');
    if (w[0] === 'block') out.set(`${w[1]}:${w[2]}`, { size: Number(w[3]), members: new Map() });
    else if (w[0] === 'uniform') out.get(`${w[1]}:${w[2]}`)?.members.set(w[6], Number(w[3]));
  }
  return out;
}
// Each module's sidecar blocks against its WGSL (size, every reflected member at naga's offset), and every
// program's two stages agreeing on each binding both declare (size and the offset of every shared name):
// the WG6 scene merges such a binding into one slice both read (SHARED_BLOCKS, FRAME_BLOCK). Problems.
export function checkBlocks(programs, wgslOf, reflectOf) {
  const problems = [];
  const layouts = new Map();
  const moduleBlocks = (h, stage) => {
    if (layouts.has(h)) return layouts.get(h);
    const w = wgslOf(h), r = reflectOf(h);
    if (w === undefined || r === undefined) { layouts.set(h, null); return null; }
    const rb = reflectBlocks(r);
    let wb;
    try { wb = wgslUniformLayouts(w); } catch (err) { problems.push(`${h}.${stage}: ${err.message}`); layouts.set(h, null); return null; }
    for (const [k, b] of rb) {
      const x = wb.get(k);
      if (!x) { problems.push(`${h}.${stage}: block ${k} is reflected but not declared`); continue; }
      if (x.size !== b.size) problems.push(`${h}.${stage}: block ${k} is ${x.size} bytes in the WGSL, ${b.size} in the sidecar`);
      for (const [name, off] of b.members) {
        const w = x.members.has(name) ? name : `omw_m2_${name}`; // (a mat2 is declared as a vec4 of that name)
        if (!x.members.has(w)) problems.push(`${h}.${stage}: ${name} is reflected in block ${k} but not in its struct`);
        else if (x.members.get(w) !== off) problems.push(`${h}.${stage}: ${name} at ${x.members.get(w)} in the WGSL, ${off} in the sidecar`);
      }
    }
    layouts.set(h, rb);
    return rb;
  };
  for (const [v, f] of programs) {
    const vb = moduleBlocks(v, 'vert'), fb = moduleBlocks(f, 'frag');
    if (!vb || !fb) continue;
    for (const [k, b] of vb) {
      const o = fb.get(k);
      if (!o) continue;
      if (o.size !== b.size) problems.push(`${v}.vert/${f}.frag: block ${k} is ${b.size} bytes in the vertex stage, ${o.size} in the fragment stage`);
      for (const [name, off] of b.members)
        if (o.members.has(name) && o.members.get(name) !== off) problems.push(`${v}.vert/${f}.frag: ${name} in block ${k} at ${off} and ${o.members.get(name)}`);
    }
  }
  return problems;
}

// OT3-1500 FX1: FXC (Chrome's D3D12 shader compiler on older Windows drivers) refuses an implicit-
// derivative sample inside a loop it cannot unroll (X3511 / X4014), and a refused module takes WebGPU
// away from that whole class of machines (OT3-1498: bloomlinear and edge-AA). The rule for authors:
// in a loop use textureSampleLevel, textureSampleCompareLevel, textureSampleGrad (gradients taken
// before the loop) or textureLoad. Returns one entry per loop site that reaches textureSample(,
// textureSampleBias( or textureSampleCompare( directly or through a called fn of the same module
// (WGSL modules are self-contained): { fn, via } with via 'textureSample' or 'helper>...>textureSample'.
const FXC_IMPLICIT = /\btextureSample(?:Bias|Compare)?\s*\(/;
const braceEnd = (src, open) => {
  let d = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') d++;
    else if (src[i] === '}' && --d === 0) return i;
  }
  return src.length - 1;
};
export function fxcLoopSamples(wgsl) {
  const src = String(wgsl).replace(/\/\/[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  const fns = new Map();
  for (const m of src.matchAll(/\bfn\s+(\w+)\s*\(/g)) {
    const open = src.indexOf('{', m.index + m[0].length);
    if (open < 0) continue;
    fns.set(m[1], src.slice(open, braceEnd(src, open) + 1));
  }
  const callsIn = (body) => [...new Set([...body.matchAll(/\b(\w+)\s*\(/g)].map((c) => c[1]).filter((n) => fns.has(n)))];
  const memo = new Map();
  // The chain from fn to an implicit sample, or '' when it reaches none (recursion is not WGSL).
  const reach = (name, seen = new Set()) => {
    if (memo.has(name)) return memo.get(name);
    if (seen.has(name)) return '';
    seen.add(name);
    const body = fns.get(name);
    let r = FXC_IMPLICIT.exec(body)?.[0].replace(/\s*\($/, '') ?? '';
    if (!r) for (const c of callsIn(body)) { const sub = reach(c, seen); if (sub) { r = c + '>' + sub; break; } }
    memo.set(name, r);
    return r;
  };
  const hits = [];
  for (const [name, body] of fns) {
    for (const m of body.matchAll(/\b(loop|for|while)\b/g)) {
      const open = body.indexOf('{', m.index);
      if (open < 0) continue;
      const inner = body.slice(open, braceEnd(body, open) + 1);
      let via = FXC_IMPLICIT.exec(inner)?.[0].replace(/\s*\($/, '') ?? '';
      if (!via) for (const c of callsIn(inner)) { const sub = reach(c); if (sub) { via = c + '>' + sub; break; } }
      if (via) hits.push({ fn: name, via });
    }
  }
  const seen = new Set();
  return hits.filter((h) => { const k = h.fn + ' ' + h.via; if (seen.has(k)) return false; seen.add(k); return true; });
}
// OMW_WGSL_FXC_CHECK=warn prints the hits instead of failing the bake (the rollback for a false positive).
export const fxcCheckMode = (env = process.env) => (env.OMW_WGSL_FXC_CHECK === 'warn' ? 'warn' : 'fail');

// OT3-1865: naga's indentation is a seventh of the bytes the page keeps in memory, and means nothing to WGSL.
export const compactWgsl = (wgsl) => wgsl.replace(/^[ \t]+/gm, '').replace(/\n{2,}/g, '\n');

export async function bake(corpus, tools, outDir) {
  const work = mkdtempSync(join(tmpdir(), 'omw-wgsl-'));
  const ok = [], failed = [];
  try {
    const pre = new Map();
    const texts = await inParallel(corpus.sources, (e) => preprocess(e, tools, work));
    for (const [i, e] of corpus.sources.entries()) {
      const p = texts[i];
      if (p.pre === undefined) failed.push({ hash: e.hash, stage: e.stage, step: p.step, error: p.error });
      else pre.set(e.hash, p.pre);
    }
    const byHash = new Map(corpus.sources.map((e) => [e.hash, e]));
    const wgslByHash = new Map(), reflectByHash = new Map();
    let tables = new Map();
    try {
      tables = pairLocations((corpus.programs || []).filter(([v, f]) => pre.has(v) && pre.has(f)),
        (f) => declaredVaryings(pre.get(f), byHash.get(f).stage));
    } catch (err) {
      for (const [v, f] of corpus.programs || []) failed.push({ hash: f, stage: 'frag', step: 'varying locations', error: err.message });
    }
    const modules = await inParallel(corpus.sources, (e) => (pre.has(e.hash)
      ? translate(e, tools, work, { pre: pre.get(e.hash), locations: tables.get(e.hash) || null }) : null));
    for (const [i, e] of corpus.sources.entries()) {
      const r = modules[i];
      if (!r) continue;
      if (r.wgsl === undefined) { failed.push({ hash: e.hash, stage: e.stage, step: r.step, error: r.error }); continue; }
      if (outDir) {
        writeFileSync(join(outDir, `${e.hash}.${e.stage}.wgsl`), compactWgsl(r.wgsl));
        writeFileSync(join(outDir, `${e.hash}.${e.stage}.wgsl.reflect`), r.reflect);
        if (r.clip) {
          writeFileSync(join(outDir, `${e.hash}.${e.stage}.clip.wgsl`), compactWgsl(r.clip.wgsl));
          writeFileSync(join(outDir, `${e.hash}.${e.stage}.clip.wgsl.reflect`), r.clip.reflect);
        }
      }
      if (e.stage === 'frag') { // OT3-1500 FX1
        for (const h of fxcLoopSamples(r.wgsl)) {
          const error = `${h.fn}: implicit-derivative ${h.via} inside a loop (FXC X3511/X4014); use textureSampleLevel/textureSampleCompareLevel/textureSampleGrad`;
          if (fxcCheckMode() === 'warn') console.log(`FXC WARN ${e.hash}.frag: ${error}`);
          else failed.push({ hash: e.hash, stage: e.stage, step: 'fxc loop sample', error });
        }
      }
      ok.push({ hash: e.hash, stage: e.stage, template: e.template, bytes: Buffer.byteLength(r.wgsl), paired: tables.has(e.hash), ...(r.clip ? { clip: true } : {}) });
      wgslByHash.set(e.hash, r.wgsl);
      reflectByHash.set(e.hash, r.reflect);
    }
    for (const p of checkPrograms(corpus.programs || [], (h) => wgslByHash.get(h))) failed.push({ hash: '-', stage: 'program', step: 'interface', error: p });
    // OT3-1029 (round 12): the blocks as naga laid them out, and both stages' shared bindings alike.
    for (const p of checkBlocks(corpus.programs || [], (h) => wgslByHash.get(h), (h) => reflectByHash.get(h)))
      failed.push({ hash: '-', stage: 'program', step: 'blocks', error: p });
  } finally { rmSync(work, { recursive: true, force: true }); }
  return { ok, failed };
}

// What a bake costs a player: raw bytes and the download (about; OT3-1865: what is shipped and held is the pack, a seventh).
// The modules ride in openmw.data, compressed as ONE stream (link-openmw.sh, make_br.sh), and they share
// nearly all their text: a sum of files compressed alone (what this used to print) is 15 times too much.
// Quality 9 for speed; the shipped quality 11 is about a fifth smaller.
export function downloadCost(outDir, ok) {
  const sum = { files: 0, unique: 0, wgsl: 0, reflect: 0, brotli: 0 }, all = [], seen = new Set();
  for (const name of ok.flatMap((e) => [`${e.hash}.${e.stage}`, ...(e.clip ? [`${e.hash}.${e.stage}.clip`] : [])]).sort()) {
    for (const kind of ['wgsl', 'reflect']) {
      const b = readFileSync(join(outDir, `${name}.wgsl${kind === 'reflect' ? '.reflect' : ''}`));
      sum.files++; sum[kind] += b.length; all.push(b); seen.add(b.toString('latin1'));
    }
  }
  sum.unique = seen.size;
  const raw = Buffer.concat(all);
  sum.brotli = brotliCompressSync(raw, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 9, [zlibConstants.BROTLI_PARAM_LGWIN]: 24, [zlibConstants.BROTLI_PARAM_SIZE_HINT]: raw.length } }).length;
  return sum;
}

// OT3-1836: the hash of every module the engine can load (the bake and the hand-written templates), written
// as wgsl/out/content.hash. The bridge keeps its pipeline prewarm list under it, so a new engine build with
// the same shaders starts warm.
export function contentHash(dirs) {
  const h = createHash('sha256');
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir).filter((x) => /\.wgsl(\.reflect)?$/.test(x)).sort()) h.update(`${f}\0`).update(readFileSync(join(dir, f))).update('\0');
  }
  return h.digest('hex').slice(0, 16);
}

// OT3-1801: the bridge's nearest-key index (scene_logic FallbackIndex): '<set>\t<hash16>\t<key>' per
// translated ShaderManager source, so a missed key can fall back to a baked one of the same set.
export function fallbackIndexText(keyIndex = [], ok = []) {
  const have = new Set(ok.map((o) => o.hash));
  const lines = [...new Set(keyIndex.filter(([, h]) => have.has(h)).map(([s, h, k]) => `${s}\t${h}\t${k}`))];
  return lines.join('\n') + (lines.length ? '\n' : '');
}

async function main(argv) {
  const arg = (name, dflt) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : dflt; };
  // A browser capture (corpus.json) when there is one, else the host permutations
  // (permutations.mjs writes corpus.host.json).
  const corpusPath = arg('--corpus', existsSync(DEFAULT_CORPUS) || !existsSync(DEFAULT_HOST_CORPUS) ? DEFAULT_CORPUS : DEFAULT_HOST_CORPUS);
  const outDir = arg('--out', DEFAULT_OUT);
  const packDir = arg('--pack', outDir === DEFAULT_OUT ? DEFAULT_PACK : join(outDir, 'pack'));
  if (!existsSync(corpusPath)) {
    console.error(`no corpus at ${corpusPath}: run node wasm-build/webgpu/permutations.mjs (host), or boot the WebGL2 page with ?shaderlog=1, walk (docs/WEBGPU.md WG5) and save omwShaderDump()`);
    return 2;
  }
  console.log(`corpus file: ${relative(ROOT, corpusPath)}`);
  const corpus = loadCorpus(readFileSync(corpusPath, 'utf8'));
  const cov = coverage(corpus);
  console.log(`corpus: ${corpus.sources.length} sources, ${corpus.keys.length} permutation keys`);
  for (const t of cov.missingTemplates) console.log(`UNCOVERED template ${t}`);
  for (const p of cov.missingPasses) console.log(`UNCOVERED omwfx pass ${p}`);
  let failed = [];
  if (!argv.includes('--coverage-only')) {
    const tools = findTools();
    if (!tools.glslang || !tools.naga) {
      console.error(`missing tools (glslang=${tools.glslang}, naga=${tools.naga}): run wasm-build/webgpu/fetch-shader-tools.sh`);
      return 2;
    }
    mkdirSync(outDir, { recursive: true });
    for (const f of readdirSync(outDir)) { // no module of an older bake survives
      if (/\.wgsl(\.reflect)?$|^manifest\.json$|^fallback\.idx$|^content\.hash$/.test(f)) rmSync(join(outDir, f));
    }
    clearPack(packDir); // OT3-1865: nor is it shipped by a bake that stops half way
    const r = await bake(corpus, tools, outDir);
    failed = r.failed;
    for (const f of failed) console.log(`UNTRANSLATABLE ${f.hash}.${f.stage} at ${f.step}:\n  ${f.error.replaceAll('\n', '\n  ')}`);
    const size = downloadCost(outDir, r.ok);
    const manifest = {
      format: 'omw-wgsl/1', tools: { glslang: tools.glslang && relative(ROOT, tools.glslang), naga: tools.naga && relative(ROOT, tools.naga) },
      shaders: r.ok, programs: corpus.programs || [], failed: failed.map(({ hash, stage, step }) => ({ hash, stage, step })), size,
    };
    writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
    writeFileSync(join(outDir, 'fallback.idx'), fallbackIndexText(corpus.keyIndex, r.ok));
    writeFileSync(join(outDir, 'content.hash'), `${contentHash([outDir, join(HERE, 'wgsl', 'templates')])}\n`);
    const packed = writePack(outDir, packDir); // OT3-1865: what link-openmw.sh ships
    console.log(`translated ${r.ok.length}/${corpus.sources.length} (+${r.ok.filter((o) => o.clip).length} clip-distances variants): ${size.files} files (${size.unique} different), ` +
      `${size.wgsl} bytes of WGSL + ${size.reflect} of .reflect, about ${size.brotli} to download, ${(corpus.programs || []).length} programs checked -> ${outDir}`);
    console.log(`packed: ${packed.modules} files, ${packed.lines} different lines, ${packed.bytes} bytes in the page's memory instead of ${packed.raw} -> ${packDir}`);
  }
  return failed.length || cov.missingTemplates.length || cov.missingPasses.length ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
