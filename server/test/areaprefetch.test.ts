// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1697 (finding 922): what is read ahead for a strider, boat or guide, for Recall and for following the party
// leader. mwmp/areaprefetch.hpp is compiled with the host c++; the wiring is read from the source.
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
const CXX = process.env.CXX || 'c++';
const here = existsSync(join(APP, 'mwmp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = here.skip || spawnSync(CXX, ['--version']).status === 0 ? here : { skip: `no host C++ compiler (${CXX})` };
const read = (...p: string[]) => readFileSync(join(APP, ...p), 'utf8');
const between = (s: string, a: string, b: string) => { const i = s.indexOf(a); assert.ok(i >= 0, a); return s.slice(i, s.indexOf(b, i + a.length)); };

const DRIVER = `
#include "areaprefetch.hpp"
#include <cstdio>
#include <string>
static int failed = 0;
#define CHECK(c) do { if (!(c)) { ++failed; std::printf("line %d: %s\\n", __LINE__, #c); } } while (0)
using Queue = MWMP::AreaPrefetch<int, std::string>;
static std::string order(Queue& q)
{
    std::string out;
    while (!q.empty())
    {
        const bool trip = q.nextIsTrip();
        const auto e = q.take();
        out += (trip ? *e.mTrip : "door") + std::to_string(e.mCell) + (e.mRing ? "r " : " ");
    }
    return out;
}
int main()
{
    Queue q;
    // A door's area is being listed; the Travel window opens with two rows, and the mark is asked for too.
    q.add(1, false); q.add(2, false); q.add(3, true); q.add(4, true);
    CHECK(q.startTrip("balmora")); q.add(5, false, "balmora"); q.add(6, false, "balmora");
    CHECK(q.startTrip("mark")); q.add(7, false, "mark"); q.add(8, true, "mark");
    CHECK(q.startTrip("vivec")); q.add(9, false, "vivec");
    CHECK(!q.nextIsTrip());
    CHECK(order(q) == "door1 door2 balmora5 balmora6 mark7 vivec9 door3r door4r mark8r ");
    // Named once: the window opened again, the mark looked at every few seconds.
    CHECK(!q.startTrip("balmora") && !q.startTrip("mark"));
    // The player went elsewhere half-way: what was not named to its end may be asked for again, the rest not.
    CHECK(q.startTrip("suran")); q.add(1, false, "suran"); q.add(2, false, "suran");
    CHECK(q.startTrip("gnisis")); q.add(3, false, "gnisis");
    q.add(4, true);
    q.take();
    q.clear();
    CHECK(q.empty() && !q.nextIsTrip());
    CHECK(q.startTrip("suran") && q.startTrip("gnisis") && !q.startTrip("balmora"));
    return failed != 0;
}
`;

test('OT3-1697: the landings of every trip before anyone\'s distance, each trip once, one cut short again', opts, () => {
  const out = tmpDir('omw-areapf-');
  try {
    const src = join(out, 't.cpp'), exe = join(out, 't');
    writeFileSync(src, DRIVER);
    const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', join(APP, 'mwmp'), '-o', exe, src], { encoding: 'utf8' });
    assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 3000));
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 30_000 });
    assert.equal(run.status, 0, (run.stdout || '').slice(-3000));
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('OT3-1697: the Travel window, the Recall mark and the party leader\'s trip are named', here, () => {
  const scene = read('mwworld', 'scene.cpp');
  // The window: each row's landing. A click loads in the same frame, so there is no later moment to name it.
  srcMatch(between(read('mwgui', 'travelwindow.cpp'), 'void TravelWindow::setPtr(', '\n    }\n'),
    /for \(const auto& dest : transport\)[\s\S]*addDestination\([\s\S]*prefetchDestination\([^;]*, false\);/);
  // The mark: asked for on a timer, so a login, a spell just learnt and a mark just set all count.
  srcMatch(between(scene, 'void Scene::preloadCells(', '\n    }\n'), /mPlayerTimer[\s\S]*prefetchPlayer\(\)/);
  const mark = between(scene, 'bool Scene::prefetchMagicTrips(', '\n    }\n');
  srcMatch(mark, /MagicEffect::Recall/);
  srcMatch(mark, /getMarkedCell\(\)/);
  // The leader's trip, asked for by the player's script.
  srcMatch(read('mwmp', 'luabindings.cpp'), /api\["prefetchPlace"\][\s\S]{0,900}prefetchDestination\(/);
  // Finding 930: the Interventions too, with a limit on the time their search may take in one frame.
  srcMatch(mark, /findClosestMarker\([\s\S]{0,60}, 2\.0\)/);
  assert.ok(!/getClosestMarker/.test(scene));
});

test('OT3-1697: a trip\'s names go to the page as such to the last cell, or ?pftravel=0 measures nothing', here, () => {
  const scene = read('mwworld', 'scene.cpp');
  const tick = between(scene, 'void Scene::prefetchQueuedCells(', '\n    }\n');
  srcMatch(tick, /const bool trip = mAreaPrefetch\.nextIsTrip\(\);/);
  srcMatch(tick, /while \([^;]*mAreaPrefetch\.nextIsTrip\(\) == trip/);
  srcMatch(tick, /postCellFiles\(out, trip \? 3 : 2\);/);
});

test('OT3-1697: an NPC\'s skeleton is named for its sex and race: only the common one was', here, () => {
  const cell = between(read('mwworld', 'scene.cpp'), 'void collectRefModels(', 'bool removeFromSorted(');
  // The setting is meshes/base_anim_female.nif, and the list puts meshes/ before every name.
  srcMatch(cell, /meshPathForESM3\(Settings::models\(\)\.mBaseanimfemale/);
  srcMatch(cell, /meshPathForESM3\(Settings::models\(\)\.mXargonianswimkna/);
  srcMatch(cell, /correctMeshPath\(VFS::Path::Normalized\(model\)\)/);
  // What npcanimation.cpp opens: if this changes, the names must follow.
  srcMatch(read('mwrender', 'actorutil.cpp'), /else if \(isFemale\)\s*return Settings::models\(\)\.mBaseanimfemale/);
  srcMatch(read('mwrender', 'npcanimation.cpp'), /isBeast && mNpc->mRace\.contains\("argonian"\)/);
});

test('OT3-1697: the page tells a trip from a door', { skip: existsSync(join(ROOT, 'play', 'index.html')) ? false : 'play/ is not here' }, () => {
  const page = readFileSync(join(ROOT, 'play', 'index.html'), 'utf8');
  const src = between(page, '__omwPrefetch: function(text, mode, who){', '\n   },').replace('__omwPrefetch: ', '') + '\n}';
  const run = (search: string, mode: number) => {
    const got: unknown[][] = [];
    const StreamFS = { prefetchPaths: (...a: unknown[]) => got.push(a) };
    new Function('window', 'StreamFS', 'location', `return (${src});`)({ StreamFS }, StreamFS, { search })('a\nb', mode);
    return got.map(([paths, , urgent, tag]) => `${(paths as string[]).join()} ${urgent} ${tag}`).join(';');
  };
  assert.equal(run('', 0), 'a,b false undefined');
  assert.equal(run('', 1), 'a,b true undefined');
  assert.equal(run('', 2), 'a,b false area');
  assert.equal(run('', 3), 'a,b false trip');
  assert.equal(run('?pftravel=0', 3), '');
  assert.equal(run('?pftravel=0', 2), 'a,b false area');
  assert.equal(run('?pfarea=0', 3), 'a,b false trip');
});

test('OT3-2405: of a cell past the grid the page is told the file object paging reads, not the moving model beside it', here, () => {
  // What is read: the model itself; the one with an animation (r/xsiltstrider.nif) only inside the grid.
  srcMatch(read('mwrender', 'objectpaging.cpp'), /model = Misc::ResourceHelpers::correctMeshPath\(model\);\s*if \(activeGrid && [^{]*\{\s*model = Misc::ResourceHelpers::correctActorModelPath\(/);
  // What is named.
  const scene = read('mwworld', 'scene.cpp');
  srcMatch(between(scene, 'void nameModels(', '\n    }\n'), /correctMeshPath\([\s\S]{0,60}\);\s*if \(!paged\)\s*mesh = Misc::ResourceHelpers::correctActorModelPath\(mesh, vfs\);/);
  srcMatch(between(scene, 'void Scene::collectCellFiles(', '\n    }\n'), /nameModels\(models, seen, out, pagedOnly\);/);
});
