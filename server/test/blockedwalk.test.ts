// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 523: A WALKER THAT IS STUCK GETS ROUND WHAT STOPS IT. The engine has seven ways to step aside and
// always took the seventh; near any closed door, a house door included, it took none; and of two doors
// within reach it only ever tried to open the first of the cell's list. mwmechanics/obstacle.cpp itself is compiled with
// the host c++ (against mwmp/test/obstacle_stub.hpp) and walks beside the file as it was before
// (obstacle_before523.hpp): a blocked walker gets round, never over an edge, into deep water or into lava, and one that
// is not blocked walks the same frame by frame. Skips when openmw/ is absent (the server image).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpDir } from './tmpdirs';

const APPS = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const MWMP = join(APPS, 'mwmp');
const CXX = process.env.CXX || 'c++';
const src = existsSync(join(APPS, 'mwmechanics', 'obstacle.cpp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = 'skip' in src ? src : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };
const read = (p: string) => readFileSync(join(APPS, p), 'utf8');

const STUBBED = ['apps/openmw/mwbase/environment.hpp', 'apps/openmw/mwbase/world.hpp', 'apps/openmw/mwworld/cellstore.hpp',
  'apps/openmw/mwworld/class.hpp', 'apps/openmw/mwworld/esmstore.hpp', 'apps/openmw/mwphysics/raycasting.hpp',
  'components/detournavigator/agentbounds.hpp', 'components/esm3/loaddoor.hpp', 'components/esm3/loadscpt.hpp',
  'components/misc/strings/algorithm.hpp', 'components/sceneutil/positionattitudetransform.hpp', 'osg/Vec3f'];
const REAL = ['mwmechanics/obstacle.cpp', 'mwmechanics/obstacle.hpp', 'mwmechanics/movement.hpp', 'mwmp/blockedwalk.hpp',
  'mwworld/movementdirection.hpp'];

test('finding 523: the engine\'s own code beside what it was: blocked walkers get round, the others walk as before (host c++)', host, () => {
  assert.ok(existsSync(join(MWMP, 'blockedwalk.hpp')), 'mwmp/blockedwalk.hpp is missing: a stuck walker steps left and forward for good');
  const dir = tmpDir('blockedwalk-');
  const put = (f: string, copy?: string) => {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    if (copy) copyFileSync(copy, join(dir, f)); else writeFileSync(join(dir, f), '#include "obstacle_stub.hpp"\n');
  };
  for (const f of STUBBED) put(f);
  for (const f of REAL) put(`apps/openmw/${f}`, join(APPS, f));
  const exe = join(dir, 't');
  const cc = spawnSync(CXX, ['-std=c++20', '-O2', '-Wall', '-Wextra', '-I', join(MWMP, 'test'), '-I', dir, '-I', join(dir, 'apps', 'openmw'),
    '-o', exe, join(MWMP, 'test', 'blockedwalk_test.cpp'), join(dir, 'apps', 'openmw', 'mwmechanics', 'obstacle.cpp')], { encoding: 'utf8' });
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 4000));
  const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 300_000 });
  assert.deepEqual((run.stdout || '').trim().split('\n'), [
    'crate, a wall on its left: before stuck, now arrives',
    'crate, a wall on its right: before arrives, now arrives',
    'person in the middle of a bridge: before arrives, now arrives',
    'the same on a bridge with a hand of room: before arrives, now arrives',
    'person on a walkway with a corner: before arrives, now arrives',
    'streets, now: over an edge 0, into deep water 0, into lava 0',
    'streets: stuck now less than 200 times: yes', // finding 1231
    'not blocked, 2000 open roads and over 200 with posts, over 500000 frames: walks that differ in any frame: 0',
    'a shopkeeper pushed against a wall is never further from the counter than 170 u: yes',
    'doors: before beside, now beside, asked for the one ahead ahead',
    'in turn: 0 1 2 3 4 5 6 0',
    'none: 7',
  ], run.stderr);
});

test('finding 523: a walker plans again from where the step has taken it, and a wanderer stays where it wanders', src, () => {
  srcMatch(read('mwmechanics/aipackage.cpp'), /if \(mObstacleCheck\.takeSteppedAside\(\) && getTypeId\(\) != AiPackageTypeId::Wander\)\s*\{\s*mPathFinder\.clearPath\(\);\s*mLegCut = false;[\s\S]{0,200}?return false;/);
  srcMatch(read('mwmechanics/aipackage.cpp'), /mObstacleCheck\.update\([^;]*return mayStepAsideTo\(position, to\);/);
  srcMatch(read('mwmechanics/aiwander.cpp'), /bool AiWander::mayStepAsideTo\([\s\S]{0,200}?MWMP::staysNearHome\(/);
});

test('finding 523: the door a walker opens is the one in its way, and only that one keeps it from stepping aside', src, () => {
  const a = read('mwmechanics/aipackage.cpp');
  srcMatch(a, /getNearbyDoor\(actor, distance, \[&\]\(const MWWorld::Ptr& door\) \{\s*return !door\.getCellRef\(\)\.getTeleport\(\) && isDoorOnTheWay\(actor, door, nextPathPoint\);/);
  srcMatch(a, /AiPackage::openDoors\([\s\S]{0,300}?= getDoorOnTheWay\(actor, mPathFinder\.getPath\(\)\.front\(\)\);/);
  srcMatch(a, /AiPackage::evadeObstacles\([\s\S]{0,300}?getDoorOnTheWay\([\s\S]{0,200}?openDoors\(actor\);\s*\}\s*else\s*\{\s*mObstacleCheck\.takeEvasiveAction/);
  srcNoMatch(a, /getNearbyDoor\(actor, distance\)/); // the first door of the list
  srcMatch(read('mwmechanics/obstacle.cpp'), /if \(mWanted && !mWanted\(ptr\)\)\s*return true;\s*mResult = ptr;/);
});
