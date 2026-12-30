// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1449: WHICH BODY A NAME MEANS. The centurions of Nchurdamz look for "Larienna Macrina" by name; on the simulator the
// first body with that name was the one of the game files outside, while the one who came along with a player stood before them.
// mwmp/namedbody.hpp compiled with the host c++; the wiring checks pin aiextensions.cpp.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APPS = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const AI = join(APPS, 'mwscript', 'aiextensions.cpp');
const CXX = process.env.CXX || 'c++';
const src = existsSync(AI) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !existsSync(AI) ? src : spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };

const DRIVER = `
#include "namedbody.hpp"
#include <cstdio>
#include <vector>
static int failed = 0;
#define CHECK(c) do { if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
using P = MWMP::BodyPlace;
int main()
{
    int ruin, room; // cells
    const P asker{ true, false, &ruin, 0, 0, 0 };
    const P outside{ true, true, nullptr, 3, 4, 9e6f };
    const P hers{ true, false, &ruin, 0, 0, 400 }, nearer{ true, false, &ruin, 0, 0, 100 };
    const P elsewhere{ true, false, &room, 0, 0, 1 }, hidden{ false, false, &ruin, 0, 0, 1 };
    using V = std::vector<P>;
    CHECK(MWMP::bodyInstead(outside, V{ hers }, asker) == std::size_t(0));
    CHECK(MWMP::bodyInstead(hidden, V{ hers }, asker) == std::size_t(0));
    CHECK(MWMP::bodyInstead(outside, V{ elsewhere, hidden, hers, nearer }, asker) == std::size_t(3)); // the nearest that is here
    CHECK(!MWMP::bodyInstead(hers, V{ nearer }, asker)); // found here: as before
    CHECK(!MWMP::bodyInstead(outside, V{ elsewhere, hidden }, asker)); // nobody here: as before
    CHECK(!MWMP::bodyInstead(outside, V{}, asker));
    const P guard{ true, true, nullptr, 3, 5, 0 }, far{ true, true, nullptr, 9, 9, 1 };
    CHECK(!MWMP::bodyInstead(outside, V{ outside }, guard)); // outdoors, the cell beside it
    CHECK(MWMP::bodyInstead(far, V{ outside }, guard) == std::size_t(0));
    CHECK(!MWMP::bodyInstead(far, V{ hers }, guard)); // a room is not outdoors
    return failed;
}
`;

test('finding 1449: hidden or elsewhere, the name means the copy that is here, else what it meant before', opts, () => {
  const dir = tmpDir('namedbody-');
  try {
    writeFileSync(join(dir, 'main.cpp'), DRIVER);
    const bin = join(dir, 'a.out');
    const cc = spawnSync(CXX, ['-std=c++17', '-I', join(APPS, 'mwmp'), join(dir, 'main.cpp'), '-o', bin], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const run = spawnSync(bin, [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout + run.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('finding 1449: GetDetected, GetLOS and StartCombat look that way, on the simulator only', src, () => {
  const a = readFileSync(AI, 'utf8');
  srcMatch(a, /if \(!MWMP::isSimPeer\(\) \|\| !MWMP::hasVariants\(\)\)\s*return MWBase[^;]*searchPtr\(id, true, false\);\s*return bodyHere\(MWBase[^;]*searchPtr\(id, true, false\), near\);/);
  for (const op of ['OpGetDetected', 'OpGetLineOfSight', 'OpStartCombat']) {
    const at = a.indexOf(`class ${op} `);
    srcMatch(a.slice(at, a.indexOf('\n        };', at)), /searchActorOrAvatar\(/, op);
  }
});
