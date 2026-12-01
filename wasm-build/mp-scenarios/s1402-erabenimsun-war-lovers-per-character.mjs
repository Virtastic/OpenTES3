// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1402: THE ERABENIMSUN WAR LOVERS (B4_KillWarLovers), PER CHARACTER. Ticket OT3-1053. The chain
// whose stage 10 is a Dead filter on FOUR chiefs (Manirai's "ALL DEAD" line): A kills Ulath-Pal,
// Ahaz, Ashu-Ahhe and Ranabi through the sim peer, each in A's own phase; B stands beside A for
// every kill and sees all four standing, and Manirai answers B with the line for B's tally.
// The ids, read from Morrowind.esm (pinned by server/test/mqplans.test.ts):
//   0. Start as s1400 (the Urshilaku yurt, marks 1404/1405, A2_6_Incarnate 50 by quest:, SEAMS).
//   1. MANIRAI, "Erabenimsun Camp, Wise Woman's Yurt" (SEAM: PositionCell). A "nerevarine prophecies" =
//      menu 1995418581643631720, choice 1 = 7363218522289716027: B4_KillWarLovers 5. B, beside A,
//      does not ask yet.
//   2. THE FOUR KILLS (SEAM: PositionCell into each yurt; the war is not played): Ulath-Pal and Ahaz
//      in "Ashkhan's Yurt", Ashu-Ahhe in "Ashu-Ahhe's Yurt", Ranabi in "Ranabi's Yurt". A is toughened
//      and kills each (hitn: blows relayed to the holder); each kill forks into A's phase, A's tally
//      is 1, B's is 0 and B sees the chief standing.
//   3. MANIRAI again. A "nerevarine prophecies" = 2183088992902716713: B4 10. B asks the topic: the
//      menu and choice 1 take B to 5 (B's own first beat), then B asks again and is NOT answered
//      by 2183088992902716713 (B's Dead tally of the four is 0), B4 stays 5.
//   4. HAN-AMMU, "Erabenimsun Camp, Han-Ammu's Yurt". SEAMS: the Robe of Erur-Dan (give:), B4_HeartFire 1
//      and B4_WarAxe 1 (quest:), his disposition 90 (ModDisposition). A "want to be ashkhan" = menu
//      1279427268303017224, choice 1 = 23655935878867293: B4 41. B asks the same topic and is NOT
//      answered by either line (no robe, B4 5); B holds no Robe.
//   5. HAN-AMMU "name you nerevarine" = 2540886782558121314: B4 50 for A. B is not named.
//   6. THE SERVER'S RECORDS and FRESH LOGINS: A B4 50, B B4 5.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: each chief stands at his placed spot and dies to one blow of
// 1000; the camp's guards do not outlast a 2-step toughened A; the four yurts take a PositionCell.
// SERVER CONFIG as s490 (killRules). RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { handOver } from './_contract.mjs';
import { countOf, relogFresh } from './_journey.mjs';
import { ensureDisposition } from './_mq.mjs';
import { RETAIL, askNot, besideNpc, converse, forkCount, goTo, killRules, killThrough, privateKill, reach, seam, sees, startPair, stagesAre, storedOf, storedStages, toughenFor } from './_mqk.mjs';
import { realTables } from './_phase.mjs';

export const managedPeer = true;
export const serverRules = killRules;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

const Q = 'b4_killwarlovers';
const MANIRAI = 'manirai', HANAMMU = 'han-ammu';
const WISE = besideNpc("Erabenimsun Camp, Wise Woman's Yurt", [-105, 422, -328]);
const HAN = besideNpc("Erabenimsun Camp, Han-Ammu's Yurt", [-105, 596, -252]);
const VICTIMS = [ // [record, room, every record killed in this room]
  ['ulath-pal', besideNpc("Erabenimsun Camp, Ashkhan's Yurt", [113, 549, -268])],
  ['ahaz', besideNpc("Erabenimsun Camp, Ashkhan's Yurt", [-112, 499, -253])],
  ['ashu-ahhe', besideNpc("Erabenimsun Camp, Ashu-Ahhe's Yurt", [124, 624, -258])],
  ['ranabi', besideNpc("Erabenimsun Camp, Ranabi's Yurt", [-34, 93, -126])],
];
const MARKS = [1404, 1405];
const DOOR = 'in_ashl_door_02'; // a door of every Erabenimsun yurt but the wise woman's (a ref the mwscript: hook can run on)

/** Every INFO the run clicks or expects (server/test/mqplans.test.ts checks each on the masters). */
export const INFO = {
  prophecies: '1995418581643631720',
  propheciesYes: '7363218522289716027',
  allDead: '2183088992902716713',
  ashkhanMenu: '1279427268303017224',
  ashkhanRobe: '23655935878867293',
  nameNerevarine: '2540886782558121314',
};

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-4,18')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let { a, b, boot } = await startPair(ctx, 'wl', MARKS);
  const both = async (place, why, via) => { await goTo(ctx, a, place, why, { via, i: 0 }); await goTo(ctx, b, place, why, { via, i: 1 }); };

  // --- 1. Manirai.
  await both(WISE, 'the trip to the Erabenimsun camp is not played', 'sul-matuul');
  for (const c of [a, b]) await sees(c, MANIRAI, "in the wise woman's yurt");
  await converse(ctx, a, MANIRAI, [{ topic: 'nerevarine prophecies', expectInfo: INFO.prophecies }, { choice: 1, expectInfo: INFO.propheciesYes }]);
  await reach(a, Q, 5, "Manirai's prophecies");
  await stagesAre(b, { [Q]: null }, "A's first beat");
  ctx.log('ok 1: A is at B4_KillWarLovers 5; B holds nothing');

  // --- 2. The four kills, B beside A each time.
  await toughenFor(ctx, a, 2);
  let via = MANIRAI;
  for (const [rec, place] of VICTIMS) {
    await both(place, `the walk to ${rec}'s yurt is not played`, via);
    for (const c of [a, b]) await sees(c, rec, 'in his yurt');
    const forks0 = forkCount(ctx);
    const hits = await killThrough(ctx, a, rec, 1, { budgetMs: 90_000 });
    const fork = await privateKill(ctx, a, [b], rec, forks0);
    ctx.log(`  A killed ${rec} in ${hits} blow(s) (fork ${fork.id} ${fork.refKey}); B's tally is 0 and he stands for B`);
    via = DOOR; // the next chief is dead or alive; the yurt's door is always there
  }
  await stagesAre(b, { [Q]: null }, "A's four kills");
  ctx.log('ok 2: A killed the four war lovers, each in A\'s own phase; all four stand for B');

  // --- 3. Manirai counts the dead for A only.
  await both(WISE, 'back to Manirai', DOOR);
  await converse(ctx, a, MANIRAI, [{ topic: 'nerevarine prophecies', expectInfo: INFO.allDead }]);
  await reach(a, Q, 10, "Manirai's count of the dead");
  await converse(ctx, b, MANIRAI, [{ topic: 'nerevarine prophecies', expectInfo: INFO.prophecies }, { choice: 1, expectInfo: INFO.propheciesYes }], { side: Math.PI });
  await reach(b, Q, 5, "Manirai's prophecies for B");
  await askNot(ctx, b, MANIRAI, 'nerevarine prophecies', [INFO.allDead]);
  await ctx.sleep(3_000);
  await stagesAre(a, { [Q]: 10 }, "B's talk with Manirai");
  await stagesAre(b, { [Q]: 5 }, "B's second ask: Manirai's ALL DEAD line");
  ctx.log("ok 3: A's four dead made Manirai write 10; B's own first beat wrote 5 and B's tally of the four (0) did not");

  // --- 4. Han-Ammu.
  await both(HAN, 'to Han-Ammu', 'in_ashl_door_01');
  for (const c of [a, b]) await sees(c, HANAMMU, "in Han-Ammu's yurt");
  await handOver(ctx, a, 'robe_of_erur_dan', 1, "the robe from the Ashkhan's hoard is not looted");
  for (const q of ['b4_heartfire', 'b4_waraxe']) { seam(ctx, a, `${q} 1 by the quest: hook (the heart and the axe are not fetched)`); await a.cmd(`quest:${q}:1`); await reach(a, q, 1, 'the quest: hook'); }
  await ensureDisposition(ctx, a, HANAMMU, 90);
  await converse(ctx, a, HANAMMU, [{ topic: 'want to be ashkhan', expectInfo: INFO.ashkhanMenu }, { choice: 1, expectInfo: INFO.ashkhanRobe }]);
  await reach(a, Q, 41, "Han-Ammu's speech");
  await askNot(ctx, b, HANAMMU, 'want to be ashkhan', [INFO.ashkhanMenu, INFO.ashkhanRobe]);
  assert.equal(await countOf(b, 'robe_of_erur_dan'), 0, 'B holds the Robe of Erur-Dan');
  await stagesAre(b, { [Q]: 5 }, "A's speech to Han-Ammu");
  ctx.log("ok 4: Han-Ammu heard A's speech (B4 41); B, without the robe, got neither line");

  // --- 5. The naming.
  await converse(ctx, a, HANAMMU, [{ topic: 'name you nerevarine', expectInfo: INFO.nameNerevarine }]);
  await reach(a, Q, 50, "Han-Ammu's naming");
  await askNot(ctx, b, HANAMMU, 'name you nerevarine', [INFO.nameNerevarine]);
  await ctx.sleep(3_000);
  await stagesAre(b, { [Q]: 5 }, "A's naming");
  ctx.log('ok 5: Han-Ammu named A Nerevarine (B4 50); B was not named');

  // --- 6. Records and fresh logins.
  await ctx.sleep(6_000);
  storedStages(await storedOf(ctx, MARKS[0]), { [Q]: 50 }, 'A');
  storedStages(await storedOf(ctx, MARKS[1]), { [Q]: 5 }, 'B');
  a = await relogFresh(ctx, a, 'wl-a', boot);
  b = await relogFresh(ctx, b, 'wl-b', boot);
  await stagesAre(a, { [Q]: 50 }, 'after the relog');
  await stagesAre(b, { [Q]: 5 }, 'after the relog');
  ctx.log('ok 6: the records and the fresh logins agree (A 50, B 5)');

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log("PASS: the war lovers' deaths, Han-Ammu's speech and the naming are A's alone; B stayed at 5 with every chief standing");
}
