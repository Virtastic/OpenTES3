// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1525: the sneak sign is the page's, the blow from behind and who attacks are the sim peer's, and each rolled for
// itself whether the player is noticed: the sign said hidden and the blow was an ordinary one.
// openmw/apps/openmw/mwmp/steadyroll.hpp is compiled with the host c++; the wiring check pins where the engine asks it.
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

const DRIVER = `
#include "steadyroll.hpp"
#include <cstdio>
#include <set>
static int failed = 0;
#define CHECK(c) do { if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
using MWMP::awarenessRoll;
int main()
{
    const std::int64_t t0 = 1766460000000;
    // The page looks at its sign, the blow is judged on the peer 80 ms later, whose clock is 40 ms off.
    int apart = 0, hidden = 0;
    for (int i = 0; i < 20000; ++i)
    {
        const std::int64_t t = t0 + i * 137;
        const std::string who = "bandit " + std::to_string(i % 50);
        if (awarenessRoll(who, t) >= 60)
            continue; // noticed: no sign
        ++hidden;
        apart += awarenessRoll(who, t + 120) >= 60;
    }
    CHECK(hidden > 10000);
    CHECK(apart * 100 < hidden * 3); // only where five seconds end in between; two rolls of their own: 40 in 100
    // Every number from 0 to 99, about evenly, and nothing else.
    std::set<int> seen; int low = 0;
    for (int i = 0; i < 20000; ++i)
    {
        const int r = awarenessRoll("ra'gruzgob", t0 + i * 5000ll);
        CHECK(r >= 0 && r <= 99);
        seen.insert(r); low += r < 50;
    }
    CHECK(seen.size() == 100 && low > 9700 && low < 10300);
    // It is kept for five seconds, and two who stand together have each their own.
    int changes = 0, same = 0;
    for (int i = 1; i < 10000; ++i)
        changes += awarenessRoll("a", t0 + i * 100) != awarenessRoll("a", t0 + (i - 1) * 100);
    for (int i = 0; i < 10000; ++i)
        same += awarenessRoll("a", t0 + i * 5000ll) == awarenessRoll("b", t0 + i * 5000ll);
    CHECK(changes > 185 && changes <= 200);
    CHECK(same < 160);
    return failed;
}
`;

test('the sneak sign and the blow from behind hang on one roll', here && haveCxx ? {} : { skip: 'no engine tree or no host compiler' }, () => {
  const dir = tmpDir('awareroll-');
  try {
    writeFileSync(join(dir, 'd.cpp'), DRIVER);
    const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', MWMP, join(dir, 'd.cpp'), '-o', join(dir, 'd')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const run = spawnSync(join(dir, 'd'), [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout.slice(0, 2000));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the engine asks for the shared roll, and rolls itself where no server told its clock', here ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const mm = readFileSync(join(ENGINE, 'mwmechanics', 'mechanicsmanagerimp.cpp'), 'utf8');
  assert.ok(/if \(useCache\)\s*\{[^}]*sharedAwarenessRoll\(observer\.getCellRef\(\)\.getRefId\(\)\.toString\(\)\);\s*return \(shared >= 0 \? shared : observerStats\.getAwarenessRoll\(\)\) >= target;/.test(mm), 'awarenessCheck');
  assert.ok(/if \(!clock\.mKnown\)\s*return -1;/.test(readFileSync(join(MWMP, 'puppets.cpp'), 'utf8')), 'no clock, no shared roll');
});
