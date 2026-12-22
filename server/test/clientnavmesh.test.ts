// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1040: a browser that is online walks nobody (the sim peer does), but it built the navigation
// mesh of the ground around the player for every body size it met, on a thread of its own, and kept the
// tiles of the places left behind up to 256 MB of the engine's memory, which it never gives back. Now it
// builds one only where the browser plays the actors itself: the two rooms of character creation.
// mwmp/clientnavmesh.hpp decides; it is compiled with the host c++ and run, and the scene and the
// navigator are pinned to follow it. Skips when openmw/ is absent (the server image).

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const OMW = join(ROOT, 'openmw');
const MWMP = join(OMW, 'apps', 'openmw', 'mwmp');
const NAV = join(OMW, 'components', 'detournavigator');
const HDR = join(MWMP, 'clientnavmesh.hpp');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const src = existsSync(join(NAV, 'navigatorimpl.cpp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = 'skip' in src ? src : haveCxx ? {} : { skip: `no host C++ compiler (${CXX})` };

test('finding 1040: online, paths are planned only in character creation; single player and the peer plan everywhere (host c++)', host, () => {
  assert.ok(existsSync(HDR), 'mwmp/clientnavmesh.hpp is missing: an online browser builds the mesh of everywhere it goes');
  const out = tmpDir('omw-clientnavmesh-');
  try {
    const exe = join(out, 'clientnavmesh_test');
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-I', MWMP, '-o', exe,
      join(MWMP, 'test', 'clientnavmesh_test.cpp')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
    srcMatch(run.stdout, /8 checks, 0 failed/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('finding 1040: the two character creation rooms are the ones the scripts and the server name', src, () => {
  const names = (s: string) => [...s.matchAll(/['"](seyda neen, census and excise office|imperial prison ship)['"]/g)].map((m) => m[1]).sort();
  const lua = readFileSync(join(OMW, 'files', 'data', 'scripts', 'mp', 'shared.lua'), 'utf8');
  const body = /function shared\.isChargenCell[\s\S]*?\nend/.exec(lua)?.[0] ?? '';
  assert.equal(names(body).length, 2);
  assert.deepEqual(names(readFileSync(HDR, 'utf8')), names(body));
});

test('finding 1040: the scene says so after the old cells are gone and before the new bounds, on both ways into a place', src, () => {
  const s = readFileSync(join(OMW, 'apps', 'openmw', 'mwworld', 'scene.cpp'), 'utf8');
  for (const [name, args] of [['changeCellGrid', 'true, \\{\\}'], ['changeToInteriorCell', '[^;]*getNameId\\(\\)']] as const) {
    const at = s.indexOf(`void Scene::${name}(`);
    assert.ok(at > 0, name);
    const body = s.slice(at, s.indexOf('\n    void Scene::', at + 10));
    const set = body.search(new RegExp(`mNavigator\\.setBuilding\\(\\s*MWMP::plansPaths\\(MWMP::isClient\\(\\), ${args}\\)\\);`));
    assert.ok(set > 0, `${name} does not tell the navigator`);
    assert.ok(set > body.lastIndexOf('unloadCell('), `${name}: what was loaded must be taken out first`);
    assert.ok(set < body.indexOf('mNavigator.updateBounds('), `${name}: before the new bounds`);
  }
});

test('finding 1040: a navigator that is off takes nothing in, builds nothing, still removes, and lets its meshes go', src, () => {
  const s = readFileSync(join(NAV, 'navigatorimpl.cpp'), 'utf8');
  const body = (sig: string) => {
    const at = s.indexOf(`NavigatorImpl::${sig}`);
    assert.ok(at > 0, sig);
    return s.slice(at, s.indexOf('\n    }\n', at));
  };
  for (const f of ['addObjectImpl(', 'addWater(', 'addHeightfield(', 'addPathgrid('])
    srcMatch(body(f), /\{\s*if \(!mBuilding\)\s*return( false)?;/, f);
  srcMatch(s, /updateObject\([^)]*ObjectShapes& shapes[^)]*\)\s*\{\s*if \(!mBuilding\)\s*return;/);
  srcMatch(body('update('), /removeUnusedNavMeshes\(\);\s*if \(!mBuilding\)\s*return;/);
  srcMatch(body('addAgent('), /\+\+mAgents\[agentBounds\];\s*if \(mBuilding\)\s*mNavMeshManager\.addAgent/);
  srcMatch(body('setBuilding('), /if \(mBuilding\)\s*for \([^)]*mAgents\)\s*if \(count > 0\)\s*mNavMeshManager\.addAgent/);
  srcMatch(body('removeUnusedNavMeshes('), /it->second == 0 \|\| !mBuilding/);
  for (const f of ['removeObject(', 'removeWater(', 'removeHeightfield(', 'removePathgrid('])
    assert.ok(!body(f).includes('mBuilding'), `${f} must always run`);
});
