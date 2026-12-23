// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1520: a curse that damages an attribute (1 to 20 points for a second) is rolled anew in every frame, so the
// body on the sim peer lost about the middle of the range. The player's own engine is told ONE of those rolls and
// applied that for the whole second: the sheet and the body that fights kept different damage until it was healed.
// openmw/apps/openmw/mwmp/steadyroll.hpp is compiled with the host c++; the wiring check pins where the engine asks it.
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
#include "steadyroll.hpp"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <random>
static int failed = 0;
#define CHECK(c) do { if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
int main()
{
    // One second at 60 frames of a curse of 1 to 20, on the body; the owner is told the roll of some frame of it.
    std::mt19937 rng(7);
    std::uniform_int_distribution<int> die(1, 20), when(0, 59);
    double worst = 0;
    for (int n = 0; n < 200; ++n)
    {
        const int told = when(rng);
        float last = 0, body = 0, owner = 0;
        for (int f = 0; f < 60; ++f)
        {
            const float roll = MWMP::keepsRoll(true, f > 0, last) ? last : static_cast<float>(die(rng));
            last = roll;
            body += roll / 60;
            if (f == told)
                owner = roll;
        }
        worst = std::max(worst, static_cast<double>(std::fabs(body - owner)));
    }
    CHECK(worst < 0.01);
    CHECK(!MWMP::keepsRoll(true, false, 12)); // not applied yet: the first frame rolls
    CHECK(!MWMP::keepsRoll(true, true, 0)); // applied in a frame of no length: nothing was rolled
    CHECK(!MWMP::keepsRoll(false, true, 12)); // everybody else rolls in every frame, as before
    return failed;
}
`;

test('a curse takes from the body what the player is told it took', here && haveCxx ? {} : { skip: 'no engine tree or no host compiler' }, () => {
  const dir = tmpDir('curseroll-');
  try {
    writeFileSync(join(dir, 'd.cpp'), DRIVER);
    const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', MWMP, join(dir, 'd.cpp'), '-o', join(dir, 'd')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const run = spawnSync(join(dir, 'd'), [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout.slice(0, 2000));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the engine keeps the roll of the four effects whose sum stays on a player', here ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const fx = readFileSync(join(ENGINE, 'mwmechanics', 'spelleffects.cpp'), 'utf8');
  const rule = /bool staysOnTheSheet\([\s\S]*?\n    \}/.exec(fx)?.[0] ?? '';
  for (const id of ['DamageAttribute', 'DamageSkill', 'RestoreAttribute', 'RestoreSkill']) assert.ok(rule.includes(`MagicEffect::${id}`), id);
  assert.match(fx, /staysOnTheSheet\(effect\)[\s\S]{0,400}MWMP::keepsRoll\(/);
});
