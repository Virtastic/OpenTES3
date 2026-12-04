// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-914: an avatar remembers whom it struck while that actor fights, as the player does, so its
// follower's ~1 s engage check (Actors::engageCombat, an ally's hit-attempt actor) sees the fight.
// s622 at 871d1e5d: the companion never left Follow after A struck the mudcrab, because the
// per-frame "not in combat" clear wiped the avatar's memory one frame after the blow. The rule is
// pure (mwmechanics/hitattempt.hpp, gtest openmw_tests/mwmechanics/testhitattempt.cpp); the wiring
// in actors.cpp is C++ and is source-checked here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const MECH = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics');
const skip = existsSync(join(MECH, 'actors.cpp')) ? false : 'no openmw/ tree here (the server image)';
const read = (f: string) => readFileSync(join(MECH, f), 'utf8');
const between = (src: string, from: string, to: string) => {
  const a = src.indexOf(from);
  assert.ok(a >= 0, `missing: ${from}`);
  const b = src.indexOf(to, a + from.length);
  assert.ok(b > a, `missing after it: ${to}`);
  return src.slice(a, b);
};

test('the per-frame hit-attempt clear treats an avatar as a player body', { skip }, () => {
  const block = between(read('actors.cpp'), 'If dead or no longer in combat, no longer store any actors who attempted to hit us',
    'OT3-698: an actor far from every player body');
  srcMatch(block, /playerBody = isPlayer \|\| MWMP::isAvatar\(/, 'an avatar counts as a player body');
  srcMatch(block, /dropsOwnHitAttempt\(\s*playerBody,/, 'the own-memory clear goes through the pure rule');
  srcNoMatch(block, /if \(!isPlayer\s*&&\s*\(actor\.getPtr\(\)\.getClass\(\)\.getCreatureStats/, 'the old !isPlayer-only clear is gone');
  srcMatch(block, /playerBodyHitAttemptStale\(/, "an avatar forgets a foe that stopped fighting (the player's foe-side clear)");
});

test('the pure rule: a player body keeps its memory out of combat, any other actor drops it', { skip }, () => {
  const h = read('hitattempt.hpp');
  const own = between(h, 'inline bool dropsOwnHitAttempt(', '\n    }');
  srcMatch(own, /if \(playerBody\)\s*return false;/);
  srcMatch(own, /return dead \|\| !inCombat \|\| !inProcessingRange;/);
  const stale = between(h, 'inline bool playerBodyHitAttemptStale(', '\n    }');
  srcMatch(stale, /if \(!foeFound \|\| !foeInCell\)\s*return true;/);
});
