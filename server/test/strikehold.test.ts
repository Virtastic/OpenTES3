// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 532: a player's blow on a peaceful placed actor is withheld on the shared original
// (the fight forks), but the weapon's on-strike enchantment landed on it all the same: vanilla casts
// it before the Lua Hit chain where the blow is refused. The sim peer now records such a strike
// (mwmp/strikehold.hpp says for whom) and the scripts land it where the blow went. The rule is
// compiled with the host c++; the engine's use of it is pinned by source. The Lua half is in
// wasm-build/lua-tests/run.lua ("finding 532").

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const APP = join(ROOT, 'openmw', 'apps', 'openmw');
const HDR = join(APP, 'mwmp', 'strikehold.hpp');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const srcOpts = existsSync(HDR) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !existsSync(HDR)
  ? { skip: 'openmw/ is not part of the server image' }
  : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

const DRIVER = `
#include "strikehold.hpp"
#include <cstdio>
static int checks = 0, failed = 0;
#define CHECK(c) do { ++checks; if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
int main()
{
    using MWMP::StrikeVictim;
    const StrikeVictim townsman{ true, false, false, 30 };
    CHECK(MWMP::holdsStrike(true, true, townsman));
    CHECK(!MWMP::holdsStrike(false, true, townsman)); // single player and every client: vanilla
    CHECK(!MWMP::holdsStrike(true, false, townsman)); // an NPC's or a creature's weapon
    CHECK(!MWMP::holdsStrike(true, true, StrikeVictim{ false, false, false, 30 })); // the fork's copy, a spawn, a player
    CHECK(!MWMP::holdsStrike(true, true, StrikeVictim{ true, true, false, 30 })); // a corpse
    CHECK(!MWMP::holdsStrike(true, true, StrikeVictim{ true, false, true, 30 })); // a guard: Respawn, never forks
    CHECK(!MWMP::holdsStrike(true, true, StrikeVictim{ true, false, false, 90 })); // hostile by default: Soul Trap
    CHECK(!MWMP::holdsStrike(true, true, StrikeVictim{ true, false, false, MWMP::kHostileFight }));
    CHECK(MWMP::holdsStrike(true, true, StrikeVictim{ true, false, false, MWMP::kHostileFight - 1 }));
    std::printf("%d checks, %d failed\\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
`;

test('finding 532: only a player\'s strike on a peaceful placed actor waits for its blow\'s verdict (host c++)', opts, () => {
  const dir = tmpDir('strikehold-');
  try {
    writeFileSync(join(dir, 'main.cpp'), DRIVER);
    const bin = join(dir, 'a.out');
    const cc = spawnSync(CXX, ['-std=c++17', '-Wall', '-Wextra', '-Werror', '-I', join(APP, 'mwmp'), join(dir, 'main.cpp'), '-o', bin], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const run = spawnSync(bin, [], { encoding: 'utf8', timeout: 30_000 });
    assert.equal(run.status, 0, run.stdout.slice(-2000));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('finding 532: the engine records the strike before it is inflicted, with the scripts\' own hostile line', srcOpts, () => {
  const cast = readFileSync(join(APP, 'mwmechanics', 'spellcasting.cpp'), 'utf8');
  const at = cast.indexOf('mStrike && strikeWaits(mCaster, mTarget)');
  assert.ok(at > 0, 'CastSpell::cast(item) asks strikeWaits');
  assert.ok(at > cast.indexOf('setEnchantmentCharge(item.getCellRef().getEnchantmentCharge() - castCost)'), 'after the charge was paid');
  assert.ok(at < cast.indexOf('inflict(mTarget, enchantment->mEffects, ESM::RT_Touch)'), 'before the victim is touched');
  srcMatch(cast, /void CastSpell::holdStrike\([\s\S]{0,400}?MWMP::recordHeldStrike\(mCaster\.getCellRef\(\)\.getRefNum\(\), std::move\(held\)\);/);
  srcMatch(cast.slice(at), /^[\s\S]{0,600}?holdStrike\(mTarget, victims, false\);[\s\S]{0,600}?return true;/);
  const rule = readFileSync(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'forkrule.lua'), 'utf8');
  const lua = /forkrule\.HOSTILE_FIGHT = (\d+)/.exec(rule)?.[1];
  const cpp = /kHostileFight = (\d+)/.exec(readFileSync(HDR, 'utf8'))?.[1];
  assert.ok(lua !== undefined && lua === cpp, `HOSTILE_FIGHT ${lua} (Lua) = ${cpp} (engine)`);
});
