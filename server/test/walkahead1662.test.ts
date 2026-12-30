// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1662: distant cells that come into the terrain's reach between two borders were read with the game stopped:
// a grid load names what is read from where it happens, and the player walks on. mwmp/walkahead.hpp is compiled with
// the host c++ and walked over the island, against the terrain's own rule (gridloadcells.hpp, held to the terrain's
// code by gridloadcells.test.ts); the wiring is read from the source.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const CXX = process.env.CXX || 'c++';
const here = existsSync(join(APP, 'mwmp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = here.skip || spawnSync(CXX, ['--version']).status === 0 ? here : { skip: `no host C++ compiler (${CXX})` };

const DRIVER = `
#include "walkahead.hpp"
#include <cstdio>
#include <map>
using Cell = std::pair<int, int>;
struct Walk { const char* name; std::vector<std::pair<float, float>> way; };
int main()
{
    const Walk walks[] = {
        { "north", { { -12288, -69632 }, { 2974, -56566 }, { -8000, -38000 }, { -18651, -14572 }, { -11303, 20564 }, { -12325, 55097 } } },
        { "east", { { -12288, -69632 }, { 10000, -74000 }, { 36136, -89371 }, { 38000, -66000 }, { 56747, -54802 }, { 90000, -60000 }, { 111168, -62832 } } },
        { "ashlands", { { -18651, -14572 }, { 2000, 10000 }, { 21774, 35026 }, { 40000, 60000 }, { 70000, 95000 }, { 93906, 116667 } } } };
    for (const float distance : { 8192.f, 12288.f, 24576.f }) for (const float speed : { 200.f, 400.f, 1200.f }) for (const Walk& walk : walks)
    {
        MWMP::TerrainReach r;
        r.mDistance = distance / std::cos(75.f * 3.14159265f / 360.f);
        r.mMinX = -28; r.mMaxX = 24; r.mMinY = -18; r.mMaxY = 28;
        const float dt = 0.1f;
        MWMP::WalkAhead ahead;
        std::map<Cell, float> load, look; // when a cell was first named, by a grid load and by the look ahead
        std::set<Cell> read;
        int gx = 9999, gy = 9999, looks = 0, stopped = 0, late = 0, sure = 0;
        float t = 0, soonest = 1e9f;
        for (std::size_t i = 1; i < walk.way.size(); ++i)
        {
            const auto [ax, ay] = walk.way[i - 1]; const auto [bx, by] = walk.way[i];
            const float length = std::hypot(bx - ax, by - ay);
            for (float d = 0; d < length; d += speed * dt, t += dt)
            {
                const float side = 400.f * std::sin(d / 5000.f * 6.2832f); // a road bends
                const float x = ax + (bx - ax) * d / length - (by - ay) / length * side, y = ay + (by - ay) * d / length + (bx - ax) / length * side;
                const bool border = std::max(std::abs(x - (gx + .5f) * 8192), std::abs(y - (gy + .5f) * 8192)) > 4096 + 1024;
                if (border) { gx = int(std::floor(x / 8192)); gy = int(std::floor(y / 8192)); ahead.reset(); }
                for (const auto& c : MWMP::cellsReadByGridLoad(x, y, gx, gy, 1, 8192, r))
                {
                    const Cell cell{ c.mX, c.mY };
                    if (border) load.emplace(cell, t);
                    if (!read.insert(cell).second || border) continue;
                    ++sure;
                    if (!load.count(cell)) ++stopped;
                    if (!load.count(cell) && !look.count(cell)) ++late;
                    else if (!load.count(cell)) soonest = std::min(soonest, t - look[cell]);
                }
                for (const auto& c : ahead.look(x, y, dt, gx, gy, 1, 8192, [&] { ++looks; return r; })) look.emplace(Cell{ c.mX, c.mY }, t);
            }
        }
        int nothing = 0;
        for (const auto& [cell, when] : look) nothing += !read.count(cell);
        std::printf("%s %g %g %d %d %d %d %d %.1f %d %.0f\\n", walk.name, distance, speed, int(read.size()), sure, stopped, late, nothing, soonest, looks, t);
    }
    // Standing still, and turning on the spot: nothing after the first look. A teleport is no walk.
    MWMP::TerrainReach r; r.mDistance = 10000; r.mMinX = -28; r.mMaxX = 24; r.mMinY = -18; r.mMaxY = 28;
    MWMP::WalkAhead w; int named = 0, looks = 0; const auto reach = [&] { ++looks; return r; };
    for (int i = 0; i < 1000; ++i) named += int(w.look(i % 2 * 100.f, 0, .1f, 0, 0, 1, 8192, reach).size());
    std::printf("still %d %d\\n", named, looks);
    std::printf("jump %d\\n", int(w.look(80000, 80000, .1f, 9, 9, 1, 8192, reach).size()));
}
`;

test('1662: what comes into view on foot is named seconds before the terrain reads it', opts, () => {
  const dir = tmpDir('walkahead-');
  writeFileSync(join(dir, 't.cpp'), DRIVER);
  const c = spawnSync(CXX, ['-std=c++20', '-O2', '-I', join(APP, 'mwmp'), join(dir, 't.cpp'), '-o', join(dir, 't')], { encoding: 'utf8' });
  assert.equal(c.status, 0, c.stderr);
  const lines = spawnSync(join(dir, 't'), { encoding: 'utf8' }).stdout.trim().split('\n').map((l) => l.split(' '));
  const walks = lines.filter((l) => l.length > 5);
  assert.equal(walks.length, 27);
  let before = 0, after = 0;
  for (const l of walks) {
    const [read, , stopped, late, nothing, soonest, looks, time] = l.slice(3).map(Number) as [number, number, number, number, number, number, number, number], what = l.join(' ');
    before += stopped; after += late;
    assert.ok(stopped > 5, `the walk shows the fault: ${what}`);
    assert.ok(late <= stopped * 0.1, `named by nobody: ${what}`);
    assert.ok(nothing <= read * (Number(l[2]) > 400 ? 0.4 : 0.15), `named and never read: ${what}`); // 1200 a second is a flight
    assert.ok(soonest >= (Number(l[2]) > 400 ? 0.25 : 1), `in time: ${what}`);
    assert.ok(looks <= time * Number(l[2]) / 512 + 60, `not every frame: ${what}`);
  }
  assert.ok(after <= before * 0.03, `${after} of ${before} cells still come unnamed`);
  assert.deepEqual(lines.at(-2), ['still', '0', '1']);
  assert.deepEqual(lines.at(-1), ['jump', '0']);
});

test('1662: asked outdoors every tick, started again by a grid load, listed a few cells a tick, off with ?pfwalk=0', here, () => {
  const scene = readFileSync(join(APP, 'mwworld', 'scene.cpp'), 'utf8');
  srcMatch(scene, /mAreaPrefetch\.clear\(\);[^\n]*\n\s*mWalkAhead\.reset\(\);/);
  srcMatch(scene, /if \(!mWorld\.isCellExterior\(\)\)\s*return;[\s\S]{0,1200}static const bool sWalk\s*=[^;]*pfwalk=0[\s\S]{0,2500}if \(!sWalk[^\n]*\n\s*return;\s*for \(const MWMP::GridLoadCell& c : mWalkAhead\.look\([\s\S]{0,400}mAreaPrefetch\.add\(ESM::ExteriorCellLocation\(c\.mX, c\.mY, worldspace\), c\.mRing\);/);
});
