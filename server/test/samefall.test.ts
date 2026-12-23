// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1975: one death, one fall. mwmp/samefall.hpp, compiled with the host c++, and the way of the number from
// the simulator to the page: the death says it (shared.lua fell), the server hands the whole death on, the page tells its
// engine before the kill, the engine plays it. The Lua's part is run in wasm-build/lua-tests/run.lua, "finding 1975".
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const LUA = join(APP, '..', '..', 'files', 'data', 'scripts', 'mp');
const MWMP = join(APP, 'mwmp');
const CXX = process.env.CXX || 'c++';
const srcOpts = existsSync(MWMP) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !existsSync(MWMP) ? srcOpts
  : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };

test('1975: only a copy that was told a fall it has plays that one', opts, () => {
  const dir = tmpDir('samefall-');
  writeFileSync(join(dir, 'd.cpp'), `
#include "samefall.hpp"
static_assert(MWMP::fallToPlay(true, 0, true) == 0 && MWMP::fallToPlay(true, 9, true) == 9);
static_assert(MWMP::fallToPlay(true, -1, true) == -1 && MWMP::fallToPlay(true, 10, true) == -1); // nobody said; nonsense
static_assert(MWMP::fallToPlay(true, 2, false) == -1); // a body without it: the engine's own choice
static_assert(MWMP::fallToPlay(false, 2, true) == -1); // the simulator's own actors, the player
int main() {}
`);
  const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Werror', '-I', MWMP, '-fsyntax-only', join(dir, 'd.cpp')], { encoding: 'utf8' });
  assert.equal(cc.status, 0, cc.stderr?.slice(0, 2000));
});

test('1975: the number goes from the simulator\'s fall to the page\'s', srcOpts, () => {
  const read = (...p: string[]): string => readFileSync(join(...p), 'utf8');
  const character = read(APP, 'mwmechanics', 'character.cpp');
  const pick = character.slice(character.indexOf('void CharacterController::playRandomDeath('), character.indexOf('std::string CharacterController::chooseRandomAttackAnimation'));
  srcMatch(pick, /chooseRandomDeathState\(\);[\s\S]*MWMP::fallToPlay\([\s\S]*playDeath\(startpoint, mDeathState\);/, 'told after the engine\'s own choice, before the fall');
  srcMatch(read(APP, 'mwmechanics', 'creaturestats.cpp'), /void CreatureStats::resurrect\(\)[\s\S]{0,400}mDeathAnimation = -1;/, 'whoever rises forgets it');
  srcMatch(read(MWMP, 'luabindings.cpp'), /if \(!stats\.isDead\(\)\)\s*stats\.setDeathAnimation\(static_cast<signed char>\(fall\)\);/, 'a body that is dead keeps its own');
  srcMatch(read(LUA, 'shared.lua'), /body\.fall = require\('openmw\.mp'\)\.deathFall\(obj\)/, 'the death says it');
  const world = join(import.meta.dirname, '..', 'src', 'core', 'worldstate.ts');
  srcMatch(readFileSync(world, 'utf8'), /relayActor\(cellKey, player\.id, 'ActorDeath', out, ref\.key/, 'the server hands on the whole death');
});
