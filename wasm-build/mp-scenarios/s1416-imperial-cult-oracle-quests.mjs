// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1416: THE IMPERIAL CULT'S ORACLE LINE FOR TWO PLAYERS, BEFORE THE SKULL CRUSHER: Lalatia Varian's
// Oracle's Quests (IC24_OracleQuest), the Ring of the Wind (IC25_JonHawker, with the captive Jon
// Hawker), the Boots of the Apostle (IC26_AmaNin, the captive Ama Nin), Adusamsi's rescue
// (IC27_Oracle / IC27_Oracle_A) and Urjorad's scroll (IC28_Urjorad). IC29_Crusher is s1140's.
// Ticket OT3-1056 (the full-game two-player gap "Imperial Cult: the oracle line IC24-IC28").
// Runs on _chain2p.mjs.
// WHAT IT PROVES: (1) the freed captives. Jon Hawker is freed by a Divine Intervention scroll and
// his result script DISABLES him: A frees him while B stands in the same cave and B still sees him
// standing (a dialogue's Disable is the character's own, not the shared world's); B then frees him
// too, with its own scroll, and is given its own gifts. (2) The line runs out of step: both swear
// the oath, take the ring errand and free Jon; A alone brings the ring to Lalatia (IC25 50), takes
// the boots, rescues Adusamsi and recovers Urjorad's scroll (IC26-IC28) while B's IC25_JonHawker
// stays at 1, Lalatia's greeting answers B with the ring line not the boots line, and none of A's
// rewards (Mara's skirt and blouse, Adusamsi's ring) reach B.
// The ids, read from Morrowind.esm (pinned by server/test/s1416plan.test.ts):
//   Lalatia (Imperial Chapels), "oracle's quests": 113162436914361914 (rank 4) offers 4 / 5 / 6;
//     choice 5 = 75269684659829701 offers 1 / 2 / 3; choice 1 = 144639881200232761: IC24 1.
//     "ring in darkness" 1404550722132628406 (IC24 >= 1): IC25_JonHawker 1 and 2 sc_divineintervention,
//     2 sc_vigor, 2 sc_vitality. The report (holds ring_wind_unique, IC25_JonHawker_free >= 5) 186405935283923376
//     offers 2 / 3; choice 3 = 12934243098927089: IC25 50. Greetings: 1146100011578214580
//     (IC25 >= 50): IC26_AmaNin 1; 11425140572559723664 (holds boots_apostle_unique, IC26_AmaNin_free >= 5): IC26 60;
//     844813578620715410 (IC26 >= 50): IC27_Oracle 1; 55971413168782832 (IC27_Oracle_A >= 40):
//     IC27 50 and Adusamsi's ring; 82235685474427401 (IC27 >= 50): IC28_Urjorad 1; 27787171622323417104
//     (holds the scroll): IC28 50.
//   Jon Hawker (Nammu), "divine intervention": 27024195352719422090 (no scroll held): IC25_JonHawker_free
//     1; 105418323257312223 (scroll held, free >= 1) offers 3 / 4; choice 3 = 493197851392013947:
//     free 5, the scroll taken, Zenithar's Warning and Wiles, Disable.
//   Ama Nin (Berandas Underground): the same two lines, 1128619038211112222 / 292981449246703859 /
//     5080143422909823943 (IC26_AmaNin_free 5, Mara's skirt and blouse).
//   Adusamsi (Rotheran Arena), greeting: 1341589332622117393: IC27_Oracle_A 10; with her ring and
//     no claymore 2359534103050821244: 40.
// SEAMS (logged): Imperial Cult rank 4 (s1144's ranks), IC25 10 is Adibael's and Arantamo's
// riddle (not played: the ring is given), the ring, IC26_AmaNin_free 1 (her "haven't got a scroll"
// line, played for Jon), the boots, Adusamsi's ring and Urjorad's scroll.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: Jon's two lines answer by the scroll count only (the
// unscrolled first ask comes BEFORE Lalatia hands out scrolls, so A and B hold none); the Disable
// in a dialogue result is the engine's local one.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, give:, quest:, topic:). Unrun at commit time.
import { toughen } from './_journey.mjs';
import { standingExpr } from './_phase.mjs';
import { runChain } from './_chain2p.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

const LALATIA = 'lalatia varian', JON = 'jon hawker', AMA = 'ama nin_disguisemara', ADU = 'adusamsi assurnarairan';
export const SPEC = {
  tag: 'orq', what: "the oracle's quests, a captive freed for each character", marks: [1422, 1423],
  start: { cell: 'Ebonheart, Imperial Chapels', npc: LALATIA },
  places: {
    lalatia: { npc: LALATIA, cell: 'Ebonheart, Imperial Chapels', x: 109, y: -376, z: 22 },
    jon: { npc: JON, cell: 'Nammu', x: -704, y: 4931, z: -56, door: 'ex_cave_door_01' },
    ama: { npc: AMA, cell: 'Berandas, Underground', x: -5186, y: 5956, z: -69, door: 'in_strong_vaultdoor00' },
    adusamsi: { npc: ADU, cell: 'Rotheran, Arena', x: 1089, y: 34, z: -681 },
  },
  quests: ['ic24_oraclequest', 'ic25_jonhawker', 'ic25_jonhawker_free', 'ic26_amanin', 'ic26_amanin_free', 'ic27_oracle', 'ic27_oracle_a', 'ic28_urjorad'],
  joins: [{ faction: 'imperial cult', seam: 4, why: "the oracle's quests are for rank 4; s1144 plays the ranks" }],
  prepare: (ctx, c) => toughen(ctx, c, 5), // Nammu's smugglers, Berandas and the Rotheran arena are hostile
  steps: [
    { move: 'lalatia' },
    { talk: LALATIA, topic: "oracle's quests", expectInfo: '113162436914361914', choices: [{ n: 5, expectInfo: '75269684659829701' }, { n: 1, expectInfo: '144639881200232761' }], reaches: ['ic24_oraclequest', 1] },
    // Jon Hawker, first without a scroll (he has none to give: free 1), then freed with one.
    { move: 'jon' },
    { talk: JON, topic: 'divine intervention', expectInfo: '27024195352719422090', reaches: ['ic25_jonhawker_free', 1] },
    { move: 'lalatia' },
    { talk: LALATIA, topic: 'ring in darkness', expectInfo: '1404550722132628406', reaches: ['ic25_jonhawker', 1], gets: [['sc_divineintervention', 2]] },
    { move: 'jon' },
    { talk: JON, topic: 'divine intervention', expectInfo: '105418323257312223', choices: [{ n: 3, expectInfo: '493197851392013947' }], reaches: ['ic25_jonhawker_free', 5],
      takes: [['sc_divineintervention', 1]], gets: [["zenithar's_warning", 1], ["zenithar's_wiles", 1]], who: 'a' },
    { run: async (ctx, { a, b, f }) => {
      await ctx.sleep(6_000);
      if (!(await b.eval(standingExpr(JON)))) f.add("B does not see Jon Hawker standing after A freed him: A's dialogue Disable reached B");
      if (await a.eval(standingExpr(JON))) f.add("A still sees Jon Hawker standing after freeing him (the result script's Disable)");
    }, log: 'A freed Jon Hawker; B, in the same cave, still sees him' },
    { talk: JON, topic: 'divine intervention', expectInfo: '105418323257312223', choices: [{ n: 3, expectInfo: '493197851392013947' }], reaches: ['ic25_jonhawker_free', 5],
      takes: [['sc_divineintervention', 1]], gets: [["zenithar's_warning", 1], ["zenithar's_wiles", 1]], who: 'b', log: 'B freed Jon Hawker with its own scroll' },
    // A alone takes the line on: the ring, the boots, Adusamsi, Urjorad.
    { seam: 'item', id: 'ring_wind_unique', n: 1, who: 'a', why: "Adibael's and Arantamo's riddle and the Ring of the Wind's cave are not played" },
    { move: 'lalatia', who: 'a' },
    { talk: LALATIA, topic: 'ring in darkness', expectInfo: '186405935283923376', choices: [{ n: 3, expectInfo: '12934243098927089' }], reaches: ['ic25_jonhawker', 50], who: 'a' },
    { talk: LALATIA, expectInfo: '1146100011578214580', reaches: ['ic26_amanin', 1], who: 'a' },
    { move: 'ama', who: 'a' },
    { seam: 'quest', quest: 'ic26_amanin_free', stage: 1, who: 'a', why: "Ama Nin's unscrolled first answer is the one Jon Hawker's played above" },
    { talk: AMA, topic: 'divine intervention', expectInfo: '292981449246703859', choices: [{ n: 3, expectInfo: '5080143422909823943' }], reaches: ['ic26_amanin_free', 5],
      takes: [['sc_divineintervention', 1]], gets: [['maras_skirt', 1], ['maras_blouse', 1]], who: 'a' },
    { seam: 'item', id: 'boots_apostle_unique', n: 1, who: 'a', why: "the boots' tomb is not played" },
    { move: 'lalatia', who: 'a' },
    { talk: LALATIA, expectInfo: '11425140572559723664', reaches: ['ic26_amanin', 60], who: 'a' },
    { talk: LALATIA, expectInfo: '844813578620715410', reaches: ['ic27_oracle', 1], who: 'a' },
    { move: 'adusamsi', who: 'a' },
    { talk: ADU, expectInfo: '1341589332622117393', reaches: ['ic27_oracle_a', 10], who: 'a' },
    { seam: 'item', id: "adusamsi's_ring", n: 1, who: 'a', why: "Llaren Terano's death and the ring are not played" },
    { talk: ADU, expectInfo: '2359534103050821244', reaches: ['ic27_oracle_a', 40], takes: [["adusamsi's_ring", 1]], who: 'a' },
    { move: 'lalatia', who: 'a' },
    { talk: LALATIA, expectInfo: '55971413168782832', reaches: ['ic27_oracle', 50], gets: [["adusamsi's_ring", 1]], who: 'a' },
    { talk: LALATIA, expectInfo: '82235685474427401', reaches: ['ic28_urjorad', 1], who: 'a' },
    { seam: 'item', id: 'sc_fiercelyroastthyenemy_unique', n: 1, who: 'a', why: "Urjorad's Daedric shrine is not played" },
    { talk: LALATIA, expectInfo: '27787171622323417104', reaches: ['ic28_urjorad', 50], takes: [['sc_fiercelyroastthyenemy_unique', 1]], who: 'a', log: "A ran the oracle line to IC28; B holds IC25 at 1 and has none of A's rewards" },
  ],
  pass: "A and B freed Jon Hawker each with their own scroll (he stayed standing for B when A freed him); A alone ran the oracle line to Urjorad's scroll and B's journal and pack held none of it, through the record and a relog",
};

export default (ctx) => runChain(ctx, SPEC);
