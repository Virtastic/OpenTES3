// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1548: A FRIEND ON A SLOW MACHINE FIGHTS BESIDE YOU (OT3-1063 pass 29, the scenario pass 28 owed).
// Morrowind assumes one player at whatever frame rate their desktop gives. Here two friends share
// a fight, and one of them is on a weak laptop at about 10 fps. By reading, nothing punishes the
// slow one: the speed envelope is measured over a window, not per frame, and every blow is
// resolved by the peer's avatar, not by the client. This plays it.
//
// B's CPU is throttled through CDP (Emulation.setCPUThrottlingRate, as s470) until its page runs
// at about 10 fps. Both friends stand by a wild creature the peer named in -2,-7 (s109's spot).
//   1. B ALONE swings first, for real (_realfight.mjs: the pointer, W, the mouse button). The
//      creature's health on A's screen must go down: a slow client's blows register.
//   2. Then both fight until it dies; it dies once, for both, and no real swing was forwarded.
//   3. Through the whole fight (and B's walk-up at 10 fps) no movement or refusal counter moved:
//      neither friend was refused by the speed check. HARNESS_REAL_CHECKS=1 keeps the production
//      checks on (s431). A swingUntil snap (a test teleport beside a mark that walked off) is not
//      a player's move: when one happened the counters are reported, not judged.
import assert from 'node:assert/strict';
import { focus, armMelee, swingUntil, actorTapOf, bodyDeadExpr, bodyRow, bodyTarget, netBodiesInBoth, poseOf } from './_realfight.mjs';
import { METRICS_RULES, metric } from './_phase.mjs';

export const serverEnv = { HARNESS_REAL_CHECKS: '1' };
export const serverRules = METRICS_RULES;
export const timeoutMs = 25 * 60_000;
const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const SPOT = '-12500,-53100,512'; // inside -2,-7 (s109)
const TARGET_FPS = 10;
const COUNTERS = ['omwmp_refused_total', 'omwmp_moves_refused_total', 'omwmp_implausible_moves_total',
  'omwmp_cell_change_refused_total', 'omwmp_far_travel_refused_total'];

const netObjs = async (c) => JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'));
const probeAll = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
const fpsOf = (c) => c.evalAsync('new Promise(function(r){var n=0,t0=performance.now();function f(){n++; if(performance.now()-t0<3000) requestAnimationFrame(f); else r(n/((performance.now()-t0)/1000));} requestAnimationFrame(f);})');
const counters = async (ctx) => Object.fromEntries(await Promise.all(COUNTERS.map(async (n) => [n, (await metric(ctx, n)) ?? 0])));
const movedCounters = (a, b) => COUNTERS.filter((n) => b[n] > a[n]).map((n) => `${n} ${a[n]} -> ${b[n]}`);

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-7');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('bot-a', '', BOOT), ctx.launchClient('bot-slow', '', BOOT)]);
  await a.cmd('snapto:' + SPOT);
  await b.cmd('snapto:-12300,-53100,512');
  if ((await metric(ctx, 'omwmp_refused_total')) === null && (await metric(ctx, 'omwmp_moves_refused_total')) === null) {
    ctx.log('note: /metrics has none of the refusal counters yet (none fired, or the server predates them)');
  }

  // B down to about 10 fps: raise the throttle until the page's own frame rate gets there.
  let rate = 1, fps = await fpsOf(b);
  for (const r of [4, 6, 8, 12, 16, 20]) {
    if (fps <= TARGET_FPS * 1.3) break;
    rate = r;
    await b.cdp('Emulation.setCPUThrottlingRate', { rate });
    await ctx.sleep(2_000);
    fps = await fpsOf(b);
  }
  ctx.log(`B throttled ${rate}x: ${fps.toFixed(1)} fps (A ${(await fpsOf(a)).toFixed(1)} fps)`);
  assert.ok(fps <= TARGET_FPS * 1.5, `B could not be slowed to about ${TARGET_FPS} fps (${fps.toFixed(1)} at ${rate}x): the scenario would not test a slow client`);

  await a.waitFor('Object.keys(JSON.parse(window.omw.state.netObjects||"{}")).length > 0', 120_000, 'A built a named creature');
  await b.waitFor('Object.keys(JSON.parse(window.omw.state.netObjects||"{}")).length > 0', 180_000, 'B built a named creature');
  let marks = [], pa = {}, pb = {};
  for (const until = Date.now() + 120_000; ; await ctx.sleep(2_000)) {
    [pa, pb] = [await probeAll(a), await probeAll(b)];
    marks = netBodiesInBoth(await netObjs(a), await netObjs(b), pa, pb, await poseOf(b));
    if (marks.length || Date.now() > until) break;
  }
  assert.ok(marks.length, `no creature both clients agree on as one body: A ${JSON.stringify(Object.keys(pa))}, B ${JSON.stringify(Object.keys(pb))}`);
  const { rec: victim, id: netId, key } = marks[0];
  ctx.log(`the mark: the peer's "${victim}" (net ${netId})`);
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', STEP * 2, `${c.name} puppeted the cell actors`);

  const deadExpr = bodyDeadExpr(victim, key);
  const hpOnA = async () => { const r = bodyRow((await probeAll(a))[victim], key); return r && typeof r.hp === 'number' ? r.hp : null; };
  const targetOn = (c) => async () => { const [pr, tap] = [await probeAll(c), await actorTapOf(c)]; return bodyTarget(pr, tap.last, victim, key, { now: tap.now }); };
  const dead = async () => (await a.eval(deadExpr)) === true || (await b.eval(deadExpr)) === true;
  const fwd0 = await Promise.all([a, b].map((c) => c.eval('String(window.omw.state.hitFwdCount||0)')));
  const c0 = await counters(ctx);

  // 1. B alone, at 10 fps: its blows must move the creature's health (as A sees it).
  for (const c of [a, b]) { await focus(c); await armMelee(c); }
  const hp0 = await hpOnA();
  let hpB = hp0;
  const rb1 = await swingUntil(ctx, b, targetOn(b), async () => {
    hpB = await hpOnA();
    return (await dead()) || (hp0 !== null && hpB !== null && hpB < hp0);
  }, { budgetMs: 240_000 });
  ctx.log(`B alone: ${rb1.swings} swing(s), ${rb1.snaps} snap(s); hp on A's screen ${hp0} -> ${hpB}`);
  assert.ok(rb1.swings > 0, 'the slow client never swung: the creature was never in its reach');
  assert.ok(await dead() || (hp0 !== null && hpB !== null && hpB < hp0),
    `the slow client's ${rb1.swings} real swings never hurt the ${victim} (hp ${hp0} -> ${hpB}): a 10 fps player's blows do not register`);

  // 2. Both, until it dies.
  const [ra, rb] = await Promise.all([a, b].map((c) => swingUntil(ctx, c, targetOn(c), dead, { budgetMs: 300_000 })));
  ctx.log(`together: A ${ra.swings} swing(s) (${ra.snaps} snap(s)), B ${rb.swings} (${rb.snaps})`);
  assert.ok(await dead(), `the ${victim} never died from the two friends' swings`);
  await a.waitFor(deadExpr, STEP, 'A sees it dead');
  await b.waitFor(deadExpr, STEP * 2, 'B sees it dead');
  const fwd1 = await Promise.all([a, b].map((c) => c.eval('String(window.omw.state.hitFwdCount||0)')));
  assert.deepEqual(fwd1, fwd0, `a real swing was forwarded by a client (${fwd0} -> ${fwd1}): the blow would land twice`);

  // 3. Nobody refused by the movement checks.
  await ctx.sleep(3_000);
  const moved = movedCounters(c0, await counters(ctx));
  const snaps = rb1.snaps + ra.snaps + rb.snaps;
  if (snaps > 0) ctx.log(`counters (reported only: ${snaps} test snap(s) in the fight): ${moved.length ? moved.join('; ') : 'none moved'}`);
  else assert.deepEqual(moved, [], `an honest friend was refused during the fight (B at ${fps.toFixed(1)} fps): ${moved.join('; ')}`);
  await b.cdp('Emulation.setCPUThrottlingRate', { rate: 1 });
  ctx.log(`PASS: at ${fps.toFixed(1)} fps B's blows registered, the ${victim} died once for both, and no movement check refused either friend`);
}
