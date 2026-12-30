// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2513: the generated normal and gloss maps are made on a thread of their own. They were made on the main
// thread, 10 to 30 ms each, one and then a rest of several frames, and not at all on a device under the
// tier's frame target: on high a player under 55 fps never got one. Checks: the thread itself on the host
// (wasm-build/mapworker-hosttest, also under ThreadSanitizer when g++ has it), that the main thread never
// waits for it, and that the store uses it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..');
const RES = join(ROOT, 'openmw', 'components', 'resource');
const engine = existsSync(join(RES, 'imagemanager.cpp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const hasGxx = spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0;
const host = Object.keys(engine).length ? engine : hasGxx ? {} : { skip: 'no host g++' };

function build(exe: string, extra: string[]) {
  execFileSync('g++', ['-std=c++20', '-O2', '-Wall', '-Wextra', '-Werror', '-pthread', ...extra, '-I', join(ROOT, 'openmw'),
    join(ROOT, 'wasm-build', 'mapworker-hosttest', 'test.cpp'), ...['mapworker', 'normalgen', 'normalgenold', 's3tcdecode'].map((f) => join(RES, `${f}.cpp`)), '-o', exe],
  { stdio: ['ignore', 'pipe', 'pipe'] });
}

test('OT3-2513: the maps\' thread: every job comes back once and equal, bad bytes give none, ending does not wait', host, (t) => {
  const exe = join(tmpDir('mapworker-'), 'mapworker');
  build(exe, []);
  const run = spawnSync(exe, [], { encoding: 'utf8', maxBuffer: 1 << 20 });
  assert.equal(run.status, 0, String(run.stdout).slice(-2000));
  srcMatch(String(run.stdout), /^0 failure\(s\)$/m);
  try { build(`${exe}-tsan`, ['-fsanitize=thread', '-g']); } catch { t.diagnostic('no ThreadSanitizer here'); return; }
  const tsan = spawnSync(exe + '-tsan', [], { encoding: 'utf8', maxBuffer: 1 << 22 });
  if (/unexpected memory mapping|failed to intercept/.test(String(tsan.stderr))) { t.diagnostic('ThreadSanitizer cannot run on this kernel'); return; }
  assert.equal(/WARNING: ThreadSanitizer/.test(String(tsan.stderr)), false, String(tsan.stderr).slice(0, 3000));
  assert.equal(tsan.status, 0, String(tsan.stderr).slice(0, 2000));
});

test('OT3-2513: the main thread never waits for the maps\' thread, and the thread touches nothing of the engine', engine, () => {
  const w = readFileSync(join(RES, 'mapworker.cpp'), 'utf8');
  const main = w.slice(w.indexOf('bool MapWorker::submit('));
  assert.equal((main.match(/std::try_to_lock/g) ?? []).length, 2, 'submit and collect only try the lock');
  srcNoMatch(main, /lock_guard|\.wait\(/);
  srcNoMatch(w, /\.join\(\)/, 'a join could wait for a thread the browser has not started');
  srcNoMatch(w, /Log\(|VFS|osg/, 'no log, file or engine object on the thread');
  const link = readFileSync(join(ROOT, 'wasm-build', 'link-openmw.sh'), 'utf8');
  srcMatch(link, /-sPTHREAD_POOL_SIZE=9 /, 'one more than before: it must not take the place of a thread the main thread waits for');
});

test('OT3-2513: the store hands diffuses to the thread, a few at once, one on a slow frame', engine, () => {
  const g = readFileSync(join(RES, 'generatedmaps.cpp'), 'utf8');
  const upd = g.slice(g.indexOf('bool GeneratedMaps::update('), g.indexOf('GeneratedMaps::prepare('));
  const rule = /const std::size_t most = ([^;]+);/.exec(upd)?.[1] ?? '0'; // the engine's own expression, worked out here
  const most = new Function('frameMs', 'mConfig', 'kMostInFlight', `return ${rule};`) as (ms: number, c: unknown, k: number) => number;
  assert.deepEqual([10, 20, 21, 40, 41, 200].map((ms) => most(ms, { mFrameMsTarget: 20 }, 4)), [4, 4, 1, 1, 0, 0], 'none on frames of more than twice the target');
  srcMatch(upd, /if \(mWorker\.submit\(\*mJob\)\)\s*mJob\.reset\(\);/, 'a job the worker did not take is kept for the next frame');
  srcNoMatch(g, /NormalGen::(Old::)?generate/, 'nothing is generated on the main thread');
  srcMatch(g, /if \(!image\)[^\n]*\n\s*return std::nullopt;\s*MapJob job;/, 'finding 1350: a texture cut off mid-read is not refused for good');
  const keep = g.slice(g.indexOf('bool GeneratedMaps::keep('), g.indexOf('void GeneratedMaps::evictTo('));
  srcMatch(keep, /mQueuedSet\.erase\(diffuse\);/, 'queued until it is held: a second object does not queue it again');
});
