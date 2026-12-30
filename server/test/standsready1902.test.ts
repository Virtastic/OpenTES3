// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Finding 1902 (docs/sp-with-friends/1902-everybody-drew-their-weapon-anew.md): the engine's half, read in the source. When
// puppet.lua asks for it is checked in the Lua runner ("finding 1902").
import test from 'node:test';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ENG = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const src = existsSync(ENG) ? {} : { skip: 'openmw/ is not part of the server image' };

test('finding 1902: a copy that stood ready takes its weapon without the drawing, once, before the drawing is chosen', src, () => {
  const read = (p: string) => readFileSync(join(ENG, p), 'utf8');
  const c = read('mwmechanics/character.cpp');
  srcMatch(c, /&& MWMP::takeStandsReady\(mPtr\.getCellRef\(\)\.getRefNum\(\)\)\)\s*\{\s*mWeaponType = weaptype;[\s\S]{0,700}?forcestateupdate = true;\s*(?:#ifdef OMW_TEST_HOOKS[^#]*#endif\s*)?\}[\s\S]{0,200}?const bool isStillWeapon =/);
  // The mark must not wait for a later, real drawing: a stance the engine refused, or a weapon put away before it was taken.
  srcMatch(c, /if \(weaptype == ESM::Weapon::None\)\s*MWMP::takeStandsReady\(mPtr\.getCellRef\(\)\.getRefNum\(\)\);[^\n]*\s*else if \(mWeaponType == ESM::Weapon::None/);
  const p = read('mwmp/puppets.cpp');
  srcMatch(p, /bool takeStandsReady\(ESM::RefNum ref\)\s*\{\s*return !standsReady\(\)\.empty\(\) && standsReady\(\)\.erase\(ref\) != 0;/);
  srcMatch(p, /puppetAi\(\)\.erase\(ref\);\s*[^\n]*\s*standsReady\(\)\.erase\(ref\);/); // no copy any more: it draws as ever
  srcMatch(read('mwmp/luabindings.cpp'), /api\["standReady"\]/);
});
