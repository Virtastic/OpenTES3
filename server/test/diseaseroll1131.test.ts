// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1131: most diseases drain a rolled amount (Dampworm 10 to 30 Speed). The player's engine and the sim peer each
// rolled their own, and again at every login: the sheet said 12, the body that walks and fights had 28.
// openmw/apps/openmw/mwmp/steadyroll.hpp is compiled with the host c++; the wiring checks pin where the engine asks it.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const ENGINE = join(ROOT, 'openmw', 'apps', 'openmw'), MWMP = join(ENGINE, 'mwmp');
const here = existsSync(join(MWMP, 'puppets.cpp'));
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const noEngine = { skip: 'openmw/ is not part of the server image' };

const DRIVER = `
#include "steadyroll.hpp"
#include <cstdio>
#include <set>
#include <string>
static int failed = 0;
#define CHECK(c) do { if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
using MWMP::steadyRoll;
int main()
{
    // The page and the peer, whatever the case of the id; and the same at the next login.
    CHECK(steadyRoll("char-1", "dampworm", 0, 10, 30) == steadyRoll("char-1", "Dampworm", 0, 10, 30));
    // Every amount of the range comes up over many characters, none outside it, about evenly.
    std::set<int> seen; int low = 0;
    for (int i = 0; i < 4000; ++i)
    {
        const float v = steadyRoll("char-" + std::to_string(i), "dampworm", 0, 10, 30);
        CHECK(v >= 10 && v <= 30 && v == static_cast<int>(v));
        seen.insert(static_cast<int>(v));
        low += v <= 19;
    }
    CHECK(seen.size() == 21);
    CHECK(low > 1750 && low < 2060); // 10 of 21 amounts: 1905 expected
    // Two effects of one disease, and two diseases, are rolled apart.
    int same = 0, other = 0;
    for (int i = 0; i < 1000; ++i)
    {
        const std::string c = "char-" + std::to_string(i);
        same += steadyRoll(c, "swamp fever", 0, 10, 20) == steadyRoll(c, "swamp fever", 1, 10, 20);
        other += steadyRoll(c, "witbane", 0, 10, 40) == steadyRoll(c, "rockjoint", 0, 10, 40);
    }
    CHECK(same < 150 && other < 80);
    CHECK(steadyRoll("c", "x", 0, 25, 25) == 25);
    CHECK(steadyRoll("c", "x", 0, 30, 10) == 30); // a broken record: no division by zero
    return failed;
}
`;

test('one character has one roll of one disease, on every engine and at every login', here && haveCxx ? {} : { skip: 'no engine tree or no host compiler' }, () => {
  const dir = tmpDir('steadyroll-');
  try {
    writeFileSync(join(dir, 'd.cpp'), DRIVER);
    const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', MWMP, join(dir, 'd.cpp'), '-o', join(dir, 'd')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const run = spawnSync(join(dir, 'd'), [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout.slice(0, 2000));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the engine asks it for the spells of the book, on the player and on a player\'s body', here ? {} : noEngine, () => {
  const fx = readFileSync(join(ENGINE, 'mwmechanics', 'spelleffects.cpp'), 'utf8');
  assert.match(fx, /float magnitude = rollFor\(target, spellParams, effect, \*magicEffect\);/);
  assert.match(fx, /hasFlag\(ESM::ActiveSpells::Flag_SpellStore\)[\s\S]{0,400}MWMP::steadyRoll\(/);
  const lua = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp');
  assert.match(readFileSync(join(lua, 'net.lua'), 'utf8'), /pcall\(mp\.setOwnCharacter, net\.characterId\)/);
  // The peer names the body's character before the record's spells go on it.
  const av = readFileSync(join(lua, 'avatars.lua'), 'utf8');
  const named = av.indexOf('pcall(mp.setAvatarKey, obj, doc.ck)'), spells = av.indexOf('types.Actor.spells(obj):add(worldmp.toLocal(sid))');
  assert.ok(named > 0 && spells > named);
});
