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
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DIRS = [join(ROOT, 'fsroot', 'resources', 'vfs', 'shaders'), join(ROOT, 'openmw', 'files', 'data', 'shaders')];
const opts = DIRS.every((d) => existsSync(d)) ? {} : { skip: 'fsroot/ or openmw/ is not part of the server image' };

// The framework's helpers that read with an implicit derivative (components/fx/pass.cpp).
const IMPLICIT = ['texture', 'texture2D', 'omw_Texture2D', 'omw_Texture2DArray', 'omw_GetLastShader', 'omw_GetLastPass',
  'omw_GetDepth', 'omw_GetLinearDepth', 'omw_GetDistortion', 'omw_GetNormals', 'omw_GetNormalsWorldSpace', 'textureProj'];

function block(src: string, open: number): string {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(open, i + 1);
  }
  throw new Error('unbalanced braces');
}

/** Problems in one technique: the loop bodies that reach an implicit read, directly or through its own functions. */
export function implicitReadsInLoops(src: string): string[] {
  const code = src.replace(/\/\/[^\n]*/g, '');
  const fns = new Map<string, string>();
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
    const b = block(code, code.indexOf('{', m.index!));
    const r = reads(b);
    if (r) out.push(`${m[1]} loop at offset ${m.index} reads ${r}`);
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
  for (const dir of DIRS) {
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.omwfx')).sort()) {
      assert.deepEqual(implicitReadsInLoops(readFileSync(join(dir, f), 'utf8')), [], `${dir.slice(ROOT.length + 1)}/${f}`);
    }
  }
});
