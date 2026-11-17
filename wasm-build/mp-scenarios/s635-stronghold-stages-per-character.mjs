// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s635: A GREAT HOUSE STRONGHOLD IS BUILT FOR ITS BUILDER ONLY. Ticket OT3-350 (DECISIONS-V2
// OT3-422: per character). The Hlaalu fort on Odai Plateau (-5,-5, Rethan Manor) is ~145 refs whose
// local scripts read the character's own Stronghold global (Morrowind.esm, read for this file):
//   Strong1 on ex_h_pcfort_01  ->  enabled while Stronghold > 0, else disabled;
//   Strong2 on ex_h_pcfort_02  ->  enabled while Stronghold > 2, else disabled.
// Before the fix the sim peer ran those scripts too (scriptClasses off, the playtest setting)
// against whichever character's Stronghold it last heard, so one builder's stage showed up at
// everyone's site or flickered. Now (989d444a) the phase tables carry the fort refs (a client's
// toggle is that character's fact) and [sharing] peerClientScripts = ["strong*"] (default) gives
// the PEER ALONE a class table in which those scripts are client-class, so it never runs them.
//
// What it proves (A has built further than B; both stand at the site at once):
//   1. A (Stronghold 3) sees ex_h_pcfort_01 AND ex_h_pcfort_02 standing;
//      B (Stronghold 1) sees ex_h_pcfort_01 standing and ex_h_pcfort_02 NOT.
//   2. For 20 s with both there, B's ex_h_pcfort_02 stays down and A's stays up: A's stage did
//      not go to the shared world, and the peer does not fight either character's walls.
//   3. The server holds no 'enabled' fact for B on ex_h_pcfort_02 (and no 'disabled' one for A).
//   4. The peer applied a class table with client-class ids in it and reports no unclassified
//      script (peer narration: "[mp] script classes: N world (...), M client, K both").
//   5. B relogs: still only B's stage (ex_h_pcfort_02 down for B, up for A).
// HOW A WALL IS READ: mwscript:<record>:GetDisabled runs a no-op line on the NEAREST ENABLED ref of
// that record in the 3x3 (global.lua mpTestRunScript) and prints "mpTestRunScript: <rec> id=..." when
// one stands, "mpTestRunScript: no ref of <rec>" when none does. The read never changes a ref.
// THE STAGE: gvar:Stronghold:<n> (the hook s427 uses for story globals), set BEFORE the players walk
// in, so the scripts settle on the first frames in the cell; no quest stage is needed for Strong1/2.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the snap point beside Durbul gro-Rush (the foreman,
// -35423,-36869,1906) is open ground; the fort pieces are enabled in the base world, so B's
// ex_h_pcfort_02 goes down by B's own Strong2 (or was already down) within 60 s.
// RETAIL DATA + sim peer + TEST_HOOKS + the scanner's tables (OMW_PHASE_TABLES). Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, STEP, factsOf, hasFact, ownerToken, peerLines, relog, resolveRef, scriptClassesEnv, tablesNote } from './_phase.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
// The scanner's tables (phase-refs.json + script-classes.json) WITHOUT turning scriptClasses on:
// the peer-only table is built from them when the switch is off (server.ts peerOnlyScriptClasses).
export const serverEnv = scriptClassesEnv;

const CELL = '-5,-5';
const SPOT = '-35273,-36869,1950'; // beside the foreman, inside the fort site
const W1 = 'ex_h_pcfort_01', W2 = 'ex_h_pcfort_02';
const STAGE = { a: 3, b: 1 };

/** true when an enabled ref of `rec` stands around `c`, false when none does. */
async function standing(c, rec) {
  const before = c.logMatches(/mpTestRunScript/).length;
  await c.cmd(`mwscript:${rec}:GetDisabled`);
  const until = Date.now() + 15_000;
  for (;;) {
    const said = c.logMatches(/mpTestRunScript/).slice(before).find((l) => l.toLowerCase().includes(rec));
    if (said) return !/no ref of/.test(said);
    if (Date.now() > until) throw new Error(`${c.name}: the mwscript: read of ${rec} never answered (TEST_HOOKS engine?)`);
    await new Promise((r) => setTimeout(r, 300));
  }
}
async function settle(ctx, c, rec, want, timeoutMs = 60_000) {
  const until = Date.now() + timeoutMs;
  let got;
  for (;;) {
    got = await standing(c, rec);
    if (got === want) return;
    if (Date.now() > until) throw new Error(`${c.name}: ${rec} is ${got ? 'standing' : 'down'} after ${timeoutMs / 1000} s, expected ${want ? 'standing' : 'down'} at Stronghold ${c.__stage}`);
    await ctx.sleep(2_000);
  }
}
async function arrive(ctx, c, stage) {
  c.__stage = stage;
  await c.cmd(`gvar:Stronghold:${stage}`);
  await ctx.sleep(1_500);
  await c.cmd(`snapto:${SPOT}`);
  await c.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(CELL)}`, STEP, `${c.name} is at the fort site (${CELL})`);
  await ctx.sleep(3_000);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(CELL)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let a = await ctx.launchClient('sh-a', '', BOOT);
  let b = await ctx.launchClient('sh-b', '', BOOT);
  for (const c of [a, b]) await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, `${c.name} settled`);
  await arrive(ctx, a, STAGE.a);
  await arrive(ctx, b, STAGE.b);
  for (const c of [a, b]) await c.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 120_000, `${c.name}: the peer holds ${CELL}`);

  // --- 1. each sees their own stage.
  await settle(ctx, a, W1, true);
  await settle(ctx, a, W2, true);
  await settle(ctx, b, W1, true);
  await settle(ctx, b, W2, false);
  ctx.log(`ok: A (Stronghold ${STAGE.a}) sees ${W1} + ${W2}; B (Stronghold ${STAGE.b}) sees ${W1} only`);

  // --- 2. it holds: no leak to the world, no peer fighting the walls.
  for (let i = 0; i < 10; i++) {
    assert.equal(await standing(b, W2), false, `${W2} rose on B's screen ${i * 2} s after A's stage stood it up: A's stage went to the shared world${tablesNote(ctx)}`);
    assert.equal(await standing(a, W2), true, `${W2} fell on A's screen ${i * 2} s in: something (the peer's Strong2, B's stage) took A's wall down`);
    await ctx.sleep(2_000);
  }

  // --- 3. facts: B's view is not A's.
  const ref2 = resolveRef(W2, CELL);
  if (ref2) {
    const token = await ownerToken(ctx);
    const fa = await factsOf(ctx, token, `sh-a-${ctx.runId}`);
    const fb = await factsOf(ctx, token, `sh-b-${ctx.runId}`);
    ctx.log(`facts on ${W2} (${ref2.key}): A=${JSON.stringify(fa).slice(0, 300)} B=${JSON.stringify(fb).slice(0, 300)}`);
    assert.ok(!hasFact(fb, CELL, ref2.key, 'enabled'), `B holds an 'enabled' fact on ${W2} that only A's stage could make`);
    assert.ok(!hasFact(fa, CELL, ref2.key, 'disabled'), `A holds a 'disabled' fact on ${W2} although A's Stronghold is ${STAGE.a}`);
  } else ctx.log(`no phase-refs.json row for ${W2} in ${CELL}: facts not compared${tablesNote(ctx)}`);

  // --- 4. the peer's own table: strong* are client-class there, nothing unclassified.
  const peer = peerLines(ctx);
  const classes = peer.filter((l) => /\[mp\] script classes: \d+ world/.test(l));
  if (classes.length) {
    const m = /(\d+) client/.exec(classes.at(-1));
    ctx.log(`peer class table: ${classes.at(-1).slice(0, 200)}`);
    assert.ok(m && Number(m[1]) > 0, `the peer applied a class table with no client-class id: peerClientScripts (strong*) did not reach it: ${classes.at(-1)}`);
  } else ctx.log(`WARNING: no "[mp] script classes" line from the peer in ${peer.length} narration line(s); the peer table is not checked`);
  const unclassified = peer.filter((l) => /UNCLASSIFIED SCRIPT strong/i.test(l));
  assert.deepEqual(unclassified.slice(0, 5), [], 'the peer reported a stronghold script as unclassified');

  // --- 5. B relogs into the same site: still B's own stage.
  b = await relog(ctx, b, 'sh-b', BOOT);
  b.__stage = STAGE.b;
  if (String(await b.eval('window.omw.state.cell||""')) !== CELL) await arrive(ctx, b, STAGE.b);
  await settle(ctx, b, W2, false);
  assert.equal(await standing(b, W1), true, `${W1} is down for B after the relog although B's Stronghold is ${STAGE.b}`);
  assert.equal(await standing(a, W2), true, `${W2} fell on A's screen when B came back`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.deepEqual(errs.slice(0, 5), [], 'no Lua error along the way');
  ctx.log('PASS: two characters at different stages each see their own Hlaalu fort, side by side and across a relog; the peer runs no stage script');
}
