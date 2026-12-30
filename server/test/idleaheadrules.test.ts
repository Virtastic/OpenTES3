// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Findings 928, 930, 932: the engine's three rules, compiled with the host c++: when the player's own gear may be put
// on (mwmp/kithold.hpp), where an Intervention lands (mwmp/nearestmarker.hpp, against the search it replaced) and
// whom a script places (mwmp/scriptplaces.hpp, on the retail scripts). The wiring is read from the source.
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
const DATA = process.env.OMW_MWDATA || join(ROOT, 'play', 'mwdata');
const CXX = process.env.CXX || 'c++';
const here = existsSync(join(APP, 'mwmp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = here.skip || spawnSync(CXX, ['--version']).status === 0 ? here : { skip: `no host C++ compiler (${CXX})` };
const read = (...p: string[]) => readFileSync(join(APP, ...p), 'utf8');

function run(driver: string, input = ''): string {
  const out = tmpDir('omw-idle-');
  try {
    const src = join(out, 't.cpp'), exe = join(out, 't');
    writeFileSync(src, driver);
    const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', join(APP, 'mwmp'), '-o', exe, src], { encoding: 'utf8' });
    assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
    const r = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000, input, maxBuffer: 1 << 24 });
    assert.equal(r.status, 0, (r.stdout || '').slice(-2000));
    return r.stdout;
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
}
const HEAD = `
#include <cstdio>
#include <string>
#include <vector>
[[maybe_unused]] static int failed = 0;
#define CHECK(c) do { if (!(c)) { ++failed; std::printf("line %d: %s\\n", __LINE__, #c); } } while (0)
`;

test('finding 928: new gear waits for its files, at most 6 s; what was on before never waits again', opts, () => {
  run(`${HEAD}
#include "kithold.hpp"
using V = std::vector<std::string>;
int main()
{
    MWMP::KitHold<std::string> k;
    CHECK((k.ask({ "shirt", "sword" }, 0) == V{ "shirt", "sword" }));
    CHECK(k.ask({ "sword", "shirt" }, 0.1).empty()); // asked once, whatever the order
    CHECK(!k.here(false, 0.1));
    CHECK(k.here(true, 0.4));
    // Taking off, and on again: nothing to wait for.
    CHECK(k.ask({ "shirt" }, 1).empty() && k.here(false, 1));
    CHECK(k.ask({ "shirt", "sword" }, 2).empty() && k.here(false, 2));
    // Only what is new is asked for; a change of mind does not start the clock again.
    CHECK((k.ask({ "shirt", "axe" }, 10) == V{ "axe" }) && !k.here(false, 10));
    CHECK((k.ask({ "shirt", "bow" }, 14) == V{ "bow" }) && !k.here(false, 15.9));
    CHECK(k.here(false, 16)); // too slow a line: put on as before
    CHECK(k.ask({ "shirt", "bow" }, 17).empty() && k.here(false, 17));
    CHECK((k.ask({ "axe" }, 20) == V{ "axe" })); // it never came
    // Put away again before it came: the old gear needs no waiting.
    CHECK(k.ask({ "shirt" }, 21).empty() && k.here(false, 21));
    return failed != 0;
}`);
});

const OLD = `
#include <algorithm>
#include <cmath>
#include <cstdlib>
#include <limits>
#include <optional>
#include <set>
#include <utility>
using Cell = std::pair<int, int>;
// World::getClosestMarkerFromExteriorPosition as it was: every marker of the world, the smallest square, then SW -> SE -> NE -> NW.
static std::optional<Cell> before(const std::vector<Cell>& markers, int px, int py)
{
    struct Info { Cell m; int col, row; };
    std::vector<Info> valid; int min = std::numeric_limits<int>::max();
    for (const Cell& m : markers)
    {
        const int dx = m.first - px, dy = m.second - py, g = std::max(std::abs(dx), std::abs(dy)) * 2;
        if (g == 0) return m;
        if (g <= min) { if (g < min) { valid.clear(); min = g; } valid.push_back({ m, g / 2 + dx, g / 2 + dy }); }
    }
    std::optional<Cell> best; int first = std::numeric_limits<int>::max();
    for (const Info& i : valid)
    {
        int d = i.row == 0 ? i.col : i.col == min ? min + i.row : i.row == min ? min * 3 - i.col : min * 4 - i.row;
        if (d < first) { best = i.m; first = d; }
    }
    return best;
}`;

test('finding 930: the nearest marker found ring by ring is the one the search of the whole world found', opts, () => {
  run(`${HEAD}
#include "nearestmarker.hpp"
${OLD}
int main()
{
    std::srand(7);
    for (int round = 0; round < 4000; ++round)
    {
        std::vector<Cell> markers;
        for (int i = std::rand() % 9; i > 0; --i) markers.push_back({ std::rand() % 21 - 10, std::rand() % 21 - 10 });
        const std::set<Cell> at(markers.begin(), markers.end());
        const int px = std::rand() % 21 - 10, py = std::rand() % 21 - 10;
        const auto now = MWMP::nearestMarker(px, py, 20, [&](int x, int y) { return at.count({ x, y }) ? MWMP::Marker::Here : MWMP::Marker::None; });
        CHECK(!now.mUnfinished && now.mCell == before(markers, px, py));
        if (failed) return 1;
    }
    // Spread over frames: a search out of time says so, and goes on where it was when it is asked again.
    std::set<Cell> listed; int frames = 0; MWMP::MarkerSearch r;
    do
    {
        int budget = 10; ++frames;
        r = MWMP::nearestMarker(0, 0, 20, [&](int x, int y) {
            if (!listed.count({ x, y }) && budget-- <= 0) return MWMP::Marker::Later;
            listed.insert({ x, y });
            return x == 3 && y == -1 ? MWMP::Marker::Here : MWMP::Marker::None;
        });
    } while (r.mUnfinished && frames < 100);
    CHECK(r.mCell == Cell(3, -1) && frames == 4 && listed.size() < 50); // of 1681
    CHECK(!MWMP::nearestMarker(0, 0, 2, [](int, int) { return MWMP::Marker::None; }).mCell);
    return failed != 0;
}`);
});

/** The text of every script of an ESM, comments and all. */
function scripts(file: string): string[] {
  const d = readFileSync(file), out: string[] = [];
  for (let p = 0; p < d.length;) {
    const size = d.readUInt32LE(p + 4), end = p + 16 + size;
    if (d.toString('latin1', p, p + 4) === 'SCPT') for (let q = p + 16; q < end;) { const n = d.readUInt32LE(q + 4); if (d.toString('latin1', q, q + 4) === 'SCTX') out.push(d.toString('latin1', q + 8, q + 8 + n).replace(/\0/g, '')); q += 8 + n; }
    p = end;
  }
  return out;
}

test('finding 932: whom a script places', opts, (t) => {
  const main = `${HEAD}
#include "scriptplaces.hpp"
#include <iostream>
#include <iterator>
int main()
{
    const std::string all{ std::istreambuf_iterator<char>(std::cin), {} };
    for (std::size_t p = 0, e; p < all.size(); p = e + 1) { e = std::min(all.find('\\x01', p), all.size()); for (const auto& s : MWMP::placedByScript(std::string_view(all).substr(p, e - p))) std::printf("%s\\n", s.c_str()); std::printf("-\\n"); }
}`;
  const got = run(main, ['PlaceAtPC "Dremora Lord" 1, 128, 1', ' placeatme,scamp 1 1 1\nPlaceItem "ash ghoul" 1 2 3 4', ';PlaceAtPC rat 1 1 1\nset x to 1 ; placeatpc rat 1 1 1',
    'PlaceItemCell bear "Some Cell" 0 0 0 0\nPLACEATPC "bear" 1 1 1', 'set placeatpcdone to 1', 'player->placeatpc'].join('\x01'));
  assert.equal(got.replace(/\n/g, ' ').trim(), 'dremora lord - scamp ash ghoul - - bear - - -');
  const esms = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(DATA, f));
  if (!esms.every(existsSync)) { t.skip('the scripts of the retail masters were not read: no retail data'); return; }
  const texts = esms.flatMap(scripts);
  const names = new Set(run(main, texts.join('\x01')).split('\n'));
  for (const who of ['dremora_lord', 'ranes ienith', 'royal guard_karrod', 'skaal_tracker']) assert.ok(names.has(who), who);
});

test('findings 928 to 932: the wiring', opts, () => {
  const s = read('mwworld', 'scene.cpp'), w = read('mwworld', 'worldimp.cpp'), n = read('mwrender', 'npcanimation.cpp');
  // 928: the body and the doll ask before they change; the wait ends on any frame, paused or not.
  srcMatch(n, /void NpcAnimation::equipmentChanged\(\)\s*\{\s*if \(holdKit\(\)\)\s*return;/);
  srcMatch(n, /void NpcAnimation::showWeapons\(bool showWeapon\)\s*\{\s*mShowWeapons = showWeapon;\s*if \(showWeapon && holdKit\(\)\)\s*return;/);
  srcMatch(read('mwrender', 'renderingmanager.cpp'), /void RenderingManager::update\(float dt, bool paused\)\s*\{[\s\S]{0,400}mPlayerAnimation->showKitWhenHere\(\);/);
  srcMatch(read('mwgui', 'inventorywindow.cpp'), /mPreviewHeld = !MWBase::Environment::get\(\)\.getWorld\(\)->playerKitHere\(\);/);
  srcMatch(read('mwgui', 'itemview.cpp'), /prefetchShown\(shown\);/);
  // 929: the effects by their name, and what the player's own magic calls.
  srcMatch(s, /startsWith\("vfx_"\)/);
  srcMatch(s, /getSummonedCreature\([\s\S]{0,400}getBoundItems\(/);
  // 930: the cast and the read-ahead use one search.
  srcMatch(w, /World::getClosestMarkerFromExteriorPosition\([\s\S]{0,900}MWMP::nearestMarker\(/);
  assert.equal(/getExteriorPtrs/.test(w), false, 'the whole world is not listed any more');
  srcMatch(s, /DivineIntervention, "divinemarker"[\s\S]{0,200}AlmsiviIntervention, "templemarker"/);
  // 931, 932
  srcMatch(s, /"werewolf blood"/);
  srcMatch(s, /MWMP::placedByScript\(/);
});
