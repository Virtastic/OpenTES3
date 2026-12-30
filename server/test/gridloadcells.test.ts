// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 661: the cell prefetch named every cell within the viewing distance; the terrain and object
// paging read further. The renderer gives the terrain the viewing distance over cos(fov/2), and
// the terrain's quadtree loads whole nodes (2x2 or 4x4 cells) when any part of one is in reach.
// Leaving the prison ship at the middle tier's distance: 32 cells read, 20 named, and the 12 others
// (Seyda Neen's Imperial tower at 0,-7 among them) were blocking reads (live 2026-12-10..22:
// Morrowind.bsa@48/@58/@164/@276MB and openmw.bsa's @42/@66MB pieces, 3-5 new characters each, pf=0).
// mwmp/gridloadcells.hpp is compiled with the host c++ and run on that landing and 400 other places;
// the wiring checks pin the terrain's own rule, which it copies.
// Skips when openmw/ is absent (the server image) or no host compiler is installed.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const APP = join(ROOT, 'openmw', 'apps', 'openmw');
const MWMP = join(APP, 'mwmp');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const opts = !existsSync(MWMP)
  ? { skip: 'openmw/ is not part of the server image' }
  : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

const DRIVER = `
#include "gridloadcells.hpp"
#include <cstdio>
#include <set>
#include <utility>
static int checks = 0, failed = 0;
#define CHECK(c) do { ++checks; if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
using Set = std::set<std::pair<int, int>>;
static MWMP::TerrainReach retail(float distance)
{
    MWMP::TerrainReach r;
    r.mDistance = distance;
    r.mMinX = -28; r.mMaxX = 24; r.mMinY = -18; r.mMaxY = 28; // the bounds of the three retail ESMs' land
    r.mMinSize = 0.125f; r.mLodFactor = 1.f;
    return r;
}
int main()
{
    // The prison ship's hatch: where every new character first stands outside. fov 75 deg.
    const float x = -8481.98f, y = -73626.83f, k = 1.f / std::cos(75.f * 3.14159265f / 360.f);
    const auto at = [&](float viewing) { return MWMP::cellsReadByGridLoad(x, y, -2, -9, 1, 8192, retail(viewing * k)); };
    const auto mid = at(16384.f);
    Set named, rings;
    for (const auto& c : mid) { named.insert({ c.mX, c.mY }); if (c.mRing) rings.insert({ c.mX, c.mY }); }
    CHECK(named.size() == mid.size()); // each cell once
    CHECK(named.count({ 0, -7 }) == 1); // Seyda Neen's tower and keep
    CHECK(named.count({ 1, -8 }) == 1);
    CHECK(named.count({ -3, -12 }) == 1); // only in reach because its node is
    CHECK(named.count({ 6, -9 }) == 0);
    // The grid is first, the landing's own cell leads, and only cells past the grid are ring cells.
    CHECK(mid[0].mX == -2 && mid[0].mY == -9);
    for (int i = 0; i < 9; ++i) CHECK(!mid[i].mRing && std::abs(mid[i].mX + 2) <= 1 && std::abs(mid[i].mY + 9) <= 1);
    CHECK(rings.size() == mid.size() - 9);
    // Nearest first past the grid.
    const auto d = [&](const MWMP::GridLoadCell& c) {
        const float ex = std::max({ c.mX * 8192.f - x, 0.f, x - (c.mX + 1) * 8192.f });
        const float ey = std::max({ c.mY * 8192.f - y, 0.f, y - (c.mY + 1) * 8192.f });
        return std::sqrt(ex * ex + ey * ey);
    };
    for (std::size_t i = 10; i < mid.size(); ++i) CHECK(d(mid[i - 1]) <= d(mid[i]));
    // The high tier's distance (24576) reaches further than three cells.
    const auto high = at(24576.f);
    CHECK(high.size() > mid.size());
    Set far;
    for (const auto& c : high) far.insert({ c.mX, c.mY });
    for (const auto& c : named) CHECK(far.count(c) == 1);
    CHECK(far.count({ 1, -13 }) == 1);
    // No distant terrain: the grid alone. So does a worldspace with no land.
    CHECK(at(0.f).size() == 9);
    MWMP::TerrainReach none = retail(16384.f);
    none.mMinX = none.mMaxX = none.mMinY = none.mMaxY = 0;
    CHECK(MWMP::cellsReadByGridLoad(x, y, -2, -9, 1, 8192, none).size() == 9);
    // Bounded, whatever ?vd= says.
    CHECK(at(10000000.f).size() <= MWMP::kGridLoadMaxCells);
    // From many places and distances, no land cell within the distance is left out.
    for (int i = 0; i < 400; ++i)
    {
        const float px = -200000.f + (i * 7919 % 390) * 1000.f, py = -140000.f + (i * 104729 % 360) * 1000.f;
        const float dist = 8192.f + (i % 7) * 4096.f;
        const int cx = static_cast<int>(std::floor(px / 8192.f)), cy = static_cast<int>(std::floor(py / 8192.f));
        Set got;
        for (const auto& c : MWMP::cellsReadByGridLoad(px, py, cx, cy, 1, 8192, retail(dist))) got.insert({ c.mX, c.mY });
        bool all = true;
        for (int cxx = -28; cxx < 24; ++cxx)
            for (int cyy = -18; cyy < 28; ++cyy)
            {
                const float ex = std::max({ cxx * 8192.f - px, 0.f, px - (cxx + 1) * 8192.f });
                const float ey = std::max({ cyy * 8192.f - py, 0.f, py - (cyy + 1) * 8192.f });
                if (std::sqrt(ex * ex + ey * ey) <= dist && !got.count({ cxx, cyy })) all = false;
            }
        CHECK(all);
    }
    std::printf("mid %zu high %zu\\n%d checks, %d failed\\n", mid.size(), high.size(), checks, failed);
    return failed == 0 ? 0 : 1;
}
`;

test('finding 661: the prefetch names every cell the distant terrain reads (host c++)', opts, () => {
  const out = tmpDir('omw-gridcells-');
  try {
    const src = join(out, 'gridloadcells_test.cpp');
    const exe = join(out, 'gridloadcells_test');
    writeFileSync(src, DRIVER);
    const cc = spawnSync(CXX, ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', '-I', MWMP, '-o', exe, src], { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
    srcMatch(run.stdout, /mid 32 high 84\n\d+ checks, 0 failed/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('finding 661: the prefetch asks the renderer how far the terrain reads, and the rule it copies is the terrain\'s', { skip: existsSync(MWMP) ? false : 'openmw/ is not part of the server image' }, () => {
  const scene = readFileSync(join(APP, 'mwworld', 'scene.cpp'), 'utf8');
  const fn = scene.slice(scene.indexOf('void Scene::prefetchGridArea('), scene.indexOf('void Scene::collectCellFiles('));
  srcMatch(fn, /mRendering\.getTerrainReach\(/);
  srcMatch(fn, /MWMP::cellsReadByGridLoad\(/);
  // The renderer gives the terrain and the prefetch one distance.
  const rm = readFileSync(join(APP, 'mwrender', 'renderingmanager.cpp'), 'utf8');
  assert.equal(rm.match(/setViewDistance\(getTerrainViewDistance\(mViewDistance\)\)/g)?.length, 2, 'both terrain set-ups use it');
  srcMatch(rm, /reach\.mDistance = getTerrainViewDistance\(/);
  // The rule in quadtreeworld.cpp. If one of these fails, mwmp/gridloadcells.hpp must follow it.
  const qt = readFileSync(join(ROOT, 'openmw', 'components', 'terrain', 'quadtreeworld.cpp'), 'utf8');
  srcMatch(qt, /if \(intersects\)\s*return Deeper;/);
  srcMatch(qt, /if \(dist > mViewDistance && !activeGrid\)/);
  srcMatch(qt, /return Log2\(static_cast<unsigned int>\(dist \/ \(cellSize \* minSize \* factor\)\)\);/);
  srcMatch(qt, /mMinSize\(ESM::isEsm4Ext\(worldspace\) \? 1 \/ 2\.f : 1 \/ 8\.f\)/);
  srcMatch(qt, /int size = Misc::nextPowerOfTwo\(std::max\(origSizeX, origSizeY\)\);/);
  srcMatch(qt, /\(land\.mMinX \+ land\.mMaxX\) \/ 2\.f \+ \(size - origSizeX\) \/ 2\.f/);
});

test('finding 661: a door\'s area is named a few cells a tick, not all its cells in one frame', { skip: existsSync(MWMP) ? false : 'openmw/ is not part of the server image' }, () => {
  const scene = readFileSync(join(APP, 'mwworld', 'scene.cpp'), 'utf8');
  const area = scene.slice(scene.indexOf('void Scene::prefetchGridArea('), scene.indexOf('void Scene::collectCellFiles('));
  // Queued unless the load starts now (mode 1) or waits for it behind the loading screen (4, finding 924).
  srcMatch(area, /const bool now = mode == 1 \|\| mode == 4;[\s\S]*?if \(!now\)\s*\{[\s\S]*?mAreaPrefetch\b[\s\S]*?return;/, 'a background area is queued');
  srcMatch(area, /void Scene::prefetchQueuedCells\(\)[\s\S]*?kAreaPrefetchBudgetMs/, 'and taken by time');
  const near = scene.slice(scene.indexOf('void Scene::prefetchNearbyFiles('), scene.indexOf('void Scene::prefetchCellFiles('));
  srcMatch(near, /prefetchQueuedCells\(\);/);
  const grid = scene.slice(scene.indexOf('void Scene::changeCellGrid('));
  srcMatch(grid.slice(0, grid.indexOf('\n    void Scene::', 10)), /mAreaPrefetch\.clear\(\);[\s\S]*?prefetchGridArea\(pos, playerCellIndex, halfGridSize, 1\)/, 'the load itself names everything at once');
});
