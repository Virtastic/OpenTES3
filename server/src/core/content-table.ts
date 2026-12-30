// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Phase 3/4 content classification: the one table that answers "what is this record to
// the rules engine". Three questions, one artifact, because they are all derived from the
// same content files and share a lifecycle:
//
//   questItems    items that must NEVER deplete from a container (per-character journals
//                 mean the second player still has to find the Puzzle Box)
//   uniqueActors  named/one-of-a-kind NPCs — in PUBLIC they respawn and drop NOTHING, so
//                 an infinite-respawn world cannot mint artifacts
//   notableItems  artifact/enchanted tier — never spawns in public; drives roll-on-rare
//
// SHIPPED AS DATA, NOT DERIVED AT BOOT. Parsing Morrowind.esm on every world start would
// cost seconds and require the game data to be present on the server, which is exactly
// what a bring-your-own-data deployment does not guarantee. Instead the table is a JSON
// file an operator can regenerate (tools/gen-content-table) and the built-in defaults
// cover vanilla's well-known cases so a fresh install behaves correctly out of the box.
//
// A missing table does not stop the world: every lookup answers "no", which is precisely vanilla
// behaviour. Rules degrade to permissive, never to broken. OT3-278 (tables): but it is LOUD
// (content_table.missing / sections_missing), and the table set's stamp is checked against the
// world's content list (src/core/tables.ts).

import type { FollowGift } from './handovers';
import type { DeathStages } from './deathscene';
import type { ContentLock } from '../phase/inventory';
import type { CellFacts } from '../phase/facts';
import { layer } from '../phase/layers';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { log } from '../log';
import { buildEffectTables, type EffectTables } from '../phase/effectcheck';
import { remapRefKey } from '../proto/ref';
import { CellWater } from './cellwater';
import { RegionTable } from './regiontable';
import type { MagicCosts } from './recordschema';
import { DoorLinks } from './doorlinks';
import { isWorldSetupScript } from './worldsetup';
import { checkSchema, checkStamp, describeProblem, readStamp, type StampProblem, type TablesStamp } from './tables';
import { parseOrganicLoot, type OrganicLoot } from './organic-loot';

/** OT3-278 (tables): the content-table.json sections this server reads, and what silently
 *  degrades without each one. tools/build-tables.sh generates them; a missing one is logged at
 *  boot (content_table.sections_missing). `check` says whether the doc has it. */
export const CONTENT_TABLE_SECTIONS: readonly { key: string; impact: string; check: (d: Record<string, unknown>) => boolean }[] = [
  { key: 'items', impact: 'the item id check (inventory ids no content defines are kept, not dropped)', check: (d) => Array.isArray(d.items) && d.items.length > 0 },
  { key: 'spells', impact: 'the spell id check and spell magnitude/duration bounds', check: (d) => nonEmpty(d.spells) },
  { key: 'spells.t', impact: 'spell types (which spells a client may drop from its own book: abilities, diseases, curses)',
    check: (d) => nonEmpty(d.spells) && Object.values(d.spells as Record<string, { t?: unknown }>).some((s) => typeof s?.t === 'number') },
  { key: 'races', impact: 'the chargen ceiling (race base attributes and skill bonuses)', check: (d) => nonEmpty(d.races) },
  { key: 'classes', impact: 'the chargen ceiling (class attributes and skills)', check: (d) => nonEmpty(d.classes) },
  // OT3-322 (ot3-cures) and the faction-rank work (ot3-fix-progression) add these generator fields.
  { key: 'effects', impact: 'cure matching (a cure is checked against causes only)', check: (d) => nonEmpty(d.effects) },
  { key: 'itemMax', impact: 'item maxima (condition and charge are checked against a sanity bound only)', check: (d) => nonEmpty(d.itemMax) },
  // OT3-585 (tools/gen-content-table.mjs): item id -> base value.
  { key: 'itemValues', impact: 'the barter bound (the gold a sale to a merchant pays out is not checked against what was sold)', check: (d) => nonEmpty(d.itemValues) },
  // ot3-fix-worldevents: the generator's quest item list (lowercase record ids).
  { key: 'questItems', impact: 'generated quest items (only the built-in vanilla list / the operator file never deplete)', check: (d) => Array.isArray(d.questItems) && d.questItems.length > 0 },
  { key: 'factions', impact: 'faction rank counts (ranks are not bounded by the faction record)', check: (d) => nonEmpty(d.factions) },
  // OT3-581 (tools/gen-content-table.mjs): MGEF base costs + the enchanting GMSTs.
  { key: 'magic', impact: 'the enchanting floor (a custom enchantment\'s cost and its fit in the item\'s capacity are unchecked)',
    check: (d) => nonEmpty((d.magic as { costs?: unknown } | undefined)?.costs) },
];
/** Finding 1870: points of Intelligence, multiples of Intelligence, and whether wearing it is enough. */
export interface MagickaRaise { int: number; mult: number; worn: boolean }
const nonEmpty = (v: unknown): boolean => !!v && typeof v === 'object' && Object.keys(v).length > 0;
/** Sections only the generator writes: in a set's own content-table.json they win over an
 *  operator's <shared>/content-table.json (a hand-kept copy of them goes stale silently). */
// integration (OT3-278): questCarriers/questContainers are derived from the data too (quest-items.mjs).
// questItems is BOTH: the generator derives it and the operator may add to it, so the two lists
// are joined (loadDoc), never one shadowing the other.
const GENERATED_KEYS = new Set(['items', 'spells', 'races', 'classes', 'effects', 'objectEffects', 'dialogueEffects', 'dialogueFights', 'dialogueCasts', 'questAttacks', 'dialogueCalms', 'constantCures', 'magickaRaises', 'itemMax', 'itemValues', 'ownKinds', 'factions', 'factionSteps',
  'questCarriers', 'questContainers', 'itemAsks', 'handsOver', 'npcNames', 'rewardArtifacts', 'respawnQuestActors', 'killedOnce', 'keyItems', 'loneItems', 'soldKept', 'boundQuests', 'handedOut', 'magic']);

interface ContentTableDoc {
  questItems?: string[];
  // OT3-278 (tools/gen-content-table.mjs, quest-items.mjs): actor / container record id -> the
  // quest items it holds (lowercase). Carriers drive the per-character corpse loot.
  questCarriers?: Record<string, string[]>;
  questContainers?: Record<string, string[]>;
  /** Finding 1849: item of a carrier -> [quest, stage, from]: the stages that having it leads to. */
  itemAsks?: Record<string, [string, number, number][]>;
  /** Finding 1389: carrier -> quest item it hands over in talk -> the stages ("quest:index") those lines write. */
  handsOver?: Record<string, Record<string, string[]>>;
  uniqueActors?: string[];
  notableItems?: string[];
  // OT3-450 (tools/gen-content-table.mjs): every NPC display name exactly one NPC record carries
  // (lowercased): the people of the world, whose names a character may not take.
  npcNames?: string[];
  // OT3-445 (quest-items.mjs): quest-reward artifacts, bound at once (binding.ts).
  rewardArtifacts?: string[];
  // OT3-1063 finding 497 (quest-items.mjs): peaceful Respawn-flagged quest speakers placed once.
  respawnQuestActors?: string[];
  killedOnce?: string[]; // finding 942
  /** Finding 783: keys of placed locks that an actor carries: each character lifts their own. */
  keyItems?: string[];
  loneItems?: string[]; // finding 1840
  /** Finding 1163: quest items the game has one or a few of, not bound: a merchant keeps one sold to them. */
  soldKept?: string[];
  /** Finding 3853: a bound item -> the quests it belongs to: free again when all of them are finished. */
  boundQuests?: Record<string, string[]>;
  /** Finding 791: quest items a line or a script hands out, of which there is no other copy -> the quests it belongs to. */
  handedOut?: Record<string, string[]>;
  // Every carryable item record id in the deployment's content (tools/gen-content-table.mjs).
  // Absent = no whitelist: inventory ids are taken as declared, as before.
  items?: string[];
  // OT3-9 (same tool): spell id -> its record's largest magnitude and duration; race base
  // attributes per sex and skill bonuses; class favoured attributes, specialization (0 combat,
  // 1 magic, 2 stealth) and skills. Keys are OpenMW Lua ids. Absent = unchecked, as items.
  spells?: Record<string, { mag: number; dur: number; t?: number; free?: boolean }>; // t: SPDT type (OT3-322; absent in older tables)
  races?: Record<string, { male: Record<string, number>; female: Record<string, number>; skills: Record<string, number>; spells?: string[] }>;
  /** OT3-1090: birthsign id -> its spell ids (BSGN NPCS). */
  birthsigns?: Record<string, string[]>;
  classes?: Record<string, { attributes: string[]; specialization: number; major: string[]; minor: string[] }>;
  // OT3-322 (same tool; absent in older tables): magic effects as [effect index, attribute index
  // or -1] pairs. `effects`: spell, potion, ingredient, enchantment or enchanted-item id, in record
  // order. `objectEffects`: an object whose script casts at (or removes a spell from) the player --
  // keyed by record id, so OT3-949 no longer reads it (the client names the record): the cure check
  // takes an activation's effects from the placed ref's spells (blessing-refs.json) instead.
  // `dialogueEffects`: a speaker's ('*' = any speaker's) dialogue results, the same way -- OT3-951:
  // looked up by the speaker the server knows the player talks to (speaker-refs.json), never `rid`.
  effects?: Record<string, [number, number][]>;
  objectEffects?: Record<string, [number, number][]>;
  dialogueEffects?: Record<string, [number, number][]>;
  // Finding 055 (same tool): the NPC-on-NPC fights the content's dialogue results start, as
  // [speaker ('*' = any speaker), the actor ordered, its target] record ids, lower case
  // ("Therana->StartCombat \"Ra'Zahr\"" in Ra'Zahr's "new clothes": ["ra'zahr", "therana",
  // "ra'zahr"]). Only these may come as a dialogue result's combat order (worldstate.ts).
  dialogueFights?: [string, string, string][];
  // Finding 1375 (same tool): the spells a dialogue result has an actor cast at the player, as
  // [speaker ('*' = any speaker), the caster, the spell] lower case (Mehra Helas's Almalexia's Blessing).
  dialogueCasts?: [string, string, string][];
  // Finding 1379 (same tool): the quest lines that set an actor on the player and cannot be said again, as
  // [speaker ('*' = any speaker), the actor, the quest whose stage bars the line] lower case.
  questAttacks?: [string, string, string, string?][];
  // Finding 056 (same tool): the CALMING lines of the global scripts dialogue results start, as
  // [script, actor, 'fight' | 'stopcombat', value] lower case (PrisonSafe's "ervas aradil"->SetFight
  // 10: ["prisonsafe", "ervas aradil", "fight", 10]). With no class table these come as orders from
  // the talker's client and only these are admitted (worldstate.ts dialogueCalmOf).
  // Finding 620: also a result's own line on an actor other than its speaker, as '@dialogue:<speaker>'.
  dialogueCalms?: [string, string, string, number][];
  // Finding 621 (same tool): faction id -> the most ranks one dialogue result gives in it, where that
  // is more than one. Absent (an older table) = one.
  factionSteps?: Record<string, number>;
  // OT3-946 (same tool; absent in older tables): item ids whose CONSTANT-effect enchantment cures
  // (Restore Attribute, Cure Disease, Remove Curse): a cause while worn. Vanilla has none.
  constantCures?: string[];
  // Finding 1870 (same tool; absent in older tables): potion, spell or enchanted item -> [points of Fortify
  // Intelligence, multiples of Intelligence (Fortify Maximum Magicka), 1 = while worn], at their largest.
  magickaRaises?: Record<string, [number, number, number]>;
  // OT3-322 (M1): item id -> its true maximum condition (h: weapon/armor health, tool uses) and
  // enchantment charge (ch; only for a non-autocalc enchantment).
  itemMax?: Record<string, { h?: number; ch?: number }>;
  // OT3-585: item id -> the record's base value (gold).
  itemValues?: Record<string, number>;
  // OT3-973: item id -> 'Lockpick' | 'Probe' | 'Repair' | 'Light' for the records whose wear is the
  // client's alone (#233 `own`). Absent (an older table) = the client's tag is taken unchecked.
  ownKinds?: Record<string, string>;
  // OT3-278: FACT record id (lowercased) -> how many ranks it has (RNAM count). Absent = unchecked.
  factions?: Record<string, number>;
  // OT3-581: magic effect id (Lua's) -> MGEF base cost, and the enchanting GMSTs.
  magic?: { costs?: Record<string, number>; fEffectCostMult?: number; fEnchantmentConstantDurationMult?: number; fEnchantmentMult?: number;
    enchantCaps?: Record<string, number>; enchantCapMax?: Record<string, number> }; // OT3-1063: by look, recordschema baseEnchantCapacity
  // OT3-164: actor record id -> extra quest ids whose journal entry licenses killing it (an
  // operator override; the game data's own kill stages come from story-kills.json, see
  // StoryKills). A story actor takes no damage from a player unless THAT character's quest
  // calls for the kill. [] = only what the game data says.
  storyActors?: Record<string, string[]>;
  // OT3-179: personal stashes, as "<cellKey>|<refKey>" (e.g. "balmora, south wall cornerclub|c:1234:0").
  // Each character sees only what they put in; the content's own items never appear.
  stashes?: string[];
}

// A client-named key into a table map: own keys only (never "constructor" off the prototype).
function ownOf<T>(m: Record<string, T> | undefined, key: string): T | undefined {
  const k = key.toLowerCase();
  return m && Object.hasOwn(m, k) ? m[k] : undefined;
}

// ESM skill order; a skill's specialization is index / 9 (combat, magic, stealth).
const SKILLS = ['block', 'armorer', 'mediumarmor', 'heavyarmor', 'bluntweapon', 'longblade', 'axe', 'spear', 'athletics',
  'enchant', 'destruction', 'alteration', 'illusion', 'conjuration', 'mysticism', 'restoration', 'alchemy', 'unarmored',
  'security', 'sneak', 'acrobatics', 'lightarmor', 'shortblade', 'marksman', 'mercantile', 'speechcraft', 'handtohand'];
const SPECS = ['combat', 'magic', 'stealth'];

// What chargen alone can make, for the ceiling check: the stat a character may have when
// creation ends. A custom class arrives as its spec (PlayerAppearanceDoc.classSpec).
export interface ChargenPick {
  race: string;
  isMale: boolean;
  class: string;
  classSpec?: { specialization: string; attributes: string[]; majorSkills: string[]; minorSkills: string[] };
  /** OT3-1090: the birthsign record id (The Steed is `charioteer`). */
  birthsign?: string;
}

// OT3-1090: THE BIRTHSIGN'S ABILITIES RAISE BASE ATTRIBUTES. OpenMW applies an ability's effects
// to base values (mwmechanics/activespells.cpp Flag_AffectsBaseValues), so The Steed's Fortify
// Speed 25 is +25 BASE Speed when creation ends. The ceiling left it out ("birthsigns change no
// base stat") and every honest Steed, Lady or Lover was flagged chargen_over (live 2026-12-01:
// speed 85 > 60, 75 > 50). Read from the tables' `birthsigns` (spell lists) and the abilities'
// Fortify Attribute (79) effects; for a table built before those, the retail masters' values.
const ATTR_NAMES = ['strength', 'intelligence', 'willpower', 'agility', 'speed', 'endurance', 'personality', 'luck'];
const FORTIFY_ATTRIBUTE = 79;
const SPELL_ABILITY = 1;
export const DEFAULT_BIRTHSIGN_ATTRS: Record<string, Record<string, number>> = {
  charioteer: { speed: 25 }, "lady's favor": { personality: 25, endurance: 25 }, mooncalf: { agility: 25 },
};

// Vanilla defaults. Deliberately small and high-confidence: these are the records the
// community's own TES3MP fix scripts had to special-case, plus the artifact set whose
// duplication would break any shared economy. An operator's table REPLACES a list it
// declares, so a total conversion is never stuck with Vvardenfell's assumptions.
const DEFAULT_QUEST_ITEMS = [
  'dwemer puzzle box', // Arkngthand — the canonical "it was gone for my friend" break
  'bk_ajira1', 'bk_ajira2', // Ajira's stolen reports (Learwolf's questFixes special case)
  'misc_soulgem_azura', // Azura's Star
  'bk_lastscabbard', 'bk_chroniclesofnchuleft',
  'misc_dwrv_ark_cube00', 'misc_dwrv_ark_gear00',
];
const DEFAULT_UNIQUE_ACTORS = [
  'vivec_god', 'almalexia', 'sotha sil', 'dagoth_ur_1', 'dagoth_ur_2',
  'caius cosades', 'divayth fyr', 'yagrum bagarn', 'mehra milo', 'crassius curio',
  'trebonius artorius', 'hasphat antabolis', 'sharn gra-muzgob', 'nibani maesa',
  'sul-matuul', 'wulf', 'azura', 'gilvas barelo', 'king hlaalu helseth',
];
// The protected set. Which quest stage licenses a kill is not listed here: it is derived from the
// game data at image build (tools/scan-quests.mjs story-kills.json: Dead filters, GetDeadCount
// conditions and OnDeath blocks that set a stage), so a quest that needs one of these dead
// licenses exactly the characters on it.
const DEFAULT_STORY_ACTORS: Record<string, string[]> = Object.fromEntries([
  'fargoth', 'caius cosades', 'hasphat antabolis', 'sharn gra-muzgob', 'nibani maesa',
  'sul-matuul', 'divayth fyr', 'yagrum bagarn', 'mehra milo', 'vivec_god', 'azura', 'wulf',
  'crassius curio', 'king hlaalu helseth', 'gilvas barelo',
].map((id) => [id, []]));

// OT3-445: the RECORD ids (checked against Morrowind/Tribunal/Bloodmoon.esm). Thirteen of the old
// entries were display-name guesses that name no record (goldbrand, umbra_sword,
// mace_molagbal_unique, ebony_mail_unique ...), so those artifacts were never bound at all.
const DEFAULT_NOTABLE_ITEMS = [
  // Artifacts + the daedric quest rewards: one-of-a-kind by design.
  'sunder', 'keening', 'wraithguard', 'ring of azura', 'daedric_crescent_unique',
  'artifact_bittercup_01', 'daedric_helm_clavicusvile', 'ring_khajiit_unique',
  'boots_apostle_unique', 'ebon_plate_cuirass_unique', 'lords_cuirass_unique',
  'spear_mercy_unique', 'staff_hasedoki_unique', 'longsword_umbra_unique', 'katana_goldbrand_unique',
  'mace of molag bal_unique', 'warhammer_crusher_unique', 'dwarven_hammer_volendrung',
  "mehrunes'_razor_unique", 'fork_horripilation_unique', 'ring_mentor_unique',
  'ring_denstagmer_unique', 'ring_phynaster_unique', 'amulet_usheeja',
  'boots of blinding speed[unique]', 'cuirass_savior_unique', 'helm_bearclaw_unique',
  'ebony_shield_auriel', 'ebony_bow_auriel', 'staff_magnus_unique',
  'claymore_chrysamere_unique', 'towershield_eleidon_unique', 'ring_vampiric_unique',
  'dagger_fang_unique', 'bloodworm_helm_unique', 'claymore_iceblade_unique',
  'spell_breaker_unique', 'dragonbone_cuirass_unique',
];
/** Finding 2468: actor -> [the quest item it carries, what is paid with it]. aspect1Script to aspect3Script take the body away 1.5 s after
 *  the player has the key: in the original it comes from that body, and the prize is in the same open window. The server pays the
 *  key at the death. No other body's own script does this (all scripts of the three masters looked through). */
const PAID_WITH: Readonly<Record<string, readonly [key: string, prize: string]>> = {
  bm_hircine_straspect: ['key_hircine3', 'bm_amulstr1'], bm_hircine_spdaspect: ['key_hircine3', 'bm_amulspd1'], bm_hircine_huntaspect: ['key_hircine3', 'bm_hunterspear_unique'],
};
export const PAID_PRIZES: ReadonlySet<string> = new Set(Object.values(PAID_WITH).map(([, prize]) => prize));
// OT3-445 (decision OT3-410): quest-reward artifacts bind to the character at once (no loot
// window: binding.ts). The generator derives the full list from the data (quest-items.mjs
// rewardArtifacts); these Daedric shrine and main-quest rewards are always in it.
export const DEFAULT_REWARD_ARTIFACTS = [
  'katana_goldbrand_unique', 'mace of molag bal_unique', 'helm_bearclaw_unique', "mehrunes'_razor_unique",
  'ebon_plate_cuirass_unique', 'spear_mercy_unique', 'ring_khajiit_unique', 'bm_ring_hircine',
  'hortatorbelt', 'hortatorring', 'hortatorrobe', 'nerevarblade_01_flame', 'moon_and_star',
];

/** OT3-282: the script-class table as the engine takes it (mp.setScriptClasses).
 *  OT3-290: `worldOnActivate` -- the world ids whose script reads OnActivate (the scanner's
 *  analysis.onActivate); present only when there is at least one. */
/** OT3-451: a script's class as the run census files it (ContentTable.censusClassOf). */
export type CensusClass = 'world' | 'client' | 'both' | 'unreferenced' | 'ambient';

export interface ScriptClassLists { world: string[]; client: string[]; both: string[]; worldOnActivate?: string[];
  /** OT3-607: sim peer only (peerOnlyScriptClasses): the scripts whose implicit Enable/Disable the
   *  peer's engine skips (mwmp/puppets.hpp setScriptGatesSelf). They still run there. */
  selfGates?: string[];
  /** OT3-665: sim peer only: "script|target" pairs whose EXPLICIT `"target"->Enable/Disable` the
   *  peer's engine skips (mwmp/puppets.hpp setScriptGatesRef). The script still runs there. */
  refGates?: string[] }

/** OT3-350: with [sharing] scriptClasses off, the table the SIM PEER gets: every script the game
 *  data classes runs everywhere ('both', what an empty table means), except the ids matching
 *  `patterns` (exact, or a prefix with a trailing *), which are 'client': the peer skips them.
 *  World-class ids are never moved (the world's scripts stay the peer's).
 *  OT3-607: `selfToggles` (EffectTables.selfToggles: the scripts the scan found toggling their own
 *  object) become `selfGates`, less the world-class ids (a world script's toggle is the world's;
 *  capture.ts holds it instead of dropping it) and the ids the peer skips anyway. The peer still
 *  runs a self-gating script; only its implicit Enable/Disable does nothing there.
 *  OT3-665: `refToggles` ("script|target", EffectTables.refToggles) become `refGates` by the same
 *  rule: the peer skips that script's explicit toggle of that record.
 *  Undefined when there is no table or neither list has an entry -- the peer then gets no table
 *  at all, exactly as before. */
export function peerOnlyScriptClasses(table: ScriptClassLists | undefined, patterns: readonly string[],
  selfToggles?: ReadonlySet<string>, refToggles?: ReadonlySet<string>, baseSelfDisablers?: ReadonlySet<string>): ScriptClassLists | undefined {
  if (!table || (patterns.length === 0 && !selfToggles?.size && !refToggles?.size)) return undefined;
  const pats = patterns.map((p) => p.toLowerCase());
  const hit = (id: string) => pats.some((p) => (p.endsWith('*') ? id.startsWith(p.slice(0, -1)) : id === p));
  const client: string[] = [];
  const both: string[] = [...table.world];
  const selfGates: string[] = [];
  for (const id of [...table.client, ...table.both]) {
    const lc = id.toLowerCase();
    if (hit(lc)) client.push(id);
    else {
      both.push(id);
      // OT3-794: a script whose implicit Disable runs on a fresh journal is not a gate: that Disable
      // is the world's base state of its object (skaalwere1-6Script: the seven Skaal werewolves,
      // six of them Fight 90, stood armed on the peer from boot and killed players who held no
      // fact on them, s723). A copy a character's phase keeps (a phase tag) is still left alone.
      if (selfToggles?.has(lc) && !baseSelfDisablers?.has(lc)) selfGates.push(id);
    }
  }
  // OT3-665: a pair's script by the same rule as selfGates: never world-class (a world script's
  // toggle is the world's) and never one the peer skips whole.
  // OT3-741: nor one of the world's new-game scripts (core/worldsetup.ts: Startup,
  // MarkTRStartScript, BMStartUpScript). The peer runs those for nobody and their toggles are the
  // shared world's defaults (OT3-543); gated, BMStartUpScript's "< 85" disables never happened on
  // the peer, so Hircine's three aspects (fight 100) stood enabled in the Huntsman's Hall for
  // everyone and killed the players waiting for Hircine's question (s726: both respawned at the
  // harness point in -2,-9, BM_WildHunt still 82).
  const runs = new Set(both.slice(table.world.length).map((id) => id.toLowerCase()));
  const refGates = [...refToggles ?? []].filter((k) => {
    const script = k.slice(0, k.indexOf('|'));
    return runs.has(script) && !isWorldSetupScript(script);
  }).sort();
  if (client.length === 0 && selfGates.length === 0 && refGates.length === 0) return undefined;
  return { world: [], client, both, ...(selfGates.length > 0 ? { selfGates } : {}), ...(refGates.length > 0 ? { refGates } : {}) };
}

/** OT3-153: with the class table off, the client-class ids matching `patterns` (a trailing * matches
 *  a prefix): scripts whose locals a client keeps filed on its character while it stands near the
 *  object, not only inside a conversation (scripts/mp/quests.lua armOwnCellWatches). */
export function ownLocalScriptIds(table: ScriptClassLists | undefined, patterns: readonly string[]): string[] {
  if (!table || patterns.length === 0) return [];
  const pats = patterns.map((p) => p.toLowerCase());
  const hit = (id: string) => pats.some((p) => (p.endsWith('*') ? id.startsWith(p.slice(0, -1)) : id === p));
  return table.client.filter((id) => hit(id.toLowerCase()));
}

/** Scripts no rule of the scanner names that must not forget either.
 *  Finding 1457: Taren Andoren (MS_Adulterer) hides while his memory is empty and shows himself at stage 10 only: a login
 *  during his walk, at stage 20, hid him for good.
 *  Finding 1458: Hircine in the Huntsman's Hall begins at BM_WildHunt 82 only, and writes 85 before he asks his question.
 *  Finding 1459: the trackers' marker (BM_BearHunt2) sets trackercount to 3 once, at the start of the hunt.
 *  Finding 2126: the marker that leads the Ristaag (BM_BearHunt1) goes from one scene to the next by its `state` alone. */
const FORGETFUL: ReadonlySet<string> = new Set(['tarenscript', 'hircine2script', 'weretrackerscript', 'trackerscript']);
/** What the page has to know before such a script's first frame, where the scanner does not say. */
const BEFORE_FIRST_FRAME: Readonly<Record<string, readonly string[]>> = {
  trackerscript: ['state', 'moving', 'sattirdone', 'greriddone', 'rolfdone', 'statereset', 'movingreset', 'paused', 'wolfcount'] };

const MOVE_OPS = new Set(['positioncell', 'position', 'setpos', 'setatstart', 'moveworld']);

/** OT3-716: a guild member stash: the owning faction (lower-case id) and the rank a member needs,
 *  0-based as in the content files (INDX: 0 = the faction's first rank). */
export interface GuildStash { faction: string; rank: number }

/** OT3-716: may a character with these faction standings store things in this guild stash? A
 *  member at the content rank or above who is not expelled. The stored rank is the engine's
 *  (1 = joined, the first rank), so content rank R needs a stored rank of R + 1, the same rule the
 *  engine applies to a faction-owned item. */
export function guildStashMember(g: GuildStash | undefined,
  factions: Readonly<Record<string, { rank: number; expelled?: boolean }>> | undefined): boolean {
  if (!g) return true;
  const hit = factions && Object.entries(factions).find(([k]) => k.toLowerCase() === g.faction)?.[1];
  return !!hit && !hit.expelled && hit.rank >= g.rank + 1;
}

/** When a click on a loose thing picks it up (tools/scan-quests.mjs CLICK_RULES); neither field = never. */
export interface KeptClick { from?: { quest: string; stage: number; took: number }; asks?: { quest: string; stage: number } }

/** actor -> [quest, from, to], lower case, as story-talk.json and story-parts.json have them. */
function storyRows(table: Record<string, unknown>): Map<string, [string, number, number][]> {
  const out = new Map<string, [string, number, number][]>();
  for (const [actor, rows] of Object.entries(table ?? {})) {
    if (!Array.isArray(rows)) continue;
    const good = rows.filter((r): r is [string, number, number] => Array.isArray(r) && typeof r[0] === 'string' && typeof r[1] === 'number' && typeof r[2] === 'number')
      .map(([q, lo, hi]): [string, number, number] => [q.toLowerCase(), lo, hi]);
    if (good.length > 0) out.set(actor.toLowerCase(), good);
  }
  return out;
}

export class ContentTable {
  readonly questItems: ReadonlySet<string>;
  readonly uniqueActors: ReadonlySet<string>;
  readonly notableItems: ReadonlySet<string>;
  /** OT3-450: unique NPC names (lowercased); empty without a generated table. */
  readonly npcNames: ReadonlySet<string>;
  readonly rewardArtifacts: ReadonlySet<string>;
  readonly items: ReadonlySet<string> | undefined;
  readonly storyActors: ReadonlyMap<string, string[]>;
  /** Finding 497: story actors that respawn: their death in a character's own world passes (phase/respawndead.ts). */
  readonly respawnQuestActors: ReadonlySet<string>;
  /** Finding 942: actors something asks exactly one death of, and that can die once only. */
  readonly killedOnce: ReadonlySet<string>;
  readonly keyItems: ReadonlySet<string>;
  /** Finding 1840: what an actor carries and there is one of in the world. */
  readonly loneItems: ReadonlySet<string>;
  readonly soldKept: ReadonlySet<string>;
  readonly boundQuests: ReadonlyMap<string, readonly string[]>;
  readonly handedOut: ReadonlyMap<string, readonly string[]>;
  // OT3-164: actor -> the stages reached through its death (story-kills.json, lowercased).
  private storyKills = new Map<string, { quest: string; index: number; from?: number; asks?: number; n?: number; fails?: true; harm?: true; mute?: number[]; place?: string; by?: string }[]>();
  // Finding 500: actors whose kill only an item of a script asks for (story-kills.json rows with `reward`).
  private rewardKills: ReadonlySet<string> = new Set();
  readonly stashes: ReadonlySet<string>;
  /** OT3-282: where each MWScript runs (script-classes.json `run`), lowercased ids; undefined = no table. */
  scriptClasses: ScriptClassLists | undefined = undefined;
  /** OT3-681: the scripts attached to an object (script-classes.json attachedTo), lowercased. */
  localScripts: ReadonlySet<string> = new Set();
  /** OT3-900: local script id -> the record ids it is attached to (script-classes.json attachedTo),
   *  lowercased: ashvampire -> the seven ash vampires. Empty with no table. */
  scriptCarriers: ReadonlyMap<string, ReadonlySet<string>> = new Map();
  isLocalScript(id: string): boolean { return this.localScripts.has(id.toLowerCase()); }
  /** OT3-278 (wire F2): scripts whose analysis.refWrites include a teleporting op (PositionCell,
   *  Position, SetPos, SetAtStart, MoveWorld), lowercased; undefined = no table. */
  moveScripts: ReadonlySet<string> | undefined = undefined;
  /** Finding 635: client-run scripts that roll a global and place somebody by it (analysis.rolledPlace:
   *  ColonyReportTimer), lowercased. Each character's roll is their own; a party never shares it. */
  rolledPlaceScripts: ReadonlySet<string> = new Set();
  /** OT3-284: the GLOBs a client-class (quest) script reads or writes (script-classes.json
   *  analysis.globalsRead/globalsWritten of `run: client` rows), lowercased; undefined = no table.
   *  These are character story state: the peer is never seeded with them (quests.ts). */
  storyGlobals: ReadonlySet<string> | undefined = undefined;
  /** Finding 2626 (OT3-3555): the GLOBs a world-run script writes and no script of another class reads or writes, lowercased (the
   *  Ghostgate's gg_gate1_state: "the gate is moving"). Such a script's memory while it runs, the simulator's alone. A count of
   *  deaths (onDeath) is to last and is none of these. undefined = no table. */
  worldRunGlobals: ReadonlySet<string> | undefined = undefined;
  /** And the scripts that write one, lowercased: their own locals are the rest of the same memory (quests.ts memberVar). */
  worldRunScripts: ReadonlySet<string> = new Set();
  /** OT3-670: actor record id -> the story globals a client-run local script attached to it reads
   *  or writes (heart_akulakhan -> heartdestroyed), lowercased. The peer's copy of that script
   *  runs for whoever fights the actor, so its copy of these globals is then theirs (quests.ts). */
  actorStoryGlobals = new Map<string, Set<string>>();
  /** OT3-902: client-run script id -> the story globals it reads or writes (as actorStoryGlobals,
   *  by script), lowercased; empty with no table. */
  scriptStoryGlobals = new Map<string, Set<string>>();
  /** Finding 698: client-run script -> the quests whose stage it asks for (GetJournalIndex), lower case. */
  scriptJournalRead = new Map<string, Set<string>>();
  /** Finding 1418: the scripts that set somebody on the player only because the player struck (scan-quests.mjs answersBlow). */
  answersBlow = new Set<string>();
  /** Finding 189: client-run scripts whose analysis.refWrites include startcombat, lowercased
   *  (vivecArenaScript, artoriaScript). Their Fight raise on a shared actor is carried by the
   *  StartCombat's per-player fork instead. Empty with no table. */
  combatScripts: ReadonlySet<string> = new Set();
  /** Finding 1281: client-run scripts that readmit to a faction with nobody talking (PCClearExpelled:
   *  expelledMG, on a ring in each hall of the Mages Guild), lowercased. */
  forgivingScripts: ReadonlySet<string> = new Set();
  /** OT3-292: actor record id -> the globals an OnDeath-reading local script attached to it
   *  writes (script-classes.json analysis.onDeath / globalsWritten / attachedTo). */
  onDeathGlobals = new Map<string, Set<string>>();
  /** Finding 1554: the globals that some script without an OnDeath writes too (`huntercount`: the one that places the hunters). */
  private otherGlobals = new Set<string>();
  /** OT3-319: actor record id -> what else an OnDeath script attached to it does to the player:
   *  item (AddItem with a player ref), faction (PCRaiseRank / PCExpell / ModPCFacRep ...), topic
   *  (AddTopic; only from a table that records analysis.addsTopic). */
  onDeathKinds = new Map<string, Set<OnDeathKind>>();
  /** OT3-616: actor record id -> the spells an OnDeath script attached to it adds to the player
   *  (analysis.playerSpells: Dagoth Gares -> corprus, the Skaal werewolf -> werewolf blood),
   *  lowercased; 'any' from a table built before the scanner listed them (AddSpell + a player
   *  ref somewhere in the script: which spell is not known). */
  onDeathSpells = new Map<string, Set<string> | 'any'>();
  /** Finding 691: the actors whose own OnDeath script IS what a character fights them for, though no
   *  quest stage names them: a client-class script that writes a story global (the Grahl of Castle
   *  Karstaag: trollsdead) or gives to / moves the player (Lord Dregas Volar: the Crescent and the
   *  only way out of his room); or the actors an object's OnActivate script counts (finding 694: the
   *  Imperfect's door). Their shared death is a story death (server.ts storyRelevant). */
  private deathStory = new Set<string>();
  /** The first of these alone: whose own death script does it (finding 1554). */
  private ownDeathStory = new Set<string>();
  /** Finding 638: the actors a character's quest script sets on each other (analysis.fights of the
   *  client-run scripts, and what those scripts hang on). */
  private scriptFighters = new Set<string>();
  /** OT3-265: lowercased cellKey -> the refKeys some quest can change (phase-refs.json). Empty =
   *  no table = no ref is phase-relevant, and every object event takes today's shared path. */
  private phaseRefs = new Map<string, Set<string>>();
  private readonly doc: ContentTableDoc;

  private constructor(doc: ContentTableDoc) {
    this.doc = doc;
    const lower = (xs: string[]) => new Set(xs.map((s) => s.toLowerCase()));
    this.questItems = lower(doc.questItems ?? DEFAULT_QUEST_ITEMS);
    this.uniqueActors = lower(doc.uniqueActors ?? DEFAULT_UNIQUE_ACTORS);
    this.notableItems = lower(doc.notableItems ?? DEFAULT_NOTABLE_ITEMS);
    this.npcNames = lower(Array.isArray(doc.npcNames) ? doc.npcNames.filter((x): x is string => typeof x === 'string') : []);
    // Joined with the defaults: the derivation needs an enchantment record, and Hircine's Ring has none.
    this.rewardArtifacts = lower([...DEFAULT_REWARD_ARTIFACTS, ...(doc.rewardArtifacts ?? [])]);
    this.items = doc.items ? lower(doc.items) : undefined;
    this.stashes = lower(doc.stashes ?? []);
    this.killedOnce = lower(Array.isArray(doc.killedOnce) ? doc.killedOnce : []);
    this.respawnQuestActors = lower(Array.isArray(doc.respawnQuestActors) ? doc.respawnQuestActors : []);
    this.keyItems = lower(Array.isArray(doc.keyItems) ? doc.keyItems : []);
    this.loneItems = lower(Array.isArray(doc.loneItems) ? doc.loneItems : []);
    this.soldKept = lower(Array.isArray(doc.soldKept) ? doc.soldKept : []);
    this.boundQuests = new Map(Object.entries(nonEmpty(doc.boundQuests) ? doc.boundQuests! : {}).map(([id, q]) => [id.toLowerCase(), Array.isArray(q) ? q.map((s) => String(s).toLowerCase()) : []]));
    this.handedOut = new Map(Object.entries(nonEmpty(doc.handedOut) ? doc.handedOut! : {}).map(([id, q]) => [id.toLowerCase(), Array.isArray(q) ? q.map((s) => String(s).toLowerCase()) : []]));
    // Finding 497: the peer forks a blow on a story actor whatever its Respawn flag says.
    this.storyActors = new Map([...[...this.respawnQuestActors].map((id): [string, string[]] => [id, []]),
      ...Object.entries(doc.storyActors ?? DEFAULT_STORY_ACTORS)
        .map(([id, qs]): [string, string[]] => [id.toLowerCase(), qs.map((q) => q.toLowerCase())])]);
  }

  /** OT3-451 (mwscript #13, the OT3-440 census): what the scanner says about a script the sim
   *  peer ran: world | client | unreferenced (both: nothing the scanner sees runs it) | ambient |
   *  both (an override); undefined = the table does not name it. Independent of [sharing]
   *  scriptClasses: the census is taken with the switch off. */
  censusClassOf(id: string): CensusClass | undefined {
    return this.censusClasses.get(id.toLowerCase());
  }
  private censusClasses = new Map<string, CensusClass>();
  /** OT3-797 (s719): client-class scripts the scanner classes for reading or writing a story global
   *  (`why` names story-global): their outcome is one character's (MournWeather, ...). */
  storyGlobalScript(id: string): boolean { return this.storyGlobalScripts.has(id.toLowerCase()); }
  private storyGlobalScripts = new Set<string>();
  /** OT3-1063 finding 727: world-class scripts whose locals nobody's word can set (`why` names self-kept: Mehra
   *  Milo's `travelDone`): what the peer notes in them is the world's, never one character's. */
  selfKeptScript(id: string): boolean { return this.selfKeptScripts.has(id.toLowerCase()); }
  private selfKeptScripts = new Set<string>();
  /** ...and who carries one (record id): the shared one walks, for a private copy's locals are told to nobody. */
  selfKeptActor(id: string | undefined): boolean { return id !== undefined && this.selfKeptActors.has(id.toLowerCase()); }
  private selfKeptActors = new Set<string>();

  /** OT3-777: the world-only day counters the scanner marks `day-counter` (WaitOneDay, NarisaAdus,
   *  BolsIndalen, BrynjolfrScript), lowercased, whatever personalDayCounters says. */
  dayCounterScripts: ReadonlySet<string> = new Set();
  /** Finding 1280: client-class scripts on an object that read the calendar's Day, lowercased. Each notes the day it last
   *  saw the player (the ring of the Mages Guild's expulsions, Ahnassi, Nibani Maesa, Caius, the innkeepers): with the
   *  class table off they are filed per character too, or the count starts again at every login. */
  dayKeeperScripts: ReadonlySet<string> = new Set();
  /** Finding 1391: client-class scripts on an object that hide it once (887: Hircine at the Wild Hunt, the statues of his maze)
   *  or would hand something over again (1390: Maryn's chest), if they forgot that they did. Lowercased. */
  private onceScripts: ReadonlySet<string> = new Set();
  /** Finding 1391: every script a page files by itself although the class table is off: those that note the day, `onceScripts`,
   *  and the script of an object whose local a stage hands on to a friend (787, 1270: the server waits for its report). */
  scriptsToKeep(): string[] {
    const credited = [...(this.effectTables?.stageLocals?.values() ?? [])].flat()
      .map((x) => this.clientLocalScripts.get(x.slice(x.indexOf('@') + 1))).filter((x): x is string => x !== undefined);
    return [...new Set([...this.dayKeeperScripts, ...this.onceScripts, ...credited])];
  }
  /** OT3-777: [sharing] personalDayCounters, read at the next setScriptClasses (load sets it first). */
  personalDayCounters = false;

  /** OT3-282: reduce the scanner's script-classes.json (id -> {run, ...}) to the three id lists.
   *  OT3-777: with personalDayCounters a `day-counter` world script is taken as client class
   *  (lists and census): each character's client runs it on that character's own calendar, so a
   *  personal rest advances that character's "come back tomorrow" count, and its locals are filed
   *  on the character (the client-class watch; with the class table off, ownLocalScripts). */
  setScriptClasses(table: Record<string, { run?: unknown; why?: unknown; attachedTo?: unknown; analysis?: { onActivate?: unknown; onDeath?: unknown; deadCounts?: unknown; journalRead?: unknown; hidesOnce?: unknown; globalsRead?: unknown; globalsWritten?: unknown; readsPlayer?: unknown; refWrites?: unknown; addsTopic?: unknown; playerSpells?: unknown } }>): void {
    const out: ScriptClassLists = { world: [], client: [], both: [] };
    this.onDeathGlobals = new Map();
    this.otherGlobals = new Set();
    this.onDeathKinds = new Map();
    this.onDeathSpells = new Map();
    this.deathStory = new Set();
    this.ownDeathStory = new Set();
    this.scriptFighters = new Set();
    const onActivate: string[] = [];
    const story = new Set<string>();
    const worldWritten = new Set<string>();
    const worldRun = new Set<string>(), usedElsewhere = new Set<string>(), writersOf = new Map<string, string[]>(); // finding 2626
    const moves = new Set<string>();
    const census = new Map<string, CensusClass>();
    const actorGlobals = new Map<string, Set<string>>();
    const scriptGlobals = new Map<string, Set<string>>();
    const combats = new Set<string>(); // finding 189
    const rolledPlaces = new Set<string>(); // finding 635
    const local = new Set<string>();
    const carriers = new Map<string, Set<string>>();
    const storyScripts = new Set<string>();
    const selfKept = new Set<string>(), selfKeptBy = new Set<string>();
    const dayCounters = new Set<string>();
    const dayKeepers = new Set<string>(); // finding 1280
    const onces = new Set<string>(); // finding 1391
    this.onceHidden = new Map();
    this.ways = new Map();
    this.wakers = new Map();
    this.rawMovedAway = new Map();
    this.fromZero = new Map();
    const forgiving = new Set<string>(); // finding 1281
    this.talkGated = new Set();
    for (const [id, row] of Object.entries(table)) {
      const gates = (row?.analysis as { readsPlayer?: unknown } | undefined)?.readsPlayer;
      if (row?.run === 'client' && Array.isArray(gates) && gates.includes('talk-gate') && Array.isArray(row.attachedTo)) {
        for (const a of row.attachedTo) if (typeof a === 'string') this.talkGated.add(a.toLowerCase());
      }
      const once = row?.run === 'client' ? row.analysis?.hidesOnce : undefined;
      if (once && typeof once === 'object') this.onceHidden.set(id.toLowerCase(), new Map(Object.entries(once).map(([k, v]) => [k.toLowerCase(), Number(v)])));
      const wakes = row?.run === 'client' ? (row.analysis as { wakesOnShow?: unknown } | undefined)?.wakesOnShow : undefined; // finding 1410
      if (wakes && typeof wakes === 'object') this.wakers.set(id.toLowerCase(), Object.keys(wakes).map((k) => k.toLowerCase()));
      const away = row?.run === 'client' ? (row.analysis as { movesAway?: { local?: unknown; value?: unknown; refs?: unknown } } | undefined)?.movesAway : undefined; // finding 2761
      if (away && typeof away.local === 'string' && typeof away.value === 'number' && away.refs && typeof away.refs === 'object') {
        this.rawMovedAway.set(id.toLowerCase(), { local: away.local.toLowerCase(), value: away.value, refs: away.refs as Record<string, Record<string, MovedAwayAt>> });
      }
      const way = (row?.analysis as { wayOpened?: { shown?: unknown; gone?: unknown } } | undefined)?.wayOpened; // finding 886
      if (way && Array.isArray(way.shown) && Array.isArray(way.gone) && way.gone.length > 0) this.ways.set(id.toLowerCase(), { shown: way.shown.map(String), gone: way.gone.map(String) });
      const dayCounter = row?.run === 'world' && Array.isArray(row?.why) && row.why.includes('day-counter');
      if (dayCounter) dayCounters.add(id.toLowerCase());
      if (row?.run === 'client' && Array.isArray(row?.why) && row.why.includes('story-global')) storyScripts.add(id.toLowerCase());
      if (row?.run === 'world' && Array.isArray(row?.why) && row.why.includes('self-kept')) { // finding 727
        selfKept.add(id.toLowerCase());
        for (const a of Array.isArray(row.attachedTo) ? row.attachedTo : []) if (typeof a === 'string') selfKeptBy.add(a.toLowerCase());
      }
      // OT3-681: a LOCAL script (attached to an object): it runs wherever that object's cell is loaded.
      if (Array.isArray(row?.attachedTo) && row.attachedTo.some((a) => typeof a === 'string')) {
        local.add(id.toLowerCase());
        if (row.run === 'client' && Array.isArray(row.analysis?.globalsRead) && row.analysis.globalsRead.includes('day')) dayKeepers.add(id.toLowerCase());
        if (row.run === 'client' && (row.analysis?.hidesOnce || wakes || away || (row.analysis as { locksAgain?: unknown } | undefined)?.locksAgain === true || Array.isArray((row.analysis as { givesAgain?: unknown } | undefined)?.givesAgain) || FORGETFUL.has(id.toLowerCase()))) onces.add(id.toLowerCase());
        carriers.set(id.toLowerCase(), new Set(row.attachedTo.filter((a): a is string => typeof a === 'string').map((a) => a.toLowerCase()))); // OT3-900
      }
      const run = dayCounter && this.personalDayCounters ? 'client' : row?.run;
      // OT3-451 (#13): the census class of a peer run; `why` leads with the classifier's reason.
      const why0 = Array.isArray(row?.why) ? row.why[0] : undefined;
      if (run === 'world' || run === 'client') census.set(id.toLowerCase(), run);
      else if (run === 'both') census.set(id.toLowerCase(), why0 === 'unreferenced' || why0 === 'ambient' ? why0 : 'both');
      const analysed = row?.analysis as { actsFromZero?: unknown; heardFromZero?: unknown } | undefined;
      const zero = analysed?.actsFromZero ?? analysed?.heardFromZero ?? BEFORE_FIRST_FRAME[id.toLowerCase()];
      if (run === 'client' && Array.isArray(zero)) this.fromZero.set(id.toLowerCase(), new Set(zero.filter((x): x is string => typeof x === 'string').map((x) => x.toLowerCase())));
      const rw = row?.analysis?.refWrites;
      if (Array.isArray(rw) && rw.some((w) => typeof w === 'string' && MOVE_OPS.has(w.toLowerCase()))) moves.add(id.toLowerCase());
      if (run === 'world' || run === 'client' || run === 'both') out[run].push(id.toLowerCase());
      if (run === 'client' && (row?.analysis as { rolledPlace?: unknown } | undefined)?.rolledPlace === true) rolledPlaces.add(id.toLowerCase());
      const fights = (row?.analysis as { fights?: unknown } | undefined)?.fights;
      if (run === 'client' && Array.isArray(fights)) for (const a of [...fights, ...(Array.isArray(row?.attachedTo) ? row.attachedTo : [])]) {
        if (typeof a === 'string') this.scriptFighters.add(a.toLowerCase());
      }
      if (run === 'client' && Array.isArray(rw) && rw.some((w) => typeof w === 'string' && w.toLowerCase() === 'startcombat')) combats.add(id.toLowerCase());
      if (run === 'client' && Array.isArray(rw) && rw.some((w) => typeof w === 'string' && w.toLowerCase() === 'pcclearexpelled')) forgiving.add(id.toLowerCase());
      if (run === 'client') {
        const mine: string[] = [];
        for (const list of [row?.analysis?.globalsRead, row?.analysis?.globalsWritten]) {
          if (Array.isArray(list)) for (const g of list) if (typeof g === 'string') { story.add(g.toLowerCase()); mine.push(g.toLowerCase()); }
        }
        if (mine.length > 0) scriptGlobals.set(id.toLowerCase(), new Set(mine)); // OT3-902
        // OT3-670: by the object the script is attached to.
        if (mine.length > 0 && Array.isArray(row?.attachedTo)) for (const a of row.attachedTo) {
          if (typeof a !== 'string') continue;
          const set = actorGlobals.get(a.toLowerCase()) ?? new Set<string>();
          for (const g of mine) set.add(g);
          actorGlobals.set(a.toLowerCase(), set);
        }
      }
      if (row?.analysis?.onDeath !== true && Array.isArray(row?.analysis?.globalsWritten)) {
        for (const g of row.analysis.globalsWritten) if (typeof g === 'string') this.otherGlobals.add(g.toLowerCase());
      }
      for (const list of [row?.analysis?.globalsRead, row?.analysis?.globalsWritten]) { // finding 2626
        if (Array.isArray(list)) for (const g of list) if (typeof g === 'string') {
          if (run !== 'world' || row?.analysis?.onDeath === true) usedElsewhere.add(g.toLowerCase());
          else if (list === row?.analysis?.globalsWritten) {
            worldRun.add(g.toLowerCase());
            writersOf.set(g.toLowerCase(), [...(writersOf.get(g.toLowerCase()) ?? []), id.toLowerCase()]);
          }
        }
      }
      // A global a world-run script writes is the world's, whoever reads it: it stays shared.
      // Finding 3858: BUT NOT FOR A SCRIPT THAT NOTHING RUNS. The game's files hold weretracker2Script, a leftover twin of the trackers' own:
      // for its sake `trackercount` was the world's, so no tracker was a counted one, and a hunt cut by a closed page never ended.
      if ((run === 'world' || run === 'both') && why0 !== 'unreferenced' && Array.isArray(row?.analysis?.globalsWritten)) {
        for (const g of row.analysis.globalsWritten) if (typeof g === 'string') worldWritten.add(g.toLowerCase());
      }
      if (run === 'world' && row?.analysis?.onActivate === true) onActivate.push(id.toLowerCase());
      if (row?.analysis?.onDeath === true && Array.isArray(row.attachedTo) && Array.isArray(row.analysis.globalsWritten)) {
        for (const a of row.attachedTo) {
          if (typeof a !== 'string') continue;
          const set = this.onDeathGlobals.get(a.toLowerCase()) ?? new Set<string>();
          for (const g of row.analysis.globalsWritten) if (typeof g === 'string') set.add(g.toLowerCase());
          if (set.size > 0) this.onDeathGlobals.set(a.toLowerCase(), set);
        }
      }
      // Finding 694: an object that answers its user by a kill (the Imperfect's door, the Koal Cave
      // shrine): that death has to be there for every character to earn.
      if (row?.analysis?.onActivate === true && Array.isArray(row.attachedTo) && row.attachedTo.length > 0 && Array.isArray(row.analysis.deadCounts)) {
        for (const a of row.analysis.deadCounts) if (typeof a === 'string') this.deathStory.add(a.toLowerCase());
      }
      if (run === 'client' && row?.analysis?.onDeath === true && Array.isArray(row.attachedTo) && deathIsStory(row.analysis)) {
        for (const a of row.attachedTo) if (typeof a === 'string') { this.deathStory.add(a.toLowerCase()); this.ownDeathStory.add(a.toLowerCase()); }
      }
      if (row?.analysis?.onDeath === true && Array.isArray(row.attachedTo)) {
        const kinds = onDeathKindsOf(row.analysis);
        if (kinds.size > 0) for (const a of row.attachedTo) {
          if (typeof a !== 'string') continue;
          const set = this.onDeathKinds.get(a.toLowerCase()) ?? new Set<OnDeathKind>();
          for (const k of kinds) set.add(k);
          this.onDeathKinds.set(a.toLowerCase(), set);
        }
        // OT3-616: the spells it gives the player, by id; an older table only says that it gives one.
        const an = row.analysis;
        const listed = Array.isArray(an.playerSpells) ? an.playerSpells.filter((x): x is string => typeof x === 'string') : undefined;
        const coarse = listed === undefined && Array.isArray(an.refWrites) && an.refWrites.includes('addspell')
          && Array.isArray(an.readsPlayer) && an.readsPlayer.includes('player-ref');
        if (coarse || (listed && listed.length > 0)) for (const a of row.attachedTo) {
          if (typeof a !== 'string') continue;
          const have = this.onDeathSpells.get(a.toLowerCase());
          if (coarse || have === 'any') { this.onDeathSpells.set(a.toLowerCase(), 'any'); continue; }
          const set = have ?? new Set<string>();
          for (const s of listed!) set.add(s.toLowerCase());
          this.onDeathSpells.set(a.toLowerCase(), set);
        }
      }
    }
    if (onActivate.length > 0) out.worldOnActivate = onActivate;
    this.censusClasses = census;
    this.dayCounterScripts = dayCounters;
    this.dayKeeperScripts = dayKeepers;
    this.onceScripts = onces;
    this.storyGlobalScripts = storyScripts;
    this.selfKeptScripts = selfKept;
    this.selfKeptActors = selfKeptBy;
    this.scriptClasses = out.world.length + out.client.length + out.both.length > 0 ? out : undefined;
    this.placeMovedAway(); // finding 2761
    this.moveScripts = this.scriptClasses ? moves : undefined;
    this.combatScripts = this.scriptClasses ? combats : new Set();
    this.forgivingScripts = forgiving;
    this.rolledPlaceScripts = this.scriptClasses ? rolledPlaces : new Set();
    this.localScripts = local;
    this.scriptCarriers = carriers;
    for (const g of worldWritten) story.delete(g);
    this.storyGlobals = this.scriptClasses ? story : undefined;
    for (const g of usedElsewhere) worldRun.delete(g);
    this.worldRunGlobals = this.scriptClasses ? worldRun : undefined;
    this.worldRunScripts = new Set([...(this.worldRunGlobals ?? [])].flatMap((g) => writersOf.get(g) ?? []));
    this.actorStoryGlobals = new Map();
    if (this.scriptClasses) for (const [a, set] of actorGlobals) {
      for (const g of worldWritten) set.delete(g);
      if (set.size > 0) this.actorStoryGlobals.set(a, set);
    }
    this.scriptStoryGlobals = new Map();
    if (this.scriptClasses) for (const [id, set] of scriptGlobals) {
      for (const g of worldWritten) set.delete(g);
      if (set.size > 0) this.scriptStoryGlobals.set(id, set);
    }
    this.answersBlow = new Set(Object.entries(table).filter(([, row]) => (row?.analysis as { answersBlow?: unknown } | undefined)?.answersBlow === true).map(([id]) => id.toLowerCase()));
    this.scriptJournalRead = new Map();
    if (this.scriptClasses) for (const [id, row] of Object.entries(table)) {
      const quests = row?.run === 'client' && Array.isArray(row.analysis?.journalRead) ? row.analysis.journalRead.filter((q): q is string => typeof q === 'string') : [];
      if (quests.length > 0) this.scriptJournalRead.set(id.toLowerCase(), new Set(quests.map((q) => q.toLowerCase())));
    }
  }

  /** OT3-265: phase-refs.json (cellKey -> refKey -> {id, ops, stages, home?}). Only the keys
   *  matter here; the record id of each ref is kept for the S7 effect check. */
  setPhaseRefs(table: Record<string, Record<string, { id?: unknown; stages?: unknown }>>): void {
    this.rawPhaseRefs = table;
    table = remapTableKeys(table, this.scanIdxMap);
    this.phaseRefTable = table;
    this.phaseRefs = new Map();
    this.phaseRefIds = new Map();
    this.speakers = undefined;
    this.phaseRefStages = new Map();
    this.phaseRefCells = new Map();
    this.phaseRefsById = new Map();
    this.phaseEnableRefs = new Map();
    this.phaseRiseRefs = new Set();
    this.phaseRefMovedIn = new Set();
    this.phaseRefPlacedIn = new Map();
    for (const [cell, refs] of Object.entries(table)) {
      if (!refs || typeof refs !== 'object') continue;
      const lc = cell.toLowerCase();
      this.phaseRefs.set(lc, new Set(Object.keys(refs)));
      for (const [r, row] of Object.entries(refs)) {
        // OT3-723: a ref some script Enables (the client's engine must hold the character's view of it).
        const ops = (row as { ops?: unknown })?.ops;
        if (Array.isArray(ops) && ops.includes('resurrect')) this.phaseRiseRefs.add(`${lc}|${r}`); // finding 630
        if (Array.isArray(ops) && ops.includes('enable')) {
          let set = this.phaseEnableRefs.get(cell);
          if (!set) this.phaseEnableRefs.set(cell, (set = new Set()));
          set.add(r);
        }
        if (typeof (row as { home?: unknown })?.home === 'string') this.phaseRefMovedIn.add(`${lc}|${r}`);
        else this.phaseRefPlacedIn.set(r, lc);
        if (typeof row?.id === 'string') this.phaseRefIds.set(`${lc}|${r}`, row.id.toLowerCase());
        // OT3-277: the stages that can change the ref ("quest:idx"), for the staff fact tools.
        if (Array.isArray(row?.stages)) {
          const st = row.stages.filter((x): x is string => typeof x === 'string').map((x) => x.toLowerCase());
          if (st.length) this.phaseRefStages.set(`${lc}|${r}`, st);
        }
        // OT3-295: record id -> its refs, for `/quest set ... effects` (cell key as written).
        if (typeof row?.id === 'string') {
          const id = row.id.toLowerCase();
          let a = this.phaseRefsById.get(id);
          if (!a) this.phaseRefsById.set(id, (a = []));
          const home = (row as { home?: unknown }).home; // finding 1556: this row is where a quest takes them
          if (typeof home !== 'string') this.phaseRefCells.set(r, cell);
          a.push({ cellKey: cell, refKey: r, stages: this.phaseRefStages.get(`${lc}|${r}`) ?? [], ...(typeof home === 'string' ? { home } : {}) });
        }
      }
    }
  }
  private phaseRefIds = new Map<string, string>();
  /** OT3-723: cellKey (as written) -> the phase refs some script Enables (phase-refs.json ops). */
  private phaseEnableRefs = new Map<string, Set<string>>();
  private phaseRiseRefs = new Set<string>();
  /** Finding 1498: `<cell>|<ref>` rows of cells a quest moves the ref to; it is placed elsewhere (`home`). */
  private phaseRefMovedIn = new Set<string>();
  /** Finding 1498: ref -> the cell (lower case) the content files place it in. */
  private phaseRefPlacedIn = new Map<string, string>();
  /** Finding 2467: the cell a quest ref is placed in, asked with a cell its quests only bring it to. undefined = `cellKey` is no such
   *  cell, or the tables do not list it at home. */
  movedInFrom(cellKey: string, refKey: string): string | undefined {
    return this.phaseRefMovedIn.has(`${cellKey.toLowerCase()}|${refKey}`) ? this.phaseRefCells.get(refKey) : undefined;
  }
  /** Finding 630: does some script Resurrect this phase ref (phase-refs.json ops)? Retail: nine
   *  (two of Raven Rock's spriggans, the seed grove's five, the Rite's innocent, Karrod). */
  risesByScript(cellKey: string, refKey: string): boolean { return this.phaseRiseRefs.has(`${cellKey.toLowerCase()}|${refKey}`); }
  /** Finding 2264: who attacks on sight, so dies in the shared world, and whose own script stands him up once for his last words
   *  (dandrasScript, when one blow took him from over 50 health to nothing: Greeting 1, TR_DBHunt 100). */
  risesForWords(cellKey: string, refKey: string): boolean { return this.phaseRefId(cellKey, refKey)?.toLowerCase() === 'dandras vules'; }
  /** Finding 1464: those of them that are `recordId` in that cell. */
  riseRefs(cellKey: string, recordId: string): string[] {
    const at = `${cellKey.toLowerCase()}|`;
    return [...this.phaseRiseRefs].filter((k) => k.startsWith(at)).map((k) => k.slice(at.length)).filter((k) => this.phaseRefId(cellKey, k)?.toLowerCase() === recordId);
  }
  /** OT3-723: the phase refs some script Enables, per cell (phase/viewmirror.ts). */
  enableTargets(): ReadonlyMap<string, ReadonlySet<string>> { return this.phaseEnableRefs; }
  private phaseRefStages = new Map<string, string[]>();
  private phaseRefCells = new Map<string, string>();
  /** Finding 1602: whom a quest switches on: the cell they are placed in, and the stages that do it. A quest that only moves them, has
   *  them follow or sends them away brings nobody: they stand in everybody's world. */
  comesWith(refKey: string): { cellKey: string; stages: readonly string[] } | undefined {
    const cellKey = this.phaseRefCells.get(refKey), id = cellKey === undefined ? undefined : this.phaseRefId(cellKey, refKey);
    if (cellKey === undefined || id === undefined) return undefined;
    const by = (op: string): { quest?: string; index?: number }[] => this.effectTables?.byOpTarget.get(`${op}|${id}`) ?? [];
    const on = by('enable');
    if (on.length === 0) return undefined;
    // A script that shows them at no stage we know (Ragash gra-Shuzgub): from the stage on that ends her hiding.
    const stages = [...on, ...by('disable').filter((d) => !on.some((e) => e.quest === d.quest))].filter((l) => l.quest !== undefined).map((l) => `${l.quest}:${l.index}`);
    return { cellKey, stages };
  }
  private phaseRefsById = new Map<string, { cellKey: string; refKey: string; stages: readonly string[]; home?: string }[]>();
  /** OT3-295: the phase-refs.json rows of one record id (lowercase), as written. */
  phaseRefsOf(id: string): readonly { cellKey: string; refKey: string; stages: readonly string[]; home?: string }[] {
    return this.phaseRefsById.get(id.toLowerCase()) ?? [];
  }
  /** OT3-277: display names from phase-quests.json / phase-cells.json (lowercased keys). */
  private questNames = new Map<string, string>();
  private cellNames = new Map<string, string>();

  /** OT3-277: the "quest:idx" stages phase-refs.json lists for a ref (empty = none / no table). */
  phaseRefStagesOf(cellKey: string, refKey: string): readonly string[] {
    return this.phaseRefStages.get(`${cellKey.toLowerCase()}|${refKey}`) ?? [];
  }
  questName(questId: string): string | undefined { return this.questNames.get(questId.toLowerCase()); }
  cellName(cellKey: string): string | undefined { return this.cellNames.get(cellKey.toLowerCase()); }
  /** OT3-277: `{id: {name}}` tables (phase-quests.json, phase-cells.json) -> display names. */
  setDisplayNames(kind: 'quest' | 'cell', table: Record<string, { name?: unknown }>): void {
    const m = new Map<string, string>();
    for (const [k, row] of Object.entries(table ?? {})) if (typeof row?.name === 'string' && row.name) m.set(k.toLowerCase(), row.name);
    if (kind === 'quest') this.questNames = m; else this.cellNames = m;
  }
  /** OT3-287: phase-ref-effects.json indexed by (op, target); undefined = no table, nothing checked. */
  effectTables: EffectTables | undefined = undefined;

  /** OT3-272: phase-locks.json -- "<lowercased cellKey>|<refKey>" -> the content lock of a
   *  phase-relevant ref that is locked in the content files. Empty = no table: no content locks. */
  private phaseLocks = new Map<string, ContentLock>();
  setPhaseLocks(table: Record<string, Record<string, { level?: unknown; key?: unknown; trap?: unknown }>>): void {
    this.rawPhaseLocks = table;
    table = remapTableKeys(table, this.scanIdxMap);
    this.phaseLocks = new Map();
    for (const [cell, refs] of Object.entries(table ?? {})) {
      if (!refs || typeof refs !== 'object') continue;
      for (const [r, row] of Object.entries(refs)) {
        const level = typeof row?.level === 'number' && Number.isFinite(row.level) ? Math.max(0, Math.round(row.level)) : 0;
        const key = typeof row?.key === 'string' && row.key ? row.key.toLowerCase() : undefined;
        const trap = typeof row?.trap === 'string' && row.trap ? row.trap.toLowerCase() : undefined;
        if (level <= 0 && key === undefined) continue;
        this.phaseLocks.set(`${cell.toLowerCase()}|${r}`, { level, ...(key ? { key } : {}), ...(trap ? { trap } : {}) });
      }
    }
  }
  /** OT3-272: the content lock of a ref (undefined = not locked in the content files, or unknown). */
  phaseLock(cellKey: string, refKey: string): ContentLock | undefined {
    return this.phaseLocks.get(`${cellKey.toLowerCase()}|${refKey}`);
  }
  /** Finding 1185: the same as a lock level, null = the content files have it unlocked. undefined = no table, a ref no
   *  quest touches, or one that only names a key. */
  phaseLockLevel(cellKey: string, refKey: string): number | null | undefined {
    if (this.phaseLocks.size === 0 || !this.isPhaseRef(cellKey, refKey)) return undefined;
    const lock = this.phaseLock(cellKey, refKey);
    return lock === undefined ? null : lock.level > 0 ? lock.level : undefined;
  }
  get phaseLockCount(): number { return this.phaseLocks.size; }

  /** OT3-278 (wire F3): ref-positions.json -- where the content files put each interactable ref
   *  (containers, doors, activators, items), in the world's key space. ~130k refs / ~40 MB for
   *  Morrowind + Tribunal + Bloodmoon. Empty = no table: the reach check knows no content pose. */
  private rawRefPositions: Record<string, Record<string, unknown>> = {};
  private refPositions: Record<string, Record<string, unknown>> = {};
  setRefPositions(table: Record<string, Record<string, unknown>>): void {
    this.rawRefPositions = table;
    const lower: Record<string, Record<string, unknown>> = {};
    for (const [cell, refs] of Object.entries(remapTableKeys(table, this.scanIdxMap) ?? {})) lower[cell.toLowerCase()] = refs;
    this.refPositions = lower;
    this.refCells = new Map();
    for (const [cell, refs] of Object.entries(lower)) for (const refKey of Object.keys(refs)) this.refCells.set(refKey, cell);
    // OT3-585: a scan that records the Organic/Respawn flag marks those refs [x, y, z, 1]; a table
    // with no mark at all predates it (vanilla has thousands of plants) and says nothing.
    this.organicKnown = Object.values(lower).some((refs) => Object.values(refs).some((p) => Array.isArray(p) && p[3] === 1));
    this.containersKnown = Object.values(lower).some((refs) => Object.values(refs).some((p) => Array.isArray(p) && p[3] === 0));
  }
  private organicKnown = false;
  /** OT3-1063 finding 655: the scan marks plain containers too ([x, y, z, 0]). */
  private containersKnown = false;
  /** Finding 655: does the content place a CONTAINER as this ref? false = it is a door, an activator or
   *  an item; undefined = the table does not list the ref (an actor, a net object) or predates the mark. */
  refContainer(cellKey: string, refKey: string): boolean | undefined {
    const p = this.containersKnown ? this.refPositions[cellKey.toLowerCase()]?.[refKey] : undefined;
    return Array.isArray(p) ? p[3] === 0 || p[3] === 1 : undefined;
  }
  /** OT3-585: is this ref an organic or respawning container (it refills per character)? undefined
   *  = the table cannot say; false for any ref it does not mark, net objects included. */
  refOrganic(cellKey: string, refKey: string): boolean | undefined {
    if (!this.organicKnown) return undefined;
    const p = this.refPositions[cellKey.toLowerCase()]?.[refKey];
    return Array.isArray(p) && p[3] === 1;
  }
  /** OT3-1607 (finding 137): organic-loot.json -- the levelled entries of each plant record and its
   *  placed refs, in the world's key space. undefined = no table (the shared roll stands). */
  organicLoot?: OrganicLoot;
  private organicRefs: Record<string, Record<string, string>> = {};
  private rawOrganicLoot: unknown = undefined;
  setOrganicLoot(raw: unknown): void {
    this.rawOrganicLoot = raw;
    const t = parseOrganicLoot(raw);
    this.organicLoot = t;
    this.organicRefs = {};
    this.restockRefs = {};
    if (!t) return;
    for (const [cell, refs] of Object.entries(remapTableKeys(t.refs, this.scanIdxMap) ?? {})) this.organicRefs[cell.toLowerCase()] = refs;
    this.restockRefs = {};
    for (const [cell, refs] of Object.entries(remapTableKeys(t.restockRefs ?? {}, this.scanIdxMap) ?? {})) this.restockRefs[cell.toLowerCase()] = refs;
  }
  /** The levelled entries a character's copy of this plant is rolled from; undefined = not one. */
  organicEntries(cellKey: string, refKey: string): [number, string][] | undefined {
    const id = this.organicRefs[cellKey.toLowerCase()]?.[refKey];
    return id === undefined ? undefined : this.organicLoot?.conts[id];
  }
  /** OT3-1608 (finding 138): a merchant ref's restocking levelled entries; undefined = none known. */
  merchantLevEntries(cellKey: string, refKey: string): [number, string][] | undefined {
    const id = this.restockRefs[cellKey.toLowerCase()]?.[refKey];
    return id === undefined ? undefined : this.organicLoot?.restock?.[id];
  }
  private restockRefs: Record<string, Record<string, string>> = {};
  get organicRefCount(): number { return Object.values(this.organicRefs).reduce((n, c) => n + Object.keys(c).length, 0); }
  refPosition(cellKey: string, refKey: string): { x: number; y: number; z: number } | undefined {
    const p = this.refPositions[cellKey.toLowerCase()]?.[refKey];
    if (!Array.isArray(p) || p.length < 3 || !p.every((n) => typeof n === 'number' && Number.isFinite(n))) return undefined;
    return { x: p[0] as number, y: p[1] as number, z: p[2] as number };
  }
  get refPositionCells(): number { return Object.keys(this.refPositions).length; }
  /** OT3-566: the cell (lower-cased key) the content files place a ref in, wherever a claim says
   *  it is; undefined = not an interactable ref the table knows (an actor, a static, a net object). */
  private refCells = new Map<string, string>();
  refCell(refKey: string): string | undefined { return this.refCells.get(refKey); }

  /** OT3-616: global-defaults.json -- lowercased GLOB id -> its value in the content: what an
   *  engine holds for a global its character never wrote. Undefined = no table (an older set). */
  globalDefaults: ReadonlyMap<string, number> | undefined = undefined;
  setGlobalDefaults(table: Record<string, unknown>): void {
    const out = new Map<string, number>();
    for (const [k, v] of Object.entries(table ?? {})) if (typeof v === 'number' && Number.isFinite(v)) out.set(k.toLowerCase(), v);
    this.globalDefaults = out;
  }

  /** OT3-574: evidence-chests.json -- cellKey -> refKey -> 1 for every placed `stolen_goods`
   *  container (where an arrest files confiscated goods), in the world's key space. Unset = no
   *  table: isEvidenceChest answers undefined and no confiscation is filed. */
  private rawEvidenceChests: Record<string, Record<string, unknown>> | undefined = undefined;
  private evidenceChests: Set<string> | undefined = undefined;
  setEvidenceChests(table: Record<string, Record<string, unknown>>): void {
    this.rawEvidenceChests = table;
    const out = new Set<string>();
    for (const [cell, refs] of Object.entries(remapTableKeys(table, this.scanIdxMap) ?? {})) {
      if (!refs || typeof refs !== 'object') continue;
      for (const r of Object.keys(refs)) out.add(`${cell.toLowerCase()}|${r}`);
    }
    this.evidenceChests = out;
  }
  isEvidenceChest(cellKey: string, refKey: string): boolean | undefined {
    return this.evidenceChests === undefined ? undefined : this.evidenceChests.has(`${cellKey.toLowerCase()}|${refKey}`);
  }
  get evidenceChestCount(): number { return this.evidenceChests?.size ?? 0; }

  /** OT3-1063 (finding 048): actor-homes.json -- cellKey -> refKey -> 1, or [x, y] outdoors, for every placed NPC or
   *  creature (tools/scan-quests.mjs actorHomes), in the world's key space. ref-positions.json
   *  (refCell) leaves actors out on purpose, so it never knew an actor's home: the away rows and a
   *  grant's `home` read this. Unset = no table: no actor is filed away from home. */
  private rawActorHomes: Record<string, Record<string, unknown>> | undefined = undefined;
  private actorHomes = new Map<string, string>();
  private actorPlaces = new Map<string, { x: number; y: number }>();
  setActorHomes(table: Record<string, Record<string, unknown>>): void {
    this.rawActorHomes = table;
    const out = new Map<string, string>(), places = new Map<string, { x: number; y: number }>();
    for (const [cell, refs] of Object.entries(remapTableKeys(table, this.scanIdxMap) ?? {})) {
      if (!refs || typeof refs !== 'object') continue;
      for (const [r, at] of Object.entries(refs)) {
        out.set(r, cell.toLowerCase());
        if (Array.isArray(at) && Number.isFinite(at[0]) && Number.isFinite(at[1])) places.set(r, { x: at[0] as number, y: at[1] as number });
      }
    }
    this.actorHomes = out;
    this.actorPlaces = places;
  }
  /** Finding 1802: victim-refs.json -- cellKey -> refKey -> record id of the placed actors whose death a quest asks for.
   *  Empty without the table: no party ever changes its world for one. */
  private rawVictimRefs: Record<string, Record<string, unknown>> | undefined = undefined;
  private victims = new Map<string, Map<string, string>>();
  private victimIds = new Map<string, string>();
  setVictimRefs(table: Record<string, Record<string, unknown>>): void {
    this.rawVictimRefs = table;
    this.victims = new Map(); this.victimIds = new Map(); this.speakers = undefined;
    for (const [cell, refs] of Object.entries(remapTableKeys(table, this.scanIdxMap) ?? {})) {
      if (!refs || typeof refs !== 'object') continue;
      const row = new Map(Object.entries(refs).filter((e): e is [string, string] => typeof e[1] === 'string').map(([r, id]) => [r, id.toLowerCase()]));
      this.victims.set(cell.toLowerCase(), row);
      for (const [r, id] of row) this.victimIds.set(r, id);
    }
  }
  victimsIn(cellKey: string): ReadonlyMap<string, string> | undefined { return this.victims.get(cellKey.toLowerCase()); }
  victimId(refKey: string): string | undefined { return this.victimIds.get(refKey); }
  get victimCount(): number { return this.victimIds.size; }
  /** The cell (lower-cased key) the content files load a placed actor in; undefined = not one. */
  actorHome(refKey: string): string | undefined { return this.actorHomes.get(refKey); }
  /** Finding 1430: where in that cell, for one outdoors. undefined = indoors, or a table from before it was kept. */
  actorPlace(refKey: string): { x: number; y: number } | undefined { return this.actorPlaces.get(refKey); }
  get actorHomeCount(): number { return this.actorHomes.size; }

  /** OT3-780: guard-refs.json -- cellKey -> refKey -> 1 for every placed NPC of class Guard
   *  (tools/scan-quests.mjs guardRefs), in the world's key space. Unset = no table. */
  private rawGuardRefs: Record<string, Record<string, unknown>> | undefined = undefined;
  private guardRefKeys: Set<string> | undefined = undefined;
  setGuardRefs(table: Record<string, Record<string, unknown>>): void {
    this.rawGuardRefs = table;
    const out = new Set<string>();
    for (const refs of Object.values(remapTableKeys(table, this.scanIdxMap) ?? {})) {
      if (!refs || typeof refs !== 'object') continue;
      for (const r of Object.keys(refs)) out.add(r);
    }
    this.guardRefKeys = out;
  }
  isGuardRef(refKey: string): boolean { return this.guardRefKeys?.has(refKey) ?? false; }

  /** Finding 117 (OT3-1580): member-reads.json -- cellKey -> refKey -> [locals] a client-class
   *  script reads from that ref across objects (tools/scan-quests.mjs memberReads), in the world's
   *  key space. Unset = no table: nothing is replayed at login, as before. */
  private rawMemberReads: Record<string, Record<string, unknown>> | undefined = undefined;
  private memberReadVars = new Map<string, Set<string>>();
  setMemberReads(table: Record<string, Record<string, unknown>>): void {
    this.rawMemberReads = table;
    const out = new Map<string, Set<string>>();
    for (const refs of Object.values(remapTableKeys(table, this.scanIdxMap) ?? {})) {
      if (!refs || typeof refs !== 'object') continue;
      for (const [r, v] of Object.entries(refs)) {
        if (!Array.isArray(v)) continue;
        const names = v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 64).map((x) => x.toLowerCase());
        if (names.length > 0) out.set(r, new Set([...(out.get(r) ?? []), ...names]));
      }
    }
    this.memberReadVars = out;
  }
  memberReadsOf(refKey: string): ReadonlySet<string> | undefined { return this.memberReadVars.get(refKey); }
  get memberReadCount(): number { return this.memberReadVars.size; }
  /** OT3-1063 (finding 185): client-local-refs.json -- cellKey -> refKey -> script id: the refs whose
   *  attached script is client class (tools/scan-quests.mjs clientLocalRefs). Unset = no table. */
  private rawClientLocalRefs: Record<string, Record<string, unknown>> | undefined = undefined;
  private clientLocalScripts = new Map<string, string>();
  private scriptsInCell = new Map<string, Set<string>>(); // finding 1281: cell key -> the scripts of clientLocalScripts there
  private refsInCell = new Map<string, Map<string, string>>(); // finding 1410: cell key -> script -> its ref there (the last)
  setClientLocalRefs(table: Record<string, Record<string, unknown>>): void {
    this.rawClientLocalRefs = table;
    const out = new Map<string, string>();
    this.scriptsInCell = new Map();
    this.refsInCell = new Map();
    for (const [cell, refs] of Object.entries(remapTableKeys(table, this.scanIdxMap) ?? {})) {
      if (!refs || typeof refs !== 'object') continue;
      const here = new Set<string>(), at = new Map<string, string>();
      for (const [r, v] of Object.entries(refs)) if (typeof v === 'string' && v.length > 0 && v.length <= 64) { out.set(r, v.toLowerCase()); here.add(v.toLowerCase()); at.set(v.toLowerCase(), r); }
      this.scriptsInCell.set(cell.toLowerCase(), here);
      this.refsInCell.set(cell.toLowerCase(), at);
    }
    this.clientLocalScripts = out;
  }
  /** Finding 1281: does a script stand in this cell that readmits an expelled member by itself? */
  forgivesIn(cellKey: string): boolean {
    for (const s of this.scriptsInCell.get(cellKey.toLowerCase()) ?? []) if (this.forgivingScripts.has(s)) return true;
    return false;
  }
  /** The one place a script of that table stands (findings 1457 to 1459), undefined when there is none or more than one. */
  clientLocalPlace(script: string): { cellKey: string; refKey: string } | undefined {
    const at = [...this.refsInCell].filter(([, m]) => m.has(script)).map(([cellKey, m]) => ({ cellKey, refKey: m.get(script)! }));
    return at.length === 1 ? at[0] : undefined;
  }
  /** The attached script of `refKey` when the table lists it (a client-class or day-counter script). */
  clientLocalScriptOf(refKey: string): string | undefined { return this.clientLocalScripts.get(refKey); }
  /** Finding 887: client-run script -> the local and value that say it has hidden its own object for good
   *  (script-classes.json analysis.hidesOnce: the Heart of Lorkhan, the statues of Hircine's maze). */
  private onceHidden = new Map<string, Map<string, number>>();
  /** ...and whether `vars`, a character's own locals of `refKey`, say so. A ref some quest changes is
   *  left to the character's facts. */
  hidByOwnScript(cellKey: string, refKey: string, vars: Record<string, number>): boolean {
    const once = this.onceHidden.get(this.clientLocalScripts.get(refKey) ?? '');
    return once !== undefined && !this.isPhaseRef(cellKey, refKey) && Object.entries(vars).some(([k, v]) => once.get(k.toLowerCase()) === v);
  }
  /** Finding 2761: client-run script -> the local and value that say it has moved something out of its player's way for good, and what
   *  (script-classes.json analysis.movesAway: the wall of Nchuleftingth's Test of Pattern). */
  private rawMovedAway = new Map<string, { local: string; value: number; refs: Record<string, Record<string, MovedAwayAt>> }>();
  private movedAwayRows = new Map<string, { script: string; local: string; value: number; refKey: string; at: MovedAwayAt }[]>(); // by cell key
  private placeMovedAway(): void {
    this.movedAwayRows = new Map();
    for (const [script, { local, value, refs }] of this.rawMovedAway) for (const [cell, row] of Object.entries(remapTableKeys(refs, this.scanIdxMap))) {
      const key = cell.toLowerCase(), list = this.movedAwayRows.get(key) ?? [];
      for (const [refKey, at] of Object.entries(row)) list.push({ script, local, value, refKey, at });
      this.movedAwayRows.set(key, list);
    }
  }
  /** Every such thing of this cell. */
  movableAway(cellKey: string): string[] { return (this.movedAwayRows.get(cellKey.toLowerCase()) ?? []).map((r) => r.refKey); }
  /** ...and those out of the way of a character whose own locals `vars` are. Standing beyond it (`pos`) it is as well: whoever
   *  followed a friend past it, or has come out of the rooms behind it, has no crank on that side. */
  movedAway(cellKey: string, vars: Record<string, Record<string, number>> | undefined, pos?: { x: number; y: number }): string[] {
    return (this.movedAwayRows.get(cellKey.toLowerCase()) ?? []).filter((r) => {
      const { at: [x, y], from: [fx, fy] } = r.at;
      if (pos && (pos.x - x) * (x - fx) + (pos.y - y) * (y - fy) > 0) return true;
      return Object.entries(vars ?? {}).some(([ref, own]) => this.clientLocalScripts.get(ref) === r.script
        && Object.entries(own).some(([k, v]) => k.toLowerCase() === r.local && v === r.value));
    }).map((r) => r.refKey);
  }
  /** Finding 1410: script -> the locals that say it has shown its object and gone on from there (script-classes.json
   *  analysis.wakesOnShow: Azura at the end of the main quest and of Tribunal, the riekling of BM_Trees). */
  private wakers = new Map<string, string[]>();
  /** ...the refs of this cell whose script has not begun for the character whose own locals `vars` are: it waits
   *  for its object to be hidden, and shows it itself when the time has come. */
  asleepIn(cellKey: string, vars: Record<string, Record<string, number>> | undefined): string[] {
    const refs = this.wakers.size > 0 ? this.refsInCell.get(cellKey.toLowerCase()) : undefined, out: string[] = [];
    if (refs) for (const [id, locals] of this.wakers) {
      const ref = refs.get(id);
      if (ref !== undefined && !Object.entries(vars?.[ref] ?? {}).some(([k, v]) => v !== 0 && locals.includes(k.toLowerCase()))) out.push(ref);
    }
    return out;
  }
  /** Does the script on this ref show it, each character's page for itself? Then no friend is shown it by another's. */
  wakesByItself(refKey: string): boolean { return this.wakers.has(this.clientLocalScripts.get(refKey) ?? ''); }
  /** Finding 886: script -> what it shows once for its player, and what it hides for good in the same breath
   *  (script-classes.json analysis.wayOpened: the Puzzle Canal's bridges; the glow and the force field). */
  private ways = new Map<string, { shown: string[]; gone: string[] }>();
  /** The refs of this cell that stay shown to a character with these facts: they opened that way (every
   *  ref it hides for good is hidden for them). `script`: only the ways of that script. */
  openedWay(cellKey: string, facts: CellFacts | undefined, script?: string): ReadonlySet<string> {
    const out = new Set<string>();
    if (!facts) return out;
    const here = (id: string): string[] => this.phaseRefsOf(id).filter((r) => r.cellKey.toLowerCase() === cellKey.toLowerCase()).map((r) => r.refKey);
    for (const [id, way] of this.ways) {
      if (script !== undefined && script.toLowerCase() !== id) continue;
      if (!way.gone.every((g) => { const refs = here(g); return refs.length > 0 && refs.every((r) => layer(facts[r], 'disabled') !== undefined); })) continue;
      for (const s of way.shown) for (const r of here(s)) out.add(r);
    }
    return out;
  }
  /** Finding 2283: every ref of a way that a character with these facts has opened in this cell: what it shows, what it took away and the
   *  object its script hides when it is done. */
  wholeWay(cellKey: string, facts: CellFacts | undefined): ReadonlySet<string> {
    const out = new Set<string>();
    if (!facts || this.ways.size === 0) return out;
    for (const [id, way] of this.ways) {
      const shown = this.openedWay(cellKey, facts, id);
      if (shown.size === 0) continue;
      for (const r of shown) out.add(r);
      for (const g of way.gone) for (const r of this.phaseRefsOf(g)) if (r.cellKey.toLowerCase() === cellKey.toLowerCase()) out.add(r.refKey);
      for (const r of Object.keys(facts)) if (this.clientLocalScripts.get(r) === id) out.add(r);
    }
    return out;
  }
  get clientLocalRefCount(): number { return this.clientLocalScripts.size; }
  /** Finding 130 (OT3-1594): member-writes.json -- writer cellKey -> target cellKey -> refKey ->
   *  [locals]: the cross-cell object locals an attached client-class script writes (tools/scan-
   *  quests.mjs memberWrites). Unset = no table: every out-of-reach write is refused, as before. */
  private rawMemberWrites: Record<string, Record<string, Record<string, unknown>>> | undefined = undefined;
  private memberWriteRows: MemberWriteRow[] = [];
  private memberWriteIdx = new Map<string, Set<string>>(); // "from|cellKey|refKey" -> locals
  private memberWriteVars = new Map<string, Set<string>>(); // refKey -> locals (the login restore)
  setMemberWrites(table: Record<string, Record<string, Record<string, unknown>>>): void {
    this.rawMemberWrites = table;
    const rows: MemberWriteRow[] = [];
    const idx = new Map<string, Set<string>>(), vars = new Map<string, Set<string>>();
    for (const [from, targets] of Object.entries(table ?? {})) {
      if (!targets || typeof targets !== 'object') continue;
      for (const [cellKey, refs] of Object.entries(remapTableKeys(targets as Record<string, Record<string, unknown>>, this.scanIdxMap) ?? {})) {
        if (!refs || typeof refs !== 'object' || cellKey === from) continue;
        for (const [refKey, v] of Object.entries(refs)) {
          if (!Array.isArray(v)) continue;
          const names = [...new Set(v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 64).map((x) => x.toLowerCase()))];
          if (names.length === 0) continue;
          rows.push({ from: from.toLowerCase(), cellKey, refKey, vars: names });
          idx.set(`${from.toLowerCase()}|${cellKey}|${refKey}`, new Set(names));
          vars.set(refKey, new Set([...(vars.get(refKey) ?? []), ...names]));
        }
      }
    }
    this.memberWriteRows = rows;
    this.memberWriteIdx = idx;
    this.memberWriteVars = vars;
  }
  /** True when a client-class script on a ref in `from` writes `name` of `refKey` in `cellKey`. */
  memberWriteAllowed(from: string, cellKey: string, refKey: string, name: string): boolean {
    return this.memberWriteIdx.get(`${from.toLowerCase()}|${cellKey}|${refKey}`)?.has(name.toLowerCase()) === true;
  }
  get memberWriteList(): readonly MemberWriteRow[] { return this.memberWriteRows; }
  /** Finding 1390: client-run script -> its locals, where its first frame on a new page does a lasting thing again unless
   *  it knows them (script-classes.json analysis.actsFromZero: a chest filled twice, a greeting said twice;
   *  heardFromZero, finding 2542: a stone that rings twice). */
  private fromZero = new Map<string, Set<string>>();
  /** The locals restored at login for `refKey`, before the player can come near it: what a script elsewhere reads (finding
   *  117) or writes (130), and the memory of a script that must not start from zero (1390). */
  memberRestoreOf(refKey: string): ReadonlySet<string> | undefined {
    const sets = [this.memberReadVars.get(refKey), this.memberWriteVars.get(refKey), this.fromZero.get(this.clientLocalScripts.get(refKey) ?? '')]
      .filter((x): x is Set<string> => x !== undefined);
    return sets.length > 1 ? new Set(sets.flatMap((x) => [...x])) : sets[0];
  }
  get guardRefCount(): number { return this.guardRefKeys?.size ?? 0; }

  /** Finding 498 (OT3-1882): container-reads.json -- cellKey -> refKey -> [items]: the containers a
   *  client-class script counts from another cell (tools/scan-quests.mjs containerReads). */
  private rawContainerReads: Record<string, Record<string, unknown>> | undefined = undefined;
  private containerReadRows: { cellKey: string; refKey: string }[] = [];
  setContainerReads(table: Record<string, Record<string, unknown>>): void {
    this.rawContainerReads = table;
    this.containerReadRows = Object.entries(remapTableKeys(table, this.scanIdxMap) ?? {})
      .flatMap(([cellKey, refs]) => (refs && typeof refs === 'object' ? Object.keys(refs) : []).map((refKey) => ({ cellKey, refKey })));
  }
  get containerReadList(): readonly { cellKey: string; refKey: string }[] { return this.containerReadRows; }

  /** OT3-1063 (finding 171): menu-locals.json -- cellKey -> refKey -> {local: [values]}: the values a
   *  placed object's script holds only while its own MessageBox waits for an answer (tools/
   *  scan-quests.mjs menuLocals: a shrine's QuestionState 10/20). Never filed, never replayed. */
  private rawMenuLocals: Record<string, Record<string, unknown>> | undefined = undefined;
  private menuLocalWaits = new Map<string, Map<string, Set<number> | 'all'>>();
  private menuLocalWaitsOf = new Map<string, Map<string, Set<number> | 'all'>>(); // the same by the ref alone
  setMenuLocals(table: Record<string, Record<string, unknown>>): void {
    this.rawMenuLocals = table;
    const out = new Map<string, Map<string, Set<number> | 'all'>>(), of: typeof out = new Map();
    for (const [cell, refs] of Object.entries(remapTableKeys(table, this.scanIdxMap) ?? {})) {
      if (!refs || typeof refs !== 'object') continue;
      for (const [r, v] of Object.entries(refs)) {
        if (!v || typeof v !== 'object') continue;
        const names = new Map<string, Set<number> | 'all'>();
        for (const [name, vals] of Object.entries(v as Record<string, unknown>)) {
          if (!Array.isArray(vals) || name.length > 64) continue;
          // finding 187 (proof 13): '*' = every value (a relative move's timer: never filed).
          if (vals.includes('*')) { names.set(name.toLowerCase(), 'all'); continue; }
          const set = new Set(vals.filter((x): x is number => typeof x === 'number' && Number.isFinite(x) && x !== 0).slice(0, 16));
          if (set.size > 0) names.set(name.toLowerCase(), set);
        }
        if (names.size > 0) { out.set(`${cell.toLowerCase()}|${r}`, names); of.set(r, names); }
      }
    }
    this.menuLocalWaits = out;
    this.menuLocalWaitsOf = of;
  }
  /** finding 171: this value of this content ref's local only means "a MessageBox is waiting". Finding 2651: the table names the cell
   *  the files put it in, a page the one it stands in: whoever walked (Rolf, a cell east for half the hunt) is known by the ref alone. */
  isMenuWait(cellKey: string, refKey: string, name: string, value: number): boolean {
    const w = (this.menuLocalWaits.get(`${cellKey.toLowerCase()}|${refKey}`) ?? this.menuLocalWaitsOf.get(refKey))?.get(name.toLowerCase());
    return w === 'all' || w?.has(value) === true;
  }
  get menuLocalRefCount(): number { return this.menuLocalWaits.size; }

  /** OT3-945: blessing-refs.json -- cellKey -> refKey -> the spells the placed object's script casts
   *  at the player (tools/scan-quests.mjs blessingRefs: shrines, altars, standing stones), in the
   *  world's key space. Unset = no table: no blessing is relayed, as before. */
  private rawBlessingRefs: Record<string, Record<string, unknown>> | undefined = undefined;
  private blessingRefs = new Map<string, string[]>();
  setBlessingRefs(table: Record<string, Record<string, unknown>>): void {
    this.rawBlessingRefs = table;
    const out = new Map<string, string[]>();
    for (const [cell, refs] of Object.entries(remapTableKeys(table, this.scanIdxMap) ?? {})) {
      if (!refs || typeof refs !== 'object') continue;
      for (const [r, v] of Object.entries(refs)) {
        if (!Array.isArray(v)) continue;
        const spells = v.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 64).map((x) => x.toLowerCase()).slice(0, 32);
        if (spells.length > 0) out.set(`${cell.toLowerCase()}|${r}`, spells);
      }
    }
    this.blessingRefs = out;
  }
  /** OT3-945: the spells this content ref's script casts at the player; undefined = none (or no table). */
  blessingCasts(cellKey: string, refKey: string): readonly string[] | undefined {
    return this.blessingRefs.get(`${cellKey.toLowerCase()}|${refKey}`);
  }
  get blessingRefCount(): number { return this.blessingRefs.size; }

  /** finding 192 (OT3-1682): stat-raise-refs.json -- cellKey -> refKey -> {"attributes:<id>" |
   *  "skills:<id>": amount} a placed object's script raises (tools/scan-quests.mjs statRaiseRefs: the
   *  Bittercup), in the world's key space. Unset = no table: such a raise is noted as before. */
  private rawStatRaiseRefs: Record<string, Record<string, unknown>> | undefined = undefined;
  private statRaiseRefMap = new Map<string, Record<string, number>>();
  setStatRaiseRefs(table: Record<string, Record<string, unknown>>): void {
    this.rawStatRaiseRefs = table;
    const out = new Map<string, Record<string, number>>();
    for (const [cell, refs] of Object.entries(remapTableKeys(table, this.scanIdxMap) ?? {})) {
      if (!refs || typeof refs !== 'object') continue;
      for (const [r, v] of Object.entries(refs)) {
        if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
        const raises: Record<string, number> = Object.create(null);
        for (const [k, n] of Object.entries(v as Record<string, unknown>).slice(0, 64)) {
          if (/^(attributes|skills):[a-z]{1,32}$/.test(k) && typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 100) raises[k] = n;
        }
        if (Object.keys(raises).length > 0) out.set(`${cell.toLowerCase()}|${r}`, raises);
      }
    }
    this.statRaiseRefMap = out;
  }
  /** finding 192: the stats this content ref's script raises and by how much; undefined = none. */
  statRaisesOf(cellKey: string, refKey: string): Readonly<Record<string, number>> | undefined {
    return this.statRaiseRefMap.get(`${cellKey.toLowerCase()}|${refKey}`);
  }
  get statRaiseRefCount(): number { return this.statRaiseRefMap.size; }

  /** finding 193: dialogue-sales.json -- item id -> the most gold one dialogue result pays for it
   *  (tools/scan-quests.mjs dialogueSales: Torasa Aram's museum). Record ids, not refs: no remap. */
  private dialogueSaleMap = new Map<string, number>();
  setDialogueSales(table: Record<string, unknown>): void {
    const out = new Map<string, number>();
    for (const [id, n] of Object.entries(table ?? {}).slice(0, 4096)) {
      if (typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 1_000_000 && id.length <= 64) out.set(id.toLowerCase(), n);
    }
    this.dialogueSaleMap = out;
  }
  dialogueSaleOf(id: string): number | undefined { return this.dialogueSaleMap.get(id.toLowerCase()); }
  get dialogueSaleCount(): number { return this.dialogueSaleMap.size; }

  /** Finding 1180: story-talk.json -- actor -> [quest, from, to]: the stages (0 = not begun) at which that actor has a line
   *  that moves the quest on (tools/scan-quests.mjs storyTalk). */
  private storyTalkRows = new Map<string, [string, number, number][]>();
  setStoryTalk(table: Record<string, unknown>): void {
    this.storyTalkRows = storyRows(table);
    this.speakers = undefined;
  }
  get storyTalkCount(): number { return this.storyTalkRows.size; }
  hasStoryTalk(actor: string): boolean { return this.storyTalkRows.has(actor.toLowerCase()); }
  /** Finding 2743: story-mouths.json -- actor -> who is gone for a character once that one is dead in their own count (tools/scan-quests.mjs
   *  storyMouths: the six mouths of the Telvanni councilors). */
  private storyMouths = new Map<string, string[]>();
  setStoryMouths(table: Record<string, unknown>): void {
    this.storyMouths = new Map(Object.entries(table ?? {}).flatMap(([who, mouths]): [string, string[]][] => Array.isArray(mouths)
      ? [[who.toLowerCase(), mouths.filter((m): m is string => typeof m === 'string').map((m) => m.toLowerCase())]] : []));
  }
  get storyMouthCount(): number { return this.storyMouths.size; }
  /** Finding 1605: has `actor` a line that moves on a quest this character is in, at the stage it stands at now? `begins` (finding 2270):
   *  or one that begins a quest they do not have yet? Journal keyed lower case. */
  talkAhead(actor: string, journal: Readonly<Record<string, number>>, begins = false): boolean {
    return (this.storyTalkRows.get(actor.toLowerCase()) ?? []).some(([q, lo, hi]) => journal[q] === undefined ? begins && lo <= 0
      : journal[q]! >= lo && journal[q]! <= hi && this.effectTables?.questFinishing?.get(q)?.has(journal[q]!) !== true);
  }
  /** Finding 2552: story-parts.json -- the same rows for who has something to do at these stages that writes none (tools/scan-quests.mjs storyParts). */
  private storyPartRows = new Map<string, [string, number, number][]>();
  /** Those of them that they do alive: a line that takes or gives a thing, or walks with the player. The others are deaths a script counts. */
  private storyAliveRows = new Map<string, [string, number, number][]>();
  private storyCountedRows = new Map<string, [string, number, number][]>();
  setStoryParts(table: Record<string, unknown>): void {
    const only = (alive: boolean) => storyRows(Object.fromEntries(Object.entries(table ?? {}).map(([who, rows]) => [who, Array.isArray(rows) ? rows.filter((r) => Array.isArray(r) && (r[3] === 1) === alive) : []])));
    this.storyPartRows = storyRows(table);
    [this.storyAliveRows, this.storyCountedRows] = [only(true), only(false)];
    this.speakers = undefined;
  }
  /** Finding 2332: do these tables say which deaths only fail a quest? Older ones do not. */
  get harmCount(): number { return [...this.storyKills.values()].flat().filter((k) => k.harm === true).length; }
  get storyKillCount(): number { return this.storyKills.size; }
  get storyPartCount(): number { return this.storyPartRows.size; }
  /** Finding 2552: has a quest this character is in something for `actor` to do at the stage it stands at now? Journal keyed lower case. */
  partAhead(actor: string, journal: Readonly<Record<string, number>>): boolean {
    return (this.storyPartRows.get(actor.toLowerCase()) ?? []).some(([q, lo, hi]) => journal[q] !== undefined && journal[q]! >= lo && journal[q]! <= hi
      && this.effectTables?.questFinishing?.get(q)?.has(journal[q]!) !== true);
  }
  /** Finding 2270: the placed people with such a line (or, finding 2552, such a part) whom a quest can send away or wants dead, by cell (phase-refs.json, victim-refs.json):
   *  nobody else can be gone from one character's world and stand in another's. */
  private speakers: Map<string, Map<string, string>> | undefined;
  speakersIn(cellKey: string): ReadonlyMap<string, string> | undefined {
    if (!this.speakers) {
      const out = this.speakers = new Map<string, Map<string, string>>();
      const add = (cell: string, refKey: string, id: string): void => { if (this.storyTalkRows.has(id) || this.storyPartRows.has(id)) (out.get(cell) ?? out.set(cell, new Map()).get(cell)!).set(refKey, id); };
      for (const [at, id] of this.phaseRefIds) add(at.slice(0, at.lastIndexOf('|')), at.slice(at.lastIndexOf('|') + 1), id);
      for (const [cell, refs] of this.victims) for (const [r, id] of refs) add(cell, r, id);
    }
    return this.speakers.get(cellKey.toLowerCase());
  }

  /** Finding 1180: a party member stood by while a friend killed `actor`: does their own story with the dead go on? True when
   *  the actor still has a line that moves a quest of theirs on (begun or not: the guild boss a rival guild wants dead)
   *  and the kill was not for them too. It was when a quest of theirs under way wants this death and a fighter is on
   *  that quest as well; on another quest, only when the dead had nothing left to say in theirs. A stage somebody's
   *  death writes is as often the failure (Krish, a pilgrim, `deathEndings`) as the goal: a friend spared by mistake can still
   *  kill them, one who took the death by mistake has lost the quest. A kill no quest of the fighters asked for stays
   *  shared, as before, between friends on one quest with the actor, or on any quest when the body carries a quest item
   *  (it may be what they came for; not of somebody without whom another quest of theirs cannot begin, 1005, or go on, 2549). Finding 1181: a friend may not be there yet. A line of a later step counts too, and a
   *  death that writes their stage only `from` a later one on (OnDeath is true once) is no use to them now; of a quest they
   *  have not begun only when the kill was asked for (1286: and no line asks after the death before that stage: Svenja sends
   *  nobody after an Udyrfrykte who is dead already, a writ counts a dead man), or (finding 1164) when no quest has a use for this
   *  death: then it is a murder, and not only a quest's first giver can be murdered beside them. Finding 1273: nor does a quest want the death before anybody in it asks
   *  after it (`asks`): Carnius wants Hroldar dead from CO_9a 50 on, and at 10 only Hroldar can move it. Finding 1284: `wanted`,
   *  a kill no stage names was asked for all the same (a fighter's own line began the fight, or it makes them a guild's head).
   *  Finding 1288: a death whose own script ends their quest badly (`fails`: Graring at CO_8 10, Falco at CO_12 10) is no wish of theirs.
   *  Finding 1008: a death that writes their stage only where they stand in one `place` (the duels of Vivec's arena) is no use to
   *  them anywhere else, `where` they are now: nothing brings a dead opponent into the pit.
   *  Finding 2097: `keepNeeded` ([rules] partyKill = "needed"): also on a quest that wants this death and a fighter is on too, when ANOTHER quest
   *  they have begun still needs the dead to speak. Not when nobody asked for the kill and the body carries a quest item.
   *  Finding 2096: nor does a quest want a death nobody asks after any more, or not at this step (`mute`: Falco asks for Gamin Girith at CO_3 10, and at 20
   *  he is needed himself).
   *  Finding 2551: friends on one quest with the dead share a murder only when no other quest the friend has begun, nor an earlier step of that one, needs a
   *  word the fighter has no use for (Bivale Teneran: the late shipment is for both, the Hlaalu errand for one).
   *  Finding 2332: somebody without a word for them, whose death can only end a quest of theirs badly, is kept too, unless a fighter is on it as well.
   *  `failsAlone` ([rules] partyFailure = "killer"): also then, and with words left; not of somebody with a quest's thing on them, whom both may be after.
   *  Finding 2740: a death that takes back a right a quest ended with is kept from who has it, the same way.
   *  Finding 2263: no `fighters`: nobody fought the dead. Whose quest under way asks for this death has it, whatever else they need them for.
   *  Finding 2743: with a councilor of House Telvanni goes the mouth, by the mouth's own script. An errand they have begun and that only the mouth can take on
   *  or end keeps the councilor for them, also when a fighter is on it too: with the mouth gone for both, neither could hand it in. Not against an order of their own.
   *  Journals keyed lower case. */
  storyGoesOnWith(actor: string, journal: Readonly<Record<string, number>>, fighters: readonly Readonly<Record<string, number>>[], wanted = false, where?: string, keepNeeded = false, failsAlone = false): boolean {
    return this.wordsGoOnWith(actor, journal, fighters, wanted, where, keepNeeded, failsAlone) || this.partGoesOnWith(actor, journal, fighters, where);
  }
  /** Finding 2551, the rest: the dead had no word left for the friend, but something to do (the arms the Nords of CO_13a take, somebody to walk with), now or at a
   *  later step of a quest they have begun, and no fighter is on that quest at that step or before it. Not when a quest of the friend's asks for this very death. */
  private partGoesOnWith(actor: string, journal: Readonly<Record<string, number>>, fighters: readonly Readonly<Record<string, number>>[], where?: string): boolean {
    const id = actor.toLowerCase(), endings = this.effectTables?.deathEndings;
    const on = (j: Readonly<Record<string, number>>, q: string): boolean => j[q] !== undefined && this.effectTables?.questFinishing?.get(q)?.has(j[q]!) !== true;
    const mine = (this.storyAliveRows.get(id) ?? []).filter(([q, , hi]) => on(journal, q) && journal[q]! <= hi);
    if (fighters.length === 0 || mine.every(([q, , hi]) => fighters.some((f) => on(f, q) && f[q]! <= hi))) return false;
    if ((this.storyCountedRows.get(id) ?? []).some(([q, lo, hi]) => on(journal, q) && journal[q]! >= lo && journal[q]! <= hi)) return false; // a script counts this death for them
    return !(this.storyKills.get(id) ?? []).some((k) => on(journal, k.quest) && journal[k.quest]! < k.index && journal[k.quest]! >= Math.max(k.from ?? 0, k.asks ?? 0)
      && k.fails !== true && k.harm !== true && endings?.get(k.quest)?.has(k.index) !== true && k.mute?.includes(journal[k.quest]!) !== true
      && !(k.place !== undefined && where !== undefined && !where.toLowerCase().startsWith(k.place)));
  }
  private wordsGoOnWith(actor: string, journal: Readonly<Record<string, number>>, fighters: readonly Readonly<Record<string, number>>[], wanted: boolean, where: string | undefined, keepNeeded: boolean, failsAlone: boolean): boolean {
    const id = actor.toLowerCase(), kills = this.storyKills.get(id) ?? [], endings = this.effectTables?.deathEndings;
    const at = (q: string): number => journal[q] ?? 0;
    const on = (j: Readonly<Record<string, number>>, q: string): boolean => j[q] !== undefined && this.effectTables?.questFinishing?.get(q)?.has(j[q]!) !== true;
    const orders = (j: Readonly<Record<string, number>>) => kills.filter((k) => on(j, k.quest) && j[k.quest]! < k.index && j[k.quest]! >= (k.from ?? 0));
    const asked = wanted || fighters.some((f) => orders(f).length > 0);
    const elsewhere = (k: { place?: string }): boolean => k.place !== undefined && where !== undefined && !where.toLowerCase().startsWith(k.place); // GetPCCell compares the beginning
    const said = (this.storyTalkRows.get(id) ?? []).filter(([q, , hi]) => on(journal, q) && at(q) <= hi); // what they still have to say in the friend's quests under way
    // Finding 2271: a fighter who is past all this one had to say there is no friend on the same quest any more: they have finished it, and strike
    // down somebody only the friend still needs.
    const inStep = ([q, , hi]: [string, number, number]): boolean => on(journal, q) && fighters.some((f) => on(f, q) && f[q]! <= hi);
    // Finding 2096. Not of somebody with a quest's thing on them, for two friends who both still have to speak with them: they are both after it (Brallion's ring).
    // And only while the friend still needs them: for a word, or for a death that counts from a later stage of a quest under way. A writ at 90, or
    // Bivale Teneran once she has said all: shared, as every kill on one quest.
    const needed = said.length > 0 || kills.some((k) => on(journal, k.quest) && at(k.quest) < (k.from ?? 0));
    const mute = (k: { quest: string; mute?: number[] }): boolean => needed && k.mute?.includes(at(k.quest)) === true
      && !(this.questItemsCarriedBy(id).length > 0 && said.some(([q]) => q === k.quest) && said.every(inStep));
    if (fighters.length === 0 && orders(journal).some((k) => !elsewhere(k) && !mute(k) && journal[k.quest]! >= (k.asks ?? 0) && k.fails !== true && endings?.get(k.quest)?.has(k.index) !== true)) return false;
    // Finding 1619: only the thing in the fighter's hand (the Fork of Horripilation) hears of this death. Whoever strikes no blow gets
    // nothing from it, or (55: the Fork was in the pack) the failure. In step with the fighter, party credit brings them the stage.
    if (kills.some((k) => k.by !== undefined && (journal[k.quest] === undefined || on(journal, k.quest)) && at(k.quest) < k.index)) return true;
    // Finding 2740: an end of a quest can be a right, and this death takes it back (a vampire clan's cattle: whoever may feed on them, and has one
    // dead, is cast out for good). No quest is under way there, so nothing below asks. Theirs, if no fighter has the same right.
    const takesBack = (j: Readonly<Record<string, number>>) => kills.filter((k) => k.fails === true && k.from !== undefined && j[k.quest] !== undefined
      && j[k.quest]! >= k.from && j[k.quest]! < k.index && this.effectTables?.questFinishing?.get(k.quest)?.has(k.from) === true);
    const right = takesBack(journal);
    if (fighters.length > 0 && right.length > 0 && (failsAlone || !fighters.some((f) => takesBack(f).some((k) => right.some((r) => r.quest === k.quest))))) return true;
    const lines = (this.storyTalkRows.get(id) ?? []).filter(([q, lo, hi]) => at(q) <= hi && (at(q) >= lo || on(journal, q) || ((asked || kills.length === 0) && journal[q] === undefined)));
    const asksLater = (q: string, i: number): boolean => kills.some((r) => r.quest === q && r.from === undefined && (r.asks ?? 0) < i);
    const tooSoon = kills.some((k) => (on(journal, k.quest) || (asked && journal[k.quest] === undefined && !asksLater(k.quest, k.index)))
      && at(k.quest) < (k.from ?? 0) && endings?.get(k.quest)?.has(k.index) !== true) || orders(journal).some(elsewhere);
    // Finding 2332: nobody with a word for them, but every death of theirs still ahead is the failure (Lette, to be cured), and no fighter is on that quest.
    // With `failsAlone` a death asked after only further on does not count (Paur Maston: 130 is the talk about the failure at 90).
    const ahead = orders(journal).filter((k) => !failsAlone || at(k.quest) >= (k.asks ?? 0));
    if (fighters.length > 0 && ahead.length > 0 && ahead.every((k) => k.harm === true) && (failsAlone && this.questItemsCarriedBy(id).length === 0
      || lines.length === 0 && (failsAlone || !ahead.some((k) => fighters.some((f) => on(f, k.quest)))))) return true;
    const errand = (this.storyMouths.get(id) ?? []).some((m) => (this.storyTalkRows.get(m) ?? []).some(([q, , hi]) => on(journal, q) && at(q) <= hi)); // finding 2743
    if (lines.length === 0 && !tooSoon && !errand) return false;
    const theKills = (q: string): boolean => kills.some((k) => k.quest === q) && fighters.some((f) => on(f, q));
    // A quest of the friend's that wants this death itself is no other quest, unless the person has a word for them there right now.
    const ordered = (q: string): boolean => orders(journal).some((k) => k.quest === q);
    if (keepNeeded && errand) return true;
    if (keepNeeded && lines.some(([q, lo]) => on(journal, q) && !theKills(q) && (at(q) >= lo || !ordered(q))) && (asked || this.questItemsCarriedBy(id).length === 0)) return true;
    if (orders(journal).some((k) => !elsewhere(k) && !mute(k) && journal[k.quest]! >= (k.asks ?? 0) && (fighters.some((f) => on(f, k.quest))
      || (k.fails !== true && endings?.get(k.quest)?.has(k.index) !== true && !lines.some(([q, lo]) => q === k.quest && at(q) >= lo))))) return false;
    if (asked || errand) return true;
    const together = (q: string): boolean => on(journal, q) && fighters.some((f) => on(f, q));
    const begins = lines.some(([q, , hi]) => hi === 0 && journal[q] === undefined); // only while they live: 1005
    // Finding 2551: one line in step is not enough: what the fighter's quests do not need would stand still in the friend's.
    // Finding 2549: nor of somebody who has a word for them in a quest under way: they come back for the thing, by a second fight or by talk.
    return (tooSoon || !lines.some(inStep) || !said.every(inStep)) && (begins || lines.some(([q]) => on(journal, q)) || !(this.questItemsCarriedBy(id).length > 0 && Object.keys(journal).some(together)));
  }

  /** OT3-951: speaker-refs.json -- cellKey -> refKey -> record id of every placed NPC whose own
   *  dialogue results cast at or remove a spell from the player (tools/scan-quests.mjs speakerRefs:
   *  Divayth Fyr, the temple healers), in the world's key space. The cure check takes a
   *  conversation's speaker from it, never from the client's `rid`. Unset = no table: no
   *  conversation names a speaker (only the any-speaker results count). */
  private rawSpeakerRefs: Record<string, Record<string, unknown>> | undefined = undefined;
  private speakerRefs = new Map<string, { cell: string; id: string }>();
  setSpeakerRefs(table: Record<string, Record<string, unknown>>): void {
    this.rawSpeakerRefs = table;
    const out = new Map<string, { cell: string; id: string }>();
    for (const [cell, refs] of Object.entries(remapTableKeys(table, this.scanIdxMap) ?? {})) {
      if (!refs || typeof refs !== 'object') continue;
      for (const [r, v] of Object.entries(refs)) {
        if (typeof v === 'string' && v.length > 0 && v.length <= 64) out.set(r, { cell: cell.toLowerCase(), id: v.toLowerCase() });
      }
    }
    this.speakerRefs = out;
  }
  /** Finding 1431: follow-gifts.json -- the lines that make somebody else than their speaker follow the player, and where
   *  those speakers stand (tools/scan-quests.mjs followGifts). Unset = none: only who is talked to can be recruited. */
  private rawFollowGifts: { gives?: unknown; speakers?: unknown } | undefined = undefined;
  private giftSpeakers = new Map<string, string>();
  followGifts: readonly FollowGift[] = [];
  setFollowGifts(table: { gives?: unknown; speakers?: unknown }): void {
    this.rawFollowGifts = table;
    const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => x.toLowerCase()) : []);
    this.followGifts = (Array.isArray(table.gives) ? table.gives as Record<string, unknown>[] : []).filter((g) => typeof g?.speaker === 'string' && typeof g.actor === 'string')
      .map((g) => ({ speaker: String(g.speaker).toLowerCase(), actor: String(g.actor).toLowerCase(),
        ...(typeof g.stage === 'string' && /:\d+$/.test(g.stage) ? { stage: g.stage.toLowerCase(), held: ids(g.held) } : {}) }));
    const out = new Map<string, string>();
    for (const refs of Object.values(remapTableKeys((table.speakers ?? {}) as Record<string, Record<string, unknown>>, this.scanIdxMap) ?? {})) {
      for (const [r, id] of Object.entries(refs ?? {})) if (typeof id === 'string') out.set(r, id.toLowerCase());
    }
    this.giftSpeakers = out;
  }
  giftSpeaker(refKey: string): string | undefined { return this.giftSpeakers.get(refKey); }
  /** OT3-974: ref-souls.json -- cellKey -> refKey -> {id, soul} of every placed object the content
   *  files fill with a soul (tools/scan-quests.mjs refSouls), in the world's key space. A pickup of
   *  one hands its soul to the picker's record (worldstate.ts take). Unset = no table: a content
   *  gem's soul is lost on its honest pickup, as before. */
  private rawRefSouls: Record<string, Record<string, unknown>> | undefined = undefined;
  private refSouls = new Map<string, { id: string; soul: string }>();
  setRefSouls(table: Record<string, Record<string, unknown>>): void {
    this.rawRefSouls = table;
    const out = new Map<string, { id: string; soul: string }>();
    for (const refs of Object.values(remapTableKeys(table, this.scanIdxMap) ?? {})) {
      if (!refs || typeof refs !== 'object') continue;
      for (const [r, v] of Object.entries(refs)) {
        const row = v as { id?: unknown; soul?: unknown } | null;
        if (typeof row?.id === 'string' && typeof row.soul === 'string' && row.id.length > 0 && row.id.length <= 64
          && row.soul.length > 0 && row.soul.length <= 64) out.set(r, { id: row.id.toLowerCase(), soul: row.soul.toLowerCase() });
      }
    }
    this.refSouls = out;
  }
  /** OT3-974: the record id and soul of this placed filled gem; undefined = not one (or no table). */
  refSoul(refKey: string): { id: string; soul: string } | undefined {
    return this.refSouls.get(refKey);
  }
  get refSoulCount(): number { return this.refSouls.size; }
  /** Finding 2511: dear-refs.json -- cellKey -> refKey -> {id, n} of every loose thing of the content worth more than a page's word is
   *  taken for (tools/scan-quests.mjs dearRefs). Unset = no table: a pickup of one explains no gain, as before. */
  private rawDearRefs: Record<string, Record<string, unknown>> | undefined = undefined;
  private dearRefs = new Map<string, { id: string; n: number }>();
  setDearRefs(table: Record<string, Record<string, unknown>>): void {
    this.rawDearRefs = table;
    const out = new Map<string, { id: string; n: number }>();
    for (const refs of Object.values(remapTableKeys(table, this.scanIdxMap) ?? {})) {
      for (const [r, v] of Object.entries(refs ?? {})) {
        const row = v as { id?: unknown; n?: unknown } | null;
        if (typeof row?.id === 'string' && row.id.length > 0 && row.id.length <= 64 && Number.isInteger(row.n) && Number(row.n) >= 1) out.set(r, { id: row.id.toLowerCase(), n: Number(row.n) });
      }
    }
    this.dearRefs = out;
  }
  /** What lies at this placed ref, when it is dear. */
  dearRef(refKey: string): { id: string; n: number } | undefined { return this.dearRefs.get(refKey); }
  get dearRefCount(): number { return this.dearRefs.size; }
  /** Findings 2411, 2412: kept-clicks.json -- cellKey -> refKey -> {id, from?, asks?} of the loose things that a click does not
   *  always pick up (tools/scan-quests.mjs keptClicks). Unset = no table: a click on one is a pickup, as before. */
  private rawKeptClicks: Record<string, Record<string, unknown>> | undefined = undefined;
  private keptClicks = new Map<string, KeptClick>();
  private keptRecords = new Map<string, KeptClick>(); // those with `from`, by record: one a player dropped has the same script
  setKeptClicks(table: Record<string, Record<string, unknown>>): void {
    this.rawKeptClicks = table;
    const out = new Map<string, KeptClick>(), records = new Map<string, KeptClick>();
    for (const refs of Object.values(remapTableKeys(table, this.scanIdxMap) ?? {})) {
      if (refs && typeof refs === 'object') for (const [r, v] of Object.entries(refs)) {
        const row = v as { id?: unknown; from?: unknown; asks?: unknown } | null;
        if (typeof row?.id !== 'string') continue;
        const f = row.from, a = row.asks, k: KeptClick = {};
        if (Array.isArray(f) && typeof f[0] === 'string' && typeof f[1] === 'number' && typeof f[2] === 'number') k.from = { quest: f[0].toLowerCase(), stage: f[1], took: f[2] };
        if (Array.isArray(a) && typeof a[0] === 'string' && typeof a[1] === 'number') k.asks = { quest: a[0].toLowerCase(), stage: a[1] };
        if ((f !== undefined && !k.from) || (a !== undefined && !k.asks)) continue; // a malformed rule is none: "never" would leave the thing there for good
        out.set(r, k);
        if (k.from) records.set(row.id.toLowerCase(), k);
      }
    }
    this.keptClicks = out;
    this.keptRecords = records;
  }
  keptClick(refKey: string): KeptClick | undefined { return this.keptClicks.get(refKey); }
  keptClickOf(recordId: string): KeptClick | undefined { return this.keptRecords.get(recordId.toLowerCase()); }
  get keptClickCount(): number { return this.keptClicks.size; }
  /** OT3-951: the record id of this placed speaker and the cell the content files put it in; undefined = not one (or no table). */
  speakerRef(refKey: string): { cell: string; id: string } | undefined {
    return this.speakerRefs.get(refKey);
  }
  get speakerRefCount(): number { return this.speakerRefs.size; }

  /** OT3-179: stash-chests.json -- cellKey -> refKey -> record id of each rented room's stash
   *  (tools/scan-quests.mjs stashChests), in the world's key space. The operator's `stashes`
   *  ("<cellKey>|<refKey>" in the world's keys, as the wire names them) are added to it. */
  private rawStashChests: Record<string, Record<string, unknown>> | undefined = undefined;
  private stashChests = new Set<string>();
  // OT3-716: a guild member stash's row is {id, faction, rank} (a rented room's is the record id).
  private guildStashes = new Map<string, GuildStash>();
  setStashChests(table: Record<string, Record<string, unknown>>): void {
    this.rawStashChests = table;
    const out = new Set<string>();
    const guild = new Map<string, GuildStash>();
    for (const [cell, refs] of Object.entries(remapTableKeys(table, this.scanIdxMap) ?? {})) {
      if (!refs || typeof refs !== 'object') continue;
      for (const [r, v] of Object.entries(refs as Record<string, unknown>)) {
        const k = `${cell.toLowerCase()}|${r}`;
        out.add(k);
        const g = v as { faction?: unknown; rank?: unknown } | null;
        if (g && typeof g === 'object' && typeof g.faction === 'string' && g.faction !== '') {
          guild.set(k, { faction: g.faction.toLowerCase(), rank: typeof g.rank === 'number' && Number.isInteger(g.rank) && g.rank > 0 ? g.rank : 0 });
        }
      }
    }
    this.stashChests = out;
    this.guildStashes = guild;
  }
  get stashChestCount(): number { return this.stashChests.size; }
  get guildStashCount(): number { return this.guildStashes.size; }
  /** OT3-716: the faction (and content rank, 0-based) whose members a guild stash is for;
   *  undefined for a rented room's stash, the operator's own and any other container. */
  guildStash(cellKey: string, refKey: string): GuildStash | undefined {
    return this.guildStashes.get(`${cellKey}|${refKey}`.toLowerCase());
  }
  isStash(cellKey: string, refKey: string): boolean {
    const k = `${cellKey}|${refKey}`.toLowerCase();
    return this.stashChests.has(k) || this.stashes.has(k);
  }

  // OT3-278: THE SCANNER'S FILE INDEX IS NOT THE ENGINE'S. scan-quests.mjs keys a ref
  // "c:<refnum>:<i>" with i its position among the .esm/.esp/.omwaddon files it read; the
  // engine's contentFile index counts its whole content list, which starts with the implicit
  // builtin.omwscripts (and may hold more .omwscripts). On retail Morrowind.esm is 0 in the
  // tables and 1 on the wire (Fargoth: c:128964:0 vs c:128964:1), so no ref was ever
  // phase-relevant and every quest effect took the shared path. adoptContentList maps the
  // tables into the world's list: by file name when the scan wrote phase-load-order.json, else
  // the i-th content plugin of the list (exact when the data dir held the world's plugins).
  private rawPhaseRefs: Record<string, Record<string, { id?: unknown; stages?: unknown }>> = {};
  /** phase-refs.json in the world's key space (as scanned until a list is adopted). */
  private phaseRefTable: Record<string, Record<string, { id?: unknown; stages?: unknown; ops?: unknown }>> = {};
  /** OT3-265: the re-keyed phase-refs rows, for readers that need more than the key set (soakfacts). */
  phaseRefRows(): Readonly<Record<string, Record<string, { id?: unknown; stages?: unknown; ops?: unknown }>>> { return this.phaseRefTable; }
  /** True once a content list re-keyed the tables (false = keys still in the scanner's space). */
  get contentListAdopted(): boolean { return this.scanIdxMap !== undefined; }
  private rawPhaseLocks: Record<string, Record<string, { level?: unknown; key?: unknown; trap?: unknown }>> = {};
  /** The scanner's content file names in its index order (phase-load-order.json); undefined = old tables. */
  scanOrder: string[] | undefined = undefined;
  /** effectTables.stageLocals as scanned (finding 1002). */
  private rawStageLocals: ReadonlyMap<string, string[]> | undefined = undefined;
  /** scanner file index -> the world's contentFile index; undefined = no list yet (keys as scanned). */
  private scanIdxMap: Map<number, number> | undefined = undefined;

  /** The world's content list (names in contentFile order): re-key the phase tables into it. True = the keys changed. */
  adoptContentList(names: readonly string[]): boolean {
    this.verifyStamp(names, 'content_list');
    const map = scanIndexMap(this.scanOrder, names);
    const same = this.scanIdxMap !== undefined && map.size === this.scanIdxMap.size
      && [...map].every(([k, v]) => this.scanIdxMap!.get(k) === v);
    if (same) return false;
    this.scanIdxMap = map;
    this.setPhaseRefs(this.rawPhaseRefs);
    this.setPhaseLocks(this.rawPhaseLocks);
    this.setRefPositions(this.rawRefPositions);
    if (this.rawOrganicLoot !== undefined) this.setOrganicLoot(this.rawOrganicLoot); // OT3-1607
    if (this.rawEvidenceChests) this.setEvidenceChests(this.rawEvidenceChests); // OT3-574
    if (this.rawGuardRefs) this.setGuardRefs(this.rawGuardRefs); // OT3-780
    if (this.rawMemberReads) this.setMemberReads(this.rawMemberReads); // finding 117 (OT3-1580)
    if (this.rawMemberWrites) this.setMemberWrites(this.rawMemberWrites); // finding 130 (OT3-1594)
    if (this.rawContainerReads) this.setContainerReads(this.rawContainerReads); // finding 498 (OT3-1882)
    if (this.rawClientLocalRefs) this.setClientLocalRefs(this.rawClientLocalRefs); // finding 185
    this.placeMovedAway(); // finding 2761
    if (this.rawActorHomes) this.setActorHomes(this.rawActorHomes); // OT3-1063 (finding 048)
    if (this.rawVictimRefs) this.setVictimRefs(this.rawVictimRefs); // finding 1802
    if (this.rawBlessingRefs) this.setBlessingRefs(this.rawBlessingRefs); // OT3-945
    if (this.rawMenuLocals) this.setMenuLocals(this.rawMenuLocals); // finding 171
    if (this.rawStatRaiseRefs) this.setStatRaiseRefs(this.rawStatRaiseRefs); // finding 192
    if (this.rawSpeakerRefs) this.setSpeakerRefs(this.rawSpeakerRefs); // OT3-951
    if (this.rawRefSouls) this.setRefSouls(this.rawRefSouls); // OT3-974
    if (this.rawDearRefs) this.setDearRefs(this.rawDearRefs); // finding 2511
    if (this.rawKeptClicks) this.setKeptClicks(this.rawKeptClicks); // finding 2411
    if (this.rawFollowGifts) this.setFollowGifts(this.rawFollowGifts); // finding 1431
    if (this.rawStashChests) this.setStashChests(this.rawStashChests); // OT3-179
    // Finding 1002: the credited locals name their object too (`state@c:14127:1`, finding 395).
    if (this.effectTables?.stageLocals) {
      this.rawStageLocals ??= this.effectTables.stageLocals;
      this.effectTables.stageLocals = remapStageLocals(this.rawStageLocals, map);
    }
    if (this.phaseRefCount > 0 || this.phaseLockCount > 0) {
      log('info', 'content_table.phase_rekeyed', { map: Object.fromEntries(map), byName: this.scanOrder !== undefined, refs: this.phaseRefCount });
    }
    return true;
  }

  /** OT3-265: can some quest change this ref? (false for everything without a table) */
  isPhaseRef(cellKey: string, refKey: string): boolean {
    return this.phaseRefs.get(cellKey.toLowerCase())?.has(refKey) === true;
  }

  /** The record id of a phase-relevant ref, as the scanner saw it. */
  phaseRefId(cellKey: string, refKey: string): string | undefined {
    return this.phaseRefIds.get(`${cellKey.toLowerCase()}|${refKey}`);
  }

  /** Finding 1570: the refs of this cell whose own script hides them on a fresh journal (OT3-794:
   *  EffectTables.baseSelfDisabled, read from the scripts' own conditions), in the server's index space.
   *  Finding 1498: in the cell they are placed in only. A cell a quest moves one to lists it too (`home`), and hidden
   *  by that cell's record it was gone for the one whose quest had moved it there. */
  selfHiddenRefs(cellKey: string): readonly string[] {
    const hidden = this.effectTables?.baseSelfDisabled;
    if (!hidden || hidden.size === 0 || !this.contentListAdopted) return []; // the scanner's own keys would name other objects
    return [...(this.phaseRefs.get(cellKey.toLowerCase()) ?? [])].filter((r) => hidden.has(this.phaseRefId(cellKey, r) ?? '') && !this.phaseRefMovedIn.has(`${cellKey.toLowerCase()}|${r}`));
  }

  /** Finding 1498: an object that hides itself (selfHiddenRefs), placed in another cell than this one. */
  selfHiddenElsewhere(cellKey: string, refKey: string): boolean {
    const home = this.contentListAdopted ? this.phaseRefPlacedIn.get(refKey) : undefined;
    return home !== undefined && home !== cellKey.toLowerCase() && this.effectTables?.baseSelfDisabled.has(this.phaseRefId(home, refKey) ?? '') === true;
  }

  /** Finding 941: the objects whose own client-class script hides them once a conversation says so
   *  (script-classes.json `talk-gate`: slaveScript, finding 641), by record id. */
  private talkGated = new Set<string>();

  /** Finding 941: does this ref only ever hide itself, for the character who talked to it? */
  hidesAfterTalk(cellKey: string, refKey: string): boolean {
    const id = this.phaseRefId(cellKey, refKey);
    return id !== undefined && this.talkGated.has(id.toLowerCase());
  }

  /** Finding 496: the quests whose stages change this ref (phase-refs.json `stages`; [] without a table). */
  phaseRefQuests(cellKey: string, refKey: string): string[] {
    return [...new Set((this.phaseRefStages.get(`${cellKey.toLowerCase()}|${refKey}`) ?? []).map((s) => s.slice(0, s.lastIndexOf(':'))))];
  }

  /** OT3-445: how many refs of this cell some quest can change (0 without a table). */
  phaseRefCountIn(cellKey: string): number {
    return this.phaseRefs.get(cellKey.toLowerCase())?.size ?? 0;
  }

  get phaseRefCount(): number {
    let n = 0;
    for (const s of this.phaseRefs.values()) n += s.size;
    return n;
  }

  /** Finding 567: is `actor`'s death still to come in a quest this character has begun (story-kills.json)? Journal keyed lower case. */
  /** `have`: how many of them the character has killed; a stage that asks for no more than that wants nothing (finding 1470). */
  killAhead(actor: string, journal: Readonly<Record<string, number>>, have = 0): boolean {
    return (this.storyKills.get(actor.toLowerCase()) ?? []).some((k) => have < (k.n ?? 1) && journal[k.quest] !== undefined && journal[k.quest]! < k.index
      && journal[k.quest]! >= Math.max(k.from ?? 0, k.asks ?? 0)); // a death that writes nothing yet is of no use to them
  }

  /** OT3-164: the game data's kill stages (tools/scan-quests.mjs story-kills.json). */
  setStoryKills(table: Record<string, { quest?: string; index?: number; source?: string; from?: number; asks?: number; n?: number; fails?: boolean; harm?: boolean; sure?: boolean; mute?: number[]; place?: string; by?: string; reward?: string }[]>): void {
    this.rewardKills = new Set(Object.entries(table).filter(([, ks]) => ks.some((k) => typeof k?.reward === 'string')).map(([a]) => a.toLowerCase()));
    this.deathScripts = new Map();
    this.deathScriptOf = new Map();
    this.sureDeathOf = new Map(Object.entries(table).flatMap(([a, ks]) => {
      const sure = ks.flatMap((k) => (k?.sure === true && k.fails !== true && k.harm !== true && typeof k.quest === 'string' && typeof k.index === 'number' ? [[k.quest.toLowerCase(), k.index] as const] : []));
      return sure.length > 0 ? [[a.toLowerCase(), sure] as const] : [];
    }));
    for (const [a, ks] of Object.entries(table)) for (const k of ks) { // finding 1430
      if (typeof k?.quest !== 'string' || typeof k.index !== 'number' || typeof k.source !== 'string' || !k.source.startsWith('script:')) continue;
      const id = a.toLowerCase(), s = k.source.slice(7).toLowerCase(), q = k.quest.toLowerCase();
      const add = (m: Map<string, DeathStages>, key: string): void => {
        const row = m.get(key) ?? { quests: new Map<string, Set<number>>(), recs: [] };
        row.quests.set(q, (row.quests.get(q) ?? new Set<number>()).add(k.index!));
        (row.from ??= new Map()).set(q, Math.min(row.from.get(q) ?? Infinity, k.from ?? 0));
        if (!row.recs.includes(id)) row.recs.push(id);
        m.set(key, row);
      };
      add(this.deathScripts, s);
      add(this.deathScriptOf, id);
    }
    for (const row of [...this.deathScripts.values(), ...this.deathScriptOf.values()]) {
      const asked = row.recs.flatMap((a) => table[a] ?? []).filter((k) => typeof k?.quest === 'string' && typeof k.index === 'number' && k.source?.startsWith('info:') && !row.quests.has(k.quest.toLowerCase()));
      if (asked.length > 0) row.asked = asked.map((k) => [k.quest!.toLowerCase(), k.index!]);
    }
    this.storyKills = new Map(Object.entries(table).map(([a, ks]) =>
      [a.toLowerCase(), ks.flatMap((k) => (typeof k?.quest === 'string' && typeof k.index === 'number' && Number.isFinite(k.index)
        ? [{ quest: k.quest.toLowerCase(), index: k.index, ...(typeof k.from === 'number' ? { from: k.from } : {}), ...(typeof k.asks === 'number' ? { asks: k.asks } : {}), ...(typeof k.n === 'number' ? { n: k.n } : {}), ...(k.fails === true ? { fails: true as const } : {}), ...(k.harm === true ? { harm: true as const } : {}), ...(Array.isArray(k.mute) ? { mute: k.mute.filter((i) => typeof i === 'number') } : {}), ...(typeof k.by === 'string' ? { by: k.by.toLowerCase() } : {}), ...(typeof k.place === 'string' ? { place: k.place.toLowerCase() } : {}) }] : []))]));
  }

  /** Finding 1430: what a script writes to the journal when an actor dies, by script id and by actor. */
  private deathScripts = new Map<string, DeathStages>();
  private deathScriptOf = new Map<string, DeathStages>();
  deathStagesOf(actor: string): DeathStages | undefined { return this.deathScriptOf.get(actor.toLowerCase()); }
  /** Finding 2595: the stages `actor`'s own script writes at every death, whatever else is true; not those that only end a quest badly. */
  private sureDeathOf = new Map<string, readonly (readonly [string, number])[]>();
  sureDeathStages(actor: string): readonly (readonly [string, number])[] { return this.sureDeathOf.get(actor.toLowerCase()) ?? []; }
  /** The same for the script on a placed ref (client-local-refs.json); not one that has to show its object itself (1410). */
  deathStagesAt(refKey: string): DeathStages | undefined {
    return this.wakesByItself(refKey) ? undefined : this.deathScripts.get(this.clientLocalScripts.get(refKey) ?? '');
  }

  /** Finding 2270: is no death of `actor` still ahead in this journal anybody's wish: each only ends its quest badly (BM_Beasts 105), or its quest
   *  is over (Ragash gra-Shuzgub, brought home at IL_RescueRagash 100; killed after that: 200)? talkAhead asks the same of a line. */
  nobodysQuarry(actor: string, journal: Readonly<Record<string, number>>): boolean {
    const ahead = (this.storyKills.get(actor.toLowerCase()) ?? []).filter((k) => (journal[k.quest] ?? Infinity) < k.index && journal[k.quest]! >= Math.max(k.from ?? 0, k.asks ?? 0));
    return ahead.length > 0 && this.questItemsCarriedBy(actor).length === 0
      && ahead.every((k) => k.fails === true || this.effectTables?.questFinishing?.get(k.quest)?.has(journal[k.quest]!) === true);
  }

  /** OT3-511: does the game data reach any quest stage through `actor`'s death (a Dead filter, a
   *  GetDeadCount gate or an OnDeath block that sets a stage)? Such an actor matters to a story
   *  even when no script references its ref (HR_MudcrabNest's mudcrab_hrmudcrabnest). So does one
   *  whose kill a script rewards with an item and no stage (finding 500: Koal Cave's Dreugh Warlord). */
  hasKillStage(actor: string): boolean {
    return (this.storyKills.get(actor.toLowerCase())?.length ?? 0) > 0 || this.rewardKills.has(actor.toLowerCase());
  }

  /** Finding 691/694: does `actor`'s own death script pay or move the character who killed it, or
   *  count the kill in a story global, or does an object a player uses ask for that kill? (false for everything without a script-classes table) */
  hasDeathStory(actor: string): boolean {
    return this.deathStory.has(actor.toLowerCase());
  }

  /** Does this ref, or this actor's death, belong to a character's quest rather than to the open world?
   *  OT3-270: a phase-relevant ref or a story actor. OT3-511: an actor whose death a quest stage needs.
   *  Finding 632: and one whose own OnDeath counts a global kept per character (Aesliip's ten frost
   *  atronachs: `set deaddaedra to deaddaedra + 1`, and the tenth writes the journal), or whose own
   *  death script pays or moves its killer (finding 691: Lord Dregas Volar), or whom a line sets others on
   *  (finding 626: Athyn Sarethi, set upon in HR_GuardSarethi), or a quest's script (finding 638: the
   *  Skaal guards in BM_SkaalAttack, the plaza guards the fabricants attack in TR_MHAttack).
   *  Finding 1849: or one who carries a thing a quest asks for (Dahrk Mezalf's ring, Sul-Senipul's bow). */
  storyRelevant(cellKey: string, refKey: string, recordId: string | undefined): boolean {
    return this.isPhaseRef(cellKey, refKey)
      || (recordId !== undefined && (this.storyActors.has(recordId) || this.hasKillStage(recordId) || this.hasDeathStory(recordId) || this.countsForCharacter(recordId)
        || this.inDialogueFight(recordId) || this.scriptFighters.has(recordId.toLowerCase()) || this.questItemsCarriedBy(recordId).length > 0));
  }

  /** Finding 638: does a quest's own script set somebody on this actor, or this actor on somebody? */
  setOnByScript(actor: string): boolean { return this.scriptFighters.has(actor.toLowerCase()); }

  countsForCharacter(actor: string): boolean {
    const set = this.onDeathGlobals.get(actor.toLowerCase());
    return set !== undefined && [...set].some((g) => this.storyGlobals?.has(g) === true);
  }

  /** OT3-292: is stage `quest:index` one the game data reaches through `actor`'s death? */
  isKillStage(actor: string, quest: string, index: number): boolean {
    const q = quest.toLowerCase();
    return (this.storyKills.get(actor.toLowerCase()) ?? []).some((k) => k.quest === q && k.index === index);
  }
  /** Finding 1554: does a write of `name` say that `actor`'s death was read? One that only deaths write, if its script has such a one. */
  countsDeathOf(actor: string, name: string): boolean {
    const set = this.onDeathGlobals.get(actor.toLowerCase()), n = name.toLowerCase();
    return set?.has(n) === true && (!this.otherGlobals.has(n) || [...set].every((g) => this.otherGlobals.has(g)));
  }
  /** Finding 1555: the global that only goes up with such deaths, one for each (`huntersdead`): it proves that one was read. */
  deathCounterOf(actor: string): string | undefined {
    return [...this.onDeathGlobals.get(actor.toLowerCase()) ?? []].find((g) => !this.otherGlobals.has(g));
  }
  /** Finding 1554: does `actor`'s own OnDeath do something for one character, and write no stage the scan sees? */
  deathDoesMore(actor: string): boolean {
    return this.deathStagesOf(actor) === undefined && (this.countsForCharacter(actor) || this.ownDeathStory.has(actor.toLowerCase()));
  }
  /** OT3-319: does an OnDeath script on `actor` give the player this kind of effect? */
  isKillEffect(actor: string, kind: OnDeathKind): boolean {
    return this.onDeathKinds.get(actor.toLowerCase())?.has(kind) === true;
  }
  /** OT3-616: does an OnDeath script on `actor` add `spell` to the player? 'exact': the script
   *  names it; 'coarse': it adds some spell (an older table); false: no. */
  isKillSpell(actor: string, spell: string): 'exact' | 'coarse' | false {
    const s = this.onDeathSpells.get(actor.toLowerCase());
    if (s === undefined) return false;
    if (s === 'any') return 'coarse';
    return s.has(spell.toLowerCase()) ? 'exact' : false;
  }
  /** OT3-292: does an OnDeath script on `actor` write global `name`? */
  isKillGlobal(actor: string, name: string): boolean {
    return this.onDeathGlobals.get(actor.toLowerCase())?.has(name.toLowerCase()) === true;
  }

  /**
   * OT3-164: which story actors each player may hurt. `players` holds EVERY human given (an
   * empty list = may hurt none), so the peer can tell a human's avatar from an NPC attacker.
   * PER CHARACTER: only the character's OWN journal counts (a party member's quest does not
   * license them). A game-data kill stage licenses while the character is on that quest and
   * still below the stage the death reaches; an operator-listed quest licenses once started.
   */
  storyLicence(humans: { id: number; journal: Record<string, number> }[]):
    { actors: string[]; players: Record<number, string[]> } {
    const players: Record<number, string[]> = {};
    for (const h of humans) {
      const j = new Map(Object.entries(h.journal).map(([q, i]) => [q.toLowerCase(), i]));
      players[h.id] = [...this.storyActors].filter(([id, qs]) =>
        qs.some((q) => j.has(q))
        || (this.storyKills.get(id) ?? []).some((k) => { const have = j.get(k.quest); return have !== undefined && have < k.index; }),
      ).map(([id]) => id);
    }
    return { actors: [...this.storyActors.keys()], players };
  }

  // An engine-minted record (a brewed potion, an enchanted item: "Generated:0x1", "$dynamic3")
  // has no content id to check, so it always passes.
  isKnownItem(recordId: string): boolean {
    if (!this.items || recordId.startsWith('$') || recordId.startsWith('Generated:')) return true;
    return this.items.has(recordId.toLowerCase());
  }

  // A content spell's bounds; undefined for an id the table does not have (or no table).
  spellBounds(id: string): { mag: number; dur: number } | undefined {
    return this.doc.spells?.[id.toLowerCase()];
  }

  // OT3-322: the SPEL record's type (0 spell, 1 ability, 2 blight, 3 disease, 4 curse, 5 power);
  // undefined for an unknown id or a table built before the type was recorded.
  spellType(id: string): number | undefined {
    const t = this.doc.spells?.[id.toLowerCase()]?.t;
    return typeof t === 'number' ? t : undefined;
  }

  /** Casting it spends no magicka: a power, or (finding 1874) a spell the game gives the cost 0. */
  castsFree(id: string): boolean {
    return this.spellType(id) === 5 || this.doc.spells?.[id.toLowerCase()]?.free === true;
  }

  // OT3-322: what an id's magic does ([effect, attribute] pairs). undefined = the table does not
  // know (an older table, a custom record, an unknown id): the cure check falls back to "a cause
  // of this kind happened".
  effectsOf(id: string): [number, number][] | undefined {
    return ownOf(this.doc.effects, id);
  }
  hasEffects(): boolean { return this.doc.effects !== undefined; }
  /** OT3-946: is this a content item whose constant-effect enchantment cures (its effects: effectsOf)? */
  isConstantCure(id: string): boolean {
    return this.doc.constantCures?.some((x) => x === id.toLowerCase()) === true;
  }
  /** Finding 1870: what a content potion, spell or enchanted item adds to the magicka maximum. */
  magickaRaise(id: string): MagickaRaise | undefined {
    const r = ownOf(this.doc.magickaRaises, id);
    return r && { int: r[0], mult: r[1], worn: r[2] === 1 };
  }
  /** Finding 055: the actors a dialogue result of `speaker` may set on `target` (dialogueFights);
   *  empty when the data has no such line (or the table predates it). */
  dialogueFightActors(speaker: string, target: string): string[] {
    const sp = speaker.toLowerCase(), tg = target.toLowerCase();
    const rows = Array.isArray(this.doc.dialogueFights) ? this.doc.dialogueFights : [];
    const out: string[] = [];
    for (const r of rows) {
      if (!Array.isArray(r) || r.length !== 3 || !r.every((x) => typeof x === 'string')) continue;
      if ((r[0] === sp || r[0] === '*') && r[2] === tg && !out.includes(r[1])) out.push(r[1]);
    }
    return out;
  }
  /** Finding 1375: the actors a dialogue result of `speaker` has cast `spell` at the player
   *  (dialogueCasts); empty when the data has no such line (or the table predates it). */
  dialogueCastActors(speaker: string, spell: string): string[] {
    const sp = speaker.toLowerCase(), id = spell.toLowerCase();
    const rows = Array.isArray(this.doc.dialogueCasts) ? this.doc.dialogueCasts : [];
    const out: string[] = [];
    for (const r of rows) {
      if (!Array.isArray(r) || r.length !== 3 || !r.every((x) => typeof x === 'string')) continue;
      if ((r[0] === sp || r[0] === '*') && r[2] === id && !out.includes(r[1])) out.push(r[1]);
    }
    return out;
  }
  /** Finding 1379: the quests of `speaker`'s lines that set `actor` on the player once and for all (questAttacks). */
  questAttackQuests(speaker: string, actor: string): string[] {
    const sp = speaker.toLowerCase(), ac = actor.toLowerCase();
    const rows = Array.isArray(this.doc.questAttacks) ? this.doc.questAttacks : [];
    return [...new Set(rows.filter((r) => Array.isArray(r) && (r[0] === sp || r[0] === '*') && r[1] === ac && typeof r[2] === 'string').map((r) => r[2]))];
  }
  /** Finding 2546: this one's own words set them on the player and write a stage. Has the character with this journal heard them, or gone past them
   *  another way? Undefined: nobody like that (or a table from before the stage was in it). */
  attackWordsOver(recordId: string, journal: Record<string, number> | undefined): boolean | undefined {
    const id = recordId.toLowerCase(), all = Array.isArray(this.doc.questAttacks) ? this.doc.questAttacks : [];
    const rows = all.filter((r) => Array.isArray(r) && r[0] === id && r[1] === id && typeof r[2] === 'string' && Number(r[3]) > 0);
    if (rows.length === 0) return undefined;
    return rows.some((r) => Object.entries(journal ?? {}).some(([q, i]) => q.toLowerCase() === r[2] && i >= Number(r[3])));
  }
  /** Finding 626: does a dialogue result set this actor on another NPC, or another NPC on it (dialogueFights)?
   *  Its death there is a quest's: dead for the characters whose fight it was, back for the others soon. */
  inDialogueFight(recordId: string): boolean {
    const id = recordId.toLowerCase();
    const rows = Array.isArray(this.doc.dialogueFights) ? this.doc.dialogueFights : [];
    return rows.some((r) => Array.isArray(r) && r.length === 3 && (r[1] === id || r[2] === id));
  }
  /** Finding 056: the actors whose calm `script` may order: a 'stopcombat' line, or a 'fight' line
   *  setting exactly `fight`. Empty when the data has none (or the table predates it). */
  dialogueCalmActors(script: string, what: 'stopcombat' | 'fight', fight = 0): string[] {
    const sc = script.toLowerCase();
    const rows = Array.isArray(this.doc.dialogueCalms) ? this.doc.dialogueCalms : [];
    const out: string[] = [];
    for (const r of rows) {
      if (!Array.isArray(r) || r.length !== 4 || typeof r[0] !== 'string' || typeof r[1] !== 'string' || typeof r[3] !== 'number') continue;
      if (r[0] !== sc || r[2] !== what || (what === 'fight' && r[3] !== fight) || out.includes(r[1])) continue;
      out.push(r[1]);
    }
    return out;
  }
  dialogueEffects(speaker: string): [number, number][] | undefined {
    const d = this.doc.dialogueEffects;
    if (!d) return undefined;
    return [...(ownOf(d, speaker) ?? []), ...(ownOf(d, '*') ?? [])];
  }
  /** OT3-581: what magic costs (recordschema.ts MagicCosts); undefined = no table section. */
  magicCosts(): MagicCosts | undefined {
    const m = this.doc.magic;
    if (!m?.costs || Object.keys(m.costs).length === 0) return undefined;
    const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
    return { costs: m.costs, fEffectCostMult: num(m.fEffectCostMult, 0.5),
      fEnchantmentConstantDurationMult: num(m.fEnchantmentConstantDurationMult, 100), fEnchantmentMult: num(m.fEnchantmentMult, 0.1),
      ...(m.enchantCaps && Object.keys(m.enchantCaps).length > 0 ? { enchantCaps: m.enchantCaps, enchantCapMax: m.enchantCapMax ?? {} } : {}) };
  }
  itemMax(id: string): { h?: number; ch?: number } | undefined {
    return ownOf(this.doc.itemMax, id);
  }
  /** OT3-973: the client-only-wear kind of this item record (#233 `own`): 'Lockpick', 'Probe',
   *  'Repair' or 'Light'; undefined = none of those; 'unchecked' = the table has no such section. */
  ownKind(id: string): string | undefined | 'unchecked' {
    if (!this.doc.ownKinds || Object.keys(this.doc.ownKinds).length === 0) return 'unchecked';
    return ownOf(this.doc.ownKinds, id);
  }
  /** OT3-585: an item record's base value; undefined = the table carries no values (one built
   *  before the generator wrote them) or does not know this id. */
  itemValue(id: string): number | undefined {
    const v = ownOf(this.doc.itemValues, id);
    return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined;
  }

  // OT3-278: the faction's rank count, or undefined for an id no content defines. A table built
  // before factions were recorded checks nothing (every id passes, with no rank bound).
  factionRanks(id: string): number | undefined | 'unchecked' {
    if (!this.doc.factions) return 'unchecked';
    return this.doc.factions[id.toLowerCase()];
  }

  /** Finding 621: how many ranks one conversation may raise in this faction (1 to 20). */
  factionSteps(id: string): number {
    const n = this.doc.factionSteps?.[id.toLowerCase()];
    return typeof n === 'number' && Number.isInteger(n) && n > 1 && n <= 20 ? n : 1;
  }

  // Engine-minted ids pass, as for items; a custom (spellmaker) record is the RecordStore's to judge.
  /** OT3-278 (wire F5): undefined = no table (unchecked). */
  knownRace(id: string): boolean | undefined { return this.doc.races ? this.doc.races[id.toLowerCase()] !== undefined : undefined; }
  knownClass(id: string): boolean | undefined { return this.doc.classes ? this.doc.classes[id.toLowerCase()] !== undefined : undefined; }

  isKnownSpell(id: string): boolean {
    if (!this.doc.spells || id.startsWith('$') || id.startsWith('Generated:')) return true;
    return id.toLowerCase() in this.doc.spells;
  }

  // The highest base attributes and skills chargen can produce for this race/sex/class:
  // race base +10 per favoured attribute; skill 5 misc, 15 minor, 30 major, +5 in the class's
  // specialization, plus the race bonus. undefined = race or class unknown (no check).
  // OT3-1090: plus the race's and birthsign's abilities' Fortify Attribute (OpenMW makes them base).
  chargenCeiling(pick: ChargenPick): { attributes: Record<string, number>; skills: Record<string, number> } | undefined {
    const race = this.doc.races?.[pick.race.toLowerCase()];
    const cls = pick.classSpec
      ? { attributes: pick.classSpec.attributes, specialization: SPECS.indexOf(pick.classSpec.specialization),
          major: pick.classSpec.majorSkills, minor: pick.classSpec.minorSkills }
      : this.doc.classes?.[pick.class.toLowerCase()];
    if (!race || !cls) return undefined;
    const attributes = { ...(pick.isMale ? race.male : race.female) };
    for (const a of cls.attributes) if (attributes[a] !== undefined) attributes[a] = attributes[a]! + 10;
    for (const [a, n] of Object.entries(this.abilityAttributes(race.spells, pick.birthsign))) {
      if (attributes[a] !== undefined) attributes[a] = attributes[a]! + n;
    }
    const skills: Record<string, number> = {};
    SKILLS.forEach((s, i) => {
      const base = cls.major.includes(s) ? 30 : cls.minor.includes(s) ? 15 : 5;
      skills[s] = base + (Math.floor(i / 9) === cls.specialization ? 5 : 0) + (race.skills[s] ?? 0);
    });
    return { attributes, skills };
  }

  /** OT3-1063 finding 063: what creation's abilities (the race's and the birthsign's) add to base
   *  attributes for this pick; undefined = race unknown (no table to judge by). */
  creationFortify(pick: ChargenPick): Record<string, number> | undefined {
    const race = this.doc.races?.[pick.race.toLowerCase()];
    return race ? this.abilityAttributes(race.spells, pick.birthsign) : undefined;
  }

  /** OT3-1414: the ids (lowercase) of the abilities creation itself grants this pick: the race's
   *  spells and the birthsign's. undefined = race unknown. The relog scan treats every other ability
   *  in a spellbook as learned. */
  creationAbilityIds(pick: ChargenPick): string[] | undefined {
    const race = this.doc.races?.[pick.race.toLowerCase()];
    if (!race) return undefined;
    const sign = pick.birthsign?.toLowerCase();
    return [...(race.spells ?? []), ...(sign ? (this.doc.birthsigns?.[sign] ?? []) : [])].map((s) => s.toLowerCase());
  }

  /** OT3-1090: what the race's and the birthsign's abilities add to base attributes. */
  abilityAttributes(raceSpells: string[] | undefined, birthsign: string | undefined): Record<string, number> {
    const out: Record<string, number> = {};
    const sign = birthsign?.toLowerCase();
    const add = (ids: readonly string[]) => {
      for (const raw of ids) {
        const id = raw.toLowerCase();
        const sp = this.doc.spells?.[id] as { mag?: number; t?: number } | undefined;
        if (!sp || sp.t !== SPELL_ABILITY) continue;
        for (const [eff, attr] of (this.doc.effects?.[id] ?? []) as [number, number][]) {
          const name = ATTR_NAMES[attr];
          if (eff === FORTIFY_ATTRIBUTE && name) out[name] = (out[name] ?? 0) + (sp.mag ?? 0);
        }
      }
    };
    if (raceSpells) add(raceSpells);
    if (sign && this.doc.birthsigns) add(this.doc.birthsigns[sign] ?? []);
    else if (sign) for (const [a, n] of Object.entries(DEFAULT_BIRTHSIGN_ATTRS[sign] ?? {})) out[a] = (out[a] ?? 0) + n;
    return out;
  }

  /** OT3-278: the quest items an actor record carries (questCarriers), lowercased; [] = none. */
  /** Finding 1389: the stages of the lines in which this actor hands this item to the player; undefined: it never does. */
  handOverStages(recordId: string, item: string): string[] | undefined {
    const row = this.doc.handsOver?.[recordId.toLowerCase()]?.[item.toLowerCase()];
    return Array.isArray(row) ? row.filter((s) => typeof s === 'string') : undefined;
  }
  questItemsCarriedBy(recordId: string): string[] {
    const list = this.doc.questCarriers?.[recordId.toLowerCase()];
    const own = Array.isArray(list) ? list.filter((i) => typeof i === 'string').map((i) => i.toLowerCase()) : [];
    const more = PAID_WITH[recordId.toLowerCase()]; // finding 2468: after its key
    return more && own.includes(more[0]) && !own.includes(more[1]) ? [...own, more[1]] : own;
  }
  /** Finding 2468: the item this one is paid together with, or undefined: it is paid for itself. */
  paidWith(recordId: string, item: string): string | undefined {
    const more = PAID_WITH[recordId.toLowerCase()];
    return more?.[1] === item.toLowerCase() ? more[0] : undefined;
  }

  /** Finding 1849: does a quest this character has begun still ask for a thing this actor carries, and they have none? */
  thingAhead(actor: string, journal: Readonly<Record<string, number>>, has: (item: string) => boolean): boolean {
    return this.questItemsCarriedBy(actor).some((item) => {
      const rows = this.doc.itemAsks?.[item];
      return Array.isArray(rows) && rows.some(([q, index, from]) => journal[q] !== undefined && journal[q]! >= from && journal[q]! < index) && !has(item);
    });
  }

  isQuestItem(recordId: string): boolean {
    return this.questItems.has(recordId.toLowerCase());
  }

  isUniqueActor(recordId: string): boolean {
    return this.uniqueActors.has(recordId.toLowerCase());
  }

  isNotableItem(recordId: string): boolean {
    return this.notableItems.has(recordId.toLowerCase());
  }

  // <dataDir>/content-table.json, else the vanilla defaults. A malformed file is loud and
  // falls back rather than taking the world down: the rules it feeds are gameplay, not
  // safety, and a world that refuses to boot over a mod list is worse than a permissive one.
  static async load(dataDir: string, phaseDir?: string, opts: { personalDayCounters?: boolean } = {}): Promise<ContentTable> {
    const table = await ContentTable.loadDoc(dataDir, phaseDir);
    table.personalDayCounters = opts.personalDayCounters === true; // OT3-777
    if (phaseDir) {
      // OT3-278 (tables): the set's stamp. Unstamped = built before stamps existed: loud, but run.
      const { stamp, error } = readStamp(phaseDir);
      table.stamp = stamp;
      if (error) log('error', 'content_table.bad_stamp', { dir: phaseDir, error, fix: 'regenerate the tables (tools/build-tables.sh)' });
      else if (!stamp && existsSync(join(phaseDir, 'phase-refs.json'))) {
        log('error', 'content_table.unstamped', { dir: phaseDir,
          impact: 'nothing can tell whether these tables fit this world\'s content list, edition or server version',
          fix: 'regenerate them with tools/build-tables.sh (or rebuild the peer image with --build-context mwdata)' });
      } else if (stamp) {
        log('info', 'content_table.stamp', { schema: stamp.schema, tool: stamp.tool, builtAt: stamp.builtAt, encoding: stamp.encoding, content: stamp.content.map((c) => c.name) });
        table.setStampProblems(checkSchema(stamp), 'boot');
      }
      // OT3-278: the tables are generated from the game data (tools/build-phase-tables.sh) and are
      // absent from an image built without `--build-context mwdata=...`. Every file below is
      // optional on its own, so their absence used to be SILENT, while the per-character world
      // (facts, locks, story kills, the quest effect check) quietly fell back to shared state.
      const missing = PHASE_TABLE_FILES.filter((f) => !existsSync(join(phaseDir, f)));
      if (missing.length === PHASE_TABLE_FILES.length) {
        log('error', 'content_table.phase_tables_missing', { dir: phaseDir, missing,
          impact: 'no per-character world: quest effects, locks and story kills stay SHARED and nothing is checked',
          fix: 'build the image with --build-context mwdata=<Data Files> or mount the tables and set OPENTES3_PHASE_TABLES' });
      } else if (missing.length > 0) {
        log('warn', 'content_table.phase_tables_incomplete', { dir: phaseDir, missing });
      }
      try {
        const kills = JSON.parse(await readFile(join(phaseDir, 'story-kills.json'), 'utf8')) as Record<string, { quest: string; index: number }[]>;
        table.setStoryKills(kills);
        const story = [...table.storyActors.keys()].filter((a) => kills[a]?.length);
        log('info', 'content_table.story_kills', { actors: Object.keys(kills).length, storyActorsWithKillStages: story });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_story_kills', { error: String(err) });
      }
      table.doorLinks = DoorLinks.load(phaseDir); // OT3-388: optional; absent = the link check judges nothing
      table.cellWater = CellWater.load(phaseDir); // OT3-534: optional; absent = every interior is taken as dry
      table.weatherRegions = RegionTable.load(phaseDir); // OT3-582: optional; absent = regions judged only by the bounds
      // OT3-282: the script-class table, shipped to every engine at join ([sharing] scriptClasses).
      try {
        table.setScriptClasses(JSON.parse(await readFile(join(phaseDir, 'script-classes.json'), 'utf8')) as Record<string, { run?: unknown }>);
        const c = table.scriptClasses;
        log('info', 'content_table.script_classes', c ? { world: c.world.length, client: c.client.length, both: c.both.length, worldOnActivate: c.worldOnActivate?.length ?? 0 } : { empty: true });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_script_classes', { error: String(err) });
      }
      // OT3-278: the file names behind the tables' content file indexes (optional: older scans).
      try {
        const order = JSON.parse(await readFile(join(phaseDir, 'phase-load-order.json'), 'utf8')) as unknown;
        if (Array.isArray(order) && order.every((n) => typeof n === 'string')) table.scanOrder = order as string[];
      } catch { /* optional */ }
      // OT3-265: the refs a quest can change. Missing = none: every object event is shared, as before.
      try {
        table.setPhaseRefs(JSON.parse(await readFile(join(phaseDir, 'phase-refs.json'), 'utf8')) as Record<string, Record<string, { id?: unknown }>>);
        log('info', 'content_table.phase_refs', { cells: table.phaseRefs.size, refs: table.phaseRefCount });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_phase_refs', { error: String(err) });
      }
      // OT3-272: the content locks of the phase-relevant refs. Missing = none: locks as before.
      try {
        table.setPhaseLocks(JSON.parse(await readFile(join(phaseDir, 'phase-locks.json'), 'utf8')) as Record<string, Record<string, { level?: unknown }>>);
        log('info', 'content_table.phase_locks', { refs: table.phaseLockCount });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_phase_locks', { error: String(err) });
      }
      // OT3-278 (wire F3): content ref positions for the reach check. Missing = none, as before.
      try {
        table.setRefPositions(JSON.parse(await readFile(join(phaseDir, 'ref-positions.json'), 'utf8')) as Record<string, Record<string, unknown>>);
        log('info', 'content_table.ref_positions', { cells: table.refPositionCells });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_ref_positions', { error: String(err) });
      }
      // OT3-1607 (finding 137): the plants' levelled entries. Missing = none: the shared roll stands.
      try {
        table.setOrganicLoot(JSON.parse(await readFile(join(phaseDir, 'organic-loot.json'), 'utf8')) as unknown);
        log('info', 'content_table.organic_loot', { refs: table.organicRefCount, lists: Object.keys(table.organicLoot?.lists ?? {}).length });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_organic_loot', { error: String(err) });
      }
      // OT3-179: the rented rooms' stash chests. Missing = none (the operator's list still counts).
      try {
        table.setStashChests(JSON.parse(await readFile(join(phaseDir, 'stash-chests.json'), 'utf8')) as Record<string, Record<string, unknown>>);
        log('info', 'content_table.stash_chests', { refs: table.stashChestCount });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_stash_chests', { error: String(err) });
      }
      // OT3-574: the evidence chests. Missing = none: an arrest's confiscation is not filed.
      try {
        table.setEvidenceChests(JSON.parse(await readFile(join(phaseDir, 'evidence-chests.json'), 'utf8')) as Record<string, Record<string, unknown>>);
        log('info', 'content_table.evidence_chests', { refs: table.evidenceChestCount });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_evidence_chests', { error: String(err) });
      }
      // OT3-1063 (finding 048): every placed actor's home cell. Missing = none: no actor is filed away.
      try {
        table.setActorHomes(JSON.parse(await readFile(join(phaseDir, 'actor-homes.json'), 'utf8')) as Record<string, Record<string, unknown>>);
        log('info', 'content_table.actor_homes', { refs: table.actorHomeCount });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_actor_homes', { error: String(err) });
      }
      try { // finding 1802
        table.setVictimRefs(JSON.parse(await readFile(join(phaseDir, 'victim-refs.json'), 'utf8')) as Record<string, Record<string, unknown>>);
        log('info', 'content_table.victim_refs', { refs: table.victimCount });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_victim_refs', { error: String(err) });
      }
      // OT3-780: every placed guard. Missing = none: only arresting guards count, as before.
      try {
        table.setGuardRefs(JSON.parse(await readFile(join(phaseDir, 'guard-refs.json'), 'utf8')) as Record<string, Record<string, unknown>>);
        log('info', 'content_table.guard_refs', { refs: table.guardRefCount });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_guard_refs', { error: String(err) });
      }
      // Finding 117 (OT3-1580): the refs whose locals a client script reads across cells. Missing = none.
      try {
        table.setMemberReads(JSON.parse(await readFile(join(phaseDir, 'member-reads.json'), 'utf8')) as Record<string, Record<string, unknown>>);
        log('info', 'content_table.member_reads', { refs: table.memberReadCount });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_member_reads', { error: String(err) });
      }
      // Finding 185: the refs whose attached script is client class. Missing = none.
      try {
        table.setClientLocalRefs(JSON.parse(await readFile(join(phaseDir, 'client-local-refs.json'), 'utf8')) as Record<string, Record<string, unknown>>);
        log('info', 'content_table.client_local_refs', { refs: table.clientLocalRefCount });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_client_local_refs', { error: String(err) });
      }
      // Finding 130 (OT3-1594): the cross-cell object locals a client script writes. Missing = none.
      try {
        table.setMemberWrites(JSON.parse(await readFile(join(phaseDir, 'member-writes.json'), 'utf8')) as Record<string, Record<string, Record<string, unknown>>>);
        log('info', 'content_table.member_writes', { rows: table.memberWriteList.length });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_member_writes', { error: String(err) });
      }
      // Finding 498 (OT3-1882): the containers a client script counts from another cell. Missing = none.
      try {
        table.setContainerReads(JSON.parse(await readFile(join(phaseDir, 'container-reads.json'), 'utf8')) as Record<string, Record<string, unknown>>);
        log('info', 'content_table.container_reads', { refs: table.containerReadList.length });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_container_reads', { error: String(err) });
      }
      // OT3-945: the objects whose scripts cast at the player. Missing = none: a blessing a shrine's
      // script casts on the client is refused as an unknown active spell, as before.
      try {
        table.setBlessingRefs(JSON.parse(await readFile(join(phaseDir, 'blessing-refs.json'), 'utf8')) as Record<string, Record<string, unknown>>);
        log('info', 'content_table.blessing_refs', { refs: table.blessingRefCount });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_blessing_refs', { error: String(err) });
      }
      // finding 171: the menu-wait values of placed objects' locals. Missing = none filtered, as before.
      try {
        table.setMenuLocals(JSON.parse(await readFile(join(phaseDir, 'menu-locals.json'), 'utf8')) as Record<string, Record<string, unknown>>);
        log('info', 'content_table.menu_locals', { refs: table.menuLocalRefCount });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_menu_locals', { error: String(err) });
      }
      // finding 193: the items a dialogue result buys for gold. Missing = none.
      try {
        table.setDialogueSales(JSON.parse(await readFile(join(phaseDir, 'dialogue-sales.json'), 'utf8')) as Record<string, unknown>);
        log('info', 'content_table.dialogue_sales', { items: table.dialogueSaleCount });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_dialogue_sales', { error: String(err) });
      }
      // finding 1180: who still has something to tell whom. Missing = a party shares every kill, as before.
      try {
        table.setStoryTalk(JSON.parse(await readFile(join(phaseDir, 'story-talk.json'), 'utf8')) as Record<string, unknown>);
        log('info', 'content_table.story_talk', { actors: table.storyTalkCount });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_story_talk', { error: String(err) });
      }
      // finding 2743: who is gone with whom. Missing = nobody asks about a councilor's mouth, as before.
      try {
        table.setStoryMouths(JSON.parse(await readFile(join(phaseDir, 'story-mouths.json'), 'utf8')) as Record<string, unknown>);
        log('info', 'content_table.story_mouths', { actors: table.storyMouthCount });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_story_mouths', { error: String(err) });
      }
      // finding 2552: who has something to do in whose quest. Missing = a room is lent for words and deaths only, as before.
      try {
        table.setStoryParts(JSON.parse(await readFile(join(phaseDir, 'story-parts.json'), 'utf8')) as Record<string, unknown>);
        log('info', 'content_table.story_parts', { actors: table.storyPartCount });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_story_parts', { error: String(err) });
      }
      // finding 1431: whose line gives somebody else away. Missing = nobody's, as before.
      try {
        table.setFollowGifts(JSON.parse(await readFile(join(phaseDir, 'follow-gifts.json'), 'utf8')) as { gives?: unknown; speakers?: unknown });
        log('info', 'content_table.follow_gifts', { lines: table.followGifts.length });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_follow_gifts', { error: String(err) });
      }
      // finding 192: the objects whose scripts raise a player stat by an amount. Missing = none.
      try {
        table.setStatRaiseRefs(JSON.parse(await readFile(join(phaseDir, 'stat-raise-refs.json'), 'utf8')) as Record<string, Record<string, unknown>>);
        log('info', 'content_table.stat_raise_refs', { refs: table.statRaiseRefCount });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_stat_raise_refs', { error: String(err) });
      }
      // OT3-951: the placed NPCs whose own dialogue results cure. Missing = none: a healer's cure
      // bought in dialogue has no speaker cause (counted under observe, refused under enforce).
      try {
        table.setSpeakerRefs(JSON.parse(await readFile(join(phaseDir, 'speaker-refs.json'), 'utf8')) as Record<string, Record<string, unknown>>);
        log('info', 'content_table.speaker_refs', { refs: table.speakerRefCount });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_speaker_refs', { error: String(err) });
      }
      // OT3-974: the content's filled soul gems. Missing = none: a picked-up content gem's soul
      // does not reach the record (the client's word on a soul is never taken).
      try {
        table.setRefSouls(JSON.parse(await readFile(join(phaseDir, 'ref-souls.json'), 'utf8')) as Record<string, Record<string, unknown>>);
        log('info', 'content_table.ref_souls', { refs: table.refSoulCount });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_ref_souls', { error: String(err) });
      }
      // Finding 2511: the dear loose things of the content. Missing = none.
      try {
        table.setDearRefs(JSON.parse(await readFile(join(phaseDir, 'dear-refs.json'), 'utf8')) as Record<string, Record<string, unknown>>);
        log('info', 'content_table.dear_refs', { refs: table.dearRefCount });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_dear_refs', { error: String(err) });
      }
      // Finding 2411: the loose things nobody can pick up. Missing = none.
      try {
        table.setKeptClicks(JSON.parse(await readFile(join(phaseDir, 'kept-clicks.json'), 'utf8')) as Record<string, Record<string, unknown>>);
        log('info', 'content_table.kept_clicks', { refs: table.keptClickCount });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_kept_clicks', { error: String(err) });
      }
      // OT3-616: the content's value of every global. Missing = none: a refused write of a global
      // the character never stored is not corrected on the client, as before.
      try {
        table.setGlobalDefaults(JSON.parse(await readFile(join(phaseDir, 'global-defaults.json'), 'utf8')) as Record<string, unknown>);
        log('info', 'content_table.global_defaults', { globals: table.globalDefaults?.size ?? 0 });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_global_defaults', { error: String(err) });
      }
      // OT3-287: every quest effect the scan found, by stage (and the quests' stage lists, for "one step from").
      try {
        const effects = JSON.parse(await readFile(join(phaseDir, 'phase-ref-effects.json'), 'utf8')) as Parameters<typeof buildEffectTables>[0];
        let quests: Parameters<typeof buildEffectTables>[1];
        try { quests = JSON.parse(await readFile(join(phaseDir, 'phase-quests.json'), 'utf8')) as typeof quests; } catch { quests = undefined; }
        table.effectTables = buildEffectTables(effects, quests);
        if (quests) table.setDisplayNames('quest', quests as Record<string, { name?: unknown }>);
        log('info', 'content_table.phase_ref_effects', { opTargets: table.effectTables.byOpTarget.size, quests: table.effectTables.questStages.size });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_phase_ref_effects', { error: String(err) });
      }
      // OT3-277: cell display names for the staff World facts panel. Missing = keys only.
      try {
        table.setDisplayNames('cell', JSON.parse(await readFile(join(phaseDir, 'phase-cells.json'), 'utf8')) as Record<string, { name?: unknown }>);
      } catch { /* optional */ }
    }
    return table;
  }

  // OT3-278 (tables): the generated content-table.json lives WITH the phase tables (one set, one
  // stamp); <dataDir>/content-table.json is the operator's file (questItems, storyActors, stashes
  // ...). A generated section in the set wins over the operator's copy of it (logged). Absence
  // used to be silent while every check below quietly answered "unchecked".
  private static async loadDoc(dataDir: string, phaseDir?: string): Promise<ContentTable> {
    const read = async (dir: string): Promise<Record<string, unknown> | undefined> => {
      try {
        return JSON.parse(await readFile(join(dir, 'content-table.json'), 'utf8')) as Record<string, unknown>;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') log('error', 'content_table.bad_file', { file: join(dir, 'content-table.json'), error: String(err) });
        return undefined;
      }
    };
    const generated = phaseDir ? await read(phaseDir) : undefined;
    const operator = await read(dataDir);
    const doc: Record<string, unknown> = { ...(operator ?? {}) };
    if (generated) {
      const shadowed = Object.keys(operator ?? {}).filter((k) => GENERATED_KEYS.has(k) && k in generated);
      if (shadowed.length) log('warn', 'content_table.operator_sections_ignored', { file: join(dataDir, 'content-table.json'), sections: shadowed,
        note: 'the table set\'s own generated sections are used; remove them from the operator file' });
      for (const [k, v] of Object.entries(generated)) if (GENERATED_KEYS.has(k) || !(k in doc)) doc[k] = v;
      if (Array.isArray(generated.questItems) && Array.isArray(operator?.questItems)) {
        doc.questItems = [...new Set([...generated.questItems, ...operator.questItems].filter((x): x is string => typeof x === 'string').map((x) => x.toLowerCase()))];
      }
    }
    const table = new ContentTable(doc as ContentTableDoc);
    table.missingSections = CONTENT_TABLE_SECTIONS.filter((s) => !s.check(doc)).map((s) => s.key);
    if (!generated && !operator) {
      log('error', 'content_table.missing', { looked: [...(phaseDir ? [join(phaseDir, 'content-table.json')] : []), join(dataDir, 'content-table.json')],
        degraded: CONTENT_TABLE_SECTIONS.map((s) => s.impact),
        fix: 'build the peer with --build-context mwdata=<Data Files> (tools/build-tables.sh writes it with the phase tables), or regenerate from the dashboard' });
    } else if (table.missingSections.length) {
      log('warn', 'content_table.sections_missing', { sections: table.missingSections,
        degraded: CONTENT_TABLE_SECTIONS.filter((s) => table.missingSections.includes(s.key)).map((s) => `${s.key}: ${s.impact}`),
        source: generated ? 'generated' : 'operator file only (not generated with the tables)',
        fix: 'regenerate the tables with this server\'s tools/build-tables.sh' });
    }
    log('info', 'content_table.loaded', {
      questItems: table.questItems.size,
      uniqueActors: table.uniqueActors.size,
      notableItems: table.notableItems.size,
      rewardArtifacts: table.rewardArtifacts.size,
      items: table.items?.size ?? 'unchecked',
      spells: doc.spells ? Object.keys(doc.spells).length : 'unchecked',
      races: doc.races ? Object.keys(doc.races).length : 'unchecked',
      source: generated ? (operator ? 'generated+operator' : 'generated') : operator ? 'operator' : 'none',
    });
    return table;
  }

  /** OT3-388: door-links.json (undefined = none: no interior entry is judged). */
  doorLinks: DoorLinks | undefined = undefined;
  /** OT3-534: cell-water.json (undefined = none: every interior is taken as dry). */
  cellWater: CellWater | undefined = undefined;
  /** OT3-582: weather-regions.json (undefined = none: a region is judged only by the bounds). */
  weatherRegions: RegionTable | undefined = undefined;
  /** OT3-278 (tables): the CONTENT_TABLE_SECTIONS keys the loaded doc lacks. */
  missingSections: string[] = [];
  /** OT3-278 (tables): the set's tables-stamp.json (undefined = unstamped or no set). */
  stamp: TablesStamp | undefined = undefined;
  /** What is wrong with the set for this world right now (empty = fits, or nothing to compare). */
  stampProblems: StampProblem[] = [];
  /** Lowercased name -> size of the server's own copy of each content file (server.ts). */
  worldSizes: (() => ReadonlyMap<string, number>) | undefined = undefined;
  /** [content] encoding (server.ts); undefined = not compared. */
  worldEncoding: string | undefined = undefined;
  private stampLogged = '';
  private setStampProblems(problems: StampProblem[], when: string): void {
    this.stampProblems = problems;
    const key = JSON.stringify(problems);
    if (key === this.stampLogged) return;
    this.stampLogged = key;
    if (problems.length) {
      log('error', 'content_table.stamp_mismatch', { when, problems: problems.map(describeProblem), stamp: this.stamp && { schema: this.stamp.schema, tool: this.stamp.tool, builtAt: this.stamp.builtAt, content: this.stamp.content.map((c) => c.name) },
        impact: 'the per-character world is off or mis-keyed for the files named',
        fix: 'regenerate the tables for the current load order (dashboard: Mods > Regenerate tables, or tools/build-tables.sh --content-list)' });
    } else if (when !== 'boot') {
      log('info', 'content_table.stamp_ok', { when, content: this.stamp?.content.map((c) => c.name) });
    }
  }
  /** OT3-278 (tables): judge the set against the world's content list (names in contentFile order). */
  verifyStamp(world: readonly string[], when: string): StampProblem[] {
    if (!this.stamp) return [];
    this.setStampProblems(checkStamp(this.stamp, world, { sizes: this.worldSizes?.(), ...(this.worldEncoding ? { encoding: this.worldEncoding } : {}) }), when);
    return this.stampProblems;
  }

  static defaults(): ContentTable {
    return new ContentTable({});
  }
}

/** The files tools/build-phase-tables.sh requires after a scan (phase-load-order.json is optional). */
export const PHASE_TABLE_FILES = ['phase-cells.json', 'phase-quests.json', 'phase-stages.json', 'phase-refs.json',
  'phase-ref-effects.json', 'phase-locks.json', 'script-classes.json', 'story-kills.json'] as const;

const PLUGIN = /\.(esm|esp|omwaddon)$/i;
/** OT3-278: scanner file index -> the world's contentFile index (see ContentTable.adoptContentList).
 *  With the scan's names: by name, case-insensitively (a file the world lacks has no entry).
 *  Without: the i-th content plugin (.esm/.esp/.omwaddon) of the world's list. */
export function scanIndexMap(scanOrder: readonly string[] | undefined, world: readonly string[]): Map<number, number> {
  const map = new Map<number, number>();
  if (scanOrder) {
    const at = new Map(world.map((n, i) => [n.toLowerCase(), i]));
    scanOrder.forEach((n, i) => { const to = at.get(n.toLowerCase()); if (to !== undefined) map.set(i, to); });
    return map;
  }
  let i = 0;
  world.forEach((n, to) => { if (PLUGIN.test(n)) map.set(i++, to); });
  return map;
}

/** OT3-265: THE one re-key path for a {cellKey: {refKey: row}} scanner table (phase-refs.json,
 *  phase-locks.json): from the scanner's file index into the world's content list `world`
 *  (names in contentFile order), by `scanOrder` (phase-load-order.json) when given. Pure, from
 *  the raw table every time, so it never shifts twice. Used by ContentTable and by the offline
 *  tools (tools/migrate-quest-facts.ts), which have no server to adopt a list for them. */
export function rekeyPhaseTable<T>(table: Record<string, Record<string, T>>, scanOrder: readonly string[] | undefined,
  world: readonly string[]): Record<string, Record<string, T>> {
  return remapTableKeys(table, scanIndexMap(scanOrder, world));
}

/** Finding 2761: where a thing stands that a script moves away, and where what moves it stands. */
type MovedAwayAt = { at: [number, number]; from: [number, number] };

/** A {cellKey: {refKey: row}} table with every "c:" key re-indexed through `map` (undefined =
 *  as is). A key whose file is not in the world's list is dropped: no ref there can be named. */
/** Finding 130 (OT3-1594): one cross-cell write a client script makes. */
export interface MemberWriteRow { from: string; cellKey: string; refKey: string; vars: string[] }

function remapTableKeys<T>(table: Record<string, Record<string, T>>, map: Map<number, number> | undefined): Record<string, Record<string, T>> {
  if (!map) return table;
  const out: Record<string, Record<string, T>> = {};
  for (const [cell, refs] of Object.entries(table ?? {})) {
    if (!refs || typeof refs !== 'object') continue;
    const o: Record<string, T> = {};
    for (const [k, row] of Object.entries(refs)) {
      const r = remapRefKey(k, map);
      if (r !== null) o[r] = row;
    }
    out[cell] = o;
  }
  return out;
}

/** Finding 1002: `<local>@<refKey>` with the key re-indexed through `map`; a bare local as it is. */
function remapStageLocals(raw: ReadonlyMap<string, string[]>, map: Map<number, number>): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const [stage, names] of raw) {
    const to = names.flatMap((n) => {
      const at = n.indexOf('@');
      if (at < 0) return [n];
      const key = remapRefKey(n.slice(at + 1), map);
      return key === null ? [] : [`${n.slice(0, at)}@${key}`];
    });
    if (to.length > 0) out.set(stage, to);
  }
  return out;
}

/** Finding 691: an OnDeath script whose effect is the killer's own: a global written, or the player
 *  given something, taught a topic, ranked or moved. A script that only arms or revives its own body
 *  (rieklingsword, the colony's spriggans) is not one. */
function deathIsStory(a: { readsPlayer?: unknown; refWrites?: unknown; addsTopic?: unknown; globalsWritten?: unknown }): boolean {
  if (Array.isArray(a.globalsWritten) && a.globalsWritten.length > 0) return true;
  if (onDeathKindsOf(a).size > 0) return true;
  return Array.isArray(a.refWrites) && Array.isArray(a.readsPlayer) && a.readsPlayer.includes('player-ref')
    && a.refWrites.some((w) => typeof w === 'string' && MOVE_OPS.has(w.toLowerCase()));
}

/** OT3-319: what an OnDeath script does to the player besides globals and journal stages. */
export type OnDeathKind = 'item' | 'faction' | 'topic';
const FACTION_FUNCS = new Set(['pc-func:pcraiserank', 'pc-func:pclowerrank', 'pc-func:pcjoinfaction', 'pc-func:pcexpell',
  'pc-func:pcclearexpelled', 'pc-func:modpcfacrep', 'pc-func:setpcfacrep']);
function onDeathKindsOf(a: { readsPlayer?: unknown; refWrites?: unknown; addsTopic?: unknown }): Set<OnDeathKind> {
  const out = new Set<OnDeathKind>();
  const rp = Array.isArray(a.readsPlayer) ? a.readsPlayer.filter((x): x is string => typeof x === 'string') : [];
  const rw = Array.isArray(a.refWrites) ? a.refWrites.filter((x): x is string => typeof x === 'string') : [];
  if (rw.includes('additem') && rp.includes('player-ref')) out.add('item');
  if (rp.some((x) => FACTION_FUNCS.has(x))) out.add('faction');
  if (a.addsTopic === true) out.add('topic');
  return out;
}
