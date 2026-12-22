// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1549 (OT3-1556, for the OT3-1548 A/B): BACK AND FORTH ACROSS A CELL LINE, WITH A CACHE KNOB.
// A measurement, not a gate: it SKIPS unless MEASURE_ON=1 (docs/MEASUREMENTS.md), like s989.
// The engine's resource cache drops what it has not used for "cache expiry delay" (5 s today); a
// single crossing cannot show that, only the way BACK after the wait. So one retail client at
// MEASURE_TIER (default high) with S1549_QUERY appended to its page URL (an A/B such as
// "&cacheexpiry=30" or "&lru=256"; MEASURE_AB_QUERY is read too, s989's name) does, after
// S1549_IDLE_S (60) idle so the boot's streamfs warm-up (sfsWarm) is done:
//   leg A  walks (never snaps: a snap skips the streaming) west across the -2,-9 / -3,-9 line
//          (s185's route), waits W, walks back east, waits W: 4 round trips;
//   leg B  enters the nearest Seyda Neen house door from the spawn spot (door:enter, s192/s444),
//          waits W, comes back out, waits W: 4 loops;
// with W = S1549_SHORT_S (10: past 5 s, inside 30 s) on trips 1-2 and S1549_LONG_S (40: past 30,
// inside 60) on trips 3-4 (crossingPlan). Per crossing (each way, 16 in all): the worst displayed
// frame and the p95 over the S1549_AFTER_S (3) s after it (an in-page rAF recorder), the StreamFS
// misses and stall ms over the same window (window.StreamFS.stats()), the wasm heap in use
// (mimalloc, OT3-1547, where the engine exports it), each crossing's wall time so the page's 5 s
// [telemetry] lines in client-*.log can be windowed (gfx-batch-read.mjs 40 reads those today).
// Result: harness-out/measure-cache-crossing.json (query, plan, crossings[], summary per wait and
// leg: crossingSummary). Asserts only that every crossing happened (the cell changed); about
// 8 min after the boot.
//
//   MEASURE_ON=1 S1549_QUERY="&cacheexpiry=30" SCENARIOS="s1549" bash ci/jenkins/run-harness.sh
//
// RETAIL DATA REQUIRED; a TEST_HOOKS engine (snapto:, face:, walk:, door:enter).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measuring, num, quantile, writeResult } from './_measure.mjs';

export const managedPeer = true;
const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const EDGE_X = -16384; // the -2 / -3 cell line
const TIER = /^(low|mid|high)$/.test(process.env.MEASURE_TIER ?? '') ? process.env.MEASURE_TIER : 'high';
const RAW_Q = (process.env.S1549_QUERY ?? process.env.MEASURE_AB_QUERY ?? '').trim().replace(/^[?&]+/, '');
export const QUERY = RAW_Q ? `&${RAW_Q}` : '';
const IDLE_S = num('S1549_IDLE_S', 60);
const SHORT_S = num('S1549_SHORT_S', 10);
const LONG_S = num('S1549_LONG_S', 40);
const AFTER_S = num('S1549_AFTER_S', 3);
const TRIPS = num('S1549_TRIPS', 4);

/** The trips of both legs: per trip its wait (short on the first half, long on the rest). */
export function crossingPlan(trips = TRIPS, shortS = SHORT_S, longS = LONG_S) {
  const out = [];
  for (const leg of ['walk', 'door']) {
    for (let i = 0; i < trips; i++) out.push({ leg, trip: i + 1, waitS: i < Math.ceil(trips / 2) ? shortS : longS });
  }
  return out;
}

/** Per leg and wait: the crossings' worst frame (max, p50), stall ms and misses (sums). */
export function crossingSummary(crossings) {
  const groups = {};
  for (const c of crossings) {
    const g = (groups[`${c.leg}-${c.waitS}s`] ??= { leg: c.leg, waitS: c.waitS, n: 0, worst: [], stallMs: 0, miss: 0, crossed: 0 });
    g.n++;
    if (c.crossed) g.crossed++;
    if (Number.isFinite(c.worstFrameMs)) g.worst.push(c.worstFrameMs);
    g.stallMs += c.sfsStallMs || 0;
    g.miss += c.sfsMiss || 0;
  }
  return Object.values(groups).map((g) => ({ leg: g.leg, waitS: g.waitS, n: g.n, crossed: g.crossed,
    worstFrameMsMax: g.worst.length ? Math.max(...g.worst) : null, worstFrameMsP50: g.worst.length ? quantile(g.worst, 0.5) : null,
    sfsStallMs: Math.round(g.stallMs), sfsMiss: g.miss }));
}

// An in-page recorder of displayed frames: [Date.now(), gap ms], the last 30000.
const REC = `(function(){ if (window.__s1549f) return 1; var f = window.__s1549f = [], last = performance.now();
  (function tick(t){ f.push([Date.now(), t - last]); last = t; if (f.length > 30000) f.splice(0, 5000); requestAnimationFrame(tick); })(performance.now());
  return 1; })()`;
const STATE = `(function(){ var s = (window.StreamFS && window.StreamFS.stats && window.StreamFS.stats()) || {};
  var u = typeof omwUsedHeapTelemetry === 'function' ? omwUsedHeapTelemetry(window.Module) : '', m = / usedMb=(\\d+)/.exec(u || '');
  var p = {}; try { p = JSON.parse(window.omw.state.pose || '{}'); } catch (e) {}
  return JSON.stringify({ t: Date.now(), cell: String(window.omw.state.cell || ''), x: p.x, y: p.y, z: p.z,
    miss: s.misses || 0, stallMs: s.stallMs || 0, warm: s.warmed || 0, warmDone: !!s.warmDone, usedMb: m ? Number(m[1]) : null }); })()`;
const framesBetween = (t0, t1) => `JSON.stringify((window.__s1549f || []).filter(function(r){ return r[0] >= ${t0} && r[0] <= ${t1}; }).map(function(r){ return Math.round(r[1] * 10) / 10; }))`;

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement (MEASURE_ON=1 runs it)'); return; }
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  const a = await ctx.launchClient('crosser', `&tier=${TIER}${QUERY}`, BOOT);
  const state = async () => JSON.parse(await a.eval(STATE));
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'the peer holds Seyda Neen (puppets attached)');
  await a.eval(REC);
  const spawn = await state();
  ctx.log(`spawn: ${spawn.cell} (${Math.round(spawn.x)},${Math.round(spawn.y)}); query "${QUERY}" tier ${TIER}; idle ${IDLE_S} s`);
  await ctx.sleep(IDLE_S * 1000);
  const idle = await state();
  ctx.log(`after idle: sfsWarm=${idle.warm} warmDone=${idle.warmDone} misses=${idle.miss} usedMb=${idle.usedMb}`);

  const crossings = [];
  // One crossing: start it, wait until `done(state)` (cap 30 s), then measure AFTER_S s of frames.
  const measure = async (leg, trip, dir, waitS, start, done) => {
    const s0 = await state();
    await start();
    let s = s0, crossedAt = null;
    const capAt = Date.now() + 30_000;
    while (Date.now() < capAt) {
      s = await state();
      if (done(s, s0)) { crossedAt = s.t; break; }
      await ctx.sleep(150);
    }
    const t0 = crossedAt ?? s.t;
    await ctx.sleep(AFTER_S * 1000 + 300);
    const s1 = await state();
    const gaps = JSON.parse(await a.eval(framesBetween(t0, t0 + AFTER_S * 1000)));
    const c = { leg, trip, dir, waitS, crossed: crossedAt !== null, at: new Date(t0).toISOString(), fromCell: s0.cell, toCell: s.cell,
      frames: gaps.length, worstFrameMs: gaps.length ? Math.max(...gaps) : null, p95FrameMs: gaps.length ? quantile(gaps, 0.95) : null,
      sfsMiss: s1.miss - s0.miss, sfsStallMs: Math.round(s1.stallMs - s0.stallMs), usedMb: s1.usedMb };
    crossings.push(c);
    ctx.log(`CROSSING ${leg} ${trip} ${dir} wait=${waitS}s at ${c.at}: ${c.fromCell} -> ${c.toCell}${c.crossed ? '' : ' (NOT CROSSED)'} `
      + `worstFrameMs=${c.worstFrameMs} p95=${c.p95FrameMs} frames=${c.frames} sfsMiss=${c.sfsMiss} sfsStallMs=${c.sfsStallMs} usedMb=${c.usedMb}`);
    return c;
  };
  // Walk forward toward x (west or east) until the pose is across the line; the hook can be
  // swallowed on the first frames, so it is sent again while the pose does not move (s185).
  const walkTo = (targetX) => async () => {
    const p = await state();
    await a.cmd(`face:${targetX},${Math.round(p.y)},${Math.round(p.z + 50)}`);
    await ctx.sleep(500);
    for (let tries = 0; tries < 4; tries++) {
      await a.cmd('walk:0,1,4000:run');
      await ctx.sleep(1_000);
      if (Math.abs((await state()).x - p.x) > 50) return;
      ctx.log(`  walk did not start; again`);
    }
  };

  // Leg A: stand 250 u east of the line (a snap inside the spawn's own loaded cells), then walk.
  await a.cmd(`snapto:${EDGE_X + 250},${Math.round(spawn.y)},${Math.round(spawn.z + 200)}`);
  await ctx.sleep(6_000);
  for (const p of crossingPlan().filter((x) => x.leg === 'walk')) {
    await measure('walk', p.trip, 'west', p.waitS, walkTo(EDGE_X - 3000), (s) => s.x < EDGE_X);
    await ctx.sleep(p.waitS * 1000);
    await measure('walk', p.trip, 'east', p.waitS, walkTo(EDGE_X + 3000), (s) => s.x > EDGE_X);
    await ctx.sleep(p.waitS * 1000);
  }
  // Leg B: back at the spawn spot (the town), the nearest load door in and out.
  await a.cmd(`snapto:${Math.round(spawn.x)},${Math.round(spawn.y)},${Math.round(spawn.z + 50)}`);
  await ctx.sleep(8_000);
  const street = (await state()).cell;
  for (const p of crossingPlan().filter((x) => x.leg === 'door')) {
    await measure('door', p.trip, 'in', p.waitS, () => a.cmd('door:enter'), (s) => s.cell !== street && s.cell !== '');
    await ctx.sleep(p.waitS * 1000);
    await measure('door', p.trip, 'out', p.waitS, () => a.cmd('door:enter'), (s) => s.cell === street);
    await ctx.sleep(p.waitS * 1000);
  }

  const summary = crossingSummary(crossings);
  for (const g of summary) ctx.log(`SUMMARY ${g.leg} wait=${g.waitS}s: ${g.crossed}/${g.n} crossed, worstFrameMs max ${g.worstFrameMsMax} p50 ${g.worstFrameMsP50}, sfsStallMs ${g.sfsStallMs}, sfsMiss ${g.sfsMiss}`);
  const file = writeResult('measure-cache-crossing', { query: QUERY, tier: TIER, idleS: IDLE_S, afterS: AFTER_S, plan: crossingPlan(), idle, crossings, summary });
  ctx.log(`wrote ${file}`);
  const missed = crossings.filter((c) => !c.crossed).map((c) => `${c.leg} ${c.trip} ${c.dir}`);
  assert.deepEqual(missed, [], 'every crossing changed the cell');
  assert.deepEqual(a.luaErrors(), [], 'no Lua error');
}
