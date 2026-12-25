// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-796: ANOTHER PLAYER'S BODY IS NO WITNESS OF A TRANSFORMATION. The werewolf-witness loop in
// MechanicsManager::setWerewolf counted every NPC in range with line of sight -- player B's puppet
// included -- so A became a globally known werewolf (PCKnownWerewolf 1), the server relayed it to A's
// avatar (AvatarKnownWerewolf) and Korst, a Skaal, turned on A in human form (s724). The crime and
// sneak witnesses already skip avatars and player puppets; this loop now does too. The engine is
// not compiled in this suite, so the rule is checked by shape (as saydonesuspended.test.ts does).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CPP = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'mechanicsmanagerimp.cpp');
const HPP = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp', 'puppets.hpp');
const skip = existsSync(CPP) && existsSync(HPP) ? false : 'no engine tree here (the server image)';

test('the werewolf-witness loop skips avatars and other players\' puppets', { skip }, () => {
  const cpp = readFileSync(CPP, 'utf8');
  const i = cpp.indexOf('// Witnesses of the player\'s transformation will make them a globally known werewolf');
  assert.ok(i >= 0, 'the witness loop is where this test expects it');
  const loop = cpp.slice(i, cpp.indexOf('if (detected)', i));
  const skipAt = loop.search(/if \(MWMP::isAvatar\(neighborRef\) \|\| MWMP::isPlayerPuppet\(neighborRef\)\)\s*continue;/);
  const losAt = loop.indexOf('getLOS(neighbor, actor)');
  assert.ok(skipAt >= 0, 'a player body is skipped in the loop');
  assert.ok(losAt > skipAt, 'before the line-of-sight / awareness test that makes it a witness');
  // The include trap: the predicates are declared by a header the file includes, unconditionally.
  srcMatch(cpp, /#include "\.\.\/mwmp\/puppets\.hpp"/);
  const hpp = readFileSync(HPP, 'utf8');
  srcMatch(hpp, /bool isPlayerPuppet\(ESM::RefNum ref\);/);
  srcMatch(hpp, /bool isAvatar\(ESM::RefNum ref\);/);
});

// Finding 1781: a login (or a reload) as the wolf puts the stored form back through the same call. Whoever stood near then "saw the
// transformation": a known werewolf, and a bounty of 1000, for a change nobody had seen. A save game restores the form without it.
test('finding 1781: a login as the wolf has no witnesses', { skip }, () => {
  const cpp = readFileSync(CPP, 'utf8');
  const loop = cpp.indexOf('// Witnesses of the player\'s transformation will make them a globally known werewolf');
  const out = cpp.search(/if \(MWMP::isWolfFormRestoring\(\)\)\s*return;/);
  assert.ok(out >= 0 && out < loop, 'a restored form returns before the witnesses');
  assert.ok(cpp.lastIndexOf('setWerewolfOverlay(werewolf);', loop) < out, 'and after everything the form itself needs');
  srcMatch(readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwlua', 'types', 'npc.cpp'), 'utf8'), /const MWMP::WolfFormRestore quiet\(restored\);/);
  srcMatch(readFileSync(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'identity.lua'), 'utf8'), /NPC\.setWerewolf\(self, true, true\)/);
});

// Finding 2231: a friend's companion stands beside the wolf in camp every night, and it was a witness like any townsperson: known for a
// werewolf from then on, hunted by everybody. The friend's companions report no crime either (finding 022).
test('finding 2231: a companion of somebody in the wolf\'s party is no witness', { skip }, () => {
  const cpp = readFileSync(CPP, 'utf8');
  const i = cpp.indexOf('// Witnesses of the player\'s transformation will make them a globally known werewolf');
  const block = cpp.slice(i, cpp.indexOf('if (detected)', i));
  const ours = block.indexOf('addPartyFollowers(actor, neighbors, oneOfUs);');
  assert.ok(ours > block.indexOf('getActorsInRange('), 'asked of the ones in range');
  assert.ok(ours >= 0 && ours < block.indexOf('for (const MWWorld::Ptr& neighbor'), 'before the witnesses are gone through');
  srcMatch(block, /if \(neighbor == actor \|\| !neighbor\.getClass\(\)\.isNpc\(\) \|\| oneOfUs\.contains\(neighbor\)\)\s*continue;/);
  assert.ok(cpp.indexOf('void addPartyFollowers(') < i, 'declared above');
});
