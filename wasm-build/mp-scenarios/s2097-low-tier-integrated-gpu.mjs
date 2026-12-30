// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2097 (OT3-2289): THE LOW TIER AT 1080p ON A LAPTOP WITH AN INTEGRATED GPU HOLDS 30 FPS. One retail client on
// WebGPU, &tier=low, 1920x1080, in Seyda Neen, Balmora, Vivec (s989's fixed views, noon, Clear) and Arrille's
// Tradehouse. At every view SAMPLE_S of displayed frames standing still, then as long turning once round on the
// spot (standing still most draws are kept, OT3-1029; a turn brings in what was not in view). FAILS when at any of
// them the median frame is over 1000/30 ms or p95 is 50 ms or more, or the engine is not drawing.
//
// As it is played, unlike s989: the view distance is free (scripts/mp/viewdistctl.lua lowers it on slow frames; what
// it chose is in every line), and one renderer is judged against a limit, not two against each other. Chrome's frame
// cap is off (MEASURE_UNCAPPED=0 keeps it): under a 60 Hz cap a 34 ms frame counts as 50.
//
// WHERE IT MEANS SOMETHING: only on an integrated GPU (window.__omwTier.gpu 'igpu': Intel UHD / Iris / Xe, an AMD
// APU). On another GPU the CPU does the same work, so a failure there is one, but a pass proves the CPU half only,
// and the last line says so. The harness machine is that case (Arc A750, a Threadripper 1950X without a GPU).
// Per view one line: p50 p95 (still and turning), bound= (the GPU's time against the main thread's, null where the
// browser has no timestamp queries), draws, the share kept and why the rest were not (OT3-2277), view distance.
//
//   MEASURE_ON=1 HARNESS_RENDERER=webgpu HARNESS_LANES=1 HARNESS_RETRY=0 [HARNESS_DRI_NODE=/dev/dri/renderD129] \
//     SCENARIOS=s2097 ... bash ci/jenkins/run-harness.sh        (on a laptop: plugged in, nothing else running)
// The price of one look or saving (OT3-2489): the same run with and without it, on the laptop. MEASURE_AB_QUERY adds
// page switches (?watercut=1 ?rainlite=1 ?shore=1 ?foam=1 ?volfog=1 ?stars=1 ?moonlight=1), as in s989, and
// MEASURE_LOW_WEATHER=rain asks for rain, when a water pixel costs three times as much:
//   MEASURE_AB_QUERY='rainlite=1' MEASURE_LOW_WEATHER=rain
// MEASURE_LOW_PITCH=60 looks down at the ground in every outdoor view (degrees below the horizon), where the fine grain
// (OT3-2213) costs the most: once with MEASURE_AB_QUERY='grain=1' and once with 'grain=0'.
// WRITTEN, NOT RUN (2026-12-22): the verdict and the names it reads are checked by server/test/lowtierscenario.test.ts.
import assert from 'node:assert/strict';
import { acceptSkip, bootClient, errMsg } from './_abrun.mjs';
import { forceWeather, pinHour, poseNow, reachPose, settleScene, setupCamera, snapToSpot, viewDistNow } from './_fixedpose.mjs';
import { measuring, num, writeResult } from './_measure.mjs';
import { SERVER_RULES, WEATHER, faceCommand } from '../look-ab.mjs';
import { AB_HOUR, abPlan, deadClient, frameSummary } from '../renderer-ab.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 90 * 60_000;
export const serverRules = SERVER_RULES;
export const windowSize = '1920,1080';

export const P50_MAX = 1000 / 30, P95_LIMIT = 50;
const SAMPLE_S = num('MEASURE_SAMPLE_S', 10), WEATHER_S = num('MEASURE_AB_WEATHER_S', 90);
const TURN_STEPS = 24;
/** What the run adds to the page's address, and the weather it asks for. */
export function lowRun(env = process.env) {
  const q = (env.MEASURE_AB_QUERY ?? '').trim().replace(/^[?&]+/, ''), weather = env.MEASURE_LOW_WEATHER || 'clear';
  if (!(weather in WEATHER)) throw new Error(`MEASURE_LOW_WEATHER=${weather}: one of ${Object.keys(WEATHER).join(', ')}`);
  const pitch = env.MEASURE_LOW_PITCH ? Number(env.MEASURE_LOW_PITCH) : null;
  if (pitch !== null && !(pitch >= -80 && pitch <= 80)) throw new Error(`MEASURE_LOW_PITCH=${env.MEASURE_LOW_PITCH}: -80 to 80 degrees`);
  return { query: `&tier=low${q ? `&${q}` : ''}`, weather, pitch };
}

/** The three towns with s989's views, then the interior, viewed from where its door puts the character. */
export const PLACES = [...abPlan(['Seyda Neen', 'Balmora', 'Vivec']),
  { scene: "Seyda Neen, Arrille's Tradehouse", ref: 'arrille', regions: [], views: [{ name: 'inside', spot: 'door' }] }];

/** What a frame waits for: the GPU's time against the main thread's whole engine frame, both ms. */
export function boundBy(gpuMs, mainMs) {
  if (typeof gpuMs !== 'number' || !(mainMs > 0)) return 'unknown';
  return gpuMs > mainMs ? 'gpu' : 'cpu';
}

/** views: [{ name, frame: frameSummary, dead?, error? }]; gpu: window.__omwTier.gpu. Pure. */
export function lowTierVerdict(views, gpu) {
  const failures = views.length ? [] : ['no view was measured'];
  for (const v of views) {
    if (v.error || v.dead || !(v.frame?.frames > 0) || v.frame.p50 === null) { failures.push(`${v.name}: ${v.error || v.dead || 'no frames'}`); continue; }
    if (v.frame.p50 > P50_MAX) failures.push(`${v.name}: median ${v.frame.p50} ms, over ${P50_MAX.toFixed(1)}`);
    if (v.frame.p95 >= P95_LIMIT) failures.push(`${v.name}: p95 ${v.frame.p95} ms, not under ${P95_LIMIT}`);
  }
  const settles = gpu === 'igpu', pass = !failures.length;
  return { pass, settles, failures, line: `${pass ? 'PASS' : 'FAIL'} on ${gpu || 'an unknown GPU'}${settles ? '' : pass
    ? ': the CPU half only, an integrated GPU still has to run this' : ': not an integrated GPU'}` };
}

const FRAMES = (ms) => `new Promise(function(r){var d=[],last=null,end=performance.now()+${ms},M=window.Module,
  g=M&&M._omw_webgpu_frames?function(){return Number(M._omw_webgpu_frames());}:null,f0=g?g():0;
  requestAnimationFrame(function f(t){if(last!==null)d.push(t-last);last=t;if(t<end)requestAnimationFrame(f);else r(JSON.stringify({d:d,presented:g?g()-f0:null}));});})`;

async function sample(ctx, c, name, { turnFrom = null } = {}) {
  const got = c.evalAsync(FRAMES(SAMPLE_S * 1000));
  if (turnFrom) {
    for (let i = 1; i <= TURN_STEPS; i++) {
      await c.cmd(faceCommand(turnFrom, turnFrom.yaw + (i * 360) / TURN_STEPS, turnFrom.down));
      await ctx.sleep((SAMPLE_S * 1000) / TURN_STEPS);
    }
  }
  const { d, presented } = JSON.parse(await got), frame = frameSummary(d);
  const mainMs = Number(await c.eval('window.__frameMs || 0')) || 0; // the page's mean of the last second
  const perf = JSON.parse(String(await c.eval('JSON.stringify(globalThis.__omwWgpuPerf||null)')) || 'null');
  const vd = await viewDistNow(c), dead = deadClient({ frame, presented });
  const kept = perf?.leaves > 0 ? Math.round((100 * perf.keptDraws) / perf.leaves) : null;
  ctx.log(`S2097 ${name.replace(/ /g, '_')} p50=${frame.p50} p95=${frame.p95} max=${frame.max} bound=${boundBy(perf?.gpuMs, mainMs)} mainMs=${mainMs} gpuMs=${perf?.gpuMs ?? null} `
    + `draws=${Math.round(perf?.draws ?? 0)} kept=${kept}% vd=${vd.raw} res=${await c.eval('window.__omwDynRes ? window.__omwDynRes.scale : 1')}${perf?.graphNodes > 0 ? ` graphMade=${perf.graphMade}/${perf.graphNodes}` : ''}${perf ? ` held=${Math.round(perf.keptHeld ?? 0)} refused=${Math.round(perf.keepScene ?? 0)}` : ''}${perf?.unkept ? `; not kept a frame: ${perf.unkept}` : ''}${dead ? ` DEAD: ${dead}` : ''}`);
  return { name, frame, dead, perf, mainMs, viewDist: vd.vd, bound: boundBy(perf?.gpuMs, mainMs) };
}

async function place(ctx, sc, n, seen, { query, weather, pitch }) {
  const views = [];
  let c = null;
  try {
    c = await bootClient(ctx, 'webgpu', `low-${n}`, query, { startCell: sc.scene,
      chromeArgs: process.env.MEASURE_UNCAPPED === '0' ? [] : ['--disable-gpu-vsync', '--disable-frame-rate-limit'] });
    seen.tier = JSON.parse(String(await c.eval('JSON.stringify(window.__omwTier||null)')) || 'null');
    ctx.log(`${sc.scene}: ${JSON.stringify(seen.tier)}, canvas ${await c.eval('document.getElementById("canvas").width+"x"+document.getElementById("canvas").height')}`);
    assert.equal(seen.tier?.tier, 'low', 'the page runs the low tier');
    if (sc.regions.length) {
      const clock = await pinHour(ctx, c, AB_HOUR);
      assert.ok(!clock.problem, clock.problem);
      await snapToSpot(ctx, c, sc.views[0]);
      const filed = await forceWeather(ctx, c, sc.regions, WEATHER[weather], sc.ref);
      assert.deepEqual(sc.regions.filter((r) => !filed.includes(r)), [], `${weather} in every region`);
      await ctx.sleep(WEATHER_S * 1000);
    }
    await setupCamera(ctx, c, sc.ref);
    let spot = null;
    for (const v of sc.views.map((x) => (pitch !== null && Number.isFinite(x.x) ? { ...x, pitch } : x))) {
      const name = `${sc.scene}/${v.name}`;
      try {
        if (Number.isFinite(v.x)) await reachPose(ctx, c, v, { snap: v.spot !== spot, rec: sc.ref });
        const first = v.spot !== spot;
        spot = v.spot;
        await settleScene(ctx, c, { minS: first ? 15 : 6, quietS: 4, capS: 60 });
        views.push(await sample(ctx, c, name));
        const at = await poseNow(c);
        if (first) views.push(await sample(ctx, c, `${name}, turning`, { turnFrom: { ...at, yaw: v.yaw ?? 0, down: pitch ?? 3 } }));
      } catch (e) {
        views.push({ name, error: errMsg(e) });
        ctx.log(`${name}: ERROR ${errMsg(e)}`);
      }
    }
  } catch (e) {
    views.push({ name: sc.scene, error: errMsg(e) });
    ctx.log(`${sc.scene}: ERROR ${errMsg(e)}`);
  } finally { await c?.close?.(); }
  return views;
}

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1; docs/MEASUREMENTS.md)'); return; }
  const skip = acceptSkip(ctx);
  if (skip) { ctx.log(`SKIP: ${skip}`); return; }
  const views = [], seen = { tier: null }, how = lowRun();
  ctx.log(`the page: ${how.query}, weather: ${how.weather}`);
  for (const [i, sc] of PLACES.entries()) views.push(...await place(ctx, sc, i, seen, how));
  const verdict = lowTierVerdict(views, seen.tier?.gpu);
  const file = writeResult('measure-low-tier-1080p', { measure: 'low-tier-1080p', ticket: 'OT3-2289', tier: seen.tier, window: windowSize, ...how, views, ...verdict });
  ctx.log(`RESULT: ${verdict.line} -> ${file}${verdict.failures.length ? `: ${verdict.failures.join('; ')}` : ''}`);
  assert.ok(verdict.pass, verdict.failures.join('; '));
}
