// OT3-1674 (compile-gap.md item 8): two link-time gaps no host compile sees.
//  1. Two EM_JS(ret, name, ...) with the same name link as a duplicate symbol (or one silently wins).
//  2. An `extern "C" ... omw_*(...) {` the page calls is reachable only if it is EMSCRIPTEN_KEEPALIVE or
//     listed in link-openmw.sh's -sEXPORTED_FUNCTIONS; otherwise wasm-ld drops it and the page gets
//     "Module._omw_x is not a function" at run time.
// Read as text; skips without the engine sources (the peer image's npm test sees server/ only).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DIRS = [join(ROOT, 'wasm-build', 'webgpu'), join(ROOT, 'openmw', 'apps', 'openmw'), join(ROOT, 'openmw', 'components')];
const LINK = join(ROOT, 'wasm-build', 'link-openmw.sh');
const opts = [...DIRS, LINK].every((d) => existsSync(d)) ? {} : { skip: 'the engine sources are not part of the server image' };
const SKIP_DIRS = new Set(['tools', 'node_modules', '.tools']); // osg-bench is a separate binary

function sources(dir: string, out: string[] = []): string[] {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) { if (!SKIP_DIRS.has(n)) sources(p, out); }
    else if (/\.(cpp|hpp|h)$/.test(n)) out.push(p);
  }
  return out;
}

/** EM_JS / EM_ASYNC_JS names in a source. */
export const emJsNames = (src: string): string[] =>
  [...src.matchAll(/\bEM_(?:ASYNC_)?JS\s*\(\s*[^,]+,\s*(\w+)\s*,/g)].map((m) => m[1]!);

/** omw_* functions defined extern "C" without EMSCRIPTEN_KEEPALIVE on the same declaration. */
export const unkeptOmw = (src: string): string[] =>
  [...src.matchAll(/extern\s+"C"([^;{(]*?)\b(omw_\w+)\s*\([^;{]*\)\s*\{/g)]
    .filter((m) => !/EMSCRIPTEN_KEEPALIVE/.test(m[1]!)).map((m) => m[2]!);

test('helpers: duplicate EM_JS and an un-kept omw_ export are seen', () => {
  assert.deepEqual(emJsNames('EM_JS(void, a_b, (int x), { }); EM_ASYNC_JS(int, c, (), {})'), ['a_b', 'c']);
  assert.deepEqual(unkeptOmw('extern "C" EMSCRIPTEN_KEEPALIVE void omw_a() {}\nextern "C" void omw_b(int w) {}'), ['omw_b']);
  assert.deepEqual(unkeptOmw('extern "C" void omw_c(int);'), []);
});

test('no EM_JS name is defined twice across the engine', opts, () => {
  const seen = new Map<string, string>();
  const dups: string[] = [];
  for (const f of DIRS.flatMap((d) => sources(d))) {
    for (const n of emJsNames(readFileSync(f, 'utf8'))) {
      const prev = seen.get(n);
      if (prev && prev !== f) dups.push(`${n}: ${prev} and ${f}`);
      else seen.set(n, f);
    }
  }
  assert.ok(seen.size > 0, "no EM_JS found: the scan is broken");
  assert.deepEqual(dups, []);
});

test('every extern "C" omw_* definition is EMSCRIPTEN_KEEPALIVE or in EXPORTED_FUNCTIONS', opts, () => {
  const link = readFileSync(LINK, 'utf8');
  const exported = new Set([...link.matchAll(/'_(\w+)'/g)].map((m) => m[1]));
  const missing: string[] = [];
  for (const f of DIRS.flatMap((d) => sources(d)))
    for (const n of unkeptOmw(readFileSync(f, 'utf8'))) if (!exported.has(n)) missing.push(`${n} (${f})`);
  assert.deepEqual(missing, []);
});
