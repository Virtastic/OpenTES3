// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2200 (sp-with-friends 1122): on the sim peer a player's body is an NPC to the engine, so its
// magicka maximum was worked out with fNPCbaseMagickaMult (2) where the player's own engine uses
// fPCbaseMagickaMult (1). Each time its Intelligence or Fortify Maximum Magicka moved, the current
// was rescaled to that double maximum, reported, and written into the player's bar: a ring taken off
// and put on again, a potion or a login filled the magicka up.
// openmw/apps/openmw/mwmp/avatarmagicka.hpp is compiled with the host c++; the wiring checks pin where
// the engine asks it. Skips without openmw/ or a host compiler.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const ENGINE = join(ROOT, 'openmw', 'apps', 'openmw');
const MWMP = join(ENGINE, 'mwmp');
const here = existsSync(join(MWMP, 'puppets.cpp'));
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const noEngine = { skip: 'openmw/ is not part of the server image' };

const DRIVER = `
#include "avatarmagicka.hpp"
#include <cmath>
#include <cstdio>
static int checks = 0, failed = 0;
#define NEAR(got, want) do { ++checks; if (std::fabs((got) - (want)) > 0.01f) { ++failed; std::printf("FAIL line %d: %s is %g, not %g\\n", __LINE__, #got, double(got), double(want)); } } while (0)
using MWMP::MagickaPool;
// Retail Morrowind.esm.
static const float PC = 1.f, NPC = 2.f;
static MagickaPool move(bool player, MagickaPool have, float fortifyMaximum, float intelligence)
{
    return MWMP::rescaledMagicka(have, MWMP::baseMagickaMult(player, PC, NPC), fortifyMaximum, intelligence);
}
int main()
{
    // Intelligence 60, half a bar left; a +20 ring goes on, and comes off again.
    MagickaPool owner{ 60, 30 }, avatar{ 60, 30 };
    owner = move(true, owner, 0, 80);
    avatar = move(true, avatar, 0, 80);
    NEAR(owner.mBase, 80.f); NEAR(owner.mCurrent, 40.f);
    NEAR(avatar.mBase, owner.mBase); NEAR(avatar.mCurrent, owner.mCurrent);
    avatar = move(true, avatar, 0, 60);
    NEAR(avatar.mBase, 60.f); NEAR(avatar.mCurrent, 30.f);
    // What the body did as an NPC: 80 in a bar of 80.
    MagickaPool npc = move(false, MagickaPool{ 60, 30 }, 0, 80);
    NEAR(npc.mBase, 160.f); NEAR(npc.mCurrent, 80.f);
    // The Atronach (Fortify Maximum Magicka 20 = +2.0) who does not regenerate: a spent bar stays spent.
    MagickaPool atronach = move(true, MagickaPool{ 180, 0 }, 20, 80);
    NEAR(atronach.mBase, 240.f); NEAR(atronach.mCurrent, 0.f);
    MagickaPool some = move(true, MagickaPool{ 180, 45 }, 20, 80);
    NEAR(some.mCurrent, 60.f);
    // A werewolf's Intelligence of 0, and back: no division by zero.
    MagickaPool wolf = move(true, MagickaPool{ 60, 30 }, 0, 0);
    NEAR(wolf.mBase, 0.f); NEAR(wolf.mCurrent, 0.f);
    wolf = move(true, wolf, 0, 60);
    NEAR(wolf.mBase, 60.f); NEAR(wolf.mCurrent, 0.f);
    std::printf("%d checks, %d failed\\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
`;

test('finding 1122: a player\'s copy has the player\'s magicka maximum (host c++)', !here ? noEngine : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {}, () => {
  const out = tmpDir('omw-magicka-');
  try {
    const src = join(out, 'magicka_test.cpp');
    const exe = join(out, 'magicka_test');
    writeFileSync(src, DRIVER);
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-I', MWMP, '-o', exe, src], { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 2000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-2000)}`);
    srcMatch(run.stdout, /\d+ checks, 0 failed/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('finding 1122: the engine asks that rule, and mp.setAvatar says whose body it is', here ? {} : noEngine, () => {
  const stats = readFileSync(join(ENGINE, 'mwmechanics', 'creaturestats.cpp'), 'utf8');
  const from = stats.indexOf('void CreatureStats::recalculateMagicka()');
  const body = stats.slice(from, stats.indexOf('\n    }\n', from));
  srcMatch(body, /mPlayerBody \|\| this == &player\.getClass\(\)\.getCreatureStats\(player\)/);
  srcMatch(body, /MWMP::baseMagickaMult\(/);
  srcMatch(body, /MWMP::rescaledMagicka\(/);
  const set = stats.slice(stats.indexOf('void CreatureStats::setPlayerBody('));
  srcMatch(set.slice(0, set.indexOf('\n    }\n')), /if \(mPlayerBody == playerBody\)\s*return;[\s\S]*recalculateMagicka\(\);/);
  const lua = readFileSync(join(MWMP, 'luabindings.cpp'), 'utf8');
  const bind = lua.slice(lua.indexOf('api["setAvatar"] ='));
  srcMatch(bind.slice(0, bind.indexOf('\n        };')), /getCreatureStats\(ptr\)\.setPlayerBody\(on\)/);
});
