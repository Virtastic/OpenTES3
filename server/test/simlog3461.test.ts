// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3461: THE SIMULATOR WROTE ITS LOG INSIDE THE FRAME. Every line was written and flushed to <peer-config>/openmw.log and
// then to stdout by whoever logged it, so a disk that took 4 s for one write stopped every NPC and fight in the world for 4 s.
// The engine's own logging and crash handler, compiled with the host c++, with a log file that takes nothing for 2 s.
// Skips when openmw/ is absent (the server image); the parts with the engine's files also need Boost's headers
// (deps/src/boost_1_85_0, or OMW_BOOST).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..');
const OPENMW = join(ROOT, 'openmw');
const TESTS = join(OPENMW, 'apps', 'openmw', 'mwmp', 'test');
const CXX = process.env.CXX || 'c++';
const BOOST = process.env.OMW_BOOST || join(ROOT, 'deps', 'src', 'boost_1_85_0');
const host = !existsSync(join(TESTS, 'simlog_test.cpp')) ? { skip: 'openmw/ is not part of the server image' }
  : spawnSync(CXX, ['--version']).status !== 0 ? { skip: `no host C++ compiler (${CXX})` } : {};
const engine = 'skip' in host || existsSync(join(BOOST, 'boost', 'iostreams', 'stream.hpp')) ? host : { skip: 'no Boost headers (OMW_BOOST)' };

function build(exe: string, args: string[]): string {
  const cc = spawnSync(CXX, ['-std=c++20', '-O1', '-w', '-pthread', '-I', OPENMW, '-o', exe, ...args], { encoding: 'utf8' });
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 3000));
  return exe;
}

test('OT3-3461: the queue loses nothing, doubles nothing and waits for nobody for ever', host, () => {
  const exe = build(join(tmpDir('asynclog-'), 't'), [join(TESTS, 'asynclog_test.cpp')]);
  const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
  assert.deepEqual(run.stdout.trim().split('\n'),
    ['finished: 1', 'lines: 20001, out of order: 0', 'stuck, pushed at once: 1', 'stuck, written: 0 0']);
});

test('OT3-3461: a log file that takes nothing for 2 s holds nobody up, and every line still arrives', engine, async (t) => {
  const base = tmpDir('simlog-');
  mkdirSync(join(base, 'stub'));
  writeFileSync(join(base, 'stub', 'SDL_messagebox.h'),
    'struct SDL_Window;\ninline int SDL_ShowSimpleMessageBox(unsigned, const char*, const char*, SDL_Window*) { return 0; }\n');
  const C = join(OPENMW, 'components');
  const exe = build(join(base, 't'), ['-I', join(base, 'stub'), '-I', BOOST, join(TESTS, 'simlog_test.cpp'), join(C, 'debug', 'debugging.cpp'),
    join(C, 'debug', 'debuglog.cpp'), join(C, 'files', 'conversion.cpp'), join(C, 'crashcatcher', 'crashcatcher.cpp')]);
  const play = (mode: string, stall: number) => {
    const dir = join(base, mode);
    mkdirSync(dir);
    // No PATH: the crash handler looks for gdb, which would only cost time here.
    const run = spawnSync(exe, [dir, String(stall), mode], { encoding: 'utf8', timeout: 60_000, env: { TMPDIR: dir, PATH: '/nonexistent' } });
    const [worst, total] = readFileSync(join(dir, 'timing'), 'utf8').trim().split(' ').map(Number) as [number, number];
    const said = (text: string) => text.split('\n').filter((l) => l.includes('[mp]')).map((l) => l.replace(/^\[[^\]]*\] /, '').replace(/ x+$/, ''));
    return { run, worst, total, out: said(run.stdout), file: said(readFileSync(join(dir, 'arrived'), 'utf8')) };
  };
  const all = [...Array.from({ length: 400 }, (_, i) => `[mp] line ${i}`), '[mp] last words'];
  const complete = (what: string, got: string[]) => {
    assert.equal(got.length, all.length, `${what}: ${got.length} of ${all.length} lines`);
    assert.equal(got.findIndex((l, i) => l !== all[i]), -1, `${what}: in order`);
  };
  await t.test('while the game goes on', () => {
    const r = play('run', 2000);
    assert.equal(r.run.status, 0);
    assert.ok(r.worst < 500, `one line held the frame for ${Math.round(r.worst)} ms`);
    complete('the file', r.file); complete('stdout', r.out);
  });
  await t.test('when the program leaves by exit()', () => {
    const r = play('exit', 700);
    assert.equal(r.run.status, 0);
    complete('stdout', r.out);
    assert.ok(r.file.length >= all.length - 40, `the file: ${r.file.length} lines (the last FIFO of 4 KB dies with the stand-in disk)`);
  });
  await t.test('when it crashes: the last words before it are in both', () => {
    const r = play('crash', 700);
    assert.equal(r.run.signal, 'SIGKILL', 'the crash handler ended it');
    complete('stdout', r.out); complete('the file', r.file);
  });
});
