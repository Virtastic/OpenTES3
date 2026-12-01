// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1101: TWO PLAYERS TAKE CAIUS'S VIVEC INFORMANTS (A1_V_VivecInformants) AND EACH PLAYS
// ADDHIRANIRR'S CHAIN IN ST. OLMS (A1_6_AddhiranirrInformant: Sevisa Teran, Addhiranirr, the Census
// and Excise agent Duvianus Platorius) TO THE REPORT AND THE PROMOTION. Ticket OT3-1030 (the main
// quest end to end for two players; the Vivec informants had matrix rows only). Skeleton:
// _contract.mjs (OT3-511) with _mq.mjs.
// The ids, read from Morrowind.esm (pinned by server/test/mqplans.test.ts):
//   prepare + join: s493's (the Blades by Caius's real "report to caius cosades" clicks).
//   beforeTake: A1_4_MuzgobInformant 25 by quest: (SEAM: s1100 plays it) and level 3 by
//         setlevel: (SEAM: Caius sends nobody to Vivec below level 3: his "orders" at A1_4 >= 25
//         and PCLevel < 3 is 7418104811174331576, "not ready for you yet").
//   take: Caius, "orders" (A1_4 >= 25, PCLevel >= 3) = 140525241648531121: 200 gold,
//         bk_A1_V_VivecInformants, A1_V 1.
//   work (each player into each room by PositionCell beside the speaker; SEAM: Vivec's cantons
//         are not walked):
//     "Vivec, St. Olms Canalworks": Sevisa Teran, "addhiranirr" (A1_V >= 1, A1_6 < 30,
//         disposition >= 40) = 31446240571567215557: A1_6 10. (Adaves Therayn's stage 5 needs
//         disposition 70 and is not on the way: Sevisa's line needs no stage 5.)
//     "Vivec, St. Olms Underworks": Addhiranirr, "census and excise agent" (A1_V >= 1) =
//         10835105092190023105: 12.
//     "Vivec, St. Olms Waistworks": Duvianus Platorius, "addhiranirr" (A1_6 >= 12) =
//         18068278061564118475, a menu (1 lie / 2 no / 3 sell her out); choice 1 (the lie) =
//         92883195733039123: 15.
//     back in the Underworks: Addhiranirr, "census and excise agent" (A1_6 >= 15) =
//         8622962508027069: 30; "sixth house cult" (A1_6 = 30) = 1011126011849311346: 45.
//     SEAMS: A1_7HuleeyaInformant 50 and A1_10_MehraMilo 50 by quest: (Huleeya's escort and
//         Mehra Milo's walk are other scenarios), bk_progressoftruth and bk_a1_7_huleeyainformant
//         by give: (Caius's report lines refuse a player without them: 1629619842882527404,
//         275376449799317721). Back to Caius's house.
//   hand: Caius, "orders" (A1_6 = 45, A1_7 >= 50, A1_10 >= 50) = 13405161733617114: A1_V 50,
//         PCRaiseRank, 200 gold.
// What it proves, beyond the skeleton's journal / record / relog checks:
//   - A's whole St. Olms chain (A1_6 10 -> 45, four speakers in three cells) leaves B's A1_6
//     unset, and A's own hook seams (A1_7, A1_10) do not reach B's journal either;
//   - the lie to Duvianus is A's: B, asking him later, gets the same menu (his line filters on
//     B's own A1_6 >= 12), not "she didn't know I was coming" (22369270831671919906, >= 15);
//   - A's PCRaiseRank is A's only (A's Blades rank is B's + 1, in both engines, in players.db, and
//     after the relog), and B's own report promotes B.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: setlevel: is accepted by the server's sheet checks
// (the matrix uses it, b8_backdoor*); each speaker stands near its placed spot (townsfolk wander;
// the approach follows the probe, then a logged WARP); Sevisa Teran likes a fresh character at
// 40 or more (the planner's estimate; below that the disposition seam lifts it, logged).
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, mwscript:, quest:, topic:, give:, setlevel:).
// Unrun at commit time.
import assert from 'node:assert/strict';
import { STEP, countOf } from './_journey.mjs';
import { stageExpr, stageOf } from './_dialogue.mjs';
import { converse, handOver, run as contract } from './_contract.mjs';
import {
  BLADES_INFO, BLADES_JOIN, CAIUS, CAIUS_HOUSE, besideNpc, bladesPrepare, ensureDisposition, goTo, journalHeld, journalOf, rankGap, sees, seam, stageByHook,
} from './_mq.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;

export const QUEST = 'a1_v_vivecinformants';
const A16 = 'a1_6_addhiranirrinformant', A17 = 'a1_7huleeyainformant', A110 = 'a1_10_mehramilo';
const SEVISA = 'sevisa teran', ADDHI = 'addhiranirr', DUVIANUS = 'duvianus platorius';
const TRUTH = 'bk_progressoftruth', HULEEYA_NOTES = 'bk_a1_7_huleeyainformant', ORDERS = 'bk_a1_v_vivecinformants';
// The speakers' placed spots (Morrowind.esm CELL refs).
const CANAL = besideNpc('Vivec, St. Olms Canalworks', [2039, 294, -220]);
const UNDER = besideNpc('Vivec, St. Olms Underworks', [5907, 474, 162]);
const WAIST = besideNpc('Vivec, St. Olms Waistworks', [550, 248, -87]);
const MARKS = [1110, 1111];

/** Every INFO the run clicks (server/test/mqplans.test.ts checks each on the retail masters). */
export const INFO = {
  ...BLADES_INFO,
  orders: '140525241648531121',
  sevisa: '31446240571567215557',
  agent: '10835105092190023105',
  duvianus: '18068278061564118475',
  lie: '92883195733039123',
  agentGone: '8622962508027069',
  sixthHouse: '1011126011849311346',
  report: '13405161733617114',
};

const stageIs = async (c, q, n, what) => c.waitFor(stageExpr(q, n), STEP, `${c.name}: ${what} did not write ${q} ${n} (engine journal ${JSON.stringify(await stageOf(c, q))})`);

async function work(ctx, c, h) {
  const side = h.who === 'a' ? 0 : Math.PI;
  await goTo(ctx, c, CANAL, "Vivec's cantons are not walked", { via: CAIUS });
  await sees(c, SEVISA, 'in the Canalworks');
  await ensureDisposition(ctx, c, SEVISA, 40);
  await converse(ctx, c, SEVISA, [{ topic: 'addhiranirr', expectInfo: INFO.sevisa }], { side });
  await stageIs(c, A16, 10, 'Sevisa Teran');

  await goTo(ctx, c, UNDER, 'down the trapdoor into the Underworks', { via: SEVISA });
  await sees(c, ADDHI, 'in the Underworks');
  await converse(ctx, c, ADDHI, [{ topic: 'census and excise agent', expectInfo: INFO.agent }], { side });
  await stageIs(c, A16, 12, 'Addhiranirr');

  await goTo(ctx, c, WAIST, 'up to the Waistworks', { via: ADDHI });
  await sees(c, DUVIANUS, 'in the Waistworks');
  await converse(ctx, c, DUVIANUS, [{ topic: 'addhiranirr', expectInfo: INFO.duvianus }, { choice: 1, expectInfo: INFO.lie }], { side });
  await stageIs(c, A16, 15, 'the lie to Duvianus');

  await goTo(ctx, c, UNDER, 'back down to Addhiranirr', { via: DUVIANUS });
  await sees(c, ADDHI, 'in the Underworks again');
  await converse(ctx, c, ADDHI, [{ topic: 'census and excise agent', expectInfo: INFO.agentGone }, { topic: 'sixth house cult', expectInfo: INFO.sixthHouse }], { side });
  await stageIs(c, A16, 45, "Addhiranirr's report");

  await stageByHook(ctx, c, A17, 50, "Huleeya's escort through the Black Shalk is not played");
  await stageByHook(ctx, c, A110, 50, "Mehra Milo's walk in the library is not played (s1102)");
  await handOver(ctx, c, TRUTH, 1, "Mehra Milo's 'Progress of Truth'");
  await handOver(ctx, c, HULEEYA_NOTES, 1, "Huleeya's notes");
  await goTo(ctx, c, CAIUS_HOUSE, "back to Caius's house", { via: ADDHI });
  await sees(c, CAIUS, 'back in his house');
}

export default (ctx) => contract(ctx, {
  tag: 'vi', cell: CAIUS_HOUSE.cell, mark: MARKS, faction: 'blades',
  prepare: bladesPrepare,
  join: BLADES_JOIN,
  beforeTake: async (ctx, c) => {
    await stageByHook(ctx, c, 'a1_4_muzgobinformant', 25, "Sharn gra-Muzgob's errand: s1100 plays it");
    seam(ctx, c, 'level 3 by setlevel: (Caius sends nobody to Vivec below level 3)');
    await c.cmd('setlevel:3');
    await ctx.sleep(2_000);
  },
  take: { npc: CAIUS, quest: QUEST, stage: 1, gets: [['gold_001', 200], [ORDERS, 1]], steps: [{ topic: 'orders', expectInfo: INFO.orders }] },
  work,
  hand: { npc: CAIUS, stage: 50, steps: [{ topic: 'orders', expectInfo: INFO.report }], gets: [['gold_001', 200]] },
  afterA: async (ctx, { a, b }) => {
    await journalHeld(b, { [A16]: null, [A17]: null, [A110]: null }, "A's St. Olms chain and A's seams");
    for (const item of [TRUTH, HULEEYA_NOTES]) assert.equal(await countOf(b, item), 0, `B holds ${item} after A's errand`);
    ctx.log(`ok: B's informant quests are untouched (${JSON.stringify(await journalOf(b, [A16, A17, A110]))})`);
    await rankGap(ctx, a, b, 'blades', 1, "A's report promoted A only", MARKS);
  },
  afterRelog: async (ctx, { a, b }) => {
    assert.equal(await stageOf(a, A16), 45, "A came back without Addhiranirr's 45");
    assert.equal((await stageOf(b, A16)) ?? null, null, "B came back with A's A1_6");
    await rankGap(ctx, a, b, 'blades', 1, 'after the relog, A is still one Blades rank above B');
  },
  afterB: (ctx, { a, b }) => rankGap(ctx, a, b, 'blades', 0, "B's own report promoted B", MARKS),
});
