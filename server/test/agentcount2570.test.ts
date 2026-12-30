// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2570: the simulator built a navmesh of the outdoors for every size of creature in the rooms it only holds,
// which nothing plans over, and took a body out of its count by another size than it was put in with once it had walked
// between two loaded places. navrooms.hpp is compiled with the host c++ and run; the callers are pinned. Skips when
// openmw/ is absent (the server image).

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const MWMP = join(APP, 'mwmp');
const CXX = process.env.CXX || 'c++';
const src = existsSync(join(MWMP, 'navrooms.hpp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const host = 'skip' in src ? src : haveCxx ? {} : { skip: `no host C++ compiler (${CXX})` };
const read = (...p: string[]) => readFileSync(join(APP, ...p), 'utf8');
/** The body of a function, from its first mention to the end of it. */
const body = (s: string, sig: string) => {
  const at = s.indexOf(sig);
  assert.ok(at > 0, sig);
  return s.slice(at, s.indexOf('\n    }\n', at));
};

test('finding 2570: a held room asks for no mesh, and a body goes out of the count as it went in (host c++)', host, () => {
  const out = tmpDir('omw-agentcount-');
  try {
    const play = (name: string, ...defs: string[]) => {
      const exe = join(out, name);
      const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', ...defs, '-I', MWMP, '-o', exe,
        join(MWMP, 'test', 'navagents_test.cpp')], { encoding: 'utf8' });
      assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
      return spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    };
    const run = play('navagents_test');
    assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
    srcMatch(run.stdout, /13 checks, 0 failed/);
    // The same story counted the old way: both faults show, each by its own check.
    const old = play('navagents_old', '-DOLD_COUNT');
    assert.equal(old.status, 1);
    srcMatch(old.stdout, /FAIL five sizes in a held room/);
    srcMatch(old.stdout, /FAIL and gone there: the guard keeps the mesh/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('finding 2570: every body is counted in one place only, by the room it is in', src, () => {
  const world = read('mwworld', 'worldimp.cpp');
  const scene = read('mwworld', 'scene.cpp');
  // Nobody asks the navigator past the count.
  for (const s of [world, scene]) assert.equal(/[nN]avigator(\.|->)(add|remove)Agent\(/.test(s), false);
  srcMatch(body(world, 'void World::updateNavigatorAgent('),
    /MWMP::inNavmesh\([\s\S]*wanted = getPathfindingAgentBounds\(ptr\);[\s\S]*MWMP::countAgent\(\*mNavigator, actor->navigatorAgent\(\), wanted\)/);
  srcMatch(body(scene, 'void addObject(const MWWorld::Ptr& ptr, MWWorld::World& world, const MWPhysics'),
    /else if \(physics\.getActor\(ptr\)\)\s*world\.updateNavigatorAgent\(ptr\);/);
});

test('finding 2570: taken out before the physics body goes, and counted anew after a change of place or size', src, () => {
  const world = read('mwworld', 'worldimp.cpp');
  const scene = read('mwworld', 'scene.cpp');
  const before = (s: string, a: string, b: string) => {
    const i = s.indexOf(a);
    assert.ok(i >= 0 && s.indexOf(b, i) > i, `${a} before ${b}`);
  };
  before(body(scene, 'void Scene::unloadCell('), 'removeNavigatorAgent(ptr)', 'mPhysics->remove(ptr)');
  before(body(scene, 'void Scene::removeObjectFromScene('), 'removeNavigatorAgent(ptr)', 'mPhysics->remove(ptr)');
  before(body(world, 'void World::setupPlayer('), 'removeNavigatorAgent(', 'mPhysics->remove(');
  before(body(world, 'void World::renderPlayer('), 'removeNavigatorAgent(', 'mPhysics->remove(');
  before(body(world, 'void World::renderPlayer('), 'mPhysics->addActor(', 'updateNavigatorAgent(');
  before(body(world, 'void World::scaleObject('), 'updateObjectScale(ptr)', 'updateNavigatorAgent(ptr)');
  srcMatch(world, /mPhysics->updatePtr\(ptr, newPtr\);\s*updateNavigatorAgent\(newPtr\);/);
  srcMatch(body(scene, 'void Scene::changePlayerCell('), /mPhysics->updatePtr\(old, player\);\s*mWorld\.updateNavigatorAgent\(player\);/);
});
