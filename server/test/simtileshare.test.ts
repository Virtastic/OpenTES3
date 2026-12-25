// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1750: the sim peer cut its 1024 navmesh tiles into equal parts, one for its own body and one for the MIDDLE
// of every occupied cell. With 8 places that is 2600 units about the middle of a cell of 8192: a player by its edge had
// none, and a walker without a tile took that for "no way to the target", cried out and ran, since most of the wilds
// have no path grid either. Finding 1751: the rooms the peer holds were in the outdoor mesh, their water without an end.
// simtileshare.hpp and navrooms.hpp are compiled with the host c++ and run; the callers are pinned. Skips when openmw/
// is absent (the server image).

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const APP = join(ROOT, 'openmw', 'apps', 'openmw');
const MWMP = join(APP, 'mwmp');
const NAV = join(ROOT, 'openmw', 'components', 'detournavigator');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const src = existsSync(join(NAV, 'navigatorimpl.cpp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = 'skip' in src ? src : haveCxx ? {} : { skip: `no host C++ compiler (${CXX})` };
const read = (...p: string[]) => readFileSync(join(...p), 'utf8');
/** The body of a function, from its first mention to the end of it. */
const body = (s: string, sig: string) => {
  const at = s.indexOf(sig);
  assert.ok(at > 0, sig);
  return s.slice(at, s.indexOf('\n    }\n', at));
};

test('finding 1750: the tiles go round the players, all of them fit, and a held room is not in the mesh (host c++)', host, () => {
  const out = tmpDir('omw-simtileshare-');
  try {
    const exe = join(out, 'simtileshare_test');
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-I', MWMP, '-I', NAV, '-o', exe,
      join(MWMP, 'test', 'simtileshare_test.cpp')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
    srcMatch(run.stdout, /17 checks, 0 failed/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('finding 1750: the scene hands the navigator every player it plays for, on each report, and none indoors', src, () => {
  const s = read(APP, 'mwworld', 'scene.cpp');
  const report = body(s, 'void Scene::setSimAnchors(');
  const at = report.search(/mCurrentCell->getCell\(\)->isExterior\(\)\)\s*mNavigator\.setSimPlayers\(anchors\);/);
  assert.ok(at > 0, 'setSimAnchors does not pass the players on');
  assert.ok(at < report.indexOf('return;'), 'before the early return: a player walks within one cell too');
  srcMatch(body(s, 'void Scene::changeCellGrid('), /mNavigator\.setSimPlayers\(mSimAnchorGrid\.positions\(\)\);/);
  srcMatch(body(s, 'void Scene::changeToInteriorCell('), /mNavigator\.setSimPlayers\(\{\}\);/);
});

test('finding 1750: every gate asks the share, and the tiles of each player are built in turn', src, () => {
  srcMatch(read(NAV, 'makenavmesh.hpp'), /if \(share\.active\(\)\)\s*return share\.contains\(/);
  const job = body(read(NAV, 'asyncnavmeshupdater.cpp'), 'JobIt AsyncNavMeshUpdater::getNextJob()');
  assert.ok(job.indexOf('mNextCentre++') > 0 && job.indexOf('mNextCentre++') < job.indexOf('mWaiting.pop(playerTile)'));
});

test('finding 1750: no tile is no navmesh, not "no way"; the peer lays the straight leg where the cliff guard is', src, () => {
  const f = body(read(APP, 'mwmechanics', 'pathfinding.cpp'), 'DetourNavigator::Status PathFinder::buildPathByNavigatorImpl(');
  srcMatch(f, /EndPolygonNotFound\)\s*&& !\(navigator\.hasTile\(agentBounds, startPoint\) && navigator\.hasTile\(agentBounds, endPoint\)\)\)\s*return DetourNavigator::Status::NavMeshNotFound;/);
  const c = body(read(APP, 'mwmechanics', 'aicombat.cpp'), 'bool AiCombat::attack(');
  const straight = c.search(/MWMP::isSimPeer\(\) && mPathFinder\.isPathConstructed\(\)\s*&& std::strcmp\(mPathFinder\.getLastPathSource\(\), "straight"\) == 0\)\s*\{\s*mPathFinder\.clearPath\(\);/);
  assert.ok(straight > 0 && straight < c.lastIndexOf('startFleeing'), 'combat lays an unguarded straight leg');
});

test('finding 1751: what a held room is made of stays out of the navmesh, and nothing is planned over it there', src, () => {
  const s = read(APP, 'mwworld', 'scene.cpp');
  const load = body(s, 'void Scene::loadCell(');
  srcMatch(load, /if \(!inNavmesh\)\s*return;\s*if \(const auto pathgrid/);
  srcMatch(load, /else if \(inNavmesh\)\s*\{\s*mNavigator\.addWater\(/);
  srcMatch(body(s, 'void Scene::unloadCell('), /hasWater\(\) && inNavmesh\)\s*mNavigator\.removeWater\(/);
  srcMatch(s, /if \(!inNavmesh\)\s*return;\s*if \(ptr\.getClass\(\)\.isDoor\(\)/);
  srcMatch(body(read(APP, 'mwworld', 'worldimp.cpp'), 'void World::phaseTagChanged('), /else if \(MWMP::inNavmesh\(/);
  const f = body(read(APP, 'mwmechanics', 'pathfinding.cpp'), 'DetourNavigator::Status PathFinder::buildPathByNavigatorImpl(');
  assert.ok(f.indexOf('MWMP::inNavmesh(') > 0 && f.indexOf('MWMP::inNavmesh(') < f.indexOf('DetourNavigator::findPath('));
});

test('finding 1750: the peer is started with twice the tiles, within the 22 bits a tile and a polygon share', src, () => {
  const s = read(ROOT, 'server', 'src', 'core', 'gamedata.ts');
  const tiles = Number(/'max tiles number = (\d+)'/.exec(s)?.[1]);
  const polys = Number(/'max polygons per tile = (\d+)'/.exec(s)?.[1]);
  assert.equal(tiles, 2048);
  assert.ok(Math.log2(tiles) + Math.log2(polys) <= 22);
});
