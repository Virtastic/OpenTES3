// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s470 (OT3-442): HOW MANY PEOPLE A SLOW COMPUTER DRAWS AT 30 FRAMES. One browser client on the low tier at 1920x1080, its
// processor slowed (CDP Emulation.setCPUThrottlingRate, MEASURE_THROTTLE, default 4), stands in the middle of Seyda Neen while
// bots (bots/soak.ts --attach --ramp --dressed) fill the cell step by step. It turns by a quarter after every sample, so at each
// number of people around it there are frames with many and with few of them in the picture. Result: harness-out/measure-lowend.json
//   bins[]        { avatars, samples, drawn, p50, p95, mainMs, gpuMs, vd }: people around the client, and the figures of its worst heading
//   cost          { fixedMs, perDrawnMs, perAvatarMs }: the main thread's ms, split over the people in the picture (NPCs count) and all around
//   recommended   the most people around at which this step and every smaller one hold a median frame of 1000 / MEASURE_MIN_FPS (30) or
//                 better in the worst heading, rounded down to 5; pass: at least MEASURE_WANT_VISIBLE (40)
// maxVisiblePlayers is 0 (no limit) here, so the server's 50 does not hide the cost.
// LIMITS: the slowing touches the main thread only, not the graphics card and not the page's workers, so on this machine the figure is the
// processor's half (bound= in the log says which half was slower). The number to publish comes from a real small laptop, MEASURE_THROTTLE=1.
// Before 2026-12-23 it ran on whatever tier the page chose, with undressed template bodies, and counted people behind the camera as drawn.
//
//   MEASURE_ON=1 [MEASURE_THROTTLE=4] [MEASURE_TIER=low|mid|high] [MEASURE_QUERY='&indoorshadow=0'] [MEASURE_STEPS=10,20,30,40,50,60] \
//     [MEASURE_STEP_MIN=2] HARNESS_RENDERER=webgpu HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS="s470" bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measuring, num, quantile, writeResult } from './_measure.mjs';
import { reachPose, setupCamera, viewDistNow } from './_fixedpose.mjs';
import { placeNamed } from '../drawup.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const NPX = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const STEPS = (process.env.MEASURE_STEPS ?? '10,20,30,40,50,60').split(',').map(Number).filter((n) => n > 0);
const STEP_MIN = num('MEASURE_STEP_MIN', 2);
const THROTTLE = num('MEASURE_THROTTLE', 4);
const MIN_FPS = num('MEASURE_MIN_FPS', 30);
const WANT = num('MEASURE_WANT_VISIBLE', 40);
const TIER = process.env.MEASURE_TIER || 'low';
// Chrome's own 60 a second is lifted: under it a frame of 17 ms counts as 33.
const BOOT = { retail: true, joinTimeoutMs: 420_000, chromeArgs: ['--disable-gpu-vsync', '--disable-frame-rate-limit'] };
export const windowSize = '1920,1080';

export const timeoutMs = 3_600_000;
export const diagnostic = false;
export const serverRules = `\n[server]\nmaxPlayers = ${Math.max(...STEPS, 10) * 2 + 16}\n`
  + `\n[content]\nenforce = "off"\n`
  + `\n[limits]\nmaxConnsPerIp = ${Math.max(...STEPS, 10) * 4 + 16}\nloginPerMinPerIp = 100000\nmaxVisiblePlayers = 0\n`;

// Two seconds of displayed frames, and the people the main view drew in them (objects.cpp's running totals).
const FRAMES = '(async function(){var A=function(){return Object.assign({},globalThis.__omwActorDraws||{})};var a=A(),f=[],last=performance.now(),end=last+2000;'
  + 'await new Promise(function(done){requestAnimationFrame(function g(){var t=performance.now();f.push(t-last);last=t;if(t<end)requestAnimationFrame(g);else done();});});'
  + 'var b=A(),n=b.frame-a.frame;return JSON.stringify({f:f.slice(1),drawn:n>0?Math.round((b.actors-a.actors)/n):null,mainMs:Number(window.__frameMs)||0,gpuMs:(globalThis.__omwWgpuPerf||{}).gpuMs});})()';

/** samples: [{ avatars, heading, drawn, p50, p95, mainMs, gpuMs, vd }] -> per number of people around, the heading with the slowest median. Pure. */
export function binsOf(samples) {
  const by = new Map();
  for (const x of samples) (by.get(x.avatars) ?? by.set(x.avatars, []).get(x.avatars)).push(x);
  return [...by].sort((a, b) => a[0] - b[0]).map(([avatars, xs]) => {
    const worst = [...new Set(xs.map((x) => x.heading))].map((h) => xs.filter((x) => x.heading === h))
      .map((g) => Object.fromEntries(['drawn', 'p50', 'p95', 'mainMs', 'gpuMs', 'vd'].map((k) => { const v = g.map((x) => x[k]).filter(Number.isFinite); return [k, v.length ? quantile(v, 0.5) : null]; })))
      .sort((a, b) => b.p50 - a.p50)[0];
    return { avatars, samples: xs.length, ...worst };
  });
}

/** The largest number of people whose bin, and every smaller sampled one, holds minFps in its worst heading, down to a multiple of 5. Pure. */
export function recommend(bins, minFps) {
  let n = 0;
  for (const b of bins) {
    if (b.samples < 4) continue; // seen for a moment while the bots joined: not every heading
    if (b.p50 <= 1000 / minFps) n = b.avatars; else break;
  }
  return Math.floor(n / 5) * 5;
}

/** Least squares: mainMs = fixed + perDrawn * drawn + perAvatar * avatars. null when the samples cannot tell the two apart. Pure. */
export function costOf(samples) {
  const xs = samples.filter((x) => x.mainMs > 0 && Number.isFinite(x.drawn)), n = xs.length;
  if (n < 10) return null;
  const mean = (k) => xs.reduce((a, x) => a + x[k], 0) / n, md = mean('drawn'), ma = mean('avatars'), mm = mean('mainMs');
  let dd = 0, aa = 0, da = 0, dm = 0, am = 0;
  for (const x of xs) { const d = x.drawn - md, a = x.avatars - ma, m = x.mainMs - mm; dd += d * d; aa += a * a; da += d * a; dm += d * m; am += a * m; }
  const det = dd * aa - da * da;
  if (!(det > 1e-6 * dd * aa)) return null;
  const perDrawnMs = (dm * aa - am * da) / det, perAvatarMs = (am * dd - dm * da) / det;
  return { fixedMs: mm - perDrawnMs * md - perAvatarMs * ma, perDrawnMs, perAvatarMs };
}
const puppetCount = async (c) => Object.keys(JSON.parse(await c.eval('window.omw.state.puppets||"{}"'))).length;

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1; docs/MEASUREMENTS.md)'); return; }
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent'); return; }

  const c = await ctx.launchClient('lowend', `&tier=${TIER}${process.env.MEASURE_QUERY ?? ''}`, BOOT);
  await c.waitFor('Number(window.omw.state.actorCount||0) > 0', 120_000, 'the client sees the cell');
  const census = JSON.parse(await c.eval('window.omw.state.actorCensus||"[]"'));
  const me = census.find((e) => e.startsWith('player@'));
  assert.ok(me, 'the client has no cell key');
  const cellKey = me.slice('player@'.length);
  assert.equal(await c.eval('(window.__omwTier||{}).tier'), TIER, 'the tier that was asked for');
  await setupCamera(ctx, c);
  const mid = placeNamed('seyda-street'); // the middle of the cell, which is the middle of the bots' disc
  await c.cdp('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  ctx.log(`client in ${cellKey}, CPU throttled ${THROTTLE}x, bots ${STEPS.join(',')} x ${STEP_MIN} min`);

  const soak = spawn(NPX, ['tsx', 'bots/soak.ts', '--attach', String(ctx.serverPort), '--onecell', '--cellkey', cellKey,
    '--layout', 'cluster', '--dressed', '--ramp', '--steps', STEPS.join(','), '--step-minutes', String(STEP_MIN), '--prefix', 'lowend_'],
    { cwd: join(ROOT, 'server'), stdio: ['ignore', 'pipe', 'pipe'] });
  const out = [];
  soak.stdout.on('data', (d) => out.push(String(d)));
  soak.stderr.on('data', (d) => out.push(String(d)));
  let done = false;
  const exit = new Promise((r) => soak.on('exit', (code) => { done = true; r(code); }));

  const samples = [];
  const t0 = Date.now();
  try {
    for (let k = 0; !done; k++) {
      const heading = (k % 4) * 90;
      await reachPose(ctx, c, { ...mid.spot, yaw: mid.yaw + heading, pitch: mid.pitch }, { snap: k === 0 });
      await ctx.sleep(700);
      const [m, avatars, vd] = [JSON.parse(await c.evalAsync(FRAMES)), await puppetCount(c), (await viewDistNow(c)).vd];
      samples.push({ t: Math.round((Date.now() - t0) / 1000), avatars, heading, drawn: m.drawn, p50: quantile(m.f, 0.5), p95: quantile(m.f, 0.95), mainMs: m.mainMs, gpuMs: m.gpuMs ?? null, vd });
    }
  } finally {
    if (!done) soak.kill('SIGTERM');
  }
  const code = await exit;
  ctx.log(`bots exited ${code}`);

  const bins = binsOf(samples), cost = costOf(samples), recommended = recommend(bins, MIN_FPS);
  const pass = recommended >= WANT;
  const result = { measure: 'lowend-frame-rate', ticket: 'OT3-442', tier: TIER, throttle: THROTTLE, minFps: MIN_FPS, want: WANT, cellKey, bins, cost, recommended,
    pass, gl: process.env.SMOKE_GL ?? 'default', timeline: samples };
  const file = writeResult('measure-lowend', result);
  const f = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '-');
  for (const b of bins) ctx.log(`S470 around=${b.avatars} drawn=${b.drawn} p50=${f(b.p50)} p95=${f(b.p95)} mainMs=${f(b.mainMs)} gpuMs=${f(b.gpuMs)} bound=${b.gpuMs > b.mainMs ? 'gpu' : 'cpu'} vd=${b.vd} n=${b.samples}`);
  if (cost) ctx.log(`S470 cost: ${f(cost.fixedMs)} ms + ${f(cost.perDrawnMs, 2)} for each person in the picture + ${f(cost.perAvatarMs, 2)} for each player around, at ${THROTTLE}x`);
  ctx.log(`RESULT: maxVisiblePlayers = ${recommended} at a median of ${MIN_FPS} fps in the worst heading, tier ${TIER}, throttle ${THROTTLE}x (want >= ${WANT}): ${pass ? 'PASS' : 'FAIL'} -> ${file}`);
  assert.ok(bins.length > 1, 'the client never saw avatars appear: the bots did not reach the cell');
  assert.ok(pass, `only ${recommended} visible avatars hold a median of ${MIN_FPS} fps at ${THROTTLE}x throttle; want ${WANT}`);
}
