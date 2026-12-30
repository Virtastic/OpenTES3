// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2664: CellChanged is 1 for one frame, and over thirty retail scripts return while a menu is open before they ask for it. Whoever arrived by a Follow or an accepted invitation, with the
// panel still open, had not arrived for them. The rule (mwworld/arrivalbehindmenu.hpp) is compiled with the host c++; the wiring is read. Whether the panel is still open on arrival needs the game.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, factsOf } from './esmfacts';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw'), WORLD = join(APP, 'mwworld');
const CXX = process.env.CXX || 'c++';
const engine = existsSync(join(WORLD, 'scene.cpp'));
const srcOpts = engine ? {} : { skip: 'openmw/ is not part of the server image' };
const cxxOpts = !engine ? srcOpts
  : spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status !== 0 ? { skip: `no host C++ compiler (${CXX})` } : {};
const src = (...p: string[]) => readFileSync(join(APP, ...p), 'utf8').replace(/\/\/.*$/gm, '').replace(/\s+/g, ' ');

const DRIVER = `
#include "arrivalbehindmenu.hpp"
#include <cstdio>
#include <string>
static int failed = 0;
#define CHECK(x) do { if (!(x)) { ++failed; std::printf("line %d: %s\\n", __LINE__, #x); } } while (0)
struct Frame { bool menu, arrived; };
static MWWorld::ArrivalBehindMenu<int> page;
// "if ( MenuMode == 1 ) return endif  if ( CellChanged == 1 ) ..." : has it seen the arrival?
static bool writ(int ref, Frame f)
{
    page.askedMenu(ref, f.menu, f.arrived);
    return !f.menu && page.askedArrival(ref, f.menu, f.arrived);
}
// the other way round, as bill_gts_skeletal_guardians
static bool guardian(int ref, Frame f)
{
    const bool seen = page.askedArrival(ref, f.menu, f.arrived);
    page.askedMenu(ref, f.menu, f.arrived);
    return seen;
}
static std::string play(std::initializer_list<Frame> frames, bool (*script)(int, Frame))
{
    std::string said;
    for (const Frame& f : frames) { said += script(1, f) ? '1' : '0'; page.scriptsRan(); }
    return said;
}
int main()
{
    CHECK(play({ { false, false }, { false, true }, { false, false }, { false, false } }, writ) == "0100"); // as in the original
    CHECK(play({ { true, false }, { true, true }, { true, false }, { true, false }, { false, false }, { false, false } }, writ) == "000010"); // the finding
    CHECK(play({ { true, true }, { false, false }, { true, false }, { false, false } }, writ) == "0100"); // once, not at the next menu
    CHECK(play({ { true, false }, { true, false }, { false, false } }, writ) == "000"); // a menu without an arrival
    CHECK(play({ { true, true }, { true, false }, { true, true }, { false, false }, { false, false } }, writ) == "00010"); // two arrivals behind one menu
    CHECK(play({ { true, true }, { false, true }, { false, false } }, writ) == "010"); // the menu closes in the frame of a second arrival
    CHECK(play({ { true, true }, { true, false }, { false, false }, { false, false } }, guardian) == "1000"); // it had its answer at once
    // Asked four times in its one frame (the Heart): the same answer each time. And a script that never met the menu hears nothing late.
    writ(1, { true, true }); page.scriptsRan();
    CHECK(writ(1, { false, false }) && page.askedArrival(1, false, false) && page.askedArrival(1, false, false));
    CHECK(!page.askedArrival(2, false, false));
    page.scriptsRan();
    CHECK(!page.askedArrival(1, false, false));
    return failed ? 1 : 0;
}
`;

test('finding 2664: both questions reach the rule, on a multiplayer page alone, and it is over with the frame', srcOpts, () => {
  srcMatch(src('mwscript', 'miscextensions.cpp'), /class OpMenuMode[^}]*const bool open = [^;]*isGuiMode\(\); [^;]*getWorldScene\(\)->scriptAskedMenuMode\([^;]*getReference\(false\), open\); runtime\.push\(open\);/);
  srcMatch(src('mwscript', 'cellextensions.cpp'), /class OpCellChanged[^}]*getReference\(false\);[^}]*scriptAskedCellChanged\(ref, menuOpen\) \? 1 : 0\);/);
  const scene = src('mwworld', 'scene.cpp');
  srcMatch(scene, /void Scene::scriptAskedMenuMode\([^)]*\) \{ if \(!MWMP::isClient\(\) \|\|/);
  srcMatch(scene, /bool Scene::scriptAskedCellChanged\([^)]*\) \{[^}]*if \(!MWMP::isClient\(\) \|\|[^;]*return arrived;/);
  srcMatch(scene, /void Scene::markCellAsUnchanged\(\) \{[^}]*mArrivalBehindMenu\.scriptsRan\(\);[^}]*mCellChanged = false;/);
});

test('finding 2664: the rule, frame by frame', cxxOpts, () => {
  const dir = tmpDir('arrivalmenu2664-');
  try {
    writeFileSync(join(dir, 'main.cpp'), DRIVER);
    const built = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-I', WORLD, join(dir, 'main.cpp'), '-o', join(dir, 'a')], { encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr.slice(0, 2000));
    const ran = spawnSync(join(dir, 'a'), { encoding: 'utf8' });
    assert.equal(ran.status, 0, ran.stdout.slice(0, 2000));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('finding 2664: the scripts it is for, in the game files', { skip: MW ? false : 'no game files' }, async () => {
  const { scripts } = await factsOf(join(MW!, 'Morrowind.esm'));
  const deaf = [...scripts].filter(([, t]) => {
    const c = t.replace(/;.*$/gm, ''), back = c.search(/menumode\s*==\s*1\s*\)\s*return/i), last = c.toLowerCase().lastIndexOf('cellchanged');
    return back >= 0 && last > back;
  }).map(([id]) => id.toLowerCase());
  assert.ok(deaf.length >= 20, `${deaf.length} scripts`);
  for (const id of ['bill_mt_writsaren', 'jsaddhascript']) assert.ok(deaf.includes(id), id);
});
