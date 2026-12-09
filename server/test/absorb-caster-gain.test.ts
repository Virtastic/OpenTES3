// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 262): Absorb Attribute / Absorb Skill cast by a player at a puppet (a peer NPC, a
// friend) is forwarded from spelleffects.cpp's puppet seam and applied on the peer with the caster's
// AVATAR as caster, so the fortify half landed on the avatar and the player never got it. The seam
// now keeps the caster's half on the local player at the forwarded roll, stored on the puppet's
// instance so its expiry takes it back. Static check on the source, plus the predicate.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const fx = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'spelleffects.cpp');
const pup = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp', 'puppets.cpp');
const engine = existsSync(fx) && existsSync(pup) ? {} : { skip: 'openmw/ is not part of the server image' };

test('the puppet seam keeps the caster\'s half of Absorb Attribute/Skill on the local player', engine, () => {
  const src = readFileSync(fx, 'utf8');
  const i = src.indexOf('MULTIPLAYER, THE WHOLE SEAM');
  assert.ok(i > 0, 'the puppet seam comment moved');
  const end = src.indexOf('MWMP::recordMagicHit(hit);', i);
  assert.ok(end > i, 'the seam no longer forwards the hit');
  const seam = src.slice(i, end);
  srcMatch(seam, /MWMP::keepsAbsorbGain\(caster == getPlayer\(\), MWMP::isClient\(\), ownGear, absorbStat\)/,
    'the seam must ask keepsAbsorbGain before forwarding the hit');
  srcMatch(seam, /effect\.mMagnitude = hit\.mMagnitude;/, 'the forwarded roll must be stored on the instance (its expiry takes it back)');
  srcMatch(seam, /fortifyAttribute\(caster, effect, effect\.mMagnitude\)/, 'Absorb Attribute must fortify the caster');
  srcMatch(seam, /fortifySkill\(caster, effect, effect\.mMagnitude\)/, 'Absorb Skill must fortify the caster');
  srcMatch(seam, /getMagicEffects\(\)\.add\(/, 'the puppet\'s MagicEffects must carry it, so the removal nets to zero');
  // The expiry path reverses the caster's fortify by the stored magnitude (unchanged vanilla code).
  srcMatch(src, /AbsorbAttribute\)\s*\{\s*const auto caster = worldModel->getPtr\(spellParams\.getCaster\(\)\);\s*restoreAttribute\(target, effect, effect\.mMagnitude\);\s*if \(!caster\.isEmpty\(\)\)\s*fortifyAttribute\(caster, effect, -effect\.mMagnitude\);/,
    'removeMagicEffect must still take the caster\'s Absorb Attribute fortify back');
});

test('keepsAbsorbGain: only the local player\'s own cast, on a client, not gear, Absorb Attribute/Skill', engine, () => {
  const src = readFileSync(pup, 'utf8');
  const m = /bool keepsAbsorbGain\(bool (\w+), bool (\w+), bool (\w+), bool (\w+)\)\s*\{\s*return ([^;]+);/.exec(src);
  assert.ok(m, 'keepsAbsorbGain missing from puppets.cpp');
  const f = new Function(m[1]!, m[2]!, m[3]!, m[4]!, `return ${m[5]!};`) as (a: boolean, b: boolean, c: boolean, d: boolean) => boolean;
  assert.equal(f(true, true, false, true), true);
  assert.equal(f(false, true, false, true), false, 'a friend\'s cast is not ours');
  assert.equal(f(true, false, false, true), false, 'never on the sim peer');
  assert.equal(f(true, true, true, true), false, 'own constant-effect gear is not a cast');
  assert.equal(f(true, true, false, false), false, 'only Absorb Attribute/Skill');
});
