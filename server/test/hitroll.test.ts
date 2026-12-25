// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1085: the peer's '[mp] avatar hit roll' line carries every input of the roll, and
// wasm-build/mp-scenarios/_hitroll.mjs reads it back and judges it against vanilla (s1313). Live
// 2026-12-01: fresh characters missed 125 of 127 connecting blows, and the line said only the chance
// and the skill, so whether the avatar rolled at the character's Agility and Luck, and against which
// evasion, could not be read.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(process.cwd(), '..');
const LIB = join(ROOT, 'wasm-build', 'mp-scenarios', '_hitroll.mjs');
const NPC = join(ROOT, 'openmw', 'apps', 'openmw', 'mwclass', 'npc.cpp');
const COMBAT = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'combat.cpp');
const skipLib = existsSync(LIB) ? false : 'wasm-build/ is not in this build context';
const skipCpp = existsSync(NPC) && existsSync(COMBAT) ? false : 'openmw/ is not in this build context';

type Roll = Record<string, unknown> & { chance: number; skill: number; skillId: string; victim: string; success?: boolean };
interface Lib {
  parseHitRoll: (t: string) => Roll | null;
  parseBlow: (t: string) => { strength: number; success: boolean; victim: string; fate: string } | null;
  fatigueTerm: (cur: number, max: number) => number;
  vanillaChance: (a: object, v: object) => { attack: number; defense: number; chance: number };
  rollVanilla: (r: Roll) => { attack: number; defense: number; chance: number } | null;
  pairRolls: (texts: string[]) => Roll[];
  cueVerdict: (misses: number, cues: number) => [string, string];
  judgeRate: (pairs: { chance: number; success: boolean }[]) => { n: number; observed: number; expected: number; sd: number; z: number; ok: boolean };
  rollFaults: (r: Roll, own: object) => string[];
}
const load = async () => await import(pathToFileURL(LIB).href) as Lib;

// What the OT3-1085 peer says for a Dark Elf Acrobat's fists on Seyda Neen's mudcrab, and for an
// older peer (the fields stop at victim=), both as the server log carries them (JSON-escaped quotes).
const NEW = '[mp] avatar hit roll: chance=20 skill=\\"HandToHand\\"=10 fatigue=290/290 weapon=none victim=\\"mudcrab\\" agi=40 luck=40 fterm=1.25 fortify=0 blind=0 vagi=15 vluck=30 vfterm=1.25 vfatigue=400/400 attack=27.5 defense=7.5 defended=1';
const GUARD = '[mp] avatar hit roll: chance=12 skill="ShortBlade"=15 fatigue=145/290 weapon="chargen dagger" victim="imperial guard" agi=40 luck=40 fterm=1 fortify=0 blind=0 vagi=66 vluck=40 vfterm=1.25 vfatigue=600/600 attack=27 defense=21.5 defended=1';
const OLD = '[mp] avatar hit roll: chance=128 skill="LongBlade"=100 fatigue=290/290 weapon="iron longsword" victim="rat"';

test('OT3-1085: a hit-roll line is parsed with all its inputs, an older one with what it has', { skip: skipLib }, async () => {
  const { parseHitRoll, parseBlow } = await load();
  const r = parseHitRoll(NEW)!;
  assert.ok(r, 'the OT3-1085 line parses');
  assert.equal(r.chance, 20);
  assert.equal(r.skillId, 'HandToHand');
  assert.equal(r.skill, 10);
  assert.equal(r.weapon, 'none');
  assert.equal(r.victim, 'mudcrab');
  assert.equal(r.agi, 40);
  assert.equal(r.luck, 40);
  assert.equal(r.fterm, 1.25);
  assert.equal(r.vagi, 15);
  assert.equal(r.vluck, 30);
  assert.equal(r.vfatigue, 400);
  assert.equal(r.vfatigueMax, 400);
  assert.equal(r.attack, 27.5);
  assert.equal(r.defense, 7.5);
  assert.equal(r.defended, true);
  const g = parseHitRoll(GUARD)!;
  assert.equal(g.weapon, 'chargen dagger', 'a quoted id with a space');
  assert.equal(g.victim, 'imperial guard');
  assert.equal(g.fatigue, 145);
  const o = parseHitRoll(OLD)!;
  assert.equal(o.chance, 128);
  assert.equal(o.agi, undefined, 'an older peer: no inputs, and none invented');
  assert.equal(parseHitRoll('[mp] avatar doc stats: x'), null);
  const b = parseBlow('[mp] avatar blow: strength=0.62 success=1 victim=\\"mudcrab\\" -> applied');
  assert.deepEqual(b, { strength: 0.62, success: true, victim: 'mudcrab', fate: 'applied' });
  assert.equal(parseBlow('[mp] avatar blow: strength=0 success=0 victim=none -> no victim')!.victim, 'none');
});

test('OT3-1085: the vanilla chance is getHitChance\'s formula', { skip: skipLib }, async () => {
  const { fatigueTerm, vanillaChance, rollVanilla, parseHitRoll } = await load();
  assert.equal(fatigueTerm(290, 290), 1.25);
  assert.equal(fatigueTerm(145, 290), 1.0);
  assert.equal(fatigueTerm(0, 290), 0.75);
  assert.equal(fatigueTerm(5, 0), 1.25, 'a zero maximum counts as full (OpenMW)');
  // Long Blade 5, Agility 40, Luck 40 at full fatigue vs an Imperial Guard (66, 40): 21.25 - 21.5.
  assert.equal(vanillaChance({ skill: 5, agi: 40, luck: 40, fatigue: 1, fatigueMax: 1 }, { agi: 66, luck: 40, fatigue: 1, fatigueMax: 1 }).chance, 0);
  assert.equal(vanillaChance({ skill: 100, agi: 40, luck: 40, fatigue: 1, fatigueMax: 1 }, { agi: 20, luck: 30, fatigue: 1, fatigueMax: 1 }).chance, 131, 's171\'s seam: 140 - 8.75');
  // An unaware or knocked-down victim's evasion does not count.
  assert.equal(vanillaChance({ skill: 10, agi: 40, luck: 40, fterm: 1.25 }, { agi: 66, luck: 40, fterm: 1.25, defended: false }).chance, 28);
  assert.equal(rollVanilla(parseHitRoll(NEW)!)!.chance, 20, '27.5 - 7.5');
  assert.equal(rollVanilla(parseHitRoll(GUARD)!)!.chance, 6, 'the dagger at half fatigue: 27 - 21.5 rounds to 6, not the 12 logged');
  assert.equal(rollVanilla(parseHitRoll(OLD)!), null);
});

test('OT3-1085: each roll pairs with the blow after it; a blow without a victim was never rolled', { skip: skipLib }, async () => {
  const { pairRolls } = await load();
  const pairs = pairRolls([
    '[mp] avatar blow: strength=0 success=0 victim=none -> no victim',
    NEW,
    'unrelated line',
    '[mp] avatar blow: strength=0.5 success=0 victim="mudcrab" -> applied',
    NEW,
    '[mp] avatar blow: strength=0.9 success=1 victim="mudcrab" -> applied',
    NEW, // cut: its blow is not in the log yet
  ]);
  assert.equal(pairs.length, 2);
  assert.deepEqual(pairs.map((p) => p.success), [false, true]);
  assert.equal(pairs[1]!.fate, 'applied');
});

test('OT3-1085: the hit count is judged against what the logged chances promise', { skip: skipLib }, async () => {
  const { judgeRate } = await load();
  const at = (chance: number, hits: number, n: number) => Array.from({ length: n }, (_, i) => ({ chance, success: i < hits }));
  assert.equal(judgeRate(at(25, 6, 24)).ok, true, '6 of 24 at 25%');
  assert.equal(judgeRate(at(25, 0, 40)).ok, false, '0 of 40 at 25% (p = 1e-5): the outcome is not the roll');
  assert.equal(judgeRate(at(2, 2, 127)).ok, true, 'live: 2 of 127 is what a 2% chance gives');
  assert.equal(judgeRate(at(30, 2, 127)).ok, false, 'live: 2 of 127 at a 30% chance is not dice');
  assert.equal(judgeRate(at(0, 0, 10)).ok, true, 'no chance, no hit');
  assert.equal(judgeRate(at(0, 1, 10)).ok, false, 'no chance and a hit');
  assert.equal(judgeRate(at(128, 10, 10)).ok, true, 'a chance over 100 always hits');
});

test('OT3-1085: a roll at numbers that are not the character\'s, or not vanilla\'s, is a fault', { skip: skipLib }, async () => {
  const { rollFaults, parseHitRoll } = await load();
  const r = parseHitRoll(NEW)!;
  assert.deepEqual(rollFaults(r, { agility: 40, luck: 40, skills: { handtohand: 10 } }), []);
  assert.deepEqual(rollFaults(r, { agility: 40, luck: 40, skills: { handtohand: [9, 11] } }), [], 'a skill trained mid-fight');
  srcMatch(rollFaults(r, { agility: 40, luck: 40, skills: { handtohand: 30 } }).join(), /HandToHand 10 rolled, the character holds 30/);
  srcMatch(rollFaults(r, { agility: 55, luck: 40, skills: {} }).join(), /Agility 40 rolled, the character holds 55/);
  srcMatch(rollFaults(parseHitRoll(GUARD)!, { agility: 40, luck: 40, skills: {} }).join(), /chance 12 rolled, vanilla from the same inputs is 6/);
});

test('OT3-1085: the peer logs every input of the roll, from getHitChance\'s own terms', { skip: skipCpp }, () => {
  const npc = readFileSync(NPC, 'utf8');
  const combat = readFileSync(COMBAT, 'utf8');
  const at = npc.indexOf('[mp] avatar hit roll: chance=');
  assert.ok(at > 0, 'npc.cpp logs the roll');
  const line = npc.slice(at, npc.indexOf(';', at));
  for (const f of ['" agi="', '" luck="', '" fterm="', '" fortify="', '" blind="', '" vagi="', '" vluck="', '" vfterm="', '" vfatigue="', '" attack="', '" defense="', '" defended="'])
    assert.ok(line.includes(f), `the hit-roll line carries ${f.replace(/[" =]/g, '')}=`);
  // The terms are the ones the roll used, not recomputed: awarenessCheck rolls dice of its own.
  srcMatch(npc, /getHitChance\(ptr, victim, static_cast<int>\(getSkill\(ptr, weapskill\)\), &terms\)/);
  srcMatch(combat, /terms->mAttack = attackTerm;/);
  srcMatch(combat, /terms->mDefended = true;/);
});

test('OT3-1086: two avatars swinging at once: each roll pairs with its own player\'s blow (by=#n)', { skip: skipLib }, async () => {
  const { pairRolls, parseBlow } = await load();
  const roll = (by: number, chance: number) => `[mp] avatar hit roll: chance=${chance} skill="LongBlade"=5 fatigue=1/1 weapon=w victim="rat" agi=40 by=#${by}`;
  const blow = (by: number, ok: number) => `[mp] avatar blow: strength=1 success=${ok} victim="rat" -> applied by=#${by}`;
  assert.deepEqual(parseBlow(blow(3, 1)), { strength: 1, success: true, victim: 'rat', fate: 'applied', by: 3 });
  const pairs = pairRolls([roll(3, 10), roll(4, 90), blow(4, 1), blow(3, 0)]);
  assert.deepEqual(pairs.map((p) => [p.by, p.chance, p.success]), [[4, 90, true], [3, 10, false]]);
});

test('finding 1918: nearly every miss is heard, none twice, and under ten nothing is judged', { skip: skipLib }, async () => {
  const { cueVerdict } = await load();
  const how = (misses: number, cues: number) => cueVerdict(misses, cues)[0];
  assert.deepEqual([how(51, 51), how(45, 44), how(10, 9)], ['PASS', 'PASS', 'PASS']);
  assert.deepEqual([how(45, 40), how(34, 0), how(34, 35), how(5, 6)], ['FAIL', 'FAIL', 'FAIL', 'FAIL']);
  assert.deepEqual([how(8, 8), how(0, 0)], ['NOT JUDGED', 'NOT JUDGED']);
});
