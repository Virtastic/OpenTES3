// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1063 (findings 262, 264): the caster's half of an Absorb hit on a puppet (a peer NPC, a friend).
// The peer applies the forwarded hit with the caster's AVATAR as caster, so the gain sat on the avatar.
// Finding 262 kept it on the local player at the seam, which also kept it when the peer refused or
// reflected the hit, and kept it until a relog when the local copy of the target went away. The peer
// now reports what its instances hold (combat.lua absorbReport, AvatarEffectsBatch `absorb`), the
// server forwards it shape-checked as SelfAbsorb, and the owner mirrors it (identity.applyAbsorb).

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { absorbReportOf } from '../src/core/playerstate';
import type { LTable, LValue } from '../src/proto/lser';

const ROOT = join(import.meta.dirname, '..', '..');
const fx = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'spelleffects.cpp');
const lua = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp');
const engine = existsSync(fx) && existsSync(lua) ? {} : { skip: 'openmw/ is not part of the server image' };

function lt(o: unknown): LValue {
  if (Array.isArray(o)) { const t: LTable = new Map(); o.forEach((v, i) => t.set(i + 1, lt(v))); return t; }
  if (o && typeof o === 'object') { const t: LTable = new Map(); for (const [k, v] of Object.entries(o)) t.set(k, lt(v)); return t; }
  return o as LValue;
}

test('the puppet seam no longer keeps an Absorb gain of its own (the peer\'s instance decides)', engine, () => {
  const src = readFileSync(fx, 'utf8');
  const i = src.indexOf('MULTIPLAYER, THE WHOLE SEAM');
  assert.ok(i > 0, 'the puppet seam comment moved');
  const end = src.indexOf('MWMP::recordMagicHit(hit);', i);
  const seam = src.slice(i, end);
  assert.equal(/keepsAbsorbGain|fortifyAttribute\(caster|fortifySkill\(caster/.test(seam), false,
    'a local gain at the seam survives a peer refusal or reflect');
});

test('absorbReportOf: levels replace, dyn adds, malformed is dropped whole', () => {
  assert.deepEqual(absorbReportOf(lt({ lv: true, levels: [{ stat: 'attr:strength', mag: 10.4 }, { stat: 'skill:longblade', mag: 5 }] })),
    { lv: true, levels: [{ stat: 'attr:strength', mag: 10 }, { stat: 'skill:longblade', mag: 5 }] });
  assert.deepEqual(absorbReportOf(lt({ lv: true })), { lv: true, levels: [] }, 'an empty set ends every gain');
  assert.deepEqual(absorbReportOf(lt({ dyn: [{ stat: 'health', amt: 3 }] })), { dyn: [{ stat: 'health', amt: 3 }] });
  assert.equal(absorbReportOf(lt({ lv: true, levels: [{ stat: 'attr:strength', mag: 5000 }] })), undefined);
  assert.equal(absorbReportOf(lt({ lv: true, levels: [{ stat: 'base:strength', mag: 5 }] })), undefined);
  assert.equal(absorbReportOf(lt({ dyn: [{ stat: 'level', amt: 3 }] })), undefined);
  assert.equal(absorbReportOf(lt({ dyn: [{ stat: 'health', amt: -3 }] })), undefined);
  assert.equal(absorbReportOf(undefined), undefined);
});

test('wiring: peer watches the target and reports; server forwards SelfAbsorb; owner applies', engine, () => {
  const combat = readFileSync(join(lua, 'combat.lua'), 'utf8');
  srcMatch(combat, /combat\.noteAbsorbTarget\(victim, data\.attackerId, casterObj\)/, 'MP_CombatSpellHit must watch an Absorb target');
  srcMatch(combat, /reconcile\.absorbSum\(inst, w\.casterId\)/, 'absorbReport must sum the instances by the avatar caster');
  srcMatch(readFileSync(join(lua, 'avatars.lua'), 'utf8'), /entry\.absorb = ab/, 'avatarEffectsTick must carry absorb');
  srcMatch(readFileSync(join(lua, 'global.lua'), 'utf8'), /MP_SelfAbsorb = function/, 'global must hand SelfAbsorb to the player');
  srcMatch(readFileSync(join(lua, 'player.lua'), 'utf8'), /MP_SelfAbsorb = function\(data\) identity\.applyAbsorb\(data\) end/, 'player applies');
  srcMatch(readFileSync(join(ROOT, 'server', 'src', 'core', 'playerstate.ts'), 'utf8'), /sendEvent\('SelfAbsorb', absorb\)/, 'server forwards');
});
