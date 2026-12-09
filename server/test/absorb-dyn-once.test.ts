// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 265): Absorb Health/Magicka/Fatigue paid the caster TWICE. The peer applies the
// forwarded hit with the caster's AVATAR as caster, so the engine's own absorb (spelleffects.cpp,
// adjustDynamicStat(caster, ...)) raises the avatar's bar, and the avatar's report (SelfStats) sets the
// owner's bar. Finding 264 also added the reported `dyn` points on the owner (identity.applyAbsorb):
// that local raise is measured as a local gain, claimed as `d`, and the server adds it to the avatar
// again (AvatarRestore `g`): +2x per tick, and it counted against the restore budget.

import test from 'node:test';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const lua = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp');
const fx = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'spelleffects.cpp');
const engine = existsSync(lua) && existsSync(fx) ? {} : { skip: 'openmw/ is not part of the server image' };

test('the peer engine already moves Absorb Health to the caster (the avatar)', engine, () => {
  const src = readFileSync(fx, 'utf8');
  srcMatch(src, /AbsorbHealth\)\s*\{[\s\S]{0,400}adjustDynamicStat\(caster, Stats::Health, effect\.mMagnitude\)/,
    'the engine absorb no longer pays the caster; the owner then needs the dyn points');
});

test('identity.applyAbsorb does not add the dynamic points a second time on the owner', engine, () => {
  const src = readFileSync(join(lua, 'identity.lua'), 'utf8');
  const i = src.indexOf('function identity.applyAbsorb(');
  const end = src.indexOf('\nend\n', i);
  srcMatch(src.slice(i, end + 5), /data\.lv == true/, 'applyAbsorb moved');
  srcNoMatch(src.slice(i, end + 5), /\.current\s*=/, 'applyAbsorb writes a bar: the avatar\'s report already carries it');
});
