// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1400: THE AHEMMUSA'S SAFE PLACE (B2_AhemmusaSafe), PER CHARACTER. Ticket OT3-1053 (the Ashlander
// tribes' Nerevarine have no hand-written scenario; s490 plays B1 only, s1106 seams B2 at 50).
// Two players, one chain: A plays it to the Ahemmusa's naming, B stands beside A for every beat and
// asks only what the other has not earned. Everything one player does must stay on that player:
// their journal stage, the Madstone, the NPCs' state in their own world.
// The ids, read from Morrowind.esm (pinned by server/test/mqplans.test.ts):
//   0. Both start in "Urshilaku Camp, Ashkhan's Yurt", marked for players.db, A2_6_Incarnate 50 for
//      both (SEAM, quest:, logged; s492/s1105 play the Cavern).
//   1. SINNAMMU MIRPAL, "Ahemmusa Camp, Wise Woman's Yurt" (SEAM: PositionCell, the trip is not
//      played). A asks "safe place" = 2506946612893128418 (B2 1), "make it safe" =
//      361921234262745713 (5), "accompany you" = 92038942909521601 (10), "cross the water" =
//      1549527459644823025 (15). B is beside A and holds nothing; then B asks "safe place" and gets
//      the same line (B2 1) while A stays at 15 (and the reverse: B's first beat did not move A).
//   2. HLIRENI INDAVEL, "Ald Daedroth, Antechamber" (SEAM: PositionCell). Her disposition is raised
//      to 90 by ModDisposition if it reads lower (logged). Both players are toughened and kept alive there
//      (SEAMS: Fight 90 witches and a golden saint share the room). A "player of the game" = menu
//      5931163601306119252, choice 1 = 4866123242387511643: B2 20 (SetFight 10, fightStopWitches).
//      That is A's: B, beside A, asks the same topic and gets the MENU again (her fight state is the
//      script's write in A's world), and opens a conversation (she is not hostile to B).
//   3. BETHES SAROTHRIL, exterior 11,20 (SEAM: Position). A "who are you" = 548828339314879592, choice
//      2 = 1840787983837895: B2 35. B holds 1.
//   4. THE ESCORT, mirpalfollow (stage 40) is a SEAM (quest:, logged: the walk to Ald Daedroth's
//      inner shrine is s715's kind of escort), then Sinnammu "name you nerevarine" =
//      212441521742418353: B2 50 and the Madstone. B asks the same and is NOT answered by that line;
//      B holds no Madstone.
//   5. THE SERVER'S RECORDS and FRESH LOGINS: A b2 50, B b2 1.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the yurts and the antechamber take a PositionCell at the
// planner's placed spot +60 u; Hlireni's choice 1 needs Speechcraft 50 only in her comment (the
// filter decodes without it: the planner's line is clicked, a refusal fails with the INFO named);
// a character that heard none of the topics is taught each with topic: (logged by converse).
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { countOf, relogFresh } from './_journey.mjs';
import { ensureDisposition } from './_mq.mjs';
import { RETAIL, converse, goTo, journalHeld, answeredBy, askNot, reach, besideNpc, startPair, stagesAre, seam, sees, storedOf, storedStages, toExterior, keepStanding, toughenFor } from './_mqk.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;

const Q = 'b2_ahemmusasafe';
const SINNAMMU = 'sinnammu mirpal', HLIRENI = 'hlireni indavel', BETHES = 'bethes sarothril';
const YURT = besideNpc("Ahemmusa Camp, Wise Woman's Yurt", [-130, 781, -349]);
const ANTE = besideNpc('Ald Daedroth, Antechamber', [-204, -2136, 993]);
const BETHES_AT = { x: 95934 + 60, y: 164406, z: 1431 + 10 };
const MARKS = [1400, 1401];

/** Every INFO the run clicks or expects (server/test/mqplans.test.ts checks each on the masters). */
export const INFO = {
  safePlace: '2506946612893128418',
  makeItSafe: '361921234262745713',
  accompany: '92038942909521601',
  crossWater: '1549527459644823025',
  gameMenu: '5931163601306119252',
  gamePlead: '4866123242387511643',
  whoAreYou: '548828339314879592',
  whoLoot: '1840787983837895',
  nameNerevarine: '212441521742418353',
};

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-4,18')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let { a, b, boot } = await startPair(ctx, 'ah', MARKS);

  // --- 1. Sinnammu Mirpal: A to 15, B beside A.
  await goTo(ctx, a, YURT, 'the trip to the Ahemmusa camp is not played', { via: 'sul-matuul', i: 0 });
  await goTo(ctx, b, YURT, 'the trip to the Ahemmusa camp is not played', { via: 'sul-matuul', i: 1 });
  for (const c of [a, b]) await sees(c, SINNAMMU, 'in the Ahemmusa wise woman\'s yurt');
  for (const [topic, stage, info] of [['safe place', 1, INFO.safePlace], ['make it safe', 5, INFO.makeItSafe], ['accompany you', 10, INFO.accompany], ['cross the water', 15, INFO.crossWater]]) {
    await converse(ctx, a, SINNAMMU, [{ topic, expectInfo: info }]);
    await reach(a, Q, stage, `Sinnammu's "${topic}"`);
  }
  await ctx.sleep(4_000);
  await journalHeld(b, { [Q]: null }, "A's four beats with Sinnammu");
  ctx.log('ok 1a: A is at B2_AhemmusaSafe 15; B, beside A, has no B2 stage');
  await converse(ctx, b, SINNAMMU, [{ topic: 'safe place', expectInfo: INFO.safePlace }], { side: Math.PI });
  await reach(b, Q, 1, "Sinnammu's \"safe place\" for B");
  await ctx.sleep(3_000);
  await stagesAre(a, { [Q]: 15 }, "B's first beat");
  await stagesAre(b, { [Q]: 1 }, "B's first beat");
  ctx.log("ok 1b: B's own first beat took B to 1; A stayed at 15");

  // --- 2. Hlireni Indavel in Ald Daedroth. The witches and a golden saint of the antechamber (Fight 90)
  // killed both of the matrix's characters here within a minute (_qmrun.mjs, b2_ahemmusasafe@25).
  await Promise.all([a, b].map((c) => toughenFor(ctx, c, 3)));
  const stop = await Promise.all([a, b].map((c) => keepStanding(ctx, c, "the antechamber's witches and golden saint attack on sight")));
  await goTo(ctx, a, ANTE, 'the walk to Ald Daedroth is not played', { via: SINNAMMU, i: 0 });
  await goTo(ctx, b, ANTE, 'the walk to Ald Daedroth is not played', { via: SINNAMMU, i: 1 });
  for (const c of [a, b]) await sees(c, HLIRENI, 'in the antechamber');
  await ensureDisposition(ctx, a, HLIRENI, 90);
  await converse(ctx, a, HLIRENI, [{ topic: 'player of the game', expectInfo: INFO.gameMenu }, { choice: 1, expectInfo: INFO.gamePlead }]);
  await reach(a, Q, 20, "Hlireni's plea");
  await ctx.sleep(4_000);
  await stagesAre(b, { [Q]: 1 }, "A's plea to Hlireni");
  // Her fight state is A's script's write in A's world: she must still talk to B.
  const r = await askNot(ctx, b, HLIRENI, 'player of the game', [INFO.gamePlead], { side: Math.PI });
  assert.ok(answeredBy(r).includes(INFO.gameMenu), `B: Hlireni answered "player of the game" with INFO ${r.info}, not the plea menu ${INFO.gameMenu} (A's SetFight 10 / fightStopWitches reached B's world?)`);
  await stagesAre(b, { [Q]: 1 }, "B's look at Hlireni's menu");
  ctx.log("ok 2: A's plea moved A to 20; Hlireni still opened the menu for B (B2 1)");

  // --- 3. Bethes Sarothril on 11,20.
  for (const [c, i] of [[a, 0], [b, 1]]) await toExterior(ctx, c, HLIRENI, '11,20', BETHES_AT, 'the road to the shrine is not played', i);
  for (const s of stop) await s();
  for (const c of [a, b]) await sees(c, BETHES, 'on 11,20');
  await converse(ctx, a, BETHES, [{ topic: 'who are you', expectInfo: INFO.whoAreYou }, { choice: 2, expectInfo: INFO.whoLoot }]);
  await reach(a, Q, 35, "Bethes' \"who are you\"");
  await ctx.sleep(3_000);
  await stagesAre(b, { [Q]: 1 }, "A's answer to Bethes");
  ctx.log("ok 3: A is at 35 (the ordinators' fight is stopped by their script); B holds 1");

  // --- 4. The escort ends and Sinnammu names A.
  seam(ctx, a, 'B2_AhemmusaSafe 40 by the quest: hook (mirpalfollow is the escort of s715\'s kind: the walk to the inner shrine is not played)');
  await a.cmd(`quest:${Q}:40`);
  await reach(a, Q, 40, 'the quest: hook');
  for (const [c, i] of [[a, 0], [b, 1]]) await goTo(ctx, c, YURT, 'back to the Ahemmusa camp', { via: BETHES, i });
  for (const c of [a, b]) await sees(c, SINNAMMU, 'in the yurt again');
  const m0 = await countOf(b, 'madstone');
  await converse(ctx, a, SINNAMMU, [{ topic: 'name you nerevarine', expectInfo: INFO.nameNerevarine }]);
  await reach(a, Q, 50, "Sinnammu's naming");
  assert.ok(await countOf(a, 'madstone') >= 1, "A: Sinnammu's Madstone did not arrive");
  await askNot(ctx, b, SINNAMMU, 'name you nerevarine', [INFO.nameNerevarine]);
  await ctx.sleep(3_000);
  await stagesAre(b, { [Q]: 1 }, "A's naming");
  assert.equal(await countOf(b, 'madstone'), m0, "B's Madstone count moved with A's naming");
  ctx.log("ok 4: Sinnammu named A (B2 50, the Madstone); B, at 1, was not named and has no Madstone");

  // --- 5. Records and fresh logins.
  await ctx.sleep(6_000);
  storedStages(await storedOf(ctx, MARKS[0]), { [Q]: 50 }, 'A');
  storedStages(await storedOf(ctx, MARKS[1]), { [Q]: 1 }, 'B');
  a = await relogFresh(ctx, a, 'ah-a', boot);
  b = await relogFresh(ctx, b, 'ah-b', boot);
  await stagesAre(a, { [Q]: 50 }, 'after the relog');
  await stagesAre(b, { [Q]: 1 }, 'after the relog');
  ctx.log('ok 5: the server\'s records and the fresh logins agree (A 50, B 1)');

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: the Ahemmusa chain is each character\'s own: A reached 50 and the Madstone, B stayed at 1, Hlireni and Sinnammu answered each by their own stage');
}
