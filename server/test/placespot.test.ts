// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 518: AN ACTOR A SCRIPT PLACES BESIDE A PLAYER STANDS IN THE ROOM. Vanilla tries four
// directions and takes the first with no wall between (World::safePlaceObject). A multiplayer client only
// names the spot, the sim peer builds the body, and the client named the first choice untested: 128 u behind
// the sleeper for a Dark Brotherhood assassin, who fell for ever behind the wall of a Balmora house (live
// 2026-12-21). The rule is mwmp/placespot.hpp, used by the placement itself and by every spot that is named.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDir } from './tmpdirs';

const APPS = fileURLToPath(new URL('../../openmw/apps/openmw', import.meta.url));
const HPP = join(APPS, 'mwmp/placespot.hpp');
const read = (p: string) => readFileSync(join(APPS, p), 'utf8');
const skipEngine = existsSync(join(APPS, 'mwworld/worldimp.cpp')) ? false : 'engine sources absent (server-only copy)';

test('finding 518: the rule, compiled', { skip: skipEngine || (spawnSync('g++', ['--version']).status === 0 ? false : 'no g++') }, () => {
  const dir = tmpDir('placespot-');
  writeFileSync(join(dir, 't.cpp'), `#include "${HPP}"
#include <cstdio>
using namespace MWMP;
struct Room { float x0, x1, y0, y1; };
void say(const char* what, Room r, int direction, float distance, bool nearer, float yaw = 0.f) {
  int rays = 0;
  auto wall = [&](const SpotPoint& from, const SpotPoint& to) {
    ++rays;
    // The ray runs from the spot, 30 u up, to 20 u over the feet of who it is beside.
    if (from.z != 40.f || to.z != 30.f) std::printf("bad ray %g %g\\n", from.z, to.z);
    return from.x < r.x0 || from.x > r.x1 || from.y < r.y0 || from.y > r.y1;
  };
  const SpotPoint p = actorSpotBeside({ 0.f, 0.f, 10.f }, yaw, direction, distance, wall, nearer);
  std::printf("%s: %ld %ld %ld rays %d\\n", what, std::lround(p.x), std::lround(p.y), std::lround(p.z), rays);
}
int main() {
  const Room open{ -1000, 1000, -1000, 1000 }, bed{ -60, 400, -60, 400 }, closet{ -70, 70, -70, 70 }, coffin{ -10, 10, -10, 10 };
  say("open, in front", open, 0, 128, true);
  say("open, behind", open, 1, 128, true);
  say("open, left", open, 2, 128, true);
  say("open, right", open, 3, 128, true);
  say("open, behind, facing east", open, 1, 128, true, 1.5707963f);
  say("back to the wall: in front instead", bed, 1, 128, true);
  say("closet: nearer, not behind the wall", closet, 1, 128, true);
  say("closet, single player: as OpenMW does", closet, 1, 128, false);
  say("no room at all: on the spot", coffin, 1, 128, true);
}`);
  execFileSync('g++', ['-std=c++20', '-Wall', '-Werror', '-o', join(dir, 't'), join(dir, 't.cpp')]);
  assert.deepEqual(execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim().split('\n'), [
    'open, in front: 0 128 40 rays 1',
    'open, behind: 0 -128 40 rays 1',
    'open, left: -128 0 40 rays 1',
    'open, right: 128 0 40 rays 1',
    'open, behind, facing east: -128 0 40 rays 1',
    'back to the wall: in front instead: 0 128 40 rays 2',
    'closet: nearer, not behind the wall: 0 -64 40 rays 5',
    'closet, single player: as OpenMW does: -128 0 40 rays 4',
    'no room at all: on the spot: 0 0 40 rays 12',
  ]);
});

test('finding 518: the placement and every named spot go by the rule', { skip: skipEngine }, () => {
  const w = read('mwworld/worldimp.cpp');
  srcMatch(w, /osg::Vec3f World::spotBeside\([^)]*\) const\s*\{[\s\S]{0,120}?multiplayer = MWMP::isClient\(\) \|\| MWMP::isSimPeer\(\);[\s\S]{0,1000}?return multiplayer\s*&& !mPhysics[\s\S]{0,700}?MWMP::actorSpotBeside\([^;]*?wall, multiplayer\);/);
  srcMatch(w, /MWWorld::Ptr World::safePlaceObject\([\s\S]{0,900}?spotBeside\(referenceObject, direction, distance\)/);
  const t = read('mwscript/transformationextensions.cpp');
  const at = t.slice(t.indexOf('class OpPlaceAt '), t.indexOf('class OpRotate '));
  srcMatch(at, /const osg::Vec3f at = MWBase::Environment::get\(\)\.getWorld\(\)->spotBeside\(\s*actor, direction, distance\);[\s\S]{0,300}?recordScriptNote\(\{ "spawn"/);
  srcNoMatch(at, /orientation/); // the untested first choice
  const wait = read('mwgui/waitdialog.cpp');
  srcMatch(wait, /spotBeside\(player, 0, 220\.f\);[\s\S]{0,500}?note\.mPos\[2\] = at\.z\(\);\s*MWMP::recordScriptNote\(note\);/);
  srcNoMatch(wait, /std::sin\(pos\.rot\[2\]\) \* 220/);
  srcMatch(read('mwmp/luabindings.cpp'), /api\["spotBeside"\] = [\s\S]{0,700}?->spotBeside\(/); // mpQuestSpawn, on the peer
});

test('finding 519: the holder can ask what carries a body: nothing for one the engine does not move, a ray only for one in the air', { skip: skipEngine }, () => {
  const l = read('mwmp/luabindings.cpp');
  srcMatch(l, /api\["footing"\] = [\s\S]{0,500}?!world->isActorCollisionEnabled\(ptr\)\s*\|\| !MWMechanics::inSimProcessingRange\(ptr\)\)\s*return \{ sol::nullopt, false \};\s*bool carried = world->isOnGround\(ptr\);\s*if \(!carried\)[\s\S]{0,300}?castRay\(from, from - osg::Vec3f\(0\.f, 0\.f, 100000\.f\), \{ ptr \}, \{\},[\s\S]{0,200}?CollisionType_HeightMap\)[\s\S]{0,80}?return \{ carried, world->isSwimming\(ptr\) \};/);
});
