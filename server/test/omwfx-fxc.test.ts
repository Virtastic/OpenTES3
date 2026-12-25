// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1498: no implicit-derivative texture read inside a loop in a post-processing technique.
// WebGPU on Windows compiles WGSL to HLSL and HLSL with FXC, which refuses a gradient instruction
// (texture(), textureSample) inside a loop it cannot unroll: a data-dependent break (edgeaa's edge
// search) or a per-pixel bound (bloomlinear's radius). Production: "FXC compile failed with error:
// E_FAIL", the pipeline 8040cb2a79c9bfcd.vert.wgsl (edgeaa's, appended to every chain) invalid,
// WebGPU dropped. naga's uniformity check is off in the bake (diagnostic derivative_uniformity),
// so nothing else catches it before a player's GPU. A loop must read with textureLod (level 0:
// the chain's targets have no mipmaps). Reads the GLSL source of every technique the web ships.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DIRS = [join(ROOT, 'fsroot', 'resources', 'vfs', 'shaders'), join(ROOT, 'openmw', 'files', 'data', 'shaders')];
const opts = DIRS.every((d) => existsSync(d)) ? {} : { skip: 'fsroot/ or openmw/ is not part of the server image' };

// The framework's helpers that read with an implicit derivative (components/fx/pass.cpp).
const IMPLICIT = ['texture', 'texture2D', 'omw_Texture2D', 'omw_Texture2DArray', 'omw_GetLastShader', 'omw_GetLastPass',
  'omw_GetDepth', 'omw_GetLinearDepth', 'omw_GetDistortion', 'omw_GetNormals', 'omw_GetNormalsWorldSpace', 'textureProj',
  // Scene shaders (pass 284): the GLSL 1.20 forms they use.
  'texture2DArray', 'texture2DProj', 'shadow2D', 'shadow2DProj', 'textureCube'];

function block(src: string, open: number): string {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(open, i + 1);
  }
  throw new Error('unbalanced braces');
}

/** Problems in one technique: the loop bodies that reach an implicit read, directly or through its own functions. */
export function implicitReadsInLoops(src: string, libFns?: Map<string, string>): string[] {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')).replace(/\/\/[^\n]*/g, '');
  const fns = new Map<string, string>(libFns ?? []);
  for (const m of code.matchAll(/\b(?:float|vec[234]|ivec[234]|int|bool|void|mat[234])\s+(\w+)\s*\([^)]*\)\s*\{/g)) {
    fns.set(m[1]!, block(code, m.index! + m[0].length - 1));
  }
  const reads = (text: string, seen = new Set<string>()): string | null => {
    for (const m of text.matchAll(/\b(\w+)\s*\(/g)) {
      const n = m[1]!;
      if (IMPLICIT.includes(n)) return n;
      if (fns.has(n) && !seen.has(n)) { seen.add(n); const r = reads(fns.get(n)!, seen); if (r) return `${n} -> ${r}`; }
    }
    return null;
  };
  const out: string[] = [];
  for (const m of code.matchAll(/\b(for|while)\s*\(/g)) {
    // The loop body: a braced block, or the single statement after the header's closing parenthesis.
    let i = m.index! + m[0].length, depth = 1;
    while (depth > 0 && i < code.length) { if (code[i] === '(') depth++; else if (code[i] === ')') depth--; i++; }
    const rest = code.slice(i).trimStart();
    const b = rest.startsWith('{') ? block(code, code.indexOf('{', i)) : rest.slice(0, rest.indexOf(';') + 1);
    const r = reads(b);
    if (r) out.push(`${m[1]} loop at line ${code.slice(0, m.index).split('\n').length} reads ${r}`);
  }
  return out;
}

test('OT3-1498: the detector sees the old edgeaa loop (a read through a helper) and passes textureLod', () => {
  const old = 'float eaLumaAt(vec2 uv) { return omw_GetLastShader(uv).r; }\nvoid main() { for (int i = 0; i < 9; ++i) { if (x) break; y += eaLumaAt(uv); } }';
  assert.equal(implicitReadsInLoops(old).length, 1);
  srcMatch(implicitReadsInLoops(old)[0]!, /eaLumaAt -> omw_GetLastShader/);
  assert.deepEqual(implicitReadsInLoops('void main() { for (int i = 0; i < n; ++i) { s += textureLod(t, uv, 0.0).r; } }'), []);
});

test('OT3-1498: no shipped post-processing technique samples with an implicit derivative inside a loop (FXC)', opts, () => {
  // Collect every bad technique in one run (pass 283 saw the first assertion stop at eyeadapt).
  const bad: string[] = [];
  for (const dir of DIRS) {
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.omwfx')).sort()) {
      for (const p of implicitReadsInLoops(readFileSync(join(dir, f), 'utf8'))) bad.push(`${relative(ROOT, join(dir, f))}: ${p}`);
    }
  }
  assert.deepEqual(bad, []);
});

// Pass 284: the scene shaders (objects, terrain, water, sky, groundcover, lib/*) go through the same WGSL -> HLSL -> FXC path.
// Line numbers are the file's own (comments are blanked, not removed).
const SCENE_DIRS = [join(ROOT, 'openmw', 'files', 'shaders'), join(ROOT, 'fsroot', 'resources', 'shaders')];
const sceneOpts = SCENE_DIRS.every((d) => existsSync(d)) ? {} : { skip: 'fsroot/ or openmw/ is not part of the server image' };
/** One preprocessor reading of a shader: every #if keeps its first branch, or its last (#else), with the other lines blanked.
 *  The two readings together cover both sides of each conditional without splitting a brace pair across them. */
function branch(src: string, pick: 'first' | 'last'): string {
  const stack: { live: boolean; seen: number; total: number }[] = [];
  const lines = src.split('\n');
  // Count each conditional's branches first, so 'last' knows which one is last.
  const totals: number[] = []; const open: number[] = [];
  lines.forEach((l) => {
    const d = l.trim();
    if (/^#\s*if/.test(d)) { open.push(totals.length); totals.push(1); }
    else if (/^#\s*(elif|else)/.test(d)) totals[open[open.length - 1]!]!++;
    else if (/^#\s*endif/.test(d)) open.pop();
  });
  let next = 0;
  return lines.map((l) => {
    const d = l.trim();
    const outer = stack.every((x) => x.live);
    if (/^#\s*if/.test(d)) { const total = totals[next++]!; stack.push({ live: pick === 'first' || total === 1, seen: 1, total }); return ''; }
    if (/^#\s*(elif|else)/.test(d)) { const t = stack[stack.length - 1]!; t.seen++; t.live = pick === 'last' && t.seen === t.total; return ''; }
    if (/^#\s*endif/.test(d)) { stack.pop(); return ''; }
    return outer && d.startsWith('#') ? '' : outer ? l : '';
  }).join('\n');
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : /\.(frag|vert|glsl)$/.test(e.name) ? [join(dir, e.name)] : []).sort();
}

test('OT3-1498: no shipped scene shader samples with an implicit derivative inside a loop (FXC)', sceneOpts, () => {
  const bad: string[] = [];
  for (const dir of SCENE_DIRS) {
    const files = walk(dir);
    // Helpers from lib/ reach the stage shaders through #include: resolve calls against them too.
    const lib = new Map<string, string>();
    for (const f of files.filter((x) => x.includes(`${join(dir, 'lib')}`))) {
      const code = branch(readFileSync(f, 'utf8'), 'first').replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' ')).replace(/\/\/[^\n]*/g, '');
      for (const m of code.matchAll(/\b(?:float|vec[234]|ivec[234]|int|bool|void|mat[234])\s+(\w+)\s*\([^)]*\)\s*\{/g)) {
        try { lib.set(m[1]!, block(code, m.index! + m[0].length - 1)); } catch { /* preprocessor-split body */ }
      }
    }
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      const hits = new Set([...implicitReadsInLoops(branch(src, 'first'), lib), ...implicitReadsInLoops(branch(src, 'last'), lib)]);
      for (const p of hits) bad.push(`${relative(ROOT, f)}: ${p}`);
    }
  }
  assert.deepEqual(bad, []);
});
