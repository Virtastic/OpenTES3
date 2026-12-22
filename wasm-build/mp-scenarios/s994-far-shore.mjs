// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s994 (OT3-978): THE FAR SHORE IS DRAWN SECONDS AFTER ARRIVAL. One retail client per tier
// (S994_TIERS, default high,mid; low's 8192 does not reach across the Seyda Neen bay by design)
// boots in Seyda Neen and stands still. From the moment the character is settled it reads, once a
// second for S994_WAIT_S (20) seconds, the live view distance (omw.state.viewDistance, OT3-212's
// controller), the controller's last decision (omw.state.viewDistanceWhy: "<why> <frame ms> c<ceiling>
// d<downs> u<ups>") and the engine's terrain view (globalThis.__omwTerrainStats: its view distance,
// chunks, rebuilds, chunk builds and their ms; quadtreeworld.cpp, OT3-978).
//
// Why: in s990 (17eabffd) the Bitter Coast trees and islands across the bay were drawn only on the
// first of 16 boots. The far shore sits in the last few thousand units of high's 16384, and the
// controller, reading the load-in's streamed-read stalls as frame cost, stepped the distance down in
// the first seconds after arrival and never climbed back: its 20-frame EMA made one 31 ms frame in
// twenty break the 6 s headroom hold (every boot after the first settled at p50 13-19 ms, p95 31,
// whatever the tier).
//
// Asserted, per tier:
//  * the engine publishes its terrain view (an engine without OT3-978 fails here: rebake);
//  * at the end of the wait the live view distance is the tier's ceiling, and the engine's terrain
//    view distance is at least that (it is the camera's over cos(fov/2));
//  * UNLESS the controller lowered it on frames over the line it lowers at: a step down over
//    22 ms (the 20 ms target + 10%, viewdistctl.lua DOWN_LINE, OT3-978), an undone climb over
//    20 ms. Then this box cannot hold the ceiling at 50 fps, which is a capacity verdict, not this
//    bug; it fails all the same (the far shore is not drawn) with that reason, and
//    S994_CAPACITY_OK=1 lets it pass with the reason logged. A step down over 20 ms but inside the
//    band is an EDGE verdict: the controller before the band stepped down there (644b6c49: one step
//    on 20.6 ms), an engine with it does not (rebake); S994_CAPACITY_OK=1 accepts it too.
//    The frames it lowered on are the l<ms> field of the mirror (the estimate the lowering was
//    taken on), one per lowering (per d<downs> count) a sample caught, plus the last mirror's: on
//    01d9ab99 all four steps were taken before the first sample, so the samples alone saw none and
//    the verdict blamed the controller for frames of 26.5 ms; on 644b6c49 the samples after the
//    step carried the frames that had eased since (19.4 ... 18.4 ms) and the verdict blamed the
//    controller for a step taken on 20.6 ms. A sample's own estimate is used only from an engine
//    without the l field. Only a lowering on frames at or under the target, or a distance under
//    the ceiling that was never lowered, is the controller's fault.
// RUN IT ALONE (HARNESS_LANES=1, an idle box): the frame time is the verdict, and a second lane's
// three booting clients (s874 beside it on 01d9ab99) are frame time too. It logs the lane count,
// the lane's CPU cap and the load average it saw, so a capacity verdict can be read against them.
// Every tier runs before the verdict, so a failing high still reports mid.
// Logged: the first second the distance stood at the ceiling, and a PNG west across the bay
// (harness-out/s994/<tier>-coast.png) for the eye. NOT asserted: what the PNG shows.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', 's994');
export const bootTimeoutMs = 420_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const TIERS = (process.env.S994_TIERS || 'high,mid').split(',').map((t) => t.trim()).filter(Boolean);
const WAIT_S = Number(process.env.S994_WAIT_S || 20);
// OT3-1065 pass 142: extra page flags for every tier's client (gfx-batch item 43: '&wgfastbind=0', '&lightsets=0',
// '&wgperf=1'); a leading '?' or '&' is optional. Logged once, so a reader can tell the runs apart.
const QUERY = String(process.env.S994_QUERY || '').replace(/^[?&]+/, '');
// p50/p95 of the controller's per-second frame estimate (parseWhy frameMs) over the wait; NaN when none.
export function framePct(xs, q) { const a = xs.filter(Number.isFinite).sort((x, y) => x - y); return a.length ? a[Math.min(a.length - 1, Math.floor(q * a.length))] : NaN; }
const CEILING = { low: 8192, mid: 12288, high: 16384 }; // play/index.html TIER.vd
const TARGET_MS = 20; // viewdistctl.lua M.TARGET (1/50 s)
// viewdistctl.lua M.DOWN_LINE (TARGET * (1 + DOWN_OVER 0.10), OT3-978): a step down needs frames over this
export const DOWN_LINE_MS = 22;

// "down 23.4ms c16384 d1 u0 l23.4ms" -> { why, frameMs, ceiling, downs, ups, lowMs, futileRuns, restS };
// lowMs (the frame estimate it was last lowered on, OT3-978) is null from an engine that does not
// mirror it; futileRuns / restS (OT3-986: " f<futile runs in a row> r<the rest they set>s", the
// futility verdict's backoff) are null when there is none or the engine predates it.
export function parseWhy(s) {
  const m = /^(\S+) ([0-9.]+)ms c(\d+) d(\d+) u(\d+)(?: l([0-9.]+)ms)?(?: f(\d+) r(\d+)s)?$/.exec(String(s || '').trim());
  return m ? { why: m[1], frameMs: Number(m[2]), ceiling: Number(m[3]), downs: Number(m[4]), ups: Number(m[5]),
    lowMs: m[6] === undefined ? null : Number(m[6]),
    futileRuns: m[7] === undefined ? null : Number(m[7]), restS: m[8] === undefined ? null : Number(m[8]) } : null;
}

// The decisions that lower the distance (viewdistctl.lua): a step down, an undone climb, a futile
// run's return that found the descent's gains real.
export const LOWERING = new Set(['down', 'up-undone', 'futile-paid']);

// A sample's mirror, noted once per lowering: keyed by its d<downs> count (each lowering decision
// adds one), so the later samples of the same lowering -- whose estimate has moved on while the
// decision still reads "down" -- are not taken for lowerings of their own (644b6c49: five
// "lowered" entries for one step). Returns the entry when it is new.
export function noteLowering(lowered, at, raw) {
  const w = parseWhy(raw);
  if (!w || !LOWERING.has(w.why) || lowered.some((x) => x.downs === w.downs)) return null;
  const e = { at, raw, ...w };
  lowered.push(e);
  return e;
}

// The verdict for a distance under the ceiling at the end of the wait. `lowered` holds the
// lowering decisions the samples caught ({ why, frameMs, lowMs, downs }); the last mirror's l field
// covers the one they missed. A lowering's frames are its l field when the engine mirrors it (the
// estimate the decision was taken on), else the sample's estimate. Each is judged against the line
// its decision lowers at: a step down ('down') over lineMs, anything else over the target.
// -> { kind: 'capacity' | 'edge' | 'controller', reason }
export function classify(why, lowered, targetMs = TARGET_MS, lineMs = DOWN_LINE_MS) {
  const w = parseWhy(why);
  // one per lowering: entries of the same d count are one decision (the first caught it nearest)
  const once = lowered.filter((l, i) => l.downs === undefined || lowered.findIndex((x) => x.downs === l.downs) === i);
  const frames = once.map((l) => ({ why: l.why, ms: l.lowMs ?? l.frameMs }));
  if (w && w.lowMs !== null && !lowered.some((l) => l.downs === w.downs)) {
    frames.push({ why: LOWERING.has(w.why) ? w.why : null, ms: w.lowMs });
  }
  if (frames.length > 0) {
    const list = (fs) => fs.map((f) => f.ms).join(', ');
    const fault = frames.filter((f) => f.ms <= targetMs);
    if (fault.length > 0) {
      return { kind: 'controller', reason: `lowered on frames at or under the ${targetMs} ms target (${list(fault)} ms): the controller held it down` };
    }
    const edge = frames.filter((f) => f.why === 'down' && f.ms <= lineMs);
    if (edge.length > 0) {
      return { kind: 'edge', reason: `stepped down on frames over the ${targetMs} ms target but inside the 10% band (${list(edge)} ms, not over ${lineMs} ms): the controller before OT3-978's band stepped down there, one with it holds the distance (rebake; from an engine with the band, the controller's fault)` };
    }
    return { kind: 'capacity', reason: `lowered on frames over the line it lowers at (${list(frames)} ms; a step down over ${lineMs} ms, the ${targetMs} ms target + 10%; an undone climb over ${targetMs} ms): this box cannot hold the ceiling at 50 fps` };
  }
  if (w && w.downs === 0) return { kind: 'controller', reason: 'never lowered (d0), yet under the ceiling: it started under it and never climbed' };
  // an engine without the l field, every step down before the first sample: the estimate now
  if (w && w.frameMs > targetMs) {
    return { kind: 'capacity', reason: `frames still over the ${targetMs} ms target (${w.frameMs} ms; this engine does not mirror the frames it lowered on): this box cannot hold the ceiling at 50 fps` };
  }
  return { kind: 'controller', reason: `lowered, and the frames are under the ${targetMs} ms target now (${w ? `${w.frameMs} ms` : 'no estimate'}) without its having climbed back: the controller held it down` };
}

// What else the box was doing (the frame time is the verdict): run-harness.sh hands the lane count
// and each lane's CPU cap to the container; the load average is the host's (not namespaced).
function hostLoad() {
  const l = os.loadavg();
  return `lanes ${process.env.HARNESS_LANES || '?'}, lane cpus ${process.env.HARNESS_CPUS || '?'} of ${os.cpus().length}, load ${l.map((x) => x.toFixed(1)).join(' ')}`;
}

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  mkdirSync(OUT, { recursive: true });
  ctx.log(`host: ${hostLoad()}`);
  ctx.log(`S994_QUERY: ${QUERY ? `&${QUERY}` : '(none)'}`);
  if (Number(process.env.HARNESS_LANES || 1) > 1) {
    ctx.log(`WARNING: s994 runs beside ${Number(process.env.HARNESS_LANES) - 1} other lane(s): their clients are frame time here; run it alone (HARNESS_LANES=1, an idle box) before reading a capacity verdict`);
  }
  const failures = [];
  for (const tier of TIERS) {
    const ceiling = CEILING[tier];
    assert.ok(ceiling, `unknown tier ${tier}`);
    const c = await ctx.launchClient(`far-${tier}`, `&tier=${tier}${QUERY ? `&${QUERY}` : ''}`, BOOT);
    await c.dismissTour();
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled').catch(() => {});
    const read = async () => JSON.parse(await c.eval(`JSON.stringify({
      vd: Number(window.omw.state.viewDistance || 0),
      why: String(window.omw.state.viewDistanceWhy || ''),
      terrain: window.__omwTerrainStats || null })`));
    let firstAtCeiling = null;
    let last = null;
    const lowered = [];
    const frameMs = [];
    for (let s = 0; s <= WAIT_S; s++) {
      last = await read();
      noteLowering(lowered, s, last.why);
      frameMs.push(parseWhy(last.why)?.frameMs ?? NaN);
      if (last.vd >= ceiling && firstAtCeiling === null) firstAtCeiling = s;
      if (last.vd < ceiling) firstAtCeiling = null; // the first second of the final run at the ceiling
      if (s < WAIT_S) await ctx.sleep(1000);
    }
    const t = last.terrain;
    ctx.log(`${tier}: view distance ${last.vd} (ceiling ${ceiling}), at the ceiling from ${firstAtCeiling === null ? 'never' : `${firstAtCeiling} s`}; controller "${last.why}"; terrain ${t ? `vd ${t.viewDistance}, ${t.entries} chunks, ${t.rebuilds} rebuilds, ${t.builds} builds in ${t.buildMs} ms` : 'not published'}`);
    ctx.log(`${tier}: frames p50 ${framePct(frameMs, 0.5)} ms p95 ${framePct(frameMs, 0.95)} ms over ${frameMs.filter(Number.isFinite).length} s (controller estimate)`);
    for (const l of lowered) ctx.log(`${tier}:   lowered by +${l.at} s: "${l.raw}"`);
    ctx.log(`${tier}: host at the verdict: ${hostLoad()}`);

    const pose = JSON.parse(await c.eval('window.omw.state.pose||"null"'));
    if (pose) {
      await c.eval(`window.omw.send('face:${Math.round(pose.x - 9000)},${Math.round(pose.y + 1500)},${Math.round(pose.z + 100)}'); 1`);
      await ctx.sleep(3000);
      const path = join(OUT, `${tier}-coast.png`);
      await c.frameStats(undefined, path).catch(() => null);
      ctx.log(`${tier}: west across the bay -> ${path}`);
    }
    await c.close?.();

    if (!t) {
      failures.push(`${tier}: the engine published no terrain view (globalThis.__omwTerrainStats): an engine without OT3-978, rebake`);
      continue;
    }
    if (last.vd < ceiling) {
      const v = classify(last.why, lowered);
      const msg = `${tier}: the far shore is not drawn ${WAIT_S} s after arrival: view distance ${last.vd} under the ceiling ${ceiling} ("${last.why}")`;
      if (v.kind !== 'controller' && process.env.S994_CAPACITY_OK === '1') {
        ctx.log(`${msg} -- ${v.reason}; passing (S994_CAPACITY_OK=1)`);
        continue;
      }
      failures.push(v.kind === 'controller'
        ? `${msg}; ${v.reason}`
        : `${msg}; ${v.kind === 'edge' ? 'an edge' : 'a capacity'} verdict: ${v.reason} (${hostLoad()}; S994_CAPACITY_OK=1 to accept)`);
      continue;
    }
    if (t.viewDistance < ceiling) failures.push(`${tier}: the engine's terrain view distance ${t.viewDistance} is under the live ${last.vd}`);
  }
  if (failures.length) assert.fail(failures.join('\n'));
}
