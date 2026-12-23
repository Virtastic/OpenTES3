// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Stays GPL-3.0-or-later, unlike the AGPL rest of server/: it carries code or tables ported from OpenMW (see NOTICE).
// Write the `items` list of <sharedDir>/content-table.json: every carryable item record id in
// the content files you give it. With it present the server drops inventory entries naming an
// id no content defines (core/content-table.ts isKnownItem). Other keys in an existing table
// are kept.
//
// OT3-9 also writes `spells` (id -> the record's largest magnitude and duration: the server
// refuses unknown spellbook ids and caps a CombatSpellHit at its record), `races` and `classes`
// (OT3-278: and `factions`, id -> rank count, for the FactionUpdate plausibility check)
// (the chargen ceiling the server clamps a finished character to). A later file's record
// replaces an earlier one's, as the engine's load order does.
//
// Run it over EVERY content file the deployment loads (masters and mods): an item a mod adds
// that is missing here is dropped from that player's saved inventory.
//
// Usage:
//   node server/tools/gen-content-table.mjs --out <sharedDir>/content-table.json \
//        "/path/Data Files/Morrowind.esm" ".../Tribunal.esm" ".../Bloodmoon.esm" [mods...]

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { readRecords, zstr, sub } from './esm-reader.mjs';
import { newState, collect, finish } from './quest-items.mjs';
import { dialogueCastsOf, dialogueFightsOf, questAttacksOf, scriptsStartedBy, calmLinesOf, rankRaisesOf, handOversOf } from './dialogue-fights.mjs';
// OT3-278: also `questItems` (derived from the data: quest-items.mjs), `questCarriers` and
// `questContainers` (who holds them); OT3-445: `rewardArtifacts` (bound at once, binding.ts).
const questState = newState();
// OT3-278 (tables): --content-list <file> / --data-dir <dir> / --encoding <e> become the files.
import { expandContentArgs } from './content-args.mjs'; expandContentArgs(process.argv);

const ITEM_TYPES = new Set(['WEAP', 'ARMO', 'CLOT', 'MISC', 'BOOK', 'ALCH', 'INGR', 'APPA', 'LOCK', 'PROB', 'REPA', 'LIGH']);
// OpenMW Lua's ids, in ESM index order.
const ATTRS = ['strength', 'intelligence', 'willpower', 'agility', 'speed', 'endurance', 'personality', 'luck'];
const SKILLS = ['block', 'armorer', 'mediumarmor', 'heavyarmor', 'bluntweapon', 'longblade', 'axe', 'spear', 'athletics',
  'enchant', 'destruction', 'alteration', 'illusion', 'conjuration', 'mysticism', 'restoration', 'alchemy', 'unarmored',
  'security', 'sneak', 'acrobatics', 'lightarmor', 'shortblade', 'marksman', 'mercantile', 'speechcraft', 'handtohand'];

// OT3-581: OpenMW Lua's magic effect ids by ESM index (components/esm3/loadmgef.cpp sMagicEffectIds),
// so the MGEF base costs can be keyed the way a custom record's effects name them.
const EFFECT_IDS = [
  'waterbreathing', 'swiftswim', 'waterwalking', 'shield', 'fireshield', 'lightningshield', 'frostshield',
  'burden', 'feather', 'jump', 'levitate', 'slowfall', 'lock', 'open', 'firedamage', 'shockdamage',
  'frostdamage', 'drainattribute', 'drainhealth', 'drainmagicka', 'drainfatigue', 'drainskill',
  'damageattribute', 'damagehealth', 'damagemagicka', 'damagefatigue', 'damageskill', 'poison',
  'weaknesstofire', 'weaknesstofrost', 'weaknesstoshock', 'weaknesstomagicka', 'weaknesstocommondisease',
  'weaknesstoblightdisease', 'weaknesstocorprusdisease', 'weaknesstopoison', 'weaknesstonormalweapons',
  'disintegrateweapon', 'disintegratearmor', 'invisibility', 'chameleon', 'light', 'sanctuary', 'nighteye',
  'charm', 'paralyze', 'silence', 'blind', 'sound', 'calmhumanoid', 'calmcreature', 'frenzyhumanoid',
  'frenzycreature', 'demoralizehumanoid', 'demoralizecreature', 'rallyhumanoid', 'rallycreature', 'dispel',
  'soultrap', 'telekinesis', 'mark', 'recall', 'divineintervention', 'almsiviintervention', 'detectanimal',
  'detectenchantment', 'detectkey', 'spellabsorption', 'reflect', 'curecommondisease', 'cureblightdisease',
  'curecorprusdisease', 'curepoison', 'cureparalyzation', 'restoreattribute', 'restorehealth', 'restoremagicka',
  'restorefatigue', 'restoreskill', 'fortifyattribute', 'fortifyhealth', 'fortifymagicka', 'fortifyfatigue',
  'fortifyskill', 'fortifymaximummagicka', 'absorbattribute', 'absorbhealth', 'absorbmagicka', 'absorbfatigue',
  'absorbskill', 'resistfire', 'resistfrost', 'resistshock', 'resistmagicka', 'resistcommondisease',
  'resistblightdisease', 'resistcorprusdisease', 'resistpoison', 'resistnormalweapons', 'resistparalysis',
  'removecurse', 'turnundead', 'summonscamp', 'summonclannfear', 'summondaedroth', 'summondremora',
  'summonancestralghost', 'summonskeletalminion', 'summonbonewalker', 'summongreaterbonewalker',
  'summonbonelord', 'summonwingedtwilight', 'summonhunger', 'summongoldensaint', 'summonflameatronach',
  'summonfrostatronach', 'summonstormatronach', 'fortifyattack', 'commandcreature', 'commandhumanoid',
  'bounddagger', 'boundlongsword', 'boundmace', 'boundbattleaxe', 'boundspear', 'boundlongbow', 'extraspell',
  'boundcuirass', 'boundhelm', 'boundboots', 'boundshield', 'boundgloves', 'corprus', 'vampirism',
  'summoncenturionsphere', 'sundamage', 'stuntedmagicka', 'summonfabricant', 'summonwolf', 'summonbear',
  'summonbonewolf', 'summoncreature04', 'summoncreature05'
];
const magic = { costs: {}, fEffectCostMult: 0.5, fEnchantmentConstantDurationMult: 100, fEnchantmentMult: 0.1 };
const items = new Set();
const spells = {};
// OT3-322: what each id's magic DOES, for the cure check (core/curecheck.ts): id -> its effects as
// [effect index, attribute index (-1 none)] pairs, in record order (the index a Lua active-spell
// effect names). Spells, potions, ingredients (all four candidates), enchantments, and an
// enchanted item under its own id (resolved after the scan: the item names its ENCH).
const effects = {};
const itemEnch = {}; // item id -> enchantment id
const enchCharge = {}; // enchantment id -> charge (non-autocalc records only; autocalc needs MGEF costs)
const enchConstant = new Set(); // OT3-946: enchantment ids of type 3 (ConstantEffect)
// OT3-322 (M1): an item's true condition maximum (weapon/armor health, tool uses), and the
// enchantment charge of an enchanted item (resolved after the scan).
const itemMax = {};
// OT3-450: NPC record id -> its display name (FNAM), so a player cannot wear a person of the
// world's name ("Fargoth"). Only names ONE record carries are written (npcNames): a name many
// records share is a job ("Guard", "Ordinator"), not a person.
const npcName = {};
// OT3-322: object record id -> its script; script id -> the spells it casts at the player and
// the ones it removes from the player; dialogue speaker ('*' = any speaker) -> the same for its
// INFO results. Resolved to effects after the scan.
const objScript = {};
const scriptMagic = {};
const dialogueMagic = {};
// Finding 055: the NPC-on-NPC fights dialogue results start (dialogue-fights.mjs).
const dialogueFights = new Set();
const dialogueCasts = new Set(); // finding 1375
const questAttacks = new Set(); // finding 1379
const resultCalms = new Set();
// Finding 621: [result, speaker, the INFO's faction filter] of each result that raises a rank, and NPC -> faction.
const rankResults = [];
const itemResults = []; // finding 1389: [result, speaker]
const npcFaction = {};
// Finding 056: the scripts dialogue results start, and every script's text (dialogueCalms).
const dialogueStarted = new Set();
const scriptText = {};
const SCRIPTED = new Set([...ITEM_TYPES, 'ACTI', 'CONT', 'DOOR', 'NPC_', 'CREA']);
// MWScript: `Cast "<spell>" player` / `ExplodeSpell "<spell>"` (on the caller, who is next to the
// player) and `player->RemoveSpell "<spell>"`. Ids may be quoted (spaces) or bare.
const ARG = String.raw`(?:"([^"]+)"|([\w']+))`;
const CAST_RE = new RegExp(String.raw`\bcast\s*,?\s*` + ARG + String.raw`\s*,?\s*player\b`, 'gi');
const EXPLODE_RE = new RegExp(String.raw`\bexplodespell\s*,?\s*` + ARG, 'gi');
const REMOVE_RE = new RegExp(String.raw`\bplayer\s*->\s*removespell\s*,?\s*` + ARG, 'gi');
function scriptMagicOf(text) {
  const m = { cast: new Set(), remove: new Set() };
  for (const re of [CAST_RE, EXPLODE_RE]) for (const x of text.matchAll(re)) m.cast.add((x[1] ?? x[2]).toLowerCase());
  for (const x of text.matchAll(REMOVE_RE)) m.remove.add((x[1] ?? x[2]).toLowerCase());
  return m;
}
const mergeMagic = (into, m) => { for (const k of ['cast', 'remove']) for (const v of m[k]) into[k].add(v); };
// ENAM (SPEL/ALCH/ENCH): effect i16, skill i8, attr i8, range i32, area i32, duration i32, magMin i32, magMax i32.
const enamEffects = (rec) => rec.subs.filter(([s, d]) => s === 'ENAM' && d.length >= 24).map(([, d]) => [d.readInt16LE(0), d.readInt8(3)]);
// Finding 1870: what raises a character's magicka maximum: [points of Fortify Intelligence, multiples of Intelligence
// (Fortify Maximum Magicka, a tenth each)], the largest roll. By potion, spell and enchantment; then by enchanted item,
// with 1 as the third number when it works while worn.
const raises = {};
const enchRaise = {};
function noteRaise(to, id, rec) {
  let int = 0, mult = 0;
  for (const [s, d] of rec.subs) {
    if (s !== 'ENAM' || d.length < 24) continue;
    const eff = d.readInt16LE(0), most = Math.max(0, d.readInt32LE(20));
    if (eff === 79 && d.readInt8(3) === 1) int += most;
    else if (eff === 84) mult += most / 10;
  }
  if (int > 0 || mult > 0) to[id] = [int, Math.round(mult * 100) / 100, 0]; else delete to[id];
}
const races = {};
const birthsigns = {}; // OT3-1090
const classes = {};
const factions = {};

// OT3-585: where each item record keeps its base value: [subrecord, byte offset, u16?]. The
// server prices a sale to a merchant with it (core/content-table.ts itemValue, worldstate.ts
// merchantGold): the gold a barter pays out is bounded by what was sold.
const VALUE_AT = { WEAP: ['WPDT', 4], ARMO: ['AODT', 8], CLOT: ['CTDT', 8, true], MISC: ['MCDT', 4], BOOK: ['BKDT', 4],
  ALCH: ['ALDT', 4], INGR: ['IRDT', 4], APPA: ['AADT', 12], LOCK: ['LKDT', 4], PROB: ['PBDT', 4], REPA: ['RIDT', 4], LIGH: ['LHDT', 4] };
const itemValues = {};
// OT3-973: the item records whose wear happens only on the client (#233: lockpick and probe uses,
// a repair tool's uses, a light's burn time) -> the kind the client tags them with (identity.lua
// OWN_WEAR_TYPES `t`). The server takes a client's `own` tag only for these, as their kind.
const OWN_KIND = { LOCK: 'Lockpick', PROB: 'Probe', REPA: 'Repair', LIGH: 'Light' };
const ownKinds = {};
// OT3-1063 (release 7, s1335): the enchant capacity (ESM mEnchant) of each enchantable item record,
// by its look. The engine writes the GEM's charge into an enchanted item's own capacity
// (mwclass applyEnchantment: newItem.mData.mEnchant = enchCharge), so the record a player's
// enchanting makes no longer says what the item it was made from held; its mesh does. id -> [kind,
// model, mEnchant], a later record replacing an earlier one; folded into magic.enchantCaps below.
// [subrecord, byte offset, u16?]: CTDT type i32, weight f32, value u16, enchant u16; AODT type i32,
// weight f32, value i32, health i32, enchant i32; WPDT weight f32, value i32, type i16, health u16,
// speed f32, reach f32, enchant u16; BKDT weight f32, value i32, scroll i32, skill i32, enchant i32.
const ENCHANT_AT = { CLOT: ['clothing', 'CTDT', 10, true], ARMO: ['armor', 'AODT', 16], WEAP: ['weapon', 'WPDT', 20, true], BOOK: ['book', 'BKDT', 16] };
const enchantable = {};
// The recordschema.ts normModel twin: lower case, forward slashes, no leading meshes/.
const normModel = (m) => String(m ?? '').toLowerCase().replace(/\\/g, '/').replace(/^\/+/, '').replace(/^meshes\//, '');

// OT3-322: an item record's magic and maxima. A later record replaces an earlier one's facts.
function itemFacts(type, id, rec) {
  delete itemEnch[id]; delete itemMax[id]; delete itemValues[id]; delete ownKinds[id]; delete enchantable[id];
  if (ENCHANT_AT[type]) { // OT3-1063 (release 7, s1335)
    const [kind, es, eo, e16] = ENCHANT_AT[type];
    const ed = sub(rec, es), model = normModel(zstr(sub(rec, 'MODL') ?? Buffer.alloc(0)));
    if (ed && ed.length >= eo + (e16 ? 2 : 4) && model) enchantable[id] = [kind, model, Math.max(0, e16 ? ed.readUInt16LE(eo) : ed.readInt32LE(eo))];
  }
  if (OWN_KIND[type]) ownKinds[id] = OWN_KIND[type];
  const [vs, vo, v16] = VALUE_AT[type] ?? [];
  const vd = vs ? sub(rec, vs) : undefined;
  if (vd && vd.length >= vo + (v16 ? 2 : 4)) itemValues[id] = Math.max(0, v16 ? vd.readUInt16LE(vo) : vd.readInt32LE(vo));
  if (type === 'ALCH') { effects[id] = enamEffects(rec); noteRaise(raises, id, rec); }
  if (type === 'INGR') {
    // IRDT: weight f32, value i32, effect i32[4], skill i32[4], attribute i32[4]; -1 = no effect.
    const d = sub(rec, 'IRDT');
    if (d && d.length >= 56) {
      const e = [];
      for (let i = 0; i < 4; i++) { const eff = d.readInt32LE(8 + i * 4); if (eff >= 0) e.push([eff, d.readInt32LE(40 + i * 4)]); }
      effects[id] = e;
    }
  }
  if (type === 'WEAP' || type === 'ARMO' || type === 'CLOT' || type === 'BOOK') {
    const ench = zstr(sub(rec, 'ENAM')).toLowerCase();
    if (ench) itemEnch[id] = ench;
  }
  // WPDT: weight f32, value i32, type i16, health u16. AODT: type i32, weight f32, value i32, health i32.
  // RIDT (REPA): weight f32, value i32, uses i32. LKDT (LOCK/PROB): weight f32, value i32, quality f32, uses i32.
  let h;
  if (type === 'WEAP') { const d = sub(rec, 'WPDT'); if (d && d.length >= 12) h = d.readUInt16LE(10); }
  else if (type === 'ARMO') { const d = sub(rec, 'AODT'); if (d && d.length >= 16) h = d.readInt32LE(12); }
  else if (type === 'REPA') { const d = sub(rec, 'RIDT'); if (d && d.length >= 12) h = d.readInt32LE(8); }
  else if (type === 'LOCK' || type === 'PROB') { const d = sub(rec, 'LKDT'); if (d && d.length >= 16) h = d.readInt32LE(12); }
  if (h !== undefined && h > 0) itemMax[id] = { h };
}

function scan(path) {
  let n = 0;
  for (const rec of readRecords(path)) {
    collect(questState, rec); // OT3-278
    const { type } = rec;
    if (type === 'SCPT') {
      // SCHD: name char[32], then counts. SCTX: the source text.
      const name = zstr(sub(rec, 'SCHD')?.subarray(0, 32)).toLowerCase();
      if (name) scriptMagic[name] = scriptMagicOf(scriptText[name] = zstr(sub(rec, 'SCTX')));
      n++;
      continue;
    }
    if (type === 'INFO') {
      const result = zstr(sub(rec, 'BNAM'));
      if (!result) continue;
      for (const f of dialogueFightsOf(result, zstr(sub(rec, 'ONAM')).toLowerCase())) dialogueFights.add(f.join('\0'));
      for (const c of dialogueCastsOf(result, zstr(sub(rec, 'ONAM')).toLowerCase())) dialogueCasts.add(c.join('\0'));
      for (const a of questAttacksOf(result, zstr(sub(rec, 'ONAM')), rec.subs, zstr)) questAttacks.add(a.join('\0'));
      for (const id of scriptsStartedBy(result)) dialogueStarted.add(id);
      // Finding 620: and what the result itself calms, on anybody but its speaker.
      const talker = zstr(sub(rec, 'ONAM')).toLowerCase();
      if (talker) for (const [actor, what, value] of calmLinesOf(result)) if (actor !== talker) resultCalms.add([`@dialogue:${talker}`, actor, what, value].join('\0'));
      if (/(add|remove)item/i.test(result)) itemResults.push([result, zstr(sub(rec, 'ONAM')).toLowerCase()]);
      if (/pcraiserank/i.test(result)) rankResults.push([result, zstr(sub(rec, 'ONAM')).toLowerCase(), zstr(sub(rec, 'FNAM')).toLowerCase()]);
      const m = scriptMagicOf(result);
      if (m.cast.size === 0 && m.remove.size === 0) continue;
      const speaker = zstr(sub(rec, 'ONAM')).toLowerCase() || '*';
      mergeMagic(dialogueMagic[speaker] ??= { cast: new Set(), remove: new Set() }, m);
      continue;
    }
    if (type === 'MGEF') {
      // OT3-581: INDX i32; MEDT: school i32, base cost f32, ... (the enchanting floor, recordschema.ts).
      const i = sub(rec, 'INDX'), d = sub(rec, 'MEDT');
      const name = i && i.length >= 4 ? EFFECT_IDS[i.readInt32LE(0)] : undefined;
      if (name && d && d.length >= 8) magic.costs[name] = Math.round(d.readFloatLE(4) * 1e4) / 1e4;
      n++;
      continue;
    }
    if (type === 'GMST') {
      const name = zstr(sub(rec, 'NAME'));
      const fl = sub(rec, 'FLTV');
      if (fl && fl.length >= 4 && (name === 'fEffectCostMult' || name === 'fEnchantmentConstantDurationMult' || name === 'fEnchantmentMult')) {
        magic[name] = Math.fround(fl.readFloatLE(0));
      }
      continue;
    }
    if (type === 'ENCH') {
      const id = zstr(sub(rec, 'NAME')).toLowerCase();
      if (!id) continue;
      effects[id] = enamEffects(rec);
      noteRaise(enchRaise, id, rec);
      // ENDT: type i32, cost i32, charge i32, flags i32 (1 = autocalc).
      const d = sub(rec, 'ENDT');
      if (d && d.length >= 16 && (d.readInt32LE(12) & 1) === 0) enchCharge[id] = d.readInt32LE(8);
      else delete enchCharge[id];
      if (d && d.length >= 4 && d.readInt32LE(0) === 3) enchConstant.add(id); else enchConstant.delete(id);
      n++;
      continue;
    }
    if (!(ITEM_TYPES.has(type) || SCRIPTED.has(type) || type === 'SPEL' || type === 'RACE' || type === 'CLAS' || type === 'FACT' || type === 'BSGN')) continue;
    const id = zstr(sub(rec, 'NAME')).toLowerCase();
    if (!id) continue;
    n++;
    if (type === 'NPC_') {
      const fn = zstr(sub(rec, 'FNAM')).trim();
      if (fn) npcName[id] = fn; else delete npcName[id];
      npcFaction[id] = zstr(sub(rec, 'ANAM')).toLowerCase();
    }
    if (SCRIPTED.has(type)) {
      const scri = zstr(sub(rec, 'SCRI')).toLowerCase();
      if (scri) objScript[id] = scri; else delete objScript[id];
    }
    if (ITEM_TYPES.has(type)) {
      items.add(id);
      itemFacts(type, id, rec);
    } else if (type === 'FACT') {
      // OT3-278: the rank count (one RNAM per rank name), so the server can bound a declared rank.
      factions[id] = rec.subs.filter(([s]) => s === 'RNAM').length;
    } else if (SCRIPTED.has(type)) {
      // an activator, container, door or actor: only its script mattered
    } else if (type === 'SPEL') {
      // ENAM: effect i16, skill i8, attr i8, range i32, area i32, duration i32, magMin i32, magMax i32.
      let mag = 0, dur = 0;
      for (const [s, d] of rec.subs) if (s === 'ENAM') { dur = Math.max(dur, d.readInt32LE(12)); mag = Math.max(mag, d.readInt32LE(20)); }
      // SPDT: type i32 (0 spell, 1 ability, 2 blight, 3 disease, 4 curse, 5 power), cost, flags.
      // OT3-322: the type decides what a client may drop from its own book (playerstate.ts).
      const spdt = sub(rec, 'SPDT');
      const t = spdt && spdt.length >= 4 ? spdt.readInt32LE(0) : undefined;
      // Finding 1874: a cost of 0 that is not worked out by the game (flag 1): casting it spends nothing (Eye of Night).
      const free = t === 0 && spdt.length >= 12 && spdt.readInt32LE(4) <= 0 && (spdt.readInt32LE(8) & 1) === 0;
      spells[id] = t === undefined ? { mag, dur } : { mag, dur, t, ...(free ? { free } : {}) };
      effects[id] = enamEffects(rec);
      if (t === 1) delete raises[id]; else noteRaise(raises, id, rec); // an ability's points are in the numbers already
    } else if (type === 'RACE') {
      // RADT: 7 x (skill i32, bonus i32), 8 x (male i32, female i32), then height/weight/flags.
      const d = sub(rec, 'RADT');
      if (d) {
        const skills = {}, male = {}, female = {};
        for (let i = 0; i < 7; i++) { const s = SKILLS[d.readInt32LE(i * 8)]; if (s) skills[s] = d.readInt32LE(i * 8 + 4); }
        ATTRS.forEach((a, i) => { male[a] = d.readInt32LE(56 + i * 8); female[a] = d.readInt32LE(60 + i * 8); });
        // OT3-1090: the race's spells (NPCS): its abilities' Fortify Attribute is base at creation.
        const spellIds = rec.subs.filter(([s]) => s === 'NPCS').map(([, b]) => zstr(b).toLowerCase()).filter(Boolean);
        races[id] = spellIds.length ? { male, female, skills, spells: spellIds } : { male, female, skills };
      }
    } else if (type === 'BSGN') {
      // OT3-1090: a birthsign's spells (NPCS); The Steed's ability is Fortify Speed 25, base in OpenMW.
      birthsigns[id] = rec.subs.filter(([s]) => s === 'NPCS').map(([, b]) => zstr(b).toLowerCase()).filter(Boolean);
    } else {
      // CLDT: 2 attrs i32, specialization i32, 5 x (minor i32, major i32), playable, services.
      const d = sub(rec, 'CLDT');
      if (d) {
        const minor = [], major = [];
        for (let i = 0; i < 5; i++) { minor.push(SKILLS[d.readInt32LE(12 + i * 8)]); major.push(SKILLS[d.readInt32LE(16 + i * 8)]); }
        classes[id] = { attributes: [ATTRS[d.readInt32LE(0)], ATTRS[d.readInt32LE(4)]], specialization: d.readInt32LE(8), major, minor };
      }
    }
  }
  return n;
}

const args = process.argv.slice(2);
const o = args.indexOf('--out');
if (o === -1 || !args[o + 1]) { console.error('usage: gen-content-table.mjs --out <file> <content files...>'); process.exit(2); }
const out = args[o + 1];
const files = args.filter((_, i) => i !== o && i !== o + 1);
if (files.length === 0) { console.error('no content files given'); process.exit(2); }

for (const f of files) console.log(`${f}: ${scan(f)} records`);
// OT3-322: resolve what the scan could only name. An enchanted item casts its enchantment (and
// carries its charge); a scripted object, or a speaker's dialogue results, apply the effects of
// the spells they cast at the player, plus a pseudo-effect per spell they remove (Cure Common
// Disease 69 for a disease, Cure Blight Disease 70 for a blight, Remove Curse 100 for anything else).
// OT3-946: an item whose CONSTANT enchantment cures (Restore Attribute, a Cure Disease, Remove
// Curse) heals its wearer every second with no add the server sees (equipment effects are never
// relayed): the cure check stands it as a cause while it is worn (curecheck noteEquipped).
const CONSTANT_CURES = new Set([69, 70, 74, 100]);
const constantCures = [];
for (const [item, ench] of Object.entries(itemEnch)) {
  if (effects[ench]) effects[item] = effects[ench];
  if (enchRaise[ench]) raises[item] = [enchRaise[ench][0], enchRaise[ench][1], enchConstant.has(ench) ? 1 : 0];
  if (enchCharge[ench] !== undefined) (itemMax[item] ??= {}).ch = enchCharge[ench];
  if (enchConstant.has(ench) && (effects[ench] ?? []).some(([e]) => CONSTANT_CURES.has(e))) constantCures.push(item);
}
constantCures.sort();
function magicEffects(m) {
  const e = [];
  for (const sp of m.cast) for (const x of effects[sp] ?? []) e.push(x);
  for (const sp of m.remove) { const t = spells[sp]?.t; e.push([t === 3 ? 69 : t === 2 ? 70 : 100, -1]); }
  const seen = new Set();
  return e.filter(([a, b]) => { const k = `${a}:${b}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
const objectEffects = {};
for (const [obj, scr] of Object.entries(objScript)) {
  const m = scriptMagic[scr];
  if (!m) continue;
  const e = magicEffects(m);
  if (e.length > 0) objectEffects[obj] = e;
}
const dialogueEffects = {};
for (const [speaker, m] of Object.entries(dialogueMagic)) {
  const e = magicEffects(m);
  if (e.length > 0) dialogueEffects[speaker] = e;
}
const nameCount = new Map();
for (const n of Object.values(npcName)) { const k = n.toLowerCase(); nameCount.set(k, (nameCount.get(k) ?? 0) + 1); }
const npcNames = [...nameCount].filter(([, c]) => c === 1).map(([k]) => k).sort();
// OT3-1063 (release 7, s1335): magic.enchantCaps "<kind>|<model>" -> the largest mEnchant of the
// content items of that kind with that mesh; magic.enchantCapMax kind -> the largest of the kind.
magic.enchantCaps = {};
magic.enchantCapMax = {};
for (const [kind, model, cap] of Object.values(enchantable)) {
  const k = `${kind}|${model}`;
  magic.enchantCaps[k] = Math.max(magic.enchantCaps[k] ?? 0, cap);
  magic.enchantCapMax[kind] = Math.max(magic.enchantCapMax[kind] ?? 0, cap);
}
// Finding 056: [script, actor, 'fight' | 'stopcombat', value] for each calming line of a script a
// dialogue result starts (the last plugin's text of the script wins, as the engine's store).
const dialogueCalms = [];
for (const id of [...dialogueStarted].sort()) {
  const seen = new Set();
  for (const [actor, what, value] of calmLinesOf(scriptText[id] ?? '')) {
    const k = `${actor}\0${what}\0${value}`;
    if (!seen.has(k)) { seen.add(k); dialogueCalms.push([id, actor, what, value]); }
  }
}
for (const k of [...resultCalms].sort()) { const [id, actor, what, value] = k.split('\0'); dialogueCalms.push([id, actor, what, Number(value)]); }
// Finding 621: only the factions where one result gives more than one rank.
const factionSteps = {};
for (const [result, speaker, filter] of rankResults) {
  for (const [f, k] of Object.entries(rankRaisesOf(result, npcFaction[speaker] || filter))) {
    if (k > 1) factionSteps[f] = Math.max(factionSteps[f] ?? 1, k);
  }
}
const doc = existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : {};
const quest = finish(questState, Array.isArray(doc.questItems) ? doc.questItems : []);
// Finding 1389: carrier -> quest item it hands to the player in talk -> the stages those lines write. No stages: a line
// can put it back on them (Sottilde's code book), so a stage says nothing about where it is.
const handsOver = {};
{
  const lines = itemResults.map(([result, speaker]) => handOversOf(result, speaker));
  const back = new Set(lines.flatMap((l) => l.back.map((b) => b.join('\0'))));
  for (const [actor, item, stages] of lines.flatMap((l) => l.over)) {
    if (!quest.questCarriers[actor]?.includes(item)) continue;
    const row = ((handsOver[actor] ??= {})[item] ??= []);
    if (!back.has(`${actor}\0${item}`)) for (const s of stages) if (!row.includes(s)) row.push(s);
  }
}
Object.assign(doc, { items: [...items].sort(), spells, races, birthsigns, classes, factions, factionSteps, effects, objectEffects, dialogueEffects,
  dialogueFights: [...dialogueFights].sort().map((k) => k.split('\0')), dialogueCasts: [...dialogueCasts].sort().map((k) => k.split('\0')), questAttacks: [...questAttacks].sort().map((k) => k.split('\0')), dialogueCalms, constantCures, magickaRaises: raises, itemMax, itemValues, ownKinds,
  questItems: quest.questItems, questCarriers: quest.questCarriers, questContainers: quest.questContainers, itemAsks: quest.itemAsks, handsOver, npcNames,
  rewardArtifacts: quest.rewardArtifacts, respawnQuestActors: quest.respawnQuestActors, killedOnce: quest.killedOnce, keyItems: quest.keyItems, loneItems: quest.loneItems, soldKept: quest.soldKept, magic });
writeFileSync(out, JSON.stringify(doc, null, 1) + '\n');
console.log(`${out}: ${quest.questItems.length} quest items (${quest.derived} from the data), ${Object.keys(quest.questCarriers).length} carriers, ${Object.keys(quest.questContainers).length} containers, ${quest.rewardArtifacts.length} reward artifacts`);
console.log(`${out}: ${doc.items.length} items, ${Object.keys(spells).length} spells, ${Object.keys(factions).length} factions, ${Object.keys(races).length} races, ${Object.keys(classes).length} classes, ` +
  `${Object.keys(effects).length} effect lists, ${Object.keys(objectEffects).length} scripted objects, ${Object.keys(dialogueEffects).length} dialogue speakers, ${dialogueFights.size} dialogue fights, ${dialogueCasts.size} dialogue casts, ${questAttacks.size} quest attacks, ${dialogueCalms.length} dialogue calms, ${constantCures.length} constant cures, ${Object.keys(itemMax).length} item maxima, ${Object.keys(itemValues).length} item values, ${npcNames.length} unique NPC names`);
