// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1415: THE IMPERIAL CULT'S RICH-MAN AND POOR-CLERK ERRANDS FOR TWO PLAYERS: IC13_rich (Cunius
// Pelelius's 500-drake donation to the Widows and Orphans Fund, three ways to press him) and
// IC14_Ponius (Canctunian Ponius's pledge and his embezzling clerk Mossanon, nine steps). Ticket
// OT3-1056 (the full-game two-player gap "Imperial Cult middle: IC13, IC14"). IC9-IC12 are s1414's.
// Runs on _chain2p.mjs.
// WHAT IT PROVES: Cunius gives each character its own outcome by that character's own choice: A
// blackmails him with the slave's testimony (choice 8: IC13_rich 40, three raw ebony) and B with the
// skimming rumour (choice 7: IC13_rich 15, no ebony, -10 disposition); neither is given the other's
// line, ebony or journal. Both then pay Iulus 500 gold (the same report line, each from its own
// pack). IC14: both take Ponius's errand and hear his pledge and the embezzlement (IC14 18); A
// alone gets the gold back (IC14 40, 45: Ponius pays the 1000-drake pledge out of A's report) and is
// paid by Iulus (IC14 50, zenithar_whispers) while B stays at 18 and holds no pledge gold.
// The ids, read from Morrowind.esm (pinned by server/test/s1415plan.test.ts):
//   IC13: Iulus's greeting 2523525199523931301 (IC12 >= 50): IC13 1. Cunius, "donate 500 drakes":
//     23075179022236825180 offers 1 / 2 / 3; choice 3 = 24001541486741632: IC13 10. Once IC13_slave
//     is set: 323017355327213468 offers 6 / 7 / 8; choice 8 = 1393132009206505543: IC13 40 and 3
//     raw ebony; choice 7 = 3165523743834030874: IC13 15 and -10 disposition. The report
//     2837842662727127053 (500 gold held) offers 3; choice 3 = 18144192127230516: IC13 50, takes
//     500 gold, six scrolls, +reputation.
//   IC14: Iulus's greeting 1819715222267013184 (IC13 >= 50): IC14 1. Ponius (East Empire Company Hall)
//     "1000-drake pledge" 2582528093292722917 offers 1 / 2; choice 1 = 6155188911816721183: IC14 15.
//     "embezzled funds" 31925192002227225729: IC14 18. A, with 2500 gold held at IC14 18 (at 30 the first
//     line is 421511149259335146, "Thank you for your help"): 29024120551773714549 offers 1-5; choice 3 = 147051320712081932: IC14 40, takes 1000 gold. "1000-drake
//     pledge" 24327223743162511959 (IC14 >= 30): IC14 45, +1000 gold. The report 2759312837269722099
//     (1000 gold held) offers 3; choice 3 = 15148161051608012942: IC14 50, takes 1000 gold,
//     zenithar_whispers, +5.
// SEAMS (logged): 100 gold for the join (real), IC_8 to IC12 50 (s1143's and s1414's: Iulus offers the
// first one not taken, before IC13), IC13_slave 1 (the
// escort of the slave Inorra out of the Caldera mine is not played), 500 gold for the report and
// 2500 gold (Mossanon's chase through Sadrith Mora is not played: what his hoard would have been).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: Cunius and Ponius stand at their placed spots; at IC14
// 18 Ponius's first matching line for "embezzled funds" with 2500 gold held is the menu above.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, give:, quest:, topic:). Unrun at commit time.
import { countUntil } from './_journey.mjs';
import { seam } from './_contract.mjs';
import { runChain } from './_chain2p.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

const IULUS = 'iulus truptor', CUNIUS = 'cunius pelelius', PONIUS = 'canctunian ponius';
async function prepare(ctx, c) {
  seam(ctx, c, "100 gold given with give:gold_100 (the join's 50 gold, s483)");
  await c.cmd('give:gold_100');
  const g = await countUntil(ctx, c, 'gold_001', (n) => n >= 50, 20_000);
  if (g < 50) throw new Error(`${c.name}: holds ${g} gold after give:gold_100; the 50-gold join cannot answer`);
}

export const SPEC = {
  tag: 'wfp', what: "the widows' fund and Ponius's pledge, each character by its own choice", marks: [1420, 1421],
  start: { cell: 'Ebonheart, Imperial Chapels', npc: 'lalatia varian' },
  places: {
    iulus: { npc: IULUS, cell: 'Ebonheart, Imperial Chapels', x: 580, y: -392, z: -493 },
    cunius: { npc: CUNIUS, cell: "Caldera, Governor's Hall", x: 14, y: 302, z: -116 },
    ponius: { npc: PONIUS, cell: 'Ebonheart, East Empire Company Hall', x: 1151, y: 310, z: 14 },
  },
  quests: ['ic_8_nord_alms', 'ic9_argonian_alms', 'ic10_buckmoth_alms', 'ic11_shirt', 'ic12_dinner', 'ic13_slave', 'ic13_rich', 'ic14_ponius'],
  joins: [{ faction: 'imperial cult', npc: 'lalatia varian', steps: [{ topic: 'join the imperial cult' }, { choice: 1 }] }],
  prepare,
  steps: [
    { seam: 'quest', quest: 'ic_8_nord_alms', stage: 50, why: "the Skyrim Mission's four Nords are s1143's" },
    ...['ic9_argonian_alms', 'ic10_buckmoth_alms', 'ic11_shirt', 'ic12_dinner'].map((quest) => ({ seam: 'quest', quest, stage: 50, why: "the almoner chain is s1414's" })),
    { move: 'iulus' },
    { talk: IULUS, expectInfo: '2523525199523931301', reaches: ['ic13_rich', 1] },
    { move: 'cunius' },
    { talk: CUNIUS, topic: 'donate 500 drakes', expectInfo: '23075179022236825180', choices: [{ n: 3, expectInfo: '24001541486741632' }], reaches: ['ic13_rich', 10] },
    { seam: 'quest', quest: 'ic13_slave', stage: 1, why: "the slave Inorra's escort out of the Caldera mine is not played" },
    { talk: CUNIUS, topic: 'donate 500 drakes', expectInfo: '323017355327213468', choices: [{ n: 8, expectInfo: '1393132009206505543' }], reaches: ['ic13_rich', 40],
      gets: [['ingred_raw_ebony_01', 3]], who: 'a', log: "A pressed Cunius with the slave's testimony" },
    { talk: CUNIUS, topic: 'donate 500 drakes', expectInfo: '323017355327213468', choices: [{ n: 7, expectInfo: '3165523743834030874' }], reaches: ['ic13_rich', 15],
      who: 'b', log: "B pressed Cunius with the skimming rumour: no ebony" },
    { seam: 'item', id: 'gold_001', n: 500, why: "the donation Cunius would have paid is not played" },
    { move: 'iulus' },
    { talk: IULUS, expectInfo: '2837842662727127053', choices: [{ n: 3, expectInfo: '18144192127230516' }], reaches: ['ic13_rich', 50],
      takes: [['gold_001', 500]], gets: [['sc_blackdespair', 1], ['sc_elevramssty', 1]], log: 'both paid Iulus the donation from their own packs' },
    // IC14
    { talk: IULUS, expectInfo: '1819715222267013184', reaches: ['ic14_ponius', 1] },
    { move: 'ponius' },
    { talk: PONIUS, topic: '1000-drake pledge', expectInfo: '2582528093292722917', choices: [{ n: 1, expectInfo: '6155188911816721183' }], reaches: ['ic14_ponius', 15] },
    { talk: PONIUS, topic: 'embezzled funds', expectInfo: '31925192002227225729', reaches: ['ic14_ponius', 18] },
    { seam: 'item', id: 'gold_001', n: 2500, who: 'a', why: "the hoard Mossanon would have held (his chase through Sadrith Mora is not played)" },
    { talk: PONIUS, topic: 'embezzled funds', expectInfo: '29024120551773714549', choices: [{ n: 3, expectInfo: '147051320712081932' }], reaches: ['ic14_ponius', 40],
      takes: [['gold_001', 1000]], who: 'a' },
    { talk: PONIUS, topic: '1000-drake pledge', expectInfo: '24327223743162511959', reaches: ['ic14_ponius', 45], gets: [['gold_001', 1000]], who: 'a', log: "Ponius paid A's pledge; B holds IC14 at 18" },
    { move: 'iulus', who: 'a' },
    { talk: IULUS, expectInfo: '2759312837269722099', choices: [{ n: 3, expectInfo: '15148161051608012942' }], reaches: ['ic14_ponius', 50],
      takes: [['gold_001', 1000]], gets: [['zenithar_whispers', 1]], who: 'a', log: "A finished IC14; B stays at 18" },
  ],
  pass: "A and B pressed Cunius Pelelius by different choices and each got only their own outcome; both paid Iulus from their own packs, and A alone finished Ponius's errand while B stayed at 18, through the record and a relog",
};

export default (ctx) => runChain(ctx, SPEC);
