// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1414: THE IMPERIAL CULT'S ALMONER CHAIN AFTER THE SKYRIM MISSION FOR TWO PLAYERS: Iulus Truptor's
// IC9_Argonian_alms (the Argonian Mission's Kilaya), IC10_Buckmoth_alms (Ald-ruhn donors: Codus
// Callonus), IC11_shirt (Falanaamo's red shirt) and IC12_dinner (Cyrodilic brandy from Benunius
// Agrudilius). Ticket OT3-1056 (the full-game two-player gap "Imperial Cult middle: Iulus IC9-IC12";
// s1143 is IC_8's four Nords). IC13/IC14 (Ponius) are s1415's. Runs on _chain2p.mjs.
// WHAT IT PROVES: each donor gives once PER CHARACTER (s1143's finding, here for Kilaya, Codus,
// Falanaamo and Benunius): A and B ask the same four people and each is handed its own gift, its own
// journal (IC9, IC10_codus, IC11, IC12_Benunius) and its own gold, never told it was given already
// because the other asked first. Iulus pays each hand-in by that character's own journal: IC9 and
// IC10 are handed in by B first (order 'ba') and A second; A then goes on to IC11 and IC12 while B
// stays at IC11 1. Each pay line's reputation (+5 / +10) lands on the handing-in character only.
// The ids, read from Morrowind.esm (pinned by server/test/s1414plan.test.ts), Iulus's GREETINGS in
// the Imperial Chapels unless named:
//   IC9: take 219701738499246889 (IC_8_Nord_alms >= 50): IC9 1. Kilaya (Argonian Mission), "alms for
//     the poor": 18853478199388158 (100 gold, IC9 10) or 14484145711280732528 (200 gold, IC9 20) by
//     her disposition. Report 22618115252730520565 (>= 200 gold held) offers 3; choice 3 =
//     2827257343209313250: IC9 50, takes 100 gold, 2 p_fortify_luck_e, +5.
//   IC10: take 1122611769735921433 (IC9 >= 50): IC10 1. Codus Callonus (Ald-ruhn), "alms for the
//     poor" 396714621731730503: IC10_codus 1, 20 gold. Report 7830184238734082 offers 3; choice 3 =
//     583217133239663238: IC10 50, takes 100 gold, two scrolls, +5.
//   IC11: take 8371922799918430 (IC10 >= 50): IC11 1. Falanaamo (Caldera), "shirt and vest"
//     1589285712415113961: IC11 10, 2 common_shirt_04_c. Report 14286364631627973 offers 3; choice 3
//     = 30914293711765026391: IC11 50, the shirt taken, bookskill_mercantile5, +5.
//   IC12: take 24392285302849828808 (IC11 >= 50): IC12 1. Benunius (Balmora Lucky Lockup), "donate
//     cyrodilic brandy" 17483127032878823127 (disposition 70): IC12_Benunius 5, 1 brandy. Report
//     189381231108376012 (5 brandy held) offers 3; choice 3 = 3942400537869054: IC12 50, 5 brandy
//     taken, Right and Left Hand of Zenithar, +5.
// SEAMS (logged): 100 gold for the join (real, s483's), IC_8_Nord_alms 50 (s1143's), the donors'
// dispositions (Kilaya 50, Codus 70, Falanaamo 80, Benunius 70), 100 more gold for each report
// (the report reads 200 gold held) and the four brandy the other publicans give (Bacola, Dulnea,
// Banor, Benunius's own pair).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the donors stand at their placed spots (the plan test
// pins them); Kilaya answers by her disposition with either of her two lines; a donor's
// ModDisposition on the character's own engine does not reach the other's.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, give:, quest:, mwscript:, topic:). Unrun at commit time.
import { countUntil } from './_journey.mjs';
import { seam } from './_contract.mjs';
import { runChain } from './_chain2p.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

const IULUS = 'iulus truptor';
async function prepare(ctx, c) {
  seam(ctx, c, "100 gold given with give:gold_100 (the join's 50 gold, s483)");
  await c.cmd('give:gold_100');
  const g = await countUntil(ctx, c, 'gold_001', (n) => n >= 50, 20_000);
  if (g < 50) throw new Error(`${c.name}: holds ${g} gold after give:gold_100; the 50-gold join cannot answer`);
}
const report = (info, pay, quest, extra) => ({ talk: IULUS, expectInfo: info, choices: [{ n: 3, expectInfo: pay }], reaches: [quest, 50], ...extra });

export const SPEC = {
  tag: 'alc', what: "Iulus's almoner chain, each donor giving each character once", marks: [1418, 1419],
  start: { cell: 'Ebonheart, Imperial Chapels', npc: 'lalatia varian' },
  places: {
    iulus: { npc: IULUS, cell: 'Ebonheart, Imperial Chapels', x: 580, y: -392, z: -493 },
    kilaya: { npc: 'im_kilaya', cell: 'Ebonheart, Argonian Mission', x: -196, y: -105, z: 263 },
    codus: { npc: 'codus callonus', cell: 'Ald-ruhn, Codus Callonus: Bookseller', x: -15, y: 352, z: -218 },
    falanaamo: { npc: 'falanaamo', cell: 'Caldera, Falanaamo: Clothier', x: 207, y: -470, z: 132 },
    benunius: { npc: 'benunius agrudilius', cell: 'Balmora, Lucky Lockup', x: 314, y: 502, z: -487 },
  },
  quests: ['ic_8_nord_alms', 'ic9_argonian_alms', 'ic10_buckmoth_alms', 'ic10_codus', 'ic11_shirt', 'ic12_dinner', 'ic12_benunius'],
  joins: [{ faction: 'imperial cult', npc: 'lalatia varian', steps: [{ topic: 'join the imperial cult' }, { choice: 1 }] }],
  prepare,
  steps: [
    { seam: 'quest', quest: 'ic_8_nord_alms', stage: 50, why: "the Skyrim Mission's four Nords are s1143's" },
    { move: 'iulus' },
    // IC9
    { talk: IULUS, expectInfo: '219701738499246889', reaches: ['ic9_argonian_alms', 1] },
    { move: 'kilaya' },
    { seam: 'disp', npc: 'im_kilaya', value: 50, why: "the Argonian Mission's regard is persuasion, not played" },
    { talk: 'im_kilaya', topic: 'alms for the poor', expectInfo: ['18853478199388158', '14484145711280732528'], gets: [['gold_001', 100]], log: "Kilaya gave A and B each their own alms" },
    { seam: 'item', id: 'gold_001', n: 100, why: "the report reads 200 gold held; the rest of the goal is the donors' not played here" },
    { move: 'iulus' },
    report('22618115252730520565', '2827257343209313250', 'ic9_argonian_alms', { who: 'ba', takes: [['gold_001', 100]], gets: [['p_fortify_luck_e', 2]], log: "Iulus paid IC9 to B first, then A" }),
    // IC10
    { talk: IULUS, expectInfo: '1122611769735921433', reaches: ['ic10_buckmoth_alms', 1] },
    { move: 'codus' },
    { seam: 'disp', npc: 'codus callonus', value: 70, why: 'persuasion is not played' },
    { talk: 'codus callonus', topic: 'alms for the poor', expectInfo: '396714621731730503', reaches: ['ic10_codus', 1], gets: [['gold_001', 20]], log: "Codus gave each their own 20 gold" },
    { seam: 'item', id: 'gold_001', n: 200, why: "the rest of the Buckmoth fund (the other Ald-ruhn donors) is not played" },
    { move: 'iulus' },
    report('7830184238734082', '583217133239663238', 'ic10_buckmoth_alms', { takes: [['gold_001', 100]], gets: [['sc_fphyggisgemfeeder', 1], ['sc_didalasknack', 1]] }),
    // IC11 and IC12: A alone goes on; B stops after taking IC11.
    { talk: IULUS, expectInfo: '8371922799918430', reaches: ['ic11_shirt', 1] },
    { move: 'falanaamo', who: 'a' },
    { seam: 'disp', npc: 'falanaamo', value: 80, who: 'a', why: 'persuasion is not played' },
    { talk: 'falanaamo', topic: 'shirt and vest', expectInfo: '1589285712415113961', reaches: ['ic11_shirt', 10], gets: [['common_shirt_04_c', 2]], who: 'a' },
    { move: 'iulus', who: 'a' },
    report('14286364631627973', '30914293711765026391', 'ic11_shirt', { who: 'a', takes: [['common_shirt_04_c', 1]], gets: [['bookskill_mercantile5', 1]], log: "A paid IC11; B holds IC11 at 1" }),
    { talk: IULUS, expectInfo: '24392285302849828808', reaches: ['ic12_dinner', 1], who: 'a' },
    { move: 'benunius', who: 'a' },
    { seam: 'disp', npc: 'benunius agrudilius', value: 70, who: 'a', why: 'persuasion is not played' },
    { talk: 'benunius agrudilius', topic: 'donate cyrodilic brandy', expectInfo: '17483127032878823127', reaches: ['ic12_benunius', 5], gets: [['potion_cyro_brandy_01', 1]], who: 'a' },
    { seam: 'item', id: 'potion_cyro_brandy_01', n: 4, who: 'a', why: 'the other publicans (Bacola, Dulnea, Banor) give the rest' },
    { move: 'iulus', who: 'a' },
    report('189381231108376012', '3942400537869054', 'ic12_dinner', { who: 'a', takes: [['potion_cyro_brandy_01', 5]], gets: [['right_hand_of_zenithar', 1], ['left_hand_of_zenithar', 1]], log: "A paid IC12; B is still at IC11 1" }),
  ],
  pass: "A and B asked the same donors and were each given their own alms; Iulus paid each hand-in by that character's own journal, B stopped at IC11 and A went on to IC12, and the record and a relog kept each one's stages",
};

export default (ctx) => runChain(ctx, SPEC);
