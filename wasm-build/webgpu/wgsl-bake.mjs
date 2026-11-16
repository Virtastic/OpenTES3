#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
//
// OT3-247 (WG5): the offline GLSL ES 3.00 -> WGSL bake for the opt-in WebGPU renderer.
//
// Input: a shader corpus captured from a real WebGL2 run with ?shaderlog=1 (play/index.html
// records every source the engine hands to WebGL, i.e. the scene shaders AFTER ShaderManager's
// @define/$link/GLES rewrite AND OSG's builtin conversion, plus every omwfx pass as fx/pass.cpp
// assembled it). That is the exact GLSL the browser compiles today, so translating it is
// translating what the game draws with; nothing here re-implements the engine's template
// expansion (which would drift from it).
//
// Per source: glslang (GLSL ES -> SPIR-V, --vulkan-relaxed packs loose uniforms into one
// block and auto-maps bindings/locations), then naga (SPIR-V -> WGSL, validating the module),
// then naga again on the WGSL it wrote (the WGSL front end + validator, the same rules the
// browser's WGSL compiler enforces). Tools: wasm-build/webgpu/fetch-shader-tools.sh builds
// pinned versions into wasm-build/webgpu/.tools (or set GLSLANG= / NAGA= to your own).
//
// Output: <out>/<hash>.<stage>.wgsl and <out>/manifest.json. The run fails (exit 1) and lists
//   - every source that did not translate, with the failing step and the tool's first lines;
//   - every scene shader template the walk never requested and every omwfx pass it never
//     compiled (coverage), unless the template is in NOT_ON_WEB with its reason.
//
// Usage: node wasm-build/webgpu/wgsl-bake.mjs [--corpus F] [--out D] [--coverage-only]
// The default build never runs this and never reads its output (docs/WEBGPU.md "WG5").

import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = join(HERE, '..', '..');
export const SHADER_DIR = join(ROOT, 'openmw', 'files', 'shaders');
export const OMWFX_DIR = join(ROOT, 'openmw', 'files', 'data', 'shaders');
export const DEFAULT_CORPUS = join(HERE, 'wgsl', 'corpus.json');
export const DEFAULT_OUT = join(HERE, 'wgsl', 'out');
export const TOOLS_DIR = join(HERE, '.tools');

// Scene shader templates the web build never requests, so a walk cannot cover them. Anything
// not listed here must show up in the corpus' permutation keys, or the coverage check fails.
export const NOT_ON_WEB = {
  'compatibility/multiview_resolve.vert': 'stereo/VR only (Stereo::getMultiview() is false in the browser)',
  'compatibility/multiview_resolve.frag': 'stereo/VR only (Stereo::getMultiview() is false in the browser)',
  'compatibility/outline.vert': 'OpenMW-CS selection outline only (apps/opencs)',
  'compatibility/outline.frag': 'OpenMW-CS selection outline only (apps/opencs)',
  'compatibility/bs/default.vert': 'Bethesda Shader properties (Oblivion+ NIFs); retail Morrowind meshes carry none',
  'compatibility/bs/default.frag': 'Bethesda Shader properties (Oblivion+ NIFs); retail Morrowind meshes carry none',
  'compatibility/bs/nolighting.vert': 'Bethesda Shader properties (Oblivion+ NIFs); retail Morrowind meshes carry none',
  'compatibility/bs/nolighting.frag': 'Bethesda Shader properties (Oblivion+ NIFs); retail Morrowind meshes carry none',
  'core/gui.vert': 'core-profile copy; getShader() prefixes every name with compatibility/',
  'core/gui.frag': 'core-profile copy; getShader() prefixes every name with compatibility/',
  'core/ripples_blobber.comp': 'compute: WebGL2 has none, ripples run as compatibility/ripples_*.frag (WG8 may move them)',
  'core/ripples_simulate.comp': 'compute: WebGL2 has none, ripples run as compatibility/ripples_*.frag (WG8 may move them)',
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
    if (!seen.has(hash)) seen.set(hash, { hash, stage, source: s.source });
  }
  return { keys: [...new Set(j.keys || [])], sources: [...seen.values()] };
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

const firstLines = (r) => `${r.stderr || ''}${r.stdout || ''}`.trim().split('\n').slice(0, 6).join('\n');

// One source through glslang -> naga -> naga (re-validate). Returns { wgsl } or { step, error }.
export function translate(entry, tools, work) {
  const base = join(work, entry.hash + '.' + entry.stage);
  let src;
  try { src = prepForGlslang(entry.source); } catch (e) { return { step: 'prep', error: e.message }; }
  writeFileSync(base + '.glsl', src);
  const g = spawnSync(tools.glslang, ['-V', '--vulkan-relaxed', '--auto-map-bindings', '--auto-map-locations',
    '-S', entry.stage, '-o', base + '.spv', base + '.glsl'], { encoding: 'utf8' });
  if (g.status !== 0) return { step: 'glslang', error: firstLines(g) };
  const n = spawnSync(tools.naga, [base + '.spv', base + '.wgsl'], { encoding: 'utf8' });
  if (n.status !== 0) return { step: 'naga spv->wgsl', error: firstLines(n) };
  const v = spawnSync(tools.naga, [base + '.wgsl'], { encoding: 'utf8' });
  if (v.status !== 0) return { step: 'naga wgsl validate', error: firstLines(v) };
  return { wgsl: readFileSync(base + '.wgsl', 'utf8') };
}

export function bake(corpus, tools, outDir) {
  const work = mkdtempSync(join(tmpdir(), 'omw-wgsl-'));
  const ok = [], failed = [];
  try {
    for (const e of corpus.sources) {
      const r = translate(e, tools, work);
      if (r.wgsl === undefined) { failed.push({ hash: e.hash, stage: e.stage, step: r.step, error: r.error }); continue; }
      if (outDir) writeFileSync(join(outDir, `${e.hash}.${e.stage}.wgsl`), r.wgsl);
      ok.push({ hash: e.hash, stage: e.stage, bytes: Buffer.byteLength(r.wgsl) });
    }
  } finally { rmSync(work, { recursive: true, force: true }); }
  return { ok, failed };
}

function main(argv) {
  const arg = (name, dflt) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : dflt; };
  const corpusPath = arg('--corpus', DEFAULT_CORPUS);
  const outDir = arg('--out', DEFAULT_OUT);
  if (!existsSync(corpusPath)) {
    console.error(`no corpus at ${corpusPath}: boot the WebGL2 page with ?shaderlog=1, walk (docs/WEBGPU.md WG5), then save omwShaderDump()`);
    return 2;
  }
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
    const r = bake(corpus, tools, outDir);
    failed = r.failed;
    for (const f of failed) console.log(`UNTRANSLATABLE ${f.hash}.${f.stage} at ${f.step}:\n  ${f.error.replaceAll('\n', '\n  ')}`);
    const manifest = {
      format: 'omw-wgsl/1', tools: { glslang: tools.glslang && relative(ROOT, tools.glslang), naga: tools.naga && relative(ROOT, tools.naga) },
      shaders: r.ok, failed: failed.map(({ hash, stage, step }) => ({ hash, stage, step })),
    };
    writeFileSync(join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 1) + '\n');
    console.log(`translated ${r.ok.length}/${corpus.sources.length} (${r.ok.reduce((a, b) => a + b.bytes, 0)} bytes of WGSL) -> ${outDir}`);
  }
  return failed.length || cov.missingTemplates.length || cov.missingPasses.length ? 1 : 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) process.exitCode = main(process.argv.slice(2));
