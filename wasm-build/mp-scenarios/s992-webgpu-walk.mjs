// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s992 (OT3-966, WG6 acceptance): THE WEBGPU WALK. Two retail players at night: Seyda Neen, across
// a region line on foot, the silt strider to Balmora, through a real door into an interior and
// back out, the second player watching the first move the whole way. Run once per renderer by the
// harness (HARNESS_RENDERER=both: a webgl2 pass, then a webgpu pass on the same OMW_WEBGPU=1
// engine), so the same walk is shot side by side.
//
// The walk (places and views: wasm-build/webgpu-walk.mjs, pinned by server/test/webgpu-walk.test.ts):
//   0. A (the walker) and B (the watcher) boot retail in Seyda Neen and party up; each gets a
//      purse for the fare. The world clock is frozen ([time] scale = 0) and each character rests
//      to NIGHT_HOUR (23, S992_HOUR; rest: is the character's own clock and [rules] restSky =
//      "personal" keeps all of it, look-ab.mjs SERVER_RULES, s990); the weather is
//      forced Clear in the three regions the walk crosses (ChangeWeather on Fargoth through
//      mwscript:, s990; S992_WEATHER=0 leaves the sky) so both passes see the same sky, and the
//      walk waits until each client's engine DRAWS Clear (_webgpuab.mjs awaitSky on the OT3-249
//      skyWeather mirror, S992_SKY_S, default 180 s; on webgpu-b7c6786 the WebGL2 pass joined while
//      the Bitter Coast turned to Rain, the Clear queued behind it, and a fixed 60 s wait shot its
//      views in the rain beside WebGPU's stars; S992_WEATHER_S is only the fallback on an engine
//      without the mirror). While it waits, a client whose engine heads for another weather gets
//      Clear forced again in the region it stands in, at most every 30 s (OT3-1021: on 88b3e8a1
//      walk-a drew Cloudy, settled, for six minutes with Clear filed: a shared apply queued behind
//      the force; world.lua now claims and holds the character's own weather itself). Both clients pin the tier's ceiling view distance ('vdpin:max',
//      _fixedpose.mjs pinViewDistance, OT3-1008: free, each renderer fogs at the distance its own
//      frame time earned). The page's top-centre notes (the pointer-lock hint) are hidden for the
//      shots: HTML over the canvas, not a renderer's output (webgpu-walk.mjs HIDE_PAGE_NOTES).
//      Each sees a puppet of the other.                                            view seyda-street
//   1. ON FOOT ACROSS A REGION LINE: A snaps into -2,-8 (Bitter Coast) just south of the cell edge,
//      B into -2,-7 (Ascadian Isles); A turns north and runs (walk:...:run) until it is in -2,-7.
//      Asserted: A's cell is -2,-7, the server logged player.cell_change for A into -2,-7, A's
//      region mirror changed, and B's puppet of A moved with A and converged on A's pose.
//                                                                 views region-watch, region-south
//   2. BY SILT STRIDER: both back at the spawn; A opens Darvame Hleran's Travel window and a real
//      click takes the first destination (s181/s407): the Balmora port, -3,-3. B is offered to
//      follow (the party toast) and answers yes on B's own fare (s407). Asserted: both in -3,-3,
//      the server logged both cell changes, B has a puppet of A there; the hour is pinned again
//      (the trip moves the clock). A walks on into Balmora and B's puppet of A follows.
//      The follow lands B on A's very spot, where B's copy of A cannot stand (B's own body is
//      there): every convergence first has the mover step off the watcher's spot (OT3-1006,
//      stepOffWatcher; on 0ed264dd the copy was held 72 u off and the check failed).
//                                                                views balmora-port, balmora-watch
//   3. THROUGH A REAL DOOR: A and then B walk into Caius Cosades' house (enterDoor: the snap to
//      the house's own exit destination, then door:enter, s444). Asserted: both inside, the
//      server logged A's cell change into it, B has a puppet of A indoors and it converges after
//      A walks. The indoor walk tries headings until one moves A (back towards the door first,
//      the way A just came; on 833e1eaf it went straight on into the north wall and moved 0.1 u
//      on both renderers). A goes back out through the door (the cell is exterior again).
//                                                     views interior, interior-watch, balmora-street
// Every view is a FIXED ABSOLUTE CAMERA (webgpu-walk.mjs VIEWS/SPOTS, s990's way since 86efbfbb):
// both clients in first person with the idle vanity orbit off (_fixedpose.mjs setupCamera); the
// other client snapped to the view's subject spot first; the shooter snapped to the view's spot
// (indoors: the door's arrival spot, only checked) and turned to its yaw/pitch, READ BACK from the
// pose mirror until look-ab.mjs poseCheck passes, and read again right before the shot (a drift is
// a failure). On 833e1eaf the views were aimed relative to wherever each pass's walk had left the
// bodies, so no pair was the same camera.
// At each view, after S992_SPOT_SETTLE_S (4 s): a PNG wasm-build/harness-out/webgpu-walk/
// <renderer>-<view>.png, then S992_SAMPLE_S (5 s) of displayed frame times (rAF deltas, Chrome's
// frame cap off unless S992_UNCAPPED=0) -> p50/p95, and the engine's own 1 s mean (__frameMs).
// Each pass writes <renderer>.json (its views, frame times, the engine stamp: play/openmw.wasm's
// size and mtime). When both passes are on record for the same engine, the pass that ends second
// diffs each view's pair (wasm-build/image-diff.mjs: ssim, share of perceptually different
// pixels, a heat map diff-<view>.png) and writes index.html, a contact sheet (WebGL2 | WebGPU |
// difference per view) for the coordinator to judge BY EYE: fog and lights. The ssim is not a
// verdict; the pair checks below are.
//
// FAILS, on both passes: a movement fact above; a view that is not a rendered scene (black, white,
// one colour; a night exterior may be darker and is judged one colour at 5 bits a channel,
// webgpu-walk.mjs isScene, OT3-966); the client on the other renderer; an exterior view whose sky
// is not drawn Clear within S992_SKY_S; a view distance that does not pin.
// FAILS, on the pass that pairs (the second): a pair shot under two skies or at two view
// distances (not the same picture), or WebGPU drawing more missing-texture magenta than WebGL2
// (image-diff.mjs warningMagenta: OpenMW's warning image is (255,0,255); webgpu-walk.mjs
// pairVerdict). ssim / differing share fail only with S992_PARITY_GATE=1 (s989's thresholds).
// FAILS, on the WebGPU pass only: any "[gpu] error type=" line (a validation error: a frame's
// command buffer or pass thrown away, s988); any "[gpu] ... not recorded" line (something WebGL2
// draws that the WebGPU recording skips); "[gpu] device lost"; the renderer decision re-read at
// the end of the walk failing gpu-modes.mjs rendererVerdict (fell back to WebGL2 mid-walk,
// a software adapter, or not HARNESS_GPU_VENDOR's GPU: OT3-960); frames dropped at any view (the
// device not running, or more than S992_MAX_DROP (10 %) of the window's animation frames
// presenting no WebGPU frame: Module._omw_webgpu_frames against the rAF ticks). The WebGPU pass
// also logs, per view, the last "[gpu] frame N: draws= skipped= ..." counters line (not judged).
//
// Run it (after an OMW_WEBGPU=1 TEST_HOOKS=1 engine bake tagged morrowind:webgpu-<tag>, and the
// tier2 peer; the WEBGPU=1 harness image is built by run-harness.sh for HARNESS_RENDERER=both):
//   SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:webgpu-<tag> PEER_TAG=openmw-mp:tier2 \
//     HARNESS_RENDERER=both HARNESS_GPU=intel SCENARIOS="s992" LOG=<file> bash ci/jenkins/run-harness.sh
// Then open wasm-build/harness-out/webgpu-walk/index.html. A single pass (HARNESS_RENDERER=webgpu)
// runs the walk and its WebGPU checks and pairs with a webgl2 pass already on record for the
// same engine, if any.
//
// RETAIL DATA REQUIRED (Seyda Neen's caravaner, Balmora, the door); a TEST_HOOKS engine (snapto:,
// door:enter, rest:, mwscript:, walk:, face:); the managed sim peer follows the players.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOOT, RETAIL, STEP, partyUp, srvEvents, waitSrv } from './_phase.mjs';
import { cellOf, countOf, poseOf, snapTo, throughDoor, uiModeOf, withEvidence } from './_dayone.mjs';
import { enterDoor } from './_journey.mjs';
import { runLine } from './_trib.mjs';
import { blackLand, compareImages, decodePng, diffImage, encodePng, parityVerdict, sceneStats, warningMagenta } from '../image-diff.mjs';
import { frameSummary } from '../renderer-ab.mjs';
import { SERVER_RULES, poseCheck, restHoursTo } from '../look-ab.mjs';
import { pinViewDistance, poseNow, reachPose, setupCamera, snapToSpot, viewDistNow } from './_fixedpose.mjs';
import { awaitSky } from './_webgpuab.mjs';
import { lookIntoBlack, withProbe } from './_blackprobe.mjs';
import { SKY_ARRIVE_S } from '../webgpu-accept-sky.mjs';
import { RENDERER_EXPR, rendererVerdict, requiredVendor, webgpuMode } from '../gpu-modes.mjs';
import { CLEAR, GPU_COUNTERS_RE, HIDE_PAGE_NOTES, NIGHT_HOUR, PLACES, SPOTS, VIEWS, WALK_REGIONS, contactSheet, dropVerdict,
  gpuFaults, isScene, onOwnSpot, pairManifests, pairVerdict, shotFile, stepOffPoint, viewNamed } from '../webgpu-walk.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', 'webgpu-walk');
const num = (k, d) => (Number.isFinite(Number(process.env[k])) && process.env[k] !== '' && process.env[k] !== undefined ? Number(process.env[k]) : d);
const HOUR = num('S992_HOUR', NIGHT_HOUR);
const SPOT_SETTLE_S = num('S992_SPOT_SETTLE_S', 4);
const SAMPLE_S = num('S992_SAMPLE_S', 5);
const WEATHER_S = num('S992_WEATHER_S', 60); // only on an engine without the skyWeather mirror (OT3-249)
const SKY_S = num('S992_SKY_S', SKY_ARRIVE_S);
const PARITY_GATE = process.env.S992_PARITY_GATE === '1';
const MAX_DROP = num('S992_MAX_DROP', 0.1);
const UNCAPPED = process.env.S992_UNCAPPED !== '0';
const WEATHER_ON = process.env.S992_WEATHER !== '0';
// S992_QUERY (OT3-1450, OT3-1526): page switches appended to both clients' URLs for an A/B, e.g.
// 'atlas=0' (batch item 42, proves 281a3556c) or 'mapdraw=4&mapmsaa=1' (item 20). A leading '?' or
// '&' is optional. Logged in the pass line and recorded as `query` in webgpu-walk/<renderer>.json.
// Empty: the page as shipped.
const RAW_Q = (process.env.S992_QUERY ?? '').trim().replace(/^[?&]+/, '');
export const QUERY = RAW_Q ? `&${RAW_Q}` : '';
// S992_BLACKPROBE=1: a WebGL2 picture with black land is looked into on the spot, draw by draw (wasm-build/black-probe.mjs).
const BLACK_PROBE = process.env.S992_BLACKPROBE === '1';
const PURSE = 200;
const CONVERGE_EPS = 64; // units: puppet steering + render delay + 2 Hz mirrors (s10 uses 48 on the flat)

export const windowSize = process.env.S992_WINDOW || '1280,720';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;
// The clock frozen, and a rest kept whole on the rester's own sky ([rules] restSky = "personal",
// look-ab.mjs SERVER_RULES, OT3-979): under the shipped "shared" rule a rest of less than a day is
// filed as a personal offset the sky slews back from, so B read "hour 9 -> 9.02 (want 23)" on 833e1eaf.
export const serverRules = SERVER_RULES;

const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, (p.z ?? 0) - (q.z ?? 0));
const errMsg = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 400);
const puppetExpr = (id) => `!!(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(id)}])`;
const puppetOf = async (c, id) => JSON.parse(await c.eval('window.omw.state.puppets||"{}"'))[id] || null;
const regionOf = async (c) => String(await c.eval('window.omw.state.region||""'));
const CELL_EVENT_RE = /player\.cell_change|conn\.(cell_change_refused|move_refused|move_implausible|far_travel_flood)|party\./;

// Displayed frames over a window, and (on WebGPU) the frames the engine presented over the same
// window and the device state at its end: the input of dropVerdict.
const SAMPLE = (ms) => `new Promise(function(r){var d=[],last=null,end=performance.now()+${ms};`
  + 'var M=window.Module,g=(M&&M._omw_webgpu_frames)?function(){return Number(M._omw_webgpu_frames());}:null,f0=g?g():null;'
  + 'function f(t){if(last!==null)d.push(+(t-last).toFixed(3));last=t;if(t<end)requestAnimationFrame(f);else r(JSON.stringify({d:d,'
  + 'presented:g?g()-f0:null,state:(M&&M._omw_webgpu_state)?Number(M._omw_webgpu_state()):null,engineMs:Number(window.__frameMs||0)}));}'
  + 'requestAnimationFrame(f);})';

function engineStamp() {
  try { const s = statSync(join(ROOT, 'play', 'openmw.wasm')); return `${s.size}-${Math.round(s.mtimeMs)}`; } catch { return null; }
}

async function pinHour(ctx, c) {
  const hourOf = async () => Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"').catch(() => '{}')) || '{}').gameHour);
  const h0 = await hourOf();
  const rest = restHoursTo(h0, HOUR);
  if (rest > 0) {
    await c.cmd(`rest:${rest}`);
    await c.waitFor(`(function(){var h=Number(JSON.parse(window.omw.state.gameTime||"{}").gameHour);var d=(((h-${HOUR})%24)+24)%24;return d<0.5||d>23.5;})()`,
      20_000, `${c.name}: the clock reached hour ${HOUR}`).catch(() => {});
  }
  const h1 = await hourOf();
  const d = (((h1 - HOUR) % 24) + 24) % 24;
  ctx.log(`  ${c.name}: hour ${h0} -> ${h1} (want ${HOUR})`);
  return { h0, h1, ok: d < 0.75 || d > 23.25 };
}

async function forceClear(ctx, c) {
  const filed = [];
  for (const region of WALK_REGIONS) {
    try {
      await runLine(ctx, c, 'fargoth', `ChangeWeather "${region}" ${CLEAR}`);
      const mark = `w:${region.toLowerCase()}=${CLEAR}`;
      await c.waitFor(`String(window.omw.state.weatherOverrides||"").split(",").indexOf(${JSON.stringify(mark)}) >= 0`, 30_000, `${c.name}: ${mark} filed`);
      filed.push(region);
    } catch (e) {
      ctx.log(`  ${c.name}: Clear in ${region} not filed (the two passes may see different skies): ${errMsg(e)}`);
    }
  }
  return filed;
}

/**
 * OT3-1021: Clear forced again in the region the client stands in (awaitSky's reforce, when the
 * engine is heading for another weather): on 88b3e8a1 walk-a had Clear filed in all three regions
 * and drew the Bitter Coast's Cloudy, settled, for six minutes, because a shared apply had queued
 * Cloudy behind the forced Clear. A region the walk does not force is said, not guessed.
 */
async function reforceClear(ctx, c, sky) {
  const here = await regionOf(c);
  const region = WALK_REGIONS.find((r) => r.toLowerCase() === here.toLowerCase());
  ctx.log(`  ${c.name}: the sky heads for weather ${sky?.next ?? sky?.current} in ${here || '(no region)'}: Clear forced again`
    + `${region ? '' : ` (not a region the walk forces: ${WALK_REGIONS.join(', ')})`}`);
  await runLine(ctx, c, 'fargoth', `ChangeWeather "${region ?? here}" ${CLEAR}`);
}
const skyWait = (ctx, c) => awaitSky(ctx, c, CLEAR, { timeoutS: SKY_S, reforce: (sky) => reforceClear(ctx, c, sky) });

async function fillPurse(ctx, c) {
  await c.evalAsync(`Promise.all(Array.from({ length: ${PURSE} }, () => window.omw.send('give:gold_001'))).then(() => 'sent')`);
  let gold = 0;
  for (let i = 0; i < 30 && gold < PURSE; i++) { gold = await countOf(c, 'gold_001'); if (gold < PURSE) await ctx.sleep(500); }
  assert.ok(gold >= PURSE, `${c.name}'s purse never arrived (${gold} gold)`);
  await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `the server acknowledged ${c.name}'s purse`);
}

/**
 * OT3-1006: the mover steps off the watcher's own spot (webgpu-walk.mjs onOwnSpot): the watcher's
 * copy of the mover is held a body's width off there (puppet.lua MY_SPOT), so a convergence judged
 * on it says nothing about the stream. The party follow put B on A's very spot at the Balmora port
 * (0ed264dd: 72.1 u, best 69.7, for 30 s). Up to four headings (stepOffPoint), each logged.
 */
async function stepOffWatcher(ctx, watcher, mover, id, what) {
  for (let k = 0; k < 4; k++) {
    const [pw, pm, pp] = [await poseOf(watcher), await poseOf(mover), await puppetOf(watcher, id)];
    if (!onOwnSpot(pw, pm)) return k;
    const to = stepOffPoint(pw, pm, pp, k);
    ctx.log(`  ${what}: ${mover.name} stands on ${watcher.name}'s spot (${Math.hypot(pw.x - pm.x, pw.y - pm.y).toFixed(0)} u apart`
      + `${pp ? `, the copy held ${Math.hypot(pp.x - pm.x, pp.y - pm.y).toFixed(0)} u off` : ''}): steps off towards ${to.x},${to.y}`);
    await mover.eval(`window.omw.send('face:${to.x},${to.y},${Math.round(pm.z + 100)}'); 1`);
    await ctx.sleep(600);
    await mover.cmd('walk:0,1,1200');
    await ctx.sleep(1800);
  }
  const [pw, pm] = [await poseOf(watcher), await poseOf(mover)];
  if (onOwnSpot(pw, pm)) ctx.log(`  ${what}: ${mover.name} is still on ${watcher.name}'s spot after four headings`);
  return 4;
}

/** The watcher has a puppet of the mover and it sits on the mover's real pose. */
async function puppetConverges(ctx, watcher, mover, id, what, timeoutMs = 30_000) {
  await watcher.waitFor(puppetExpr(id), 60_000, `${watcher.name} has a puppet of ${mover.name} (${what})`);
  await stepOffWatcher(ctx, watcher, mover, id, what);
  const until = Date.now() + timeoutMs;
  let err = Infinity, best = Infinity;
  while (Date.now() < until) {
    const [pm, pp] = [await poseOf(mover), await puppetOf(watcher, id)];
    if (pm && pp) { err = dist(pm, pp); best = Math.min(best, err); if (err < CONVERGE_EPS) break; }
    await ctx.sleep(400);
  }
  ctx.log(`  ${what}: ${watcher.name}'s puppet of ${mover.name} is ${err.toFixed(1)} u off (best ${best.toFixed(1)})`);
  assert.ok(err < CONVERGE_EPS, `${what}: ${watcher.name}'s puppet of ${mover.name} did not converge (${err.toFixed(1)} u, eps ${CONVERGE_EPS}): the mover's positions did not reach the watcher through the server`);
  return err;
}

/**
 * The mover walks `ms` while the watcher looks on: the puppet moves with it and converges.
 * `headings` are tried in order until one moves the mover more than 60 u, each logged: a heading
 * is { dir: 'dx,dy' (walk: in the body's frame: 0,1 forward, 0,-1 back, 1,0 right), face?: a
 * point to turn to first, why }. An interior has walls the walk cannot know about: on 833e1eaf
 * the indoor walk went straight on from where the first steps had ended against the north wall of
 * Caius Cosades' house and moved 0.0/0.1 u on BOTH renderers (the screenshot shows the wall).
 */
async function walkWatched(ctx, mover, watcher, id, ms, what, { mode = '', headings = [{ dir: '0,1', why: 'forward' }] } = {}) {
  const tried = [];
  for (const h of headings) {
    if (h.face) {
      const p = await poseOf(mover);
      await mover.eval(`window.omw.send('face:${Math.round(h.face.x)},${Math.round(h.face.y)},${Math.round((p?.z ?? 0) + 100)}'); 1`);
      await ctx.sleep(600);
    }
    const [p0, q0] = [await poseOf(mover), await puppetOf(watcher, id)];
    await mover.cmd(`walk:${h.dir},${ms}${mode ? `:${mode}` : ''}`);
    await ctx.sleep(ms + 600);
    const p1 = await poseOf(mover);
    const walked = p0 && p1 ? dist(p0, p1) : 0;
    tried.push(`${h.why} (${h.dir}): ${walked.toFixed(1)} u`);
    ctx.log(`  ${what}: ${mover.name} walked ${h.why} (walk:${h.dir}) ${walked.toFixed(1)} u`);
    if (walked <= 60) continue;
    // The walk's own measure, BEFORE puppetConverges: its stepOffWatcher (OT3-1006) moves the mover
    // off the watcher's spot, and on 1d7e11cf indoors two side-steps carried A back near where the walk
    // began, so a puppet read after it had "moved 0 u" for a 74 u walk it had followed (both renderers).
    // Read the puppet once it has caught up with the walk's end (or after 5 s), then converge.
    let q1 = await puppetOf(watcher, id);
    for (const until = Date.now() + 5_000; Date.now() < until; await ctx.sleep(250)) {
      q1 = await puppetOf(watcher, id);
      if (q1 && p1 && dist(q1, p1) < CONVERGE_EPS) break;
    }
    await puppetConverges(ctx, watcher, mover, id, what);
    const moved = q0 && q1 ? dist(q0, q1) : NaN;
    ctx.log(`  ${what}: ${mover.name} walked ${walked.toFixed(0)} u, its puppet on ${watcher.name} moved ${Number.isFinite(moved) ? moved.toFixed(0) : '?'} u`);
    if (Number.isFinite(moved)) assert.ok(moved > walked * 0.5, `${what}: the puppet on ${watcher.name} moved ${moved.toFixed(0)} u while ${mover.name} walked ${walked.toFixed(0)} u`);
    return walked;
  }
  assert.fail(`${what}: the walk barely moved ${mover.name} in any direction (${tried.join('; ')}): stuck`);
}

/** The server logged a cell change for player `id` into a cell matching `want` after `mark` events. */
async function serverCellChange(ctx, id, want, mark, what) {
  const ok = (e) => String(e.id) === String(id) && (typeof want === 'string' ? e.cellKey === want : want.test(String(e.cellKey)));
  try {
    return await waitSrv(ctx, 'player.cell_change', (evs) => evs.slice(mark).find(ok), STEP, what);
  } catch (e) {
    const last = srvEvents(ctx, 'player.cell_change').slice(-6).map((x) => `${x.id}:${x.cellKey}`).join(', ');
    throw new Error(`${e.message} (player ${id}; the last cell changes the server logged: ${last || 'none'})`);
  }
}

/** The Travel window and a real click down its destination list (s181/s407). */
async function takeStrider(ctx, a, cell0, pose0) {
  for (let attempt = 0; attempt < 12; attempt++) {
    if ((await uiModeOf(a)) !== 'Travel') {
      await a.cmd(`svc:open:Travel:${PLACES.strider.npc}`);
      await a.waitFor(`window.omw.state.uiMode === 'Travel' || window.omw.state.barterGold === 'no-npc'`, 15_000, 'the Travel window opened on the caravaner');
      assert.notEqual(await a.eval('window.omw.state.barterGold'), 'no-npc', `no living "${PLACES.strider.npc}" near the walker`);
      await ctx.sleep(600);
    }
    const at = await a.eval(`(function(){ var c = document.getElementById('canvas'), r = c.getBoundingClientRect();
      var sx = r.width / c.width, sy = r.height / c.height;
      var top = (c.height - 250) / 2, y = top + 40 + ${attempt} * 5;
      return { x: r.left + (c.width / 2) * sx, y: r.top + y * sy }; })()`);
    await a.eval(`document.getElementById('canvas').focus()`);
    await a.clickAt(at.x, at.y);
    await ctx.sleep(2500);
    const [cell, pose] = [await cellOf(a), await poseOf(a)];
    if (cell !== cell0 || (pose && Math.hypot(pose.x - pose0.x, pose.y - pose0.y) > 4096)) return true;
    ctx.log(`  click ${attempt} at y=${Math.round(at.y)}: no trip (uiMode=${await uiModeOf(a)})`);
  }
  return false;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const mode = webgpuMode(process.env.SMOKE_GL);
  const renderer = mode ? 'webgpu' : 'webgl2';
  mkdirSync(OUT, { recursive: true });
  // This pass's own old files go, and the sheet built from them: what is on disk afterwards is this run's.
  for (const f of readdirSync(OUT)) {
    if (f.startsWith(`${renderer}-`) || f === `${renderer}.json` || f.startsWith('diff-') || f === 'index.html' || f === 'index.json') rmSync(join(OUT, f), { force: true });
  }
  ctx.log(`pass ${renderer} (SMOKE_GL=${process.env.SMOKE_GL ?? '(unset)'}); hour ${HOUR}, weather ${WEATHER_ON ? 'Clear' : 'as is'}; window ${windowSize}, frame cap ${UNCAPPED ? 'off' : 'on'}; page switches ${QUERY || 'none'}; `
    + `${SPOT_SETTLE_S} s settle + ${SAMPLE_S} s sample a view${mode ? `; frames dropped > ${MAX_DROP * 100}% fail` : ''}`);

  const chromeArgs = UNCAPPED ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [];
  const boot = BLACK_PROBE && !mode ? withProbe({ ...BOOT, chromeArgs }) : { ...BOOT, chromeArgs };
  const a = await ctx.launchClient('walk-a', QUERY, boot);
  const b = await ctx.launchClient('walk-b', QUERY, boot);
  const both = [a, b];
  const failures = [];
  const shots = [];
  const manifest = { renderer, query: QUERY, engine: engineStamp(), smokeGl: process.env.SMOKE_GL ?? null, at: new Date().toISOString(), hour: HOUR,
    window: windowSize, uncapped: UNCAPPED, clients: {}, viewDist: {}, views: shots, failures };
  const faultMarks = new Map(both.map((c) => [c.name, 0]));

  const ids = {};
  // A view: the other client snapped to the view's subject spot (the shooter's puppet of it
  // converged there), the shooter put at the view's absolute pose and read back (first person,
  // look-ab.mjs poseCheck), the settle, the pose read once more, then the shot (OT3-966: s990's way
  // since 86efbfbb, so the WebGL2 and WebGPU pictures of a view are the same camera).
  const shoot = async (name) => {
    const v = viewNamed(name);
    const c = v.who === 'a' ? a : b;
    const other = c === a ? b : a;
    // The sky this view is shot under: Clear, drawn, no transition left (an exterior only; indoors
    // there is none). The strider and the door change regions and cells: each view waits again.
    let sky = null;
    if (WEATHER_ON && !v.interior) {
      sky = await skyWait(ctx, c);
      if (sky.mirror && !sky.arrived) failures.push(`${v.name}: the sky is not Clear after ${sky.waitedS} s (${sky.reason}; re-forced ${sky.reforced}x): the two passes would compare different weather`);
    }
    if (v.subject) {
      const at = await snapToSpot(ctx, other, v.subject, 32);
      ctx.log(`  ${name}: ${other.name} snapped to ${JSON.stringify(at && { x: Math.round(at.x), y: Math.round(at.y), z: Math.round(at.z) })}`);
      await puppetConverges(ctx, c, other, ids[other === a ? 'a' : 'b'], `${name}: the subject`);
    }
    const reached = await reachPose(ctx, c, v.shooter, { snap: !v.interior });
    await ctx.sleep(SPOT_SETTLE_S * 1000);
    const atShot = poseCheck(v.shooter, await poseNow(c));
    if (!atShot.ok) failures.push(`${v.name}: the camera moved off its pose before the shot: ${atShot.off.join('; ')}`);
    const pose = atShot.measured;
    const vd = await viewDistNow(c);
    const note = await c.eval(HIDE_PAGE_NOTES).catch(() => '?');
    const file = shotFile(renderer, v.name);
    const png = join(OUT, file);
    await c.screenshot(png);
    const shotImg = decodePng(readFileSync(png));
    const stats = sceneStats(shotImg);
    // OT3-811: 0ed264dd's WebGL2 walk drew a stretch of land pure black at the Balmora street spot
    // (1% of the frame), the same shape s989 drew there at noon; the WebGPU walk drew it lit.
    const black = blackLand(shotImg);
    if (black.black && BLACK_PROBE && !mode) await lookIntoBlack(ctx, c, v.name, join(OUT, `${renderer}-${v.name}-black.json`), readFileSync(png));
    const magenta = warningMagenta(shotImg);
    const s = JSON.parse(await c.evalAsync(SAMPLE(SAMPLE_S * 1000)));
    const frame = frameSummary(s.d);
    const shot = { name: v.name, who: c.name, file, cell: await cellOf(c), pose, wanted: v.shooter, poseTries: reached.tries, poseSnaps: reached.snaps,
      scene: stats, blackLand: black, magenta, sky: sky?.mirror ? sky.sky : null, skyArrived: sky?.mirror ? sky.arrived : null,
      viewDist: vd.vd, viewDistWhy: vd.why, pageNote: note,
      frame: { p50: frame.p50, p95: frame.p95, p99: frame.p99, frames: frame.frames }, engineMs: s.engineMs || null };
    if (black.black) failures.push(`${v.name}: black land (OT3-811): ${Math.round(black.share * 1000) / 10}% of the frame above the HUD is pure black`);
    if (!isScene(stats, { night: v.night })) failures.push(`${v.name}: not a rendered scene (${stats.colours} colours, ${Math.round(stats.dominant * 100)}% one colour at 4 bits, ${Math.round(stats.fineDominant * 100)}% at 5 bits${v.night ? ' (judged, night)' : ''}, lum ${stats.meanLum})`);
    let extra = '';
    if (mode) {
      shot.webgpu = { ticks: s.d.length + 1, presented: s.presented, state: s.state, drop: dropVerdict({ ticks: s.d.length + 1, presented: s.presented, state: s.state }, MAX_DROP) };
      if (!shot.webgpu.drop.ok) failures.push(`${v.name}: frames dropped: ${shot.webgpu.drop.reason}`);
      const lines = c.logMatches(/\[gpu\]/);
      const fresh = gpuFaults(lines.slice(faultMarks.get(c.name)));
      faultMarks.set(c.name, lines.length);
      shot.webgpu.counters = (c.logMatches(GPU_COUNTERS_RE).slice(-1)[0] ?? '').trim().slice(0, 240);
      shot.webgpu.newFaults = fresh;
      extra = `; presented ${s.presented}/${s.d.length + 1} (${shot.webgpu.drop.ok ? 'ok' : shot.webgpu.drop.reason}), new faults ${fresh.errors.length + fresh.notRecorded.length + fresh.lost.length}; ${shot.webgpu.counters || 'no counters line yet'}`;
    }
    shots.push(shot);
    ctx.log(`VIEW ${v.name} [${renderer}] by ${c.name} in ${shot.cell}: frame p50 ${frame.p50} p95 ${frame.p95} ms (${frame.frames} frames), engine ${s.engineMs} ms, `
      + `${stats.colours} colours, one colour ${Math.round(stats.dominant * 100)}%/${Math.round(stats.fineDominant * 100)}% (4/5 bits), lum ${stats.meanLum}, `
      + `sky ${sky ? (sky.mirror ? JSON.stringify(sky.sky) : 'no mirror') : 'indoors'}, view distance ${vd.raw}, magenta ${magenta.pixels} px -> ${png}${extra}`);
  };

  try {
    for (const c of both) {
      await c.dismissTour().catch(() => {});
      const r = c.renderer ?? {};
      manifest.clients[c.name] = { tag: r.tag ?? null, chosen: r.chosen ?? null, adapter: r.adapter ?? null, adapterInfo: r.adapterInfo ?? null };
      ctx.log(`${c.name}: renderer ${r.tag ?? '?'}${r.adapterInfo?.description ? ` (${r.adapterInfo.description})` : ''}`);
      if (mode) assert.equal(r.chosen, 'webgpu', `${c.name} is not on WebGPU on the webgpu pass (${r.tag})`);
      else assert.notEqual(r.chosen, 'webgpu', `${c.name} is on WebGPU on the webgl2 pass`);
    }
    const [idA, idB] = [String(await a.eval('window.omw.state.playerId')), String(await b.eval('window.omw.state.playerId'))];
    assert.ok(idA && idB && idA !== 'undefined' && idB !== 'undefined', 'both clients have player ids');
    Object.assign(ids, { a: idA, b: idB });
    for (const c of both) await fillPurse(ctx, c);
    await partyUp(ctx, a, [[b, 'walk-b']]);
    for (const c of both) {
      const h = await pinHour(ctx, c);
      if (!h.ok) failures.push(`${c.name}: the clock did not reach hour ${HOUR} (${h.h0} -> ${h.h1}): not night`);
    }
    if (WEATHER_ON) {
      for (const c of both) await forceClear(ctx, c);
      // OT3-966: wait for the sky the engine DRAWS to be Clear (the skyWeather mirror), not a fixed
      // time: on webgpu-b7c6786 the WebGL2 pass joined while the Bitter Coast turned to Rain, the
      // forced Clear queued behind it, and its views were shot in the rain while WebGPU's had stars.
      let mirror = true;
      for (const c of both) {
        const sky = await skyWait(ctx, c);
        mirror = mirror && sky.mirror;
        const again = sky.reforced ? `, re-forced ${sky.reforced}x` : '';
        ctx.log(`  ${c.name}: ${sky.mirror ? (sky.arrived ? `the sky is Clear (${sky.waitedS} s${again})` : `the sky is NOT Clear after ${sky.waitedS} s${again}: ${sky.reason}`) : sky.reason}`);
      }
      if (!mirror) {
        ctx.log(`  ${WEATHER_S} s for the sky to settle on Clear (no mirror to read: the pairs may not share a sky)`);
        await ctx.sleep(WEATHER_S * 1000);
      }
    }
    // Every shot in first person with the idle vanity orbit off (s990): no body of the shooter in
    // frame, no orbit turning the camera while it settles.
    for (const c of both) ctx.log(`  ${c.name}: camera ${await setupCamera(ctx, c)}`);
    // OT3-966/OT3-1008: both renderers shoot at the tier's ceiling view distance (the 'vdpin:' hook);
    // free, each pass ran at the distance its own frame time earned and fogged differently.
    for (const c of both) {
      const pin = await pinViewDistance(ctx, c, { to: 'max' });
      manifest.viewDist[c.name] = { free: pin.free.raw, pinned: pin.ok ? pin.pinned.vd : null };
      if (!pin.ok) failures.push(`${c.name}: ${pin.problem}`);
      ctx.log(`  ${c.name}: view distance free ${pin.free.raw}; ${pin.ok ? `pinned at ${pin.pinned.vd}` : `NOT PINNED: ${pin.problem}`}`);
      ctx.log(`  ${c.name}: page notes ${await c.eval(HIDE_PAGE_NOTES)}`);
    }
    const spawn = { a: await poseOf(a), b: await poseOf(b), cell: await cellOf(a) };
    await a.waitFor(puppetExpr(idB), 60_000, 'A has a puppet of B in Seyda Neen');
    await puppetConverges(ctx, b, a, idA, 'Seyda Neen');
    await shoot('seyda-street');

    // 1. On foot across the region line.
    const F = PLACES.foot;
    await withEvidence(ctx, both, CELL_EVENT_RE, async () => {
      await snapTo(ctx, b, F.watch, { cell: F.toCell, within: 600, what: 'the Ascadian Isles side of the line (the watcher)' });
      await snapTo(ctx, a, F.start, { cell: F.startCell, within: 400, what: 'the Bitter Coast side of the line (the walker)' });
      await ctx.sleep(3000);
      const region0 = await regionOf(a);
      await puppetConverges(ctx, b, a, idA, 'before the line');
      const mark = srvEvents(ctx, 'player.cell_change').length;
      const p0 = await poseOf(a);
      await a.eval(`window.omw.send('face:${F.north.x},${F.north.y},${Math.round(p0.z + 100)}'); 1`);
      await ctx.sleep(800);
      const q0 = await puppetOf(b, idA);
      for (let i = 0; i < 6 && (await cellOf(a)) !== F.toCell; i++) {
        await a.cmd('walk:0,1,3000:run');
        await ctx.sleep(3600);
        ctx.log(`  A after burst ${i + 1}: cell ${await cellOf(a)} pose ${JSON.stringify(await poseOf(a))}`);
      }
      assert.equal(await cellOf(a), F.toCell, `A did not cross from ${F.startCell} into ${F.toCell} on foot in 6 runs of 3 s (stuck on the slope?)`);
      const walked = dist(p0, await poseOf(a));
      await serverCellChange(ctx, idA, F.toCell, mark, `the server saw A walk into ${F.toCell}`);
      await a.waitFor(`String(window.omw.state.region||"") !== ${JSON.stringify(region0)}`, 15_000, 'the region mirror changed').catch(() => {});
      const region1 = await regionOf(a);
      ctx.log(`  region ${region0 || '(empty)'} -> ${region1 || '(empty)'}`);
      if (region0 && region1) assert.notEqual(region1, region0, `A crossed ${F.startCell} -> ${F.toCell} but its region stayed ${region0}`);
      else ctx.log('  NOTE: the region mirror is empty; the crossing is proven by the cells (Bitter Coast -2,-8 -> Ascadian Isles -2,-7, Morrowind.esm)');
      await puppetConverges(ctx, b, a, idA, 'after the line');
      const q1 = await puppetOf(b, idA);
      const moved = q0 && q1 ? dist(q0, q1) : NaN;
      ctx.log(`  on foot: A ran ${walked.toFixed(0)} u across the line, its puppet on B moved ${Number.isFinite(moved) ? moved.toFixed(0) : '?'} u`);
      assert.ok(Number.isFinite(moved) && moved > walked * 0.5, `B's puppet of A moved ${Number.isFinite(moved) ? moved.toFixed(0) : '?'} u while A ran ${walked.toFixed(0)} u: B did not watch A cross`);
    });
    await shoot('region-watch');
    await shoot('region-south');

    // 2. By silt strider, the watcher following on the party offer.
    await withEvidence(ctx, both, CELL_EVENT_RE, async () => {
      await snapTo(ctx, a, spawn.a, { cell: spawn.cell, within: 400, what: 'the Seyda Neen spawn (the walker)' });
      await snapTo(ctx, b, spawn.b, { cell: spawn.cell, within: 400, what: 'the Seyda Neen spawn (the watcher)' });
      await ctx.sleep(3000);
      const seq0 = JSON.parse(await b.eval('window.omw.state.partyFollow||"null"'))?.seq ?? 0;
      const mark = srvEvents(ctx, 'player.cell_change').length;
      const [cell0, pose0] = [await cellOf(a), await poseOf(a)];
      assert.ok(await takeStrider(ctx, a, cell0, pose0), 'no click on the destination list took the strider (s181 covers the window itself)');
      await b.waitFor(`(function(){ try { var f = JSON.parse(window.omw.state.partyFollow||"null"); return !!f && f.seq > ${Number(seq0)} && !!f.acct; } catch (e) { return false; } })()`,
        STEP, 'B was offered to follow the trip');
      const offer = JSON.parse(await b.eval('window.omw.state.partyFollow'));
      await ctx.sleep(4000);
      const cellA = await cellOf(a);
      assert.equal(cellA, PLACES.strider.toCell, `the strider's first destination was ${cellA}, not the Balmora port ${PLACES.strider.toCell}`);
      await b.cmd(`social:PartyFollow:${offer.acct}`);
      await b.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(cellA)}`, 60_000, `B followed into ${cellA}`);
      await serverCellChange(ctx, idA, PLACES.strider.toCell, mark, 'the server saw A arrive at the Balmora port');
      await serverCellChange(ctx, idB, PLACES.strider.toCell, mark, 'the server saw B arrive at the Balmora port');
      await ctx.sleep(8000); // a refused far jump would snap back
      for (const c of both) assert.equal(await cellOf(c), PLACES.strider.toCell, `${c.name} was pulled back after the trip`);
      await puppetConverges(ctx, b, a, idA, 'at the Balmora port');
    });
    for (const c of both) {
      const h = await pinHour(ctx, c);
      if (!h.ok) failures.push(`${c.name}: after the strider the clock did not return to hour ${HOUR} (${h.h0} -> ${h.h1})`);
    }
    await ctx.sleep(3000);
    await shoot('balmora-port');
    await walkWatched(ctx, a, b, idA, 3000, 'into Balmora');
    await shoot('balmora-watch');

    // 3. Through a real door, and back out.
    const H = PLACES.house;
    await withEvidence(ctx, both, CELL_EVENT_RE, async () => {
      const mark = srvEvents(ctx, 'player.cell_change').length;
      await enterDoor(ctx, a, H);
      await serverCellChange(ctx, idA, /caius cosades/i, mark, `the server saw A walk into ${H.cell}`);
      await shoot('interior'); // A alone at the door's arrival spot
      // Off the arrival spot before B arrives on it: north into the house (the way the door faces).
      await a.cmd('walk:0,1,1500');
      await ctx.sleep(2500);
      ctx.log(`  A indoors after its first steps: ${JSON.stringify(await poseOf(a))}`);
      await enterDoor(ctx, b, H);
      await serverCellChange(ctx, idB, /caius cosades/i, mark, `the server saw B walk into ${H.cell}`);
      await ctx.sleep(2000);
      await puppetConverges(ctx, b, a, idA, 'indoors');
    });
    await shoot('interior-watch'); // B at the arrival spot, looking in at A
    // The watched walk indoors: first back the way A came (free: A just walked it), then the rest.
    await walkWatched(ctx, a, b, idA, 1200, 'indoors', { headings: [
      { dir: '0,1', face: { x: SPOTS.houseArrival.x + 120, y: SPOTS.houseArrival.y }, why: 'back towards the door, beside the watcher' },
      { dir: '1,0', why: 'to its right' }, { dir: '-1,0', why: 'to its left' }, { dir: '0,-1', why: 'backwards' }] });
    await withEvidence(ctx, both, CELL_EVENT_RE, async () => {
      const mark = srvEvents(ctx, 'player.cell_change').length;
      const out = await throughDoor(ctx, a, /^-?\d+,-?\d+$/, 'Balmora outside the door');
      await serverCellChange(ctx, idA, out, mark, `the server saw A walk back out into ${out}`);
    });
    await ctx.sleep(3000);
    await shoot('balmora-street');

    // OT3-1526: a piece of the map is drawn once (three times with ?mapdraw=4); more only while something is missing in it.
    for (const c of both) {
      const m = JSON.parse((await c.eval('JSON.stringify(globalThis.__omwLocalMap || null)')) || 'null');
      ctx.log(`  ${c.name}: ${m ? `${m.segments} pieces of the map, drawn ${m.draws} times (${(m.draws / m.segments).toFixed(2)} each)` : 'no count of the map (__omwLocalMap: test builds only)'}`);
    }

    // The WebGPU pass: the whole walk's console, and the renderer decision once more.
    if (mode) {
      for (const c of both) {
        const f = gpuFaults(c.logMatches(/\[gpu\]/));
        for (const l of [...f.errors, ...f.notRecorded, ...f.lost].slice(0, 12)) ctx.log(`  ${c.name} WebGPU: ${l.slice(0, 240)}`);
        if (f.errors.length) failures.push(`${c.name}: ${f.errors.length} distinct WebGPU validation error line(s) ("[gpu] error type="), first: ${f.errors[0].slice(0, 200)}`);
        if (f.notRecorded.length) failures.push(`${c.name}: ${f.notRecorded.length} "not recorded" line(s), first: ${f.notRecorded[0].slice(0, 200)}`);
        if (f.lost.length) failures.push(`${c.name}: the WebGPU device was lost: ${f.lost[0].slice(0, 200)}`);
        let d = null;
        try { d = JSON.parse((await c.eval(RENDERER_EXPR)) || 'null'); } catch { /* reported below */ }
        const bad = rendererVerdict(mode, d, { vendor: requiredVendor() });
        if (bad) failures.push(`${c.name} at the end of the walk: ${bad}`);
        ctx.log(`${c.name}: at the end of the walk renderer ${d?.chosen ?? '?'} adapter ${d?.adapter ?? '?'}${bad ? ` -- ${bad}` : ''}`);
      }
    }
    const lua = both.flatMap((c) => c.luaErrors());
    if (lua.length) ctx.log(`NOTE: ${lua.length} Lua error line(s) on the way (not judged here): ${lua.slice(0, 3).join(' | ').slice(0, 400)}`);
  } catch (e) {
    failures.push(`the walk stopped: ${errMsg(e)}`);
    throw e;
  } finally {
    writeFileSync(join(OUT, `${renderer}.json`), JSON.stringify(manifest, null, 2) + '\n');
    const before = failures.length;
    try { writeSheet(ctx, failures); } catch (e) { ctx.log(`contact sheet not written: ${errMsg(e)}`); }
    // The pair failures belong to this pass's record too (the sheet read the manifest written above).
    if (failures.length !== before) writeFileSync(join(OUT, `${renderer}.json`), JSON.stringify(manifest, null, 2) + '\n');
  }
  for (const f of failures) ctx.log(`FAIL: ${f}`);
  ctx.log(`RESULT ${renderer}: ${failures.length ? 'FAIL' : 'PASS'}: ${shots.length}/${VIEWS.length} views -> ${OUT}`);
  assert.equal(failures.length, 0, failures.join('; '));
}

/**
 * Both passes on record for one engine: diff each view's pair and write the contact sheet. A pair
 * shot under two skies or at two view distances, or with more missing-texture magenta on WebGPU
 * (webgpu-walk.mjs pairVerdict), is a failure of this pass; ssim and the differing share are
 * orientation unless S992_PARITY_GATE=1 (s989's provisional thresholds, image-diff.mjs parityVerdict).
 */
function writeSheet(ctx, failures = []) {
  const read = (r) => { try { return JSON.parse(readFileSync(join(OUT, `${r}.json`), 'utf8')); } catch { return null; } };
  const [gl, gpu] = [read('webgl2'), read('webgpu')];
  const { pairs, reason } = pairManifests(gl, gpu);
  if (!pairs.length) { ctx.log(`contact sheet: not yet (${reason})`); return; }
  const rows = pairs.map((p) => {
    const [va, vb] = [gl.views.find((v) => v.name === p.view), gpu.views.find((v) => v.name === p.view)];
    const row = { view: p.view, webgl2: p.webgl2, webgpu: p.webgpu, gl: va?.frame, gpu: vb?.frame };
    const pv = pairVerdict(va, vb);
    row.reasons = pv.reasons;
    for (const r of pv.reasons) failures.push(`pair ${p.view}: ${r}`);
    try {
      if (!existsSync(join(OUT, p.webgl2)) || !existsSync(join(OUT, p.webgpu))) throw new Error('a screenshot is missing on disk');
      const ia = decodePng(readFileSync(join(OUT, p.webgl2))), ib = decodePng(readFileSync(join(OUT, p.webgpu)));
      const cmp = compareImages(ia, ib);
      row.diff = `diff-${p.view}.png`;
      writeFileSync(join(OUT, row.diff), encodePng(diffImage(ia, cmp)));
      Object.assign(row, { ssim: cmp.ssim, diffShare: cmp.diffShare, meanDelta: cmp.meanDelta });
      const parity = parityVerdict(cmp);
      if (PARITY_GATE && pv.comparable && !parity.pass) failures.push(`pair ${p.view}: parity ${parity.reasons.join(', ')} (S992_PARITY_GATE=1)`);
    } catch (e) {
      row.error = errMsg(e);
    }
    ctx.log(`pair ${p.view}: ${row.error ?? `ssim ${row.ssim}, ${Math.round(row.diffShare * 1000) / 10}% differ`}; frame p50 webgl2 ${row.gl?.p50} / webgpu ${row.gpu?.p50} ms`
      + `${pv.reasons.length ? `; ${pv.reasons.join('; ')}` : ''}`);
    return row;
  });
  writeFileSync(join(OUT, 'index.json'), JSON.stringify({ engine: gl.engine, webgl2: gl.at, webgpu: gpu.at, rows }, null, 2) + '\n');
  writeFileSync(join(OUT, 'index.html'), contactSheet(rows, { engine: gl.engine, when: `webgl2 ${gl.at}, webgpu ${gpu.at}` }));
  ctx.log(`contact sheet: ${join(OUT, 'index.html')} (${rows.length} views; judge by eye)`);
}
