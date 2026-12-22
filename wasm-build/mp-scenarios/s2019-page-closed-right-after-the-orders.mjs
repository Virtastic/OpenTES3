// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2019: THE PAGE IS RELOADED RIGHT AFTER A QUEST LINE (OT3-1063 findings 1156 and 1157, OT3-2181 and OT3-2182). A line
// writes a stage and starts a script. The stage went out at once, the list of running scripts every 5 s and not
// stored: a reload in between kept the stage and lost the script for good, and nobody offers the line again. The case
// everybody meets is Caius's first orders (INFO 14520215453172227671): A1_2_AntabolisInformant 1 and StartScript
// Sleepers, the script behind Dagoth Ur's dreams and the cultists at night.
//   1. A runs the two lines of that result in one frame (mwscript:, the way a dialogue result runs) and reloads the page
//      as soon as the stage is in the journal.
//   2. The new page has the stage and the script runs, and both are still so 8 s later.
//   3. A fresh page reads both back from the SERVER.
// SEAM: the talk with Caius itself (s445 and s1102 play it).
// NEEDS: retail data, the managed peer, TEST_HOOKS, an engine with 74ad2c96d and 1afc4b916. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { STEP, relogFresh } from './_journey.mjs';
import { stageExpr, stageOf } from './_dialogue.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
export const INFO = '14520215453172227671', QUEST = 'a1_2_antabolisinformant', STAGE = 1, SCRIPT = 'sleepers', WHO = 'fargoth';
export const LINES = [`Journal, "A1_2_AntabolisInformant", ${STAGE}`, 'StartScript Sleepers'];

let nonce = 0;
/** Whether SCRIPT runs on this engine. */
async function running(c) {
  const n = `n${++nonce}`;
  await c.cmd(`gscript:${SCRIPT}:${n}`);
  await c.waitFor(`JSON.parse(window.omw.state.globalScript||"{}").nonce === ${JSON.stringify(n)}`, 15_000, `${c.name}: gscript answered`);
  const s = JSON.parse(await c.eval('window.omw.state.globalScript'));
  assert.ok(!s.error, `gscript:${SCRIPT}: ${s.error}`);
  return s.running === true;
}
const both = async (c) => ({ stage: Number(await stageOf(c, QUEST) ?? 0), running: await running(c) });
const GOOD = { stage: STAGE, running: true };

async function settled(c, what) {
  await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, `${what}: the character is there`);
  await c.waitFor('window.omw.state.journalSynced === "true"', 60_000, `${what}: the journal is there`);
}
/** Both, within 20 s (the scripts are put back after the journal). */
async function comesBack(ctx, c, what) {
  let s = null;
  for (const until = Date.now() + 20_000; Date.now() < until; await ctx.sleep(1_000)) {
    s = await both(c);
    if (s.stage === STAGE && s.running) return;
  }
  assert.deepEqual(s, GOOD, `${what}: Caius's orders are half there (finding 1156)`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  let a = await ctx.launchClient('orders-a', '', BOOT);
  await a.dismissTour().catch(() => {});
  await settled(a, 'A');
  await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(WHO)}]`, 180_000, `A sees ${WHO}, who stands for the speaker`);
  assert.deepEqual(await both(a), { stage: 0, running: false }, 'a new character has neither');
  await ctx.sleep(6_000); // the script list is polled every 5 s: a full beat with nothing in it

  // --- 1. the line, and the reload on its heels.
  await a.eval(`${JSON.stringify(LINES.map((l) => `mwscript:${WHO}:${l}`))}.forEach(function (t) { window.omw.send(t); }); window.__omwAllowLeave = true; 1`);
  const said = Date.now();
  await a.waitFor(stageExpr(QUEST, STAGE), STEP, 'the stage is in the journal');
  await a.reload();
  ctx.log(`the page was reloaded ${Date.now() - said} ms after the line`);

  // --- 2. the new page.
  await a.waitFor('window.omw.state.state === "Joined"', 300_000, 'A is back in the world after the reload');
  await settled(a, 'after the reload');
  await comesBack(ctx, a, 'after the reload');
  await ctx.sleep(8_000);
  assert.deepEqual(await both(a), GOOD, 'eight seconds later it is no longer so');
  ctx.log('ok: the stage and the script are both there after the reload');

  // --- 3. the server's record.
  await a.waitFor('window.omw.state.outboxDepth === "0"', STEP, 'nothing is waiting for the server');
  await ctx.sleep(6_000);
  a = await relogFresh(ctx, a, 'orders-a', BOOT);
  await comesBack(ctx, a, 'on a fresh page');
  assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  ctx.log("PASS: a page reloaded right after Caius's first orders keeps the stage and the script the line started");
}
