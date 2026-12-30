// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// THE GRAND TOUR (OT3-2239; s2069 on WebGPU, s2070 on WebGL2): THE MEMORY OF PLACES LEFT BEHIND DOES NOT STAY.
// One retail client on the low tier at 1920x1080 goes round the island: to a town, a run of 12 s out of
// it, on to the next. After every four places it comes home to the same spot in Seyda Neen. At every
// stop: the engine's allocator, the JS heap, the GPU process's memory (kernel counters, gpu-memory.mjs),
// engine ms a frame and draws. EVERY TIME AT HOME, the first and the last alike, the browser collects its garbage (HeapProfiler.collectGarbage) behind
// the usual readings and the JS heap is read once more: THAT reading is judged, the one before it is printed beside it. Decided on 25 December, before the
// run it is for: in the hour of 24 December the JS heap at home swung between 157 and 339 MB with the browser's own collections, and the limit
// judges two single readings. The limits are the same. The engine's memory, the GPU's, the frame and the peak are read before the collection. What it
// can still change: the garbage of a whole hour no longer piles up between two times home, so the peak may come out lower than in a player's tab.
// One line a stop (two a minute), with the places and cells visited so far, and a GROWTH line every time home: a run that dies half way
// still shows how it grew. Reported, not judged, for each walk: its longest frame (finding 1660 lets a left town go during it) and the pieces of
// files the game stood still for (finding 1662 names what comes into view ahead of the player; a run with ?pfwalk=0 is not made here).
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
//   node wasm-build/memory-growth.mjs <the run's log, or harness-out/grand-tour-*.json>   what grew, per five minutes, and what of it never falls
//   S2069_QUERY='&lru=96' S2069_PLACES='Balmora|Vivec'   (both scenarios) more of the page's address, and only these places in turn: OT3-3641's
//       comparison of two file caches. Read the last line, FILES; the verdict is made for the whole round.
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
import { HOME, PLACES, homeLine, judgeTour, tourLine, tourRow } from '../tour-judge.mjs';

export const TOUR_MIN = num('MEASURE_TOUR_MIN', 10);
const TIER = /^(low|mid|high)$/.test(process.env.MEASURE_TIER ?? '') ? process.env.MEASURE_TIER : 'low';
const THROTTLE = num('MEASURE_THROTTLE', 1);
const QUERY = (process.env.S2069_QUERY ?? '').trim(), ONLY = (process.env.S2069_PLACES ?? '').split('|').filter(Boolean);
const STOPS = ONLY.length ? PLACES.filter((p) => ONLY.includes(p.name)) : PLACES;
const HOME_EVERY = 4;
const WALK_S = 12;
const RUNS = [[0, 1], [1, 0], [0, -1], [-1, 0]];
const TROUBLE = /out of memory|Cannot enlarge memory|bad_alloc|\[pump\] frame threw|\[mem\] (oom|critical)|\[gpu\] (device lost|rt-oom|error type=3)|context lost/i;
const SAMPLE = `(function(){
  var M = window.__omwMem, r = M && M.sample ? (M.sample(), M.report()) : {};
  var g = globalThis.__omwWgpuPerf || window.__omwGlPerf || {};
  return JSON.stringify({ frameMs: Number(window.__frameMs), draws: g.draws, jsMb: r.jsMb, usedMb: r.usedMb, heapMb: r.heapMb,
    budgetMb: r.budgetMb, growFailed: r.growFailed, census: typeof omwCensusTelemetry === 'function' ? omwCensusTelemetry(globalThis.__omwCensus) : '', cell: String(window.omw.state.cell || '') });
})()`;

// What else the page holds, for wasm-build/memory-growth.mjs (goal E): textures and buffers on the card (WebGPU only: the page counts them),
// pieces in the streaming cache, open files, the bridge's state, and the sounds decoded since HEAR was put in (those not collected yet).
const HEAR = `(function(){ if (window.__tourHeard) return 1; var l = window.__tourHeard = [], P = window.BaseAudioContext && BaseAudioContext.prototype;
  if (!P || !window.WeakRef) return 0; var make = P.createBuffer;
  P.createBuffer = function(){ var b = make.apply(this, arguments); l.push(new WeakRef(b)); return b; }; return 1; })()`;
export const HOLDS = `(function(){ var h = {}, one = function(k, f){ try { var x = f(); if (isFinite(x) && x !== null) h[k] = Math.round(x * 10) / 10; } catch (e) {} };
  one('tex', function(){ return omwGpuMem.on && omwGpuMem.tex ? omwGpuMem.tex / 1048576 : NaN; });
  one('buf', function(){ return omwGpuMem.on && omwGpuMem.buf ? omwGpuMem.buf / 1048576 : NaN; });
  one('sfs', function(){ return StreamFS.stats().cached; });
  one('files', function(){ return Module.FS.streams.filter(Boolean).length; });
  one('state', function(){ return JSON.stringify(window.omw.state).length / 1024; });
  one('sound', function(){ var l = window.__tourHeard, sum = 0; if (!l) return NaN; l = window.__tourHeard = l.filter(function(r){ var b = r.deref(); if (b) sum += b.length * b.numberOfChannels * 4; return b; }); return sum / 1048576; });
  return JSON.stringify(h); })()`;

// The cell now, and the engine's longest frame of 100 ms or more since the last look (globalThis.__omwLong, OT3-1825; taken, so the next is new).
const LOOK = `(function(){ var f = globalThis.__omwLong || null; globalThis.__omwLong = null;
  return JSON.stringify({ cell: String(window.omw.state.cell || ''), long: f }); })()`;

const WAITS = `(function(){ var s = window.StreamFS && StreamFS.stats ? StreamFS.stats() : null; return JSON.stringify(s ? { n: s.misses, ms: s.stallMs, out: s.evictions, lru: s.lruMax } : null); })()`;

/** The homes as they are judged: the JS heap behind the collection. The rows, which give the peak, stay as read. */
export const keptAtHome = (homes) => homes.map((h) => (h.jsKept === undefined ? h : { ...h, js: h.jsKept }));

export async function grandTour(ctx, renderer) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  assert.equal(STOPS.length, ONLY.length || PLACES.length, `S2069_PLACES names a place that is not in tour-judge.mjs: ${ONLY.join(', ')}`);
  if (!ctx.startSimPeer(HOME.cell)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const c = await ctx.launchClient('tour', `&tier=${TIER}${QUERY}`, { ...BOOT, renderer });
  await c.waitFor('window.omw.state.state === "Joined"', 300_000, 'joined');
  await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled');
  await toughen(ctx, c, 2);
  await c.eval(HEAR).catch(() => 0); // reported only: never a reason to fail
  if (THROTTLE > 1) await c.cdp('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
  ctx.log(`${renderer}, tier ${TIER}, CPU ${THROTTLE}x slower, ${TOUR_MIN} minutes`);

  const rows = [], homes = [], seen = new Set();
  const t0 = Date.now(), minutes = () => (Date.now() - t0) / 60_000;
  let places = 0, budgetMb = 0, growFailed = 0, done = false;
  const stop = async (at) => {
    await goTo(ctx, c, {}, at.cell, at.pos);
    let long = null, waits = null;
    if (at !== HOME) {
      const [dx, dy] = RUNS[(places + Math.floor(places / STOPS.length)) % RUNS.length]; // another way out each time round
      const w0 = JSON.parse(await c.eval(WAITS));
      await c.eval(LOOK); // the arrival's own long frame is not the walk's
      await c.cmd(`walk:${dx},${dy},${WALK_S * 1000}:run`);
      for (let s = 2; s <= WALK_S; s += 2) {
        await ctx.sleep(2_000);
        const look = JSON.parse(await c.eval(LOOK));
        if (look.cell) seen.add(look.cell);
        if (look.long && look.long.t > (long?.t ?? 0)) {
          const top = Object.entries(look.long.ms ?? {}).filter(([, v]) => v >= 5).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ');
          long = { t: look.long.t, at: s, top };
        }
      }
      await ctx.sleep(500);
      const w1 = JSON.parse(await c.eval(WAITS));
      if (w0 && w1) waits = { n: w1.n - w0.n, ms: w1.ms - w0.ms };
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
    if (samples.at(-1).cell) seen.add(samples.at(-1).cell);
    // Judged at home: what the page keeps, not what waits for the collector. Twice, because what a finalizer lets go falls only in the next round.
    let jsKept;
    if (at === HOME) {
      done = homes.length >= 2 && minutes() >= TOUR_MIN;
      const kept = [];
      try {
        for (let i = 0; i < 2; i++) { await c.cdp('HeapProfiler.collectGarbage'); await ctx.sleep(1_500); }
        for (let i = 0; i < 3; i++) { kept.push(JSON.parse(await c.eval(SAMPLE))); await ctx.sleep(500); }
      } catch (e) { ctx.log(`the garbage was not collected: ${e.message}`); }
      jsKept = kept.length ? tourRow('', 0, 0, kept).js : NaN; // no reading: judgeTour fails for it
    }
    const holds = JSON.parse(await c.eval(HOLDS).catch(() => '{}'));
    const back = (await c.cdp('Runtime.getHeapUsage').catch(() => null))?.backingStorageSize; // Chrome 136 and later
    if (back) holds.back = Math.round(back / 1048576);
    const row = { ...tourRow(at.name, +minutes().toFixed(1), places, samples), cell: samples.at(-1).cell, heap: samples.at(-1).heapMb, ...(jsKept === undefined ? {} : { jsKept }), cells: seen.size, long, waits, census: samples.at(-1).census || '', holds };
    rows.push(row);
    ctx.log(tourLine(row) + (row.census ? `;${row.census}` : '') + ` | holds ${Object.entries(holds).map(([k, v]) => `${k} ${v}`).join(', ')}`); // OT3-2819: what the engine's memory is made of
    if (jsKept !== undefined) ctx.log(`JS HEAP at home, minute ${row.min}: ${row.js} MB as it was, ${jsKept} MB after the browser was made to collect its garbage (this one is judged)`);
    return row;
  };
  while (!done) { // three times home at least, and TOUR_MIN
    for (let i = 0; i < HOME_EVERY; i++) { await stop(STOPS[places % STOPS.length]); places++; }
    homes.push(await stop(HOME));
    ctx.log(homeLine(homes));
    // All of the engine's counters as they are (navmesh cache, preloader and more; the stop's own line has only some): read behind the samples, reported only.
    await c.eval('JSON.stringify(globalThis.__omwCensus || null)').then((s) => ctx.log(`CENSUS home ${homes.length}, minute ${minutes().toFixed(1)}: ${s}`)).catch(() => {});
  }

  // OT3-3641: what the file cache cost. All walks together; and the whole game with its journeys.
  const all = JSON.parse(await c.eval(WAITS).catch(() => 'null')), walks = rows.filter((x) => x.waits), sum = (k) => walks.reduce((n, x) => n + x.waits[k], 0);
  if (all) ctx.log(`FILES: room for ${all.lru} pieces; ${walks.length} walks of ${WALK_S} s: ${sum('n')} pieces waited for, ${Math.round(sum('ms'))} ms, longest frame ${Math.round(Math.max(0, ...walks.map((x) => x.long?.t ?? 0)))} ms; `
    + `since the start ${all.n} waited for, ${all.out} thrown out, ${Math.round(all.ms)} ms`);

  const verdict = judgeTour(keptAtHome(homes), rows, { budgetMb });
  if (growFailed) verdict.failures.push(`${growFailed} memory growths were refused`);
  const trouble = [...new Set(c.logMatches(TROUBLE))].slice(0, 8);
  if (trouble.length) verdict.failures.push(`the client said: ${trouble.join(' | ')}`);
  verdict.pass = verdict.failures.length === 0;
  const file = writeResult(`grand-tour-${renderer}-${TIER}`, { measure: 'grand-tour', ticket: 'OT3-2239', renderer, tier: TIER,
    throttle: THROTTLE, minutes: TOUR_MIN, gl: process.env.SMOKE_GL ?? 'default', budgetMb, cells: [...seen], verdict, rows });
  ctx.log(`JS heap judged behind collected garbage; without it: ${homes[0].js} -> ${homes.at(-1).js} MB at home`);
  ctx.log(`RESULT: ${verdict.pass ? 'PASS' : 'FAIL'}: ${places} places, ${seen.size} cells, ${JSON.stringify(verdict.growth)}, peak ${verdict.peakMb} of ${budgetMb} MB -> ${file}`);
  assert.ok(verdict.pass, verdict.failures.join('; '));
}
