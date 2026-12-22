// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1086: each player's blows, counted from the sim peer's lines and said once a minute
// (core/combatstats.ts, combat.summary). Live 2026-12-01: 125 of 127 connecting blows missed and
// the production log could not say whose, at what chance, or how many swings met no body.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CombatStats, whiffReason } from '../src/core/combatstats';

const ROOT = join(process.cwd(), '..');
const NPC = join(ROOT, 'openmw', 'apps', 'openmw', 'mwclass', 'npc.cpp');
const COMBAT = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'combat.cpp');
const skipCpp = existsSync(NPC) && existsSync(COMBAT) ? false : 'openmw/ is not in this build context';

test('OT3-1086: blows, connects, hits, roll failures, reach and whiffs, per player', () => {
  const s = new CombatStats();
  const lines = [
    '[mp] avatar swing found nothing: 2 in range, "mudcrab"@180:behind "rat"@90:angleXY by=#7',
    '[mp] avatar blow: strength=0.3 success=1 victim=none -> no victim by=#7',
    '[mp] avatar hit roll: chance=20 skill="HandToHand"=10 fatigue=290/290 weapon=none victim="mudcrab" agi=40 by=#7',
    '[mp] avatar blow: strength=0.6 success=0 victim="mudcrab" -> applied by=#7',
    '[mp] avatar hit roll: chance=30 skill="HandToHand"=10 fatigue=280/290 weapon=none victim="mudcrab" agi=40 by=#7',
    '[mp] avatar blow: strength=0.9 success=1 victim="mudcrab" -> applied by=#7',
    '[mp] avatar blow: strength=0.9 success=1 victim="mudcrab" -> out of reach by=#7',
    '[mp] avatar blow: strength=0.9 success=0 victim="mudcrab" -> victim dead by=#7',
    // another player, JSON-escaped as the server log carries it
    '[mp] avatar hit roll: chance=6 skill=\\"ShortBlade\\"=15 fatigue=1/1 weapon=\\"chargen dagger\\" victim=\\"imperial guard\\" by=#9',
    '[mp] avatar blow: strength=1 success=0 victim=\\"imperial guard\\" -> applied by=#9',
  ];
  for (const l of lines) assert.equal(s.note(l), true, l);
  assert.equal(s.note('[mp] party level 3'), false);
  assert.equal(s.note('[mp] avatar blow: strength=1 success=0 victim="rat" -> applied'), false, 'an older peer: no owner');
  assert.equal(s.note('[mp] avatar blow: strength=1 success=0 victim="rat" -> applied by=#0'), false, 'not mapped to a player');
  const out = s.drain((id) => (id === 7 ? 'Control' : undefined));
  assert.deepEqual(out.find((x) => x.player === 7), {
    player: 7, name: 'Control', swings: 5, connects: 2, hits: 1, rollFails: 1, outOfReach: 1, victimDead: 1, noVictim: 1,
    whiffs: { angleXY: 1 }, rolls: 2, meanChance: 25, lagSlack: 0,
  });
  assert.deepEqual(out.find((x) => x.player === 9), {
    player: 9, swings: 1, connects: 1, hits: 0, rollFails: 1, outOfReach: 0, victimDead: 0, noVictim: 0,
    whiffs: {}, rolls: 1, meanChance: 6, lagSlack: 0,
  });
  assert.deepEqual(s.drain(), [], 'drained: the next minute starts empty');
});

test('OT3-1081: a swing that met its body only within the lag slack is counted for its player', () => {
  const s = new CombatStats();
  assert.equal(s.note('[mp] avatar swing met \\"imperial guard\\" within the lag slack: dist=150 reach=128 slack=64 by=#5'), true);
  assert.equal(s.note('[mp] avatar blow: strength=0.2 success=0 victim=\\"imperial guard\\" -> applied by=#5'), true);
  const out = s.drain();
  assert.equal(out.length, 1);
  assert.equal(out[0]!.lagSlack, 1);
  assert.deepEqual(out[0]!.whiffs, {}, 'the slack line is no whiff');
  assert.equal(out[0]!.connects, 1);
});

test('OT3-1081: the slack line is said where getHitContact picks a body, with its player', { skip: skipCpp }, () => {
  const combat = readFileSync(COMBAT, 'utf8');
  const at = combat.indexOf(' within the lag slack: dist=');
  assert.ok(at > 0, 'combat.cpp says the slack line');
  const line = combat.slice(combat.lastIndexOf('Log(Debug::Info)', at), combat.indexOf(';', at));
  srcMatch(line, /"\[mp\] avatar swing met "/);
  srcMatch(line, /" by=#" << MWMP::avatarPlayer\(actor\.getCellRef\(\)\.getRefNum\(\)\)/);
});

test('OT3-1086: a whiff is the nearest rejected body\'s reason', () => {
  assert.equal(whiffReason(' "a"@300:reach "b"@120:behind "c"@0:phase'), 'phase');
  assert.equal(whiffReason(' none within 400'), 'none');
});

test('OT3-1987: a body in another phase or room is listed at its real distance, not at 0', { skip: skipCpp }, () => {
  // The untouched original 350 u away beside a live rat just out of reach: the swing was short.
  assert.equal(whiffReason(' "scrib"@350:phase "rat"@140:reach'), 'reach');
  const combat = readFileSync(COMBAT, 'utf8');
  for (const why of ['phase', 'room']) {
    srcMatch(combat, new RegExp(`if \\(whyNot\\)\\s+reject\\(target, "${why}", getDistanceToBounds\\(actor, target\\)\\);\\s+continue;`), why);
  }
});

test('OT3-1086: the peer names the player on every combat line, and the server counts and says them', { skip: skipCpp }, () => {
  const npc = readFileSync(NPC, 'utf8');
  const combat = readFileSync(COMBAT, 'utf8');
  const roll = npc.slice(npc.indexOf('[mp] avatar hit roll: chance='), npc.indexOf(';', npc.indexOf('[mp] avatar hit roll: chance=')));
  srcMatch(roll, /" by=#" << MWMP::avatarPlayer\(ptr\.getCellRef\(\)\.getRefNum\(\)\)/, 'the roll');
  const blow = npc.slice(npc.indexOf('[mp] avatar blow: strength='), npc.indexOf(';', npc.indexOf('[mp] avatar blow: strength=')));
  srcMatch(blow, /" by=#" << MWMP::avatarPlayer\(ptr\.getCellRef\(\)\.getRefNum\(\)\)/, 'the blow');
  const none = combat.slice(combat.indexOf('[mp] avatar swing found nothing: '), combat.indexOf(';', combat.indexOf('[mp] avatar swing found nothing: ')));
  srcMatch(none, /" by=#" << MWMP::avatarPlayer\(actor\.getCellRef\(\)\.getRefNum\(\)\)/, 'the empty swing');
  const server = readFileSync(join(process.cwd(), 'src', 'server.ts'), 'utf8');
  srcMatch(server, /onLine: \(text\) => \{\s*if \(combatStats\.note\(text\)\) return;/);
  srcMatch(server, /log\('info', 'combat\.summary'/);
});
