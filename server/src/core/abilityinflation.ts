// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1414 (OT3-1382 follow-up, e5d4e5d4a): REPORT-ONLY JUDGEMENT OF CHARACTERS INFLATED BY THE RELOG BUG.
// Until release 8 every login counted a LEARNED ability's Fortify Attribute / Fortify Skill points
// again: the engine applies an ability to the BASE, the stored base already held them, and the
// restore wrote the base and then re-added the spellbook's abilities. In retail the learned
// abilities are a vampire's (attributes +20 on three, skills +30 on eight, a clan's specials).
// A character that relogged n times holds the ability's points 1 + n times.
//
// WHAT THE DATA CAN PROVE. For a stat with creation value C (race, class, birthsign: ContentTable
// .chargenCeiling), learned-ability points F and stored value S:
//     S = natural + m*F      natural in [C, H],  m = 1 (honest) or 1 + n relogs
//   attribute H = C + 5 per level-up past level 1 (+ a reward slack); a level-up gives at most +5
//   skill     H = 100 (a skill's natural value is capped; only an ability goes past it)
// so m is in [max(1, ceil((S-H)/F)), floor((S-C)/F)]. The suspected excess is (m-1)*F. When that
// range is one number the stat is `unambiguous` (at level 1 an attribute always is: H = C); when it
// is wider the honest level-ups could hide a whole multiple and it is `unclear`, reported as a
// range. An ability's stats share one m, so the ranges of its stats are intersected (an empty
// intersection is `unclear`). A stat two learned abilities fortify is `unclear`.
//
// THIS NEVER WRITES. Repairing is the maintainer's data decision (OT3-1414).

import type { PlayerDoc } from '../persist/playerstore';
import type { ChargenPick } from './content-table';

export const SKILL_IDS = ['block', 'armorer', 'mediumarmor', 'heavyarmor', 'bluntweapon', 'longblade', 'axe', 'spear', 'athletics',
  'enchant', 'destruction', 'alteration', 'illusion', 'conjuration', 'mysticism', 'restoration', 'alchemy', 'unarmored',
  'security', 'sneak', 'acrobatics', 'lightarmor', 'shortblade', 'marksman', 'mercantile', 'speechcraft', 'handtohand'] as const;
export const ATTRIBUTE_IDS = ['strength', 'intelligence', 'willpower', 'agility', 'speed', 'endurance', 'personality', 'luck'] as const;
export const EFFECT_FORTIFY_SKILL = 83;
export const EFFECT_FORTIFY_ATTRIBUTE = 79;
/** The most a level-up adds to one attribute (the x5 multiplier). */
export const ATTR_PER_LEVEL = 5;
/** A skill's natural ceiling. */
export const SKILL_CAP = 100;
/** Attribute points beyond level-ups an honest game can add (quest rewards, the odd item). */
export const DEFAULT_ATTR_SLACK = 5;

export interface StatEffect { kind: 'attribute' | 'skill'; stat: string; mag: number }
/** ability id (lowercase) -> the base stats it fortifies. */
export type AbilityMap = Record<string, StatEffect[]>;

export interface InflationTable {
  chargenCeiling(pick: ChargenPick): { attributes: Record<string, number>; skills: Record<string, number> } | undefined;
  creationAbilityIds(pick: ChargenPick): string[] | undefined;
}

export interface StatFinding {
  kind: 'attribute' | 'skill';
  stat: string;
  creation: number;
  stored: number;
  /** points one application of the learned abilities adds to this stat */
  perApplication: number;
  abilities: string[];
  /** how many times the stored value holds the points (1 = honest) */
  appliedMin: number;
  appliedMax: number;
  /** suspected excess in points: (applied-1) * perApplication */
  excessMin: number;
  excessMax: number;
  certainty: 'unambiguous' | 'unclear';
  why: string;
}

export interface CharacterFinding {
  charId: string;
  name: string | null;
  level: number | null;
  race: string | null;
  class: string | null;
  birthsign: string | null;
  /** the learned (non-creation) abilities that fortify a base stat */
  learned: string[];
  status: 'clean' | 'inflated' | 'suspected' | 'unclear';
  certainty: 'unambiguous' | 'unclear';
  /** the stats a repair would have to lower, with the excess range */
  suspectedExcess: { stat: string; kind: string; from: number; to: number; excessMin: number; excessMax: number }[];
  stats: StatFinding[];
  why: string;
}

const lc = (s: string) => s.toLowerCase();
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

interface Cell { kind: 'attribute' | 'skill'; stat: string; creation: number; stored: number; abilities: Map<string, number> }

/** Judge one stored character; undefined = nothing to judge (no appearance or stats, or a table that does not know the race or class). */
export function scanCharacter(table: InflationTable, abilityMap: AbilityMap, charId: string, doc: PlayerDoc,
  opts: { attrSlack?: number } = {}): CharacterFinding | undefined {
  const app = doc.appearance, stats = doc.stats;
  if (!app || !stats || !Array.isArray(doc.spells)) return undefined;
  const ceil = table.chargenCeiling(app), creation = table.creationAbilityIds(app);
  const head = { charId, name: app.name ?? null, level: num(stats.level) ? stats.level : null, race: app.race ?? null,
    class: app.class ?? null, birthsign: app.birthsign ?? null };
  const creationSet = new Set(creation ?? []);
  const learned = [...new Set(doc.spells.map(lc))].filter((id) => !creationSet.has(id) && (abilityMap[id]?.length ?? 0) > 0).sort();
  if (learned.length === 0) return undefined;
  const quiet = (status: CharacterFinding['status'], why: string): CharacterFinding =>
    ({ ...head, learned, status, certainty: 'unclear', suspectedExcess: [], stats: [], why });
  if (!ceil || !creation) return quiet('unclear', `the content table does not know race ${app.race} or class ${app.class}`);

  const slack = opts.attrSlack ?? DEFAULT_ATTR_SLACK;
  const cells = new Map<string, Cell>();
  for (const id of learned) {
    for (const e of abilityMap[id]!) {
      if (!(e.mag > 0)) continue;
      const key = `${e.kind}:${e.stat}`;
      const have = e.kind === 'attribute' ? stats.attributes?.[e.stat] : stats.skills?.[e.stat];
      const base = e.kind === 'attribute' ? ceil.attributes[e.stat] : ceil.skills[e.stat];
      if (!num(have) || !num(base)) continue;
      const cell = cells.get(key) ?? { kind: e.kind, stat: e.stat, creation: base, stored: have, abilities: new Map() };
      cell.abilities.set(id, (cell.abilities.get(id) ?? 0) + e.mag);
      cells.set(key, cell);
    }
  }
  if (cells.size === 0) return quiet('unclear', 'learned abilities fortify stats the stored character has no value for');
  const levelKnown = head.level !== null;
  const level = head.level ?? 1;

  // The raw range per cell, then intersected per ability across its single-ability cells.
  const raw = new Map<string, { lo: number; hi: number; F: number; H: number }>();
  for (const [key, c] of cells) {
    const F = [...c.abilities.values()].reduce((a, b) => a + b, 0);
    const H = c.kind === 'attribute' ? c.creation + ATTR_PER_LEVEL * Math.max(0, level - 1) + slack : SKILL_CAP;
    raw.set(key, { lo: Math.max(1, Math.ceil((c.stored - Math.max(H, c.creation)) / F)), hi: Math.floor((c.stored - c.creation) / F), F, H });
  }
  const abilityRange = new Map<string, { lo: number; hi: number }>();
  for (const [key, c] of cells) {
    if (c.abilities.size !== 1) continue;
    const id = [...c.abilities.keys()][0]!, r = raw.get(key)!;
    const cur = abilityRange.get(id) ?? { lo: 1, hi: Infinity };
    abilityRange.set(id, { lo: Math.max(cur.lo, r.lo), hi: Math.min(cur.hi, r.hi) });
  }

  const out: StatFinding[] = [];
  let problem = false;
  for (const [key, c] of cells) {
    const r = raw.get(key)!, ids = [...c.abilities.keys()].sort();
    const base = { kind: c.kind, stat: c.stat, creation: c.creation, stored: c.stored, perApplication: r.F, abilities: ids };
    let lo = r.lo, hi = r.hi, why = '';
    if (ids.length === 1) { const ar = abilityRange.get(ids[0]!)!; lo = ar.lo; hi = ar.hi; }
    const fin = (certainty: StatFinding['certainty'], a: number, b: number, w: string): StatFinding =>
      ({ ...base, appliedMin: a, appliedMax: b, excessMin: Math.max(0, a - 1) * r.F, excessMax: Math.max(0, b - 1) * r.F, certainty, why: w });
    if (hi < 1) { out.push(fin('unclear', 1, 1, `stored ${c.stored} is below creation ${c.creation} + the ability's ${r.F}: the points are not all there`)); problem = true; continue; }
    if (lo > hi) { out.push(fin('unclear', lo, lo, ids.length === 1 && r.lo <= r.hi
      ? 'the ability\'s other stats allow no count this stat agrees with' : `stored ${c.stored} fits no whole number of applications of ${r.F}`)); problem = true; continue; }
    if (ids.length > 1) { out.push(fin('unclear', lo, hi, `${ids.join(' + ')} all fortify ${c.stat}; when each came is not recorded`)); continue; }
    if (!levelKnown) { out.push(fin('unclear', lo, hi, 'the stored level is missing')); continue; }
    why = c.kind === 'attribute'
      ? `S ${c.stored} = natural in [${c.creation}, ${r.H}] + ${r.F} x applications`
      : `S ${c.stored} = natural in [${c.creation}, ${SKILL_CAP}] + ${r.F} x applications`;
    out.push(fin(lo === hi ? 'unambiguous' : 'unclear', lo, hi, why));
  }
  out.sort((a, b) => (a.kind === b.kind ? a.stat.localeCompare(b.stat) : a.kind.localeCompare(b.kind)));

  const allSure = out.every((s) => s.certainty === 'unambiguous');
  const maxApplied = Math.max(...out.map((s) => s.appliedMax));
  const minApplied = Math.max(...out.map((s) => s.appliedMin));
  const suspectedExcess = out.filter((s) => s.excessMax > 0).map((s) => ({ stat: s.stat, kind: s.kind, from: s.stored,
    to: s.stored - s.excessMin, excessMin: s.excessMin, excessMax: s.excessMax }));
  let status: CharacterFinding['status'], why: string;
  if (problem) { status = 'unclear'; why = 'a stat does not fit the model (see its why)'; }
  else if (allSure && maxApplied <= 1) { status = 'clean'; why = 'every learned ability is counted exactly once'; }
  else if (allSure) { status = 'inflated'; why = `learned ability points counted up to ${maxApplied} times (1 is honest)`; }
  else if (maxApplied <= 1) { status = 'clean'; why = 'no stat holds the ability twice'; }
  else if (minApplied >= 2) { status = 'inflated'; why = 'at least one stat provably holds the points twice or more; the exact count is not provable'; }
  else { status = 'suspected'; why = 'level-ups or training could explain it; or it could be inflation; the data cannot tell'; }
  const certainty: CharacterFinding['certainty'] = allSure ? 'unambiguous' : 'unclear';
  return { ...head, learned, status, certainty, suspectedExcess, stats: out, why };
}
