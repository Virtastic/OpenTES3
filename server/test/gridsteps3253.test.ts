// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3253, off, ?gridsteps=1: at a border crossed on foot one new cell a frame, and the grid changes when all are in. The rules
// (mwworld/gridarrival.hpp) are compiled with the host c++ and walked over a border; who calls them, and what gives a
// grid on its way up, is read from the source. What it saves only s2227 can say.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const CXX = process.env.CXX || 'c++';
const here = existsSync(join(APP, 'mwworld')) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = here.skip || spawnSync(CXX, ['--version']).status === 0 ? here : { skip: `no host C++ compiler (${CXX})` };

const DRIVER = `
#include "gridarrival.hpp"
#include <cstdio>
#include <map>
#include <string>
using Arrival = MWWorld::GridArrival<int>;
using Index = Arrival::Index;

// Scene::update with ?gridsteps=1, a frame at a time: the player at (x, y) goes (vx, vy) units a frame, from the grid around 0,0.
void walk(const char* name, Index to, float x, float y, float vx, float vy)
{
    std::set<Index> active;
    std::map<Index, int> cells;
    for (int i = -1; i <= 1; ++i)
        for (int j = -1; j <= 1; ++j)
            active.insert({ i, j });
    Arrival arrival;
    std::string line;
    for (int frame = 0; frame < 20; ++frame, x += vx, y += vy)
    {
        std::vector<Index> missing;
        for (int i = -1; i <= 1; ++i)
            for (int j = -1; j <= 1; ++j)
                if (!active.contains({ to.first + i, to.second + j }))
                    missing.push_back({ to.first + i, to.second + j });
        const auto next = Arrival::isBeside({ 0, 0 }, to) ? Arrival::next(missing, x, y, 8192.f) : std::nullopt;
        if (!next)
        {
            line += "change+" + std::to_string(missing.size());
            break;
        }
        if (arrival.begin(to))
            line += "ground ";
        else
        {
            active.insert(*next);
            line += std::to_string(next->first) + "," + std::to_string(next->second) + " ";
        }
    }
    std::printf("%s: %s\\n", name, line.c_str());
}

int main()
{
    // The grid changes 1,024 units past the line; 450 units a second are 15 a frame at 30.
    walk("foot", { 1, 0 }, 9217.f, 3000.f, 15.f, 0.f);
    walk("corner", { 1, 1 }, 9217.f, 9000.f, 15.f, 15.f);
    walk("fast", { 1, 0 }, 9217.f, 4200.f, 1500.f, 0.f); // (4,096 is exactly half a cell from the last one) 2 frames a second at 3,000 units a second
    walk("late", { 1, 0 }, 13000.f, 4096.f, 15.f, 0.f);
    walk("jump", { 2, 0 }, 17000.f, 4096.f, 0.f, 0.f);
    walk("same", { 0, 0 }, 4096.f, 4096.f, 0.f, 0.f);

    // CellChanged as the scripts of cell a (first in), b (last in) and c (old) see it, a frame after the other.
    const int a = 0, b = 0, c = 0;
    const auto say = [&](const Arrival& r, bool grid) {
        for (const int* cell : { &a, &b, &c })
            std::printf("%d", r.changed(cell).value_or(grid) ? 1 : 0);
        std::printf(" ");
    };
    for (const bool whole : { true, false })
    {
        Arrival r;
        r.begin({ 1, 0 });
        r.loaded(&a);
        say(r, false), r.scriptsRan();
        r.loaded(&b);
        say(r, false), r.scriptsRan();
        say(r, false), r.scriptsRan();
        const bool was = r.end(whole);
        say(r, true), r.scriptsRan();
        say(r, false), r.scriptsRan();
        say(r, true); // the next change is everybody's
        std::printf("%d%d\\n", was, r.end(whole));
    }
    Arrival r;
    r.begin({ 1, 0 });
    r.loaded(&a);
    r.unloaded(&a);
    say(r, false);
    const bool again = r.begin({ 1, 0 }), other = r.begin({ 1, 1 });
    std::printf("%d %d %d\\n", again, other, r.isReady({ 1, 0 }));
}
`;

let ran: string[] | undefined;
const lines = () => {
  if (ran) return ran;
  const out = tmpDir('omw-gridsteps-'), src = join(out, 't.cpp'), exe = join(out, 't');
  writeFileSync(src, DRIVER);
  const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', join(APP, 'mwworld'), '-o', exe, src], { encoding: 'utf8' });
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
  return (ran = (spawnSync(exe, [], { encoding: 'utf8', timeout: 30_000 }).stdout || '').trim().split('\n'));
};

test('OT3-3253: on foot the ground first, then a cell a frame, and nothing is missing when the grid changes; a jump and somebody very fast in one piece', opts, () => {
  assert.deepEqual(lines().slice(0, 6), [
    'foot: ground 2,-1 2,0 2,1 change+0',
    'corner: ground 2,0 2,1 0,2 1,2 2,2 change+0',
    'fast: ground 2,-1 2,0 change+1',
    'late: change+3',
    'jump: change+6',
    'same: change+0',
  ]);
});

test('OT3-3253: a script sees CellChanged once: in a cell that came early in its own frame, elsewhere when the grid changes; a jump tells everybody', opts, () => {
  assert.deepEqual(lines().slice(6), ['100 010 000 001 000 111 10', '100 010 000 111 000 111 10', '000 0 1 0']);
});

const scene = () => readFileSync(join(APP, 'mwworld', 'scene.cpp'), 'utf8');
const cut = (s: string, from: string, to: string) => { const a = s.indexOf(from), b = s.indexOf(to, a + 1); assert.ok(a >= 0 && b > a, from); return s.slice(a, b); };

test('OT3-3253: off unless asked for, never on the simulator, and only from one outdoor grid to the one beside it', here, () => {
  const s = scene(), parts = cut(s, 'bool Scene::arriveInParts(', '\n#endif');
  srcMatch(cut(s, 'bool gridInSteps()', '// To the page'), /\[\?&\]gridsteps=1\(\?:&\|#\|\$\)'\)\.test\(location\.search\) \? 1 : 0;/);
  const asks = parts.slice(0, parts.indexOf('return false;'));
  for (const no of ['!gridInSteps()', 'MWMP::isSimPeer()', 'mCurrentCell == nullptr', '!mCurrentCell->getCell()->isExterior()', 'getWorldSpace() != to.mWorldspace', '!Arrival::isBeside('])
    assert.ok(asks.includes(no), no);
  srcMatch(cut(s, 'void Scene::update(', '\n    void Scene::unloadCell('), /#ifdef __EMSCRIPTEN__\s*if \(!arriveInParts\(request\)\)[^\n]*\s*#endif\s*\{\s*changeCellGrid\(request\.mPosition, request\.mCellIndex, request\.mChangeEvent\);\s*mChangeCellGridRequest\.reset\(\);\s*\}/);
});

test('OT3-3253: until the change nothing of the old grid goes, and a cell comes in whole', here, () => {
  const parts = cut(scene(), 'bool Scene::arriveInParts(', '\n#endif');
  for (const later of ['unloadCell(', 'setActiveGrid(', 'mPagedRefs.clear(', 'mCurrentGridCenter =', 'updateBounds(', 'changeCell(', 'mCellChanged']) assert.ok(!parts.includes(later), later);
  assert.equal(parts.split('loadCell(').length, 2, 'one cell a frame');
  const ground = parts.indexOf('preloadTerrain('), refs = parts.indexOf('getPagedRefnums(newGrid, mPagedRefs)'), cell = parts.indexOf('loadCell(');
  assert.ok(ground > 0 && ground < refs && refs < cell, 'its merged statics are known before a cell puts its things in');
  srcMatch(parts, /loadCell\(cell, nullptr, request\.mChangeEvent, request\.mPosition, navigatorUpdateGuard\.get\(\)\);\s*if \(request\.mChangeEvent\)\s*mArrival\.loaded\(&cell\);/);
});

test('OT3-3253: back in the old grid, on foot or by a script, nothing changes and nothing is asked again', here, () => {
  const parts = cut(scene(), 'bool Scene::arriveInParts(', '\n#endif');
  srcMatch(parts, /if \(getNewGridCenter\(player, &mCurrentGridCenter\) == mCurrentGridCenter\)\s*\{\s*endArrival\(\);[^\n]*\s*mChangeCellGridRequest\.reset\(\);\s*return true;/);
  assert.ok(parts.indexOf('getNewGridCenter(') < parts.indexOf('missing') && parts.indexOf('getNewGridCenter(') < parts.indexOf('mArrival.'), 'before anything is loaded');
});

test('OT3-3253: the page counts a border once: the parts before the change have a number of their own', here, () => {
  const s = scene(), parts = cut(s, 'bool Scene::arriveInParts(', '\n#endif');
  assert.equal((parts.match(/const CrossingTimer crossing\([^;]*, true\);/g) ?? []).length, 2);
  assert.equal(parts.split('CrossingTimer').length, 3);
  srcMatch(cut(s, 'class CrossingTimer', '#else'), /if \(\$11\)\s*c\.parts = \(c\.parts \|\| 0\) \+ 1;\s*else\s*c\.n = \(c\.n \|\| 0\) \+ 1;[\s\S]*phase\[Misc::CrossTiming::Screen\], mPart \? 1 : 0\);/);
});

test('OT3-3253: a door, a jump and a new game give a grid on its way up, and its request with it', here, () => {
  const s = scene();
  srcMatch(s, /void Scene::endArrival\(bool whole\)\s*\{\s*if \(mArrival\.end\(whole\)\)\s*mChangeCellGridRequest\.reset\(\);/);
  srcMatch(cut(s, 'bool Scene::arriveInParts(', 'loadCell('), /positionToExteriorCellLocation\(player\.x\(\), player\.y\(\), to\.mWorldspace\);[^;]*;\s*if \(mArrival\.isReady\(grid\) && at != grid && !Arrival::isBeside\(at, grid\)\)\s*\{\s*endArrival\(\);[\s\S]*?return true;/);
  srcMatch(cut(s, 'void Scene::clear()', 'unloadCell('), /endArrival\(\);/);
  srcMatch(cut(s, 'void Scene::changeToInteriorCell(', 'unloadCell('), /Changing to interior";\s*endArrival\(\);/);
  srcMatch(cut(s, 'void Scene::changeCellGrid(', 'unloadCell('), /const bool arriving = mArrival\.isReady\(\{ playerCellX, playerCellY \}\);[^\n]*\s*endArrival\(arriving\);/);
  srcMatch(cut(s, 'void Scene::unloadCell(', 'void Scene::loadCell('), /mArrival\.unloaded\(cell\);/);
  srcMatch(cut(s, 'bool Scene::hasCellChangedFor(', 'getActiveCells'), /mArrival\.changed\(cell\)\)\s*return \*early;/);
  srcMatch(cut(s, 'void Scene::markCellAsUnchanged()', 'void Scene::insertCell('), /mArrival\.scriptsRan\(\);\s*(?:m\w+\.scriptsRan\(\);\s*)*mCellChanged = false;/);
});
