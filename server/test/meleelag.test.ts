// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1081: a player's swing is resolved on the sim peer, from the avatar's position and facing,
// against actors the player saw a stream delay ago. Live 2026-12-01 had swings refused as "reach"
// and "behind"/"angleXY" at 20-26 u from a guard. mwmp/meleelag.hpp forgives that lag, within a
// bound: the slack (24 u + the target's speed x 0.25 s, at most 64 u) is added to the weapon's reach,
// and a target within the slack of the vanilla arc counts. With slack 0 both tests are vanilla's
// exactly. Compiled with the host c++. The wiring checks pin that combat.cpp's getHitContact and
// npc.cpp's reach recheck use it for avatars only.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const MWMP = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp');
const HDR = join(MWMP, 'meleelag.hpp');
const COMBAT = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'combat.cpp');
const NPC = join(ROOT, 'openmw', 'apps', 'openmw', 'mwclass', 'npc.cpp');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const srcOpts = existsSync(COMBAT) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !existsSync(HDR)
  ? { skip: 'openmw/ is not part of the server image' }
  : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

const DRIVER = `
#include "meleelag.hpp"
#include <cmath>
#include <cstdio>
static int checks = 0, failed = 0;
#define CHECK(c) do { ++checks; if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
int main()
{
    using MWMP::inMeleeArc;
    using MWMP::meleeLagSlack;
    // The slack: 24 u standing, the target's motion over 0.25 s on top, never more than 64 u.
    CHECK(meleeLagSlack(0.f) == 24.f);
    CHECK(std::abs(meleeLagSlack(100.f) - 49.f) < 1e-4f); // a walking NPC
    CHECK(meleeLagSlack(400.f) == 64.f); // a running one: capped
    CHECK(meleeLagSlack(-5.f) == 24.f && meleeLagSlack(NAN) == 24.f);
    const float sinHalf = 60.f / 90.f; // fCombatAngleXY 60: about 41.8 degrees each side
    // Facing +y. Vanilla's own test with no slack: in front and inside the wedge.
    CHECK(inMeleeArc(0.f, 100.f, 0.f, 1.f, sinHalf, 0.f));
    CHECK(inMeleeArc(60.f, 100.f, 0.f, 1.f, sinHalf, 0.f)); // ~31 degrees
    CHECK(!inMeleeArc(100.f, 60.f, 0.f, 1.f, sinHalf, 0.f)); // ~59 degrees: vanilla's angleXY
    CHECK(!inMeleeArc(0.f, -20.f, 0.f, 1.f, sinHalf, 0.f)); // behind
    CHECK(!inMeleeArc(20.f, 0.f, 0.f, 1.f, sinHalf, 0.f)); // square to the side: vanilla's "behind" (dot 0)
    // The live case: a guard 20-26 u away, just off the arc or a hair behind: the lag forgives it.
    CHECK(inMeleeArc(22.f, 4.f, 0.f, 1.f, sinHalf, 24.f));
    CHECK(inMeleeArc(10.f, -8.f, 0.f, 1.f, sinHalf, 24.f));
    // ...but not a target well behind, nor far off the arc: the bound holds.
    CHECK(!inMeleeArc(0.f, -40.f, 0.f, 1.f, sinHalf, 24.f));
    CHECK(!inMeleeArc(150.f, 20.f, 0.f, 1.f, sinHalf, 24.f)); // ~82 degrees at 150 u: about 88 u off the edge
    CHECK(!inMeleeArc(100.f, 60.f, 0.f, 1.f, sinHalf, 24.f)); // 59 degrees at 117 u: 34.5 u off the edge
    CHECK(inMeleeArc(100.f, 60.f, 0.f, 1.f, sinHalf, 36.f));
    // Any facing: the same geometry rotated (facing +x).
    CHECK(inMeleeArc(100.f, 0.f, 1.f, 0.f, sinHalf, 0.f) && !inMeleeArc(-30.f, 0.f, 1.f, 0.f, sinHalf, 24.f));
    // On top of the attacker: only with slack.
    CHECK(inMeleeArc(0.f, 0.f, 0.f, 1.f, sinHalf, 24.f) && !inMeleeArc(0.f, 0.f, 0.f, 1.f, sinHalf, 0.f));
    // OT3-1416 (gate 169dd1e1, s109/s118): a friend's avatar overlapping the swinger (-50 u, in only
    // through the slack) never outranks the creature both hit at 60 u inside vanilla's arc, in
    // either order of the actor list; among equals the nearer wins, as vanilla.
    using MWMP::meleeContactBetter;
    CHECK(meleeContactBetter(true, 60.f, true, false, -50.f)); // forager after the friend: it wins
    CHECK(!meleeContactBetter(false, -50.f, true, true, 60.f)); // friend after the forager: it loses
    CHECK(meleeContactBetter(false, -50.f, false, false, 0.f)); // nothing better: the slack still serves
    CHECK(meleeContactBetter(true, 40.f, true, true, 60.f) && !meleeContactBetter(true, 70.f, true, true, 60.f));
    CHECK(meleeContactBetter(false, 10.f, true, false, 30.f) && !meleeContactBetter(false, 30.f, true, false, 10.f));
    std::printf("%d checks, %d failed\\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
`;

test('OT3-1081: an avatar\'s swing forgives the lag it was aimed through, within 64 u, and vanilla is unchanged at slack 0', opts, () => {
  const dir = tmpDir('meleelag-');
  try {
    writeFileSync(join(dir, 'main.cpp'), DRIVER);
    const bin = join(dir, 'a.out');
    const cc = spawnSync(CXX, ['-std=c++17', '-I', MWMP, join(dir, 'main.cpp'), '-o', bin], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr);
    const run = spawnSync(bin, [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout + run.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('OT3-1081: getHitContact and the hit\'s reach recheck use the slack for avatars only', srcOpts, () => {
  const cc = readFileSync(COMBAT, 'utf8');
  const slackFn = cc.slice(cc.indexOf('float avatarMeleeSlack('), cc.indexOf('bool isInMeleeReach('));
  srcMatch(slackFn, /attacker == getPlayer\(\)\s*\|\| !MWMP::isAvatar\(attacker\.getCellRef\(\)\.getRefNum\(\)\)\)\s*return 0\.f;/);
  srcMatch(slackFn, /MWMP::meleeLagSlack\(target\.getClass\(\)\.getCurrentSpeed\(target\)\)/);
  const contact = cc.slice(cc.indexOf('std::pair<MWWorld::Ptr, osg::Vec3f> getHitContact('), cc.indexOf('bool friendlyHit('));
  srcMatch(contact, /const float slack = whyNot \? avatarMeleeSlack\(actor, target\) : 0\.f;/);
  srcMatch(contact, /!isInMeleeReach\(actor, target, reach \+ slack\)/);
  srcMatch(contact, /MWMP::inMeleeArc\(actorToTargetRaw\.x\(\), actorToTargetRaw\.y\(\), actorDirXY\.x\(\), actorDirXY\.y\(\),\s*fCombatAngleXY, slack\)/);
  // OT3-1416: the contact is ranked vanilla-first, so the slack never steals a blow from a body in plain reach.
  srcMatch(contact, /const bool inVanilla = !behind && !wide && isInMeleeReach\(actor, target, reach\);/);
  srcMatch(contact, /MWMP::meleeContactBetter\(inVanilla, dist, !result\.isEmpty\(\), !lagged, minDist\)/);
  srcNoMatch(contact, /dist >= minDist \|\|/);
  // whyNot is the avatar test (an NPC's swing keeps slack 0 and vanilla's checks).
  srcMatch(contact, /const bool whyNot = actor != getPlayer\(\) && MWMP::isAvatar\(actor\.getCellRef\(\)\.getRefNum\(\)\);/);
  const npc = readFileSync(NPC, 'utf8');
  srcMatch(npc, /MWMechanics::getMeleeWeaponReach\(ptr, weapon\) \+ MWMechanics::avatarMeleeSlack\(ptr, victim\)\)\)\s*\{\s*say\("out of reach"\);/);
});
