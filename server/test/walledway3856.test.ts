// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 3856: in a room the sim peer only holds, a walker takes the room's path grid, also when its nearest point lies
// behind a wall. Ignatius Flaccus's two robots walked against their force field and never met; the wager stood still.
// walledway.hpp is compiled with the host c++ and run; the caller is pinned. Skips when openmw/ is absent.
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
const src = existsSync(join(APP, 'mwmechanics', 'pathfinding.cpp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = 'skip' in src ? src : spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };

test('finding 3856: a grid behind a wall is left for the straight way, and only then (host c++)', host, () => {
  const out = tmpDir('omw-walledway-');
  try {
    const exe = join(out, 'walledway_test');
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-I', MWMP, '-o', exe, join(MWMP, 'test', 'walledway_test.cpp')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
    srcMatch(run.stdout, /13 checks, 0 failed/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('finding 3856: buildPath asks it of the grid\'s way, on the sim peer, in a room that is not in the navmesh', src, () => {
  const s = readFileSync(join(APP, 'mwmechanics', 'pathfinding.cpp'), 'utf8');
  const at = s.indexOf('void PathFinder::buildPath(');
  const f = s.slice(at, s.indexOf('\n    }\n', at));
  const grid = f.indexOf('buildPathByPathgridImpl('), ask = f.indexOf('leadsIntoWall('), straight = f.lastIndexOf('mLastSource = "straight"');
  assert.ok(grid > 0 && ask > grid && straight > ask, 'the grid\'s way is not looked at');
  srcMatch(f, /MWMP::isSimPeer\(\)\s*&& !MWMP::inNavmesh\(true, mCell->getCell\(\)->isExterior\(\), mCell\)\s*&& leadsIntoWall\(actor, startPoint, mPath\.front\(\), endPoint\)\)\s*mPath\.clear\(\);/);
});
