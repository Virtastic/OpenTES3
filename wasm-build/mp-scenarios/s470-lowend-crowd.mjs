// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s470 (OT3-442): CLIENT FRAME RATE VS VISIBLE AVATARS ON A SLOW MACHINE. One real browser client
// with its CPU throttled (CDP Emulation.setCPUThrottlingRate, MEASURE_THROTTLE x slower, default
// 4 = a low-end laptop next to the workstation the 0.086 ms per avatar was measured on) stands in
// one retail cell while protocol bots (bots/soak.ts --attach --ramp) fill it step by step. Every
// 3 s the client's frame rate (requestAnimationFrame over 2 s) is filed under the number of
// player puppets it is drawing. Result: wasm-build/harness-out/measure-lowend.json
//   bins[]            { avatars, samples, fpsP5, fpsMedian }  per distinct puppet count
//   recommended       the largest avatar count whose bins (this one and every smaller one that was
//                     sampled) hold fpsP5 >= MEASURE_MIN_FPS (default 30): the measured
//                     maxVisiblePlayers, rounded down to a multiple of 5
//   pass              recommended >= 40 (the auditor's beta figure; MEASURE_WANT_VISIBLE)
// maxVisiblePlayers is lifted to 0 (unlimited) in this scenario's server so the cap does not hide
// the cost. LIMIT: the throttle slows the CPU only. The frame cost of the GPU (an integrated one)
// is whatever this box's GL is: run with SMOKE_GL=angle-gpu on a box with a GPU to include it,
// and on the real low-end laptop (the same command, MEASURE_THROTTLE=1) for the number to
// publish. Under SwiftShader the figure is a floor, not a laptop.
//
//   MEASURE_ON=1 [MEASURE_THROTTLE=4] [MEASURE_STEPS=10,20,40,60] [MEASURE_STEP_MIN=2] \
//     SCENARIOS="s470" bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measuring, num, quantile, writeResult } from './_measure.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const NPX = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const STEPS = (process.env.MEASURE_STEPS ?? '10,20,40,60').split(',').map(Number).filter((n) => n > 0);
const STEP_MIN = num('MEASURE_STEP_MIN', 2);
const THROTTLE = num('MEASURE_THROTTLE', 4);
const MIN_FPS = num('MEASURE_MIN_FPS', 30);
const WANT = num('MEASURE_WANT_VISIBLE', 40);
const BOOT = { retail: true, joinTimeoutMs: 420_000 };

export const timeoutMs = 3_600_000;
export const diagnostic = false;
export const serverRules = `\n[server]\nmaxPlayers = ${Math.max(...STEPS, 10) * 2 + 16}\n`
  + `\n[content]\nenforce = "off"\n`
  + `\n[limits]\nmaxConnsPerIp = ${Math.max(...STEPS, 10) * 4 + 16}\nloginPerMinPerIp = 100000\nmaxVisiblePlayers = 0\n`;

const fpsOf = (c) => c.evalAsync('new Promise(function(r){var n=0,t0=performance.now();function f(){n++; if(performance.now()-t0<2000) requestAnimationFrame(f); else r(n/((performance.now()-t0)/1000));} requestAnimationFrame(f);})');
const puppetCount = async (c) => Object.keys(JSON.parse(await c.eval('window.omw.state.puppets||"{}"'))).length;

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1; docs/MEASUREMENTS.md)'); return; }
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent'); return; }

  const c = await ctx.launchClient('lowend', '', BOOT);
  await c.waitFor('Number(window.omw.state.actorCount||0) > 0', 120_000, 'the client sees the cell');
  const census = JSON.parse(await c.eval('window.omw.state.actorCensus||"[]"'));
  const me = census.find((e) => e.startsWith('player@'));
  assert.ok(me, 'the client has no cell key');
  const cellKey = me.slice('player@'.length);
  await c.cdp('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  ctx.log(`client in ${cellKey}, CPU throttled ${THROTTLE}x, bots ${STEPS.join(',')} x ${STEP_MIN} min`);

  const soak = spawn(NPX, ['tsx', 'bots/soak.ts', '--attach', String(ctx.serverPort), '--onecell', '--cellkey', cellKey,
    '--layout', 'cluster', '--ramp', '--steps', STEPS.join(','), '--step-minutes', String(STEP_MIN), '--prefix', 'lowend_'],
    { cwd: join(ROOT, 'server'), stdio: ['ignore', 'pipe', 'pipe'] });
  const out = [];
  soak.stdout.on('data', (d) => out.push(String(d)));
  soak.stderr.on('data', (d) => out.push(String(d)));
  let done = false;
  const exit = new Promise((r) => soak.on('exit', (code) => { done = true; r(code); }));

  const byCount = new Map();
  const timeline = [];
  const t0 = Date.now();
  try {
    while (!done) {
      const [fps, n] = [await fpsOf(c), await puppetCount(c)];
      timeline.push({ t: Math.round((Date.now() - t0) / 1000), avatars: n, fps: Number(fps.toFixed(2)) });
      (byCount.get(n) ?? byCount.set(n, []).get(n)).push(fps);
      await ctx.sleep(1000);
    }
  } finally {
    if (!done) soak.kill('SIGTERM');
  }
  const code = await exit;
  ctx.log(`bots exited ${code}`);

  const bins = [...byCount.entries()].sort((a, b) => a[0] - b[0])
    .map(([avatars, xs]) => ({ avatars, samples: xs.length, fpsP5: quantile(xs, 0.05), fpsMedian: quantile(xs, 0.5) }));
  let recommended = 0;
  for (const b of bins) {
    if (b.samples < 3) continue; // a count seen for a moment while the fleet joined
    if (b.fpsP5 >= MIN_FPS) recommended = b.avatars; else break;
  }
  recommended = Math.floor(recommended / 5) * 5;
  const pass = recommended >= WANT;
  const result = { measure: 'lowend-frame-rate', ticket: 'OT3-442', throttle: THROTTLE, minFps: MIN_FPS, want: WANT, cellKey, bins, recommended,
    pass, gl: process.env.SMOKE_GL ?? 'default', timeline };
  const file = writeResult('measure-lowend', result);
  ctx.log(`bins: ${bins.map((b) => `${b.avatars}av p5 ${b.fpsP5.toFixed(1)} fps`).join(' | ')}`);
  ctx.log(`RESULT: maxVisiblePlayers = ${recommended} at >= ${MIN_FPS} fps p5, throttle ${THROTTLE}x (want >= ${WANT}): ${pass ? 'PASS' : 'FAIL'} -> ${file}`);
  assert.ok(bins.length > 1, 'the client never saw avatars appear: the bots did not reach the cell');
  assert.ok(pass, `only ${recommended} visible avatars hold ${MIN_FPS} fps (p5) at ${THROTTLE}x throttle; want ${WANT}`);
}
