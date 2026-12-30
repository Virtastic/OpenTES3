// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2510 (OT3-3836, finding 2940): WHO STRIKES YOU IS SEEN, AFTER A DEATH IN A HIDDEN TAB AND AFTER JAIL.
//
// Live on 2026-12-26 a player died while the tab was hidden and came back during the wait. The page never said "shown", the server held
// back every movement for the rest of the session, and the assassin who struck them after the jail stood somewhere else on their page.
//
//   1. An assassin comes to A in Seyda Neen (the note a rest or dbattackScript leaves). The tab is hidden (document.hidden answered for
//      the browser), A dies, and the tab shows again while A lies there.
//   2. A stands up: the server has heard "shown", and movements arrive (actorBatchesIn grows).
//   3. A goes to jail and comes out at Seyda Neen's prison marker. The assassin, who had stood down at A's death, is sent once more and
//      within 48 s comes within 400 of A on A's page as well.
// RED on 4909cc394447 as built: no movement arrives after 2.
// RETAIL DATA + managed sim peer + TEST_HOOKS. One player. Unrun at commit time.
import assert from 'node:assert/strict';
import { poseOf, toughen } from './_journey.mjs';
import { BOOT, RETAIL, srvEvents, waitSrv } from './_phase.mjs';
import { ORDER_SCRIPT, loseHealth } from './_orders.mjs';
import { seam } from './_contract.mjs';
import { until } from './_peerdown.mjs';
import { FORCE } from './s2095-hidden-tab-rests.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
export const serverRules = `
[content]
enforce = "off"
[rules]
downed = false
respawnDelaySeconds = 20
[sharing]
scriptClasses = true
`;
const REC = 'db_assassin1', NEAR = 400;
const rowOf = async (c) => JSON.parse((await c.eval('window.omw.state.actorProbe||"{}"')) || '{}')[REC] ?? null;
const batches = async (c) => Number(await c.eval('Number(window.omw.state.actorBatchesIn||0)'));

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('tab-a', '', BOOT);
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A puppeted the cell actors');
  await toughen(ctx, a, 3);
  await a.cmd(`scriptspawn:${REC}`);
  await until(ctx, 30_000, 'the assassin was never built on A\'s page', async () => (await rowOf(a)) !== null);

  const seen = async (hidden, n) => waitSrv(ctx, 'conn.visibility', (l) => l.filter((e) => e.hidden === hidden).length >= n, 15_000, `hidden = ${hidden}`);
  const shown0 = srvEvents(ctx, 'conn.visibility').filter((e) => e.hidden === false).length;
  assert.equal(await a.eval(`${FORCE}(true)`), true, 'the page could not be hidden');
  await seen(true, 1);
  const dead0 = srvEvents(ctx, 'player.death').length;
  await until(ctx, 60_000, 'NOT JUDGED: A was not killed in the hidden tab', async () => { // down to two points in the simulator, the rest is the assassin's
    if (srvEvents(ctx, 'player.death').length > dead0) return true;
    await loseHealth(ctx, a, 'fargoth', 2);
    await ctx.sleep(1_500);
    return srvEvents(ctx, 'player.death').length > dead0;
  });
  await ctx.sleep(1_500);
  assert.equal(await a.eval('Module.__omwRunning'), 0, 'NOT JUDGED: the engine does not say that A is dead');
  await a.eval(`${FORCE}(false)`);
  await a.waitFor('Number(window.omw.state.hp||"0") > 0 && Module.__omwRunning === 1', 60_000, 'A stands up');
  await ctx.sleep(3_000);
  const b0 = await batches(a);
  await ctx.sleep(5_000);
  const b1 = await batches(a);
  ctx.log(`movements in 5 s after standing up: ${b1 - b0}`);
  assert.ok(b1 - b0 > 5, 'nobody moves on A\'s page: the server takes the tab for hidden');
  await seen(false, shown0 + 1);

  if (!(await rowOf(a))) { // it lost A while A lay dead
    await a.cmd(`scriptspawn:${REC}`);
    await until(ctx, 30_000, 'the second assassin was never built', async () => (await rowOf(a)) !== null);
  }
  await a.cmd('bounty:100');
  await a.cmd('jail');
  await a.waitFor('(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x+10204,p.y+71510)<200;})()', 60_000, 'A is let out at the marker');
  await ctx.sleep(4_000);
  // Whoever killed a player stands down when they stand up again (27 December: 2,710 away, at peace, on both sides). So it is sent once more,
  // every 12 s: somebody's own attacker gets no world.script_order line for it, so what A's page shows is asked, not the server's log.
  seam(ctx, a, `StartCombat, Player on ${REC}, as ${ORDER_SCRIPT}, up to four times`);
  let closest = Infinity;
  for (let i = 0; i < 48 && closest >= NEAR; i++) {
    if (i % 12 === 0) await a.cmd(`mwscriptas:${ORDER_SCRIPT}:${REC}:StartCombat, Player`);
    const r = await rowOf(a), at = await poseOf(a);
    assert.ok(r, `the assassin is gone from A's page ${i} s after the release`);
    closest = Math.min(closest, Math.hypot(r.x - at.x, r.y - at.y));
    await ctx.sleep(1_000);
  }
  assert.ok(closest < NEAR, `the assassin was never nearer than ${Math.round(closest)} on A's page`);
  ctx.log(`PASS: movements went on after the death, and the assassin was seen at ${Math.round(closest)} after the jail`);
}
