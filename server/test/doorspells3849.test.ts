// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 3849: a move by script keeps the spells of a body on the simulator, as the engine's own doors do. The engine side is C++: source checks; it is played in s2497.
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const APP = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const skip = existsSync(APP) ? false : 'no engine source here';
const src = (f: string) => readFileSync(join(APP, f), 'utf8');

test('finding 3849: the move of a body on the simulator keeps its spells', { skip }, () => {
  srcMatch(src('mwlua/objectbindings.cpp'), /newPtr = world->moveObject\(ptr, destCell, pos, true, cls\.isActor\(\) && MWMP::isSimPeer\(\)\);/);
  srcMatch(src('mwworld/actionteleport.cpp'), /world->moveObject\(actor, &worldModel->getCell\(mCellId\), mPosition\.asVec3\(\), true, true\)/, 'the engine\'s own door');
  srcMatch(src('mwworld/worldimp.cpp'), /removeObjectFromScene\(ptr, keepActive\)/);
  srcMatch(src('mwmechanics/actors.cpp'), /if \(!keepActive\)\s*removeTemporaryEffects/);
});

test('finding 3849: the room that closes behind a body does not end them either, and a body deleted out there does', { skip }, () => {
  srcMatch(src('mwmechanics/actors.cpp'), /if \(!MWMP::isSimPeer\(\) \|\| \(left\.getCount\(\) != 0 && !MWMP::isAvatar\(left\.getRefNum\(\)\)\)\)\s*removeTemporaryEffects\(actor\.getPtr\(\)\);/);
  srcMatch(src('mwworld/worldimp.cpp'), /else if \(MWMP::isSimPeer\(\) && ptr\.getClass\(\)\.isActor\(\) && ptr\.getRefData\(\)\.getCustomData\(\) != nullptr\)\s*ptr\.getClass\(\)\.getCreatureStats\(ptr\)\.getActiveSpells\(\)\.unloadActor\(ptr\);/);
});
