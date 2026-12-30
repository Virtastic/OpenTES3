// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2657: on the simulator the wind of a storm came from the sky over its own idle body and pushed everybody in the world by it, in houses too; whoever walked in a storm elsewhere felt
// none. The rule (mwphysics/stormwind.hpp) is compiled with the host c++; the wiring is read. How fast somebody walks in a storm needs the game.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw'), PHYSICS = join(APP, 'mwphysics');
const CXX = process.env.CXX || 'c++';
const engine = existsSync(join(PHYSICS, 'movementsolver.cpp'));
const srcOpts = engine ? {} : { skip: 'openmw/ is not part of the server image' };
const cxxOpts = !engine ? srcOpts
  : spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status !== 0 ? { skip: `no host C++ compiler (${CXX})` } : {};
const code = (...p: string[]) => readFileSync(join(APP, ...p), 'utf8').replace(/\/\/.*$/gm, '').replace(/\s+/g, ' ');

const DRIVER = `
#include "stormwind.hpp"
#include <cmath>
#include <cstdio>
static int failed = 0;
#define CHECK(x) do { if (!(x)) { ++failed; std::printf("line %d: %s\\n", __LINE__, #x); } } while (0)
struct V { float x = 0, y = 0; };
using Wind = MWPhysics::StormWind<V>;
// what a walk to the north becomes
static float north(bool peer, const Wind& own, const Wind& sky)
{
    const Wind& w = MWPhysics::windOver(peer, own, sky);
    return w.mStorm ? MWPhysics::windPace(0.25f, w.mDirection.y) : 1.f;
}
static bool is(float a, float b) { return std::fabs(a - b) < 1e-6f; }
int main()
{
    const Wind calm, toNorth{ true, { 0, 1 } }, toSouth{ true, { 0, -1 } };
    CHECK(is(north(true, calm, toSouth), 1.f)); // the finding: a storm over the idle body, somebody in a house or a calm region
    CHECK(is(north(true, toSouth, calm), 0.75f)); // and the other half: a storm where he walks
    CHECK(is(north(true, toNorth, toSouth), 1.25f)); // two storms, each its own
    // A page and single player: the sky over the player, as in the original.
    CHECK(is(north(false, calm, toSouth), 0.75f));
    CHECK(is(north(false, calm, toNorth), 1.25f));
    CHECK(is(north(false, toNorth, calm), 1.f));
    return failed ? 1 : 0;
}
`;

test('finding 2657: the simulator asks for the wind of each body, by its cell and its place', srcOpts, () => {
  const solver = code('mwphysics', 'movementsolver.cpp'), physics = code('mwphysics', 'physicssystem.cpp');
  srcMatch(solver, /wind = windOver\(worldData\.mSimPeer, actor\.mOwnWind, worldData\.mSky\);/);
  srcNoMatch(solver, /mIsInStorm/);
  srcMatch(physics, /if \(MWMP::isSimPeer\(\)\) if \(const auto blows = world->getStormDirectionIn\(cell, ptr\.getRefData\(\)\.getPosition\(\)\.asVec3\(\)\)\) wind = \{ true, \*blows \};/);
  srcMatch(physics, /ActorFrameData\{ \*physicActor, inert, waterCollision, slowFall, waterlevel, isPlayer, wind \}/);
});

test('finding 2657: no wind indoors, and in a region only by the weather it was told', srcOpts, () => {
  srcMatch(code('mwworld', 'worldimp.cpp'), /World::getStormDirectionIn\([^{]*\{ if \(!cell\.isExterior\(\) && !cell\.getCell\(\)->isQuasiExterior\(\)\) return std::nullopt;/);
  srcMatch(code('mwworld', 'weather.cpp'), /WeatherManager::getStormDirectionIn\([^{]*\{ const auto it = mToldWeather\.find\(region\);[^}]*!mWeatherSettings\[it->second\]\.mIsStorm\) return std::nullopt; return calculateStormDirection\(mWeatherSettings\[it->second\]\.mParticleEffect, position\);/);
});

test('finding 2657: the rule, in a house, a storm and two storms', cxxOpts, () => {
  const dir = tmpDir('stormwind2657-');
  try {
    writeFileSync(join(dir, 'main.cpp'), DRIVER);
    const built = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-I', PHYSICS, join(dir, 'main.cpp'), '-o', join(dir, 'a')], { encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr.slice(0, 2000));
    const ran = spawnSync(join(dir, 'a'), { encoding: 'utf8' });
    assert.equal(ran.status, 0, ran.stdout.slice(0, 2000));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
