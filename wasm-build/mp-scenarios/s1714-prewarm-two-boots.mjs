// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1714 (OT3-1792, hotfix 15 WebGPU proof, docs/graphics-overhaul/hotfix15-webgpu-proof.md section 3):
// THE LOADING-SCREEN PIPELINE PREWARM, TWO BOOTS OF ONE PROFILE. Every WebGPU pipeline made is
// recorded in localStorage ('omw.wgpu.prewarm/2-<WGSL content hash>', saved at most every 2 s); the next
// boot decodes the list and creates those pipelines with createRenderPipelineAsync from the first
// scene frame, so the first visible frames find their pipelines instead of deferring draws (OT3-1789 pop-in).
// Finding 1669: the engine's loading screen does not hold for them at the start (the device arrives after the first
// load); the page's screen waits for a whole picture instead, at most 3 s.
//
// One retail client on WebGPU, Seyda Neen; the same tab throughout (one profile: localStorage kept).
//   Boot 1 (cold, empty storage): omw_wgpu_prewarm(0) phase 0 (idle, nothing recorded) once Joined.
//     It looks around the start (four headings, 4 s each, the s992 street area) so pipelines are
//     made, reads pipelines_async(*) at Joined+10 s, then waits 5 s for the list to be saved.
//   Boot 2 (location.reload): phase 2 (ready) within 30 s of Joined (at Joined 3, timed out, is a NOTE: the
//     screen stops waiting after 3 s and the rest lands behind the game); prewarm(1) total > 0, (3) done ==
//     total, (4) failed = 0. 10 s later its pipelines_async(2) deferred draws are below those of a reload
//     WITHOUT the prewarm (the ?wgprewarm=0 leg, the fair base: same caches, same spot), when that reload
//     deferred MIN_DEFERRED or more, and its reload-to-Joined time is not more than HOLD_SLACK_MS over it.
//   Leg 3 (?wgprewarm=0, a reload of the same tab): phase 0, nothing prewarmed. It also re-records the
//     list (its own pipelines), so boot 2 prewarms what that boot made.
// So the order is: launch (boot 1) -> reload with ?wgprewarm=0 (leg 3 of the spec, also the timing
// base) -> reload without it (boot 2, the prewarm).
// Needs a WebGPU run: otherwise SKIP with a NOTE.
//   HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS=s1714 ... bash ci/jenkins/run-harness.sh
// WRITTEN, NOT RUN (2026-12-13).
import assert from 'node:assert/strict';
import { RETAIL, asyncPipes, decision, prewarm, reloadJoined, webgpuRun } from './_wgproof.mjs';

export const bootTimeoutMs = 420_000;
export const windowSize = '1280,720';
/** The hold itself is 3 s at most (kPrewarmHoldMs); the rest is what two joins of one build differ by. */
export const HOLD_SLACK_MS = 10_000;
/** Fewer deferred draws than this in the unprewarmed reload are too few to compare. */
export const MIN_DEFERRED = 20;
const HEADINGS = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const poseOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.pose||"null"')) || 'null');

async function lookAround(ctx, c) {
  const p = await poseOf(c);
  if (!p) return;
  for (const [dx, dy] of HEADINGS) {
    await c.eval(`window.omw.send('face:${Math.round(p.x + dx * 2000)},${Math.round(p.y + dy * 2000)},${Math.round(p.z + 100)}'); 1`);
    await ctx.sleep(4_000);
  }
}

/** The prewarm's phase once this boot draws: its list is read with the first recorded frame, and the join does not wait
 *  for the device, so a phase 0 read before that says nothing. */
export async function prewarmDrawing(c, what) {
  await c.waitFor('Module._omw_wgpu_last_draws() > 0', 60_000, `${what}: the scene is drawn on WebGPU`);
  return prewarm(c);
}

export default async function run(ctx) {
  if (!webgpuRun()) {
    ctx.log('NOTE: s1714 needs a WebGPU run (HARNESS_RENDERER=webgpu); not run');
    ctx.log('SKIP: not a WebGPU run');
    return;
  }
  const c = await ctx.launchClient('prewarm', '&wgshipped=0', { // this browser's own list only (the shipped one: finding 830)
     ...RETAIL, renderer: 'webgpu' });
  const d = await decision(c);
  assert.equal(d && d.chosen, 'webgpu', `the client did not boot on WebGPU (${JSON.stringify(d)})`);
  await c.dismissTour?.();

  // ---- Boot 1: cold.
  const w1 = await prewarmDrawing(c, 'boot 1');
  ctx.log(`boot 1 prewarm ${JSON.stringify(w1)}`);
  assert.notEqual(w1.phase, -1, 'no Module._omw_wgpu_prewarm: an engine without OT3-1792, rebake');
  assert.equal(w1.phase, 0, `boot 1 (empty storage) prewarm phase ${w1.phase}, expected 0 (idle)`);
  assert.equal(w1.total, 0, `boot 1 prewarmed ${w1.total} keys from an empty storage`);
  await ctx.sleep(10_000);
  const a1 = await asyncPipes(c);
  ctx.log(`boot 1 at Joined+10 s: pipelines_async ${JSON.stringify(a1)}`);
  await lookAround(ctx, c);
  await ctx.sleep(5_000); // prewarmSave: dirty list flushed at most every 2 s
  const rec = Number(await c.eval('(function(){ var n = 0; for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k && k.indexOf("omw.wgpu.prewarm/") === 0) n += (localStorage.getItem(k) || "").split("\\n").filter(function(l){ return l.indexOf("\\t") > 0; }).length; } return n; })()'));
  ctx.log(`boot 1 recorded ${rec} pipeline line(s) in localStorage`);
  assert.ok(rec > 0, 'boot 1 recorded no pipeline in localStorage (omw.wgpu.prewarm/)');

  // ---- Leg 3 (and the timing base): a reload with ?wgprewarm=0 -> phase 0.
  const ms0 = await reloadJoined(ctx, c, { search: { wgprewarm: 0 }, what: 'rejoined with ?wgprewarm=0' });
  const w0 = await prewarmDrawing(c, '?wgprewarm=0');
  ctx.log(`?wgprewarm=0: Joined in ${ms0} ms, prewarm ${JSON.stringify(w0)}`);
  assert.equal(w0.phase, 0, `?wgprewarm=0: phase ${w0.phase}, expected 0 (the switch did not hold it off)`);
  assert.equal(w0.total, 0, `?wgprewarm=0: ${w0.total} keys prewarmed`);
  await ctx.sleep(10_000);
  const a0 = await asyncPipes(c);
  ctx.log(`?wgprewarm=0 at Joined+10 s: pipelines_async ${JSON.stringify(a0)}`);

  // ---- Boot 2: the prewarm.
  const ms2 = await reloadJoined(ctx, c, { search: { wgprewarm: null }, what: 'rejoined for boot 2 (prewarm on)' });
  let w2 = await prewarmDrawing(c, 'boot 2');
  ctx.log(`boot 2: Joined in ${ms2} ms, prewarm ${JSON.stringify(w2)}`);
  if (w2.phase === 3) ctx.log(`NOTE: the loading screen stopped waiting for the prewarm (3 s) with ${w2.done}/${w2.total} done; the rest lands behind the game`);
  for (let i = 0; i < 30 && (w2.phase === 1 || w2.phase === 3); i++) { await ctx.sleep(1_000); w2 = await prewarm(c); }
  assert.equal(w2.phase, 2, `boot 2 prewarm phase ${w2.phase}, expected 2 (ready) within 30 s of Joined`);
  assert.ok(w2.total > 0, 'boot 2 prewarmed nothing although boot 1 recorded pipelines');
  assert.equal(w2.done, w2.total, `boot 2 prewarm done ${w2.done} of ${w2.total}`);
  assert.equal(w2.failed, 0, `boot 2 prewarm: ${w2.failed} creation(s) failed`);
  await ctx.sleep(10_000);
  const a2 = await asyncPipes(c);
  ctx.log(`boot 2 at Joined+10 s: pipelines_async ${JSON.stringify(a2)}`);
  assert.equal(a2.failed, 0, `boot 2: ${a2.failed} async pipeline creation(s) failed`);
  const base = Math.max(a0.deferred, 0);
  if (base >= MIN_DEFERRED) assert.ok(a2.deferred < base, `boot 2 deferred ${a2.deferred} draws in its first 10 s, not fewer than the unprewarmed reload's ${base}`);
  else ctx.log(`NOTE: the unprewarmed reload deferred only ${a0.deferred} draw(s); the deferred-draw comparison is not judged`);
  assert.ok(ms2 <= ms0 + HOLD_SLACK_MS, `boot 2 took ${ms2} ms to Joined, more than ${HOLD_SLACK_MS} ms over the unprewarmed reload's ${ms0} ms`);
  ctx.log(`PASS: OT3-1792 (boot 1 idle; boot 2 ready ${w2.done}/${w2.total}, deferred draws ${a2.deferred} vs ${a0.deferred} unprewarmed, Joined ${ms2} vs ${ms0} ms; ?wgprewarm=0 idle)`);
  c.close();
}
