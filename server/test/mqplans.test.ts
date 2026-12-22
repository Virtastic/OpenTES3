// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: the main-quest scenarios s1100-s1119 (wasm-build/mp-scenarios, _mq.mjs) click INFO
// ids read from Morrowind.esm. A wrong id, a line of another speaker, or a line that writes
// another stage makes a harness run fail after an hour of baking. This pins, without a browser
// (s493plan.test.ts's pattern, one table per scenario):
//   - the shape: one scenario per id, a JOURNEY.md row, its exported INFO table is exactly the
//     lines this file describes;
//   - on the retail masters (skipped without play/mwdata): every INFO exists in its topic, with
//     the speaker, the stage its result writes and the filter the scenario's comment names;
//   - the matrix planner (quest-plans.mjs, the engine's INFO order: the FIRST line whose filters
//     pass answers) answers each stage the scenario reaches with the same line, so the click
//     meets that line and not an earlier one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const skip = existsSync(join(DIR, '_mq.mjs')) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const noData = skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata');

type Cond = { type: string; fn: string; cmp: string; name: string; value: number | null };
type Info = { id: string; actor?: string; result: string; conds: Cond[]; cell?: string };
type Line = { topic: string; actor: string | undefined; writes?: [string, number]; result?: RegExp[]; cond?: (c: Cond[]) => boolean; why: string };
type Step = { stage: number; expectInfo?: string; topic?: string | null; npc?: string; choices?: { n: number; expectInfo: string }[] };
type Plan = { id: string; steps: Step[] };
/** [quest, stage, INFO name, choice INFO name?]: the planner's step for that stage is that line. */
type PlanCheck = [string, number, string, string?];
type Scenario = { file: string; lines: Record<string, Line>; plans: PlanCheck[]; planQuests: RegExp; extra?: (d: Db, mod: Record<string, unknown>) => void };

/** A journal write `Journal "<quest>" <n>` in any of the retail spellings. */
const journal = (q: string, n: number) => new RegExp(`Journal,?\\s*"?${q}"?\\s*,?\\s*${n}\\b`, 'i');
const has = (name: string, cmp?: string, value?: number) => (c: Cond[]) => c.some((x) => x.name === name && (cmp === undefined || x.cmp === cmp) && (value === undefined || x.value === value));
/** A PCLevel filter (function 06). */
const level = (cmp: string, value: number) => (c: Cond[]) => c.some((x) => x.type === '1' && x.fn === '06' && x.cmp === cmp && x.value === value);
/** A local of the speaker (type '3'). */
const local = (name: string, cmp: string, value: number) => (c: Cond[]) => c.some((x) => x.type === '3' && x.name === name && x.cmp === cmp && x.value === value);
const all = (...fs: ((c: Cond[]) => boolean)[]) => (c: Cond[]) => fs.every((f) => f(c));
// The comparison byte of an INFO filter: '0' =, '1' !=, '2' >, '3' >=, '4' <, '5' <=.
const GE = '3', EQ = '0', LT = '4';

const BLADES: Record<string, Line> = {
  takePackage: { topic: 'report to caius cosades', actor: 'caius cosades', result: [/RemoveItem,?\s*"bk_A1_1_CaiusPackage"/i, /Choice,?\s*"Yes",\s*3/i], why: 'takes the package, offers Yes 3' },
  joinBlades: { topic: 'report to caius cosades', actor: 'caius cosades', writes: ['A1_1_FindSpymaster', 14], result: [/PCJoinFaction\s+"Blades"/i], why: 'A1_1 14 and the Blades' },
};

const SCENARIOS: Record<string, Scenario> = {
  s1100: {
    file: 's1100-blades-muzgob-errand.mjs',
    planQuests: /^a1_4_/,
    lines: {
      ...BLADES,
      orders: { topic: 'orders', actor: 'caius cosades', writes: ['A1_4_MuzgobInformant', 1], cond: has('a1_2_antabolisinformant', GE, 20), why: 'A1_4 1 at A1_2 >= 20' },
      errand: { topic: 'errand', actor: 'sharn gra-muzgob', writes: ['A1_4_MuzgobInformant', 10], cond: has('a1_4_muzgobinformant', GE, 1), why: 'A1_4 10' },
      tomb: { topic: 'andrano ancestral tomb', actor: 'sharn gra-muzgob', writes: ['A1_4_MuzgobInformant', 12], result: [/additem\s+"fireblade"\s+1/i, /additem\s+sc_taldamsscorcher\s+2/i, /additem\s+sc_vitality\s+2/i], why: 'A1_4 12 and the gifts' },
      skull: { topic: 'errand', actor: 'sharn gra-muzgob', writes: ['A1_4_MuzgobInformant', 15], result: [/RemoveItem,?\s*"misc_skull_llevule"/i], cond: has('misc_skull_llevule', GE, 1), why: 'takes the skull, A1_4 15' },
      cult: { topic: 'nerevarine cult', actor: 'sharn gra-muzgob', writes: ['A1_4_MuzgobInformant', 20], result: [/AddItem,?\s*"bk_A1_4_SharnsNotes"/i], cond: has('a1_4_muzgobinformant', GE, 15), why: 'the notes, A1_4 20' },
      hand: { topic: 'orders', actor: 'caius cosades', writes: ['A1_4_MuzgobInformant', 25], result: [/RemoveItem,?\s*"bk_A1_4_SharnsNotes"/i, /PCRaiseRank/i], cond: all(has('bk_a1_4_sharnsnotes', GE, 1), has('a1_4_muzgobinformant', GE, 20), level(LT, 3)), why: 'takes the notes, A1_4 25, PCRaiseRank' },
    },
    plans: [['a1_4_muzgobinformant', 1, 'orders'], ['a1_4_muzgobinformant', 10, 'errand'], ['a1_4_muzgobinformant', 12, 'tomb'], ['a1_4_muzgobinformant', 15, 'skull'], ['a1_4_muzgobinformant', 20, 'cult'], ['a1_4_muzgobinformant', 25, 'hand']],
  },
  s1101: {
    file: 's1101-vivec-informants-addhiranirr.mjs',
    planQuests: /^a1_(v|6)_/,
    lines: {
      ...BLADES,
      orders: { topic: 'orders', actor: 'caius cosades', writes: ['A1_V_VivecInformants', 1], result: [/AddItem,?\s*"bk_A1_V_VivecInformants"/i, /AddItem,?\s*"Gold_001",\s*200/i], cond: all(has('a1_4_muzgobinformant', GE, 25), level(GE, 3)), why: 'A1_V 1 at A1_4 >= 25 and level >= 3' },
      sevisa: { topic: 'addhiranirr', actor: 'sevisa teran', writes: ['A1_6_AddhiranirrInformant', 10], cond: all(has('a1_v_vivecinformants', GE, 1), has('a1_6_addhiranirrinformant', LT, 30)), why: 'A1_6 10' },
      agent: { topic: 'census and excise agent', actor: 'addhiranirr', writes: ['A1_6_AddhiranirrInformant', 12], cond: has('a1_v_vivecinformants', GE, 1), why: 'A1_6 12' },
      duvianus: { topic: 'addhiranirr', actor: 'duvianus platorius', result: [/Choice,?\s*"\[Lie\.\][^"]*",\s*1/i], cond: has('a1_6_addhiranirrinformant', GE, 12), why: 'the menu, 1 = the lie' },
      lie: { topic: 'addhiranirr', actor: 'duvianus platorius', writes: ['A1_6_AddhiranirrInformant', 15], why: 'the lie, A1_6 15' },
      agentGone: { topic: 'census and excise agent', actor: 'addhiranirr', writes: ['A1_6_AddhiranirrInformant', 30], cond: has('a1_6_addhiranirrinformant', GE, 15), why: 'A1_6 30' },
      sixthHouse: { topic: 'sixth house cult', actor: 'addhiranirr', writes: ['A1_6_AddhiranirrInformant', 45], cond: has('a1_6_addhiranirrinformant', EQ, 30), why: 'A1_6 45' },
      report: { topic: 'orders', actor: 'caius cosades', writes: ['A1_V_VivecInformants', 50], result: [/PCRaiseRank/i, /additem\s+gold_001\s+200/i], cond: all(has('a1_6_addhiranirrinformant', EQ, 45), has('a1_7huleeyainformant', GE, 50), has('a1_10_mehramilo', GE, 50)), why: 'A1_V 50 at A1_6 = 45, PCRaiseRank, 200 gold' },
    },
    // A1_V 50: the planner takes the A1_6 = 60 report (7182300462392120168, the sold-out path);
    // s1101 lies to Duvianus (A1_6 ends at 45), so its report line is pinned by its filter above.
    plans: [['a1_v_vivecinformants', 1, 'orders'], ['a1_6_addhiranirrinformant', 10, 'sevisa'], ['a1_6_addhiranirrinformant', 12, 'agent'],
      ['a1_6_addhiranirrinformant', 15, 'duvianus', 'lie'], ['a1_6_addhiranirrinformant', 30, 'agentGone'], ['a1_6_addhiranirrinformant', 45, 'sixthHouse']],
  },
  s1102: {
    file: 's1102-mehra-milo-moved-per-character.mjs',
    planQuests: /^a(1_10|2_4)_mehramilo$|^a2_4_milogone$/,
    lines: {
      sendsAway: { topic: 'greeting 5', actor: 'mehra milo', writes: ['A1_10_MehraMilo', 10], result: [/AiTravel,?\s*-6,\s*1734/i, /Goodbye/i], cond: has('a1_v_vivecinformants', GE, 1), why: 'A1_10 10, she walks to the back' },
      arrived: { topic: 'greeting 5', actor: 'mehra milo', writes: ['A1_10_MehraMilo', 20], result: [/addtopic\s+"Progress of Truth"/i], cond: local('traveldone', EQ, 1), why: 'A1_10 20 once travelDone is 1' },
      notArrived: { topic: 'greeting 5', actor: 'mehra milo', cond: all(local('traveldone', EQ, 0), has('a1_10_mehramilo', GE, 10)), why: 'the not-yet greeting (travelDone 0)' },
      truth: { topic: 'progress of truth', actor: 'mehra milo', writes: ['A1_10_MehraMilo', 30], cond: has('a2_4_milogone', LT, 1), why: 'A1_10 30' },
      watched: { topic: 'watched by ordinators', actor: 'mehra milo', writes: ['A1_10_MehraMilo', 40], why: 'A1_10 40' },
      cult: { topic: 'nerevarine cult', actor: 'mehra milo', writes: ['A1_10_MehraMilo', 50], why: 'A1_10 50' },
      orders: { topic: 'orders', actor: 'caius cosades', writes: ['A2_4_MiloGone', 1], result: [/PCRaiseRank/i, /"Mehra Milo"->PositionCell,?\s*-680,\s*-363,\s*88,\s*270,\s*"Ministry of Truth, Holding Cells"/i], cond: has('a2_3_corpruscure', GE, 50), why: 'A2_4 1, PCRaiseRank, Mehra moved' },
      scrolls: { topic: 'divine intervention scrolls', actor: 'mehra milo', result: [/Choice\s+"Continue"\s+1/i], cond: all(has('sc_divineintervention', GE, 1), has('a2_4_milogone', GE, 1)), why: 'the Continue menu with the scroll' },
      scrollsYes: { topic: 'divine intervention scrolls', actor: 'mehra milo', writes: ['A2_4_MiloGone', 20], result: [/RemoveItem\s+"sc_divineintervention"\s+1/i, /StartScript\s+MoveMehra/i], why: 'A2_4 20, the scroll taken' },
    },
    plans: [['a1_10_mehramilo', 10, 'sendsAway'], ['a1_10_mehramilo', 20, 'arrived'], ['a1_10_mehramilo', 30, 'truth'], ['a1_10_mehramilo', 40, 'watched'], ['a1_10_mehramilo', 50, 'cult'],
      ['a2_4_milogone', 1, 'orders'], ['a2_4_milogone', 20, 'scrolls', 'scrollsYes']],
    extra: (d, mod) => {
      // Every greeting B must NOT get is one of Mehra's A2_4 greetings.
      const greet = d.dials.get('greeting 5')!;
      for (const id of mod.A24_GREETINGS as string[]) {
        const i = greet.infos.get(id);
        assert.ok(i && i.actor === 'mehra milo' && has('a2_4_milogone', GE)(i.conds), `A24_GREETINGS ${id} is not a Mehra greeting filtered on A2_4: ${JSON.stringify(i?.conds)}`);
      }
      const all24 = [...greet.infos.values()].filter((i) => i.actor === 'mehra milo' && has('a2_4_milogone', GE)(i.conds)).map((i) => i.id).sort();
      assert.deepEqual([...(mod.A24_GREETINGS as string[])].sort(), all24, 'A24_GREETINGS lists all of her A2_4 greetings');
    },
  },
  s1103: {
    file: 's1103-zainsubani-informant.mjs',
    planQuests: /^a1_11_/,
    lines: {
      ...BLADES,
      orders: { topic: 'orders', actor: 'caius cosades', writes: ['A1_11_ZainsubaniInformant', 1], result: [/additem\s+gold_001\s+100/i], cond: all(local('localdayspassed', GE, 1), has('a1_v_vivecinformants', GE, 50)), why: 'A1_11 1 a day after the Vivec report' },
      giftAsk: { topic: 'thoughtful gift', actor: 'hassour zainsubani', writes: ['A1_11_ZainsubaniInformant', 20], result: [/Goodbye/i], cond: has('a1_11_zainsubaniinformant', GE, 1), why: 'A1_11 20' },
      boderi: { topic: 'wanted to know', actor: 'boderi farano', writes: ['A1_11_ZainsubaniGift', 1], cond: has('a1_11_zainsubaniinformant', GE, 20), why: 'the gift hint' },
      giftHymns: { topic: 'thoughtful gift', actor: 'hassour zainsubani', writes: ['A1_11_ZainsubaniInformant', 31], result: [/SetDisposition\s+70/i, /removeitem\s+"bk_Ashland_Hymns"\s+1/i], cond: has('bk_ashland_hymns', GE, 1), why: 'the hymns taken, A1_11 31' },
      hannat: { topic: 'hannat zainsubani', actor: 'hassour zainsubani', writes: ['A1_11_ZainsubaniInformant', 35], cond: has('a1_11_zainsubaniinformant', GE, 31), why: 'A1_11 35' },
      notes: { topic: 'ashlanders', actor: 'hassour zainsubani', writes: ['A1_11_ZainsubaniInformant', 50], result: [/AddItem,?\s*"bk_A1_11_ZainsubaniNotes",\s*1/i, /"hannat zainsubani"->enable/i], cond: has('a1_11_zainsubaniinformant', GE, 31), why: 'the notes, A1_11 50' },
    },
    plans: [['a1_11_zainsubaniinformant', 1, 'orders'], ['a1_11_zainsubaniinformant', 20, 'giftAsk'], ['a1_11_zainsubaniinformant', 31, 'giftHymns'],
      ['a1_11_zainsubaniinformant', 35, 'hannat'], ['a1_11_zainsubaniinformant', 50, 'notes'], ['a1_11_zainsubanigift', 1, 'boderi']],
  },
  s1104: {
    file: 's1104-holamayan-lost-prophecies.mjs',
    planQuests: /^a2_4_milogone$/,
    lines: {
      ...BLADES,
      orders: { topic: 'orders', actor: 'caius cosades', writes: ['A2_4_MiloGone', 1], result: [/PCRaiseRank/i], cond: has('a2_3_corpruscure', GE, 50), why: 'A2_4 1' },
      prophecyAsk: { topic: 'the lost prophecy', actor: 'gilvas barelo', result: [/Choice\s+"Continue"\s+1/i], cond: has('a2_4_milogone', GE, 20), why: 'the prophecy, Continue 1' },
      prophecyYes: { topic: 'the lost prophecy', actor: 'gilvas barelo', writes: ['A2_4_MiloGone', 25], why: 'A2_4 25' },
      cursesAsk: { topic: 'the seven curses', actor: 'gilvas barelo', result: [/Choice\s+"Continue"\s+1/i], why: 'the curses, Continue 1' },
      cursesMore: { topic: 'the seven curses', actor: 'gilvas barelo', result: [/Choice\s+"Continue"\s+2/i], why: 'more curses, Continue 2' },
      cursesDone: { topic: 'the seven curses', actor: 'gilvas barelo', writes: ['A2_4_MiloGone', 30], why: 'A2_4 30' },
      nerevarine: { topic: 'nerevarine', actor: 'gilvas barelo', writes: ['A2_4_MiloGone', 40], why: 'A2_4 40' },
      dissidents: { topic: 'dissident priests', actor: 'gilvas barelo', writes: ['A2_4_MiloGone', 42], why: 'A2_4 42' },
      dagothUr: { topic: 'dagoth ur', actor: 'gilvas barelo', writes: ['A2_4_MiloGone', 44], why: 'A2_4 44' },
      sixthHouse: { topic: 'sixth house', actor: 'gilvas barelo', writes: ['A2_4_MiloGone', 46], why: 'A2_4 46' },
      apographa: { topic: 'apographa', actor: 'gilvas barelo', writes: ['A2_4_MiloGone', 48], why: 'A2_4 48' },
      lostAsk: { topic: 'lost prophecies', actor: 'gilvas barelo', result: [/Choice\s+"Continue"\s+1/i], cond: has('a2_4_milogone', GE, 20), why: 'Continue 1' },
      lostYes: { topic: 'lost prophecies', actor: 'gilvas barelo', writes: ['A2_4_MiloGone', 50], result: [/AddItem\s+"bk_TheLostProphecy"/i, /AddItem\s+"bk_TheSevenCurses"/i, /AddItem\s+"bk_Kagrenac'sTools"/i], why: 'A2_4 50 and the three books' },
    },
    plans: [['a2_4_milogone', 1, 'orders'], ['a2_4_milogone', 25, 'prophecyAsk', 'prophecyYes'], ['a2_4_milogone', 30, 'cursesAsk', 'cursesDone'],
      ['a2_4_milogone', 40, 'nerevarine'], ['a2_4_milogone', 42, 'dissidents'], ['a2_4_milogone', 44, 'dagothUr'], ['a2_4_milogone', 46, 'sixthHouse'],
      ['a2_4_milogone', 48, 'apographa'], ['a2_4_milogone', 49, 'lostAsk', 'lostYes']],
  },
  s1105: {
    file: 's1105-incarnate-trials-urshilaku.mjs',
    planQuests: /^a2_6_incarnate$/,
    lines: {
      initiation: { topic: 'initiation rite', actor: 'sul-matuul', writes: ['A2_1_MeetSulMatuul', 45], result: [/PCJoinFaction\s+Ashlanders/i], cond: all(has('a2_1_meetsulmatuul', GE, 40), has('bonebiter_bow_unique', GE, 1)), why: 'A2_1 45 and the Ashlanders' },
      lost: { topic: 'lost prophecies', actor: 'nibani maesa', writes: ['A2_6_Incarnate', 1], cond: has('a2_4_milogone', GE, 50), why: 'A2_6 1' },
      judgement: { topic: 'my judgement', actor: 'nibani maesa', result: [/Choice\s+"Continue"\s+1/i], cond: all(has('a2_6_incarnate', GE, 1), local('localdayspassed', GE, 2)), why: 'her judgement, Continue 1' },
      judgementTell: { topic: 'my judgement', actor: 'nibani maesa', result: [/Choice\s+"Tell how I got corprus disease and was cured"\s+2/i], why: 'choice 2' },
      judgementDone: { topic: 'my judgement', actor: 'nibani maesa', writes: ['A2_6_Incarnate', 5], why: 'A2_6 5' },
      trial: { topic: 'third trial', actor: 'sul-matuul', result: [/Choice\s+"Continue"\s+1/i], cond: has('a2_6_incarnate', GE, 5), why: 'the third trial, Continue 1' },
      trialMore: { topic: 'third trial', actor: 'sul-matuul', result: [/Choice\s+"Continue"\s+2/i], why: 'Continue 2' },
      trialAccepted: { topic: 'third trial', actor: 'sul-matuul', writes: ['A2_6_Incarnate', 10], why: 'A2_6 10' },
      tokens: { topic: 'third trial', actor: 'sul-matuul', result: [/Choice\s+"Continue"\s+1/i], cond: all(has('misc_goblet_dagoth', GE, 1), has('shadow_shield', GE, 1), has('ingred_corprus_weepings_01', GE, 1)), why: 'the three tokens, Continue 1' },
      tokensMore: { topic: 'third trial', actor: 'sul-matuul', result: [/Choice\s+"Continue"\s+2/i], why: 'Continue 2' },
      tokensDone: { topic: 'third trial', actor: 'sul-matuul', writes: ['A2_6_Incarnate', 15], result: [/PCRaiseRank/i, /AddItem\s+"Malipu_Ataman's_Belt"/i], why: 'A2_6 15, PCRaiseRank, the belt' },
      needle: { topic: 'eye of the needle', actor: undefined, writes: ['A2_6_Incarnate', 20], cond: has('a2_6_incarnate', GE, 15), why: "Sakiran's riddle 1" },
      teeth: { topic: 'teeth of the wind', actor: undefined, writes: ['A2_6_Incarnate', 22], cond: has('a2_6_incarnate', GE, 15), why: "Sakiran's riddle 2" },
      pearl: { topic: 'skin of the pearl', actor: undefined, writes: ['A2_6_Incarnate', 24], cond: has('a2_6_incarnate', GE, 20), why: "Sakiran's riddle 3" },
      star: { topic: 'the star is the key', actor: 'nibani maesa', writes: ['A2_6_Incarnate', 26], cond: has('a2_6_incarnate', GE, 15), why: 'A2_6 26' },
      dream: { topic: 'the dream is the door', actor: 'nibani maesa', writes: ['A2_6_Incarnate', 28], cond: has('a2_6_incarnate', GE, 26), why: 'A2_6 28' },
      cave: { topic: 'mouth of the cave', actor: 'nibani maesa', writes: ['A2_6_Incarnate', 29], cond: has('a2_6_incarnate', GE, 28), why: 'A2_6 29' },
    },
    plans: [['a2_6_incarnate', 1, 'lost'], ['a2_6_incarnate', 5, 'judgement', 'judgementDone'], ['a2_6_incarnate', 10, 'trial', 'trialAccepted'], ['a2_6_incarnate', 15, 'tokens', 'tokensDone'],
      ['a2_6_incarnate', 20, 'needle'], ['a2_6_incarnate', 22, 'teeth'], ['a2_6_incarnate', 24, 'pearl'], ['a2_6_incarnate', 26, 'star'], ['a2_6_incarnate', 28, 'dream'], ['a2_6_incarnate', 29, 'cave']],
  },
  s1106: {
    file: 's1106-hortator-nerevarine-named-temple.mjs',
    planQuests: /^b8_(all_hortator|all_nerevarine|nibani_2_vivec|meetvivec)$/,
    lines: {
      allHortator: { topic: 'telvanni hortator', actor: 'nibani maesa', writes: ['B8_All_Hortator', 50], cond: all(has('b5_redoranhort', GE, 50), has('b6_hlaaluhort', GE, 50), has('b7_telvannihort', GE, 50)), why: 'B8_All_Hortator 50' },
      allNerevarine: { topic: 'erabenimsun nerevarine', actor: 'nibani maesa', writes: ['B8_All_Nerevarine', 50], cond: all(has('b1_unifyurshilaku', GE, 50), has('b2_ahemmusasafe', GE, 50), has('b3_zainabbride', GE, 50), has('b4_killwarlovers', GE, 50)), why: 'B8_All_Nerevarine 50' },
      seventhTrial: { topic: 'seventh trial', actor: 'nibani maesa', writes: ['B8_Nibani_2_Vivec', 1], cond: all(has('b8_all_hortator', GE, 50), has('b8_all_nerevarine', GE, 50)), why: 'B8_Nibani_2_Vivec 1' },
      telvanniNotYet: { topic: 'telvanni hortator', actor: 'nibani maesa', result: [/^\s*$/], cond: has('a2_6_incarnate', GE, 50), why: 'a line that writes nothing' },
      erabenimsunNotYet: { topic: 'erabenimsun nerevarine', actor: 'nibani maesa', result: [/^\s*$/], cond: (c) => c.length === 0, why: 'the unfiltered line that writes nothing' },
      archcanon: { topic: 'meet the archcanon', actor: 'danso indules', writes: ['B8_MeetVivec', 5], result: [/"ordinator_high fane"->setFight 30/i], cond: all(has('b8_all_hortator', GE, 50), has('b8_all_nerevarine', GE, 50)), why: 'B8_MeetVivec 5' },
      yourPlan: { topic: 'your plan', actor: 'ordinator_high fane', writes: ['B8_MeetVivec', 20], cond: has('b8_meetvivec', GE, 5), why: 'B8_MeetVivec 20' },
      doctrine: { topic: "temple's doctrine", actor: 'tholer saryoni', result: [/Choice\s+"Continue"\s+3/i], cond: all(has('b8_all_hortator', GE, 50), has('b8_all_nerevarine', GE, 50)), why: 'Continue 3' },
      doctrineMeet: { topic: "temple's doctrine", actor: 'tholer saryoni', result: [/Choice\s+"Yes, I will meet with Vivec"\s+4/i], why: 'Yes 4 / No 5' },
      doctrineYes: { topic: "temple's doctrine", actor: 'tholer saryoni', writes: ['B8_MeetVivec', 30], result: [/player->additem\s+"key_Archcanon_private"\s+1/i, /player->additem\s+"Key_Vivec_secret"\s+1/i], why: 'B8_MeetVivec 30 and the keys' },
    },
    plans: [['b8_all_hortator', 50, 'allHortator'], ['b8_all_nerevarine', 50, 'allNerevarine'], ['b8_nibani_2_vivec', 1, 'seventhTrial'],
      ['b8_meetvivec', 5, 'archcanon'], ['b8_meetvivec', 20, 'yourPlan'], ['b8_meetvivec', 30, 'doctrine', 'doctrineYes']],
    extra: (d, mod) => {
      // B (B1-B3, B5, B6 at 50; no B4, no B7; not Telvanni) meets the not-yet lines: every line of
      // Nibani's before them in the engine's order needs a stage or a faction B lacks.
      const info = mod.INFO as Record<string, string>;
      const before = (topic: string, id: string) => {
        const out: Info[] = [];
        for (const i of d.dials.get(topic)!.infos.values()) { if (i.id === id) return out; if (i.actor === 'nibani maesa' || i.actor === undefined) out.push(i); }
        throw new Error(`${id} is not in "${topic}"`);
      };
      const lacks = (i: Info & { pcFaction?: string }) => i.pcFaction === 'telvanni' || i.conds.some((c) => ['b7_telvannihort', 'b4_killwarlovers', 'b8_failed_nerevarine'].includes(c.name) && c.cmp === GE && (c.value ?? 0) >= 1);
      for (const [topic, id] of [['telvanni hortator', info.telvanniNotYet!], ['erabenimsun nerevarine', info.erabenimsunNotYet!]] as const) {
        for (const i of before(topic, id)) assert.ok(lacks(i), `"${topic}": Nibani's ${i.id} comes before ${id} and B may meet its filter: ${JSON.stringify(i.conds)}`);
      }
    },
  },
  // OT3-1053: the Ashlander tribes' Nerevarine chains, two players each (s1400-s1402).
  s1400: {
    file: 's1400-ahemmusa-safe-per-character.mjs',
    planQuests: /^b2_ahemmusasafe$/,
    lines: {
      safePlace: { topic: 'safe place', actor: 'sinnammu mirpal', writes: ['B2_AhemmusaSafe', 1], cond: has('a2_6_incarnate', GE, 50), why: 'B2 1' },
      makeItSafe: { topic: 'make it safe', actor: 'sinnammu mirpal', writes: ['B2_AhemmusaSafe', 5], why: 'B2 5' },
      accompany: { topic: 'accompany you', actor: 'sinnammu mirpal', writes: ['B2_AhemmusaSafe', 10], why: 'B2 10' },
      crossWater: { topic: 'cross the water', actor: 'sinnammu mirpal', writes: ['B2_AhemmusaSafe', 15], why: 'B2 15' },
      gameMenu: { topic: 'player of the game', actor: 'hlireni indavel', result: [/Choice\s+"Plead the pitiful case of the Ahemmusa\."\s+1/i], cond: has('b2_ahemmusasafe', GE, 1), why: 'the plea menu' },
      gamePlead: { topic: 'player of the game', actor: 'hlireni indavel', writes: ['B2_AhemmusaSafe', 20], result: [/startScript fightStopWitches/i], why: 'B2 20, the witches stop' },
      whoAreYou: { topic: 'who are you', actor: 'bethes sarothril', result: [/Choice\s+"Yes, I'm here to worship\."\s+1/i], cond: has('a2_6_incarnate', GE, 50), why: "Bethes' menu" },
      whoLoot: { topic: 'who are you', actor: 'bethes sarothril', writes: ['B2_AhemmusaSafe', 35], result: [/startScript fightStopOrdinators/i], why: 'B2 35' },
      nameNerevarine: { topic: 'name you nerevarine', actor: 'sinnammu mirpal', writes: ['B2_AhemmusaSafe', 50], result: [/AddItem\s+"Madstone"\s+1/i], cond: has('b2_ahemmusasafe', GE, 40), why: 'B2 50 and the Madstone' },
    },
    plans: [['b2_ahemmusasafe', 1, 'safePlace'], ['b2_ahemmusasafe', 5, 'makeItSafe'], ['b2_ahemmusasafe', 10, 'accompany'], ['b2_ahemmusasafe', 15, 'crossWater'],
      ['b2_ahemmusasafe', 20, 'gameMenu', 'gamePlead'], ['b2_ahemmusasafe', 35, 'whoAreYou', 'whoLoot'], ['b2_ahemmusasafe', 50, 'nameNerevarine']],
  },
  s1401: {
    file: 's1401-zainab-bride-per-character.mjs',
    planQuests: /^b3_zainabbride$/,
    lines: {
      nerevarine1: { topic: 'nerevarine', actor: 'kaushad', writes: ['B3_ZainabBride', 1], why: 'B3 1' },
      counsel3: { topic: 'counsel', actor: 'sonummu zabamat', writes: ['B3_ZainabBride', 3], cond: has('b3_zainabbride', GE, 1), why: 'B3 3' },
      shoes: { topic: 'exquisite shoes', actor: 'kaushad', writes: ['B3_ZainabBride', 4], cond: has('exquisite_shoes_01', GE, 1), why: 'B3 4, the shoes' },
      nerevarineMenu: { topic: 'nerevarine', actor: 'kaushad', result: [/Choice\s+"Politely steer the conversation away from the topic"\s+1/i], why: "Kaushad's menu" },
      nerevarineStory: { topic: 'nerevarine', actor: 'kaushad', result: [/Choice\s+"Ask Kaushad to set you a task\."\s+5/i], why: 'story, choice 5' },
      nerevarineTask: { topic: 'nerevarine', actor: 'kaushad', writes: ['B3_ZainabBride', 5], why: 'B3 5' },
      calvarioDead: { topic: 'nerevarine', actor: 'kaushad', result: [/Choice\s+"Continue"\s+3/i], cond: (c) => c.some((x) => x.name === 'calvario' && x.value === 1), why: "Calvario's Dead filter, Continue 3" },
      calvarioDone: { topic: 'nerevarine', actor: 'kaushad', writes: ['B3_ZainabBride', 20], result: [/"falura llervu"->enable/i], why: 'B3 22 and 20, Falura enabled' },
      counsel25: { topic: 'counsel', actor: 'sonummu zabamat', writes: ['B3_ZainabBride', 25], cond: has('b3_zainabbride', GE, 22), why: 'B3 25' },
      special30: { topic: 'something special', actor: 'savile imayn', writes: ['B3_ZainabBride', 30], cond: has('b3_zainabbride', GE, 25), why: 'B3 30' },
      special35: { topic: 'something special', actor: 'savile imayn', writes: ['B3_ZainabBride', 35], cond: has('exquisite_skirt_01', GE, 1), why: 'B3 35, the clothes' },
      specialMenu: { topic: 'something special', actor: 'savile imayn', result: [/Choice\s+"I'll buy her for 1200 drakes\."\s+2/i], cond: has('gold_001', GE, 1200), why: 'the sale menu' },
      specialBuy: { topic: 'something special', actor: 'savile imayn', writes: ['B3_ZainabBride', 40], result: [/AddItem\s+"Key_SavileCageKey"/i], why: 'B3 40, the cage key' },
      presents: { topic: 'some presents', actor: 'falura llervu', writes: ['B3_ZainabBride', 45], result: [/removeitem\s+"exquisite_shirt_01"/i], cond: has('b3_zainabbride', GE, 40), why: 'B3 45' },
      telvanniBride: { topic: 'telvanni bride', actor: 'kaushad', writes: ['B3_ZainabBride', 50], result: [/additem\s+"Thong"/i], cond: has('b3_zainabbride', GE, 47), why: 'B3 50, the Thong' },
    },
    plans: [['b3_zainabbride', 1, 'nerevarine1'], ['b3_zainabbride', 3, 'counsel3'], ['b3_zainabbride', 4, 'shoes'], ['b3_zainabbride', 5, 'nerevarineMenu', 'nerevarineTask'],
      ['b3_zainabbride', 20, 'calvarioDead', 'calvarioDone'], ['b3_zainabbride', 25, 'counsel25'], ['b3_zainabbride', 30, 'special30'], ['b3_zainabbride', 35, 'special35'],
      ['b3_zainabbride', 40, 'specialMenu', 'specialBuy'], ['b3_zainabbride', 45, 'presents'], ['b3_zainabbride', 50, 'telvanniBride']],
  },
  s1402: {
    file: 's1402-erabenimsun-war-lovers-per-character.mjs',
    planQuests: /^b4_killwarlovers$/,
    lines: {
      prophecies: { topic: 'nerevarine prophecies', actor: 'manirai', result: [/Choice\s+"Continue"\s+1/i], cond: has('a2_6_incarnate', GE, 50), why: "Manirai's menu" },
      propheciesYes: { topic: 'nerevarine prophecies', actor: 'manirai', writes: ['B4_KillWarLovers', 5], why: 'B4 5' },
      allDead: { topic: 'nerevarine prophecies', actor: 'manirai', writes: ['B4_KillWarLovers', 10], cond: all(has('ulath-pal', GE, 1), has('ashu-ahhe', GE, 1), has('ahaz', GE, 1), has('ranabi', GE, 1)), why: 'B4 10, the four dead' },
      ashkhanMenu: { topic: 'want to be ashkhan', actor: 'han-ammu', result: [/Choice\s+"Give Robe of Erur-Dan the Wise and make a little speech\."\s+1/i], cond: has('robe_of_erur_dan', GE, 1), why: "Han-Ammu's menu" },
      ashkhanRobe: { topic: 'want to be ashkhan', actor: 'han-ammu', writes: ['B4_KillWarLovers', 41], cond: all(has('b4_heartfire', GE, 1), has('b4_waraxe', GE, 1)), why: 'B4 41' },
      nameNerevarine: { topic: 'name you nerevarine', actor: 'han-ammu', writes: ['B4_KillWarLovers', 50], cond: has('b4_killwarlovers', GE, 35), why: 'B4 50' },
    },
    plans: [['b4_killwarlovers', 5, 'prophecies', 'propheciesYes'], ['b4_killwarlovers', 10, 'allDead'], ['b4_killwarlovers', 41, 'ashkhanMenu', 'ashkhanRobe'], ['b4_killwarlovers', 50, 'nameNerevarine']],
  },
  // OT3-1054: the Hortator votes, two players each (s1403-s1405).
  s1403: {
    file: 's1403-redoran-hortator-per-character.mjs',
    planQuests: /^b5_redoranhort$/,
    lines: {
      arobar: { topic: 'redoran hortator', actor: 'miner arobar', writes: ['B5_ArobarHort', 50], cond: has('b5_sarethihort', GE, 50), why: 'B5_ArobarHort 50' },
      llethri: { topic: 'redoran hortator', actor: 'garisa llethri', writes: ['B5_LlethriHort', 50], cond: has('b5_sarethihort', GE, 50), why: 'B5_LlethriHort 50' },
      ramoran: { topic: 'redoran hortator', actor: 'hlaren ramoran', writes: ['B5_RamoranHort', 50], cond: has('b5_sarethihort', GE, 50), why: 'B5_RamoranHort 50' },
      morvayn: { topic: 'redoran hortator', actor: 'brara morvayn', writes: ['B5_MorvaynHort', 50], cond: has('b5_sarethihort', GE, 50), why: 'B5_MorvaynHort 50' },
      venimDuel: { topic: 'redoran hortator', actor: 'bolvyn venim', writes: ['B5_VenimHort', 30], cond: all(has('b5_arobarhort', GE, 50), has('b5_llethrihort', GE, 50), has('b5_morvaynhort', GE, 50), has('b5_ramoranhort', GE, 50), has('b5_sarethihort', GE, 50)), why: 'B5_VenimHort 30, the duel' },
      sarethiContinue: { topic: 'redoran hortator', actor: 'athyn sarethi', result: [/Choice\s+"Continue"\s+3/i], why: "Sarethi's Continue 3" },
      sarethiNames: { topic: 'redoran hortator', actor: 'athyn sarethi', writes: ['B5_RedoranHort', 50], result: [/AddItem\s+"hortatorring"/i], why: 'B5_RedoranHort 50 and the ring' },
    },
    plans: [['b5_redoranhort', 50, 'sarethiContinue', 'sarethiNames']],
    extra: (d, mod) => {
      // The scenario clicks the councillors and Venim after the matrix's own plan: pin the ENGINE order, so no
      // earlier line of the speaker passes for a character whose only stage is B5_SarethiHort 50 (plus the
      // earlier councillors' 50). A line before the click needs a filter those stages do not meet.
      const info = mod.INFO as Record<string, string | string[]>;
      for (const [key, actor] of [['arobar', 'miner arobar'], ['llethri', 'garisa llethri'], ['ramoran', 'hlaren ramoran'], ['morvayn', 'brara morvayn']] as const) {
        const target = String(info[key]);
        for (const i of d.dials.get('redoran hortator')!.infos.values()) {
          if (i.id === target) break;
          if (i.actor !== actor) continue;
          const needs = i.conds.some((c) => (c.type === '2' && c.name === 'redoranmurdered') || (c.type === '6') || (c.name === `b5_${key}hort` && c.cmp === GE) || (c.type === '1' && c.fn === '50') || (c.name === 'b5_venimhort' && c.cmp === GE) || (c.name === 'b5_arobarhort' && c.cmp === GE) || (c.name === 'b5_llethrihort' && c.cmp === GE) || (c.name === 'b5_morvaynhort' && c.cmp === GE) || (c.name === 'b5_ramoranhort' && c.cmp === GE) || (c.name === 'b5_redoranhort' && c.cmp === GE));
          assert.ok(needs, `${key}: ${actor}'s INFO ${i.id} comes before ${target} and a character with B5_SarethiHort 50 may meet its filter: ${JSON.stringify(i.conds)}`);
        }
      }
    },
  },
  s1404: {
    file: 's1404-telvanni-hortator-votes-per-character.mjs',
    planQuests: /^b7_telvannihort$/,
    lines: {
      greeting: { topic: 'greeting 1', actor: 'aryon', result: [/StartScript CountTelvanniHortator/i], cond: all(has('b7_aryonhort', GE, 50), has('b7_telvannihort', LT, 50)), why: 'the count starts' },
      notYet: { topic: 'telvanni hortator', actor: 'aryon', result: [/^\s*$/], cond: has('b7_aryonhort', GE, 50), why: 'the empty line before the vote is won' },
      confirmed: { topic: 'telvanni hortator', actor: 'aryon', writes: ['B7_TelvanniHort', 50], result: [/Journal\s+"B7_TelvanniHort"\s+70/i, /AddItem\s+hortatorrobe/i], cond: has('hortatorvotes', '2', 5), why: 'HortatorVotes > 5: B7 50, 70, the robe' },
    },
    plans: [],
    extra: (d, mod) => {
      // With four councillors' stages and no Aryon-dead line, the greeting (not the topic's menu) must be what
      // starts the count: the empty line comes BEFORE the menu in the engine's order, so the menu never opens.
      const t = [...d.dials.get('telvanni hortator')!.infos.values()].filter((i) => i.actor === 'aryon').map((i) => i.id);
      const info = mod.INFO as Record<string, string>;
      assert.ok(t.indexOf(info.notYet!) < t.indexOf('1912932156604710196'), "Aryon's empty line comes before the menu that starts the count");
      assert.ok(t.indexOf(info.confirmed!) < t.indexOf(info.notYet!), "Aryon's confirmation comes before the empty line");
      // CountTelvanniHortator: the deaths it counts and Gothren the only dead-only vote.
      const text = d.scripts.get('counttelvannihortator') ?? '';
      assert.match(text, /GetDeadCount\s+Gothren\s*>=\s*1/i, 'the script counts Gothren dead');
      assert.doesNotMatch(text.split(/GetDeadCount\s+Gothren/i)[1]!.split(/GetDeadCount\s+Neloth/i)[0]!, /GetJournalIndex/i, "Gothren has no journal stage in the count");
    },
  },
  s1405: {
    file: 's1405-hlaalu-hortator-sum-per-character.mjs',
    planQuests: /^b6_hlaaluhort$/,
    lines: {
      sum: { topic: 'hlaalu hortator', actor: 'crassius curio', writes: ['B6_HlaaluHort', 50], result: [/AddItem\s+hortatorbelt\s+1/i], cond: all(has('b6_berohort', GE, 50), has('b6_curiohort', GE, 50), has('b6_omanihort', GE, 50), has('b6_uleshort', GE, 50), has('b6_ynglinghort', GE, 50)), why: 'B6_HlaaluHort 50 and the belt' },
      alreadyVoted: { topic: 'hlaalu hortator', actor: 'crassius curio', result: [/^\s*$/], cond: has('b6_curiohort', GE, 50), why: 'the empty line for a vote already won' },
    },
    plans: [['b6_hlaaluhort', 50, 'sum']],
  },
  // OT3-1096: the same first sleeper greeting, reached on A's own night by a Wait under the
  // shipped rules (restSky shared, restClock character).
  s1096: {
    file: 's1096-rest-brings-own-night.mjs',
    planQuests: /^a1_sleepersawake$/,
    lines: {
      awake: { topic: 'greeting 1', actor: 'dralas gilu', writes: ['A1_SleepersAwake', 1], cond: all(has('a1_2_antabolisinformant', GE, 10), local('sleeperon', EQ, 1), (c) => c.some((x) => x.type === '1' && x.fn === '63' && x.cmp === EQ && x.value === 0)), why: 'the first sleeper greeting at night, A1_SleepersAwake 1' },
    },
    plans: [['a1_sleepersawake', 1, 'awake']],
  },
  s1107: {
    file: 's1107-sleepers-awake-own-night.mjs',
    planQuests: /^a1_sleepersawake$/,
    lines: {
      awake: { topic: 'greeting 1', actor: 'dralas gilu', writes: ['A1_SleepersAwake', 1], cond: all(has('a1_2_antabolisinformant', GE, 10), local('sleeperon', EQ, 1), (c) => c.some((x) => x.type === '1' && x.fn === '63' && x.cmp === EQ && x.value === 0)), why: 'the first sleeper greeting at night, A1_SleepersAwake 1' },
      attacked: { topic: 'attacked while sleeping', actor: 'caius cosades', writes: ['A1_SleepersAwake', 5], why: 'A1_SleepersAwake 5' },
    },
    plans: [['a1_sleepersawake', 1, 'awake'], ['a1_sleepersawake', 5, 'attacked']],
    extra: (d, mod) => {
      const g = d.dials.get('greeting 1')!;
      for (const id of mod.SLEEPER_GREETINGS as string[]) {
        const i = g.infos.get(id);
        assert.ok(i && i.actor === 'dralas gilu' && local('sleeperon', EQ, 1)(i.conds), `SLEEPER_GREETINGS ${id} is not a Dralas greeting filtered on sleeperOn 1: ${JSON.stringify(i?.conds)}`);
      }
      const spent = g.infos.get(mod.SPENT as string)!;
      assert.ok(!/journal/i.test(spent.result), `SPENT ${spent.id} writes a journal: ${spent.result}`);
      const ids = [...g.infos.keys()];
      assert.ok(ids.indexOf(spent.id) > ids.indexOf((mod.INFO as Record<string, string>).awake!), 'the spent line comes after the TalkedToPC 0 line');
    },
  },
  s1108: {
    file: 's1108-azura-ending-per-character.mjs',
    planQuests: /^c3_destroydagoth$/,
    lines: {},
    plans: [],
    extra: (d, mod) => {
      // No click: AzuraEnd writes the ending. Its gates and writes, and where s1108 stands.
      const az = mod.AZURA as { script: string; activator: string; cell: string; spirit: { x: number; y: number; z: number }; ring: string };
      const text = d.scripts.get(az.script) ?? '';
      for (const re of [/GetJournalIndex\s+C3_DestroyDagoth\s*==\s*20/i, /GetDistance,?\s*Player\s*<\s*250/i, /PlayBink\s+"mw_end\.bik"/i,
        /"ring of azura"->Enable/i, /journal\s+C3_DestroyDagoth\s+50/i, /journal\s+A1_SleepersAwake\s+50/i]) srcMatch(text, re, `AzuraEnd lacks ${re}`);
      assert.ok([...(d.attached.get(az.script) ?? [])].includes(az.activator), `${az.script} is not on ${az.activator}`);
      const at = (id: string) => [...d.placed.values()].filter((r) => r.id === id);
      const spirit = at(az.activator), ring = at(az.ring);
      assert.equal(spirit.length, 1, `one ${az.activator} placed`);
      assert.equal(ring.length, 1, `one ${az.ring} placed`);
      assert.equal(spirit[0]!.cell, az.cell.toLowerCase());
      const [x, y, z] = spirit[0]!.pos!;
      assert.ok(Math.hypot(x - az.spirit.x, y - az.spirit.y, z - az.spirit.z) < 2, `the spirit stands at ${spirit[0]!.pos}, s1108 says ${JSON.stringify(az.spirit)}`);
    },
  },
};

type Db = {
  dials: Map<string, { infos: Map<string, Info> }>;
  scripts: Map<string, string>;
  attached: Map<string, string[] | Set<string>>;
  placed: Map<string, { id: string; cell: string; pos?: [number, number, number] }>;
};
let dbCache: Db | null = null;
async function db(): Promise<Db> {
  if (dbCache) return dbCache;
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => Db };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  return (dbCache = load(defaultContentList(MW!)));
}
async function plansFor(re: RegExp): Promise<Plan[]> {
  const { buildPlans } = await import('../tools/quest-plans.mjs' as string) as { buildPlans: (f: string[], o: object) => { plans: Plan[] } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  return buildPlans(defaultContentList(MW!), { quests: re }).plans;
}
const scenarioMod = async (file: string) => await import(pathToFileURL(join(DIR, file)).href) as Record<string, unknown>;
/** name -> the INFO ids the scenario accepts for that click (one, or a list any of which may answer). */
const scenarioInfo = async (file: string) => Object.fromEntries(Object.entries((await scenarioMod(file)).INFO as Record<string, string | string[]>)
  .map(([k, v]) => [k, Array.isArray(v) ? v : [v]])) as Record<string, string[]>;

for (const [id, sc] of Object.entries(SCENARIOS)) {
  test(`${id}: one scenario of that id, documented in JOURNEY.md, its INFO table is the one pinned here`, { skip }, async () => {
    const files = readdirSync(DIR).filter((f) => f.startsWith(`${id}-`));
    assert.deepEqual(files, [sc.file], `the id ${id} is used by exactly one scenario`);
    const src = readFileSync(join(DIR, sc.file), 'utf8');
    srcMatch(src, /export const managedPeer = true/, 'the quest NPCs are the sim peer\'s');
    srcMatch(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), new RegExp(`^\\| ${id} \\| ${sc.file.replace(/\./g, '\\.')} \\|`, 'm'), `JOURNEY.md has the ${id} row`);
    const info = await scenarioInfo(sc.file);
    assert.deepEqual(Object.keys(info).sort(), Object.keys(sc.lines).sort(), 'the scenario clicks exactly the pinned lines');
    // Every id the source names in an expectInfo is one of the table's (no stray literal).
    for (const m of src.matchAll(/expectInfo: '(\d+)'/g)) assert.ok(Object.values(info).flat().includes(m[1]!), `expectInfo ${m[1]} is not in INFO`);
  });

  test(`${id} on the retail masters: every INFO it clicks is the line its comment names`, { skip: noData }, async () => {
    const d = await db();
    const info = await scenarioInfo(sc.file);
    for (const [name, want] of Object.entries(sc.lines)) for (const iid of info[name]!) {
      const got = d.dials.get(want.topic)?.infos.get(iid);
      assert.ok(got, `${name}: INFO ${iid} (${want.why}) is not in the topic "${want.topic}"`);
      assert.equal(got.actor, want.actor, `${name}: INFO ${iid} is said by ${got.actor}, not ${want.actor}`);
      if (want.writes) srcMatch(got.result, journal(want.writes[0], want.writes[1]), `${name}: INFO ${iid} (${want.why}) does not write ${want.writes.join(' ')}: ${JSON.stringify(got.result)}`);
      for (const re of want.result ?? []) srcMatch(got.result, re, `${name}: INFO ${iid} (${want.why}): result ${JSON.stringify(got.result)}`);
      if (want.cond) assert.ok(want.cond(got.conds), `${name}: INFO ${iid} (${want.why}) lacks its filter: ${JSON.stringify(got.conds)}`);
    }
    if (sc.extra) sc.extra(d, await scenarioMod(sc.file));
  });

  if (sc.plans.length) {
    test(`${id} on the retail masters: the planner answers each stage with the line ${id} clicks`, { skip: noData }, async () => {
      const plans = await plansFor(sc.planQuests);
      const info = await scenarioInfo(sc.file);
      for (const [quest, stage, name, choice] of sc.plans) {
        const step = plans.find((p) => p.id === quest)?.steps.find((s) => s.stage === stage);
        assert.ok(step, `the planner has no step for ${quest} ${stage}`);
        assert.ok(info[name]!.includes(step.expectInfo ?? ''), `${quest} ${stage} is answered by ${step.expectInfo} in the engine's INFO order, not by ${name} (${info[name]})`);
        if (choice) assert.ok(step.choices?.some((c) => info[choice]!.includes(c.expectInfo)), `${quest} ${stage}: the planner's choices ${JSON.stringify(step.choices)} do not reach ${choice} (${info[choice]})`);
      }
    });
  }
}

// OT3-270 (forkrule.lua HOSTILE_FIGHT): a blow on an actor whose AI Fight is 80 or more forks nothing. s1401 asked for a
// phase.fork of Calvario (Fight 90) and a body standing for B; it would have failed on its first run.
test('s1401-s1404: a kill checked as private is of an actor that forks, a shared one of a hostile', { skip: noData }, async () => {
  type Rec = { type: string };
  const { readRecords, sub, zstr } = await import('../tools/esm-reader.mjs' as string) as {
    readRecords: (f: string) => Iterable<Rec>; sub: (r: Rec, k: string) => Buffer; zstr: (b: Buffer) => string };
  const victims: Record<string, { s: string; kill: 'privateKill' | 'sharedKill' }> = { gothren: { s: 's1404-telvanni-hortator-votes-per-character.mjs', kill: 'privateKill' },
    calvario: { s: 's1401-zainab-bride-per-character.mjs', kill: 'sharedKill' } };
  for (const v of ['ulath-pal', 'ahaz', 'ashu-ahhe', 'ranabi']) victims[v] = { s: 's1402-erabenimsun-war-lovers-per-character.mjs', kill: 'privateKill' };
  const seen = new Set<string>();
  for (const r of readRecords(join(MW!, 'Morrowind.esm'))) {
    const v = r.type === 'NPC_' ? victims[zstr(sub(r, 'NAME')).toLowerCase()] : undefined;
    if (!v) continue;
    const id = zstr(sub(r, 'NAME')).toLowerCase(), fight = sub(r, 'AIDT')[2]!;
    seen.add(id);
    assert.equal(fight >= 80 ? 'sharedKill' : 'privateKill', v.kill, `${id} has Fight ${fight}`);
    const src = readFileSync(join(DIR, v.s), 'utf8');
    assert.ok(src.includes(`${v.kill}(ctx, a, [b]`) && !src.includes(`${v.kill === 'privateKill' ? 'sharedKill' : 'privateKill'}(ctx`), `${v.s} checks ${id} with ${v.kill}`);
  }
  assert.deepEqual([...seen].sort(), Object.keys(victims).sort());
});
