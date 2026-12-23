// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 1786 and 1787: WHO TAKES WHAT MAGIC DOES TO A PLAYER'S BARS. The simulator does, and writes them
// to the player's page four times a second. The page runs a copy of the same effects.
//  1786: it took an enemy's harm off once more: a bar too low, a death on the page alone, an Absorb Magicka paid twice.
//  1787: a mine's harm has no duration. It was over before the page told anybody, so nobody paid.
// The rule is openmw/mwmp/ownbar.hpp. The Lua half (identity.lua) is in wasm-build/lua-tests/run.lua.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDir } from './tmpdirs';

const APPS = fileURLToPath(new URL('../../openmw/apps/openmw', import.meta.url));
const EFFECTS = join(APPS, 'mwmechanics/spelleffects.cpp');
const skip = existsSync(EFFECTS) ? false : 'engine sources absent (server-only copy)';
const noGcc = spawnSync('g++', ['--version']).status === 0 ? false : 'no g++';

test('findings 1786, 1787: the rule, compiled, against the simulator\'s bars', { skip: skip || noGcc }, () => {
  const dir = tmpDir('ownbar-');
  writeFileSync(join(dir, 't.cpp'), `#include "${join(APPS, 'mwmp/ownbar.hpp')}"
#include <cstdio>
using namespace MWMP;
const char* n(OwnBar b) { return b == OwnBar::Move ? "move" : b == OwnBar::Reported ? "reported" : "claim"; }
int main() {
  // ruled, mirrored, duration
  std::printf("single player, a mine: %s\\n", n(ownBar(false, false, 0)));
  std::printf("an outage, an enemy's fire: %s\\n", n(ownBar(false, true, 5)));
  std::printf("an enemy's fire: %s\\n", n(ownBar(true, true, 5)));
  std::printf("an enemy's blow without a duration: %s\\n", n(ownBar(true, true, 0)));
  std::printf("a trap: %s\\n", n(ownBar(true, false, 3)));
  std::printf("a worn curse: %s\\n", n(ownBar(true, false, -1)));
  std::printf("a mine: %s\\n", n(ownBar(true, false, 0)));
  std::printf("left: %g %g %g %g %g %g\\n", ownBarLeft(0, 10, -40), ownBarLeft(0, 60, 10), ownBarLeft(0, 0, -5),
    ownBarLeft(2, 10, -15), ownBarLeft(2, -10, -15), ownBarLeft(1, 10, -15));
  std::printf("shown: %g %g %g %g\\n", ownLossShown(0, 60, 10), ownLossShown(0, 60, 0.5f), ownLossShown(0, 60, 0), ownLossShown(2, 60, 10));
}`);
  execFileSync('g++', ['-std=c++20', '-o', join(dir, 't'), join(dir, 't.cpp')]);
  assert.deepEqual(execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim().split('\n'), [
    'single player, a mine: move',
    'an outage, an enemy\'s fire: move',
    'an enemy\'s fire: reported',
    'an enemy\'s blow without a duration: reported',
    'a trap: move',
    'a worn curse: move',
    'a mine: claim',
    // Health 10 - 50 leaves the last point; the dead stay dead; fatigue 10 - 15 is no knockout; magicka is nobody's death.
    'left: 1 10 -5 0 -15 -15',
    'shown: 10 60 60 60',
  ]);
});

test('findings 1786, 1787: the effects go by it', { skip }, () => {
  const s = readFileSync(EFFECTS, 'utf8');
  srcMatch(s, /bool simulatorsBars\([^)]*\)\s*\{\s*return MWMP::isClient\(\) && MWMP::peerRulesBody\(\) && target == MWMechanics::getPlayer\(\);/);
  srcMatch(s, /MWMP::ownBar\(\s*simulatorsBars\(target\), spellParams\.hasFlag\(ESM::ActiveSpells::Flag_Lua\), effect\.mDuration\)/);
  // Every way magic has to a bar keeps the last point.
  srcMatch(s, /void adjustDynamicStat\([^)]*\)\s*\{[^}]*MWMP::ownBarLeft\(/);
  srcMatch(s, /void modDynamicStat\([^)]*\)\s*\{[^}]*MWMP::ownBarLeft\(/);
  // Fire, Shock, Frost, Poison and Damage; and the three Absorbs.
  srcMatch(s, /own == MWMP::OwnBar::Claim && targetStat != Stats::Magicka\)\s*claimHarm\(target, targetStat, effect\.mMagnitude\);\s*else if \(own != MWMP::OwnBar::Reported\)\s*adjustDynamicStat\(/);
  for (const bar of ['Health', 'Magicka', 'Fatigue']) {
    srcMatch(s, new RegExp(`MWMP::OwnBar::Reported\\)[^\\n]*\\n\\s*adjustDynamicStat\\(target, Stats::${bar}, -effect\\.mMagnitude\\);`));
  }
  // ...but not a blast that the simulator's body of the player stands in too (a script that runs on both).
  srcMatch(s, /own == MWMP::OwnBar::Claim && blastOfBoth\(caster, effect\)\)\s*own = MWMP::OwnBar::Reported;/);
  // A script's loss and a mine's are claimed the same way.
  srcMatch(readFileSync(join(APPS, 'mwscript/statsextensions.cpp'), 'utf8'), /const float shown = MWMP::claimOwnLoss\(index, current, after\);/);
});

test('finding 1788: a weapon is worn by the body that strikes the blow', { skip }, () => {
  const s = readFileSync(join(APPS, 'mwmechanics/combat.cpp'), 'utf8');
  srcMatch(s, /void reduceWeaponCondition\([^)]*\)\s*\{(?:(?!setCharge)[\s\S])*attacker == getPlayer\(\) && MWMP::isClient\(\) && MWMP::peerRulesBody\(\)\)\s*return;/);
});

test('findings 1894, 2042: a page wears nobody\'s things under a Disintegrate while a simulator does', { skip }, () => {
  const s = readFileSync(join(APPS, 'mwmechanics/spelleffects.cpp'), 'utf8');
  srcMatch(s, /bool wornElsewhere\(\)\s*\{\s*return MWMP::isClient\(\) && MWMP::peerRulesBody\(\);/);
  for (const what of ['DisintegrateArmor', 'DisintegrateWeapon'])
    srcMatch(s, new RegExp(`effect\\.mEffectId == ESM::MagicEffect::${what}\\)\\s*\\{(?:(?!else if)[\\s\\S])*?if \\(!godmode && !wornElsewhere\\(\\)\\)`));
});

test('findings 2040, 2041: the engine says what a look once a second does not show', { skip }, () => {
  const s = readFileSync(join(APPS, 'mwmechanics/spelleffects.cpp'), 'utf8');
  srcMatch(s, /bool tellsOwner\(const MWWorld::Ptr& target\)\s*\{\s*return MWMP::isSimPeer\(\) && MWMP::isAvatar\(/);
  srcMatch(s, /const bool off = Misc::Rng::roll0to99\(prng\) < magnitude;\s*if \(off && tellsOwner\(target\)\)\s*noteTakenOff\(target, params\);/);
  for (const cured of ['Poison', 'Paralyze'])
    srcMatch(s, new RegExp(`noteCured\\(target, ESM::MagicEffect::${cured}\\);\\s*target\\.getClass\\(\\)\\.getCreatureStats\\(target\\)\\.getActiveSpells\\(\\)\\.purgeEffect\\(\\s*target, ESM::MagicEffect::${cured}\\)`));
  assert.equal(s.match(/damage(?:Attribute|Skill)\(target, effect, effect\.mMagnitude\);\s*noteWorn\(target, caster, spellParams, effect\);/g)?.length, 2);
  srcMatch(readFileSync(join(APPS, 'mwmp/luabindings.cpp'), 'utf8'), /api\["takeAvatarMagic"\]/);
});
