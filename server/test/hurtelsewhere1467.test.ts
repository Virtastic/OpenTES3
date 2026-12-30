// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1467: A FAST FIRST BLOW FROM THE DOOR. Until the simulator's first word on a cell (a round trip, up to a second
// for a body that loads late) nobody in it was marked as the simulator's, and the page hurt and killed them by itself: dead on one
// screen, counted nowhere. A spell of that moment was worse, it never went out at all. mwmp/pagefight.hpp is compiled with the
// host c++; the wiring checks pin who asks it (the game's weapon handler itself runs in the Lua runner, "finding 1466").
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ENG = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const CXX = process.env.CXX || 'c++';
const src = existsSync(ENG) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !existsSync(ENG) ? src : spawnSync(CXX, ['--version']).status !== 0 ? { skip: `no host C++ compiler (${CXX})` } : {};

const DRIVER = `
#include "pagefight.hpp"
#include "clientnavmesh.hpp"
#include <cstdio>
static int failed = 0;
#define CHECK(c) do { if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
int main()
{
    // client, puppet, self, simulated, creating, openingRoom
    using MWMP::hurtElsewhere;
    CHECK(hurtElsewhere(true, true, false, true, false, false)); // a marked body, as before
    CHECK(hurtElsewhere(true, false, false, true, false, false)); // the first moment behind the door
    CHECK(!hurtElsewhere(true, false, true, true, false, false)); // our own player
    CHECK(!hurtElsewhere(true, false, false, false, false, false)); // nobody simulates (the outage)
    CHECK(!hurtElsewhere(true, false, false, true, true, false)); // a character in the making: its page runs the opening
    CHECK(!hurtElsewhere(true, false, false, true, false, true)); // the two rooms nobody simulates
    CHECK(!hurtElsewhere(false, false, false, false, false, false)); // single player
    CHECK(!hurtElsewhere(false, false, false, true, false, false)); // the simulator's own actors
    CHECK(MWMP::isChargenCell("Seyda Neen, Census and Excise Office"));
    CHECK(!MWMP::isChargenCell("Ebonheart, Imperial Chapels"));
    // Finding 1327: hits nobody comes for never shut out the next one.
    std::vector<int> waiting;
    for (int hit = 0; hit < 300; ++hit)
        MWMP::keepNewest(waiting, hit, 256);
    CHECK(waiting.size() == 256 && waiting.front() == 44 && waiting.back() == 299);
    return failed == 0 ? 0 : 1;
}
`;
test('finding 1467: a page hurts nobody but its own player while the world is simulated', opts, () => {
  const dir = tmpDir('hurtelsewhere-');
  try {
    writeFileSync(join(dir, 'd.cpp'), DRIVER);
    const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', `-I${join(ENG, 'mwmp')}`, join(dir, 'd.cpp'), '-o', join(dir, 'd')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const run = spawnSync(join(dir, 'd'), [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('finding 1467: weapons and our own spells ask it; what an NPC wears works on it as before', src, () => {
  const read = (p: string) => readFileSync(join(ENG, p), 'utf8');
  srcMatch(read('mwmechanics/spelleffects.cpp'), /caster == getPlayer\(\) \? MWMP::isHurtElsewhere\(target\) : MWMP::isPuppet\(target\.getCellRef\(\)\.getRefNum\(\)\)/);
  srcMatch(read('mwmp/luabindings.cpp'), /api\["isHurtElsewhere"\]/);
  srcMatch(read('mwmp/puppets.cpp'), /void recordMagicHit\(const MagicHit& hit\)\s*\{[\s\S]{0,300}?keepNewest\(pending\(\), hit, sMaxPending\);/); // finding 1327
  const lua = readFileSync(join(ENG, '..', '..', 'files', 'data-mw', 'scripts', 'omw', 'combat', 'local.lua'), 'utf8');
  srcMatch(lua, /local function onHit\(data\)\n(?:\s*--[^\n]*\n)*\s*if mp\.isHurtElsewhere\(self\.object\) then return end/);
});

test('finding 2139: with the simulator away our blows and spells hurt nobody on this page either, and none is kept for later', src, () => {
  const p = readFileSync(join(ENG, 'mwmp/puppets.cpp'), 'utf8');
  const ask = /bool isHurtElsewhere\(const MWWorld::Ptr& target\)\s*\{([\s\S]*?)\n    \}/.exec(p)?.[1] ?? '';
  srcMatch(ask, /if \(puppet \|\| !isClient\(\)\)[^\n]*\n\s*return puppet;/);
  assert.ok(!ask.includes('peerRulesBody'), 'the answer does not hang on whether the simulator is up');
  srcMatch(p, /void recordMagicHit\(const MagicHit& hit\)\s*\{\s*(?:\/\/[^\n]*\n\s*)*if \(isClient\(\) && !peerRulesBody\(\) && !isPlayerPuppet\(hit\.mTarget\)\)\s*return;/);
});
