// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1103: TWO PLAYERS RUN CAIUS'S LAST ACT 1 ERRAND (A1_11_ZainsubaniInformant: Hassour Zainsubani
// in Ald-ruhn's Ald Skar Inn, the thoughtful gift, the notes on the Ashlanders), each on their own.
// Ticket OT3-1030 (the main quest end to end for two players; A1_11 had matrix rows only).
// Skeleton: _contract.mjs (OT3-511) with _mq.mjs.
// The ids, read from Morrowind.esm (pinned by server/test/mqplans.test.ts):
//   prepare + join: s493's (the Blades by Caius's real "report to caius cosades" clicks).
//   beforeTake: A1_V_VivecInformants 50 by quest: (SEAM: s1101 plays it) and Caius's local
//         localDaysPassed 1 by mvar: (SEAM, s710's: Caius waits a day after the Vivec report;
//         below it his "orders" is 2919124893811226563, "not ready for you yet").
//   take: Caius, "orders" (localDaysPassed >= 1, A1_V >= 50) = 443826593117014513: A1_11 1 and
//         100 gold.
//   work: into "Ald-ruhn, Ald Skar Inn" beside Hassour (SEAM: PositionCell; the trip north is not
//         played). Hassour, "thoughtful gift" (A1_11 >= 1, no book) = 3002928192381218202: 20,
//         Goodbye. Boderi Farano, "wanted to know" (A1_11 >= 20) = 3172397422600115451:
//         A1_11_ZainsubaniGift 1 (the hint: a book). bk_ashland_hymns (SEAM: given with give:;
//         buying or finding it is not played). Hassour, "thoughtful gift" (holds the hymns) =
//         2084814746714814834: 31, SetDisposition 70, the book taken. "hannat zainsubani"
//         (A1_11 >= 31) = 2665428651765232348: 35.
//   hand: Hassour, "ashlanders" (A1_11 >= 31) = 169562763275484215: bk_A1_11_ZainsubaniNotes,
//         A1_11 50, addtopic "life as a trader", "hannat zainsubani"->enable.
// What it proves, beyond the skeleton's journal / record / relog checks:
//   - Boderi's hint (A1_11_ZainsubaniGift) and Hassour's notes are A's only: B, in Caius's house
//     through A's errand, has no ZainsubaniGift, no notes and no hymns;
//   - Hassour's SetDisposition 70 for A's gift is read where B stands too (afterA places B in
//     the inn and logs both players' disposition toward him; B's must not have jumped to A's 70:
//     a FINDING-free check is that B's own first "thoughtful gift" then answers with the no-book
//     line, which the skeleton's step 6 asserts by expectInfo);
//   - B's own errand later runs the same lines to 50 (each line's filter reads B's journal).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: mvar: on Caius reaches the greeting filter of this
// client's Caius (s710 met the same seam on this line); a fresh character likes Hassour below 80
// (else his disposition-80 line 2507732579268392392 answers the first "thoughtful gift" with 34,
// and the expectInfo says so); Hassour and Boderi stand near their placed spots.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, mwscript:, mvar:, quest:, topic:, give:). Unrun at
// commit time.
import assert from 'node:assert/strict';
import { STEP, countOf } from './_journey.mjs';
import { dispositionOf, stageExpr, stageOf } from './_dialogue.mjs';
import { converse, handOver, run as contract } from './_contract.mjs';
import { BLADES_INFO, BLADES_JOIN, CAIUS, CAIUS_HOUSE, besideNpc, bladesPrepare, goTo, sees, seam, stageByHook } from './_mq.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;

export const QUEST = 'a1_11_zainsubaniinformant';
const GIFT = 'a1_11_zainsubanigift';
const HASSOUR = 'hassour zainsubani', BODERI = 'boderi farano';
const HYMNS = 'bk_ashland_hymns', NOTES = 'bk_a1_11_zainsubaninotes';
const INN = besideNpc('Ald-ruhn, Ald Skar Inn', [752, -1505, -227]); // Hassour's placed spot
const MARKS = [1130, 1131];

/** Every INFO the run clicks (server/test/mqplans.test.ts checks each on the retail masters). */
export const INFO = {
  ...BLADES_INFO,
  orders: '443826593117014513',
  giftAsk: '3002928192381218202',
  boderi: '3172397422600115451',
  giftHymns: '2084814746714814834',
  hannat: '2665428651765232348',
  notes: '169562763275484215',
};

async function work(ctx, c, h) {
  const side = h.who === 'a' ? 0 : Math.PI;
  await goTo(ctx, c, INN, 'the trip to Ald-ruhn is not played');
  await sees(c, HASSOUR, 'in the Ald Skar Inn');
  await converse(ctx, c, HASSOUR, [{ topic: 'thoughtful gift', expectInfo: INFO.giftAsk }], { side });
  await c.waitFor(stageExpr(QUEST, 20), STEP, `${c.name}: "thoughtful gift" did not write ${QUEST} 20 (engine journal ${JSON.stringify(await stageOf(c, QUEST))})`);
  await sees(c, BODERI, 'in the inn');
  await converse(ctx, c, BODERI, [{ topic: 'wanted to know', expectInfo: INFO.boderi }], { side });
  await c.waitFor(stageExpr(GIFT, 1), STEP, `${c.name}: Boderi's hint did not write ${GIFT} 1`);
  await handOver(ctx, c, HYMNS, 1, '"Ashland Hymns", the gift Boderi hints at');
  await converse(ctx, c, HASSOUR, [{ topic: 'thoughtful gift', expectInfo: INFO.giftHymns }, { topic: 'hannat zainsubani', expectInfo: INFO.hannat }], { side });
  await c.waitFor(stageExpr(QUEST, 35), STEP, `${c.name}: the gift and "hannat zainsubani" did not write ${QUEST} 35 (engine journal ${JSON.stringify(await stageOf(c, QUEST))})`);
  assert.equal(await countOf(c, HYMNS), 0, `${c.name}: Hassour did not take the hymns`);
}

export default (ctx) => contract(ctx, {
  tag: 'zi', cell: CAIUS_HOUSE.cell, mark: MARKS, faction: 'blades',
  prepare: bladesPrepare,
  join: BLADES_JOIN,
  beforeTake: async (ctx, c) => {
    await stageByHook(ctx, c, 'a1_v_vivecinformants', 50, 'the Vivec informants: s1101 plays them');
    seam(ctx, c, `Caius's localdayspassed 1 by mvar: (the day he waits after the Vivec report is not slept)`);
    await c.cmd(`mvar:${CAIUS}:localdayspassed:1`);
    await ctx.sleep(2_000);
  },
  take: { npc: CAIUS, quest: QUEST, stage: 1, gets: [['gold_001', 100]], steps: [{ topic: 'orders', expectInfo: INFO.orders }] },
  work,
  hand: { npc: HASSOUR, stage: 50, steps: [{ topic: 'ashlanders', expectInfo: INFO.notes }], gets: [[NOTES, 1]] },
  afterA: async (ctx, { a, b }) => {
    assert.equal((await stageOf(b, GIFT)) ?? null, null, `A's talk with Boderi gave B ${GIFT}`);
    for (const item of [HYMNS, NOTES]) assert.equal(await countOf(b, item), 0, `B holds ${item} after A's errand`);
    // B into the inn now (the skeleton's step 6 starts B's work from wherever B stands): the
    // disposition each reads toward Hassour after A's SetDisposition 70. Logged; step 6's first
    // expectInfo (the no-book line) is the judge that B's own errand starts from B's own state.
    await goTo(ctx, b, INN, "B looks in on Hassour after A's gift", { via: CAIUS });
    await sees(b, HASSOUR, "in B's inn");
    const [da, db] = [await dispositionOf(a, HASSOUR).catch(() => '?'), await dispositionOf(b, HASSOUR).catch(() => '?')];
    ctx.log(`ok: B has no hint, no hymns, no notes; Hassour's disposition: toward A ${da} (after A's SetDisposition 70), toward B ${db}`);
  },
});
