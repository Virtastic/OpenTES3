// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s742 (OT3-642): HOW MUCH MEMORY DOES A TAB TAKE, AND DOES IT STOP GROWING. A measurement, not a
// gate: it SKIPS unless MEASURE_ON=1 (docs/MEASUREMENTS.md), like s470/s471. One retail client at
// a forced quality tier (MEASURE_TIER, default high: ?tier=) is read through window.__omwMem
// (play/index.html omwMemory: the wasm heap, the JS heap, the whole tab where Chrome can say, the
// player puppets drawn, a sample a minute and the last hour's trend). Two phases:
//   1. TOUR, MEASURE_TOUR_MIN minutes (default 120): runs across the exteriors from Seyda Neen in
//      long legs, turning every leg, and every MEASURE_DOOR_EVERY legs (default 3) walks through
//      the nearest load door and back out (an interior loaded and dropped). Heap sampled each minute.
//   2. CROWD: protocol bots (bots/soak.ts --attach, as s470) join the client's cell in steps
//      (MEASURE_CROWD, default 10,25,50; MEASURE_CROWD_STEP_MIN, default 3): the heap at the end of
//      each step against the puppets drawn gives MB per visible player (least squares).
// Result: wasm-build/harness-out/measure-tab-memory-<tier>.json
//   tour { minutes, startMb, endMb, peakMb, slopeLastHourMbPerHour, timeline[] }
//   crowd { steps[] {bots, puppets, heapMb}, mbPerPuppet }
//   budgetMb (the page's provisional tier budget), pass = endMb <= budget AND last hour's slope
//   <= MEASURE_SLOPE_MAX (default 50 MB/h). The numbers go into server/README.md "Browser memory".
// LIMITS: the route is a walk around the start, not the ticket's Balmora/Vivec itinerary (no
// cross-region teleport hook outside staff /tp); a worker thread's own allocations show in the
// heap size but not in __omwMem.grows. Unrun at commit time.
//
//   MEASURE_ON=1 [MEASURE_TIER=low|mid|high] [MEASURE_TOUR_MIN=120] [MEASURE_CROWD=10,25,50] \
//     SCENARIOS="s742" bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measuring, num, writeResult } from './_measure.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const NPX = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const TIER = /^(low|mid|high)$/.test(process.env.MEASURE_TIER ?? '') ? process.env.MEASURE_TIER : 'high';
const TOUR_MIN = num('MEASURE_TOUR_MIN', 120);
const DOOR_EVERY = num('MEASURE_DOOR_EVERY', 3);
const CROWD = (process.env.MEASURE_CROWD ?? '10,25,50').split(',').map(Number).filter((n) => n > 0);
const CROWD_STEP_MIN = num('MEASURE_CROWD_STEP_MIN', 3);
const SLOPE_MAX = num('MEASURE_SLOPE_MAX', 50);
const BOOT = { retail: true, joinTimeoutMs: 420_000 };

export const timeoutMs = (TOUR_MIN + CROWD.length * CROWD_STEP_MIN + 30) * 60_000;
export const serverRules = `\n[server]\nmaxPlayers = ${Math.max(...CROWD, 10) * 2 + 16}\n`
  + `\n[content]\nenforce = "off"\n`
  + `\n[limits]\nmaxConnsPerIp = ${Math.max(...CROWD, 10) * 4 + 16}\nloginPerMinPerIp = 100000\nmaxVisiblePlayers = 0\n`;

const report = async (c) => JSON.parse(await c.eval('JSON.stringify(window.__omwMem ? (window.__omwMem.sample(), window.__omwMem.report()) : null)'));

/** Least-squares slope of y over x; null with fewer than two distinct x. */
function fit(points) {
  const n = points.length;
  if (n < 2) return null;
  const sx = points.reduce((a, p) => a + p.x, 0), sy = points.reduce((a, p) => a + p.y, 0);
  const sxx = points.reduce((a, p) => a + p.x * p.x, 0), sxy = points.reduce((a, p) => a + p.x * p.y, 0);
  const d = n * sxx - sx * sx;
  return d ? (n * sxy - sx * sy) / d : null;
}

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1; docs/MEASUREMENTS.md)'); return; }
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent'); return; }

  const c = await ctx.launchClient('tabmem', `&tier=${TIER}`, BOOT);
  await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled');
  await c.waitFor('!!(window.__omwMem && window.__omwMem.heapMb > 0)', 30_000, 'the page measures the heap (window.__omwMem, OT3-642)');
  const start = await report(c);
  assert.equal(start.tier, TIER, `the client booted tier ${start.tier}, not ${TIER}`);
  ctx.log(`tier ${TIER}: start heap ${start.heapMb} MB (budget ${start.budgetMb} MB), js ${start.jsMb} MB, tab ${start.tabMb} MB`);

  // 1. The tour.
  const timeline = [];
  const t0 = Date.now();
  let leg = 0;
  const dirs = [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  let lastSample = 0;
  while (Date.now() - t0 < TOUR_MIN * 60_000) {
    const [dx, dy] = dirs[leg % dirs.length];
    await c.cmd(`walk:${dx},${dy},20000:run`);
    await ctx.sleep(20_500);
    leg++;
    if (DOOR_EVERY > 0 && leg % DOOR_EVERY === 0) {
      await c.cmd('door:enter').catch(() => {});
      await ctx.sleep(15_000);
      await c.cmd('door:enter').catch(() => {});
      await ctx.sleep(10_000);
    }
    if (Date.now() - lastSample >= 60_000) {
      lastSample = Date.now();
      const r = await report(c);
      const cell = await c.eval('String(window.omw.state.cell||"")');
      timeline.push({ min: Math.round((Date.now() - t0) / 60_000), heapMb: r.heapMb, jsMb: r.jsMb, tabMb: r.tabMb, puppets: r.puppets, cell, level: r.level });
      if (timeline.length % 10 === 0) ctx.log(`tour ${timeline.at(-1).min} min: heap ${r.heapMb} MB (peak ${r.peakMb}), ${cell}`);
    }
  }
  const afterTour = await report(c);
  const lastHour = timeline.filter((p) => p.min >= TOUR_MIN - 60);
  const slope = fit(lastHour.map((p) => ({ x: p.min / 60, y: p.heapMb })));
  const tour = { minutes: TOUR_MIN, startMb: start.heapMb, endMb: afterTour.heapMb, peakMb: afterTour.peakMb,
    slopeLastHourMbPerHour: slope === null ? null : Math.round(slope), pageSlope: afterTour.slopeLastHourMbPerHour, timeline };
  ctx.log(`tour: ${tour.startMb} -> ${tour.endMb} MB (peak ${tour.peakMb}), last hour ${tour.slopeLastHourMbPerHour} MB/h`);

  // 2. The crowd.
  const census = JSON.parse(await c.eval('window.omw.state.actorCensus||"[]"'));
  const me = census.find((e) => e.startsWith('player@'));
  const cellKey = me ? me.slice('player@'.length) : '-2,-9';
  const soak = spawn(NPX, ['tsx', 'bots/soak.ts', '--attach', String(ctx.serverPort), '--onecell', '--cellkey', cellKey,
    '--layout', 'cluster', '--ramp', '--steps', CROWD.join(','), '--step-minutes', String(CROWD_STEP_MIN), '--prefix', 'tabmem_'],
    { cwd: join(ROOT, 'server'), stdio: ['ignore', 'pipe', 'pipe'] });
  let done = false;
  const exit = new Promise((r) => soak.on('exit', (code) => { done = true; r(code); }));
  const steps = [];
  try {
    const stepMs = CROWD_STEP_MIN * 60_000;
    const c0 = Date.now();
    for (let i = 0; i < CROWD.length && !done; i++) {
      await ctx.sleep(Math.max(0, c0 + (i + 1) * stepMs - 15_000 - Date.now())); // near the end of the step: settled
      const r = await report(c);
      steps.push({ bots: CROWD[i], puppets: r.puppets, heapMb: r.heapMb });
      ctx.log(`crowd ${CROWD[i]} bots: ${r.puppets} puppets drawn, heap ${r.heapMb} MB`);
    }
  } finally {
    if (!done) soak.kill('SIGTERM');
  }
  await exit;
  const per = fit([{ x: 0, y: afterTour.heapMb }, ...steps].map((s) => (s.x !== undefined ? s : { x: s.puppets, y: s.heapMb })));
  const crowd = { cellKey, steps, mbPerPuppet: per === null ? null : Number(per.toFixed(2)) };

  const failures = [];
  if (!(tour.endMb <= start.budgetMb)) failures.push(`the tour ended at ${tour.endMb} MB, over the ${TIER} budget ${start.budgetMb} MB`);
  if (tour.slopeLastHourMbPerHour !== null && tour.slopeLastHourMbPerHour > SLOPE_MAX) failures.push(`still growing ${tour.slopeLastHourMbPerHour} MB/h in the last hour (max ${SLOPE_MAX})`);
  if (!steps.some((s) => s.puppets > 0)) failures.push('no puppet was ever drawn: the bots did not reach the cell');
  const pass = failures.length === 0;
  const file = writeResult(`measure-tab-memory-${TIER}`, { measure: 'tab-memory', ticket: 'OT3-642', tier: TIER, budgetMb: start.budgetMb,
    start, tour, crowd, final: await report(c), pass, failures, gl: process.env.SMOKE_GL ?? 'default' });
  ctx.log(`RESULT: ${pass ? 'PASS' : 'FAIL'}: tour ${tour.startMb}->${tour.endMb} MB, ${tour.slopeLastHourMbPerHour} MB/h last hour, ${crowd.mbPerPuppet} MB per visible player -> ${file}${pass ? '' : `: ${failures.join('; ')}`}`);
  assert.ok(pass, failures.join('; '));
}
