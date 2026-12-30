// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2093 (findings 826, 827): NO FREEZE WHILE A NEW THING IS PREPARED. One retail player on WebGPU with nothing
// prepared (&wgprewarm=0, a first visit): the first seconds in the world, a run through Balmora looking about, and a
// cell border on foot (s992's: -2,-8 to -2,-7). Every displayed frame is timed (_hitch.mjs), and every WebGPU frame
// says whether it left something out (_smooth.mjs).
//
// FAILS: a frame over 1 s after the loading screen; more than 10 frames over 100 ms in a stretch (frames that waited for
// a file are listed and not judged: findings 920-923); standing still at the end of a stretch, a hole in the last 2 s; a WebGPU
// error, or not on WebGPU; the player did not get anywhere.
//
// S2093_QUERY=wgrealgl=1 compiles every shader for the hidden WebGL2 context as before finding 826: run it once beside the
// plain run to see what that cost ("first" line). S2093_QUERY=wgappear=0 makes two new pipelines a frame on the spot, as
// before finding 827: more frames over 100 ms, fewer draws left out. S2093_WORST, S2093_OVER100: other limits.
//
// S2093_LIST=1 (finding 830): the same with the list the release ships (play/gpu-pipelines.txt) in place of &wgprewarm=0,
// which is what a player's first visit is. Run both: the frames over 100 ms and the draws left out are what the list saves.
// It fails when the page had no list for these settings.
//
// S2093_WHY=1 (OT3-3548): every long frame says what it waited for: a file, the engine, the browser's collector, anything else that held the
// page, the browser's graphics process or the card (wasm-build/long-frames.mjs). The same in Chrome and in Firefox (HARNESS_BROWSER=firefox).
//
// The harness runs in a container: HARNESS_DOCKER_ARGS='-e S2093_QUERY=...' sets it there.
// Run: HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS=s2093 ... bash ci/jenkins/run-harness.sh (a TEST_HOOKS engine).
// WRITTEN, NOT RUN (2026-12-22).
import assert from 'node:assert/strict';
import { RETAIL, LOADING_CLEAR, asyncPipes, decision, gpuErrors, prewarm, webgpuRun } from './_wgproof.mjs';
import { cellOf, poseOf, snapTo } from './_dayone.mjs';
import { PLACES } from '../webgpu-walk.mjs';
import { RECORD, line, smoothProblems, take } from './_smooth.mjs';
import { TAKE_WHY, WHY, gcLog, whyLines } from '../long-frames.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
const num = (k, d) => (Number(process.env[k]) > 0 ? Number(process.env[k]) : d);
const LIMITS = { worstMs: num('S2093_WORST', 1000), over100: num('S2093_OVER100', 10) };
const LIST = process.env.S2093_LIST === '1', ASK_WHY = process.env.S2093_WHY === '1';
const GC = `/tmp/omw-gc-${process.pid}.log`;
const Q = (process.env.S2093_QUERY ?? '').trim().replace(/^[?&]+/, '');

async function look(ctx, c) {
  const p = await poseOf(c);
  assert.ok(p, 'no pose');
  for (const [dx, dy] of [[0, 1], [1, 0], [0, -1], [-1, 0]]) {
    await c.cmd(`face:${Math.round(p.x + dx * 2000)},${Math.round(p.y + dy * 2000)},${Math.round(p.z + 100)}`);
    await ctx.sleep(1_500);
  }
}

export default async function run(ctx) {
  if (!webgpuRun()) { ctx.log('SKIP: not a WebGPU run (HARNESS_RENDERER=webgpu)'); return; }
  if (ASK_WHY) Object.assign(process.env, { JS_GC_PROFILE: '20', JS_GC_PROFILE_FILE: GC }); // read by Firefox alone
  const c = await ctx.launchClient('smooth', `${LIST ? '' : '&wgprewarm=0'}${Q ? `&${Q}` : ''}`, { ...RETAIL, renderer: 'webgpu', newDocScript: ASK_WHY ? `${RECORD}${WHY};` : RECORD });
  await c.waitFor(LOADING_CLEAR, 60_000, 'the loading screen cleared');
  const list = await prewarm(c);
  ctx.log(`prepared when the world came up ${JSON.stringify(list)}`);
  if (LIST) assert.ok(list.total > 0, 'no shipped list for these settings: record it (s2096), or the page was served without it');
  await ctx.sleep(10_000);
  const problems = [], why = async (what) => {
    if (!ASK_WHY) return;
    const t = JSON.parse(String(await c.eval(TAKE_WHY)));
    const gc = gcLog(GC, t.origin);
    for (const l of whyLines(what, t, gc)) ctx.log(l);
    if (gc && !why.raw) { why.raw = gc.raw.length > 0; for (const l of gc.raw) ctx.log(`  the browser's own words: ${l}`); } // the pattern was written from the source, not from a log
  };
  const seen = async (what, limits) => { const s = await take(c); ctx.log(line(what, s)); await why(what); problems.push(...smoothProblems(what, s, limits)); };
  await seen('first', LIMITS);
  await c.dismissTour?.();

  // Balmora, outside Caius Cosades' house: every heading is tried, a wall only ends that leg.
  await snapTo(ctx, c, PLACES.house.outside, { cell: PLACES.house.outsideCell, what: 'Balmora' });
  await ctx.sleep(12_000);
  ctx.log(line('arriving in Balmora (not judged)', await take(c)));
  await why('arriving in Balmora');
  await look(ctx, c);
  let from = await poseOf(c), far = 0;
  // Four headings, and the slanting ones while the houses have let the player go less than 1,000 units (919 on 109ab210, 24 December).
  for (const [i, [dx, dy]] of [[1, 0], [0, 1], [-1, 0], [0, -1], [0.7, 0.7], [-0.7, 0.7], [-0.7, -0.7], [0.7, -0.7]].entries()) {
    if (i > 3 && far > 1_000) break;
    const p = await poseOf(c);
    await c.cmd(`face:${Math.round(p.x + dx * 4000)},${Math.round(p.y + dy * 4000)},${Math.round(p.z)}`);
    await c.cmd('walk:0,1,6000:run');
    await ctx.sleep(6_500);
    const q = await poseOf(c);
    far += Math.hypot(q.x - p.x, q.y - p.y);
  }
  await ctx.sleep(5_000);
  await seen('Balmora', { ...LIMITS, wholeAtEndMs: 2_000 });
  if (LIST) { // every entry of the shipped list, said before anything else can end the run
    const whole = (l) => l.total > 0 && l.done === l.total;
    let l = await prewarm(c);
    for (const until = Date.now() + 90_000; !whole(l) && Date.now() < until; l = await prewarm(c)) await ctx.sleep(1_000);
    ctx.log(`THE LIST ${whole(l) && l.failed === 0 ? 'ACCEPTED' : 'NOT ACCEPTED'} ${JSON.stringify(l)}; the engine: ${c.logMatches(/\[gpu\] (prewarm|async)/).slice(-6).join(' | ') || '(nothing)'}`);
    if (!whole(l) || l.failed) problems.push(`the shipped list: ${JSON.stringify(l)}`);
  }
  assert.ok(far > 1_000, `the run through Balmora covered ${Math.round(far)} units: nothing was tested`);

  const { start, startCell, toCell, north } = PLACES.foot;
  await snapTo(ctx, c, start, { cell: startCell, what: 'the border' });
  await ctx.sleep(12_000);
  ctx.log(line('arriving at the border (not judged)', await take(c)));
  await why('arriving at the border');
  await c.cmd(`face:${north.x},${north.y},${start.z}`);
  for (let i = 0; i < 10 && (await cellOf(c)) !== toCell; i++) { await c.cmd('walk:0,1,3000:run'); await ctx.sleep(3_200); }
  assert.equal(await cellOf(c), toCell, 'the border was not crossed');
  await c.cmd('walk:0,1,3000:run');
  await ctx.sleep(8_000);
  await seen('the border', { ...LIMITS, wholeAtEndMs: 2_000 });

  ctx.log(`pipelines ${JSON.stringify(await asyncPipes(c))}, prepared ${JSON.stringify(await prewarm(c))}`);
  assert.deepEqual(gpuErrors(c), []);
  const d = await decision(c);
  assert.deepEqual([d.chosen, !!d.fellBack], ['webgpu', false], JSON.stringify(d));
  assert.deepEqual(problems, []);
  ctx.log(`PASS: no freeze and no lasting hole on a first visit${LIST ? ' with the shipped list' : ''}`);
  c.close();
}
