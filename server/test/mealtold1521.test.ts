// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1521: whether an eaten ingredient does anything is a roll (about one in six for a beginner). The player's own
// engine rolled it, and the body on the sim peer, told that it worked, rolled again: the bread gave no fatigue, the
// Violet Coprinus carried the player over the water while the body sank. The same roll once more at the next login.
// openmw/apps/openmw/mwmp/toldmeal.hpp is compiled with the host c++; the wiring checks pin where the engine asks it.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ENGINE = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw'), MWMP = join(ENGINE, 'mwmp');
const here = existsSync(join(MWMP, 'puppets.cpp'));
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;

const DRIVER = `
#include "toldmeal.hpp"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <initializer_list>
#include <optional>
static int failed = 0;
#define CHECK(c) do { if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
int main()
{
    // Every meal that worked on the owner's engine (spellutil.cpp rollIngredientEffect), as the body is told of it.
    for (float x : { 8.f, 17.f, 40.f, 90.f, 160.f })
        for (float cost : { 1.f, 2.f, 5.f, 40.f })
            for (bool lasts : { true, false })
                for (int roll = 0; roll <= std::min(x, 99.f); ++roll)
                {
                    const float y = roll / std::min(x, 100.f) * 0.25f * x;
                    const int duration = lasts ? static_cast<int>(y) : 1;
                    const float magnitude = std::max(1.f, std::floor((lasts ? 0.05f * y : y) / (0.1f * cost)));
                    const MWMP::ToldMeal body = MWMP::toldMeal(x, cost, lasts, magnitude);
                    CHECK(body.magnitude == static_cast<int>(magnitude)); // it works, and as strongly
                    CHECK(body.duration >= duration); // the owner's end takes it off; it is never over before
                    CHECK(body.duration <= std::max(1, static_cast<int>(0.25f * x)));
                }
    // Water Walking has no size to be told.
    CHECK(MWMP::toldMeal(17.f, 3.f, true, std::nullopt).magnitude == 1);
    CHECK(MWMP::toldMeal(17.f, 3.f, true, std::nullopt).duration == 4);
    // No page makes a feast of a crumb.
    CHECK(MWMP::toldMeal(17.f, 1.f, true, 5000.f).magnitude == 2);
    CHECK(MWMP::toldMeal(17.f, 1.f, true, -3.f).magnitude == 1);
    CHECK(MWMP::toldMeal(0.f, 0.f, true, 1.f).duration == 1); // a broken record: no division by zero
    return failed;
}
`;

test('what the player ate works on the body as it worked on the player', here && haveCxx ? {} : { skip: 'no engine tree or no host compiler' }, () => {
  const dir = tmpDir('toldmeal-');
  try {
    writeFileSync(join(dir, 'd.cpp'), DRIVER);
    const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', MWMP, join(dir, 'd.cpp'), '-o', join(dir, 'd')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const run = spawnSync(join(dir, 'd'), [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout.slice(0, 2000));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('an effect that comes with its roll does not roll for the ingredient again', here ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const has = (file: string, what: RegExp) => assert.ok(what.test(readFileSync(file, 'utf8')), `${file}: ${what}`);
  const lua = join(ENGINE, 'mwlua', 'magicbindings.cpp');
  has(lua, /getNameAndMagicEffects\(spells\.mActor\.ptr\(\), id, effects, quiet, rolled\)/);
  has(lua, /case ESM::REC_INGR:[\s\S]{0,1200}rolled\s+\? MWMechanics::toldIngredientEffect\([^;]{0,200}: MWMechanics::rollIngredientEffect\(/);
  has(join(ENGINE, 'mwmechanics', 'spellutil.cpp'), /toldIngredientEffect\([\s\S]{0,2200}MWMP::toldMeal\(/);
  // Every copy of a player's running effects hands the table over, empty or not.
  const mp = join(ENGINE, '..', '..', 'files', 'data', 'scripts', 'mp');
  assert.equal(readFileSync(join(mp, 'global.lua'), 'utf8').match(/magnitudes = av\.rolledMagnitudes\(sp\)/g)?.length, 2);
  has(join(mp, 'identity.lua'), /local magnitudes = \{\}[\s\S]{0,700}magnitudes = magnitudes/);
});
