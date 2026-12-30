// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2763: A SUMMONED CREATURE THAT WAS KILLED TAKES ITS SPELL WITH IT. The engine on the simulator ends the
// spell; the page of the player who cast it holds the same spell and kept it to its end, and a login called the creature
// again. The engine says it now by the way a Dispel goes (finding 2040, MagicNews): the Lua half and the wire are tested there
// (wasm-build/lua-tests/run.lua "finding 2040", worldeffects.test.ts). Read in the source: no engine runs in this suite.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const APPS = fileURLToPath(new URL('../../openmw/apps/openmw', import.meta.url));
const SUMMONS = join(APPS, 'mwmechanics/summoning.cpp');
const skip = existsSync(SUMMONS) ? false : 'engine sources absent (server-only copy)';

test('finding 2763: the end of a killed summon is said to its summoner, before the spell is gone', { skip }, () => {
  const s = readFileSync(SUMMONS, 'utf8');
  const purge = s.slice(s.indexOf('void purgeSummonEffect('));
  const said = purge.indexOf('tellSummonerItDied(summoner, summon);');
  assert.ok(said > 0 && said < purge.indexOf('.purge('), 'said before the purge: afterwards nothing is left to name');
});

test('finding 2763: only on the simulator, only of a player, and only a spell that did nothing else', { skip }, () => {
  const s = readFileSync(SUMMONS, 'utf8');
  srcMatch(s, /if \(!MWMP::isSimPeer\(\) \|\| !MWMP::isAvatar\(body\)\)\s*return;/);
  // A worn thing's constant summon is no spell of the page's own; a spell with a second effect runs on.
  srcMatch(s, /params\.hasFlag\(ESM::ActiveSpells::Flag_Temporary\) && !effects\.empty\(\)\s*&& std::all_of\(effects\.begin\(\), effects\.end\(\),/);
  srcMatch(s, /effect\.mEffectId == summon\.first && effect\.getActor\(\) == summon\.second/);
  srcMatch(s, /MWMP::noteAvatarMagic\(body,\s*\{ params\.getSourceSpellId\(\)\.serializeText\(\), params\.getActiveSpellId\(\)\.serializeText\(\), -1, 0\.f \}\);/);
});
