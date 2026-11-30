// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s493: TWO PLAYERS JOIN THE BLADES AND RUN CAIUS COSADES' FIRST ERRAND (A1_2_AntabolisInformant:
// Hasphat Antabolis, the Dwemer puzzle box, the Sixth House notes), each on their own. Ticket
// OT3-1018 (audit Phase 1 gap 7: the Blades' "first contract" is the main quest's A1_2 errand;
// s444 plays the package and the join, s996 reaches A1_2 5 only in a party playtest, and the s710
// matrix plays the a1_* plans with seams). Skeleton: _contract.mjs (OT3-511).
// The ids, read from Morrowind.esm (pinned by server/test/s493plan.test.ts):
//   prepare: A1_1_FindSpymaster 1 by quest: and the package by give: (SEAM: the captain's
//         "duties" and the walk to Balmora are s444's).
//   join (Balmora, Caius Cosades' House): Caius, "report to caius cosades" (A1_2 < 1):
//         26751152351377319357 offers Yes 1 / No 2; choice 1 = 43741759216181215 takes the package
//         and offers Yes 3 / No 4; choice 3 = 1987530856903725209: A1_1 14 + PCJoinFaction "Blades".
//   take: "orders" (A1_1 >= 14) = 2090431221919117613: A1_1 18 + 200 gold; "orders" again
//         (A1_1 >= 18) = 16539151961972116834, Choice "Continue" 1 = 14520215453172227671:
//         A1_2_AntabolisInformant 1 (StartScript Sleepers).
//   work: placed in Balmora, Guild of Fighters (mwscript: PositionCell at the door's landing, the
//         walk is not played); Hasphat, "favor" (A1_2 >= 1) = 266351095457551500: 5; the puzzle
//         box misc_dwrv_ark_cube00 (SEAM: given with give:, Arkngthand is not played; the box's own
//         pickup script dwemer_box writes 7 in the game, which no later line reads); "favor"
//         (holds the box) = 17006234403263719357: RemoveItem the box, 10; "sixth house"
//         (A1_2 >= 10) = 24786265931023614933: bk_a1_2_antabolistocosades, 15. Back to Caius's
//         house by PositionCell.
//   hand: "orders" (holds the notes, A1_2 >= 15) = 2012622432489029727: RemoveItem the notes, 20.
// B stands beside A in Caius's house through A's hand-in (not a party): its journal stays at 1,
// it keeps no notes and holds no box, and it is still a Blade. The stored records and a fresh
// login keep each one's own stage; then B plays its own errand to 20.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: with A1_1 1 and the package, the first "report to
// caius cosades" line is 26751152351377319357 (s444's path at the same stage); a fresh ?start=
// character is level 1 (2090431221919117613 is the low-level "orders" line).
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, mwscript:, quest:, topic:, give:). Unrun at commit
// time.
import assert from 'node:assert/strict';
import { STEP, countOf } from './_journey.mjs';
import { stageExpr, stageOf } from './_dialogue.mjs';
import { converse, handOver, run as contract, scriptMove, seam } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;

const FIND = 'a1_1_findspymaster', QUEST = 'a1_2_antabolisinformant';
const CAIUS = 'caius cosades', HASPHAT = 'hasphat antabolis';
const PACKAGE = 'bk_a1_1_caiuspackage', BOX = 'misc_dwrv_ark_cube00', NOTES = 'bk_a1_2_antabolistocosades';
// Where each house's outer door lands a player (s996 PLACES, read from the doors' DODT).
const HOUSE = { line: `Player->PositionCell 163 -228 192 0 "Balmora, Caius Cosades' House"`, re: /^balmora, caius cosades. house$/i };
const GUILD = { line: 'Player->PositionCell 255 242 215 0 "Balmora, Guild of Fighters"', re: /^balmora, guild of fighters$/i };

async function prepare(ctx, c) {
  seam(ctx, c, `the captain's "duties" and the walk to Balmora are not played (s444): ${FIND} 1 written with quest:`);
  await c.cmd(`quest:${FIND}:1`);
  await c.waitFor(stageExpr(FIND, 1), STEP, `${c.name}: quest: did not write ${FIND} 1`);
  await handOver(ctx, c, PACKAGE, 1, "the captain's package for Caius");
}

async function work(ctx, c) {
  await scriptMove(ctx, c, CAIUS, GUILD.line, GUILD.re, 'placed in the Balmora Guild of Fighters');
  await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(HASPHAT)}]`, 120_000, `${c.name} sees ${HASPHAT}`);
  await converse(ctx, c, HASPHAT, [{ topic: 'favor', expectInfo: '266351095457551500' }]);
  await c.waitFor(stageExpr(QUEST, 5), STEP, `${c.name}: Hasphat's "favor" did not write ${QUEST} 5 (engine journal ${JSON.stringify(await stageOf(c, QUEST))})`);
  await handOver(ctx, c, BOX, 1, 'the Dwemer puzzle box from Arkngthand; its pickup script (stage 7) is not run');
  await converse(ctx, c, HASPHAT, [{ topic: 'favor', expectInfo: '17006234403263719357' }]);
  await c.waitFor(stageExpr(QUEST, 10), STEP, `${c.name}: the box did not write ${QUEST} 10 (engine journal ${JSON.stringify(await stageOf(c, QUEST))})`);
  await ctx.sleep(2_000);
  assert.equal(await countOf(c, BOX), 0, `${c.name}: Hasphat did not take the puzzle box`);
  await converse(ctx, c, HASPHAT, [{ topic: 'sixth house', expectInfo: '24786265931023614933' }]);
  await c.waitFor(stageExpr(QUEST, 15), STEP, `${c.name}: "sixth house" did not write ${QUEST} 15 (engine journal ${JSON.stringify(await stageOf(c, QUEST))})`);
  assert.ok(await countOf(c, NOTES) >= 1, `${c.name}: Hasphat's notes for Caius did not arrive`);
  await scriptMove(ctx, c, HASPHAT, HOUSE.line, HOUSE.re, "placed back in Caius Cosades' house");
  await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(CAIUS)}]`, 120_000, `${c.name} sees ${CAIUS} again`);
}

/** Step 3: B, beside A through A's whole errand, holds neither A's box nor A's notes. */
async function afterA(ctx, { b }) {
  for (const item of [BOX, NOTES]) assert.equal(await countOf(b, item), 0, `B holds ${item} after A's errand`);
  assert.equal(await stageOf(b, FIND), 18, `A's errand moved B's ${FIND} off 18`);
  ctx.log('ok: B holds no box and no notes, and its A1_1 is still 18');
}

export default (ctx) => contract(ctx, {
  tag: 'bl', cell: "Balmora, Caius Cosades' House", mark: [101, 102], faction: 'blades',
  prepare, afterA,
  join: { npc: CAIUS, steps: [{ topic: 'report to caius cosades' }, { choice: 1, expectInfo: '43741759216181215' }, { choice: 3, expectInfo: '1987530856903725209' }] },
  take: {
    npc: CAIUS, quest: QUEST, stage: 1, gets: [['gold_001', 200]],
    steps: [{ topic: 'orders', expectInfo: '2090431221919117613' }, { topic: 'orders', expectInfo: '16539151961972116834' }, { choice: 1, expectInfo: '14520215453172227671' }],
  },
  work,
  hand: { npc: CAIUS, steps: [{ topic: 'orders', expectInfo: '2012622432489029727' }], stage: 20, takes: [[NOTES, 1]] },
});
