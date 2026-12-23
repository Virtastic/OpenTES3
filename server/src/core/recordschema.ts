// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Stays GPL-3.0-or-later, unlike the AGPL rest of server/: it carries code or tables ported from OpenMW (see NOTICE).
// OT3-278 (wire F1): THE SHAPE OF A PLAYER-MADE RECORD. A RecordCreate body is client-authored,
// stored, and replayed to every viewer and to the sim peer, whose engine builds a real record
// from it (world.lua applyRecord -> createRecordDraft). The engine honours every field a draft
// carries -- `mwscript` attaches any retail script, `enchant` any retail enchantment -- so the
// body is checked against what an HONEST client sends and nothing else:
//
//   world.lua recordData() copies RECORD_FIELDS (name model icon weight value type health
//   baseArmor enchantCapacity isScroll skill *Damage speed reach text isAutocalc cost charge
//   alwaysSucceedFlag starterSpellFlag) as far as the record has them, `enchant` mapped to the
//   enchantment's SERVER id (an enchanted item waits for its enchantment's ack first), and
//   `effects` (id affectedSkill affectedAttribute range area magnitudeMin magnitudeMax duration).
//   Which of those a record has is fixed by its type (mwlua/types/*.cpp, magictypebindings.cpp),
//   so the list per kind below is exactly that intersection. It never sends `mwscript`.
//
// Every number must be finite (NaN > cap is false, so the old caps let NaN through) and inside
// the vanilla bounds (spellmaker/enchanter sliders: magnitude 100, duration 1440 s, area 50,
// eight effects; retail weapon damage ~50 per swing type). A potion has no slider: brewlimit.ts.

const MAX_EFFECT_MAGNITUDE = 100;
const MAX_EFFECT_DURATION = 1440;
const MAX_EFFECT_AREA = 50;
// OT3-2158 (finding 1120): a brewed potion has no slider (brewlimit.ts). Every potion is inside these
// two; a new one is judged by what its brewer can make as well (RecordLimits.brew). The magnitude is
// the largest an active effect may carry (playerstate.ts MAX_ROLLED_MAG).
const MAX_POTION_MAGNITUDE = 10_000;
const MAX_POTION_DURATION = 200_000;
const MAX_EFFECTS = 8;
// OT3-581: the RETAIL maxima (Morrowind + Tribunal + Bloodmoon records), not multiples of them.
// A player-made weapon/armour/clothing/book record is an enchanted copy of a base item, so its
// numbers are the base's: nothing honest exceeds the largest base. Enchant capacity is in Lua
// units (the record's mEnchant / 10: types/armor.cpp), which is also its enchant-point limit
// at the vanilla fEnchantmentMult 0.1.
const MAX_WEAPON_DAMAGE = 160;     // stendar_hammer_unique_x
const MAX_WEAPON_HEALTH = 10_000;  // BM_Mace_Aevar_UNI
const MAX_ARMOR_HEALTH = 3_000;    // lords_cuirass_unique
const MAX_ARMOR = 100;             // lords_cuirass_unique
const MAX_ENCHANT_CAPACITY = 3_000; // towershield_eleidon_unique (mEnchant 30000)
const MAX_CHARGE = 1_500;          // finding 907: the largest soul (Almalexia; Vivec 1000), not a Golden Saint's 400
const MAX_SPEED = 3;               // glass dagger_symmachus_unique 2.7 (2 refused an honest enchant)
const MAX_REACH = 2;
export const MAX_NAME = 128;
const MAX_PATH = 256;
// The longest enchantable retail book (bk_RealBarenziah5, ~41 KiB) must still fit; storage is
// bounded per account instead (m7.ts BOOK_TEXT_BUDGET).
const MAX_TEXT = 48 * 1024;
const MAX_ID = 64;

type Rule =
  | { t: 'num'; min: number; max: number; int?: boolean }
  | { t: 'bool'; only?: boolean }
  | { t: 'str'; max: number }
  | { t: 'model' } | { t: 'icon' } | { t: 'enchant' } | { t: 'effects'; brewed?: boolean };

const num = (min: number, max: number, int = false): Rule => ({ t: 'num', min, max, int });
const NAME: Rule = { t: 'str', max: MAX_NAME };
const ITEM: Record<string, Rule> = {
  name: NAME, model: { t: 'model' }, icon: { t: 'icon' },
  weight: num(0, 1000), value: num(0, 10_000_000),
};
const ENCHANTABLE: Record<string, Rule> = { ...ITEM, enchantCapacity: num(0, MAX_ENCHANT_CAPACITY), enchant: { t: 'enchant' } };
const DMG = num(0, MAX_WEAPON_DAMAGE);

export const RECORD_SCHEMA: Record<string, Record<string, Rule>> = {
  armor: { ...ENCHANTABLE, type: num(0, 10, true), health: num(0, MAX_ARMOR_HEALTH), baseArmor: num(0, MAX_ARMOR) },
  weapon: {
    ...ENCHANTABLE, type: num(-1, 13, true), health: num(0, MAX_WEAPON_HEALTH),
    chopMinDamage: DMG, chopMaxDamage: DMG, slashMinDamage: DMG, slashMaxDamage: DMG,
    thrustMinDamage: DMG, thrustMaxDamage: DMG, speed: num(0, MAX_SPEED), reach: num(0, MAX_REACH),
  },
  clothing: { ...ENCHANTABLE, type: num(0, 9, true) },
  book: { ...ENCHANTABLE, text: { t: 'str', max: MAX_TEXT }, isScroll: { t: 'bool' }, skill: { t: 'str', max: MAX_ID } },
  potion: { ...ITEM, effects: { t: 'effects', brewed: true }, isAutocalc: { t: 'bool' } },
  misc: { ...ITEM },
  // The spellmaker makes type 0 (Spell) only, never an always-succeeding or starter spell.
  spell: {
    name: NAME, type: num(0, 0, true), cost: num(0, 100_000), isAutocalc: { t: 'bool' },
    alwaysSucceedFlag: { t: 'bool', only: false }, starterSpellFlag: { t: 'bool', only: false },
    effects: { t: 'effects' },
  },
  enchantment: {
    name: NAME, type: num(0, 3, true), cost: num(0, 100_000), charge: num(0, MAX_CHARGE),
    isAutocalc: { t: 'bool' }, effects: { t: 'effects' },
  },
};

const EFFECT_RULES: Record<string, Rule> = {
  id: { t: 'str', max: MAX_ID }, affectedSkill: { t: 'str', max: MAX_ID }, affectedAttribute: { t: 'str', max: MAX_ID },
  range: num(0, 2, true), area: num(0, MAX_EFFECT_AREA),
  magnitudeMin: num(0, MAX_EFFECT_MAGNITUDE), magnitudeMax: num(0, MAX_EFFECT_MAGNITUDE),
  duration: num(0, MAX_EFFECT_DURATION),
};
const BREWED_EFFECT_RULES: Record<string, Rule> = {
  ...EFFECT_RULES, magnitudeMin: num(0, MAX_POTION_MAGNITUDE), magnitudeMax: num(0, MAX_POTION_MAGNITUDE), duration: num(0, MAX_POTION_DURATION),
};

// A VFS path as the engine reports one: relative, no parent hops, no drive or scheme, one of the
// mesh / texture extensions the base items carry. '' is an icon the engine accepts (no icon).
const PATH_CHARS = /^[^\x00-\x1f\x7f:*?"<>|]+$/; // mod paths carry &, +, # and non-ASCII: refuse only what no VFS path has
function okPath(v: string, exts: RegExp): boolean {
  if (v.length > MAX_PATH || !PATH_CHARS.test(v)) return false;
  if (v.startsWith('/') || v.startsWith('\\') || /(^|[\\/])\.\.([\\/]|$)/.test(v)) return false;
  return exts.test(v);
}
const MODEL_EXT = /\.(nif|osgt|dae)$/i;
const ICON_EXT = /\.(dds|tga|bmp|png|jpg)$/i;
// A record made with icon = '' reads back through correctIconPath('') as the bare top-level
// directory ("icons/"): the engine's own spelling of "no icon" (s108's test helmet was refused
// on it). It names no file, and a receiver building a record from it reads it back unchanged.
const NO_ICON = /^icons[\\/]?$/i;
const ENCHANT_ID = /^mp_enchantment_\d+$/;

/** Who may an `enchant` id name: a custom enchantment this player authored or was given. */
export type EnchantCheck = (id: string) => boolean;

function check(rule: Rule, v: unknown, enchantOk: EnchantCheck | undefined): string | undefined {
  switch (rule.t) {
    case 'num':
      if (typeof v !== 'number' || !Number.isFinite(v)) return 'not a finite number';
      if (v < rule.min || v > rule.max) return 'out of bounds';
      if (rule.int && !Number.isInteger(v)) return 'not an integer';
      return undefined;
    case 'bool':
      if (typeof v !== 'boolean') return 'not a boolean';
      if (rule.only !== undefined && v !== rule.only) return 'flag not settable by the game';
      return undefined;
    case 'str': return typeof v === 'string' && v.length <= rule.max ? undefined : 'bad string';
    case 'model': return typeof v === 'string' && okPath(v, MODEL_EXT) ? undefined : 'bad model path';
    case 'icon': return typeof v === 'string' && (v === '' || NO_ICON.test(v) || okPath(v, ICON_EXT)) ? undefined : 'bad icon path';
    case 'enchant':
      if (v === '') return undefined;
      if (typeof v !== 'string' || !ENCHANT_ID.test(v)) return 'enchant is not a player-made enchantment';
      if (enchantOk && !enchantOk(v)) return 'enchant is not one this player made or was given';
      return undefined;
    case 'effects': {
      // LSER arrays arrive as JS arrays after lToJs; a stored body is JSON (an array too).
      if (!Array.isArray(v)) return 'effects not a list';
      if (v.length > MAX_EFFECTS) return 'too many effects';
      for (const e of v) {
        if (!e || typeof e !== 'object' || Array.isArray(e)) return 'bad effect';
        const ent = Object.entries(e as Record<string, unknown>);
        if (!ent.some(([k]) => k === 'id')) return 'effect without id';
        for (const [k, x] of ent) {
          const r = (rule.brewed ? BREWED_EFFECT_RULES : EFFECT_RULES)[k];
          if (!r) return `unknown effect field ${k}`;
          const why = check(r, x, enchantOk);
          if (why) return `effect ${k}: ${why}`;
        }
      }
      return undefined;
    }
  }
}

// What the spellmaker charges for these effects (#360, finding 1690): spellcreationdialog.cpp notifyEffectsChanged with
// spellutil.cpp calcEffectCost(PlayerSpell). Without the content's table every effect counts as the cheapest there is,
// Light and Night Eye at 0.2. The old floor took the largest magnitude for the average one: a Light of 5 to 20 costs less.
const CHEAPEST_EFFECT = 0.2, F_EFFECT_COST_MULT = 0.5;
export function spellmakerCost(effects: Record<string, unknown>[], magic?: MagicCosts): number {
  let y = 0;
  for (const e of effects) {
    const n = (k: string) => (typeof e[k] === 'number' ? e[k] as number : 0);
    const id = String(e['id']).toLowerCase();
    const base = magic && Object.hasOwn(magic.costs, id) ? magic.costs[id]! : CHEAPEST_EFFECT;
    const x = 0.5 * (Math.max(1, n('magnitudeMin')) + Math.max(1, n('magnitudeMax'))) * 0.1 * base * (1 + n('duration'))
      + 0.05 * Math.max(1, n('area')) * base;
    y += Math.max(1, x * (magic?.fEffectCostMult ?? F_EFFECT_COST_MULT));
    if (e['range'] === RANGE_TARGET) y *= 1.5;
  }
  return Math.floor(y);
}

/** OT3-581: what the content says magic costs (content-table.json `magic`, from the MGEF records
 *  and the GMSTs). Absent = the enchanting floor is not checked (as before). */
export interface MagicCosts {
  /** effect id (OpenMW Lua's, lowercase) -> MGEF base cost */
  costs: Record<string, number>;
  fEffectCostMult: number;
  fEnchantmentConstantDurationMult: number;
  fEnchantmentMult: number;
  /** OT3-1063 (release 7, s1335): the content's enchant capacity (ESM mEnchant) by look,
   *  "<kind>|<model>" (normModel) -> the largest of that kind and mesh, and the largest of each
   *  kind. Absent = an older table: an item's capacity is not judged. */
  enchantCaps?: Record<string, number>;
  enchantCapMax?: Record<string, number>;
}
/** A mesh path as the content files and an engine's record both name it: lower case, forward
 *  slashes, no leading `meshes/` (tools/gen-content-table.mjs normModel). */
export function normModel(m: unknown): string {
  return String(m ?? '').toLowerCase().replace(/\\/g, '/').replace(/^\/+/, '').replace(/^meshes\//, '');
}
/** OT3-1063 (release 7, s1335): the enchant capacity (mEnchant) of the content item a player's
 *  enchanted item was made from. Not the record's own `enchantCapacity`: the engine writes the
 *  GEM's charge there (mwclass applyEnchantment: newItem.mData.mEnchant = enchCharge), so an honest
 *  ring enchanted with a mudcrab's soul (5) said 0.5 and every enchantment past half a point was
 *  refused. Its mesh is the base's: the largest capacity the content gives that kind and mesh,
 *  else the largest of the kind. undefined = the table cannot say. */
export function baseEnchantCapacity(kind: string, model: unknown, magic: MagicCosts | undefined): number | undefined {
  if (!magic?.enchantCaps) return undefined;
  return magic.enchantCaps[`${kind}|${normModel(model)}`] ?? magic.enchantCapMax?.[kind];
}
export interface RecordLimits {
  magic?: MagicCosts;
  /** The enchant points of an existing custom enchantment (the store's record), or undefined. */
  enchantPoints?(id: string): number | undefined;
  /** OT3-2158: the strongest brew of this potion's author, by an effect's base cost (brewlimit.ts). */
  brew?(baseCost: number | undefined): { magnitude: number; duration: number };
}
const CONSTANT_EFFECT = 3; // ESM::Enchantment::ConstantEffect
const RANGE_TARGET = 2;

/** OT3-581: the enchant points of an effect list, exactly as the engine's enchanting window
 *  computes them (mwmechanics/enchanting.cpp getEffectCosts + getEnchantPoints, including its
 *  running sum). undefined = an effect the content does not cost. */
export function enchantPoints(effects: unknown, type: unknown, magic: MagicCosts): number | undefined {
  if (!Array.isArray(effects)) return undefined;
  let cost = 0, points = 0;
  for (const e of effects as Record<string, unknown>[]) {
    const id = typeof e?.['id'] === 'string' ? e['id'].toLowerCase() : undefined;
    const base = id !== undefined && Object.hasOwn(magic.costs, id) ? magic.costs[id] : undefined;
    if (base === undefined) return undefined;
    const n = (k: string) => (typeof e[k] === 'number' ? e[k] as number : 0);
    const magMin = Math.max(1, n('magnitudeMin')), magMax = Math.max(1, n('magnitudeMax')), area = Math.max(1, n('area'));
    const duration = type === CONSTANT_EFFECT ? magic.fEnchantmentConstantDurationMult : n('duration');
    // float32 like the engine, so a boundary rounds the same way.
    const f = Math.fround;
    cost = f(cost + f(f(f(f(f(magMin + magMax) * f(duration)) + area) * f(base)) * f(magic.fEffectCostMult) * f(0.05)));
    cost = Math.max(1, cost);
    if (n('range') === RANGE_TARGET) cost = f(cost * 1.5);
    points += Math.floor(cost);
  }
  return points;
}

/** undefined = acceptable; otherwise why the body is refused. `beyondCaps` separates a number
 *  over the vanilla line (the long-standing 'beyond caps' refusal) from a field that has no
 *  business being there. */
export function validateRecord(kind: string, data: unknown, enchantOk?: EnchantCheck, limits?: RecordLimits): { why: string; beyondCaps: boolean } | undefined {
  const schema = RECORD_SCHEMA[kind];
  if (!schema) return { why: 'unknown kind', beyondCaps: false };
  if (Array.isArray(data) && data.length === 0) data = {}; // an empty LSER table decodes as []
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { why: 'not a table', beyondCaps: false };
  const d = data as Record<string, unknown>;
  for (const [k, v] of Object.entries(d)) {
    const rule = schema[k];
    if (!rule) return { why: `field ${k} not allowed on ${kind}`, beyondCaps: false };
    const why = check(rule, v, enchantOk);
    if (why) return { why: `${k}: ${why}`, beyondCaps: /out of bounds|too many effects/.test(why) };
  }
  // OT3-2158 (finding 1120): a potion over the spellmaker's line is judged by what its brewer can make.
  if (kind === 'potion' && limits?.brew && Array.isArray(d['effects'])) {
    for (const e of d['effects'] as Record<string, unknown>[]) {
      const id = String(e['id']).toLowerCase();
      const cost = limits.magic && Object.hasOwn(limits.magic.costs, id) ? limits.magic.costs[id] : undefined;
      const max = limits.brew(cost);
      const over = (k: string, line: number) => typeof e[k] === 'number' && (e[k] as number) > line;
      if (over('magnitudeMin', Math.max(MAX_EFFECT_MAGNITUDE, max.magnitude)) || over('magnitudeMax', Math.max(MAX_EFFECT_MAGNITUDE, max.magnitude))
        || over('duration', Math.max(MAX_EFFECT_DURATION, max.duration))) return { why: `effect ${id}: stronger than this character can brew`, beyondCaps: true };
    }
  }
  if (kind === 'spell' && d['isAutocalc'] !== true && Array.isArray(d['effects']) && d['effects'].length > 0
    && typeof d['cost'] === 'number' && d['cost'] < spellmakerCost(d['effects'] as Record<string, unknown>[], limits?.magic) - 1) { // 1: the engine adds in float
    return { why: 'cost below the spellmaker floor', beyondCaps: true };
  }
  // OT3-581: an enchantment costs what the enchanting window charges; a cast cost under that
  // (a constant effect has none: the engine stores 0) is a forged record.
  const magic = limits?.magic;
  if (kind === 'enchantment' && magic && d['type'] !== CONSTANT_EFFECT && typeof d['cost'] === 'number') {
    const pts = enchantPoints(d['effects'], d['type'], magic);
    // One point of slack per effect: the engine's float order is not exactly this one.
    if (pts !== undefined && d['cost'] < pts - (d['effects'] as unknown[]).length) return { why: 'cost below the enchanting floor', beyondCaps: true };
  }
  // ...and it fits the item it is on: enchant points within the capacity of the item it was made
  // from (Enchanting::getMaxEnchantValue = mEnchant x fEnchantmentMult). OT3-1063: that is the
  // content item's mEnchant, found by its mesh (baseEnchantCapacity), never the record's own
  // enchantCapacity (the gem's charge / 10 once enchanted).
  if (typeof d['enchant'] === 'string' && d['enchant'] !== '' && limits?.enchantPoints) {
    const pts = limits.enchantPoints(d['enchant']);
    const base = baseEnchantCapacity(kind, d['model'], magic);
    if (pts !== undefined && base !== undefined) {
      const cap = base * (magic?.fEnchantmentMult ?? 0.1);
      if (pts > cap + 1e-6) return { why: 'enchantment beyond the item\'s capacity', beyondCaps: true };
    }
  }
  return undefined;
}

/** A record already in the store, written before the schema existed: drop every field the schema
 *  does not allow for its kind (mwscript, a retail enchant, a bad path), and report whether what
 *  is left is still a valid record. `quarantine` = a kept field is still out of bounds: the
 *  record is not delivered to any engine. */
export function sanitiseStoredRecord(kind: string, data: unknown): { data: Record<string, unknown>; dropped: string[]; quarantine: boolean } {
  const schema = RECORD_SCHEMA[kind];
  const out: Record<string, unknown> = {};
  const dropped: string[] = [];
  if (!schema || !data || typeof data !== 'object' || Array.isArray(data)) return { data: out, dropped: ['*'], quarantine: true };
  for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
    const rule = schema[k];
    if (!rule || v === null) { dropped.push(k); continue; }
    const why = check(rule, v, undefined);
    // A wrong field is dropped; a number over the line stays and quarantines the record (an item
    // silently losing its damage is worse than a record that does not resolve).
    if (why && (rule.t === 'num' || rule.t === 'effects')) { out[k] = v; continue; }
    if (why) { dropped.push(k); continue; }
    out[k] = v;
  }
  return { data: out, dropped, quarantine: validateRecord(kind, out) !== undefined };
}
