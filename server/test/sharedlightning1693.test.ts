// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1693: two friends in one thunderstorm saw and heard different lightning: each engine threw its own dice.
// openmw/apps/openmw/mwmp/sharedlightning.hpp is compiled with the host c++; the wiring check pins how the weather asks it.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch, srcNoMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..');
const ENGINE = join(ROOT, 'openmw', 'apps', 'openmw'), MWMP = join(ENGINE, 'mwmp');
const here = existsSync(join(MWMP, 'puppets.cpp'));
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;

const DRIVER = `
#include "sharedlightning.hpp"
#include <cstdio>
#include <map>
#include <set>
static int failed = 0;
#define CHECK(c) do { if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
using Strikes = std::map<std::int64_t, unsigned int>;
struct Player
{
    std::int64_t last = -1;
    Strikes seen;
    int twice = 0;
    void frame(const char* region, std::int64_t clock, float chance = 0.4f * 10 / 60 * 0.25f, int weather = 5)
    {
        MWMP::sharedStrikes(region, weather, chance, clock, last, [&](std::int64_t step, unsigned int distance) { twice += !seen.emplace(step, distance).second; });
    }
};
int main()
{
    const std::int64_t t0 = 1766460000000, hour = 3600000;
    // Two friends: 60 and 11 frames a second, clocks 40 ms before and 30 ms behind the server's, one an hour in the storm already.
    Player a, b, other, blizzard;
    for (std::int64_t t = t0 - hour; t < t0; t += 1000) b.frame("Bitter Coast Region", t);
    for (std::int64_t t = t0; t < t0 + hour; t += 16) a.frame("Bitter Coast Region", t + 40);
    for (std::int64_t t = t0; t < t0 + hour; t += 90) b.frame("bitter coast region", t - 30);
    for (std::int64_t t = t0; t < t0 + hour; t += 16) other.frame("Ashlands Region", t);
    for (std::int64_t t = t0; t < t0 + hour; t += 16) blizzard.frame("Bitter Coast Region", t, 0.4f * 10 / 60 * 0.25f, 9);
    const auto shared = [&](const Player& p) { return Strikes(p.seen.lower_bound(t0 / 250), p.seen.lower_bound((t0 + hour) / 250)); };
    CHECK(shared(a) == shared(b)); // the hour both were there
    CHECK(a.twice == 0 && b.twice == 0);
    // As many as the original's: 0.4 x 10 a minute, 240 an hour; every distance about as often.
    CHECK(a.seen.size() > 190 && a.seen.size() < 290);
    std::map<unsigned int, int> far;
    for (const auto& [step, distance] : a.seen) ++far[distance];
    CHECK(far.size() == 4 && far.rbegin()->first == 3);
    for (const auto& [distance, n] : far) CHECK(n > 35 && n < 90);
    // Another region, or another weather that thunders, has its own.
    int same = 0;
    for (const auto& [step, distance] : a.seen) same += other.seen.count(step) + blizzard.seen.count(step);
    CHECK(same < 25);
    // A page that stood still for a minute gets no burst; one at 2 frames a second misses none.
    Player still, slow, storm;
    still.frame("r", t0, 1.f); still.seen.clear(); still.frame("r", t0 + 60000, 1.f);
    CHECK(still.seen.size() == 4);
    for (std::int64_t t = t0; t < t0 + hour; t += 500) slow.frame("Bitter Coast Region", t + 40);
    CHECK(slow.seen.size() + 1 >= a.seen.size() && slow.seen.size() <= a.seen.size());
    // The clock is put right at each pong: back by 100 ms no strike comes twice, back by a minute the storm goes on.
    for (std::int64_t t = t0; t < t0 + 60000; t += 16) storm.frame("r", t - (t / 5000 % 2) * 100, 1.f);
    CHECK(storm.twice == 0 && storm.seen.size() >= 239);
    storm.seen.clear(); storm.frame("r", t0 - hour, 1.f); storm.frame("r", t0 - hour + 250, 1.f);
    CHECK(storm.seen.size() == 2);
    // None where the storm is not strong enough yet.
    Player calm; for (std::int64_t t = t0; t < t0 + hour; t += 100) calm.frame("r", t, 0.f);
    CHECK(calm.seen.empty());
    return failed;
}
`;

test('OT3-1693: friends in one storm have the same strikes, as many as the original', here && haveCxx ? {} : { skip: 'no engine tree or no host compiler' }, () => {
  const dir = tmpDir('lightning-');
  try {
    writeFileSync(join(dir, 'd.cpp'), DRIVER);
    const cc = spawnSync(CXX, ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', '-I', MWMP, join(dir, 'd.cpp'), '-o', join(dir, 'd')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const run = spawnSync(join(dir, 'd'), [], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stdout.slice(0, 2000));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the weather takes its strikes from the server\'s clock, and throws its own dice in single player only', here ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const w = readFileSync(join(ENGINE, 'mwworld', 'weather.cpp'), 'utf8');
  const fn = w.slice(w.indexOf('float Weather::calculateThunder('), w.indexOf('inline void Weather::flashDecrement('));
  srcMatch(fn, /now = MWMP::serverClockMs\(\); now >= 0\)[\s\S]*MWMP::sharedStrikes\([\s\S]*\}\s*else\s*\{[\s\S]*rollProbability\(prng\)/);
  srcMatch(fn, /thunderChance\(transitionRatio, MWMP::sStrikeStepMs \/ 1000\.f\)/);
  srcNoMatch(w.slice(w.indexOf('inline void Weather::lightningAndThunder('), w.indexOf('RegionWeather::RegionWeather(')), /getPrng/, 'the distance is the shared one');
  srcMatch(readFileSync(join(MWMP, 'puppets.cpp'), 'utf8'), /std::int64_t serverClockMs\(\)\s*\{[\s\S]{0,120}?return -1;/);
});
