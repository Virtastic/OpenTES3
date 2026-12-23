// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Stays GPL-3.0-or-later, unlike the AGPL rest of server/: it carries code or tables ported from OpenMW (see NOTICE).
// OT3-2158 (sp-with-friends 1120): HOW STRONG A POTION THIS CHARACTER CAN BREW. The spellmaker and
// the enchanter have sliders (magnitude 100, 1440 s); alchemy has none. mwmechanics/alchemy.cpp
// updateEffects:
//
//   factor    = (Alchemy + 0.1 Intelligence + 0.1 Luck) x mortar quality x fPotionStrengthMult
//   magnitude = factor / fPotionT1MagMult / the effect's base cost, plus what the other tools add
//   duration  = factor / fPotionT1DurMult / the effect's base cost, plus the same
//
// with the MODIFIED skill and attributes, so a Fortify Intelligence potion makes the next brew
// stronger (the alchemy loop, allowed in the original). The server knows the stored skill and
// attributes and every running effect of the character, and a running potion was itself judged by
// this rule when it was minted: a loop is followed link by link, and a number out of nowhere is
// still refused.
import type { Player } from './players';

const POTION_STRENGTH_MULT = 0.5; // fPotionStrengthMult
const POTION_MAG_MULT = 1.5;      // fPotionT1MagMult
const POTION_DUR_MULT = 0.5;      // fPotionT1DurMult
const BEST_MORTAR = 2;            // apparatus_sm_mortar_01
const TOOLS_ADD = 7;              // applyTools: 2 x retort + calcinator at quality 2 is 6; one for the rounding
const CHEAPEST_EFFECT = 0.2;      // MGEF base cost of Light and Night Eye: an effect the table does not cost
/** Fortify Alchemy (or ten times as much Intelligence or Luck) from what is not in `actives`: worn
 *  constant effects (a full set of exquisite gear is about 100) and retail effects. */
const WORN_ALLOWANCE = 100;

type RecordOf = (id: string) => { data: unknown } | undefined;

/** The sum of a Fortify the character's running player-made potions and spells give, by the
 *  records' own magnitudes (the owner's engine applies them whole). */
export function fortifiedBy(player: Pick<Player, 'actives'>, recordOf: RecordOf | undefined,
  effect: 'fortifyattribute' | 'fortifyskill', which: string): number {
  if (!recordOf || !player.actives) return 0;
  let sum = 0;
  for (const a of player.actives.values()) {
    const fx = (recordOf(a.id)?.data as { effects?: Record<string, unknown>[] } | undefined)?.effects;
    if (!Array.isArray(fx)) continue;
    for (const i of a.effects ?? []) {
      const e = fx[i];
      if (!e || String(e['id']).toLowerCase() !== effect) continue;
      if (String(e[effect === 'fortifyskill' ? 'affectedSkill' : 'affectedAttribute']).toLowerCase() !== which) continue;
      const m = e['magnitudeMax'];
      if (typeof m === 'number' && Number.isFinite(m)) sum += Math.max(0, m);
    }
  }
  return sum;
}

/** Finding 1870: what a player-made record's effects add to the magicka maximum: points of Intelligence, and multiples
 *  of it (Fortify Maximum Magicka: a tenth each; the enchanter does not offer it, a content record may). */
export function raiseOfEffects(effects: unknown): { int: number; mult: number } {
  let int = 0, mult = 0;
  for (const e of Array.isArray(effects) ? effects as Record<string, unknown>[] : []) {
    const id = String(e?.['id']).toLowerCase(), m = e?.['magnitudeMax'];
    if (typeof m !== 'number' || !Number.isFinite(m) || m <= 0) continue;
    if (id === 'fortifyattribute' && String(e['affectedAttribute']).toLowerCase() === 'intelligence') int += m;
    else if (id === 'fortifymaximummagicka') mult += m / 10;
  }
  return { int, mult };
}

export interface BrewStats { attributes?: Record<string, number>; skills?: Record<string, number> }

/** The largest magnitude and duration this character's brew of an effect can have, by its base cost. */
export function brewLimits(stats: BrewStats | undefined, player: Pick<Player, 'actives'>, recordOf: RecordOf | undefined):
(baseCost: number | undefined) => { magnitude: number; duration: number } {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : 0);
  const strength = n(stats?.skills?.['alchemy']) + fortifiedBy(player, recordOf, 'fortifyskill', 'alchemy') + WORN_ALLOWANCE
    + 0.1 * (n(stats?.attributes?.['intelligence']) + fortifiedBy(player, recordOf, 'fortifyattribute', 'intelligence')
      + n(stats?.attributes?.['luck']) + fortifiedBy(player, recordOf, 'fortifyattribute', 'luck'));
  const factor = strength * BEST_MORTAR * POTION_STRENGTH_MULT;
  return (baseCost) => {
    const cost = baseCost !== undefined && baseCost > 0 ? baseCost : CHEAPEST_EFFECT;
    return { magnitude: factor / POTION_MAG_MULT / cost + TOOLS_ADD, duration: factor / POTION_DUR_MULT / cost + TOOLS_ADD };
  };
}
