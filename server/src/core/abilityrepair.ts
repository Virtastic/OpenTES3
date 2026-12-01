// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1063 finding 063: CHARACTERS STORED WITH AN ABILITY'S POINTS OFF THEIR BASE ATTRIBUTES.
// Before dc64aefc4 the client declared a corpse's base attributes, and a corpse has its abilities
// taken off by the engine (actors.cpp killDeadActors clears the active spells; an ability's
// Fortify Attribute is applied to the BASE). A tab closed during the death wait therefore left the
// character stored with every ability-fortified attribute lowered by the ability's magnitude (The
// Lover: Agility -25), and the restore made that permanent: the next session's engine puts the
// ability back on top of the lowered base only after its next death, and takes it off again first.
//
// THE REPAIR WORKS FROM THE GAME DATA, NEVER FROM A GUESS. Creation is deterministic: a base
// attribute leaves character creation at race base + 10 per favoured attribute + creation's
// abilities (ContentTable.chargenCeiling, OT3-1090). After it, the player's base attributes only
// rise (level-ups, quest rewards) with one retail exception: the Bittercup (Morrowind.esm script
// `bittercup`, one use) lowers the lowest attribute by 20. Nothing else in the three retail masters
// lowers the player's base (scanned 2026-12-01: every other Mod<Attribute> -n or Set<Attribute> is
// an NPC's -- Dagoth Ur, Mastrius, Karrod, Falco -- or the debug object testPlayerStats).
//
// So for a character born with abilities F (per attribute) and stored at S against creation's C:
//   - LEVEL 1, EXACT: every unfortified attribute is exactly C and every fortified one is exactly
//     C - k*F for one k >= 1. Nothing but k lost deaths makes that shape; the repair sets C.
//   - ANY LEVEL, PROVEN: some fortified attribute is more than BITTERCUP_SLACK below C (the cup
//     alone cannot explain it). The true value is >= C - slack and equals S + k'*F, so the
//     smallest k with S + k*F >= C - slack, over every proving attribute, is <= k': adding k*F to
//     every fortified attribute NEVER RAISES ONE PAST ITS TRUE VALUE. It may stay short (a
//     character that rose past creation and was lowered more than once), never over.
//   - Everything else is `unclear` and only reported: a deficit within the slack, an unfortified
//     attribute lower than the cup explains (the table does not describe this character), another
//     ability in the spellbook that fortifies an attribute (a vampire: when it was gained is not
//     known), more than MAX_LOSSES losses, or no race/class table.
// Skills are not repaired: no retail race or birthsign ability fortifies a skill.
//
// [persist] abilityRepair: "report" (the default) logs players.ability_repair at login and changes
// nothing; "apply" also writes the repaired attributes (then repairBases re-derives fatigue and a
// level-1 health from them); "off" does neither. Enabling "apply" is a data operation for the
// maintainer (finding 063, DECISIONS-V2).

import type { PlayerDoc } from '../persist/playerstore';
import type { ChargenPick } from './content-table';

export const ABILITY_REPAIR_ATTRS = ['strength', 'intelligence', 'willpower', 'agility', 'speed', 'endurance', 'personality', 'luck'] as const;
/** The Bittercup's -20 on the lowest attribute: the one retail way a player's base falls. */
export const BITTERCUP_SLACK = 20;
/** More lost deaths than this is not the shape finding 063 leaves: reported, never applied. */
export const MAX_LOSSES = 4;

export type AbilityRepairMode = 'off' | 'report' | 'apply';
export interface AbilityRepairChange { attr: string; from: number; to: number }
export interface AbilityRepairPlan {
  verdict: 'none' | 'repair' | 'unclear';
  /** 'repair' only: the level-1 exact shape (true), or the proven lower bound (false). */
  exact?: boolean;
  /** 'repair' only: how many lost abilities' worth is added back. */
  losses?: number;
  changes: AbilityRepairChange[];
  why: string;
}

export interface AbilityRepairInput {
  stored: Record<string, number>;
  /** Creation's base attributes, abilities included (ContentTable.chargenCeiling). */
  creation: Record<string, number>;
  /** Creation's abilities' Fortify Attribute per attribute (ContentTable.creationFortify). */
  fortify: Record<string, number>;
  level?: number;
  /** Attributes another ability in the spellbook fortifies beyond creation's. */
  extraFortified?: string[];
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function planAbilityRepair(i: AbilityRepairInput): AbilityRepairPlan {
  const known = ABILITY_REPAIR_ATTRS.filter((a) => num(i.stored[a]) && num(i.creation[a]));
  const fortified = known.filter((a) => (i.fortify[a] ?? 0) > 0);
  const plain = known.filter((a) => !((i.fortify[a] ?? 0) > 0));
  const none = (why: string): AbilityRepairPlan => ({ verdict: 'none', changes: [], why });
  const unclear = (why: string): AbilityRepairPlan => ({ verdict: 'unclear', changes: [], why });
  if (fortified.length === 0) return none('no creation ability fortifies a stored attribute');
  const deficit = (a: string) => i.creation[a]! - i.stored[a]!;
  if (fortified.every((a) => deficit(a) <= 0)) return none('every fortified attribute is at or above creation');
  if (i.extraFortified?.length) return unclear(`another ability fortifies ${i.extraFortified.join(',')}`);
  const low = plain.filter((a) => deficit(a) > BITTERCUP_SLACK);
  if (low.length) return unclear(`unfortified ${low.join(',')} below creation by more than the Bittercup explains`);
  const changesFor = (k: number): AbilityRepairChange[] =>
    fortified.map((a) => ({ attr: a, from: i.stored[a]!, to: i.stored[a]! + k * i.fortify[a]! })).filter((c) => c.to !== c.from);

  if (i.level === 1 && plain.every((a) => deficit(a) === 0)) {
    const k = deficit(fortified[0]!) / i.fortify[fortified[0]!]!;
    if (Number.isInteger(k) && k >= 1 && k <= MAX_LOSSES && fortified.every((a) => deficit(a) === k * i.fortify[a]!)) {
      return { verdict: 'repair', exact: true, losses: k, changes: changesFor(k), why: `level 1, ${k} lost ability ${k === 1 ? 'set' : 'sets'} exactly` };
    }
  }
  const proving = fortified.filter((a) => deficit(a) > BITTERCUP_SLACK);
  if (proving.length === 0) return unclear(`fortified ${fortified.filter((a) => deficit(a) > 0).join(',')} below creation by no more than the Bittercup explains`);
  const k = Math.max(...proving.map((a) => Math.ceil((deficit(a) - BITTERCUP_SLACK) / i.fortify[a]!)));
  if (k > MAX_LOSSES) return unclear(`${k} lost ability sets is more than ${MAX_LOSSES}`);
  return { verdict: 'repair', exact: false, losses: k, changes: changesFor(k),
    why: `${proving.join(',')} more than ${BITTERCUP_SLACK} below creation; the smallest repair that explains it` };
}

export interface AbilityRepairTable {
  chargenCeiling(pick: ChargenPick): { attributes: Record<string, number> } | undefined;
  creationFortify(pick: ChargenPick): Record<string, number> | undefined;
  abilityAttributes(raceSpells: string[] | undefined, birthsign: string | undefined): Record<string, number>;
}

/** The plan for a stored doc, from the content table; undefined = nothing to judge (no appearance,
 *  no attributes, or a race or class the table does not know). */
export function planForDoc(table: AbilityRepairTable, doc: PlayerDoc): AbilityRepairPlan | undefined {
  const app = doc.appearance, stored = doc.stats?.attributes;
  if (!app || !stored) return undefined;
  const ceil = table.chargenCeiling(app), fortify = table.creationFortify(app);
  if (!ceil || !fortify) return undefined;
  // The spellbook's abilities (it holds creation's too): any attribute they fortify past creation's
  // is another ability, gained at a time no record keeps.
  const book = table.abilityAttributes(doc.spells ?? [], undefined);
  const extraFortified = ABILITY_REPAIR_ATTRS.filter((a) => (book[a] ?? 0) > (fortify[a] ?? 0));
  return planAbilityRepair({ stored, creation: ceil.attributes, fortify, level: doc.stats?.level, extraFortified });
}

/** Write a 'repair' plan's attributes into the doc (base values only; `<attr>_damage` untouched). */
export function applyAbilityRepair(doc: PlayerDoc, plan: AbilityRepairPlan): void {
  if (plan.verdict !== 'repair' || !doc.stats?.attributes) return;
  for (const c of plan.changes) doc.stats.attributes[c.attr] = c.to;
}

/** The login step: judge, log anything but 'none' (players.ability_repair), and under 'apply' write
 *  a 'repair' plan through `write` (the store's update, so it is flushed and re-derived). */
export function abilityRepairAtLogin(mode: AbilityRepairMode, table: AbilityRepairTable, charId: string, doc: PlayerDoc,
  write: (fn: (d: PlayerDoc) => void) => void, logFn: (event: string, fields: Record<string, unknown>) => void): AbilityRepairPlan | undefined {
  if (mode === 'off') return undefined;
  const plan = planForDoc(table, doc);
  if (!plan || plan.verdict === 'none') return plan;
  const applied = mode === 'apply' && plan.verdict === 'repair' && plan.changes.length > 0;
  if (applied) write((d) => applyAbilityRepair(d, plan));
  logFn('players.ability_repair', { charId, mode, verdict: plan.verdict, applied, level: doc.stats?.level ?? null,
    birthsign: doc.appearance?.birthsign ?? null, ...(plan.exact !== undefined ? { exact: plan.exact, losses: plan.losses } : {}),
    changes: plan.changes, why: plan.why });
  return plan;
}
