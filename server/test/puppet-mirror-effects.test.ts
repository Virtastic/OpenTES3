// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1538 (pass 198): a friend under Invisibility or Chameleon was drawn SOLID on the watcher's screen
// on WebGL2 even after 82dc48752 brought runtime alpha to the web shaders. global.lua
// MP_AvatarActiveSpells puts the owner's visible effects on the observer's puppet from Lua (caster =
// the puppet itself), and spelleffects.cpp's puppet seam returned before the desktop path added the
// magnitude to the puppet's MagicEffects, so CharacterController::setVisibility read 0 and kept
// alpha 1 (and forwarded the mirror as a self-hit). Static check on the source, plus the predicate.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const fx = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'spelleffects.cpp');
const pup = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp', 'puppets.cpp');
const glob = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'global.lua');
const engine = existsSync(fx) && existsSync(pup) && existsSync(glob) ? {} : { skip: 'openmw/ is not part of the server image' };

test('the puppet seam lets the owner\'s mirrored effects through to MagicEffects', engine, () => {
  const src = readFileSync(fx, 'utf8');
  const i = src.indexOf('MULTIPLAYER, THE WHOLE SEAM');
  assert.ok(i > 0, 'the puppet seam comment moved');
  const seam = src.slice(i, src.indexOf('{', src.indexOf('MWMP::isPuppet(target.getCellRef().getRefNum())', i)));
  // Pass 199: ANY puppet. actors.lua MP_ActorEffects mirrors an NPC's own Invisibility, Light,
  // Paralyze... the same way; isPlayerPuppet here swallowed them (invisible guard drawn solid).
  srcMatch(seam, /isOwnerEffectMirror\(\s*MWMP::isPuppet\(target\.getCellRef\(\)\.getRefNum\(\)\)/,
    'the seam must ask whether the effect is the owner\'s own mirror on ANY puppet (player or NPC)');
  srcMatch(seam, /caster == target/, 'the mirror test must require the puppet itself as caster');
  srcMatch(seam, /Flag_Lua/, 'the mirror test must require a Lua-added spell');
  srcMatch(seam, /&& !ownerMirror\)/, 'the seam condition does not exclude the mirror');
});

test('isOwnerEffectMirror: only a Lua-added self-cast on a puppet', engine, () => {
  const src = readFileSync(pup, 'utf8');
  const m = /bool isOwnerEffectMirror\(bool (\w+), bool casterIsTarget, bool luaAdded\)\s*\{\s*return ([^;]+);/.exec(src);
  assert.ok(m, 'isOwnerEffectMirror missing from puppets.cpp');
  const f = new Function(m[1]!, 'casterIsTarget', 'luaAdded', `return ${m[2]};`);
  for (const p of [false, true]) for (const c of [false, true]) for (const l of [false, true])
    assert.equal(f(p, c, l), p && c && l, `isOwnerEffectMirror(${p}, ${c}, ${l})`);
});

test('the observer adds the mirror with the puppet as caster (what the predicate keys on)', engine, () => {
  const src = readFileSync(glob, 'utf8');
  // The body itself, but for an Absorb of an attribute or a skill, which names nobody (finding 1895; the rule is run in the Lua runner).
  srcMatch(src, /spells:add\(\{ id = localId, effects = effects, caster = av\.mirrorCaster\(localId, effects, p\.obj\),/);
});

test('the NPC relay adds its mirror with the puppet as caster, from Lua (pass 199)', engine, () => {
  const src = readFileSync(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', 'actors.lua'), 'utf8');
  srcMatch(src, /for _, i in ipairs\(sp\.effects\) do put\[#put \+ 1\] = i end/);
  srcMatch(src, /spells:add\(\{ id = localId, effects = put, magnitudes = none, caster = obj,/); // finding 1374
  // What it relays is what must reach MagicEffects: fade, light, freeze, flight.
  const m = /local ACTOR_VISIBLE_EFFECT = \{([^}]+)\}/.exec(src);
  assert.ok(m, 'ACTOR_VISIBLE_EFFECT moved');
  for (const id of ['invisibility', 'chameleon', 'light', 'paralyze', 'levitate'])
    srcMatch(m[1]!, new RegExp(`\\b${id} = true`), id);
});
