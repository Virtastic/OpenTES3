// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 564: how an NPC feels about ONE character (their admire, bribes, insults, a quest
// result) decided the dialogue on that player's client, but the sim peer, which decides who the NPC
// attacks, weighed the shared disposition only. A strongholder of Fight 85 won over to 100 still drew
// his axe on the player he liked. openmw/apps/openmw/mwmp/personaldisposition.hpp is compiled with the
// host c++; the wiring checks pin where the engine asks it. Skips without openmw/ or a host compiler.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const ENGINE = join(ROOT, 'openmw', 'apps', 'openmw');
const MWMP = join(ENGINE, 'mwmp');
const here = existsSync(join(MWMP, 'puppets.cpp'));
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const noEngine = { skip: 'openmw/ is not part of the server image' };

const DRIVER = `
#include "personaldisposition.hpp"
#include <cstdio>
static int checks = 0, failed = 0;
#define CHECK(c) do { ++checks; if (!(c)) { ++failed; std::printf("FAIL line %d: %s\\n", __LINE__, #c); } } while (0)
int main()
{
    MWMP::PersonalDispositions<int> p;
    const int haki = 85, other = 86;
    CHECK(!p.knows(haki));
    CHECK(p.get(haki, "ann") == 0);
    p.set(haki, "ann", 50);
    // Ann won him over; to Ben he is the stranger he was, and so is every other NPC to Ann.
    CHECK(p.knows(haki) && !p.knows(other));
    CHECK(p.get(haki, "ann") == 50);
    CHECK(p.get(haki, "ben") == 0);
    CHECK(p.get(other, "ann") == 0);
    // The server states the whole modifier each time: the newest replaces the last, never adds.
    p.set(haki, "ann", -20);
    CHECK(p.get(haki, "ann") == -20);
    p.set(haki, "ben", 1000);
    CHECK(p.get(haki, "ben") == 100);
    // Back to nothing is nothing kept.
    p.set(haki, "ann", 0);
    p.set(haki, "ben", 0);
    CHECK(!p.knows(haki));
    // A body first known by its fallback key: what was filed there goes to the character.
    p.set(haki, "#-1:577", 30);
    p.rename("#-1:577", "ann");
    CHECK(p.get(haki, "ann") == 30 && p.get(haki, "#-1:577") == 0);
    p.clear();
    CHECK(!p.knows(haki));
    std::printf("%d checks, %d failed\\n", checks, failed);
    return failed == 0 ? 0 : 1;
}
`;

test('finding 564: a character\'s standing with an NPC is theirs alone (host c++)', !here ? noEngine : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {}, () => {
  const out = tmpDir('omw-disp-');
  try {
    const src = join(out, 'disp_test.cpp');
    const exe = join(out, 'disp_test');
    writeFileSync(src, DRIVER);
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-I', MWMP, '-o', exe, src], { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
    srcMatch(run.stdout, /\d+ checks, 0 failed/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('finding 564: the disposition toward an avatar counts it, and only toward an avatar', here ? {} : noEngine, () => {
  const mech = readFileSync(join(ENGINE, 'mwmechanics', 'mechanicsmanagerimp.cpp'), 'utf8');
  const from = mech.indexOf('int MechanicsManager::getDerivedDisposition(const MWWorld::Ptr& ptr, const MWWorld::Ptr& toward');
  const body = mech.slice(from, mech.indexOf('int MechanicsManager::getBarterOffer(', from));
  srcMatch(body, /if \(towardAvatar\)\s*\{?\s*x \+= MWMP::witnessCrimeDisposition\([^;]*\);\s*(?:\/\/[^\n]*\s*)*x \+= MWMP::personalDisposition\(/);
  const lua = readFileSync(join(MWMP, 'luabindings.cpp'), 'utf8');
  srcMatch(lua, /api\["setPersonalDisposition"\]/);
  const puppets = readFileSync(join(MWMP, 'puppets.cpp'), 'utf8');
  const clear = puppets.slice(puppets.indexOf('void clearAvatars()'));
  assert.ok(clear.slice(0, clear.indexOf('\n    }')).includes('personalDispositions().clear()'), 'a lost session forgets it');
  const key = puppets.slice(puppets.indexOf('void setAvatarKey('));
  assert.ok(key.slice(0, key.indexOf('\n    }')).includes('personalDispositions().rename(old, character)'), 'it follows the character');
});
