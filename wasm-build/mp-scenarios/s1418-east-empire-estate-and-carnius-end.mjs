// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1418: BLOODMOON'S EAST EMPIRE COMPANY, THE FACTOR'S ESTATE AND CARNIUS'S END, FOR TWO PLAYERS:
// CO_Estate (Constans Atrius's plan, Aldam Berendus's building crew) and CO_13a (the slaughter of
// the Skaal: Carnius's man's ending, ending in CARNIUS'S OWN DEATH, CO_13a 50). Ticket OT3-1056
// (the full-game two-player gap "East Empire Company: CO_13a and CO_Estate"). s1142 is the Factor's
// CO_13 beside Carnius's man; this is the other half. Runs on _chain2p.mjs.
// WHAT IT PROVES: (1) the estate. Both (ColonySide 2) take Constans's errand and hear Aldam out
// (CO_Estate 10, 20, 30); Aldam, one NPC, is asked to follow ("Follow me") by both (a soft step: a
// refusal is a finding). The building site and CO_Estate 40 are s1460's: ColonyAldam sets his local
// torch to 0 every frame away from the three torches outside. (2) Carnius's end. Both take the slaughter errand and the
// arms from Toralf (CO_13a 10, 20); A kills Carnius with real blows (CO_13a 50 is written by his
// script on his death) and is thanked by Constans (CO_13a 60: the company's ranks raised); B, in
// the same shrine, still SEES Carnius standing and keeps CO_13a at 20 (Constans's greeting for B is
// not the thanks).
// The ids, read from Bloodmoon.esm (pinned by server/test/s1418plan.test.ts):
//   CO_Estate: Constans (Fort Frostmoth shrine), "estate" 82322042238015790 (ColonySide 2):
//     CO_Estate 10. Aldam (Raven Rock Mine), "estate": 27814216492362129784 (>= 10): 20;
//     2757826167703110895 (20) offers 1 / 2; choice 1 = 1292215343616224410: 30, AiFollow.
//   CO_13a: Carnius "slaughter" 138381380186356242 (ColonySide 2): CO_13a 10. Toralf (Skaal,
//     -20,17), "equipment" 173913733139984782 (10): 20. Carnius's greeting 881318962399820059 (CO_13a 40):
//     SetFight 100, StartCombat Player. Constans's greeting 1687916831263988386
//     (CO_13a >= 50): 60, raises the Company rank.
// SEAMS (logged): ColonySide 2 by gvar: (the choice is s1141's), the Skaal arms and the Toralf
// fight (CO_13a 25 to 40: the arms handed out and Alfbrand killed are the matrix's), CO_9 10 (below it
// ColonyConstans keeps Constans disabled; from 20 on he greets with Goodbye), CO_5 70 (below it ColonyAldam
// keeps Aldam disabled), Toralf's Enable when he does not stand (ColonyToralf enables him at CO_13a 10 only
// between 20:00 and 22:00), the Company rank 1 by the faction:
// hook (s1141's join). Carnius's DEATH is real (killUntil: hitn: blows).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: Carnius is killable by a toughened character at CO_13a
// 40; his script colonycarnius writes 50 on his death (the planner's step); the Company rank-ups
// by PCRaiseRank reach only the character who spoke to Constans.
// SKIPS without Bloodmoon.esm. RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, give:, quest:,
// gvar:, mvar:, hitn:, bounty:, topic:). Unrun at commit time.
import { standingExpr } from './_phase.mjs';
import { toughen } from './_journey.mjs';
import { seam } from './_contract.mjs';
import { runChain } from './_chain2p.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

const CARNIUS = 'carnius magius', CONSTANS = 'constans atrius', ALDAM = 'aldam berendus', TORALF = 'toralf';
export const SPEC = {
  tag: 'est', what: "the Factor's estate and Carnius's end, one NPC each for two characters", marks: [1426, 1427],
  expansion: 'Bloodmoon.esm',
  start: { cell: 'Fort Frostmoth, Imperial Cult Shrine', npc: CARNIUS },
  places: {
    carnius: { npc: CARNIUS, cell: 'Fort Frostmoth, Imperial Cult Shrine', x: 3564, y: 4653, z: 16417, door: 'in_impsmall_loaddoor_01' },
    constans: { npc: CONSTANS, cell: 'Fort Frostmoth, Imperial Cult Shrine', x: 3471, y: 4093, z: 16401, door: 'in_impsmall_loaddoor_01' },
    aldam: { npc: ALDAM, cell: 'Raven Rock, Mine', x: 5068, y: 3430, z: 12688, door: 'ex_colony_door06' },
    toralf: { npc: TORALF, cell: '-20,17', x: -156683, y: 144487, z: 218, door: 'ex_bm_tomb_door_01' },
  },
  quests: ['co_5', 'co_9', 'co_estate', 'co_13a'],
  joins: [{ faction: 'east empire company', seam: 1, why: "the join is s1141's" }],
  prepare: (ctx, c) => toughen(ctx, c, 5), // the mine's hostile Nords, then Carnius (level 50)
  steps: [
    { seam: 'gvar', name: 'ColonySide', value: 2, why: "both sided with Carnius (s1141's choice)" },
    { seam: 'quest', quest: 'co_9', stage: 10, why: 'ColonyConstans keeps Constans disabled below CO_9 10' },
    { seam: 'quest', quest: 'co_5', stage: 70, why: 'ColonyAldam keeps Aldam disabled below CO_5 70' },
    // The estate.
    { move: 'constans' },
    { talk: CONSTANS, topic: 'estate', expectInfo: '82322042238015790', reaches: ['co_estate', 10] },
    { move: 'aldam' },
    { talk: ALDAM, topic: 'estate', expectInfo: '27814216492362129784', reaches: ['co_estate', 20] },
    { talk: ALDAM, topic: 'estate', expectInfo: '2757826167703110895', choices: [{ n: 1, expectInfo: '1292215343616224410' }], reaches: ['co_estate', 30], soft: true,
      log: 'both asked Aldam to follow (one crew leader, two characters)' },
    // Carnius's end.
    { move: 'carnius' },
    { talk: CARNIUS, topic: 'slaughter', expectInfo: '138381380186356242', reaches: ['co_13a', 10] },
    { run: async (ctx, { a, b, moveTo }) => {
      for (const [w, c] of [['a', a], ['b', b]]) {
        await moveTo(c, w, 'toralf', { wait: false });
        if (await c.waitFor(standingExpr(TORALF), 30_000, 'Toralf').then(() => true, () => false)) continue;
        seam(ctx, c, 'Toralf enabled by script (ColonyToralf enables him at CO_13a 10 only between 20:00 and 22:00)');
        await c.cmd('mwscript:ex_bm_tomb_door_01:"toralf"->Enable');
        await c.waitFor(standingExpr(TORALF), 60_000, `${c.name} sees Toralf after the Enable`);
      }
    } },
    { talk: TORALF, topic: 'equipment', expectInfo: '173913733139984782', reaches: ['co_13a', 20] },
    { move: 'carnius' },
    { seam: 'quest', quest: 'co_13a', stage: 40, who: 'a', why: "the Skaal arms and Alfbrand's death (CO_13a 25-40) are the matrix's" },
    { talk: CARNIUS, expectInfo: '881318962399820059', who: 'a' }, // he attacks A: the kill is no crime
    { kill: CARNIUS, who: 'a', at: 'carnius', toughen: 0 },
    { run: async (ctx, { a, b, f, expected }) => {
      await a.waitFor(`(function(){var j=JSON.parse(window.omw.state.journalEngine||"{}");for(var k in j){if(k.toLowerCase()==="co_13a")return Number(j[k])>=50;}return false;})()`, 30_000, "A's Carnius death did not write CO_13a 50");
      expected.a.co_13a = 50; // his script's own stage: the seam wrote 40
      if (!(await b.eval(standingExpr(CARNIUS)))) f.add("B (in the same shrine) does not see Carnius Magius standing after A killed him");
    }, log: "A killed Carnius Magius; B still sees him standing" },
    { talk: CONSTANS, expectInfo: '1687916831263988386', reaches: ['co_13a', 60], who: 'a', log: "Constans thanked A (CO_13a 60); B's CO_13a stays at 20" },
  ],
  pass: "A and B each asked Aldam Berendus to follow for the Factor's estate, and A alone killed Carnius Magius and was thanked by Constans while B still saw him standing, through the record and a relog",
};

export default (ctx) => runChain(ctx, SPEC);
