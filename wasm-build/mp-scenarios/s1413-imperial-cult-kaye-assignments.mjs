// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1413: THE IMPERIAL CULT'S SHRINE SERGEANT ASSIGNMENTS FOR TWO PLAYERS: Kaye's missing limeware
// bowl (IC15_Missing_Limeware), the haunted house in Caldera (IC16_Haunting) and Okur's restless
// spirit (IC19_Restless_Spirit). Ticket OT3-1056 (the full-game two-player gap "Imperial Cult
// middle: Kaye"; IC18 is s977's). Runs on _chain2p.mjs.
// WHAT IT PROVES: Kaye answers each character by that character's own journal: both take IC15; A
// hands in the bowl and is paid (200 gold, 3 Divine Intervention scrolls, +5 reputation) while B
// stays at 1; A takes IC16 (her greeting reads IC15 >= 50, B has none), kills the ancestor guardian
// in the Heleran Ancestral Tomb with real blows and is paid on A's own Dead count; B then takes
// IC16 and kills the SAME guardian again (Fight 90: it fights in the shared world, so its body lies
// there until it is due again two game hours after A's kill, and the tally is each killer's alone)
// and is paid on B's own. IC19: both take Okur's errand (Kaye's greeting reads IC18_Silver_Staff >= 50); only A hands
// it in. Every step checks the other player's four tracked stages and the items it moved.
// The ids, read from Morrowind.esm (pinned by server/test/s1413plan.test.ts), all Kaye's GREETING
// (the chapel's greeting 5) in the Imperial Chapels:
//   IC15: 72299549489932063 (IC15 < 1) offers 1 "I'm ready for a shrine sergeant assignment"; choice
//     1 = 6749158962630762: IC15 1. The bowl: 1192621886197472006 (IC15 >= 1, holds
//     misc_lw_bowl_chapel) offers 3 "Yes, I have the bowl right here"; choice 3 =
//     4921268101006815158: IC15 50, +5 reputation, 200 gold, 3 sc_divineintervention, the bowl taken.
//   IC16: 287052387491320769 (IC15 >= 50, IC16 < 1): IC16 1. The report 7860157281054513412 (Dead
//     ancestor_guardian_heler >= 1) offers 3; choice 3 = 8169182463758855: IC16 50, +5, 2
//     sc_golnaraseyemaze.
//   IC19: 4052197071301917034 (IC18_Silver_Staff >= 50, IC19 < 1; the IC17 offer 608293261815716099,
//     IC16 >= 50 and IC17_Witch < 1, comes first): IC19 1 and 100 gold. The report
//     4049135821069529895 (IC19 40) offers 3; choice 3 = 28296140012156714344: IC19 50, +5, three
//     scrolls.
// SEAMS (logged): 100 gold for the join, the walk to Caryarel in Gnaar Mok (IC15 25) and the bowl,
// Nedhelas's key (IC16 12), IC17_Witch 50 (not played), IC18_Silver_Staff 50 (s977's) and Okur's four smugglers (IC19 40).
// The join by Lalatia Varian is real (s483's path).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the ancestor guardian stands in Heleran Ancestral Tomb
// at the placed spot and is a winnable fight for a toughened character; Kaye's offer greeting is
// the one a rank-0 member is shown first.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, give:, quest:, hitn:, bounty:, topic:). Unrun at commit time.
import { countUntil, toughen } from './_journey.mjs';
import { seam } from './_contract.mjs';
import { runChain } from './_chain2p.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

const KAYE = 'kaye';
async function prepare(ctx, c) {
  seam(ctx, c, "100 gold given with give:gold_100 (the join's 50 gold, s483)");
  await c.cmd('give:gold_100');
  const g = await countUntil(ctx, c, 'gold_001', (n) => n >= 50, 20_000);
  if (g < 50) throw new Error(`${c.name}: holds ${g} gold after give:gold_100; the 50-gold join cannot answer`);
  await toughen(ctx, c, 4); // the guardian attacks on arrival
}

export const SPEC = {
  tag: 'kay', what: "Kaye's assignments, answered by each character's own journal", marks: [1416, 1417],
  start: { cell: 'Ebonheart, Imperial Chapels', npc: 'lalatia varian' },
  places: {
    kaye: { npc: KAYE, cell: 'Ebonheart, Imperial Chapels', x: 105, y: -97, z: 0 },
    tomb: { npc: 'ancestor_guardian_heler', cell: 'Heleran Ancestral Tomb', x: 5564, y: 3904, z: 14496, door: 'in_velothismall_ndoor_01' },
  },
  quests: ['ic15_missing_limeware', 'ic16_haunting', 'ic17_witch', 'ic18_silver_staff', 'ic19_restless_spirit'],
  joins: [{ faction: 'imperial cult', npc: 'lalatia varian', steps: [{ topic: 'join the imperial cult' }, { choice: 1 }] }],
  prepare,
  steps: [
    // IC15: both take; A alone hands in the bowl.
    { move: 'kaye' },
    { talk: KAYE, expectInfo: '72299549489932063', choices: [{ n: 1, expectInfo: '6749158962630762' }], reaches: ['ic15_missing_limeware', 1] },
    { seam: 'quest', quest: 'ic15_missing_limeware', stage: 25, who: 'a', why: 'the walk to Caryarel in Gnaar Mok is not played' },
    { seam: 'item', id: 'misc_lw_bowl_chapel', n: 1, who: 'a', why: "Caryarel's bowl" },
    { talk: KAYE, expectInfo: '1192621886197472006', choices: [{ n: 3, expectInfo: '4921268101006815158' }], who: 'a',
      reaches: ['ic15_missing_limeware', 50], gets: [['gold_001', 200], ['sc_divineintervention', 3]], takes: [['misc_lw_bowl_chapel', 1]], log: "A handed Kaye the bowl; B's IC15 stays at 1" },
    // IC16: A takes it (B has no IC15 50 yet, so Kaye offers B none) and kills the guardian.
    { talk: KAYE, expectInfo: '287052387491320769', reaches: ['ic16_haunting', 1], who: 'a' },
    { seam: 'quest', quest: 'ic16_haunting', stage: 12, who: 'a', why: "Nedhelas's house in Caldera and his key are not played" },
    { kill: 'ancestor_guardian_heler', who: 'a', at: 'tomb', toughen: 0, shared: true },
    { move: 'kaye', who: 'a' },
    { talk: KAYE, expectInfo: '7860157281054513412', choices: [{ n: 3, expectInfo: '8169182463758855' }], who: 'a',
      reaches: ['ic16_haunting', 50], gets: [['sc_golnaraseyemaze', 2]], log: "A's guardian kill paid Kaye's IC16 report" },
    // B catches up on IC15 and then takes IC16 itself, killing the same guardian again.
    { seam: 'quest', quest: 'ic15_missing_limeware', stage: 25, who: 'b', why: 'the walk to Caryarel in Gnaar Mok is not played' },
    { seam: 'item', id: 'misc_lw_bowl_chapel', n: 1, who: 'b', why: "Caryarel's bowl" },
    { talk: KAYE, expectInfo: '1192621886197472006', choices: [{ n: 3, expectInfo: '4921268101006815158' }], who: 'b',
      reaches: ['ic15_missing_limeware', 50], gets: [['gold_001', 200], ['sc_divineintervention', 3]], takes: [['misc_lw_bowl_chapel', 1]] },
    { talk: KAYE, expectInfo: '287052387491320769', reaches: ['ic16_haunting', 1], who: 'b' },
    { seam: 'quest', quest: 'ic16_haunting', stage: 12, who: 'b', why: "Nedhelas's house in Caldera and his key are not played" },
    { kill: 'ancestor_guardian_heler', who: 'b', at: 'tomb', toughen: 0, shared: true },
    { move: 'kaye', who: 'b' },
    { talk: KAYE, expectInfo: '7860157281054513412', choices: [{ n: 3, expectInfo: '8169182463758855' }], who: 'b',
      reaches: ['ic16_haunting', 50], gets: [['sc_golnaraseyemaze', 2]], log: "B killed the same guardian and was paid on B's own Dead count" },
    // IC19: both take Okur's errand, A alone reports it.
    { seam: 'quest', quest: 'ic17_witch', stage: 50, why: "Kaye offers IC17 before IC19 until it is done; not played" },
    { seam: 'quest', quest: 'ic18_silver_staff', stage: 50, why: "the silver staff errand is s977's" },
    { talk: KAYE, expectInfo: '4052197071301917034', reaches: ['ic19_restless_spirit', 1], gets: [['gold_001', 100]] },
    { seam: 'quest', quest: 'ic19_restless_spirit', stage: 40, who: 'a', why: "Okur's four smugglers in Yasamsi and the amulet are not played" },
    { talk: KAYE, expectInfo: '4049135821069529895', choices: [{ n: 3, expectInfo: '28296140012156714344' }], who: 'a',
      reaches: ['ic19_restless_spirit', 50], gets: [['sc_hellfire', 1], ['sc_summonflameatronach', 1], ['sc_fifthbarrier', 1]], log: "A reported Okur's errand; B stays at 1" },
  ],
  pass: "A and B took Kaye's three assignments at their own pace; each was paid by their own journal and their own kill of the ancestor guardian, and the record and a relog kept each one's stages",
};

export default (ctx) => runChain(ctx, SPEC);
