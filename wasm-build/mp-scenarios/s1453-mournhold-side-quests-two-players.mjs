// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1453: THE MOURNHOLD SIDE QUESTS (ms_*) FOR TWO PLAYERS (OT3-1051). No scenario and no quest-matrix
// run ever played them. Two sets of quests, each played by one character and then, in round 2, by
// the other through the SAME NPCs (pinned step by step by server/test/s1453plan.test.ts):
//   set X (A in round 1, B in round 2): ms_holyelf (High Pockets), ms_jobhunt (Ilnori Faustus is
//     KILLED by the character, Bols Indalen, Therdon), ms_bouncer (Hession, Denegor), ms_estatesale
//     (Geon Auline, Arnsa Thendas);
//   set Y (B in round 1, A in round 2): ms_matchmaker (Fons Beren, Sunel Hlas, Goval Ralen, Marena
//     Gilnith), ms_cluttercollector (Detritus Caria), ms_battlebots1 (Ignatius Flaccus),
//     ms_crimsonplague (Mehra Helas, Nerile Andaren, Geon Auline: one NPC in two quests of two
//     sets), ms_scrollsales (Ten-Tongues Weerhat).
// What it proves: each quest is each character's own (journal, the story globals MatchmakeFons and
// PlagueActivate, weather: the idle one unchanged after every step); an actor one character KILLED
// (Ilnori Faustus) is standing for the other when its turn comes (FINDING otherwise); nothing the
// quests pay (gold, books) leaks; both relog onto their own stages and players.db agrees.
// NOT PLAYED: the stages that are scripts or kills of other actors (ms_warlords, ms_blackdart,
// ms_natural, ms_thief, ms_performers, ms_adulterer, ms_summoner, ms_barbarianbook, ms_badpets and the
// later stages of the quests above) and the quest matrix itself: OT3-1051's matrix run is the
// coordinator's (QUEST_MATRIX=1 SCENARIOS=s710 QUEST_PRESET=tribunal, solo and pair).
// THE HOOKS (SEAMS): the planner's dispositions, items and story globals, logged.
// RETAIL DATA (Morrowind + Tribunal) + managed peer + TEST_HOOKS. Unrun at commit time.
import { realTables } from './_phase.mjs';
import { playTwo } from './_tribplay.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;
export const START = 'Mournhold, Great Bazaar';
const GODS = 'mournhold, godsreach', HALL = "mournhold, craftsmen's hall", GUAR = 'mournhold, the winged guar', BAZAAR = 'mournhold, great bazaar';
const COURT = 'mournhold, temple courtyard', IGN = "mournhold, ignatius flaccus' house", GEON = "mournhold, geon auline's house";
const disp = (npc) => ({ disp: [npc, 100], why: "the planner's disposition seam" });

export const SET_X = [
  { npc: 'high_pockets', cell: GODS, at: [364, -626, 212], q: 'ms_holyelf', stage: 10, talk: [['clay-brained nord', '3103123602944418742']] },
  { npc: 'high_pockets', cell: GODS, at: [364, -626, 212], q: 'ms_holyelf', stage: 20, talk: [['had my revenge', '159753255247952331'], [1, '206199461851720931']] },
  { npc: 'high_pockets', cell: GODS, at: [364, -626, 212], q: 'ms_holyelf', stage: 30, talk: [["saryoni's sermons", '1335531688277659479'], [1, '2263911968445330526']], pre: [{ item: ['bk_saryonissermons', 1], why: 'the book the sermon is about' }] },
  { npc: 'ilnori_faustus', cell: HALL, at: [88, 1236, -124], q: 'ms_jobhunt', stage: 1, talk: [['become an adventurer', '10847146571599122168']] },
  { kill: 'ilnori_faustus', cell: HALL, at: [88, 1236, -124] },
  { npc: 'bols indalen', cell: HALL, at: [79, 1421, -101], q: 'ms_jobhunt', stage: 10, talk: [['ilnori faustus', '22994285112239929504']] },
  { npc: 'therdon', cell: GUAR, at: [-561, 696, -348], q: 'ms_jobhunt', stage: 20, talk: [['drink away', '1924184011407624986'], [1, '11446266333137416728'], [2, '2545215469614928165']] },
  { npc: 'hession', cell: GUAR, at: [-141, 162, 156], q: 'ms_bouncer', stage: 10, talk: [['some work', '299763076779795897'], [1, '3167635102034421974']] },
  { npc: 'denegor', cell: GUAR, at: [129, 11, 150], q: 'ms_bouncer', stage: 20, talk: [['causing problems', '1768268483140018819'], [1, '643514478144145764']], pre: [disp('denegor')] },
  { npc: 'geon auline', cell: GEON, at: [68, 394, -115], q: 'ms_estatesale', stage: 10, talk: [['collector', '2311161141269921179']] },
  { npc: 'geon auline', cell: GEON, at: [68, 394, -115], q: 'ms_estatesale', stage: 20, talk: [['droth dagger', '396017539366711941'], [1, '218692149495794048']] },
  { npc: 'arnsa thendas', cell: 'mournhold, thendas manor', at: [55, 430, -98], q: 'ms_estatesale', stage: 25, talk: [['know my husband', '1462724598217851392'], [2, '2808077562358230196']] },
];
export const SET_Y = [
  { npc: 'fons beren', cell: BAZAAR, at: [2958, 592, 320], q: 'ms_matchmaker', stage: 10, talk: [['women', '2225438192685818740']], pre: [{ gvar: ['MatchMakeFons', 1], why: "the matchmaker's first global (the planner's seam)" }] },
  { npc: 'sunel hlas', cell: 'mournhold, trader', at: [6, 432, -358], q: 'ms_matchmaker', stage: 20, talk: [['foolishness', '25695289582267421091']] },
  { npc: 'goval ralen', cell: COURT, at: [-3781, -1837, 146], q: 'ms_matchmaker', stage: 30, talk: [['women', '145757643415717998']] },
  { npc: 'marena gilnith', cell: BAZAAR, at: [-3328, 273, 57], q: 'ms_matchmaker', stage: 50, talk: [['meet someone new', '680328206130925809'], [1, '253165079376113390'], [3, '32536274573038031230']] },
  { npc: 'detritus caria', cell: HALL, at: [-70, 1244, 150], q: 'ms_cluttercollector', stage: 1, talk: [['my collection', '15631744188042457'], [1, '29562822124522031']] },
  { npc: 'detritus caria', cell: HALL, at: [-70, 1244, 150], q: 'ms_cluttercollector', stage: 10, talk: [['my collection', '14002186871846929153'], [3, '4187652432496126']],
    pre: [{ item: ['misc_clothbolt_02', 1], why: 'her first two pieces' }, { item: ['misc_imp_silverware_pitcher', 1], why: 'her first two pieces' }] },
  { npc: 'ignatius_flaccus', cell: IGN, at: [155, -330, -370], q: 'ms_battlebots1', stage: 1, talk: [['repair my bots', '10923285933072112500'], [1, '3156351741324213962']] },
  { npc: 'ignatius_flaccus', cell: IGN, at: [155, -330, -370], q: 'ms_battlebots1', stage: 10, talk: [['repair my bots', '1899319002101522916'], [3, '26701409899124786']], pre: [{ item: ['ingred_scrap_metal_01', 10], why: 'the scrap she asks for' }] },
  { npc: 'mehra helas', cell: COURT, at: [459, -1912, 452], q: 'ms_crimsonplague', stage: 10, talk: [['latest rumors', '205132519459420870']], pre: [{ gvar: ['PlagueActivate', 1], why: "the plague's start (the planner's seam)" }, { quest: ['bm_rumors', 50], why: 'below 50 the Solstheim rumour answers first' }] },
  { npc: 'nerile andaren', cell: 'mournhold temple: hall of ministry', at: [1455, -241, -370], q: 'ms_crimsonplague', stage: 20, talk: [['cure disease potion', '26232230222930126739']] },
  { npc: 'geon auline', cell: GEON, at: [68, 394, -115], q: 'ms_crimsonplague', stage: 30, talk: [['cure disease potion', '2500013613722825900'], [3, '4700105752189125138']] },
  { npc: 'ten-tongues_weerhat', cell: 'mournhold, pawnbroker', at: [-29, 303, -365], q: 'ms_scrollsales', stage: 10, talk: [['special offers', '29950135741694612978']], pre: [disp('ten-tongues_weerhat')] },
  { npc: 'ten-tongues_weerhat', cell: 'mournhold, pawnbroker', at: [-29, 303, -365], q: 'ms_scrollsales', stage: 20, talk: [['special offers', '326283064751725005'], [3, '196130823143679631']] },
];

export default async function run(ctx) {
  await playTwo(ctx, {
    tag: 'side', start: START, tough: 3, // plague rats beside Nerile, battle bots at Ignatius Flaccus's
    quests: ['ms_holyelf', 'ms_jobhunt', 'ms_bouncer', 'ms_estatesale', 'ms_matchmaker', 'ms_cluttercollector', 'ms_battlebots1', 'ms_crimsonplague', 'ms_scrollsales', 'bm_rumors'],
    globals: ['matchmakefons', 'plagueactivate'],
    rounds: [{ a: SET_X, b: SET_Y }, { a: SET_Y, b: SET_X }],
    what: 'The Mournhold side quests for two players',
    pass: "each character played both sets of Mournhold side quests on its own through the same NPCs; Ilnori Faustus, killed by one, stood for the other; the other never moved; both relogged onto their own stages",
  });
}
