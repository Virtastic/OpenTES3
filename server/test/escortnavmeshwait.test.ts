// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-761: THE PRISON SHIP'S ESCORT PLANS BY THE PATHGRID WHILE THE NAVMESH IS BEING BUILT.
// Reported live: after the name window, the escort CharGenWalkNPC sends (AiTravel 90,-90,-88, then
// AiEscort Player to 195,100,170) walked the wrong way for a while, then turned and led correctly.
// Desktop OpenMW holds the loading screen until the navmesh around the player exists
// (Scene::changeToInteriorCell -> Navigator::wait requiredTilesPresent); the web build's wait() is a
// no-op and one idle-priority thread builds the tiles, nearest the player first, so the escort's
// first plans (8 s into a new game) met a navmesh still being generated, and a plan is only made
// again when its end no longer matches the destination. The engine cannot be compiled in this
// suite, so the contract is checked by shape: the navigator can say whether tiles between two
// points are still pending; AiPackage::pathTo, on the web, in an interior with a pathgrid, plans
// by the pathgrid while they are and marks the path provisional; doesPathNeedRecalc replaces a
// provisional path once the tiles are built; every other path builder clears the mark.
// Fails on 0c280598 at the first check.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DN = join(ROOT, 'openmw', 'components', 'detournavigator');
const MECH = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics');
const skip = existsSync(join(DN, 'asyncnavmeshupdater.cpp')) && existsSync(join(MECH, 'aipackage.cpp'))
  ? false : 'no engine tree here (the server image)';

const read = (dir: string, f: string): string => readFileSync(join(dir, f), 'utf8');
function body(src: string, sig: string): string {
  const i = src.indexOf(sig);
  assert.ok(i >= 0, 'found: ' + sig);
  let depth = 0;
  const j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) {
    if (src[k] === '{') depth++;
    else if (src[k] === '}' && --depth === 0) return src.slice(j, k + 1);
  }
  throw new Error('unbalanced: ' + sig);
}
// The code only: a comment that quotes a line must not satisfy (or fail) a check.
const code = (s: string): string => s.replace(/\/\/[^\n]*/g, '');

test('the web build never waits for the navmesh (the difference from desktop this fix answers)', { skip }, () => {
  const wait = body(read(DN, 'asyncnavmeshupdater.cpp'), 'void AsyncNavMeshUpdater::wait(');
  srcMatch(wait, /#ifdef __EMSCRIPTEN__[\s\S]*?return;\s*#endif/, 'wait() returns at once under emscripten');
});

test('the navigator says whether tiles between two points are still queued or being built', { skip }, () => {
  const full = read(DN, 'navigator.hpp');
  const at = full.indexOf('virtual bool hasPendingTiles(');
  assert.ok(at >= 0, 'Navigator declares hasPendingTiles');
  const nav = full.slice(at, at + 300); // fail small: never the whole header in the diff
  srcMatch(nav, /virtual bool hasPendingTiles\(\s*const AgentBounds& \/\*agentBounds\*\/, const osg::Vec3f& \/\*start\*\/, const osg::Vec3f& \/\*end\*\/\) const\s*\{\s*return false;\s*\}/,
    'Navigator::hasPendingTiles defaults to false (the stub, a build with no navmesh, has nothing pending)');
  assert.ok(/bool hasPendingTiles\([^)]*\) const override;/.test(read(DN, 'navigatorimpl.hpp')), 'NavigatorImpl overrides it');
  srcMatch(code(body(read(DN, 'navigatorimpl.cpp'), 'bool NavigatorImpl::hasPendingTiles(')),
    /return mNavMeshManager\.hasPendingTiles\(agentBounds, start, end\);/, 'NavigatorImpl asks the manager');
  const mgr = code(body(read(DN, 'navmeshmanager.cpp'), 'bool NavMeshManager::hasPendingTiles('));
  srcMatch(mgr, /toNavMeshTilePosition\(mSettings\.mRecast, start\)/, 'the start\'s tile');
  srcMatch(mgr, /toNavMeshTilePosition\(mSettings\.mRecast, end\)/, 'the end\'s tile');
  srcMatch(mgr, /std::min\(a\.x\(\), b\.x\(\)\) - 1/, 'the box around both, one tile of margin');
  srcMatch(mgr, /std::max\(a\.y\(\), b\.y\(\)\) \+ 1/, 'the box around both, one tile of margin');
  srcMatch(mgr, /return mAsyncNavMeshUpdater\.hasPendingTiles\(agentBounds, min, max\);\s*\}$/, 'the manager asks the updater');
  srcNoMatch(mgr, /return (?:true|false)/, 'and never answers by itself');
  const upd = code(body(read(DN, 'asyncnavmeshupdater.cpp'), 'bool AsyncNavMeshUpdater::hasPendingTiles('));
  // hasTileInRange (tilelookup.hpp, finding 1324) looks at this agent's tiles only; navreview.test.ts runs it on the host.
  srcMatch(upd, /^\{\s*\{\s*const std::scoped_lock lock\(mMutex\);\s*if \(hasTileInRange\(mPushed, agentBounds, min, max\)\)\s*return true;\s*\}/,
    'a tile pushed for (re)generation counts, read under the updater\'s mutex');
  srcMatch(upd, /\}\s*return hasTileInRange\(\*mProcessingTiles\.lockConst\(\), agentBounds, min, max\);\s*\}$/,
    'a tile being built now counts');
  srcNoMatch(upd, /mPresentTiles/, 'an absent tile nobody pushed is empty space, not pending');
  srcNoMatch(upd, /wait/, 'never blocks on the worker (the browser main thread calls it)');
});

test('pathTo plans by the pathgrid, provisionally, while the interior\'s tiles are pending (web only)', { skip }, () => {
  const src = read(MECH, 'aipackage.cpp');
  const path = code(body(src, 'bool MWMechanics::AiPackage::pathTo('));
  const m = /#ifdef __EMSCRIPTEN__([\s\S]*?)#endif\s*mPathFinder\.buildLimitedPath\(/.exec(path);
  assert.ok(m, 'an emscripten-only branch sits right before the navmesh plan');
  const branch = m[1] ?? '';
  srcMatch(branch, /pathgrid != nullptr && !pathgrid->mPoints\.empty\(\)/, 'only a cell with a pathgrid');
  srcMatch(branch, /!actor\.getCell\(\)->getCell\(\)->isExterior\(\)/, 'only an interior');
  srcMatch(branch, /world->getNavigator\(\)->hasPendingTiles\(agentBounds, position, dest\)/,
    'only while tiles between the actor and its destination are pending');
  srcMatch(branch, /mPathFinder\.buildProvisionalPath\(actor, position, dest, pathgridGraph\)/, 'the pathgrid plan');
  srcMatch(branch, /if \(!provisional\)\s*$/, 'the navmesh plan runs when no provisional one was made');
});

test('a provisional path is planned again once its tiles are built', { skip }, () => {
  const recalc = code(body(read(MECH, 'aipackage.cpp'), 'bool MWMechanics::AiPackage::doesPathNeedRecalc('));
  srcMatch(recalc, /if \(mPathFinder\.isProvisional\(\)\)\s*\{[\s\S]*return !world->getNavigator\(\)->hasPendingTiles\(\s*world->getPathfindingAgentBounds\(actor\), actor\.getRefData\(\)\.getPosition\(\)\.asVec3\(\), newDest\);/,
    'provisional + nothing pending = plan again');
  srcMatch(recalc, /mPathFinder\.getPath\(\)\.empty\(\) \|\| getPathDistance\(actor, mPathFinder\.getPath\(\)\.back\(\), newDest\) > 10\s*\|\| mPathFinder\.getPathCell\(\) != actor\.getCell\(\)\)\s*return true;/,
    'the vanilla reasons to plan again stand');
});

test('only buildProvisionalPath marks a path provisional; every other builder clears it', { skip }, () => {
  const hpp = read(MECH, 'pathfinding.hpp');
  srcMatch(code(body(hpp, 'void clearPath()')), /mProvisional = false;/, 'clearPath');
  assert.ok(hpp.includes('bool mProvisional = false;'), 'off by default');
  const cpp = read(MECH, 'pathfinding.cpp');
  const prov = code(body(cpp, 'bool PathFinder::buildProvisionalPath('));
  srcMatch(prov, /mCell = actor\.getCell\(\);\s*buildPathByPathgridImpl\(actor, startPoint, endPoint, pathgridGraph, std::back_inserter\(mPath\)\);/,
    'the cell is set before the pathgrid walk reads it');
  srcMatch(prov, /mProvisional = mConstructed;\s*return mConstructed;/, 'provisional only when it built something');
  for (const sig of ['void PathFinder::buildStraightPath(', 'void PathFinder::buildPathByNavMesh(', 'void PathFinder::buildPath(']) {
    srcMatch(code(body(cpp, sig)), /mProvisional = false;/, sig + ' clears the mark');
  }
});
