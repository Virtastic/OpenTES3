// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2211: Lua gets the same handle for the same object or cell again. The engine's own cache, handles and object registry are
// compiled with small stand-ins for Lua and sol (wasm-build/host-lua) and held against a handle made fresh at every push, through
// 200,000 steps of objects that move, vanish and come back. The same run without either of the two checks must notice.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..'), OMW = join(ROOT, 'openmw'), HOST = join(ROOT, 'wasm-build', 'host-lua');
const gxx = () => { try { execFileSync('g++', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; } };
const opts = existsSync(OMW) && existsSync(HOST) && gxx() ? {} : { skip: 'needs openmw/, wasm-build/ and g++' };
const REAL = ['mwlua/object.hpp', 'mwlua/objectcache.cpp', 'mwworld/ptr.hpp', 'mwworld/ptr.cpp', 'mwworld/ptrregistry.hpp'];

/** Builds the check from this tree, one text of one file changed if asked for, and runs it. */
function run(edit?: { file: string; from: string; to: string }): { status: number | null; out: string } {
  const dir = tmpDir('objcache-'), app = join(dir, 'apps', 'openmw');
  cpSync(join(HOST, 'stubs'), dir, { recursive: true });
  mkdirSync(join(app, 'mwlua'));
  for (const f of REAL) copyFileSync(join(OMW, 'apps', 'openmw', f), join(app, f));
  if (edit) {
    const was = readFileSync(join(app, edit.file), 'utf8');
    assert.ok(was.includes(edit.from), `${edit.file} has no "${edit.from}"`);
    writeFileSync(join(app, edit.file), was.replace(edit.from, edit.to));
  }
  execFileSync('g++', ['-std=c++20', '-O1', '-I', dir, '-I', OMW, join(HOST, 'objectcache_test.cpp'), join(app, 'mwlua', 'objectcache.cpp'), join(app, 'mwworld', 'ptr.cpp'), '-o', join(dir, 't')], { stdio: 'pipe' });
  const r = spawnSync(join(dir, 't'), { encoding: 'utf8', timeout: 60_000 });
  return { status: r.status, out: r.stdout.slice(0, 2000) };
}

test('OT3-2211: a kept handle is the same one, and answers as a fresh one whatever became of the object', opts, () => {
  const r = run();
  assert.equal(r.status, 0, r.out);
  assert.equal(r.out.split('\n').filter((l) => l.startsWith('ok ')).length, 10, r.out);
});

test('OT3-2211: a cache that hands out whatever it has under that number is caught', opts, () => {
  const r = run({ file: 'mwlua/objectcache.cpp', from: ' && standsFor(sol::stack::get<const T&>(state, -1), value))', to: ')' });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /FAIL two objects without an id never share a handle/);
  assert.match(r.out, /FAIL a kept handle answers as a fresh one/);
});

test('OT3-2211: a handle that takes the old place of an object for its new one is caught', opts, () => {
  const r = run({ file: 'mwworld/ptr.hpp', from: ' && mPtr.mCell == other.mPtr.mCell', to: '' });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /FAIL a caller that knows a newer place is believed/);
});
