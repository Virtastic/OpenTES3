// Emscripten's EM_ASM / EM_ASM_INT / EM_ASM_DOUBLE take at most 16 arguments ($0..$15). A $16 in the
// JS body compiles, then throws "ReferenceError: $16 is not defined" every time it runs: on 6ad759d4 the
// WebGPU perf publish (wgpu_scene.cpp, OT3-984 added opaqueDepth as $16) threw every 5 s inside the
// frame pump, and s992's WebGPU client stopped answering commands. Read as text; skips without the
// engine sources (the peer image's npm test sees server/ only).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DIRS = [join(ROOT, 'wasm-build', 'webgpu'), join(ROOT, 'openmw', 'apps', 'openmw'), join(ROOT, 'openmw', 'components')];
const opts = DIRS.every((d) => existsSync(d)) ? {} : { skip: 'the engine sources are not part of the server image' };

/** The JS body of each EM_ASM*( { ... } , args) call: from its opening brace to the matching one. */
export function emAsmBodies(src: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(/\b(?:MAIN_THREAD_(?:ASYNC_)?)?EM_ASM(?:_INT|_DOUBLE|_PTR)?\s*\(\s*\{/g)) {
    let depth = 0;
    const start = (m.index ?? 0) + m[0].length - 1;
    for (let i = start; i < src.length; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}' && --depth === 0) { out.push(src.slice(start, i + 1)); break; }
    }
  }
  return out;
}

/** The highest $N an EM_ASM body uses, or -1. */
export const maxArg = (body: string): number => Math.max(-1, ...[...body.matchAll(/\$(\d+)\b/g)].map((m) => Number(m[1])));

function sources(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) { if (n !== 'tools' && n !== 'test') sources(p, out); }
    else if (/\.(cpp|hpp|h)$/.test(n)) out.push(p);
  }
  return out;
}

test('emAsmBodies / maxArg read an EM_ASM call', () => {
  const src = 'EM_ASM({ a = ({ x: $0, y: $16 }); }, 1, 2);\nint v = EM_ASM_INT({ return $3; }, 0, 0, 0, 0);';
  const b = emAsmBodies(src);
  assert.equal(b.length, 2);
  assert.deepEqual(b.map(maxArg), [16, 3]);
  // OT3-1644 review: `\bEM_ASM` never matched inside MAIN_THREAD_EM_ASM (no word boundary after `_`),
  // so the proxied calls (screenshot hand-off, window manager) were never scanned.
  assert.deepEqual(emAsmBodies('MAIN_THREAD_EM_ASM({ f($16); }, 0);\nMAIN_THREAD_ASYNC_EM_ASM({ g($2); }, 0, 1, 2);').map(maxArg), [16, 2]);
});

test('no EM_ASM in the engine or the WebGPU backend uses an argument past $15', opts, () => {
  const bad: string[] = [];
  let seen = 0;
  for (const d of DIRS) {
    for (const f of sources(d)) {
      const src = readFileSync(f, 'utf8');
      if (!src.includes('EM_ASM')) continue;
      for (const body of emAsmBodies(src)) {
        seen++;
        if (maxArg(body) > 15) bad.push(`${f.slice(ROOT.length + 1)}: $${maxArg(body)}`);
      }
    }
  }
  assert.ok(seen > 10, `only ${seen} EM_ASM bodies found: the scan is broken`);
  assert.deepEqual(bad, [], 'EM_ASM takes at most 16 arguments ($0..$15)');
});
