// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1882: A LEADER IN ANOTHER ROOM IS NOT NEAR, AND NOT TO BE WALKED TO. The sim peer holds every
// occupied interior at once, each with its own coordinates round 0 (OT3-875 roomsMeet). In the original the room a
// companion was left in is unloaded; here somebody else can keep it going, and the companion walked towards the
// leader's numbers: against a wall indoors, across the land towards 0,0 outdoors.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const AI = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwmechanics');
const src = existsSync(join(AI, 'aifollow.cpp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (f: string) => readFileSync(join(AI, f), 'utf8');

test('finding 1882: a Follow neither starts nor walks for a leader in another room', src, () => {
  const cpp = read('aifollow.cpp');
  srcMatch(cpp, /const bool sameRoom = MWMP::roomsMeet\(actor, target\);/, 'asked once');
  srcMatch(cpp, /if \(sameRoom && targetDir\.length2\(\) < activeRange \* activeRange/, 'the start');
  const stands = cpp.indexOf('if (!sameRoom)'), walks = cpp.indexOf('storage.mMoving = !pathTo(');
  assert.ok(stands > 0 && stands < walks, 'it stands before any step is planned');
  assert.ok(cpp.indexOf('mRemainingDuration = mDuration;') < stands, 'a Follow with an end still ends');
});

test('finding 1882: a guide does not go on without the one it guides', src, () => {
  srcMatch(read('aiescort.cpp'), /bool isInEscortRange\([\s\S]{0,260}?MWMP::roomsMeet\(follower, actor\)/);
});

test('finding 1882: nobody steps aside for a door in another room', src, () => {
  srcMatch(read('aiavoiddoor.cpp'), /for \(auto& neighbor : actors\)[\s\S]{0,400}?if \(!MWMP::roomsMeet\(actor, neighbor\)\)[^\n]*\n\s*continue;[\s\S]*?seq\.stack/);
});
