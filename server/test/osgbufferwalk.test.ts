// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1505: OSG keeps one set for every buffer size it has ever seen, and visited all of them on every frame to look for
// buffers to delete: 0.42 ms a frame after two minutes, 1.33 ms after half an hour of walking (4,594 sizes). Our patch keeps a
// list of the sets that have something to delete. The test drives OSG's own file, as shipped and as patched, through the same
// frames (wasm-build/osg-hosttest/bufferwalk.cpp): the same buffers go in the same frames and in the same order, and a frame
// without anything to delete visits no set. It needs the OSG sources (deps/, not in git) and a host g++, else it skips.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..');
const WB = join(ROOT, 'wasm-build');
const PATCH = join(WB, 'patches', 'osg-emscripten.patch');
const HOST = join(WB, 'osg-hosttest', 'bufferwalk.cpp');
const FILES = ['include/osg/BufferObject', 'src/osg/BufferObject.cpp'];
const wb = existsSync(PATCH) ? {} : { skip: 'wasm-build/ is not part of the server image' };

/** deps/ of this checkout or of the main one (a worktree has none). */
function depsDir(): string | null {
  const roots = [ROOT];
  const common = spawnSync('git', ['-C', ROOT, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' });
  if (common.status === 0) roots.push(dirname(String(common.stdout).trim()));
  return roots.map((r) => join(r, 'deps')).find((d) => existsSync(join(d, 'src', 'osg', '.git')) && existsSync(join(d, 'wasm64', 'include', 'osg', 'Config'))) ?? null;
}
const deps = Object.keys(wb).length ? null : depsDir();
const hasGxx = spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0;
const host = Object.keys(wb).length ? wb : !deps ? { skip: 'no OSG sources: wasm-build/fetch-deps.sh and build-deps.sh osg' } : !hasGxx ? { skip: 'no host g++' } : {};

/** The two files as OSG 3.6.5 ships them, and with our patch if asked; compiled with the driver and run. */
function play(patched: boolean): { trace: string[]; locks: Record<string, number> } {
  const dir = tmpDir('bufferwalk-');
  const osg = join(deps!, 'src', 'osg');
  for (const f of FILES) {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    writeFileSync(join(dir, f), execFileSync('git', ['-C', osg, 'show', `HEAD:${f}`], { maxBuffer: 1 << 24 }));
  }
  if (patched) execFileSync('git', ['apply', ...FILES.map((f) => `--include=${f}`), PATCH], { cwd: dir, env: { ...process.env, GIT_CEILING_DIRECTORIES: dirname(dir) } });
  const exe = join(dir, 'bufferwalk');
  const built = spawnSync('g++', ['-std=c++17', '-O1', '-w', '-pthread', '-ffunction-sections', '-fdata-sections', '-Wl,--gc-sections',
    '-I', join(dir, 'include'), '-I', dirname(HOST), '-I', join(deps!, 'wasm64', 'include'),
    HOST, join(dir, FILES[1]!), ...['Referenced.cpp', 'DeleteHandler.cpp', 'Observer.cpp'].map((f) => join(osg, 'src', 'osg', f)), '-o', exe],
  { encoding: 'utf8', maxBuffer: 1 << 24 });
  assert.equal(built.status, 0, `the host build failed:\n${String(built.stderr).split('\n').filter((l) => /error|undefined/.test(l)).slice(0, 12).join('\n')}`);
  const run = spawnSync(exe, [], { encoding: 'utf8', maxBuffer: 1 << 26, timeout: 60_000 });
  assert.equal(run.status, 0, `the driver ended with ${run.status ?? run.signal}`);
  return {
    trace: run.stdout.trim().split('\n'),
    locks: Object.fromEntries([...run.stderr.matchAll(/^locks, (.*): (\d+)$/gm)].map((x) => [x[1]!, Number(x[2])])),
  };
}

test('OT3-1505: a frame visits the buffer sets that have something to delete, and deletes what OSG deleted, when OSG deleted it', host, () => {
  const shipped = play(false), ours = play(true);

  // The measure works: OSG as shipped visits each of the 5,000 sets on every frame.
  assert.ok(Object.values(shipped.locks).length === 4 && Object.values(shipped.locks).every((n) => n >= 5000), JSON.stringify(shipped.locks));
  // Ours: one look at the list; for the one buffer, its set too.
  assert.equal(ours.locks['nothing to delete'], 1, JSON.stringify(ours.locks));
  assert.ok(ours.locks['one buffer to delete']! <= 3, JSON.stringify(ours.locks));
  assert.equal(ours.locks['the frame after'], 1);
  assert.equal(ours.locks['every size known and none in use'], 1);

  // The same deletions in the same frames, with short time, without time, with a pool limit and after the calls that empty all.
  assert.equal(ours.trace.length, shipped.trace.length);
  const differs = shipped.trace.findIndex((line, i) => line !== ours.trace[i]);
  assert.equal(differs, -1, `first difference\n  OSG:  ${shipped.trace[differs]?.slice(0, 300)}\n  ours: ${ours.trace[differs]?.slice(0, 300)}`);
  // Nothing is left behind.
  for (const what of ['all', 'end', 'threads', 'closed']) {
    srcMatch(ours.trace.find((l) => l.startsWith(`${what}:`)) ?? '', /; active 0 orphans 0 bytes 0 deletions \d+$/, what);
  }
});

test('OT3-1505: an OSG tree with an older patch is refused, not built without the list', wb, () => {
  srcMatch(readFileSync(join(WB, 'build-osg.sh'), 'utf8'), /grep -q '_setsToFlush' "\$SRC\/include\/osg\/BufferObject"[\s\S]{0,400}exit 1[\s\S]*emcmake cmake/);
  srcMatch(readFileSync(join(WB, 'fetch-deps.sh'), 'utf8'), /apply -R --check "\$ROOT\/wasm-build\/patches\/osg-emscripten\.patch"[\s\S]{0,500}exit 1/);
});
