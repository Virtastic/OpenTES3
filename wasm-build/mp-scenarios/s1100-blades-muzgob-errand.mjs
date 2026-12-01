// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1100: TWO PLAYERS RUN CAIUS'S SECOND ERRAND (A1_4_MuzgobInformant: Sharn gra-Muzgob, the
// skull of Llevule Andrano, the notes on the Nerevarine cult) AND EACH IS PROMOTED ON THEIR OWN.
// Ticket OT3-1030 (the main quest end to end for two players): Caius's errands after A1_2 had
// only matrix rows (docs/AUDIT-PHASE1-COVERAGE.md "Left open"). Skeleton: _contract.mjs (OT3-511)
// with _mq.mjs's beforeTake seam and the Blades rank checks.
// The ids, read from Morrowind.esm (pinned by server/test/mqplans.test.ts):
//   prepare + join: s493's (A1_1 1 by quest:, the package by give:, Caius's "report to caius
//         cosades" choices 1 and 3: A1_1 14 + PCJoinFaction "Blades").
//   beforeTake: A1_2_AntabolisInformant 20 by quest: (SEAM: s493 plays it).
//   take: Caius, "orders" (A1_2 >= 20) = 23588256493054024115: A1_4 1.
//   work: into "Balmora, Guild of Mages" (SEAM: PositionCell at the door's landing); Sharn,
//         "errand" (A1_4 >= 1) = 288918185757411443: 10 (addtopic necromancers); "andrano
//         ancestral tomb" (no filter) = 1091431135261045346: 12 + fireblade, 2 sc_taldamsscorcher,
//         2 sc_vitality; the skull misc_skull_llevule (SEAM: given with give:, the tomb is not
//         played); "errand" (holds the skull) = 2369241622602432340: RemoveItem the skull, 15;
//         "nerevarine cult" (A1_4 >= 15) = 2436419953283993854: bk_A1_4_SharnsNotes, 20. Back to
//         Caius's house by PositionCell.
//   hand: Caius, "orders" (level < 3, holds the notes, A1_4 >= 20) = 2581185871472231536:
//         RemoveItem the notes, A1_4 25, PCRaiseRank (Blades Apprentice).
// What it proves, beyond the skeleton's journal / record / relog checks:
//   - Sharn's gifts (the fireblade and the scrolls) and the notes reach only the player who asked;
//   - the PCRaiseRank of A's hand-in promotes A only: A's Blades rank is B's + 1 in both engines
//     and in players.db, through the relog; after B's own hand-in the two ranks are equal again.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a fresh ?start= character is below level 3 (the
// matrix plans and s493 stand on it: 2581185871472231536 is the level < 3 hand-in; at level 3+ it
// would be 297749082693230546, which writes 30, and the stage check fails saying so); Sharn,
// placed in the guild's lower hall, is reached by the bot's approach or its logged WARP.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, mwscript:, quest:, topic:, give:). Unrun at
// commit time.
import assert from 'node:assert/strict';
import { STEP, countOf } from './_journey.mjs';
import { stageExpr, stageOf } from './_dialogue.mjs';
import { converse, handOver, run as contract } from './_contract.mjs';
import { BLADES_INFO, BLADES_JOIN, CAIUS, CAIUS_HOUSE, bladesPrepare, goTo, rankGap, room, sees, stageByHook } from './_mq.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;

export const QUEST = 'a1_4_muzgobinformant';
const SHARN = 'sharn gra-muzgob';
const SKULL = 'misc_skull_llevule', NOTES = 'bk_a1_4_sharnsnotes';
const MAGES = room('Balmora, Guild of Mages', { x: -253, y: 8, z: 97 });
const MARKS = [1100, 1101];

/** Every INFO the run clicks (server/test/mqplans.test.ts checks each on the retail masters). */
export const INFO = {
  ...BLADES_INFO,
  orders: '23588256493054024115',
  errand: '288918185757411443',
  tomb: '1091431135261045346',
  skull: '2369241622602432340',
  cult: '2436419953283993854',
  hand: '2581185871472231536',
};

async function work(ctx, c, h) {
  const side = h.who === 'a' ? 0 : Math.PI;
  await goTo(ctx, c, MAGES, 'the walk across Balmora is not played', { via: CAIUS });
  await sees(c, SHARN, 'in the guild');
  await converse(ctx, c, SHARN, [{ topic: 'errand', expectInfo: INFO.errand }, { topic: 'andrano ancestral tomb', expectInfo: INFO.tomb }], { side });
  await c.waitFor(stageExpr(QUEST, 12), STEP, `${c.name}: Sharn's errand did not write ${QUEST} 12 (engine journal ${JSON.stringify(await stageOf(c, QUEST))})`);
  await handOver(ctx, c, SKULL, 1, 'the skull of Llevule Andrano; Andrano Ancestral Tomb is not played');
  await converse(ctx, c, SHARN, [{ topic: 'errand', expectInfo: INFO.skull }, { topic: 'nerevarine cult', expectInfo: INFO.cult }], { side });
  await c.waitFor(stageExpr(QUEST, 20), STEP, `${c.name}: the skull and "nerevarine cult" did not write ${QUEST} 20 (engine journal ${JSON.stringify(await stageOf(c, QUEST))})`);
  assert.equal(await countOf(c, SKULL), 0, `${c.name}: Sharn did not take the skull`);
  assert.ok(await countOf(c, NOTES) >= 1, `${c.name}: Sharn's notes did not arrive`);
  await goTo(ctx, c, CAIUS_HOUSE, "back to Caius's house", { via: SHARN });
  await sees(c, CAIUS, 'back in his house');
}

export default (ctx) => contract(ctx, {
  tag: 'mz', cell: CAIUS_HOUSE.cell, mark: MARKS, faction: 'blades',
  prepare: bladesPrepare,
  join: BLADES_JOIN,
  beforeTake: (ctx, c) => stageByHook(ctx, c, 'a1_2_antabolisinformant', 20, "Hasphat's errand: s493 plays it"),
  take: { npc: CAIUS, quest: QUEST, stage: 1, steps: [{ topic: 'orders', expectInfo: INFO.orders }] },
  work,
  hand: {
    npc: CAIUS, stage: 25, steps: [{ topic: 'orders', expectInfo: INFO.hand }],
    takes: [[NOTES, 1]], gets: [['fireblade', 1], ['sc_taldamsscorcher', 2], ['sc_vitality', 2]],
  },
  afterA: async (ctx, { a, b }) => {
    for (const item of [SKULL, NOTES, 'fireblade']) assert.equal(await countOf(b, item), 0, `B holds ${item} after A's errand`);
    await rankGap(ctx, a, b, 'blades', 1, "A's hand-in promoted A only", MARKS);
  },
  afterRelog: (ctx, { a, b }) => rankGap(ctx, a, b, 'blades', 1, 'after the relog, A is still one Blades rank above B'),
  afterB: (ctx, { a, b }) => rankGap(ctx, a, b, 'blades', 0, "B's own hand-in promoted B", MARKS),
});
