// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2705: an archer's copy leans into its aim. The engine tilts the upper body by pitch x a factor set only in its
// own attack states, and a copy's shot (scripts/mp/puppet.lua) enters none of them: friends and enemies held bow,
// crossbow and throwing arm level whatever they shot at. mwmp/copyaim.hpp is the rule, compiled here with the host
// c++ on the key times of xbase_anim.kf; the last test pins that character.cpp asks it, for copies only.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APPS = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const CHAR = join(APPS, 'mwmechanics', 'character.cpp');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const srcOpts = existsSync(CHAR) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !existsSync(CHAR) ? srcOpts : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

const DRIVER = `
#include "copyaim.hpp"
#include <cmath>
#include <cstdio>
static int failed = 0;
#define CHECK(c) do { if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
static bool near(float a, float b) { return std::fabs(a - b) < 0.01f; }
int main()
{
    const auto bow = [](float t) { return MWMP::copyAimFactor(t, 309.f, 309.933f, 310.533f, 310.933f, false); };
    CHECK(bow(308.7f) == 0.f);                // taking it out
    CHECK(near(bow(309.4665f), 0.5f));        // half drawn, half leaned
    CHECK(bow(309.933f) == 1.f);              // held
    CHECK(bow(310.467f) == 1.f);              // the release
    CHECK(near(bow(310.733f), 0.5f));         // lowering
    CHECK(near(bow(310.933f), 0.f));
    CHECK(bow(311.05f) == 0.f);               // putting it away
    const auto xbow = [](float t) { return MWMP::copyAimFactor(t, 306.2f, 306.4f, 306.733f, 307.733f, true); };
    CHECK(xbow(306.5f) == 1.f);
    CHECK(near(xbow(306.783f), 0.5f));        // lowered in a tenth of the reload
    CHECK(xbow(307.2f) == 0.f);
    CHECK(MWMP::copyAimFactor(1.f, -1.f, -1.f, -1.f, -1.f, false) == 0.f); // a group without a shot
    CHECK(MWMP::copyAimFactor(1.f, 0.5f, -1.f, -1.f, -1.f, false) == 1.f); // no other keys: no division by them
    if (!failed) std::printf("OK\\n");
    return failed ? 1 : 0;
}
`;

test('OT3-2705: the lean follows the shot: in with the draw, held, out with the follow', opts, () => {
  const dir = tmpDir('copyaim-');
  try {
    const src = join(dir, 'd.cpp');
    const bin = join(dir, 'd');
    writeFileSync(src, DRIVER);
    const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Werror', '-I', join(APPS, 'mwmp'), src, '-o', bin], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const run = spawnSync(bin, [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('OT3-2705: character.cpp asks it for a copy, outside its own attack states', srcOpts, () => {
  const s = readFileSync(CHAR, 'utf8').replace(/\s+/g, ' ');
  const at = s.indexOf('MWMP::copyAimFactor(');
  assert.ok(at > 0, 'character.cpp does not call copyAimFactor');
  const before = s.slice(Math.max(0, at - 700), at);
  assert.ok(before.includes('mUpperBodyState == UpperBodyState::WeaponEquipped'), 'not in the equipped state');
  assert.ok(before.includes('MWMP::isPuppet(mPtr.getCellRef().getRefNum())'), 'not for copies only');
  assert.ok(s.includes('if (MWMP::isPuppet(mPtr.getCellRef().getRefNum())) mAnimation->setPitchFactor(0.f);'), 'an archer killed while aiming keeps the lean as a corpse');
});
