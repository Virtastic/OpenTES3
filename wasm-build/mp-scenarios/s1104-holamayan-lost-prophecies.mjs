// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1104: TWO PLAYERS HEAR THE LOST PROPHECIES AT HOLAMAYAN (A2_4_MiloGone: Gilvas Barelo, the
// Lost Prophecy, the Seven Curses, the dissident priests, the three books), each on their own.
// Ticket OT3-1030 (the main quest end to end for two players; s492 left A2_4 for "another
// scenario", s1102 plays its first half: Caius's orders and Mehra in the Holding Cells).
// Skeleton: _contract.mjs (OT3-511) with _mq.mjs.
// The ids, read from Morrowind.esm (pinned by server/test/mqplans.test.ts):
//   prepare + join: s493's (the Blades by Caius's real "report to caius cosades" clicks).
//   beforeTake: A2_3_CorprusCure 50 by quest: (SEAM: s492 plays the cure).
//   take: Caius, "orders" (A2_3 >= 50) = 256041812384511341: A2_4 1, PCRaiseRank, Mehra Milo
//         moved into the Holding Cells (for each player who hears it: s1102 proves that part).
//   work: A2_4 20 by quest: (SEAM: Mehra's scroll in the Holding Cells is s1102's, the boat to
//         Holamayan is not played), into "Holamayan Monastery" beside Gilvas Barelo (SEAM:
//         PositionCell). Gilvas:
//           "the lost prophecy" (>= 20) = 1900326399200225427 (Continue 1), choice 1 =
//             151991598915516193: 25;
//           "the seven curses" (>= 1) = 32192118222595624495 (Continue 1), choice 1 =
//             17130149481805813704 (Continue 2), choice 2 = 26247323472996427214: 30;
//           "nerevarine" = 2604522983318996564: 40; "dissident priests" (> 20) =
//             90545112261530298: 42; "dagoth ur" = 2055925951363514623: 44; "sixth house" =
//             9192286043218978: 46; "apographa" = 22365249941864310790: 48.
//   hand: Gilvas, "lost prophecies" (>= 20) = 2503712409524725855 (Continue 1), choice 1 =
//         1989213207236428662: Journal 50 then 49 (the journal keeps the highest, 50), and
//         bk_TheLostProphecy, bk_TheSevenCurses, bk_Kagrenac'sTools.
// What it proves, beyond the skeleton's journal / record / relog checks: Gilvas's seven stage
// lines and his three books are A's only (B, in Caius's house through A's visit, holds no book
// and is still at A2_4 1); B's own visit later plays the same lines from B's own stage.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: each of Gilvas's topics is offered to a character
// that heard none of the lines that name them (else taught with topic:, logged); his greeting
// at A2_4 >= 20 opens no menu; Holamayan's interior is held by the managed peer.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, mwscript:, quest:, topic:). Unrun at commit time.
import assert from 'node:assert/strict';
import { STEP, countOf } from './_journey.mjs';
import { stageExpr, stageOf } from './_dialogue.mjs';
import { converse, run as contract } from './_contract.mjs';
import { BLADES_INFO, BLADES_JOIN, CAIUS, CAIUS_HOUSE, besideNpc, bladesPrepare, goTo, sees, stageByHook } from './_mq.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;

export const QUEST = 'a2_4_milogone';
const GILVAS = 'gilvas barelo';
const BOOKS = ['bk_thelostprophecy', 'bk_thesevencurses', "bk_kagrenac'stools"];
const MONASTERY = besideNpc('Holamayan Monastery', [1099, 397, -610]); // Gilvas's placed spot
const MARKS = [1140, 1141];

/** Every INFO the run clicks (server/test/mqplans.test.ts checks each on the retail masters). */
export const INFO = {
  ...BLADES_INFO,
  orders: '256041812384511341',
  prophecyAsk: '1900326399200225427',
  prophecyYes: '151991598915516193',
  cursesAsk: '32192118222595624495',
  cursesMore: '17130149481805813704',
  cursesDone: '26247323472996427214',
  nerevarine: '2604522983318996564',
  dissidents: '90545112261530298',
  dagothUr: '2055925951363514623',
  sixthHouse: '9192286043218978',
  apographa: '22365249941864310790',
  lostAsk: '2503712409524725855',
  lostYes: '1989213207236428662',
};

async function work(ctx, c, h) {
  const side = h.who === 'a' ? 0 : Math.PI;
  await stageByHook(ctx, c, QUEST, 20, "Mehra's scroll in the Holding Cells is s1102's");
  await goTo(ctx, c, MONASTERY, 'the boat to Holamayan is not played', { via: CAIUS });
  await sees(c, GILVAS, 'in the monastery');
  const reach = async (n, what) => c.waitFor(stageExpr(QUEST, n), STEP, `${c.name}: ${what} did not write ${QUEST} ${n} (engine journal ${JSON.stringify(await stageOf(c, QUEST))})`);
  await converse(ctx, c, GILVAS, [{ topic: 'the lost prophecy', expectInfo: INFO.prophecyAsk }, { choice: 1, expectInfo: INFO.prophecyYes }], { side });
  await reach(25, 'the Lost Prophecy');
  await converse(ctx, c, GILVAS, [{ topic: 'the seven curses', expectInfo: INFO.cursesAsk }, { choice: 1, expectInfo: INFO.cursesMore }, { choice: 2, expectInfo: INFO.cursesDone }], { side });
  await reach(30, 'the Seven Curses');
  await converse(ctx, c, GILVAS, [
    { topic: 'nerevarine', expectInfo: INFO.nerevarine },
    { topic: 'dissident priests', expectInfo: INFO.dissidents },
    { topic: 'dagoth ur', expectInfo: INFO.dagothUr },
    { topic: 'sixth house', expectInfo: INFO.sixthHouse },
    { topic: 'apographa', expectInfo: INFO.apographa },
  ], { side });
  await reach(48, 'his talk of the Nerevarine, the dissidents, Dagoth Ur, the Sixth House and the Apographa');
}

export default (ctx) => contract(ctx, {
  tag: 'hm', cell: CAIUS_HOUSE.cell, mark: MARKS, faction: 'blades',
  prepare: bladesPrepare,
  join: BLADES_JOIN,
  beforeTake: (ctx, c) => stageByHook(ctx, c, 'a2_3_corpruscure', 50, 'the Corprus cure at Tel Fyr: s492 plays it'),
  take: { npc: CAIUS, quest: QUEST, stage: 1, steps: [{ topic: 'orders', expectInfo: INFO.orders }] },
  work,
  hand: { npc: GILVAS, stage: 50, steps: [{ topic: 'lost prophecies', expectInfo: INFO.lostAsk }, { choice: 1, expectInfo: INFO.lostYes }], gets: BOOKS.map((x) => [x, 1]) },
  afterA: async (ctx, { b }) => {
    for (const item of BOOKS) assert.equal(await countOf(b, item), 0, `B holds ${item} after A's visit to Holamayan`);
    ctx.log("ok: B holds none of Gilvas's three books");
  },
});
