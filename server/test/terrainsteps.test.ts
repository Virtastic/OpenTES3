// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// The ground and the merged statics of the next grid, made ahead of the player. In the browser a work item runs in the
// frame that adds it, so all of it was made in one frame, a second before the border. Now a few pieces a frame. The loop
// (components/terrain/preloadsteps.hpp) is compiled with the host c++; who calls it is read from the source.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OMW = join(import.meta.dirname, '..', '..', 'openmw');
const CXX = process.env.CXX || 'c++';
const here = existsSync(OMW) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = here.skip || spawnSync(CXX, ['--version']).status === 0 ? here : { skip: `no host C++ compiler (${CXX})` };
const between = (s: string, a: string, b: string) => { const i = s.indexOf(a); assert.ok(i >= 0, a); return s.slice(i, s.indexOf(b, i + a.length)); };

const DRIVER = `
#include "preloadsteps.hpp"
#include <cstdio>
#include <limits>
#include <vector>
static int failed = 0;
#define CHECK(c) do { if (!(c)) { ++failed; std::printf("line %d: %s\\n", __LINE__, #c); } } while (0)
struct Clock // a clock that only the work moves
{
    using time_point = std::chrono::steady_clock::time_point;
    static inline time_point sNow{};
    static time_point now() { return sNow; }
    static void pass(double ms) { sNow += std::chrono::duration_cast<std::chrono::steady_clock::duration>(std::chrono::duration<double, std::milli>(ms)); }
};
int main()
{
    // A low tier's view at a border: 90 pieces, 13 of them to be made (20 ms each), the others at hand.
    std::vector<int> made(90, 0);
    int frames = 0;
    double worst = 0, all = 0;
    Terrain::PreloadSteps steps;
    CHECK(!steps.begun());
    for (bool done = false; !done; ++frames)
    {
        CHECK(frames < 90);
        const auto t0 = Clock::now();
        done = steps.run(made.size(), 4.0, [&](std::size_t i) { ++made[i]; Clock::pass(i % 7 == 0 ? 20.0 : 0.05); }, Clock());
        CHECK(steps.begun());
        const double ms = std::chrono::duration<double, std::milli>(Clock::now() - t0).count();
        worst = ms > worst ? ms : worst;
        all += ms;
    }
    for (int n : made) CHECK(n == 1);
    CHECK(all > 250.0 && worst < 25.0 && frames <= 15);
    // The border itself: whatever is left, at once.
    Terrain::PreloadSteps rest;
    int n = 0;
    CHECK(!rest.run(5, 4.0, [&](std::size_t) { ++n; Clock::pass(20.0); }, Clock()) && n == 1);
    CHECK(rest.run(5, std::numeric_limits<double>::infinity(), [&](std::size_t) { ++n; Clock::pass(20.0); }, Clock()) && n == 5);
    // Nothing to do is done.
    CHECK(Terrain::PreloadSteps().run(0, 4.0, [&](std::size_t) { ++n; }, Clock()) && n == 5);
    // A piece that throws is not tried for ever.
    Terrain::PreloadSteps bad;
    for (int i = 0; i < 2; ++i) try { bad.run(2, 4.0, [&](std::size_t) { ++n; throw 1; }, Clock()); } catch (int) {}
    CHECK(n == 7 && bad.run(2, 4.0, [&](std::size_t) { ++n; }, Clock()) && n == 7);
    return failed != 0;
}
`;

test('OT3-3248: the next grid is made a few pieces a frame, each once, and what is left at the border at once', opts, () => {
  const out = tmpDir('omw-steps-');
  try {
    const src = join(out, 't.cpp'), exe = join(out, 't');
    writeFileSync(src, DRIVER);
    const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', join(OMW, 'components', 'terrain'), '-o', exe, src], { encoding: 'utf8' });
    assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 3000));
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 30_000 });
    assert.equal(run.status, 0, (run.stdout || '').slice(-3000));
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('OT3-3248: in the browser nobody waits for work that nobody does', here, () => {
  const s = readFileSync(join(OMW, 'apps', 'openmw', 'mwworld', 'cellpreloader.cpp'), 'utf8');
  const fn = (name: string) => between(s, `CellPreloader::${name}(`, '\n    }\n');
  // Not given to the work queue, which would run it to its end at once.
  srcMatch(fn('setTerrainPreloadPositions'), /if \(terrainInSteps\(\)\)\s+return;[^\n]*\n#endif\s+mWorkQueue->addWorkItem\(mTerrainPreloadItem\);/);
  srcMatch(fn('updateCache'), /mTerrainPreloadItem->step\(sTerrainStepMs\);[\s\S]*mTerrainPreloadItem->isDone\(\)/);
  // A grid load finishes it before it waits for it; every other wait gives it up first.
  srcMatch(fn('syncTerrainLoad'), /while \([^;]*isDone\(\)\)\s+mTerrainPreloadItem->step\(std::numeric_limits<double>::infinity\(\)\);\s+#endif[\s\S]*->wait\(listener\)/);
  for (const name of ['abortTerrainPreloadExcept', 'clearAllTasks']) srcMatch(fn(name), /dropTerrainPreload\(\);\s+#endif[\s\S]*mTerrainPreloadItem->waitTillDone\(\)/);
  srcMatch(fn('setTerrainPreloadPositions'), /positions\.empty\(\)\)\s+\{[\s\S]*dropTerrainPreload\(\);/); // indoors; Scene::reloadTerrain
  // One list of pieces with the whole load of preload(): the same view, the same rule for what belongs to it.
  const q = readFileSync(join(OMW, 'components', 'terrain', 'quadtreeworld.cpp'), 'utf8');
  const some = between(q, 'bool QuadTreeWorld::preloadSome(', '\n    }\n'), whole = between(q, 'void QuadTreeWorld::preload(', '\n    }\n');
  for (const line of [/DefaultLodCallback lodCallback\([^;]*;/, /mRootNode->getTree\(\)\.getRoot\(\)\.traverseNodes\([^;]*;/]) {
    srcMatch(whole, line);
    assert.equal(line.exec(some)?.[0], line.exec(whole)?.[0]);
  }
});
