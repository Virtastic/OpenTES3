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
    assert.match(run.stdout, /\d+ checks, 0 failed/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('OT3-1611: AiPackage::pathTo cuts both straight legs for a walker (the fallback and the leg added to the target)', src, () => {
  const s = readFileSync(PKG, 'utf8');
  assert.match(s, /#include "\.\.\/mwmp\/ledgeguard\.hpp"/);
  assert.match(s, /MWMP::LedgeGuard::clampLeg\(/, 'clampWalk uses the guard');
  assert.match(s, /getDistToNearestRayHit\([^;]*depth, true\)/, 'the water surface is a floor (a walker still wades after its target)');
  // The straight fallback (a single-point "straight" plan) is cut from the walker's position.
  assert.match(s, /getLastPathSource\(\), "straight"\) == 0;\s*if \(straight && !actorCanMoveByZ\)\s*\{\s*const osg::Vec3f end = clampWalk\(position, lastPos\);/);
  // The leg added from a partial plan's end to the destination is cut, except for flyers and swimmers.
  assert.match(s, /if \(actorCanMoveByZ\)\s*mPathFinder\.addPointToPath\(dest\);\s*else\s*\{\s*const osg::Vec3f end = clampWalk\(lastPos, dest\);/);
  // And the old unguarded append is gone.
  assert.doesNotMatch(s, /if \(distance\(dest, lastPos\) > 100\)[^\n]*\n\s*mPathFinder\.addPointToPath\(\s*dest\)/);
});
