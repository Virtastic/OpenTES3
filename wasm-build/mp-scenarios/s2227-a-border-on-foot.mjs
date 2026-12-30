// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2227 (OT3-3248): A CELL BORDER CROSSED ON FOOT, AND THE SECONDS BEFORE IT. A measurement, not a gate: it SKIPS unless MEASURE_ON=1.
// The engine changes its nine cells 1,024 units past the line on the map (Scene::getNewGridCenter), and makes the ground and the merged
// statics of the next nine when the point a second ahead of the player is there. Before OT3-3248 all of that was one frame.
//
// One client on MEASURE_TIER (low) runs to and fro over the line between -6,-3 and -6,-2 (Bitter Coast, dry, nothing in the way): a first round with the processor as it is, which
// fetches the files, then S2227_ROUNDS (2) rounds with it slowed MEASURE_THROTTLE (4) times. The same in a second, empty browser with
// ?terrainsteps=0 (S2227_PASSES='|terrainsteps=0': the page query of each pass, divided by |; '|gridsteps=1': a new cell a frame,
// OT3-3253, off). Clear sky, noon, the clock stands still.
// Per crossing: the longest frame in the AHEAD_S seconds before the grid changes, the frame of the change itself, the longest in the two
// seconds after, the milliseconds that waited for files, and the engine's own line ([cell] load to=, thirteen parts).
// RESULT, one line a pass: medians and the worst. NOT JUDGED: a border not reached, or another hour. Nothing about speed is asserted.
// LIMITS: the slowing touches the main thread only, not the page's workers or the graphics card. The passes run one after the other: as
// shipped comes first; a crossing that waited for files is marked and left out of the medians.
//
//   MEASURE_ON=1 HARNESS_RENDERER=webgpu HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS="s2227" bash ci/jenkins/run-harness.sh
//
// Needs an engine with test hooks (snapto:, face:, walk:, rest:, mwscript:). Unrun at commit time.
import assert from 'node:assert/strict';
import { measuring, num, quantile, writeResult } from './_measure.mjs';
import { BOOT, RETAIL } from './_phase.mjs';
import { draftMissing } from './_draft.mjs';
import { poseOf, toughen } from './_journey.mjs';
import { forceWeather, hourStill, pinHour } from './_fixedpose.mjs';
import { SERVER_RULES, WEATHER } from '../look-ab.mjs';

export const managedPeer = true;
export const timeoutMs = 10 * 60_000;
export const serverRules = SERVER_RULES;

const TIER = /^(low|mid|high)$/.test(process.env.MEASURE_TIER ?? '') ? process.env.MEASURE_TIER : 'low';
const THROTTLE = num('MEASURE_THROTTLE', 4), ROUNDS = num('S2227_ROUNDS', 2);
export const PASSES = (process.env.S2227_PASSES ?? '|terrainsteps=0').split('|').map((q) => q.trim().replace(/^[?&]+/, ''));
export const PAST = 1024, AHEAD_S = 6, STALL_MS = 20, PARTS_MS = 2_000;
/** The lane: it runs along `axis` over the line at `line`; `at` is its other coordinate, `z` the ground on the line (server/test/s2227plan.test.ts checks both). */
export const LANE = { axis: 'y', line: -16384, at: -47872, z: 384, region: 'Bitter Coast Region' };
const HOUR = 12, LEG_CAP_S = 40;
export const CELL_LINE = /\[cell\] load to=(\S+) ms=(\d+) (.*)/;

/** On the page, every frame: [now, ms since the last, grid loads so far and the parts before them (?gridsteps=1), ms waited for files so far]. */
const REC = `(function(){ if (window.__s2227) return 1; var f = window.__s2227 = [], last = 0;
  (function tick(t){ var S = window.StreamFS && StreamFS.stats ? StreamFS.stats() : {}, C = globalThis.__omwCross || {};
    if (last) f.push([Math.round(t), Math.round((t - last) * 10) / 10, (C.n || 0) + (C.parts || 0), Math.round(S.stallMs || 0)]);
    last = t; if (f.length > 20000) f.splice(0, 5000); requestAnimationFrame(tick); })(performance.now()); return 1; })()`;

/** One leg's rows -> its crossing, or null when the grid never changed. A frame's length is in the row after it: the engine's frame may
 *  run before or after this recorder's, so the change is in the row where the number rises or in the next. With ?gridsteps=1 (OT3-3253)
 *  the number rises once a part, `parts` times in PARTS_MS at most: the change is then the longest of those frames. Pure. */
export function crossingOf(rows) {
  const i = rows.findIndex((r, k) => k > 0 && r[2] > rows[k - 1][2]);
  if (i < 0) return null;
  let last = i, parts = 1;
  for (let k = i + 1; k < rows.length && rows[k][0] <= rows[i][0] + PARTS_MS; k++) if (rows[k][2] > rows[k - 1][2]) { last = k; parts++; }
  const longer = (k) => (rows[k + 1] && rows[k + 1][1] > rows[k][1] ? k + 1 : k);
  const j = parts > 1 ? i : longer(i), end = longer(last);
  const before = rows.slice(0, j).filter((r) => r[0] >= rows[i][0] - AHEAD_S * 1000), after = rows.slice(end + 1).filter((r) => r[0] <= rows[end][0] + 2000);
  const max = (l) => l.reduce((m, r) => Math.max(m, r[1]), 0);
  return { ahead: max(before), change: max(rows.slice(j, end + 1)), parts, after: max(after), usual: before.length ? quantile(before.map((r) => r[1]), 0.5) : null,
    stallMs: rows[rows.length - 1][3] - rows[0][3], frames: before.length };
}

/** The crossings of a pass -> what its RESULT line says; those that waited for files are counted, not measured. Pure. */
export function passOf(crossings, wanted) {
  const got = crossings.filter(Boolean), clean = got.filter((c) => c.stallMs < STALL_MS);
  const of = (k) => (clean.length ? { median: quantile(clean.map((c) => c[k]), 0.5), worst: Math.max(...clean.map((c) => c[k])) } : null);
  return { judged: got.length === wanted && clean.length > 0, crossed: got.length, wanted, waited: got.length - clean.length, ahead: of('ahead'), change: of('change'), after: of('after'), usual: of('usual') };
}

const spot = (d) => (LANE.axis === 'x' ? [LANE.line + d, LANE.at] : [LANE.at, LANE.line + d]);
const along = (p) => (LANE.axis === 'x' ? p.x : p.y) - LANE.line;

async function onePass(ctx, query, k) {
  const c = await ctx.launchClient(`border-${k}`, `&tier=${TIER}${query ? `&${query}` : ''}`, BOOT);
  try {
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled');
    await c.dismissTour().catch(() => {});
    await toughen(ctx, c, 1); // the coast has beasts
    const clock = await pinHour(ctx, c, HOUR);
    const sky = await forceWeather(ctx, c, [LANE.region], WEATHER.clear); // before the way there: it needs somebody of Seyda Neen
    const [x, y] = spot(PAST + 600);
    await c.cmd(`snapto:${x},${y},${LANE.z + 200}`);
    await c.waitFor(`(function(){ var p = JSON.parse(window.omw.state.pose||"null"); return !!p && Math.hypot(p.x - ${x}, p.y - ${y}) < 300; })()`, 60_000, 'at the start of the lane');
    await ctx.sleep(8_000);
    await c.eval(REC);
    const leg = async (dir) => {
      const lines0 = c.logMatches(CELL_LINE).length, n0 = Number(await c.eval('(globalThis.__omwCross||{}).n||0'));
      const t0 = Number(await c.eval('performance.now()')), end = Date.now() + LEG_CAP_S * 1000;
      const [tx, ty] = spot(dir * 12_000);
      let p = await poseOf(c), crossed = false;
      while (!crossed && Date.now() < end) { // said again every four seconds: the first can be lost, and a stone turns the walker
        await c.cmd(`face:${tx},${ty},${Math.round(p.z + 100)}`);
        await c.cmd('walk:0,1,5000:run');
        for (let i = 0; i < 16 && !crossed; i++) { await ctx.sleep(250); crossed = Number(await c.eval('(globalThis.__omwCross||{}).n||0')) > n0; }
        p = (await poseOf(c)) ?? p;
      }
      await ctx.sleep(2_500);
      await c.cmd('walk:0,0,1');
      const rows = JSON.parse(await c.eval(`JSON.stringify(window.__s2227.filter(function(r){ return r[0] >= ${t0}; }))`));
      const got = crossed ? crossingOf(rows) : null, at = await poseOf(c);
      const line = c.logMatches(CELL_LINE).slice(lines0).map((l) => CELL_LINE.exec(l)?.[0]).filter(Boolean).join(' | '); // a line a part
      ctx.log(`  ${query || 'as shipped'} ${dir < 0 ? '->' : '<-'} ${got ? JSON.stringify(got) : `NOT CROSSED, ${Math.round(along(at ?? p))} from the line`} ${line}`);
      return got && { ...got, line: line || null };
    };
    for (const dir of [-1, 1]) await leg(dir); // fetches the files; not counted
    await c.cdp('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
    await ctx.sleep(3_000);
    const crossings = [];
    for (let i = 0; i < ROUNDS; i++) for (const dir of [-1, 1]) crossings.push(await leg(dir));
    const late = clock.problem ?? await hourStill(c, clock, HOUR);
    const out = { query, ...passOf(crossings, ROUNDS * 2), sky, clock: late, crossings };
    if (late) out.judged = false;
    return out;
  } finally {
    try { c.close(); } catch { /* gone */ }
  }
}

const say = (v) => (v ? `${Math.round(v.median)} (worst ${Math.round(v.worst)})` : '-');

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1; docs/MEASUREMENTS.md)'); return; }
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (draftMissing(ctx, 'openmw/apps/openmw/mwworld/cellpreloader.cpp', 'terrainsteps', 'the ground ahead in steps (OT3-3248)')) return;
  const passes = [];
  for (const [k, query] of PASSES.entries()) {
    const p = await onePass(ctx, query, k);
    passes.push(p);
    const file = writeResult(`measure-border-${TIER}`, { measure: 'border-on-foot', ticket: 'OT3-3248', tier: TIER, throttle: THROTTLE, lane: LANE, passes }); // each time: a run cut off keeps the first
    ctx.log(`RESULT ${k + 1} of ${PASSES.length}, ${query || 'as shipped'}, tier ${TIER}, processor ${THROTTLE}x slower: ${p.judged ? '' : 'NOT JUDGED: '}`
      + `${p.crossed} of ${p.wanted} crossed, ${p.waited} waited for files${p.clock ? `, ${p.clock}` : ''}; ms, median: usual frame ${say(p.usual)}, longest of the ${AHEAD_S} s before ${say(p.ahead)}, the change ${say(p.change)}, after ${say(p.after)} -> ${file}`);
  }
  assert.ok(passes.every((p) => p.judged), `NOT JUDGED: ${passes.filter((p) => !p.judged).map((p) => `${p.query || 'as shipped'} ${p.crossed}/${p.wanted}`).join(', ')}`);
}
