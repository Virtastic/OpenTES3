// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-843: the sim peer's threat-lite target rank (openmw/apps/openmw/mwmp/threatrule.hpp) is
// compiled with the host c++ and checked on the s651 layout: a tank 400 u off who keeps hitting
// takes the creature off a healer it is biting in melee. OT3-478 clamped the rank at 0, so both
// ranked 0 and the tie kept the healer (s651 failed every run on 75690b46). Skips when openmw/ is
// absent (the server image) or no host compiler is installed.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const HDR = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp', 'threatrule.hpp');
const SEQ = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'aisequence.cpp');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const opts = !existsSync(HDR)
  ? { skip: 'openmw/ is not part of the server image' }
  : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

const DRIVER = `
#include "threatrule.hpp"
#include <cstdio>
static int checks = 0, failed = 0;
#define CHECK(c) do { ++checks; if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
int main()
{
    using MWMP::threatRank;
    // s651: B (current target, never strikes) bitten at 100-400 u; A hits from 300-600 u. The tank
    // wins while it stands less than 768 - 256 = 512 u further off than the bitten body.
    for (float b = 100.f; b <= 400.f; b += 10.f)
        for (float a = 300.f; a <= 600.f; a += 10.f)
            CHECK(threatRank(a, false, true) < threatRank(b, true, false));
    CHECK(threatRank(100.f + 520.f, false, true) > threatRank(100.f, true, false));
    // Without A's blows the nearer current target keeps it (vanilla nearest + sticky).
    CHECK(threatRank(100.f, true, false) < threatRank(400.f, false, false));
    // Sticky: two bodies at almost the same distance do not flip.
    CHECK(threatRank(300.f, true, false) < threatRank(290.f, false, false));
    // The tank who is also the current target holds it against a nearer second hitter-less body.
    CHECK(threatRank(500.f, true, true) < threatRank(50.f, false, false));
    // Monotonic in the adjusted distance on both sides of zero (no plateau that ties).
    for (float d = 0.f; d < 2000.f; d += 1.f)
        CHECK(threatRank(d, false, true) < threatRank(d + 1.f, false, true));
    // A negative rank beats any vanilla (unsigned squared) distance; a positive one is the square.
    CHECK(threatRank(100.f, false, true) < 0.f);
    CHECK(threatRank(1000.f, false, false) == 1000.f * 1000.f);
    std::printf("%d checks, %d failed\\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
`;

test('OT3-843: threatrule.hpp ranks the hitting tank ahead of the bitten healer (host c++)', opts, () => {
  const out = tmpDir('omw-threat-');
  try {
    const src = join(out, 'threatrule_test.cpp');
    const exe = join(out, 'threatrule_test');
    writeFileSync(src, DRIVER);
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-I', join(HDR, '..'), '-o', exe, src], { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
    srcMatch(run.stdout, /\d+ checks, 0 failed/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('OT3-843: AiSequence ranks avatar targets with threatRank, never a clamp at 0', existsSync(SEQ) ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const seq = readFileSync(SEQ, 'utf8');
  srcMatch(seq, /#include "\.\.\/mwmp\/threatrule\.hpp"/);
  srcMatch(seq, /distTo = MWMP::threatRank\(/);
  srcNoMatch(seq, /d > 0\.f \? d \* d : 0\.f/);
});
