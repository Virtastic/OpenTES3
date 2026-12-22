// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1921 (OT3-1980): AN HOUR ON A LOW-END MACHINE DOES NOT GET SLOWER OR FULLER. A measurement: it
// SKIPS unless MEASURE_ON=1 (docs/MEASUREMENTS.md). One retail client on the low tier, its CPU
// slowed, walks the same route again and again, so every place is compared with itself.
//
// One lap, about 7 minutes: Seyda Neen, a Balmora street, the Mages Guild, the Fighters Guild, Ginith
// Ancestral Tomb, the Foreign Quarter Plaza in Vivec, the shore north of Vivec, a run through the
// fields there. In the Mages Guild on lap 1: the supply chest is opened (finding 417's, behind the
// likely cause of the live slowdown, finding 671) and a self-made spell is learned and cast.
// Every 2 s for 20 s at each stop: engine ms a frame and its split (?perfstats=1), draws, frames a
// second, the JS heap, the allocator's use.
//
// PASS (wasm-build/session-judge.mjs, pinned by server/test/sessionjudge.test.ts):
//   - at each stop the last two laps cost at most 1.25 x lap 2 (and 1.5 ms), at draws within 20 %;
//     a failure names the phases that grew. Lap 1 is loading and is not judged;
//   - the lowest JS heap and allocator use of the last laps are within 15 % (or 60 MB) of lap 2's;
//   - no out-of-memory line, no trapped frame, no "container rewrite ... did not settle" line.
// First-run thresholds, from the live sessions of 2026-12-09 to 12-22. Tighten after the first run.
//
// LIMITS: the throttle slows the CPU only. The GPU is this machine's and so is the RAM: 8 GB and an
// integrated GPU need the same command on such a laptop with MEASURE_THROTTLE=1. Chrome only: the
// harness does not drive Firefox. The trips between stops are teleports, not walks.
// NEEDS: TEST_HOOKS, retail data, the managed peer. An idle machine, HARNESS_LANES=1 HARNESS_RETRY=0.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: that each stop's coordinates are standing room, and that
// 120 more health is enough for the tomb. Unrun at commit time (node --check only).
//
//   MEASURE_ON=1 [MEASURE_SESSION_MIN=60] [MEASURE_TIER=low] [MEASURE_THROTTLE=4] \
//     HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS="s1921" bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { measuring, num, writeResult } from './_measure.mjs';
import { RETAIL, BOOT, STEP } from './_phase.mjs';
import { goTo } from './_guildline.mjs';
import { toughen } from './_journey.mjs';
import { judge, visitRow } from '../session-judge.mjs';

const MIN = num('MEASURE_SESSION_MIN', 60);
const TIER = /^(low|mid|high)$/.test(process.env.MEASURE_TIER ?? '') ? process.env.MEASURE_TIER : 'low';
const THROTTLE = num('MEASURE_THROTTLE', 4);

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = (MIN + 30) * 60_000;

const GUILD = 'balmora, guild of mages';
const CELLS = {
  '-3,-3': { name: '-3,-3', interior: false, via: 'a_siltstrider' }, // Balmora's strider: in reach of the street stop
  [GUILD]: { name: 'Balmora, Guild of Mages', interior: true },
  'balmora, guild of fighters': { name: 'Balmora, Guild of Fighters', interior: true },
  'ginith ancestral tomb': { name: 'Ginith Ancestral Tomb', interior: true, via: 'in_velothismall_ndoor_01' }, // s1722
  'vivec, foreign quarter plaza': { name: 'Vivec, Foreign Quarter Plaza', interior: true },
};
const STOPS = [
  { stop: 'Seyda Neen', cell: '-2,-9', pos: [-12288, -69632, 120] }, // renderer-ab.mjs AB_SCENES
  { stop: 'Balmora street', cell: '-2,-2', pos: [-15263, -12790, 541] },
  { stop: 'Mages Guild', cell: GUILD, pos: [-565, -44, -246] },
  { stop: 'Fighters Guild', cell: 'balmora, guild of fighters', pos: [255, 242, 205] },
  { stop: 'Ginith tomb', cell: 'ginith ancestral tomb', pos: [-64, -133, 384] },
  { stop: 'Foreign Quarter Plaza', cell: 'vivec, foreign quarter plaza', pos: [-44, 293, 256] },
  { stop: 'Vivec shore', cell: '5,-10', pos: [45070, -77827, 400] },
  { stop: 'fields', run: true },
];
const TROUBLE = /out of memory|Cannot enlarge memory|bad_alloc|\[pump\] frame threw|container rewrite of .* did not settle/i;

const SAMPLE = `(function(){
  var M = window.__omwMem, r = M && M.sample ? (M.sample(), M.report()) : {};
  var g = globalThis.__omwWgpuPerf || window.__omwGlPerf || {};
  return JSON.stringify({ frameMs: Number(window.__frameMs), fps: Number(window.__fps), draws: g.draws, jsMb: r.jsMb, usedMb: r.usedMb,
    heapMb: r.heapMb, phase: window.__omwPhase || null, cell: String(window.omw.state.cell || ''), puppeted: Number(window.omw.state.puppetedActors || 0) });
})()`;

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1; docs/MEASUREMENTS.md)'); return; }
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const c = await ctx.launchClient('hour', `&tier=${TIER}&perfstats=1`, BOOT);
  await c.waitFor('window.omw.state.state === "Joined"', 300_000, 'joined');
  await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled');
  await toughen(ctx, c, 2); // the tomb's owner bites
  await c.cdp('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  ctx.log(`tier ${TIER}, CPU ${THROTTLE}x slower, ${MIN} minutes`);

  const visits = [], cells = new Set();
  const t0 = Date.now(), minutes = () => (Date.now() - t0) / 60_000;
  for (let lap = 1; minutes() < MIN; lap++) {
    for (const s of STOPS) {
      if (s.run) for (const [dx, dy] of [[0, 1], [1, 0], [0, -1]]) { await c.cmd(`walk:${dx},${dy},10000:run`); await ctx.sleep(10_500); }
      else await goTo(ctx, c, CELLS, s.cell, s.pos);
      if (lap === 1 && s.cell === GUILD) await guildHabits(ctx, c);
      await ctx.sleep(20_000); // the cell's loading and its first frames are not the measure
      const samples = [];
      for (let i = 0; i < 10; i++) { samples.push(JSON.parse(await c.eval(SAMPLE))); await ctx.sleep(2_000); }
      cells.add(samples.at(-1).cell);
      visits.push({ ...visitRow(lap, s.stop, +minutes().toFixed(1), samples), cell: samples.at(-1).cell, puppeted: samples.at(-1).puppeted, heapMb: samples.at(-1).heapMb });
    }
    const row = visits.slice(-STOPS.length);
    ctx.log(`lap ${lap} (${minutes().toFixed(0)} min): ` + row.map((v) => `${v.stop} ${v.frameMs.toFixed(1)} ms/${v.draws}`).join(', ')
      + `; js ${row.at(-1).jsMb} MB, used ${row.at(-1).usedMb} MB, heap ${row.at(-1).heapMb} MB`);
  }

  const verdict = judge(visits);
  const trouble = [...new Set(c.logMatches(TROUBLE))].slice(0, 8);
  if (trouble.length) verdict.failures.push(`the client said: ${trouble.join(' | ')}`);
  verdict.pass = verdict.failures.length === 0;
  const file = writeResult(`measure-hour-${TIER}`, { measure: 'hour-session', ticket: 'OT3-1980', tier: TIER, throttle: THROTTLE, minutes: MIN,
    gl: process.env.SMOKE_GL ?? 'default', cells: [...cells], verdict, visits });
  ctx.log(`RESULT: ${verdict.pass ? 'PASS' : 'FAIL'}: ${verdict.laps} laps, ${verdict.stops.filter((x) => x.compared).map((x) => `${x.stop} x${x.ratio}`).join(', ')} -> ${file}`);
  assert.ok(verdict.pass, verdict.failures.join('; '));
}

/** What the slow live sessions did in the guild before they slowed: the supply chest, a made spell. */
async function guildHabits(ctx, c) {
  await c.cmd('chest:adopt:com_chest_02_mg_supply');
  await c.waitFor('String(window.omw.state.chestAdopted||"") !== ""', STEP, 'chest:adopt ran');
  assert.notEqual(String(await c.eval('window.omw.state.chestAdopted')), 'none', 'no supply chest in the guild');
  await c.cmd('chest:open');
  await ctx.sleep(6_000);
  await c.cmd('uimode:off');
  await c.eval('window.omw.state.mintedSpell = ""; 1');
  await c.cmd('mintspell:light:10:30');
  await c.waitFor('String(window.omw.state.mintedSpell||"") !== ""', STEP, 'a spell was made');
  await c.cmd(`selfcast:${String(await c.eval('window.omw.state.mintedSpell')).split('|')[0]}`);
}
