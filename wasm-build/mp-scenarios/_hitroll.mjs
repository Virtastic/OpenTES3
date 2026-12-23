// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// THE PEER'S HIT ROLLS, READ BACK AND JUDGED AGAINST VANILLA (OT3-1085). Library, not a scenario.
//
// The sim peer's avatar rolls every melee blow (npc.cpp evaluateHit) and says what it rolled from:
//   [mp] avatar hit roll: chance=21 skill="HandToHand"=10 fatigue=290/290 weapon=none victim="mudcrab"
//     agi=40 luck=40 fterm=1.25 fortify=0 blind=0 vagi=15 vluck=30 vfterm=1.25 vfatigue=400/400
//     attack=27.5 defense=6.5 defended=1
// (the fields after victim= are OT3-1085's; an older peer stops at victim=). Then the blow says the
// roll's outcome: '[mp] avatar blow: strength=0.6 success=1 victim="mudcrab" -> applied'.
//
// Vanilla (OpenMW combat.cpp getHitChance, Morrowind's own formula):
//   attack  = (skill + Agility/5 + Luck/10) x fatigueTerm + Fortify Attack - Blind
//   defense = (victim Agility/5 + victim Luck/10) x victim fatigueTerm + Sanctuary, counted only
//             when the victim is not knocked down, paralysed or unaware (`defended`), plus the
//             Chameleon/Invisibility terms
//   chance  = round(attack - defense); a roll 0..99 below it hits
//   fatigueTerm = fFatigueBase - fFatigueMult x (1 - fatigue/maxFatigue) = 1.25 - 0.5 x (1 - f/max)
// A fresh character's numbers are low: Long Blade 5 + Agility 40/5 + Luck 40/10 = 17 x 1.25 =
// 21, minus an Imperial Guard's (66/5 + 40/10) x 1.25 = 21.5: no chance at all. That is vanilla
// (Morrowind's infamous first hour), not a fault; what would be a fault is a roll made from numbers
// that are not the character's, or a hit rate the dice cannot explain.

export const GMST = { fFatigueBase: 1.25, fFatigueMult: 0.5 };

const num = (s) => (s === undefined ? undefined : Number(s));

/** One '[mp] avatar hit roll:' line, parsed; null when the text is not one. */
export function parseHitRoll(text) {
  const t = String(text ?? '').replace(/\\"/g, '"');
  const m = /\[mp\] avatar hit roll: chance=(-?[\d.e+-]+) skill="?([A-Za-z]+)"?=(-?[\d.]+) fatigue=(-?[\d.e+-]+)\/(-?[\d.e+-]+) weapon=("[^"]*"|\S+) victim=("[^"]*"|\S+)(.*)$/.exec(t);
  if (!m) return null;
  const unq = (s) => s.replace(/^"|"$/g, '');
  const r = {
    chance: +m[1], skillId: m[2], skill: +m[3], fatigue: +m[4], fatigueMax: +m[5],
    weapon: unq(m[6]), victim: unq(m[7]).toLowerCase(),
  };
  const rest = m[8] || '';
  const by = / by=#(\d+)/.exec(rest);
  if (by) r.by = +by[1]; // OT3-1086: the avatar's player id
  const kv = {};
  for (const f of rest.matchAll(/(\w+)=(-?[\d.e+-]+)(?:\/(-?[\d.e+-]+))?/g)) kv[f[1]] = f[3] === undefined ? +f[2] : [+f[2], +f[3]];
  if ('agi' in kv) {
    Object.assign(r, {
      agi: kv.agi, luck: kv.luck, fterm: kv.fterm, fortify: kv.fortify ?? 0, blind: kv.blind ?? 0,
      vagi: kv.vagi, vluck: kv.vluck, vfterm: kv.vfterm,
      vfatigue: Array.isArray(kv.vfatigue) ? kv.vfatigue[0] : undefined,
      vfatigueMax: Array.isArray(kv.vfatigue) ? kv.vfatigue[1] : undefined,
      attack: kv.attack, defense: kv.defense, defended: kv.defended === 1,
    });
  }
  return r;
}

/** One '[mp] avatar blow:' line: { strength, success, victim, fate }; null when not one. */
export function parseBlow(text) {
  const t = String(text ?? '').replace(/\\"/g, '"');
  const m = /\[mp\] avatar blow: strength=(-?[\d.e+-]+) success=(\d) victim=("[^"]*"|\S+) -> (.+?)(?: by=#(\d+))?"?}?$/.exec(t);
  if (!m) return null;
  const out = { strength: +m[1], success: m[2] === '1', victim: m[3].replace(/^"|"$/g, '').toLowerCase(), fate: m[4].trim() };
  if (m[5] !== undefined) out.by = +m[5];
  return out;
}

/** OpenMW CreatureStats::getFatigueTerm. */
export function fatigueTerm(cur, max, g = GMST) {
  const normalised = Math.floor(max) === 0 ? 1 : Math.max(0, cur / max);
  return g.fFatigueBase - g.fFatigueMult * (1 - normalised);
}

/** The vanilla chance from the attacker's and the victim's numbers (getHitChance, no Chameleon,
 *  Invisibility or Sanctuary: the scenarios cast none). `victim.defended` false = no evasion. */
export function vanillaChance(attacker, victim, g = GMST) {
  const ft = attacker.fterm ?? fatigueTerm(attacker.fatigue, attacker.fatigueMax, g);
  const attack = (attacker.skill + attacker.agi / 5 + attacker.luck / 10) * ft + (attacker.fortify ?? 0) - (attacker.blind ?? 0);
  let defense = 0;
  if (victim.defended !== false) {
    const vft = victim.fterm ?? fatigueTerm(victim.fatigue, victim.fatigueMax, g);
    defense = (victim.agi / 5 + victim.luck / 10) * vft;
  }
  return { attack, defense, chance: Math.round(attack - defense) + 0 }; // + 0: no -0
}

/** The vanilla chance recomputed from a parsed roll's own inputs (OT3-1085 fields), or null. */
export function rollVanilla(roll) {
  if (roll.agi === undefined) return null;
  return vanillaChance(
    { skill: roll.skill, agi: roll.agi, luck: roll.luck, fterm: roll.fterm, fortify: roll.fortify, blind: roll.blind },
    { agi: roll.vagi, luck: roll.vluck, fterm: roll.vfterm, defended: roll.defended },
  );
}

/** Each roll paired with the blow that followed it, in log order. A blow with no victim was never
 *  rolled (evaluateHit returns before the roll), so it pairs with nothing; a roll whose blow never
 *  came (the log was cut) is left out. */
export function pairRolls(texts) {
  const out = [];
  const pending = new Map(); // by player id (OT3-1086 'by=#n'; an older peer: one key for all)
  for (const text of texts) {
    const roll = parseHitRoll(text);
    if (roll) { pending.set(roll.by ?? -1, roll); continue; }
    const blow = parseBlow(text);
    if (!blow) continue;
    if (blow.victim === 'none') continue;
    const key = blow.by ?? -1;
    const p = pending.get(key);
    if (p) { out.push({ ...p, success: blow.success, fate: blow.fate, strength: blow.strength }); pending.delete(key); }
  }
  return out;
}

/** Observed hits against what the dice promise: expected = sum of p, sd = sqrt(sum p(1-p)), with p the
 *  roll's chance clamped to 0..1. `ok` when the observed count lies within `z` sd of the expectation
 *  (3.29 = two-sided 99.9%); a sample where every p is 0 or 1 must match exactly. */
export function judgeRate(pairs, z = 3.29) {
  let expected = 0, variance = 0, observed = 0;
  for (const p of pairs) {
    const c = Math.min(1, Math.max(0, p.chance / 100));
    expected += c; variance += c * (1 - c);
    if (p.success) observed++;
  }
  const sd = Math.sqrt(variance);
  const score = sd > 0 ? (observed - expected) / sd : (observed === expected ? 0 : Infinity);
  return { n: pairs.length, observed, expected, sd, z: score, ok: Math.abs(score) <= z || (sd === 0 && Math.abs(observed - expected) < 0.5) };
}

/** What a roll got wrong against the character's own numbers (`own`: skills by Lua id, agility,
 *  luck, from the client) and against its own inputs: a list of strings, empty when it holds. A
 *  skill may be a [low, high] range: a blow that lands trains the skill, so a fight can raise it
 *  between the read before and the read after. */
export function rollFaults(roll, own) {
  const out = [];
  const ownSkill = own.skills?.[roll.skillId.toLowerCase()];
  if (ownSkill !== undefined) {
    const [lo, hi] = Array.isArray(ownSkill) ? ownSkill : [ownSkill, ownSkill];
    if (roll.skill < lo || roll.skill > hi) out.push(`${roll.skillId} ${roll.skill} rolled, the character holds ${lo === hi ? lo : lo + '..' + hi}`);
  }
  if (roll.agi !== undefined) {
    if (own.agility !== undefined && roll.agi !== own.agility) out.push(`Agility ${roll.agi} rolled, the character holds ${own.agility}`);
    if (own.luck !== undefined && roll.luck !== own.luck) out.push(`Luck ${roll.luck} rolled, the character holds ${own.luck}`);
    const v = rollVanilla(roll);
    if (v && Math.abs(v.chance - roll.chance) > 1) out.push(`chance ${roll.chance} rolled, vanilla from the same inputs is ${v.chance} (attack ${v.attack.toFixed(1)}, defense ${v.defense.toFixed(1)})`);
  }
  return out;
}

/** Finding 1918: the simulator's misses against the miss cues the page played for them. One in ten may be unheard (the body left the
 *  page's view before the verdict came; one of 45 was on 2026-12), none may be too many. Under ten misses say nothing. */
export const CUES = { least: 10, share: 0.9 };
export function cueVerdict(misses, cues, limits = CUES) {
  const said = `${cues} miss cues for ${misses} misses`;
  if (cues > misses) return ['FAIL', `${said}: a cue came from something other than the simulator's verdict`];
  if (misses < limits.least) return ['NOT JUDGED', `${said}: fewer than ${limits.least} misses`];
  if (cues < misses * limits.share) return ['FAIL', `${said}: at least ${Math.ceil(misses * limits.share)} are wanted, the others reached no body`];
  return ['PASS', said];
}
