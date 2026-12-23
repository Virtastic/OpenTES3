// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1324: who asked whether tiles were still being built read every queued tile of every body size, under the lock
// of the builders. Finding 1325: with players in five places or more a far goal was planned to a point past the tiles.
// The two headers are compiled with the host c++ and run; the callers are pinned. Skips when openmw/ is absent.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const OPENMW = join(import.meta.dirname, '..', '..', 'openmw');
const NAV = join(OPENMW, 'components', 'detournavigator');
const CXX = process.env.CXX || 'c++';
const src = existsSync(join(NAV, 'navigatorimpl.cpp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const host = 'skip' in src ? src : haveCxx ? {} : { skip: `no host C++ compiler (${CXX})` };

test('findings 1324, 1325: a look at the queue is short, and a far goal is planned within the tiles (host c++)', host, () => {
  const out = tmpDir('omw-navreview-');
  try {
    const exe = join(out, 'navreview_test');
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-I', NAV, '-o', exe,
      join(OPENMW, 'apps', 'openmw', 'mwmp', 'test', 'navreview_test.cpp')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
    srcMatch(run.stdout, /10 checks, 0 failed/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('findings 1324, 1325: the navigator uses both', src, () => {
  const updater = readFileSync(join(NAV, 'asyncnavmeshupdater.cpp'), 'utf8');
  const at = updater.indexOf('bool AsyncNavMeshUpdater::hasPendingTiles(');
  const f = updater.slice(at, updater.indexOf('\n    }\n', at));
  srcMatch(f, /hasTileInRange\(mPushed, agentBounds, min, max\)/);
  srcMatch(f, /hasTileInRange\(\*mProcessingTiles\.lockConst\(\), agentBounds, min, max\)/);
  srcMatch(readFileSync(join(NAV, 'navmeshmanager.cpp'), 'utf8'),
    /float NavMeshManager::getAreaRadius\(\) const\s*\{\s*if \(mSimTileShare->active\(\)\)\s*return mSimTileShare->reach\(\);/);
});
