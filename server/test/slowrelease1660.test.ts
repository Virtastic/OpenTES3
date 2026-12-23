// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1660 (OT3-2793): in the browser everything of a place left behind was deleted inside one frame of play. The
// rule that spreads it (components/sceneutil/slowrelease.hpp) is run on the host with a clock that counts the work.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OPENMW = join(import.meta.dirname, '..', '..', 'openmw');
const SCENEUTIL = join(OPENMW, 'components', 'sceneutil');
const here = existsSync(join(OPENMW, 'components'));
const cxx = here && spawnSync('g++', ['--version']).status === 0;

// A town: 3200 things of 20 microseconds each, 64 ms of work. One brings another with it when it goes.
const SIM = `#include "slowrelease.hpp"
#include <cstdio>
#include <memory>
static long now = 0, alive = 0;
struct Clock { using duration = std::chrono::microseconds; using rep = duration::rep; using period = duration::period;
  using time_point = std::chrono::time_point<Clock>; static time_point now() { return time_point(duration(::now)); } };
struct Thing; using Ref = std::shared_ptr<Thing>;
static SceneUtil::SlowRelease<Ref, Clock> held;
struct Thing { long cost; bool brings; Thing(long c, bool b = false) : cost(c), brings(b) { ++alive; }
  ~Thing() { now += cost; --alive; if (brings) { std::vector<Ref> v; v.push_back(std::make_shared<Thing>(20)); held.add(std::move(v)); } } };
static void play(const char* name, int things, long cost, int every) {
  long worst = 0, frames = 0, most = 0;
  for (int f = 0; f < 20000 && (alive || f == 0 || (every && f < 6000)); ++f) {
    if (f == 0 || (every && f % every == 0 && f < 6000)) { std::vector<Ref> v; for (int i = 0; i < things; ++i) v.push_back(std::make_shared<Thing>(cost, i == 0)); held.add(std::move(v)); }
    const long t = now; held.drain(); worst = std::max(worst, now - t); ++frames; most = std::max(most, long(held.getSize()));
  }
  std::printf("%s %ld %ld %ld %ld\\n", name, worst, frames, alive, most);
}
int main() {
  play("town", 3200, 20, 0);
  play("slow", 3200, 200, 0);
  play("travel", 3200, 200, 300);
  std::vector<Ref> v; v.push_back(std::make_shared<Thing>(1)); held.add(std::move(v)); held.clear(); std::printf("end %ld %zu\\n", alive, held.getSize());
}
`;

test('1660: what a town leaves behind goes a little every frame, and is gone before the next one', cxx ? {} : { skip: 'no g++ or no openmw/' }, () => {
  const dir = tmpDir('slowrelease-');
  writeFileSync(join(dir, 't.cpp'), SIM);
  const c = spawnSync('g++', ['-std=c++20', '-O1', '-I', SCENEUTIL, join(dir, 't.cpp'), '-o', join(dir, 't')], { encoding: 'utf8' });
  assert.equal(c.status, 0, c.stderr);
  const out = Object.fromEntries(spawnSync(join(dir, 't'), { encoding: 'utf8' }).stdout.trim().split('\n').map((l) => [l.split(' ')[0], l.split(' ').slice(1).map(Number)]));
  const [worst, frames, alive] = out['town'] as number[];
  assert.ok(worst! <= 1700, `64 ms of work: ${worst} us in the worst frame`);
  assert.ok(frames! <= 60, `gone after ${frames} frames`);
  assert.equal(alive, 0);
  // A machine ten times slower: 640 ms of work, still no long frame, and no pile when it goes from town to town every 10 s.
  assert.ok(out['slow']![0]! <= 4000, `${out['slow']![0]} us in the worst frame`);
  assert.equal(out['slow']![2], 0);
  assert.ok(out['travel']![0]! <= 5000 && out['travel']![3]! < 6400, `${out['travel']}`);
  assert.deepEqual(out['end'], [0, 0]);
});

test('1660: on the web the caches and the cells left behind go that way, and each frame lets some go', here ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const src = (...p: string[]) => readFileSync(join(OPENMW, ...p), 'utf8');
  for (const f of ['objectcache.hpp', 'multiobjectcache.cpp'])
    srcMatch(src('components', 'resource', f), /#ifdef __EMSCRIPTEN__\n(?:\s*\/\/[^\n]*\n)*\s*SceneUtil::leftBehind\(\)\.add\(std::move\(objectsToRemove\)\);[^\n]*\n#else\n\s*objectsToRemove\.clear\(\);\n#endif/);
  srcMatch(src('components', 'sceneutil', 'unrefqueue.cpp'), /#ifdef __EMSCRIPTEN__\n(?:\s*\/\/[^\n]*\n)*\s*leftBehind\(\)\.add\(std::move\(mObjects\)\);\n\s*return;\n#endif/);
  srcMatch(src('apps', 'openmw', 'engine.cpp'), /mUnrefQueue->flush\(\*mWorkQueue\);\n#ifdef __EMSCRIPTEN__\n\s*SceneUtil::leftBehind\(\)\.drain\(\);/);
});
