// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2788: a login takes the player home by a change of cell, so MWScript's CellChanged was 1, which it never is when a save is loaded. Fifteen innkeepers then
// lock the room whose night is over, with the guest who had signed out in it inside. The rule (mwworld/loginarrival.hpp) is compiled with the host c++ and asked about the
// scripts of the game files; the wiring is read.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, factsOf } from './esmfacts';

const ROOT = join(import.meta.dirname, '..', '..'), APP = join(ROOT, 'openmw', 'apps', 'openmw'), WORLD = join(APP, 'mwworld');
const CXX = process.env.CXX || 'c++';
const engine = existsSync(join(WORLD, 'scene.cpp'));
const srcOpts = engine ? {} : { skip: 'openmw/ is not part of the server image' };
const cxxOpts = !engine ? srcOpts
  : spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status !== 0 ? { skip: `no host C++ compiler (${CXX})` } : {};
const src = (...p: string[]) => readFileSync(join(APP, ...p), 'utf8').replace(/\/\/.*$/gm, '').replace(/\s+/g, ' ');

const DRIVER = `
#include "loginarrival.hpp"
#include <cstdio>
#include <iostream>
#include <iterator>
static int failed = 0;
#define CHECK(x) do { if (!(x)) { ++failed; std::printf("line %d: %s\\n", __LINE__, #x); } } while (0)
using MWWorld::LoginArrival;
// The innkeeper's script, as the game has it: the night is over once the day is another, and the room is locked at an arrival.
struct Inn
{
    int rent = 1, rentDay = 3;
    bool cleanup = false, locked = false;
    void run(int day, bool cellChanged)
    {
        if (rent != 1) return;
        if (day != rentDay) cleanup = true;
        if (cellChanged && cleanup) { rent = 0; cleanup = false; locked = true; }
    }
};
static const char* const INN = "begin pub\\nif ( CellChanged == 1 )\\n\\"Rent_Door\\"->lock 50\\nendif\\nend";
struct Page
{
    LoginArrival login;
    Inn inn;
    void frame(int day, bool changed)
    {
        if (changed) login.arrived();
        inn.run(day, changed && !(login.here() && LoginArrival::costs(INN, false)));
        login.scriptsRan();
    }
};
int main(int argc, char**)
{
    if (argc > 1)
    {
        const std::string all{ std::istreambuf_iterator<char>(std::cin), {} };
        for (std::size_t at = 0; at < all.size();)
        {
            const std::size_t name = all.find('\\2', at), end = all.find('\\1', at);
            if (LoginArrival::costs(std::string_view(all).substr(name + 1, end - name - 1), argc > 2))
                std::printf("%s\\n", all.substr(at, name - at).c_str());
            at = end + 1;
        }
        return 0;
    }
    { // signed out in the room on day 3, back on day 9: open until they leave and come again
        Page p;
        p.login.announced(); p.frame(9, false); p.frame(9, true); p.frame(9, false);
        CHECK(!p.inn.locked && p.inn.rent == 1);
        p.frame(9, true);
        CHECK(p.inn.locked && p.inn.rent == 0);
    }
    { // a visit, no login: locked at once, as in the original
        Page p; p.frame(9, true); CHECK(p.inn.locked);
    }
    { // the same night: nothing to lock
        Page p; p.login.announced(); p.frame(3, true); p.frame(3, true); CHECK(!p.inn.locked);
    }
    { // the way home was not a change of cell: the next door is a visit
        Page p; p.login.announced(); p.frame(9, false); p.frame(9, false); p.frame(9, true); CHECK(p.inn.locked);
    }
    CHECK(LoginArrival::costs("Lock 100", false) && LoginArrival::costs("in_door->Lock, 100", false));
    CHECK(!LoginArrival::costs("\\"x\\"->unlock ; lock it\\nset lockday to 1\\nPlaySound \\"open lock\\"", false));
    CHECK(LoginArrival::costs("\\tDisable\\r", true) && !LoginArrival::costs("Disable", false) && !LoginArrival::costs("GetDisabled", true));
    return failed ? 1 : 0;
}
`;

let bin: { dir: string; exe: string } | undefined;
const build = () => bin ??= (() => {
  const dir = tmpDir('loginarrival2788-'), exe = join(dir, 'a');
  writeFileSync(join(dir, 'main.cpp'), DRIVER);
  const built = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-I', WORLD, join(dir, 'main.cpp'), '-o', exe], { encoding: 'utf8' });
  assert.equal(built.status, 0, built.stderr.slice(0, 2000));
  return { dir, exe };
})();
test.after(() => { if (bin) rmSync(bin.dir, { recursive: true, force: true }); });

test('finding 2788: the innkeeper locks the room at the next visit, not at a login', cxxOpts, () => {
  const ran = spawnSync(build().exe, { encoding: 'utf8' });
  assert.equal(ran.status, 0, ran.stdout.slice(0, 2000));
});

test('finding 2788: in the game files it is for the innkeepers with a door and the Ring of Azura', { ...cxxOpts, ...(MW ? {} : { skip: 'no game files' }) }, async () => {
  const all = new Map<string, string>();
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) {
    if (existsSync(join(MW!, f))) for (const [id, text] of (await factsOf(join(MW!, f))).scripts) all.set(id.toLowerCase(), text);
  }
  const asks = [...all].filter(([, t]) => /cellchanged/i.test(t.replace(/;.*$/gm, '')));
  const input = asks.map(([id, t]) => `${id}\x02${t.replace(/[\x01\x02]/g, ' ')}\x01`).join('');
  const costs = spawnSync(build().exe, ['list'], { input, encoding: 'utf8' }).stdout.trim().split('\n').sort();
  assert.ok(costs.length >= 13, `${costs.length} scripts`);
  assert.deepEqual(costs.filter((id) => !/^(pub_|hessionscript$)/.test(id)), []);
  const ring = asks.filter(([id]) => id === 'ringazurascript').map(([id, t]) => `${id}\x02${t}\x01`).join('');
  assert.equal(spawnSync(build().exe, ['list', 'thing'], { input: ring, encoding: 'utf8' }).stdout.trim(), 'ringazurascript');
});

test('finding 2788: both of the login\'s ways home say so, and the script\'s question comes to the rule', srcOpts, () => {
  const scene = src('mwworld', 'scene.cpp'), lua = readFileSync(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'global.lua'), 'utf8');
  assert.equal(scene.split('mCellChanged = true; mLoginArrival.arrived();').length, 3, 'indoors and outdoors');
  srcMatch(scene, /void Scene::markCellAsUnchanged\(\) \{[^}]*mLoginArrival\.scriptsRan\(\);/);
  srcMatch(scene, /askedArrival\([^;]*arrived && !loginCosts\(ref\)\);/);
  srcMatch(scene, /askedMenu\([^;]*&& !loginCosts\(ref\)\);/);
  srcMatch(src('mwmp', 'luabindings.cpp'), /api\["goesHome"\] = \[\] \{ if \(isClient\(\)\) [^;]*announceLoginArrival\(\);/);
  srcMatch(lua, /function kit\.takeHome\(position\)\s+if mp\.goesHome then pcall\(mp\.goesHome\) end\s+teleportPlayerTo\(position\)/);
  srcMatch(lua, /kit\.readHomeAhead\(restoreTarget\) else kit\.takeHome\(record\.position\)/);
  srcMatch(lua, /> RESTORE_EPSILON then kit\.takeHome\(restoreTarget\)/);
});
