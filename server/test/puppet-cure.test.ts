// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1063 (finding 480): a player's Cure Blight / Cure Common Disease cast at an NPC or creature went to the
// sim peer only. spelleffects.cpp's puppet seam returned before the desktop path's purgePermanent, so the
// caster's own copy kept the disease; the kwama queens' scripts (client class: they read the journal) poll
// GetBlightDisease on that copy and never saw the cure, so HT_MineCure 70, HH_Stronghold 140 and
// IL_GnisisBlight 50 could not be reached by curing. Static check on the seam, plus the predicate.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const fx = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'spelleffects.cpp');
const pup = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp', 'puppets.cpp');
const engine = existsSync(fx) && existsSync(pup) ? {} : { skip: 'openmw/ is not part of the server image' };

test('the puppet seam cures the caster\'s own copy of an NPC, once per effect instance', engine, () => {
  const src = readFileSync(fx, 'utf8');
  const i = src.indexOf('MULTIPLAYER, THE WHOLE SEAM');
  assert.ok(i > 0, 'the puppet seam comment moved');
  const seam = src.slice(i, src.indexOf('MWMP::recordMagicHit(hit);', i));
  const once = seam.slice(seam.indexOf('Flag_Applied) && !onStrike)'));
  srcMatch(once, /if \(MWMP::curesOwnCopy\(caster == getPlayer\(\), MWMP::isPlayerPuppet\(target\.getCellRef\(\)\.getRefNum\(\)\)\)\)/,
    'the seam never cures the copy the caster\'s client-class scripts read');
  srcMatch(once, /CureCommonDisease\)\s*purgePermanent\(target, &Spells::purgeCommonDisease, ESM::Spell::ST_Disease\)/);
  srcMatch(once, /CureBlightDisease\)\s*purgePermanent\(target, &Spells::purgeBlightDisease, ESM::Spell::ST_Blight\)/);
});

test('curesOwnCopy: our own cast, never at another player\'s puppet (finding 260 answers that one)', engine, () => {
  const src = readFileSync(pup, 'utf8');
  const m = /bool curesOwnCopy\(bool byLocalPlayer, bool playerPuppet\)\s*\{\s*return ([^;]+);/.exec(src);
  assert.ok(m, 'curesOwnCopy missing from puppets.cpp');
  const f = new Function('byLocalPlayer', 'playerPuppet', `return ${m[1]};`);
  for (const me of [false, true]) for (const p of [false, true]) assert.equal(f(me, p), me && !p, `curesOwnCopy(${me}, ${p})`);
});
