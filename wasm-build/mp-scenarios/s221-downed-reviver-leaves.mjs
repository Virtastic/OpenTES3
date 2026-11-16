// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s221 (OT3-294): THE REVIVER LEAVES MID-HOLD. [rules] downed = true.
//   A is downed by B; B holds Activate on the body and disconnects 2 s into the hold. The server
//   cancels the hold (downed.revive_cancel reason reviver_left), A's client sees the hold end
//   and the bleed run again, with the held seconds not bled. C, a third player in the cell,
//   then walks up and holds the full hold (15 s here): A stands up. Going down was ONE death event: the
//   server logs player.death for A once per down, not every 5 s (the client's resend).
// Written without a run (no client bake in the authoring session).
// 2026-11-16 (sweep3, head 1e15ed9f, 2 lanes): failed twice the same way, and not in the server
//   or the client. B's drop was timed off A's screen (wait for A to show the hold, 2 s, read A's
//   bleed, then close B), and A's software-rendered client ran at ~0.35 fps: those three steps
//   took longer than the whole 5 s hold, so the peer stood A up (#2 revived) ~4.7 s BEFORE
//   player.leave_world for B. A was then up, so "held ended, bleed runs" could never come. The
//   drop is now timed off the SERVER's downed.revive_start, the hold is 15 s (7-13 s of margin
//   instead of 3 s), and the bleed-out 90 s so the slow clients cannot bleed A out mid-scenario.
// OT3-604 (sweep 4, 34ad269c): got past the drop, then C was never prompted. C stood 600 u west
//   of the body; bToBody's face: ran before the snap had landed (0.3 fps), so C faced east and
//   arrived 70 u EAST of A with A behind it. bToBody now waits for the snap and aims from there.
//   C holds until the server completes the revive (a fixed hold could end short on its clock).
import assert from 'node:assert/strict';
import { DOWNED_RULES, BOOT, SPACE, STEP, twoPlayers, downA, bToBody, downedOf, reviverState, serverEvents } from './_downed.mjs';

const HOLD_SEC = 15;
export const serverRules = DOWNED_RULES
  .replace('reviveHoldSec = 5', `reviveHoldSec = ${HOLD_SEC}`)
  .replace('bleedOutSec = [30, 30, 30, 30]', 'bleedOutSec = [90, 90, 90, 90]');
if (!serverRules.includes(`reviveHoldSec = ${HOLD_SEC}`) || !serverRules.includes('bleedOutSec = [90')) throw new Error('s221: DOWNED_RULES changed shape');
export const managedPeer = true;
export const bootTimeoutMs = 420_000;

const deathsOf = (ctx, id) => (ctx.serverLogTail(1e9).match(new RegExp(`"event":"player\\.death","id":${id}[,}]`, 'g')) || []).length;
const heldOnA = '(function(){var d=JSON.parse(window.omw.state.downed||"{}");return !!(d.self&&d.self.held);})()';
const holdStarts = (ctx, id) => (ctx.serverLogTail(1e9).match(new RegExp(`"event":"downed\\.revive_start","id":${id}[,}]`, 'g')) || []).length;

export default async function run(ctx) {
  const p = await twoPlayers(ctx, 'leavea', 'leaveb');
  const { a, b, idA } = p;
  const c = await ctx.launchClient('leavec', '', BOOT);
  await c.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, 'C: the peer reports the bars (driving)');
  await c.waitFor(`Object.keys(JSON.parse(window.omw.state.puppets||"{}")).includes(String(${idA}))`, STEP, 'C puppets A');
  await b.waitFor('window.omw.state.pvp === "true"', STEP, 'pvp on (the kill is a player blow)');

  const deaths0 = deathsOf(ctx, idA);
  await downA(ctx, p);
  // C stands well away for now (not in reach of the body) but in the cell: A is not alone.
  const pa = JSON.parse(await a.eval('window.omw.state.pose||"null"'));
  await c.cmd(`snapto:${Math.round(pa.x - 600)},${Math.round(pa.y)},${Math.round(pa.z + 8)}`);

  // ---- B starts the hold and drops out 2 s in --------------------------------------------
  // Timed off the server, never off A's screen: A's client may be seconds behind (see header).
  await bToBody(ctx, p);
  const starts0 = holdStarts(ctx, idA);
  b.keyHold(SPACE, (HOLD_SEC + 1) * 1000).catch(() => {}); // B's page goes away under the hold; never awaited
  const until = Date.now() + 10_000;
  while (holdStarts(ctx, idA) <= starts0) {
    if (Date.now() > until) throw new Error(`timeout (10000ms) waiting for: the server starts B's hold on A (downed.revive_start)\n${await reviverState(b)}`);
    await ctx.sleep(100);
  }
  const t0 = Date.now();
  // A must show the hold before B drops (else the start and the cancel can land in one of A's
  // slow frames and "held" is never visible). 8 s cap: still 7 s inside the 15 s hold.
  await a.waitFor(heldOnA, 8_000, 'A sees "<B> is reviving you"')
    .catch(async (e) => { throw new Error(`${e.message}\n${await reviverState(b)}`); });
  const rest = 2_000 - (Date.now() - t0);
  if (rest > 0) await ctx.sleep(rest);
  b.close(); // abrupt disconnect mid-hold, 2-8 s into a 15 s hold
  // A's paused bleed as of the drop: frozen while held, so a read that lands after the cancel only lowers it.
  const before = (await downedOf(a)).self.bleedMs;
  await a.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return !!(d.self&&!d.self.held&&!d.self.paused);})()', 15_000, 'the hold ended on A and the bleed runs again');
  assert.ok(/downed\.revive_cancel[^\n]*"reason":"reviver_left"/.test(ctx.serverLogTail(1e9)), 'the server cancelled the hold as reviver_left');
  assert.ok(!/downed\.revived/.test(ctx.serverLogTail(1e9)), 'the abandoned hold did not complete');
  const after = (await downedOf(a)).self;
  ctx.log(`A's bleed at B's drop ${before} ms, after the cancel ${after.bleedMs} ms`);
  assert.ok(after.bleedMs > before - 6_000, `the held seconds were not bled (${before} -> ${after.bleedMs})`);
  assert.equal(await a.eval('document.getElementById("omw-downed").classList.contains("on")'), true, 'A stays down');

  // ---- C revives A ---------------------------------------------------------------------
  await bToBody(ctx, { a, b: c, idA });
  await c.keyHold(SPACE, (HOLD_SEC + 15) * 1000, { until: () => serverEvents(ctx, 'downed.revived', idA).length > 0 });
  await a.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return d.on&&!d.self;})()', 15_000, 'A is up: C revived them');
  assert.ok(/downed\.revived[^\n]*"method":"hold"/.test(ctx.serverLogTail(1e9)), 'the server logged the hold revive');
  await a.waitFor('Number(window.omw.state.hp||"0") > 0', 15_000, 'A alive');

  // ---- one death event per down --------------------------------------------------------
  const deaths = deathsOf(ctx, idA) - deaths0;
  ctx.log(`player.death lines for A during the down: ${deaths}`);
  assert.equal(deaths, 1, 'going down was one player.death, not one per 5 s resend');
  for (const x of [a, c]) assert.equal(x.luaErrors().length, 0, 'Lua errors:\n' + x.luaErrors().join('\n'));
}
