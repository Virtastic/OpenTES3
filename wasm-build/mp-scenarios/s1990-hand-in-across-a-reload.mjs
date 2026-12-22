// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1990: A HAND-IN ACROSS A RELOAD (OT3-1063 findings 090, 557, 1156, 1157). One line of Bivale Teneran's does four things:
// it takes Rasha's five shirts, hands over the Belt of Iron Will, adds shirts to their stock and writes MV_TraderLate 100.
// They reach the server by different roads (the stage at once, the reward as a gain, what was taken with the pack).
//   1. A holds the five shirts, reloads the page (F5) before the hand-in, and still has them and the errand.
//   2. A hands them in and reloads a second after the stage is in the journal. On the new page: stage 100, no shirt, one belt.
//   3. Bivale has only the "done" line for A, and nothing more is paid.
//   4. B, in the shop all the time, still has five shirts and the errand; B hands in without a reload and is paid once.
//   5. A fresh login of A reads the same from the server.
// SEAMS: Rasha's half (MV_TraderLate 30 by quest:, the shirts by give:; Rasha stands alone in the wild), the topic by topic:.
// NEEDS: retail data, the managed peer, TEST_HOOKS, an engine with 74ad2c96d and 1afc4b916. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, standingExpr } from './_phase.mjs';
import { STEP, give, relogFresh } from './_journey.mjs';
import { countOf, stageExpr, stageOf } from './_dialogue.mjs';
import { converse } from './_contract.mjs';
import { noLuaErrors, pairIn, seamStage, tablesEnv } from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

export const SHOP = 'Ald-ruhn, Bivale Teneran: Clothier', WHO = 'bivale teneran', TOPIC = "rasha's shirts";
export const QUEST = 'mv_traderlate', ERRAND = 30, DONE = 100;
export const SHIRT = 'exquisite_shirt_01_rasha', N = 5, BELT = 'belt of iron will';
export const HAND_IN = '4398001642310675', DONE_LINE = '189687051648326022';

const stateOf = async (c) => ({ stage: Number(await stageOf(c, QUEST) ?? 0), shirts: await countOf(c, SHIRT), belts: await countOf(c, BELT) });
const BEFORE = { stage: ERRAND, shirts: N, belts: 0 }, AFTER = { stage: DONE, shirts: 0, belts: 1 };

/** The pack and the journal read `want` within 30 s and still do 8 s later (the restore comes in parts). */
async function reads(ctx, c, want, what) {
  let s = null;
  for (const until = Date.now() + STEP; Date.now() < until; await ctx.sleep(1_000)) {
    s = await stateOf(c);
    if (Object.entries(want).every(([k, v]) => s[k] === v)) break;
  }
  assert.deepEqual(s, want, what);
  await ctx.sleep(8_000);
  assert.deepEqual(await stateOf(c), want, `${what}: eight seconds later it is no longer so`);
}
async function reload(c, what) {
  await c.eval('window.__omwAllowLeave = true; 1');
  await c.reload();
  await c.waitFor('window.omw.state.state === "Joined"', 300_000, `${c.name} is back in the world after the reload ${what}`);
  await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, `${c.name}: the character is there`);
  await c.waitFor('window.omw.state.journalSynced === "true"', 60_000, `${c.name}: the journal is there`);
  await c.waitFor(standingExpr(WHO), 180_000, `${c.name} sees ${WHO} after the reload ${what}`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,6')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let [a, b] = await pairIn(ctx, SHOP, 'n90', [1991, 1992]);
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(WHO), 180_000, `${c.name} sees ${WHO}`);
    await seamStage(ctx, c, QUEST, ERRAND, "Rasha's errand is not played");
    await give(ctx, c, SHIRT, N);
    await reads(ctx, c, BEFORE, `${c.name} has the errand and the shirts`);
  }

  // --- 1. a reload with the goods in the pack.
  await reload(a, 'before the hand-in');
  await reads(ctx, a, BEFORE, 'a reload before the hand-in lost the shirts or the errand');
  ctx.log('ok 1: the shirts and the errand are there after a reload');

  // --- 2. the hand-in, and the reload on its heels.
  await converse(ctx, a, WHO, [{ topic: TOPIC, expectInfo: HAND_IN }], { keepOpen: true });
  await a.waitFor(stageExpr(QUEST, DONE), STEP, `${WHO} took the shirts and wrote ${QUEST} ${DONE}`);
  await ctx.sleep(1_000); // nobody is faster than this at F5
  await reload(a, 'after the hand-in');
  await reads(ctx, a, AFTER, 'the hand-in is half there after the reload');
  ctx.log('ok 2: the stage, the shirts and the belt all survived the reload');

  // --- 3. the line is spent.
  await converse(ctx, a, WHO, [{ topic: TOPIC, expectInfo: DONE_LINE }]);
  assert.deepEqual(await stateOf(a), AFTER, `${WHO} paid A twice`);

  // --- 4. the other customer.
  assert.deepEqual(await stateOf(b), BEFORE, "A's hand-in moved B's errand, shirts or belt");
  await converse(ctx, b, WHO, [{ topic: TOPIC, expectInfo: HAND_IN }], { side: Math.PI });
  await reads(ctx, b, AFTER, 'B handed in after A');
  assert.deepEqual(await stateOf(a), AFTER, "B's hand-in moved something of A's");
  ctx.log('ok 4: B handed in their own shirts and was paid once');

  // --- 5. the server's record.
  await a.waitFor('window.omw.state.outboxDepth === "0"', STEP, 'nothing is waiting for the server');
  await ctx.sleep(4_000);
  a = await relogFresh(ctx, a, 'n90-a', { ...BOOT, startCell: SHOP });
  await reads(ctx, a, AFTER, 'the server kept another state than the page');
  noLuaErrors(a, b);
  ctx.log('PASS: a hand-in survives a reload on either side of it, is paid once, and is each character\'s own');
}
