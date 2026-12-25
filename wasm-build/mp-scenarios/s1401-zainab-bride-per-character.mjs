// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1401: THE ZAINAB'S TELVANNI BRIDE (B3_ZainabBride), PER CHARACTER. Ticket OT3-1053. The chain
// that blocked a matrix runner at stage 20 (OT3-933) for want of a kill: here A kills Calvario in
// the Nerano Ancestral Tomb through the sim peer, and the kill, the freed slave and the bride's
// walk are all A's. B stands beside A the whole way and asks only what it has not earned.
// The ids, read from Morrowind.esm (pinned by server/test/mqplans.test.ts):
//   0. Start as s1400 (the Urshilaku yurt, marks 1402/1403, A2_6_Incarnate 50 by quest:, SEAMS).
//   1. KAUSHAD, "Zainab Camp, Ashkhan's Yurt" (SEAM: PositionCell). A "nerevarine" = 1402518176807520906
//      (B3 1); SONUMMU ZABAMAT, "Zainab Camp, Wise Woman's Yurt": "counsel" = 287577552860613661 (3);
//      Kaushad "exquisite shoes" = 8014268033164926233 (4; the shoes are given, SEAM); Kaushad
//      "nerevarine" = 67666712799429931 (menu), choice 2 = 196463234774831796, choice 5 =
//      92132424381704403 (B3 5). B asks "nerevarine" once: B3 1, and no later line answers B.
//   2. CALVARIO, "Nerano Ancestral Tomb" (SEAM: PositionCell). A is toughened and kills him through
//      the holder (hitn:). A vampire is hostile by default (Fight 90), so the fight is in the shared world
//      (no phase.fork, B sees the body until the reset two game hours on), but the kill is A's: A's
//      GetDeadCount of calvario is 1, B's is 0. Both are kept alive in the tomb (SEAM).
//   3. KAUSHAD again. A "nerevarine" = 22466138011353127518 (Calvario's Dead filter; "Continue" 3),
//      choice 3 = 3117512738144743548: B3 22 then 20, and Falura Llervu is enabled for A. B asks
//      "nerevarine" and is answered by neither line (its tally of Calvario is 0). SONUMMU "counsel" =
//      1821411532332019224 (B3 25) for A.
//   4. SAVILE IMAYN, exterior 15,5 (SEAM: Position). A "something special" = 17711726492724879 (30);
//      shirt and skirt given (SEAM) -> 2835389051537227090 (35); bug musk and 1200 drakes given (SEAM)
//      -> menu 2820723446314879775, choice 2 = 3109297432254624828 (40, the cage key). B, beside A,
//      asks the same topic and is answered by none of the three.
//   5. FALURA LLERVU, 15,5: A "some presents" = 605882651780015993 (45; the clothes and the musk are
//      taken). For B Falura is still disabled: B's probe does not list her. falurascript's 47
//      (the follow ends at Kaushad's yurt) is a SEAM (quest:). Kaushad "telvanni bride" =
//      1772430844181427661: B3 50 and the Thong for A. B asks and is not answered by it.
//   6. THE SERVER'S RECORDS and FRESH LOGINS: A B3 50, B B3 1.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: Calvario stands in the tomb at his placed spot and one blow
// of 1000 kills him (the peer's holder judges the blow); his friends do not outlast a 2-step toughened
// A; Falura's disabled state is per character (her `enable` is a world-script line in A's phase).
// SERVER CONFIG as s490 (killRules). RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { goldOf } from './_dialogue.mjs';
import { handOver } from './_contract.mjs';
import { countOf, relogFresh } from './_journey.mjs';
import { RETAIL, askNot, besideNpc, converse, goTo, keepStanding, killRules, killThrough, reach, seam, sees, sharedKill, standingExpr, startPair, stagesAre, storedOf, storedStages, toExterior, toughenFor } from './_mqk.mjs';
import { realTables } from './_phase.mjs';

export const managedPeer = true;
export const serverRules = killRules;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

const Q = 'b3_zainabbride';
const KAUSHAD = 'kaushad', SONUMMU = 'sonummu zabamat', CALVARIO = 'calvario', SAVILE = 'savile imayn', FALURA = 'falura llervu';
const ASHKHAN = besideNpc("Zainab Camp, Ashkhan's Yurt", [-8, 577, -250]);
const WISE = besideNpc("Zainab Camp, Wise Woman's Yurt", [135, 607, -344]);
const TOMB = besideNpc('Nerano Ancestral Tomb', [-1216, 1196, -682]);
const SAVILE_AT = { x: 123964 + 60, y: 48097, z: 743 + 10 };
const MARKS = [1402, 1403];

/** Every INFO the run clicks or expects (server/test/mqplans.test.ts checks each on the masters). */
export const INFO = {
  nerevarine1: '1402518176807520906',
  counsel3: '287577552860613661',
  shoes: '8014268033164926233',
  nerevarineMenu: '67666712799429931',
  nerevarineStory: '196463234774831796',
  nerevarineTask: '92132424381704403',
  calvarioDead: '22466138011353127518',
  calvarioDone: '3117512738144743548',
  counsel25: '1821411532332019224',
  special30: '17711726492724879',
  special35: '2835389051537227090',
  specialMenu: '2820723446314879775',
  specialBuy: '3109297432254624828',
  presents: '605882651780015993',
  telvanniBride: '1772430844181427661',
};

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-4,18')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let { a, b, boot } = await startPair(ctx, 'zb', MARKS);
  const both = async (place, why, via) => { await goTo(ctx, a, place, why, { via, i: 0 }); await goTo(ctx, b, place, why, { via, i: 1 }); };

  // --- 1. Kaushad and Sonummu: A to 5, B to 1.
  await both(ASHKHAN, 'the trip to the Zainab camp is not played', 'sul-matuul');
  for (const c of [a, b]) await sees(c, KAUSHAD, "in the Ashkhan's yurt");
  await converse(ctx, a, KAUSHAD, [{ topic: 'nerevarine', expectInfo: INFO.nerevarine1 }]);
  await reach(a, Q, 1, "Kaushad's \"nerevarine\"");
  await converse(ctx, b, KAUSHAD, [{ topic: 'nerevarine', expectInfo: INFO.nerevarine1 }], { side: Math.PI });
  await reach(b, Q, 1, "Kaushad's \"nerevarine\" for B");
  await both(WISE, 'to the wise woman', KAUSHAD);
  for (const c of [a, b]) await sees(c, SONUMMU, "in the wise woman's yurt");
  await converse(ctx, a, SONUMMU, [{ topic: 'counsel', expectInfo: INFO.counsel3 }]);
  await reach(a, Q, 3, "Sonummu's counsel");
  await both(ASHKHAN, 'back to the Ashkhan', SONUMMU);
  await handOver(ctx, a, 'exquisite_shoes_01', 1, "Savile's shoes are bought later; Kaushad's line needs them in the pack");
  await converse(ctx, a, KAUSHAD, [{ topic: 'exquisite shoes', expectInfo: INFO.shoes }]);
  await reach(a, Q, 4, "Kaushad's \"exquisite shoes\"");
  await converse(ctx, a, KAUSHAD, [{ topic: 'nerevarine', expectInfo: INFO.nerevarineMenu }, { choice: 2, expectInfo: INFO.nerevarineStory }, { choice: 5, expectInfo: INFO.nerevarineTask }]);
  await reach(a, Q, 5, "Kaushad's task");
  await ctx.sleep(3_000);
  await stagesAre(a, { [Q]: 5 }, 'after the task');
  await stagesAre(b, { [Q]: 1 }, "A's task from Kaushad");
  assert.equal(await countOf(b, 'exquisite_shoes_01'), 0, "B holds the shoes handed to A");
  ctx.log('ok 1: A is at B3_ZainabBride 5 (task set), B, beside A, at 1');

  // --- 2. Calvario dies for A only.
  for (const c of [a, b]) await toughenFor(ctx, c, 3); // the tomb's vampires attack both on arrival
  const stop = await Promise.all([a, b].map((c) => keepStanding(ctx, c, "the tomb's vampire and undead attack on sight")));
  await both(TOMB, 'the road to the Nerano tomb is not played', KAUSHAD);
  for (const c of [a, b]) await sees(c, CALVARIO, 'in the Nerano tomb');
  const hits = await killThrough(ctx, a, CALVARIO, 1, { budgetMs: 90_000 });
  await sharedKill(ctx, a, [b], CALVARIO); // a vampire is hostile by default (Fight 90): no private fight, B sees the body
  ctx.log(`ok 2: A killed Calvario in ${hits} blow(s), in the shared world; the kill is A's alone (B's tally is 0)`);

  // --- 3. Kaushad frees the bride; B is not answered by the Calvario lines.
  await both(ASHKHAN, 'back to Kaushad', 'in_velothismall_ndoor_01');
  for (const s of stop) await s();
  await converse(ctx, a, KAUSHAD, [{ topic: 'nerevarine', expectInfo: INFO.calvarioDead }, { choice: 3, expectInfo: INFO.calvarioDone }]);
  await reach(a, Q, 20, "Kaushad's thanks for Calvario");
  await askNot(ctx, b, KAUSHAD, 'nerevarine', [INFO.calvarioDead, INFO.calvarioDone]);
  await ctx.sleep(2_000);
  await stagesAre(b, { [Q]: 1 }, "A's Calvario report");
  await both(WISE, 'to the wise woman', KAUSHAD);
  await converse(ctx, a, SONUMMU, [{ topic: 'counsel', expectInfo: INFO.counsel25 }]);
  await reach(a, Q, 25, "Sonummu's second counsel");
  ctx.log('ok 3: Kaushad took A\'s Calvario report (22 then 20, Falura enabled); B was answered by neither line');

  // --- 4. Savile Imayn.
  for (const [c, i] of [[a, 0], [b, 1]]) await toExterior(ctx, c, SONUMMU, '15,5', SAVILE_AT, 'the road to Savile Imayn is not played', i);
  for (const c of [a, b]) await sees(c, SAVILE, 'on 15,5');
  await converse(ctx, a, SAVILE, [{ topic: 'something special', expectInfo: INFO.special30 }]);
  await reach(a, Q, 30, "Savile's \"something special\"");
  for (const item of ['exquisite_shirt_01', 'exquisite_skirt_01', 'exquisite_shoes_01']) await handOver(ctx, a, item, 1, "the clothes Savile asks for are not bought");
  await converse(ctx, a, SAVILE, [{ topic: 'something special', expectInfo: INFO.special35 }]);
  await reach(a, Q, 35, 'the clothes');
  await handOver(ctx, a, 'potion_t_bug_musk_01', 1, 'the bug musk is not brewed');
  seam(ctx, a, '1200 drakes by "Player->AddItem gold_001 1200" (mwscript: hook): the price is not earned');
  const had = await goldOf(a);
  await a.cmd(`mwscript:${SAVILE}:Player->AddItem gold_001 1200`);
  for (const until = Date.now() + 30_000; (await goldOf(a)) < had + 1200 && Date.now() < until;) await ctx.sleep(1_000);
  assert.ok((await goldOf(a)) >= had + 1200, `A: the AddItem gold never reached the pack (${had} -> ${await goldOf(a)})`);
  await converse(ctx, a, SAVILE, [{ topic: 'something special', expectInfo: INFO.specialMenu }, { choice: 2, expectInfo: INFO.specialBuy }]);
  await reach(a, Q, 40, "Savile's sale");
  assert.ok(await countOf(a, 'key_savilecagekey') >= 1, "A: Savile's cage key did not arrive");
  await askNot(ctx, b, SAVILE, 'something special', [INFO.special30, INFO.special35, INFO.specialMenu, INFO.specialBuy]);
  assert.equal(await countOf(b, 'key_savilecagekey'), 0, 'B holds the cage key A bought');
  await stagesAre(b, { [Q]: 1 }, "A's purchase");
  ctx.log("ok 4: A bought the bride (B3 40, the cage key); Savile gave B none of the three lines");

  // --- 5. Falura, the walk, the bride's price.
  await a.waitFor(standingExpr(FALURA), 60_000, 'A sees Falura Llervu enabled (Kaushad\'s line enabled her in A\'s world)');
  const falB = JSON.parse(await b.eval('window.omw.state.actorProbe||"{}"'))[FALURA];
  assert.ok(!falB || falB.dead === true, `B sees Falura Llervu standing on 15,5: A's "falura llervu"->enable reached B's world (${JSON.stringify(falB)})`);
  await converse(ctx, a, FALURA, [{ topic: 'some presents', expectInfo: INFO.presents }]);
  await reach(a, Q, 45, "Falura's presents");
  seam(ctx, a, 'B3_ZainabBride 47 by the quest: hook (falurascript ends the follow when A stands in the Ashkhan\'s yurt; the escort is s715\'s kind)');
  await a.cmd(`quest:${Q}:47`);
  await reach(a, Q, 47, 'the quest: hook');
  await goTo(ctx, a, ASHKHAN, 'the walk back to the Zainab camp', { via: SAVILE, i: 0 });
  await converse(ctx, a, KAUSHAD, [{ topic: 'telvanni bride', expectInfo: INFO.telvanniBride }]);
  await reach(a, Q, 50, "Kaushad's thanks for the bride");
  assert.ok(await countOf(a, 'thong') >= 1, "A: Kaushad's Thong did not arrive");
  await goTo(ctx, b, ASHKHAN, 'B follows A back', { via: SAVILE, i: 1 });
  await askNot(ctx, b, KAUSHAD, 'telvanni bride', [INFO.telvanniBride]);
  assert.equal(await countOf(b, 'thong'), 0, 'B holds the Thong A earned');
  ctx.log('ok 5: Falura stayed disabled for B; A delivered the bride (B3 50, the Thong); B was not paid');

  // --- 6. Records and fresh logins.
  await ctx.sleep(6_000);
  storedStages(await storedOf(ctx, MARKS[0]), { [Q]: 50 }, 'A');
  storedStages(await storedOf(ctx, MARKS[1]), { [Q]: 1 }, 'B');
  a = await relogFresh(ctx, a, 'zb-a', boot);
  b = await relogFresh(ctx, b, 'zb-b', boot);
  await stagesAre(a, { [Q]: 50 }, 'after the relog');
  await stagesAre(b, { [Q]: 1 }, 'after the relog');
  ctx.log("ok 6: the records and the fresh logins agree (A 50, B 1)");

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log("PASS: the Zainab bride chain is A's alone: A's Calvario kill, the freed slave, the purchase and the bride's walk moved A to 50; B stayed at 1, not credited with Calvario, and Falura disabled");
}
