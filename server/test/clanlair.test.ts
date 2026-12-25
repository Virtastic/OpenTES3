// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1454: on the sim peer `player` is the peer's own player, so Vampire_<Clan>'s
// `player->GetSpell "Vampire <Clan> Specials"` was always 0 and every lair vampire stayed Fight 90
// against a vampire player of its own clan (s728: pelf hit A). mwmp/clanlair.hpp maps the clan
// script to its Specials, and combat.cpp isAggressive spares an avatar whose body carries them.
// Compiled with the host c++; the wiring check pins combat.cpp.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const MWMP = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp');
const HDR = join(MWMP, 'clanlair.hpp');
const COMBAT = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'combat.cpp');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const srcOpts = existsSync(COMBAT) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !existsSync(HDR)
  ? { skip: 'openmw/ is not part of the server image' }
  : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

const DRIVER = `
#include "clanlair.hpp"
#include <cstdio>
static int checks = 0, failed = 0;
#define CHECK(c) do { ++checks; if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
int main()
{
    using MWMP::clanSpecialsFor;
    CHECK(clanSpecialsFor("Vampire_Quarra") == "vampire quarra specials");
    CHECK(clanSpecialsFor("vampire_quarra") == "vampire quarra specials");
    CHECK(clanSpecialsFor("Vampire_Aundae") == "vampire aundae specials");
    CHECK(clanSpecialsFor("VAMPIRE_BERNE") == "vampire berne specials");
    CHECK(clanSpecialsFor("vampire_dust").empty()); // an ingredient id, not a clan script
    CHECK(clanSpecialsFor("Vampire_Quarra2").empty());
    CHECK(clanSpecialsFor("").empty());
    CHECK(clanSpecialsFor("nolore").empty());

    // Finding 980: which avatars an actor spares, by the Specials on the avatar's body.
    using MWMP::vampireSpares;
    const auto body = [](std::string_view own) { return [own](std::string_view spell) { return !own.empty() && spell == own; }; };
    const char* const all[] = { "vampire aundae specials", "vampire berne specials", "vampire quarra specials" };
    for (const char* own : all)
        CHECK(vampireSpares("mararaScript", body(own))); // PCVampire == 1, whatever the clan
    CHECK(!vampireSpares("mararaScript", body(""))); // anybody else meets Fight 90
    CHECK(vampireSpares("Vampire_Quarra", body(all[2])));
    CHECK(!vampireSpares("Vampire_Quarra", body(all[0])));
    CHECK(!vampireSpares("Vampire_Quarra", body("")));
    // Merta and Irarak: vanilla calms them for a Berne vampire for one frame, then sets Fight 90 again.
    for (const char* own : all)
        CHECK(!vampireSpares("mertaScript", body(own)) && !vampireSpares("irarakScript", body(own)));
    CHECK(!vampireSpares("", body(all[0])));
    std::printf("%d checks, %d failed\\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
`;

test('OT3-1454: the three clan scripts map to their Specials, nothing else does', opts, () => {
  const dir = tmpDir('clanlair-');
  try {
    writeFileSync(join(dir, 'main.cpp'), DRIVER);
    const bin = join(dir, 'a.out');
    const cc = spawnSync(CXX, ['-std=c++17', '-I', MWMP, join(dir, 'main.cpp'), '-o', bin], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr);
    const run = spawnSync(bin, [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout + run.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('OT3-1454: isAggressive spares an avatar carrying its clan\'s Specials, after the in-combat check', srcOpts, () => {
  const cc = readFileSync(COMBAT, 'utf8');
  const fn = cc.slice(cc.indexOf('bool isAggressive(const MWWorld::Ptr& actor, const MWWorld::Ptr& target)'), cc.indexOf('float getDistanceToBounds('));
  const inCombat = fn.indexOf('isInCombat(target)');
  const clan = fn.indexOf('MWMP::vampireSpares(');
  assert.ok(inCombat > 0 && clan > inCombat, 'the clan check follows the already-in-combat check');
  srcMatch(fn, /target != getPlayer\(\) && MWMP::isAvatar\(target\.getCellRef\(\)\.getRefNum\(\)\)/);
  srcMatch(fn, /script\.is<ESM::StringRefId>\(\)\s*&& MWMP::vampireSpares\(script\.getRefIdString\(\)/);
  srcMatch(fn, /return spells\.hasSpell\(ESM::RefId::stringRefId\(id\)\);/);
  assert.ok(clan < fn.indexOf('getFightTerm(actor, target)'));
});
