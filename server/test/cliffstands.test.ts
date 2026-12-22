// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1611 observability: the peer's 'cliff stand' line (aipackage.cpp) is parsed and counted by the
// server (core/cliffstands.ts, opentes3_cliff_stands_total). The engine's threshold and rate limit
// are tested by the host C++ driver (mwmp/test/ledgeguard_test.cpp, via ledgeguard.test.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCliffStand, packageLabel } from '../src/core/cliffstands';

const ROOT = join(import.meta.dirname, '..', '..');
const PKG = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'aipackage.cpp');

test('OT3-1611: a peer cliff-stand line parses into actor, spot, target distance, drop and package', () => {
  const s = parseCliffStand('[mp] cliff stand on peer: "dagoth_ur_2" stood 20 s at (-40,3280,-200), target 590 u, drop 3000 u, package 3');
  assert.deepEqual(s, { actor: 'dagoth_ur_2', stoodSecs: 20, x: -40, y: 3280, z: -200, targetDist: 590, drop: 3000, pkg: 3 });
  assert.equal(packageLabel(s!.pkg), 'follow');
  // Escaped quotes (as the supervisor may hand them on) and no ground found (drop -1).
  const v = parseCliffStand('[I] [mp] cliff stand on peer: \\"ordinator_wander\\" stood 81 s at (1,2,3), target 4000 u, drop -1 u, package 1');
  assert.equal(v?.actor, 'ordinator_wander');
  assert.equal(v?.drop, -1);
  assert.equal(packageLabel(v!.pkg), 'travel');
  assert.equal(parseCliffStand('[mp] escort stall on peer: "x" stood 5 s at (0,0,0)'), null);
  assert.equal(packageLabel(42), 'other');
});

test('OT3-1611: the server counts every cliff-stand line from the peer', () => {
  const s = readFileSync(join(import.meta.dirname, '..', 'src', 'server.ts'), 'utf8');
  srcMatch(s, /const stand = parseCliffStand\(text\);\s*if \(stand\) \{\s*metrics\.cliffStands\.inc\(\{ package: packageLabel\(stand\.pkg\) \}\);/);
  const m = readFileSync(join(import.meta.dirname, '..', 'src', 'metrics.ts'), 'utf8');
  srcMatch(m, /cliffStands: reg\(new Counter\('opentes3_cliff_stands_total'/);
});

test('OT3-1611: the engine says the line the server parses, after 20 s, rate limited per walker', existsSync(PKG) ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const s = readFileSync(PKG, 'utf8');
  srcMatch(s, /if \(MWMP::isSimPeer\(\) && mCutStand\.update\(\{ position\.x\(\), position\.y\(\), position\.z\(\) \}, duration\)\)\s*Log\(Debug::Info\) << "\[mp\] cliff stand on peer: "/);
  for (const piece of ['" stood "', '" s at ("', '"), target "', '" u, drop "', '" u, package "']) assert.ok(s.includes(piece), piece);
  // Only at the cut edge: any other outcome restarts the stand.
  srcMatch(s, /return false;\s*\}\s*mCutStand\.clear\(\);\s*mCutWait\.clear\(\);\s*if \(isDestReached\)\s*mLegYield = false;\s*if \(isDestReached \|\| mPathFinder\.checkPathCompleted\(\)\)/);
  const hdr = readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp', 'ledgeguard.hpp'), 'utf8');
  srcMatch(hdr, /float minSecs = 20\.f;\s*float every = 60\.f;/);
});
