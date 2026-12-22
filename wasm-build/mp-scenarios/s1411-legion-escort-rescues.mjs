// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1411: THE IMPERIAL LEGION'S ESCORT RESCUES FOR TWO PLAYERS: General Darius's pilgrim Madura Seran
// (IL_RescuePilgrim, bought from Abassel for 500 gold) and the tax collector Ragash gra-Shuzgub
// (IL_RescueRagash, released by Baladas Demnevanni). Ticket OT3-1056 (the full-game two-player gap
// "Imperial Legion: the escort rescues"). Runs on _chain2p.mjs.
// WHAT IT PROVES: an escort follows ONE character (AiFollow Player), but the world has ONE Madura
// and ONE Ragash. Each player must be able to start the escort by their own "Follow me" (choice)
// and each journal must reach 50 and, once the walk is done, 70 and 100 on their own: the second
// player to ask is a `soft` step, so a refusal ("I already follow someone", a missing line) is a
// FINDING and the run goes on. Abassel's price is paid per character (500 gold each, from give:
// seams), Baladas's release is per character (the cell key is not taken from B because A had it),
// and Darius pays each by their own journal (IL_RescuePilgrim >= 70, IL_RescueRagash >= 70).
// The ids, read from Morrowind.esm (pinned by server/test/s1411plan.test.ts):
//   Darius, Gnisis Madach Tradehouse: "madura seran" = 28202294273180732340 (IL_GnisisBlight >= 100):
//     IL_RescuePilgrim 10; the pay 854610607761931976 (>= 70): 100, Disable Madura. "ragash
//     gra-shuzgub" = 1939027571026016986 (IL_RescuePilgrim >= 100): IL_RescueRagash 10; the pay
//     2915623406106918097 (>= 70): 100, +5 reputation, Disable Ragash.
//   Abassel, Aidanat Camp yurt: "madura seran" = 1555068822039125648 (500 gold) offers 1 "Pay 500
//     drakes"; choice 1 = 413322904195818531: IL_RescuePilgrim 40, RemoveItem gold_001 500.
//   Madura, same yurt: "travel together" = 5140669844524802 (>= 40) offers 1 / 2; choice 1 =
//     91475302620620366: IL_RescuePilgrim 50, AiFollowCell to the Ald Velothi outpost.
//   Baladas, Gnisis Arvs-Drelen: "ragash gra-shuzgub" = 2699922789121932027 offers 1 "Ragash learned
//     her lesson"; choice 1 = 1317713382644329420: IL_RescueRagash 40.
//   Ragash, same cell: "get me out" = 6157729145474456 offers 3 "Yes, follow me"; choice 3 =
//     1910828842270183680: IL_RescueRagash 50, AiFollow.
// SEAMS (logged): IL_GnisisBlight 100, Legion rank 1 and the uniform, 500 gold each, Abassel's and
// Baladas's disposition (60), and the walks: madurafollow and ragashscript write 70 on arrival at
// the outpost / Gnisis, which no escort walks here (the peer's follow is s1050's and the
// escort scenarios'), so IL_RescuePilgrim 70 and IL_RescueRagash 70 are set with quest:.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: each NPC stands where placed in its cell; "get me out"
// and "travel together" offer the same menu to the second character after the first has said Follow.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, give:, quest:, mwscript:, topic:). Unrun at commit time.
import { toughen } from './_journey.mjs';
import { legionDress, runChain } from './_chain2p.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;

export const SPEC = {
  tag: 'ler', what: "the Legion's escort rescues, two followers of one NPC", marks: [1412, 1413],
  start: { cell: 'Gnisis, Madach Tradehouse', npc: 'general darius' },
  places: {
    darius: { npc: 'general darius', cell: 'Gnisis, Madach Tradehouse', x: 409, y: 1122, z: -872 },
    abassel: { npc: 'abassel asserbassalit', cell: "Aidanat Camp, Abassel's Yurt", x: 161, y: -6, z: -88 },
    madura: { npc: 'madura seran', cell: "Aidanat Camp, Abassel's Yurt", x: 56, y: 162, z: -102 },
    baladas: { npc: 'baladas demnevanni', cell: 'Gnisis, Arvs-Drelen', x: 3629, y: 4545, z: 779 },
    ragash: { npc: 'ragash gra-shuzgub', cell: 'Gnisis, Arvs-Drelen', x: 2270, y: 6480, z: 0 },
  },
  quests: ['il_gnisisblight', 'il_rescuepilgrim', 'il_rescueragash'],
  joins: [{ faction: 'imperial legion', seam: 1, why: "Darius's join is s482's" }],
  dress: legionDress,
  prepare: (ctx, c) => toughen(ctx, c, 2), // Arvs-Drelen's rats and skeletons against a 35-health character
  steps: [
    { seam: 'quest', quest: 'il_gnisisblight', stage: 100, why: "the blight line before the rescues is the matrix's" },
    { talk: 'general darius', topic: 'madura seran', expectInfo: '28202294273180732340', reaches: ['il_rescuepilgrim', 10] },
    // Abassel: each pays their own 500 drakes.
    { move: 'abassel' },
    { seam: 'item', id: 'gold_001', n: 500, why: 'the ransom: gold is not earned here' },
    { seam: 'disp', npc: 'abassel asserbassalit', value: 60, why: 'persuasion is not played' },
    { talk: 'abassel asserbassalit', topic: 'madura seran', expectInfo: '1555068822039125648', choices: [{ n: 1, expectInfo: '413322904195818531' }],
      reaches: ['il_rescuepilgrim', 40], takes: [['gold_001', 500]], log: 'both paid Abassel their own 500 drakes' },
    // Madura follows ONE of them; the other asks too.
    { move: 'madura' },
    { talk: 'madura seran', topic: 'travel together', expectInfo: '5140669844524802', choices: [{ n: 1, expectInfo: '91475302620620366' }],
      reaches: ['il_rescuepilgrim', 50], soft: true, log: 'both asked Madura to follow (one escort, two followers)' },
    { seam: 'quest', quest: 'il_rescuepilgrim', stage: 70, why: 'madurafollow writes 70 at the Ald Velothi outpost; no escort walk is played' },
    { move: 'darius' },
    { talk: 'general darius', topic: 'madura seran', expectInfo: '854610607761931976', reaches: ['il_rescuepilgrim', 100], log: "Darius closed each player's pilgrim by their own 70" },
    // Ragash: B first, then A.
    { talk: 'general darius', topic: 'ragash gra-shuzgub', expectInfo: '1939027571026016986', reaches: ['il_rescueragash', 10] },
    { move: 'baladas' },
    { seam: 'disp', npc: 'baladas demnevanni', value: 60, why: 'persuasion is not played' },
    { talk: 'baladas demnevanni', topic: 'ragash gra-shuzgub', expectInfo: '2699922789121932027', choices: [{ n: 1, expectInfo: '1317713382644329420' }],
      reaches: ['il_rescueragash', 40], who: 'ba' },
    { move: 'ragash' },
    { talk: 'ragash gra-shuzgub', topic: 'get me out', expectInfo: '6157729145474456', choices: [{ n: 3, expectInfo: '1910828842270183680' }],
      reaches: ['il_rescueragash', 50], soft: true, who: 'ba', log: 'both asked Ragash to follow, B first' },
    { seam: 'quest', quest: 'il_rescueragash', stage: 70, why: 'ragashscript writes 70 at the door of Gnisis; no escort walk is played' },
    { move: 'darius' },
    { talk: 'general darius', topic: 'ragash gra-shuzgub', expectInfo: '2915623406106918097', reaches: ['il_rescueragash', 100], who: 'ba' },
  ],
  pass: "A and B each bought Madura Seran and released Ragash by their own journal; the two escorts followed whoever asked, and Darius paid each by their own 70",
};

export default (ctx) => runChain(ctx, SPEC);
