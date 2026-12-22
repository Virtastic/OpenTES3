// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1611 (finding 144): the walker's cliff guard. The sim peer's Dagoth Ur (dagoth_ur_2) chased a
// player standing at the Heart of Lorkhan, off his navmesh, and AiPackage::pathTo's last straight
// leg to the target walked him off Akulakhan's walkway into the lava: he died of the fall and the
// final fight was never played (s963 on 2cdbf4ea and f694ab05). mwmp/ledgeguard.hpp cuts such a leg
// at the first cliff; it is compiled with the host c++ and its driver (mwmp/test/ledgeguard_test.cpp)
// and run, and aipackage.cpp is pinned to use it on both straight legs. Skips when openmw/ is
// absent (the server image) or no host compiler is installed.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const MWMP = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp');
const HDR = join(MWMP, 'ledgeguard.hpp');
const DRIVER = join(MWMP, 'test', 'ledgeguard_test.cpp');
const PKG = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'aipackage.cpp');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const src = existsSync(PKG) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !existsSync(PKG) ? src : !existsSync(HDR) ? {} : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

test('OT3-1611: a straight leg is cut at the first cliff, not at a bank, stairs or a step up (host c++)', opts, () => {
  assert.ok(existsSync(HDR), 'mwmp/ledgeguard.hpp is missing: nothing stops a walker\'s straight leg at a cliff');
  const out = tmpDir('omw-ledge-');
  try {
    const exe = join(out, 'ledgeguard_test');
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-I', MWMP, '-o', exe, DRIVER],
      { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
    srcMatch(run.stdout, /\d+ checks, 0 failed/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('OT3-1611: AiPackage::pathTo cuts both straight legs for a walker (the fallback and the leg added to the target)', src, () => {
  const s = readFileSync(PKG, 'utf8');
  srcMatch(s, /#include "\.\.\/mwmp\/ledgeguard\.hpp"/);
  srcMatch(s, /MWMP::LedgeGuard::clampLeg\(/, 'clampWalk uses the guard');
  srcMatch(s, /getDistToNearestRayHit\([^;]*depth, true\)/, 'the water surface is a floor (a walker still wades after its target)');
  // The straight fallback (a single-point "straight" plan) is cut from the walker's position.
  srcMatch(s, /getLastPathSource\(\), "straight"\) == 0\);\s*if \(straight && !actorCanMoveByZ && !mLegYield\)\s*\{\s*if \(rebuilt\)\s*\{\s*const osg::Vec3f end = clampWalk\(actor, position, lastPos, mLegDrop\);/);
  // The leg added from a partial plan's end to the destination is cut, except for flyers and swimmers.
  srcMatch(s, /if \(actorCanMoveByZ\)\s*mPathFinder\.addPointToPath\(dest\);\s*else if \(!mLegCut && !mLegYield\)\s*\{\s*const osg::Vec3f end = clampWalk\(actor, lastPos, dest, mLegDrop\);/);
  // And the old unguarded append is gone.
  srcNoMatch(s, /if \(distance\(dest, lastPos\) > 100\)[^\n]*\n\s*mPathFinder\.addPointToPath\(\s*dest\)/);
});

// OT3-1611 review (finding 145). Two regressions in the first cut of the guard, and one gap:
//  - the edge was reported as an arrival: once the walker reached the cut leg's end the path was
//    "completed" and pathTo returned true, which finishes an AiTravel or AiEscort (GetAIPackageDone)
//    or a pursuit at the brink of the cliff instead of at its destination;
//  - the straight fallback was re-clamped on every reaction tick (4 a second, up to 64 rays each) for
//    every walker on it, and the web build sits on that fallback while its navmesh tiles build;
//  - AiCombat's side-step dodge moved a walker sideways with no cliff check at all.
const COMBAT = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'aicombat.cpp');
const HPP = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'aipackage.hpp');

test('OT3-1611 review: a walk cut at a cliff is never reported as an arrival', src, () => {
  const s = readFileSync(PKG, 'utf8');
  srcMatch(readFileSync(HPP, 'utf8'), /bool mLegCut = false;/);
  const hold = s.indexOf('if (!isDestReached && mLegCut && mPathFinder.getPath().empty())');
  const done = s.indexOf('if (isDestReached || mPathFinder.checkPathCompleted())');
  assert.ok(hold > 0 && hold < done, 'the cut-leg hold must come before the arrival check');
  srcMatch(s.slice(hold, done), /return false;/, 'standing at the edge is not "arrived"');
  srcMatch(s, /mTargetNotFound = false;\s*mLegCut = false;/, 'reset() forgets the cut');
});

test('OT3-1611 review: the guard casts its rays once per plan, not on every reaction tick', src, () => {
  const s = readFileSync(PKG, 'utf8');
  srcMatch(s, /mRotateOnTheRunChecks = 3;\s*rebuilt = true;\s*mLegCut = false;/, 'a rebuild marks the plan new');
  srcMatch(s, /if \(straight && !actorCanMoveByZ && !mLegYield\)\s*\{\s*if \(rebuilt\)\s*\{\s*const osg::Vec3f end = clampWalk\(actor, position, lastPos, mLegDrop\);/);
  // The straight leg to a destination in sight is guarded as well (a player across a chasm is in sight).
  srcMatch(s, /mPathFinder\.addPointToPath\(dest\);\s*losStraight = true;/);
  srcMatch(s, /\(losStraight \|\| std::strcmp\(mPathFinder\.getLastPathSource\(\), "straight"\) == 0\)/);
  srcMatch(s, /else if \(!mLegCut && !mLegYield\)\s*\{\s*const osg::Vec3f end = clampWalk\(actor, lastPos, dest, mLegDrop\);/);
});

test('OT3-1611 review: AiCombat never side-steps a walker off a cliff', src, () => {
  const s = readFileSync(COMBAT, 'utf8');
  srcMatch(s, /static bool isCliffToSide\(const MWWorld::Ptr& actor, float side\)\s*\{/);
  srcMatch(s, /if \(isCliffToSide\(actor, side\)\)\s*side = isCliffToSide\(actor, -side\) \? 0\.f : -side;/);
  srcMatch(s, /if \(side != 0\.f\)\s*\{\s*mMovement\.mPosition\[0\] = side;/);
  srcNoMatch(s, /mMovement\.mPosition\[0\] = Misc::Rng::rollProbability\(prng\) < 0\.5 \? 1\.0f : -1\.0f;/);
});

// OT3-1611 give-up (hotfix 11 proof, s1570 failed twice on 4c0a9004): an AiTravel NPC in Ebonheart
// stood 30 s 1317 u short of its destination and the peer never said 'cliff stand': a straight leg
// cut at the walker's own feet clears the path (mConstructed false), so checkPathCompleted() missed
// the stand, and the guard had no give-up at all.
test('OT3-1611 give-up: a walker stood at a cut edge gets the vanilla leg back, except over the void or a deep drop', src, () => {
  const s = readFileSync(PKG, 'utf8');
  const h = readFileSync(HPP, 'utf8');
  srcMatch(h, /MWMP::LedgeGuard::CutWait mCutWait;/);
  srcMatch(h, /bool mLegYield = false;/);
  srcNoMatch(s, /mLegCut && mPathFinder\.checkPathCompleted\(\)/, 'an empty, unconstructed path is a stand too');
  srcMatch(s, /if \(straight && !actorCanMoveByZ && !mLegYield\)/);
  srcMatch(s, /else if \(!mLegCut && !mLegYield\)/);
  srcMatch(s, /if \(mCutWait\.update\(\{ position\.x\(\), position\.y\(\), position\.z\(\) \}, duration, mLegDrop\)\)\s*\{[\s\S]{0,600}mLegYield = true;\s*mLegCut = false;/);
  srcMatch(s, /mCutStand\.clear\(\);\s*mCutWait\.clear\(\);\s*mLegYield = false;/, 'reset() forgets the yield');
  const g = readFileSync(HDR, 'utf8');
  srcMatch(g, /bool mayYield\(float drop\) const \{ return drop >= 0\.f && drop <= maxYieldDrop; \}/);
});

// Finding 1091: the guard and its wait also ran in the browser's single-player game, where the original walks on.
// Both probes are the server's simulator's only: elsewhere a leg comes back whole and a side is never a cliff.
test('finding 1091: single player walks as on the desktop: neither probe runs outside the sim peer', src, () => {
  const clamp = readFileSync(PKG, 'utf8').split('osg::Vec3f clampWalk(')[1]!.split('LedgeGuard::clampLeg(')[0]!;
  srcMatch(clamp, /^[^{]*\{(\s*\/\/[^\n]*)*\s*if \(!MWMP::isSimPeer\(\)\)\s*return to;/);
  const side = readFileSync(COMBAT, 'utf8').split('static bool isCliffToSide(const MWWorld::Ptr& actor, float side)\n')[1]!.split('castRay(')[0]!;
  srcMatch(side, /^\s*\{(\s*\/\/[^\n]*)*\s*if \(!MWMP::isSimPeer\(\)\)\s*return false;/);
});

// The straight line for a spot the navmesh has no way to (upstream has it only where there is no navmesh at all) was
// for the seconds in which the browser still builds the tiles. A wanderer took it at any time: through a wall, off a ledge.
test('finding 1091: a single-player wanderer with no way to its spot takes no straight line there', src, () => {
  const nav = readFileSync(join(ROOT, 'openmw/apps/openmw/mwmechanics/pathfinding.cpp'), 'utf8')
    .split('void PathFinder::buildPathByNavMesh(')[1]!.split('void PathFinder::buildPath(')[0]!.replace(/\/\/[^\n]*/g, '');
  srcMatch(nav, /case DetourNavigator::Status::FindPathOverPolygonsFailed:\s*if \(!MWMP::isSimPeer\(\)\s*&& !MWBase::Environment::get\(\)\.getWorld\(\)->getNavigator\(\)->hasPendingTiles\(\s*agentBounds, startPoint, endPoint\)\)\s*break;\s*\[\[fallthrough\]\];\s*case DetourNavigator::Status::NavMeshNotFound:\s*mPath\.push_back\(endPoint\);/);
});
