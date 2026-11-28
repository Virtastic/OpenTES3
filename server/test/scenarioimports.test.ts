// Every named import a harness scenario or harness library takes from a sibling .mjs module
// must be one that module exports. A missing export is a SyntaxError at import time, so the
// scenario fails in 0 s and only a harness run sees it: on 01d9ab99 s995 imported faceTarget
// from look-ab.mjs after 86efbfbb had replaced it with faceCommand (playtest3-01d9ab99.out).
// Read as text (importing the scenarios would start their side effects); skips when the
// wasm-build tree is absent (the peer image's server/-only copy).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const WB = join(ROOT, 'wasm-build');
const DIRS = [WB, join(WB, 'mp-scenarios')];

/** The names a module exports, from its text: export const/let/var/function/class and export { a, b as c }. */
export function exportsOf(src: string): Set<string> {
  const out = new Set<string>();
  for (const m of src.matchAll(/^export\s+(?:async\s+)?(?:const|let|var|function\*?|class)\s+([A-Za-z_$][\w$]*)/gm)) out.add(m[1]!);
  // export const A = 1, B = 2; (more declarators on the same line)
  for (const m of src.matchAll(/^export\s+(?:const|let|var)\s+[^\n]*/gm)) {
    for (const d of m[0].matchAll(/,\s*([A-Za-z_$][\w$]*)\s*=(?!=)/g)) out.add(d[1]!);
  }
  for (const m of src.matchAll(/^export\s+(?:const|let|var)\s+\{([^}]*)\}/gm)) {
    for (const part of m[1]!.split(',')) { const n = part.split(':').pop()!.trim().split('=')[0]!.trim(); if (n) out.add(n); }
  }
  for (const m of src.matchAll(/^export\s*\{([^}]*)\}/gm)) {
    for (const part of m[1]!.split(',')) { const n = part.trim().split(/\s+as\s+/).pop()!.trim(); if (n) out.add(n); }
  }
  return out;
}

/** The named imports a module takes from relative .mjs paths: [{ from, names }]. */
export function namedImportsOf(src: string): { from: string; names: string[] }[] {
  const out: { from: string; names: string[] }[] = [];
  for (const m of src.matchAll(/^import\s*(?:[A-Za-z_$][\w$]*\s*,\s*)?\{([^}]*)\}\s*from\s*['"](\.\.?\/[^'"]+\.mjs)['"]/gm)) {
    const names = m[1]!.split(',').map((p) => p.trim().split(/\s+as\s+/)[0]!.trim()).filter(Boolean);
    out.push({ from: m[2]!, names });
  }
  return out;
}

test('exportsOf / namedImportsOf read the shapes the harness uses', () => {
  const ex = exportsOf("export const A = 1;\nexport async function b() {}\nexport function* g() {}\nexport class C {}\nexport { d, e as f };\nexport const KING = 'k', KARROD = 'karrod';\n");
  assert.deepEqual([...ex].sort(), ['A', 'C', 'KARROD', 'KING', 'b', 'd', 'f', 'g']);
  const im = namedImportsOf("import { SPOTS, faceTarget as ft } from '../look-ab.mjs';\nimport x, { y } from './z.mjs';\nimport fs from 'node:fs';\n");
  assert.deepEqual(im, [{ from: '../look-ab.mjs', names: ['SPOTS', 'faceTarget'] }, { from: './z.mjs', names: ['y'] }]);
});

test('every named import between harness .mjs modules is exported by its target', { skip: !existsSync(join(WB, 'mp-scenarios')) && 'no wasm-build tree' }, () => {
  const cache = new Map<string, Set<string>>();
  const bad: string[] = [];
  let checked = 0;
  for (const dir of DIRS) {
    for (const f of readdirSync(dir).filter((n) => n.endsWith('.mjs'))) {
      const file = join(dir, f);
      for (const { from, names } of namedImportsOf(readFileSync(file, 'utf8'))) {
        const target = resolve(dirname(file), from);
        if (!existsSync(target)) { bad.push(`${f}: imports from missing ${from}`); continue; }
        if (!cache.has(target)) cache.set(target, exportsOf(readFileSync(target, 'utf8')));
        const ex = cache.get(target)!;
        for (const n of names) { checked++; if (!ex.has(n)) bad.push(`${f}: ${from} has no export ${n}`); }
      }
    }
  }
  assert.ok(checked > 50, `only ${checked} named imports seen: the scan is broken`);
  assert.deepEqual(bad.slice(0, 20), [], `${bad.length} missing export(s)`);
});
