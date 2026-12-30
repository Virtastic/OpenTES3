// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2599 (OT3-3632): a quest target dies while a menu is open, and the menu stays open over a minute. The server's
// credit for the death (OT3-292) was gone by then, and the dead one's script was told that nobody had died. The rule is
// openmw/mwmp/deathcredit.hpp, compiled here with the host c++ and played frame by frame against a script that does nothing in a menu.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const MWMP = join(APP, 'mwmp');
const CXX = process.env.CXX || 'c++';
const srcOpts = existsSync(MWMP) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !existsSync(MWMP) ? srcOpts
  : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };

test('2599: a credit is not used up while no script can read it', opts, () => {
  const dir = tmpDir('deathcredit-');
  writeFileSync(join(dir, 'd.cpp'), `
#include "deathcredit.hpp"
#include <cstdio>
using namespace MWMP;
// The credit comes, a menu stays open for \`menu\` seconds, then \`play\` seconds pass before the script asks. \`frame\`: seconds a frame takes.
const char* read(float menu, float play, float frame)
{
  float age = 0;
  for (float t = 0; t < menu; t += frame) age = deathCreditAge(age, frame, true);
  for (float t = 0; t < play; t += frame) age = deathCreditAge(age, frame, false);
  return deathCreditHolds(age) ? "read" : "lost";
}
int main()
{
  std::printf("at once: %s\\n", read(0, 0.05f, 0.05f));
  std::printf("the pack open for ten minutes: %s\\n", read(600, 0.05f, 0.05f));
  std::printf("one frame of 75 s, a place that loads: %s\\n", read(0, 75, 75));
  std::printf("two minutes of play without a reader: %s\\n", read(0, 120, 0.05f));
  std::printf("a menu, then two minutes of play: %s\\n", read(600, 120, 0.05f));
}
`);
  const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Werror', '-I', MWMP, '-o', join(dir, 'd'), join(dir, 'd.cpp')], { encoding: 'utf8' });
  assert.equal(cc.status, 0, cc.stderr?.slice(0, 2000));
  assert.deepEqual(spawnSync(join(dir, 'd'), { encoding: 'utf8' }).stdout.trim().split('\n'), [
    'at once: read',
    'the pack open for ten minutes: read',
    'one frame of 75 s, a place that loads: read',
    'two minutes of play without a reader: lost', // as before: an old credit is not kept for the body's next death
    'a menu, then two minutes of play: lost',
  ]);
});

test('2599: the engine goes by it, with the menu the scripts are told of', srcOpts, () => {
  const read = (...p: string[]): string => readFileSync(join(APP, ...p), 'utf8');
  srcMatch(read('mwscript', 'miscextensions.cpp'), /class OpMenuMode[\s\S]{0,250}getWindowManager\(\)->isGuiMode\(\)/, 'what MenuMode asks');
  srcMatch(read('engine.cpp'), /void OMW::Engine::executeLocalScripts\(\)\s*\{[\s\S]{0,300}MWMP::ageOnDeathGrants\(mWindowManager->isGuiMode\(\)\);[\s\S]{0,300}while \(localScripts\.getNext\(script\)\)/,
    'once a frame, before the scripts');
  const s = read('mwmp', 'puppets.cpp');
  srcMatch(s, /void ageOnDeathGrants\(bool menuOpen\)[\s\S]{0,500}g\.mAge = deathCreditAge\(g\.mAge, elapsed, menuOpen\);/);
  srcMatch(s, /bool takeOnDeathGrant\(ESM::RefNum ref\)[\s\S]{0,300}deathCreditHolds\(it->mAge\)/);
  const grant = s.slice(s.indexOf('void grantOnDeath('), s.indexOf('bool takeOnDeathGrant('));
  srcMatch(grant, /g\.mRef == ref \|\| !deathCreditHolds\(g\.mAge\)/, 'a second death takes the place of the first; one that waits behind a menu is not swept away by a new one');
  srcMatch(grant, /if \(v\.size\(\) >= sMaxDeathGrants\)\s*v\.erase\(v\.begin\(\)\);/, 'a menu left open for hours holds no growing list');
  srcMatch(s, /constexpr std::size_t sMaxDeathGrants = 256;/);
});
