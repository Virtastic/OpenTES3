// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1412: THE IMPERIAL LEGION'S TREASON AND KNIGHT ORDERS FOR TWO PLAYERS: General Darius's
// IL_TalosTreason (Oritius Maro and Arius Rulician, killed by each player in turn) and Frald the
// White's IL_TraitorWarrior / IL_FalseOrdinator / IL_ProtectEntius (the escort of Saprius Entius,
// whom Frald's own line ENABLES). Ticket OT3-1056 (the full-game two-player gap "Imperial Legion:
// IL_TalosTreason and Frald's orders"). Runs on _chain2p.mjs.
// WHAT IT PROVES: (1) Darius's letter line (IL_TalosTreason 50) makes Oritius and Arius hostile
// (SetFight 100, StartCombat Player); A kills both with real blows in the Gnisis barracks and is
// paid on A's own Dead counts (Darius's pay line reads Dead arius >= 1 and Dead oritius >= 1);
// B, who stands in the same barracks, still sees both alive, takes the letter to Darius, kills
// them again by B's own blows and is paid on B's own. A shared death (world.kill) or a body B
// cannot see alive is a FINDING. (2) Frald's "saprius entius" Enables Saprius Entius: the enable
// is per character, so B (who has not asked Frald yet) must NOT find Saprius in the Arena Storage
// while A, who asked, does; B then asks and finds him too. A finishes the protection (IL_ProtectEntius
// 100, the helm) and B's stays at 10.
// The ids, read from Morrowind.esm (pinned by server/test/s1412plan.test.ts):
//   Darius: "orders" = 27675235816582962 (IL_RescueRagash >= 100): IL_TalosTreason 10; "conspiracy
//     against the emperor" = 10059168633212818068 (holds bk_talostreason, IL_TalosTreason >= 10): 50,
//     hostile Oritius and Arius; the pay 16994673217549149 (both dead, >= 50): 100, +10 reputation.
//   Oritius Maro, Gnisis Barracks: "talos cult" = 282837096228974394 (IL_TalosTreason < 20) offers
//     1 / 2; choice 1 = 49469844955710400: IL_TalosTreason 20. Arius Rulician: "talos cult" =
//     16659161031010627963 (IL_TalosTreason == 20 or more): 30.
//   Frald, Ebonheart Hawkmoth Legion Garrison: "honthjolf" = 17800272171933632584 (IL_Courtesy >= 100):
//     IL_TraitorWarrior 10; "slander" = 31271189752450227846 (IL_TraitorWarrior >= 100):
//     IL_FalseOrdinator 10; "saprius entius" = 370620822444110286 (IL_FalseOrdinator >= 100):
//     IL_ProtectEntius 10 and "Saprius Entius"->Enable; the pay 5304159542364922173 (>= 70): 100,
//     Imperial_Helm_Frald_uniq.
// SEAMS (logged): Legion rank 1 and the uniform; IL_RescueRagash 100 (s1411's), the letter
// bk_talostreason (given: the barracks chest is not searched), Oritius's disposition 70, IL_Courtesy
// 100, IL_TraitorWarrior 100 and IL_FalseOrdinator 100 (the kills of Honthjolf in Aharnabi and Suryn
// Athones in the Justice Offices are the matrix's and the Fighters scenarios'), the escort to 70.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the barracks fight is winnable by a toughened character;
// Saprius Entius is disabled until Frald's line enables him; the phase fork makes each kill private.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, give:, quest:, hitn:, bounty:, topic:). Unrun at commit time.
import assert from 'node:assert/strict';
import { STEP, toughen } from './_journey.mjs';
import { standingExpr } from './_phase.mjs';
import { legionDress, runChain } from './_chain2p.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

const BARRACKS = 'Gnisis, Barracks';
const SAPRIUS = 'saprius entius';
export const SPEC = {
  tag: 'ltf', what: "the Legion's treason and knight orders, two characters on the same bodies", marks: [1414, 1415],
  start: { cell: 'Gnisis, Madach Tradehouse', npc: 'general darius' },
  places: {
    darius: { npc: 'general darius', cell: 'Gnisis, Madach Tradehouse', x: 409, y: 1122, z: -872 },
    oritius: { npc: 'oritius maro', cell: BARRACKS, x: 47, y: -288, z: -110, door: 'in_redoran_barrack_door' },
    arius: { npc: 'arius rulician', cell: BARRACKS, x: 802, y: -211, z: -894, door: 'in_redoran_barrack_door' },
    frald: { npc: 'frald the white', cell: 'Ebonheart, Hawkmoth Legion Garrison', x: 1236, y: 1771, z: 286 },
    saprius: { npc: SAPRIUS, cell: 'Vivec, Arena Storage', x: 826, y: 658, z: -107, door: 'in_velothismall_ndoor_01' },
  },
  quests: ['il_rescueragash', 'il_talostreason', 'il_courtesy', 'il_traitorwarrior', 'il_falseordinator', 'il_protectentius'],
  joins: [{ faction: 'imperial legion', seam: 1, why: "Darius's join is s482's" }],
  dress: legionDress,
  prepare: (ctx, c) => toughen(ctx, c, 4), // before Darius's line makes the two hostile
  steps: [
    { seam: 'quest', quest: 'il_rescueragash', stage: 100, why: "Darius's earlier orders are s1411's" },
    { talk: 'general darius', topic: 'orders', expectInfo: '27675235816582962', reaches: ['il_talostreason', 10] },
    { move: 'oritius' },
    { seam: 'disp', npc: 'oritius maro', value: 70, why: 'persuasion is not played' },
    { talk: 'oritius maro', topic: 'talos cult', expectInfo: '282837096228974394', choices: [{ n: 1, expectInfo: '49469844955710400' }], reaches: ['il_talostreason', 20] },
    { move: 'arius' },
    { talk: 'arius rulician', topic: 'talos cult', expectInfo: '16659161031010627963', reaches: ['il_talostreason', 30] },
    // A: letter, fight, pay. B waits in the barracks and must still see both alive.
    // The letter comes here, not in the barracks: talosTraitorScript turns both men hostile to whoever holds it.
    { move: 'darius', who: 'a' },
    { seam: 'item', id: 'bk_talostreason', n: 1, who: 'a', why: "the letter in the barracks chest is not searched" },
    { talk: 'general darius', topic: 'conspiracy against the emperor', expectInfo: '10059168633212818068', reaches: ['il_talostreason', 50], takes: [['bk_talostreason', 1]], who: 'a' },
    { move: 'arius', who: 'a' },
    { kill: 'arius rulician', who: 'a', at: 'arius', toughen: 0 },
    { kill: 'oritius maro', who: 'a', at: 'oritius' },
    { run: async (ctx, { b, f }) => {
      for (const npc of ['arius rulician', 'oritius maro']) {
        if (!(await b.eval(standingExpr(npc)))) f.add(`B (not at Darius's 50, in the same barracks) does not see ${npc} standing after A killed it`);
      }
    }, log: "A killed Oritius and Arius; B still sees them standing" },
    { move: 'darius', who: 'a' },
    { talk: 'general darius', topic: 'conspiracy against the emperor', expectInfo: '16994673217549149', reaches: ['il_talostreason', 100], who: 'a', log: "A's Dead counts paid Darius's treason line" },
    // B: the same bodies again.
    { move: 'darius', who: 'b' },
    { seam: 'item', id: 'bk_talostreason', n: 1, who: 'b', why: "the letter in the barracks chest is not searched" },
    { talk: 'general darius', topic: 'conspiracy against the emperor', expectInfo: '10059168633212818068', reaches: ['il_talostreason', 50], takes: [['bk_talostreason', 1]], who: 'b' },
    { kill: 'arius rulician', who: 'b', at: 'arius', toughen: 0 },
    { kill: 'oritius maro', who: 'b', at: 'oritius' },
    { move: 'darius', who: 'b' },
    { talk: 'general darius', topic: 'conspiracy against the emperor', expectInfo: '16994673217549149', reaches: ['il_talostreason', 100], who: 'b', log: "B killed the same two and was paid on B's own deaths" },
    // Frald's line.
    { move: 'frald' },
    { seam: 'quest', quest: 'il_courtesy', stage: 100, why: "Frald's duel of courtesy is s1148's" },
    { talk: 'frald the white', topic: 'honthjolf', expectInfo: '17800272171933632584', reaches: ['il_traitorwarrior', 10] },
    { seam: 'quest', quest: 'il_traitorwarrior', stage: 100, why: "Honthjolf's death in Aharnabi is the matrix's" },
    { talk: 'frald the white', topic: 'slander', expectInfo: '31271189752450227846', reaches: ['il_falseordinator', 10] },
    { seam: 'quest', quest: 'il_falseordinator', stage: 100, why: "Suryn Athones's death in the Justice Offices is the matrix's" },
    { talk: 'frald the white', topic: 'saprius entius', expectInfo: '370620822444110286', reaches: ['il_protectentius', 10], who: 'a' },
    { run: async (ctx, { a, b, f, moveTo }) => {
      await moveTo(a, 'a', 'saprius');
      await moveTo(b, 'b', 'saprius', { wait: false });
      await ctx.sleep(10_000);
      assert.ok(await a.eval(standingExpr(SAPRIUS)), `A asked Frald and does not see ${SAPRIUS} in the Arena Storage`);
      if (await b.eval(standingExpr(SAPRIUS))) f.add(`B has not asked Frald about ${SAPRIUS} and finds him in the Arena Storage: A's Enable reached B`);
      await moveTo(b, 'b', 'frald');
      await moveTo(a, 'a', 'frald');
    }, log: "Saprius Entius is enabled for A only until B asks" },
    { talk: 'frald the white', topic: 'saprius entius', expectInfo: '370620822444110286', reaches: ['il_protectentius', 10], who: 'b' },
    { run: async (ctx, { b, f, moveTo }) => {
      await moveTo(b, 'b', 'saprius', { wait: false });
      try { await b.waitFor(standingExpr(SAPRIUS), STEP, `B sees ${SAPRIUS}`); } catch { f.add(`B asked Frald about ${SAPRIUS} and still does not find him in the Arena Storage`); }
      await moveTo(b, 'b', 'frald');
    }, log: 'B asked and found Saprius Entius too' },
    { seam: 'quest', quest: 'il_protectentius', stage: 70, who: 'a', why: "sapriusscript writes 70 at the city gate; the escort through Vivec is not played" },
    { talk: 'frald the white', topic: 'saprius entius', expectInfo: '5304159542364922173', reaches: ['il_protectentius', 100], gets: [['imperial_helm_frald_uniq', 1]], who: 'a', log: "A has Frald's helm; B's protection stays at 10" },
  ],
  pass: "A and B each killed Oritius Maro and Arius Rulician on their own and were paid by their own deaths; Frald's Enable of Saprius Entius reached the asking character only, and the helm went to A alone",
};

export default (ctx) => runChain(ctx, SPEC);
