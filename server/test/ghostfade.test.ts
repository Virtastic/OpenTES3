// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2670: the game's ghosts fade through an ability of their record. The peer's spawns are marked as copies before
// their first update, and the puppet seam of spelleffects.cpp took the ability for a spell somebody had cast at the
// body: never applied, so a Dwemer ghost was drawn almost solid (0.9 instead of 0.4). The predicate, evaluated as
// puppet-mirror-effects.test.ts does it, and its place in the seam.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const OMW = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const fx = join(OMW, 'mwmechanics', 'spelleffects.cpp');
const engine = existsSync(fx) ? {} : { skip: 'openmw/ is not part of the server image' };

test('a copy keeps the fade of its own record, and nothing else of its spell book', engine, () => {
  const m = /bool isOwnLastingFade\(bool puppet, bool casterIsTarget, bool fromSpellBook, bool fades\)\s*\{\s*return ([^;]+);/
    .exec(readFileSync(join(OMW, 'mwmp', 'puppets.cpp'), 'utf8'));
  assert.ok(m, 'isOwnLastingFade missing from puppets.cpp');
  const f = new Function('puppet', 'casterIsTarget', 'fromSpellBook', 'fades', `return ${m[1]};`);
  assert.equal(f(true, true, true, true), true);
  for (const args of [[false, true, true, true], [true, false, true, true], [true, true, false, true], [true, true, true, false]])
    assert.equal(f(...args), false, String(args)); // a real body, a cast by another, worn gear, a regeneration
});

test('the seam lets it through to the ordinary path', engine, () => {
  const src = readFileSync(fx, 'utf8');
  srcMatch(src, /ownFade = MWMP::isOwnLastingFade\([\s\S]{0,120}?caster == target, spellParams\.hasFlag\(ESM::ActiveSpells::Flag_SpellStore\),\s*effect\.mEffectId == ESM::MagicEffect::Chameleon \|\| effect\.mEffectId == ESM::MagicEffect::Invisibility\)/);
  srcMatch(src, /MWMP::isPuppet\(target\.getCellRef\(\)\.getRefNum\(\)\)\)\s*&& !ownFade && !ownerMirror\)/); // since finding 1467 the puppet test has a pair of brackets of its own
});
