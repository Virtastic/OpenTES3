// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 1232 and 1233: A DOORWAY IS ONE BODY WIDE. One player who stood in it (reading, trading, away) kept
// every NPC in or out for as long as they stood there, and a stranger's companion left in it shut the players in.
// The engine's own avoidance and ObstacleCheck are compiled with the host c++ and walk at such a doorway, with the
// rule the physics asks (mwmp/bodypass.hpp). Skips when openmw/ is absent (the server image).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpDir } from './tmpdirs';
import { bystanderView } from '../src/core/worldstate';

const APPS = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const ACTORS = join(APPS, 'mwmechanics', 'actors.cpp');
const CXX = process.env.CXX || 'c++';
const src = existsSync(ACTORS) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = 'skip' in src ? src : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };
const read = (p: string) => readFileSync(join(APPS, p), 'utf8');
const STUBBED = ['apps/openmw/mwbase/environment.hpp', 'apps/openmw/mwbase/world.hpp', 'apps/openmw/mwworld/cellstore.hpp',
  'apps/openmw/mwworld/class.hpp', 'apps/openmw/mwworld/esmstore.hpp', 'apps/openmw/mwphysics/raycasting.hpp',
  'components/detournavigator/agentbounds.hpp', 'components/esm3/loaddoor.hpp', 'components/esm3/loadscpt.hpp',
  'components/misc/strings/algorithm.hpp', 'components/sceneutil/positionattitudetransform.hpp', 'osg/Vec3f'];
const REAL = ['mwmechanics/obstacle.cpp', 'mwmechanics/obstacle.hpp', 'mwmechanics/movement.hpp', 'mwmp/blockedwalk.hpp',
  'mwmp/bodypass.hpp', 'mwworld/movementdirection.hpp'];

test('findings 1232, 1233: people in a doorway keep nobody in or out, an enemy apart (host c++)', host, () => {
  const text = readFileSync(ACTORS, 'utf8');
  const from = text.indexOf('    void Actors::predictAndAvoidCollisions(');
  const to = text.indexOf('\n    }\n', from);
  assert.ok(from > 0 && to > from);
  const dir = tmpDir('doorway-');
  const put = (f: string, copy?: string) => {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    if (copy) copyFileSync(copy, join(dir, f)); else writeFileSync(join(dir, f), '#include "obstacle_stub.hpp"\n');
  };
  for (const f of STUBBED) put(f);
  for (const f of REAL) put(`apps/openmw/${f}`, join(APPS, f));
  writeFileSync(join(dir, 'actors_avoid.inc'), text.slice(from, to + 7));
  const exe = join(dir, 't');
  const cc = spawnSync(CXX, ['-std=c++20', '-O2', '-Wall', '-Wextra', '-I', join(APPS, 'mwmp', 'test'), '-I', dir, '-I', join(dir, 'apps', 'openmw'),
    '-o', exe, join(APPS, 'mwmp', 'test', 'doorway_test.cpp'), join(dir, 'apps', 'openmw', 'mwmechanics', 'obstacle.cpp')], { encoding: 'utf8' });
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 4000));
  const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 300_000 });
  assert.equal(run.status, 0, 'somebody walked into a wall');
  const lines = run.stdout.trim().split('\n');
  assert.deepEqual(lines.slice(0, 5), [
    'one player in the doorway: the NPC gets through before 0, now 300 of 300',
    'ten players: the NPC gets through before 0, now 300 of 300',
    'twenty, every second one a companion: the NPC gets through before 0, now 300 of 300',
    'an enemy in a fight walks through a player in the doorway: 0 of 300',
    "a player gets past a stranger's companion in the doorway before 0, now 300 of 300",
  ]);
  assert.ok(Number(/differ: (\d+)/.exec(lines[5]!)![1]) < 30, `with room to go round, people are gone round: ${lines[5]}`);
  // Finding 1755: an arrest needs the guard within 100 units. `before` = the rule left him out.
  const arrests = lines.slice(6).map((l) => /^(\d+) friends .* before (\d+), now (\d+) of 300$/.exec(l)!.slice(1).map(Number));
  assert.deepEqual(arrests.map((a) => a[0]), [0, 3, 6, 18, 30]);
  for (const [n, before, now] of arrests) {
    assert.equal(now, 300, `${n} friends round a wanted player: the guard came in ${now} of 300`);
    if (n! >= 18) assert.equal(before, 0, `${n} friends: the fault this is about`);
  }
});

test('findings 1232, 1233: the engine asks the rule for movement only, and both engines know who walks with a player', src, () => {
  const filter = read('mwphysics/phasefilter.hpp');
  srcMatch(filter, /MWMP::walksPast\(mine->getSide\(\), theirs->getSide\(\), MWMP::playerCollision\(\)\)/);
  srcMatch(filter, /return phasesCollide\(me, other\) && !bodiesPass\(me, other\);/);
  const physics = read('mwphysics/physicssystem.cpp');
  srcMatch(physics, /if \(MWMP::isSimPeer\(\)\)\s*\{\s*actor\.setCompanionBody\(MWMechanics::walksWithPlayer\(ptr\)\);\s*actor\.setHeldUp\(MWMP::isHeldUp\(ref\)\);\s*\}\s*else if \(MWMP::isClient\(\)\)\s*actor\.setCompanionBody\(MWMP::isPuppetCompanion\(ref\)\);/);
  srcMatch(physics, /updateSide\(ptr, \*physicActor\);/);
  srcMatch(read('mwmechanics/aipackage.cpp'), /MWMP::isSimPeer\(\) && mObstacleCheck\.isHeldUp\(\) && getTypeId\(\) != AiPackageTypeId::Combat\)\s*MWMP::noteHeldUp\(/);
  srcMatch(read('mwmp/luabindings.cpp'), /addInt\(running\.mWithPlayer \? 1 : 0\);/); // or the change is never sent (finding 610)
});

test('finding 1233: everybody hears that it walks with a player, its leader alone the package (OT3-530)', () => {
  assert.deepEqual(bystanderView('ActorDisposition', { ap: { t: 3, w: true } }), { ap: { t: -1, w: true } });
});
