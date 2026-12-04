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
