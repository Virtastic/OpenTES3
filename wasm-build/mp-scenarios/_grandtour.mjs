// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// THE GRAND TOUR (OT3-2239; s2069 on WebGPU, s2070 on WebGL2): THE MEMORY OF PLACES LEFT BEHIND DOES NOT STAY.
// One retail client on the low tier at 1920x1080 goes round the island: to a town, a run of 12 s out of
// it, on to the next. After every four places it comes home to the same spot in Seyda Neen. At every
// stop: the engine's allocator, the JS heap, the GPU process's memory (kernel counters, gpu-memory.mjs),
// engine ms a frame and draws. The garbage collector is never forced: what waits for it is part of the test.
//
// PASS (wasm-build/tour-judge.mjs, pinned by server/test/tourjudge.test.ts): the last time home against the
// first, each of the three memories level; the peak under the tier's budget; the frame no slower at a like
// number of draws; no failed growth, no out-of-memory line, no trapped frame, no lost GPU.
//
// Different from s1921 (one lap again and again: does the same place get slower) and s742 (walks round
// the start, judges the heap's size, which seldom moves).
//
//   SCENARIOS="s2069 s2070" bash ci/jenkins/run-harness.sh                       the short form, 10 min each
//   MEASURE_TOUR_MIN=60 HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS="s2069 s2070" ...       the gate's form, idle machine
//   MEASURE_TIER=low|mid|high, MEASURE_THROTTLE=4 (CPU slower; 1 = as it is, the default)
//
// LIMITS: this machine's GPU and RAM, not an 8 GB laptop's: it shows growth, not the moment such a laptop
// gives up. The way between towns is a script move, as a strider or a guild guide makes it.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: that each spot (where an NPC of the retail data stands) is standing
// room, that 120 more health outlasts the roads, and the first-run limits. Unrun at commit time.
import assert from 'node:assert/strict';
import { num, writeResult } from './_measure.mjs';
import { RETAIL, BOOT } from './_phase.mjs';
import { goTo } from './_guildline.mjs';
import { toughen } from './_journey.mjs';
import { gpuProcessMemory } from '../gpu-memory.mjs';
import { HOME, PLACES, judgeTour, tourRow } from '../tour-judge.mjs';

export const TOUR_MIN = num('MEASURE_TOUR_MIN', 10);
const TIER = /^(low|mid|high)$/.test(process.env.MEASURE_TIER ?? '') ? process.env.MEASURE_TIER : 'low';
const THROTTLE = num('MEASURE_THROTTLE', 1);
const HOME_EVERY = 4;
const RUNS = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const TROUBLE = /out of memory|Cannot enlarge memory|bad_alloc|\[pump\] frame threw|\[mem\] (oom|critical)|\[gpu\] (device lost|rt-oom|error type=3)|context lost/i;
const SAMPLE = `(function(){
  var M = window.__omwMem, r = M && M.sample ? (M.sample(), M.report()) : {};
  var g = globalThis.__omwWgpuPerf || window.__omwGlPerf || {};
  return JSON.stringify({ frameMs: Number(window.__frameMs), draws: g.draws, jsMb: r.jsMb, usedMb: r.usedMb, heapMb: r.heapMb,
    budgetMb: r.budgetMb, growFailed: r.growFailed, cell: String(window.omw.state.cell || '') });
})()`;

export async function grandTour(ctx, renderer) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(HOME.cell)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const c = await ctx.launchClient('tour', `&tier=${TIER}`, { ...BOOT, renderer });
  await c.waitFor('window.omw.state.state === "Joined"', 300_000, 'joined');
  await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled');
  await toughen(ctx, c, 2);
  if (THROTTLE > 1) await c.cdp('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  ctx.log(`${renderer}, tier ${TIER}, CPU ${THROTTLE}x slower, ${TOUR_MIN} minutes`);

  const rows = [], homes = [], seen = new Set();
  const t0 = Date.now(), minutes = () => (Date.now() - t0) / 60_000;
  let places = 0, budgetMb = 0, growFailed = 0;
  const stop = async (at) => {
    await goTo(ctx, c, {}, at.cell, at.pos);
    if (at !== HOME) {
      const [dx, dy] = RUNS[(places + Math.floor(places / PLACES.length)) % RUNS.length]; // another way out each time round
      await c.cmd(`walk:${dx},${dy},12000:run`);
      await ctx.sleep(12_500);
    }
    await ctx.sleep(at === HOME ? 20_000 : 4_000); // unreferenced things expire after 5 s; home is read settled
    const samples = [];
    for (let i = 0; i < (at === HOME ? 6 : 3); i++) {
      const s = JSON.parse(await c.eval(SAMPLE)), gpu = gpuProcessMemory(c.chromePid);
      s.gpuMb = gpu.drm ? gpu.drm.residentMb ?? gpu.drm.totalMb : gpu.rssMb; // SwiftShader: the process is the GPU
      samples.push(s);
      budgetMb = s.budgetMb || budgetMb; growFailed = Math.max(growFailed, s.growFailed || 0);
      await ctx.sleep(1_500);
    }
    const row = { ...tourRow(at.name, +minutes().toFixed(1), places, samples), cell: samples.at(-1).cell, heap: samples.at(-1).heapMb };
    rows.push(row); seen.add(row.cell);
    ctx.log(`${row.min} min, ${row.stop}: used ${row.used}, js ${row.js}, gpu ${row.gpu}, heap ${row.heap} MB; ${row.frameMs} ms, ${row.draws} draws`);
    return row;
  };
  while (homes.length < 3 || minutes() < TOUR_MIN) {
    for (let i = 0; i < HOME_EVERY; i++) { await stop(PLACES[places % PLACES.length]); places++; }
    homes.push(await stop(HOME));
  }

  const verdict = judgeTour(homes, rows, { budgetMb });
  if (growFailed) verdict.failures.push(`${growFailed} memory growths were refused`);
  const trouble = [...new Set(c.logMatches(TROUBLE))].slice(0, 8);
  if (trouble.length) verdict.failures.push(`the client said: ${trouble.join(' | ')}`);
  verdict.pass = verdict.failures.length === 0;
  const file = writeResult(`grand-tour-${renderer}-${TIER}`, { measure: 'grand-tour', ticket: 'OT3-2239', renderer, tier: TIER,
    throttle: THROTTLE, minutes: TOUR_MIN, gl: process.env.SMOKE_GL ?? 'default', budgetMb, cells: [...seen], verdict, rows });
  ctx.log(`RESULT: ${verdict.pass ? 'PASS' : 'FAIL'}: ${places} places, ${JSON.stringify(verdict.growth)}, peak ${verdict.peakMb} of ${budgetMb} MB -> ${file}`);
  assert.ok(verdict.pass, verdict.failures.join('; '));
}
