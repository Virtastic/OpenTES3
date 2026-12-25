// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2656 (OT3-3603): the simulator took every arrow and bolt out of the air that was 72,000 units from its own idle body, though nobody plays there, and measured rooms by the same
// numbers as the land. The rule (mwmp/shotlife.hpp) is compiled with the host c++; the wiring in projectilemanager is read. The flight itself needs the game (s2420).
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const CXX = process.env.CXX || 'c++';
const engine = existsSync(join(APP, 'mwworld', 'projectilemanager.cpp'));
const srcOpts = engine ? {} : { skip: 'openmw/ is not part of the server image' };
const cxxOpts = !engine ? srcOpts
  : spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status !== 0 ? { skip: `no host C++ compiler (${CXX})` } : {};

const DRIVER = `
#include "shotlife.hpp"
#include <cstdio>
static int failed = 0;
#define CHECK(x) do { if (!(x)) { ++failed; std::printf("line %d: %s\\n", __LINE__, #x); } } while (0)
struct V { float x, y, z; };
static float sqr(V a, V b) { return (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y) + (a.z - b.z) * (a.z - b.z); }
int main()
{
    // Where the simulator's own body may stand (north-east of Dagon Fel), and shots of 1,000 units elsewhere.
    const V idle{ 62000, 185000, 600 };
    const V starts[] = { { 100, 200, -150 }, { -22000, -17000, 600 }, { 143000, 36000, 300 }, { -11000, -71000, 300 } };
    for (const V& s : starts)
    {
        const V now{ s.x + 1000, s.y, s.z };
        CHECK(!MWMP::shotIsGone(true, sqr(now, idle), sqr(now, s), 2.f)); // the finding
        CHECK(MWMP::shotIsGone(false, sqr(now, idle), sqr(now, s), 2.f)); // a page: by the player, as ever
        CHECK(!MWMP::shotIsGone(false, sqr(now, s), sqr(now, idle), 500.f)); // and never by the clock
    }
    // An arrow that has left the world falls until it is far enough away; a bolt that stands still ends by the clock.
    const V at{ 0, 0, 0 };
    float z = 0.f, v = 0.f, t = 0.f;
    while (!MWMP::shotIsGone(true, 0.f, sqr({ 0, 0, z }, at), t) && t < 1000.f)
        for (int i = 0; i < 20; ++i, t += 0.1f)
            z += (v -= 62.7f * 0.1f) * 0.1f;
    CHECK(t < 60.f);
    CHECK(!MWMP::shotIsGone(true, 0.f, 0.f, 118.f));
    CHECK(MWMP::shotIsGone(true, 0.f, 0.f, 120.f));
    return failed ? 1 : 0;
}
`;

const flat = (f: string): string => readFileSync(join(APP, 'mwworld', f), 'utf8').replace(/\/\/.*$/gm, '').replace(/\s+/g, ' ');

test('finding 2656: the simulator measures a shot from where it began', srcOpts, () => {
  const s = flat('projectilemanager.cpp'), at = s.indexOf('void ProjectileManager::periodicCleanup('), end = s.indexOf('void ProjectileManager::moveMagicBolts(');
  assert.ok(at > 0 && end > at, 'periodicCleanup is gone');
  const look = s.slice(at, end);
  srcMatch(look, /MWMP::shotIsGone\( simPeer, \(pos - playerPos\)\.length2\(\), \(pos - state\.mStart\)\.length2\(\), state\.mSeconds\)/);
  srcMatch(look, /simPeer = MWMP::isSimPeer\(\);/);
  srcNoMatch(look, /72000/);
  // Each look counts its two seconds, and every shot, a saved one too, is given its start where its node is made.
  srcMatch(look, /interval = 2\.0f; mCleanupTimer = interval;.*state\.mSeconds \+= interval;/);
  srcMatch(s, /state\.mNode->setPosition\(pos\); state\.mNode->setAttitude\(orient\); state\.mStart = pos;/);
  srcMatch(flat('projectilemanager.hpp'), /osg::Vec3f mStart; float mSeconds = 0\.f;/);
});

test('finding 2656: the rule, for shots all over the land and in a room, and for what never lands', cxxOpts, () => {
  const dir = tmpDir('shotlife2656-');
  try {
    writeFileSync(join(dir, 'main.cpp'), DRIVER);
    const built = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-I', join(APP, 'mwmp'), join(dir, 'main.cpp'), '-o', join(dir, 'a')], { encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr.slice(0, 2000));
    const ran = spawnSync(join(dir, 'a'), { encoding: 'utf8' });
    assert.equal(ran.status, 0, ran.stdout.slice(0, 2000));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
