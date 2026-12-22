// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The shared mod module must run in a browser: no Node built-ins in its import graph, and it
// must evaluate in a bare V8 context with no process/Buffer/require. Built here with the same
// options esbuild.mjs uses for dist/modlib.mjs, so the test does not depend on `npm run build`.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { build, type BuildOptions } from 'esbuild';

const dir = join(import.meta.dirname, '..', 'src', 'modlib');
const opts: BuildOptions & { write: false } = {
  entryPoints: [join(dir, 'index.ts')], bundle: true, platform: 'browser', target: 'es2022',
  write: false, logLevel: 'silent',
};

test('modlib sources import nothing outside src/modlib', () => {
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.ts'))) {
    const src = readFileSync(join(dir, f), 'utf8').replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, '');
    for (const m of src.matchAll(/(?:from|import)\s*\(?\s*'([^']+)'/g)) {
      srcMatch(m[1]!, /^\.\/[a-z-]+$/, `${f} imports ${m[1]}`);
    }
    srcNoMatch(src, /\bBuffer\b|\bprocess\.|\brequire\(/, `${f} uses a Node global`);
  }
});

test('the ESM bundle has no node: imports or require()', async () => {
  const r = await build({ ...opts, format: 'esm' });
  const code = r.outputFiles![0]!.text;
  srcNoMatch(code, /node:/);
  srcNoMatch(code, /\brequire\(/);
  srcMatch(code, /export \{/);
});

test('the bundle evaluates and works in an empty V8 context', async () => {
  const r = await build({ ...opts, format: 'iife', globalName: 'modlib' });
  const ctx = vm.createContext({});
  vm.runInContext(r.outputFiles![0]!.text, ctx);
  const out = vm.runInContext(`(() => {
    const m = globalThis.modlib;
    const doc = { version: 2, entries: [], mods: [{ slug: 'a', name: 'a', archive: '', source: '',
      installedAt: '', enabled: true, plugins: [{ file: 'A.esp', enabled: true }], archives: ['A.bsa'], files: 1, bytes: 1 }] };
    const head = [84,69,83,51, 0,0,0,0, 0,0,0,0, 0,0,0,0];
    return JSON.stringify({
      typeofProcess: typeof process, typeofBuffer: typeof Buffer,
      lines: m.cfgLines(m.resolveMods(doc), { dataDir: '/d', baseContent: ['Morrowind.esm'], baseArchives: [] }),
      masters: m.parseMasters(new Uint8Array(head)),
    });
  })()`, ctx) as string;
  assert.deepEqual(JSON.parse(out), {
    typeofProcess: 'undefined', typeofBuffer: 'undefined',
    lines: ['data=/d', 'data=/d/mods/a', 'content=Morrowind.esm', 'content=A.esp', 'fallback-archive=A.bsa'],
    masters: [],
  });
});
