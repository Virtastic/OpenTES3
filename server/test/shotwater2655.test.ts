// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2655 (OT3-3602): the simulator threw away every arrow fired lower than the sea, in whatever room: it asked for the water where its own idle body stands, outdoors, and not where
// the shooter stands. The rule (mwworld/waterplane.hpp shotWaterCell) is compiled with the host c++; the wiring in worldimp.cpp is read. Bow, arrow and bodies need the game (s2420).
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const MWWORLD = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwworld');
const CXX = process.env.CXX || 'c++';
const engine = existsSync(join(MWWORLD, 'worldimp.cpp'));
const srcOpts = engine ? {} : { skip: 'openmw/ is not part of the server image' };
const cxxOpts = !engine ? srcOpts
  : spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status !== 0 ? { skip: `no host C++ compiler (${CXX})` } : {};

const DRIVER = `
#include "waterplane.hpp"
#include <cstdio>
static int failed = 0;
#define CHECK(x) do { if (!(x)) { ++failed; std::printf("line %d: %s\\n", __LINE__, #x); } } while (0)
struct Cell { bool water; float level; };
// World::isUnderwater(cell, pos)
static bool under(const Cell* c, float z) { return c != nullptr && c->water && z < c->level; }
int main()
{
    const Cell outdoors{ true, -1.f }, tavern{ false, 0.f }, grotto{ true, -700.f };
    Cell own = outdoors;
    const auto lost = [&](bool peer, const Cell* shooter, const Cell* player, float z) {
        return under(MWWorld::shotWaterCell<Cell>(peer, shooter, player), z);
    };
    CHECK(!lost(true, &tavern, &outdoors, -150.f)); // the finding: a dry room below the sea
    CHECK(!lost(true, &grotto, &outdoors, -600.f)); // above the water of a deep cave
    CHECK(lost(true, &grotto, &outdoors, -800.f)); // in it, as in the original
    CHECK(lost(true, &outdoors, &tavern, -50.f)); // in the sea
    CHECK(!lost(true, &outdoors, &grotto, 100.f));
    CHECK(lost(true, nullptr, &outdoors, -50.f)); // nobody's shot: as before
    // A page and single player ask where the player is, whoever shoots.
    CHECK(lost(false, &tavern, &outdoors, -150.f));
    CHECK(!lost(false, &outdoors, &tavern, -150.f));
    CHECK(MWWorld::shotWaterCell<Cell>(true, &own, nullptr) == &own);
    return failed ? 1 : 0;
}
`;

const launch = (): string => {
  const s = readFileSync(join(MWWORLD, 'worldimp.cpp'), 'utf8'), at = s.indexOf('void World::launchProjectile(');
  assert.ok(at > 0, 'World::launchProjectile is gone');
  return s.slice(at, s.indexOf('\n    }\n', at)).replace(/\/\/.*$/gm, '').replace(/\s+/g, ' ');
};

test('finding 2655: a shot is thrown away only when it starts under water where the SHOOTER stands', srcOpts, () => {
  const s = launch();
  srcNoMatch(s, /isUnderwater\(MWMechanics::getPlayer\(\)/);
  srcMatch(s, /shooterCell = !actor\.isEmpty\(\) && actor\.isInCell\(\) \? actor\.getCell\(\) : nullptr;/);
  srcMatch(s, /isUnderwater\(shotWaterCell\(MWMP::isSimPeer\(\), shooterCell, playerCell\), worldPos\)/);
});

test('finding 2655: the rule, in a tavern, a cave and the sea', cxxOpts, () => {
  const dir = tmpDir('shotwater2655-');
  try {
    writeFileSync(join(dir, 'main.cpp'), DRIVER);
    const built = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-I', MWWORLD, join(dir, 'main.cpp'), '-o', join(dir, 'a')], { encoding: 'utf8' });
    assert.equal(built.status, 0, built.stderr.slice(0, 2000));
    const ran = spawnSync(join(dir, 'a'), { encoding: 'utf8' });
    assert.equal(ran.status, 0, ran.stdout.slice(0, 2000));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
