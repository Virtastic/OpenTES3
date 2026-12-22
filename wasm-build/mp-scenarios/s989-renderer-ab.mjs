// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s989 (OT3-257, WG15): WEBGPU AGAINST WEBGL2, SAME BAKE, SAME WORLD, SAME VIEWS. A measurement,
// not a gate: it SKIPS unless MEASURE_ON=1 (docs/MEASUREMENTS.md), like s470/s742. Needs an
// engine baked with OMW_WEBGPU=1 (one engine carries both renderers) and the WEBGPU=1 harness
// image: run it with HARNESS_RENDERER=webgpu (the WebGL2 client beside it is angle-gpu on the same
// GPU, launchClient opts.renderer; HARNESS_RENDERER=both would run the whole pair twice).
//
// Per scene (MEASURE_SCENES, ';'-separated ?start= cells, default "Seyda Neen;Balmora;Vivec") and
// per renderer (MEASURE_RENDERERS, default webgl2,webgpu), one after the other, one retail client at
// MEASURE_TIER (default high, ?tier=) in a 1280x720 window (MEASURE_WINDOW):
//   load    the page's boot marks (runtimeInit, firstFrame, netJoined, released) and the harness's
//           launch-to-Joined seconds;
//   frames  at each view, once its pose is read back and the scene settled: every displayed frame's time
//           (requestAnimationFrame deltas, Chrome's frame cap off: --disable-gpu-vsync
//           --disable-frame-rate-limit, MEASURE_UNCAPPED=0 keeps it) and the engine's own 1 s
//           mean (window.__frameMs) over MEASURE_SAMPLE_S (10): p50/p95/p99 per view and per run;
//   memory  the JS heap (CDP Runtime.getHeapUsage), the wasm heap, the tab where Chrome says
//           (measureUserAgentSpecificMemory), and GPU memory where the box can say
//           (wasm-build/gpu-memory.mjs: the GPU process's DRM fdinfo on Linux -- VRAM on the Arc --
//           and its RSS);
//   cpu     (OT3-960) over each view's sample window and over the whole run: CPU time per Chrome
//           process type (gpu-process, renderer, browser, utility; cores = CPU s per wall s) and
//           per thread (CrRendererMain = the engine's main thread, CrGpuMain / VizCompositorThread
//           = the GPU process's), and the share of wall time each GPU engine was busy (the GPU
//           process's DRM fdinfo drm-engine-*, i915/amdgpu; drm-cycles-* on xe) -- so a reader can
//           tell whether WebGPU frames are GPU-bound or CPU-bound (wasm-build/gpu-memory.mjs
//           cpuUsage). Reported only: the report's cpu table, no verdict;
//   shots   a PNG per view (harness-out/s989/<scene>/<renderer>-<view>.png).
// THE SAME PICTURE ON BOTH RENDERERS (OT3-257, s990's way since 86efbfbb/16f218c5). On 6ad759d4
// the run took whatever sky the world had (Balmora: rain at dusk) and turned to compass headings
// from wherever ?start= had put the character (Balmora: the hill east of the town, three of
// four views into the hillside, "not a rendered scene"), in whatever camera the idle vanity
// orbit had left. Now, per run: the world clock frozen and a rest kept whole (look-ab.mjs
// SERVER_RULES: [time] scale = 0, [rules] restSky = "personal"), the character rested to
// MEASURE_AB_HOUR (12, noon) and checked again after the last shot; snapped to the scene's first
// spot, the weather forced Clear in every region its spots stand in (ChangeWeather through the
// mwscript: hook on the scene's `ref`, a content ref standing there) and MEASURE_AB_WEATHER_S
// (90) for the sky to get there; first person with the idle vanity orbit off (_fixedpose.mjs
// setupCamera). Each view is an absolute pose (renderer-ab.mjs AB_SCENES / abPlan: a spot's x/y,
// yaw/pitch in degrees, each one a rendered scene on record) reached with snapto: + face: and
// READ BACK from the pose mirror (look-ab.mjs poseCheck, _fixedpose.mjs reachPose), the streamed
// loads and the object paging settled (settleScene: at least MEASURE_SPOT_SETTLE_S (4), the first
// view at a spot MEASURE_AB_SPOT_MIN_S (15), quiet MEASURE_AB_QUIET_S (4), cap MEASURE_AB_CAP_S
// (60): an unsettled shot is taken and marked), the pose read again right before the shot.
// A DEAD CLIENT is said plainly (renderer-ab.mjs deadClient): MEASURE_AB_PROBE_S (3) of frames
// after the boot and every spot's sample; displayed frames under 1 ms apart with no engine frame
// mean behind them, or a WebGPU client that presented 0 frames, ends the run with "the engine is
// not drawing" (6ad759d4's WebGPU pump threw every frame: ~65,000 empty rAF ticks a spot, then a
// stack overflow in a spread; every reduction is a loop now).
// ONE VIEW DISTANCE ON BOTH (OT3-1008). The dynamic view distance (scripts/mp/viewdistctl.lua)
// follows each client's own frame time: on webgpu-b7c6786 WebGPU's 40-53 ms frames (CPU-bound on
// per-draw recording, so every step down was a real gain) took it to the floor (8192 on high, land
// fog 6144-8192) while WebGL2's flat 22-27 ms left it at the ceiling, and Balmora east-bank and
// rooftops failed parity (16.7% / 12.1%) on fog and missing hills, not on the renderer. So after the
// sky wait each run reports what the controller chose on its own (run.viewDistFree, "view distance
// free ..."), then pins the tier's ceiling ('vdpin:max', _fixedpose.mjs pinViewDistance; a run that
// cannot pin is a problem); each shot carries the distance it was taken at (shot.viewDist) and a pair
// taken at two distances fails as "not the same picture" (renderer-ab.mjs abVerdict). The frame times
// are therefore at the ceiling on both renderers too.
// Then per view the WebGL2/WebGPU pair is diffed (wasm-build/image-diff.mjs: ssim, diffShare of
// perceptually different pixels, a heat map <view>-diff.png).
// Result: wasm-build/harness-out/measure-renderer-ab-<tier>.json (scenes[].runs, scenes[].parity,
// perf: perf-table.mjs's table and verdict, parity summary, pass, failures) and
// measure-renderer-ab-<tier>.perf.jsonl (perf-ab.mjs rows: concatenate the files of several
// machines and `node wasm-build/perf-table.mjs all.jsonl` gives the cross-machine table).
// PASS: every run on the renderer it asked for, its engine drawing, its clock at noon and its
// weather filed, every view's pose reached, every shot a rendered scene, every pair within
// MEASURE_PARITY_MIN_SSIM (0.80) and MEASURE_PARITY_MAX_DIFF (0.10, share of pixels), the two
// runs within 64 u of each other; frame time only reported (MEASURE_PERF_GATE=1 fails where
// WebGPU is worse than MEASURE_PERF_TOLERANCE, 0.05). Thresholds are provisional: the first
// run's numbers set them. NOT measured: GPU time per frame (needs engine-side timestamp queries;
// the GPU engines' busy share over a window is in cpu),
// a door's cell load, download size (one dual-renderer engine: docs/WEBGPU.md WG3 has the delta).
// NPCs walk between the two runs of a scene, so a view with one in it differs by that much.
//
// What the ground's generated normal maps cost (OT3-1073): two runs, the second with MEASURE_AB_QUERY=gennormals=0;
// S989_WX draws, p50, gpuMs and genMaps per view (?gennormals=0 takes the objects' maps away too: draws are the
// ground's, the times an upper bound):
//   MEASURE_ON=1 MEASURE_AB_GENMAPS=1 MEASURE_RENDERERS=webgpu MEASURE_TIER=high MEASURE_SCENES="Seyda Neen;Balmora;Ghostgate"
//
//   MEASURE_ON=1 HARNESS_RENDERER=webgpu [MEASURE_SCENES="Seyda Neen"] [MEASURE_TIER=high] \
//     ENGINE_TAG=morrowind:webgpu SCENARIOS="s989" bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measuring, num, writeResult } from './_measure.mjs';
import { blackLand, compareImages, decodePng, diffImage, encodePng, parityVerdict, sceneStats } from '../image-diff.mjs';
import { chromeCpuSnapshot, cpuLine, cpuUsage, gpuProcessMemory } from '../gpu-memory.mjs';
import { AB_HOUR, AB_WEATHER, abPlan, awayFrom, abVerdict, bootSummary, cpuTable, deadClient, frameSummary, poseApart, pushAll, wgpuPerfLine } from '../renderer-ab.mjs';
import { SERVER_RULES, poseCheck } from '../look-ab.mjs';
import { enterDoor } from './_journey.mjs';
import { forceWeather, hourStill, pinHour, pinViewDistance, poseNow, reachPose, settleScene, setupCamera, snapToSpot, viewDistNow } from './_fixedpose.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', 's989');
const SCENES = (process.env.MEASURE_SCENES ?? 'Seyda Neen;Balmora;Vivec').split(';').map((s) => s.trim()).filter(Boolean);
const RENDERERS = (process.env.MEASURE_RENDERERS ?? 'webgl2,webgpu').split(',').map((s) => s.trim()).filter((r) => r === 'webgl2' || r === 'webgpu');
const TIER = /^(low|mid|high)$/.test(process.env.MEASURE_TIER ?? '') ? process.env.MEASURE_TIER : 'high';
const SETTLE_S = num('MEASURE_SETTLE_S', 15);
const SPOT_SETTLE_S = num('MEASURE_SPOT_SETTLE_S', 4);
const SPOT_MIN_S = num('MEASURE_AB_SPOT_MIN_S', 15);
const QUIET_S = num('MEASURE_AB_QUIET_S', 4);
const CAP_S = num('MEASURE_AB_CAP_S', 60);
const WEATHER_S = num('MEASURE_AB_WEATHER_S', 90);
// OT3-1065 item 45 (OT3-1187/1670): MEASURE_AB_WEATHER=clear (default) | overcast | any look-ab WEATHER name.
const AB_WX_IDS = { clear: 0, cloudy: 1, foggy: 2, overcast: 3, rain: 4, thunder: 5, ash: 6, blight: 7, snow: 8, blizzard: 9 };
const WX_NAME = String(process.env.MEASURE_AB_WEATHER || 'clear').toLowerCase();
if (!(WX_NAME in AB_WX_IDS)) throw new Error(`MEASURE_AB_WEATHER=${WX_NAME}: not one of ${Object.keys(AB_WX_IDS).join(',')}`);
const WX_ID = WX_NAME === 'clear' ? AB_WEATHER : AB_WX_IDS[WX_NAME];
const HOUR = num('MEASURE_AB_HOUR', AB_HOUR);
const PROBE_S = num('MEASURE_AB_PROBE_S', 3);
const SAMPLE_S = num('MEASURE_SAMPLE_S', 10);
const MIN_SSIM = num('MEASURE_PARITY_MIN_SSIM', 0.8);
const MAX_DIFF = num('MEASURE_PARITY_MAX_DIFF', 0.1);
// OT3-1073: MEASURE_AB_GENMAPS=1 measures the ground with its generated normal maps on it. A map is made on a frame
// under the tier's target, and a piece of land takes its maps when it is built: land that was there before its
// maps keeps none however long the player stands on it. So at each new spot: wait for the queue of maps to empty (cap
// GEN_CAP_S), go five cells away until the land is let go of ([Cells] cache expiry delay, 5 s), and come back. The
// same trips are made with ?gennormals=0, so the two runs differ in the maps alone.
const GENMAPS = process.env.MEASURE_AB_GENMAPS === '1';
const GEN_CAP_S = num('MEASURE_AB_GEN_CAP_S', 180), GEN_WAIT_S = 90;
const BUDGET_RE = /Generated maps: budget of/;
const GEN_AWAY_S = 45;
const PERF_TOL = num('MEASURE_PERF_TOLERANCE', 0.05);
const PERF_GATE = process.env.MEASURE_PERF_GATE === '1';
const UNCAPPED = process.env.MEASURE_UNCAPPED !== '0';
const MACHINE = process.env.MEASURE_MACHINE || process.env.PERF_MACHINE || 'local';
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const ONLY = (process.env.MEASURE_SPOTS ?? '').split(',').map((x) => x.trim()).filter(Boolean);
// OT3-811: the WebGL2 client reads every finished terrain composite map back (?terraindiag=1,
// [Terrain] web composite check) and logs one that drew black; its counts go with each shot.
// MEASURE_AB_TERRAINDIAG=0 leaves it off (each readback stalls on the GPU, only while maps are
// built: the views settle first). MEASURE_AB_QUERY adds page switches to every client (an A/B such
// as "&complevel=3": the land from 8 cells out as composite maps, the nearer land layered).
const TERRAINDIAG = process.env.MEASURE_AB_TERRAINDIAG !== '0';
const EXTRA_Q = (process.env.MEASURE_AB_QUERY ?? '').trim().replace(/^[?&]+/, '');
const EXTRA_QUERY = EXTRA_Q ? `&${EXTRA_Q}` : '';

// The views per scene: absolute poses (renderer-ab.mjs AB_SCENES), the same for both renderers.
let PLAN = null, PLAN_ERROR = null;
try { PLAN = abPlan(SCENES, ONLY); } catch (e) { PLAN_ERROR = String(e?.message ?? e); }

export const windowSize = process.env.MEASURE_WINDOW || '1280,720';
export const managedPeer = true; // the server's peer follows the client to Balmora and Vivec
const runMinutes = (sc) => 8 + (SETTLE_S + PROBE_S + 60 + WEATHER_S + 60) / 60
  + sc.views.length * (SPOT_SETTLE_S + QUIET_S + SAMPLE_S + 25) / 60 + new Set(sc.views.map((v) => v.spot)).size * (SPOT_MIN_S + 40 + (GENMAPS && !sc.interior ? GEN_CAP_S + GEN_AWAY_S + 2 * GEN_WAIT_S + 100 : 0)) / 60;
export const timeoutMs = ((PLAN ?? []).reduce((m, sc) => m + RENDERERS.length * runMinutes(sc), 0) + 15) * 60_000;
// The clock frozen and a rest kept whole on the rester's own sky (OT3-979, s990/s992).
export const serverRules = SERVER_RULES;

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const errMsg = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 400);
// Displayed frames over a window (rAF deltas) and, on WebGPU, the frames the engine presented
// over the same window (Module._omw_webgpu_frames, s992): null where the page cannot say. OT3-257: only
// when the page chose WebGPU (window.__omwRenderer.chosen) -- a WebGPU bake exports the counter to its
// WebGL2 clients too, where it never moves, and 79e64d7's s989 called all three WebGL2 scenes dead.
const sampleFrames = (ms) => `new Promise(function(r){var d=[],last=null,end=performance.now()+${ms};`
  + 'var M=window.Module,R=window.__omwRenderer,g=(M&&M._omw_webgpu_frames&&R&&R.chosen===\'webgpu\')?function(){return Number(M._omw_webgpu_frames());}:null,f0=g?g():null;'
  + 'function f(t){if(last!==null)d.push(+(t-last).toFixed(3));last=t;if(t<end)requestAnimationFrame(f);else r(JSON.stringify({d:d,presented:g?g()-f0:null}));}'
  + 'requestAnimationFrame(f);})';
const TAB_MEM = '(async function(){ if (!window.crossOriginIsolated || !performance.measureUserAgentSpecificMemory) return null;'
  + ' var t = new Promise(function(r){ setTimeout(function(){ r(null); }, 25000); });'
  + ' var m = performance.measureUserAgentSpecificMemory().then(function(x){ return Math.round(x.bytes / 1048576); }, function(){ return null; });'
  + ' return Promise.race([m, t]); })()';

/** `ms` of displayed frames and the engine's 1 s means: { raf, eng, presented, frame, engine }. */
async function sampleWindow(ctx, c, ms) {
  const rafP = c.evalAsync(sampleFrames(ms));
  const eng = [];
  for (const until = Date.now() + ms; Date.now() < until;) {
    await ctx.sleep(1000);
    const v = Number(await c.eval('window.__frameMs || 0').catch(() => 0));
    if (v > 0) eng.push(v);
  }
  const r = JSON.parse(await rafP);
  const raf = Array.isArray(r) ? r : r.d;
  const presented = Array.isArray(r) || r.presented === null || r.presented === undefined ? null : Number(r.presented);
  return { raf, eng, presented, frame: frameSummary(raf), engine: frameSummary(eng) };
}

const GENMAPS_OFF = TIER === 'low' || /[?&]gennormals=0(?:&|#|$)/.test(EXTRA_QUERY);
const genMaps = async (c) => JSON.parse(String(await c.eval('JSON.stringify(globalThis.__omwGenMaps || null)').catch(() => 'null')) || 'null');

/** Waits until no generated map is queued and none is added: three reads 6 s apart (the engine writes the counter every
 *  120 frames), the first after 6 s. { ok, maps, queued }; a run without maps is ok at once. */
async function mapsQuiet(ctx, c, capS) {
  if (GENMAPS_OFF) return { ok: true, maps: 0, queued: 0 };
  let now = null, quiet = 0;
  for (const end = Date.now() + capS * 1000; Date.now() < end && quiet < 3;) {
    await ctx.sleep(6000);
    const g = await genMaps(c);
    quiet = g && g.queued === 0 && g.maps > 0 && g.maps === now?.maps ? quiet + 1 : 0;
    now = g;
  }
  return { ok: quiet >= 3, maps: now?.maps ?? 0, queued: now?.queued ?? null };
}

/** The land around `v` let go of, so that it is built again with the normal maps it asked for when the caller comes
 *  back. Returns { maps, problems }: the maps held by then, and why the ground may lack some. */
async function rebuildLand(ctx, c, v, label) {
  const problems = [], full = c.logMatches(BUDGET_RE).length;
  const here = await mapsQuiet(ctx, c, GEN_CAP_S);
  if (!here.ok) problems.push(`the generated maps were not all made in ${GEN_CAP_S} s: ${JSON.stringify(here)}`);
  await snapToSpot(ctx, c, awayFrom(v));
  await ctx.sleep(GEN_AWAY_S * 1000);
  const away = await mapsQuiet(ctx, c, GEN_WAIT_S); // the place in between asks for maps of its own
  if (!away.ok) problems.push(`generated maps still being made in between: ${JSON.stringify(away)}`);
  // a full budget empties the queue and makes no more, which reads like "all made" (resource/generatedmaps.cpp)
  if (c.logMatches(BUDGET_RE).length > full) problems.push('the memory for generated maps is full: some were never made');
  ctx.log(`${label}: ${here.maps} generated maps, ${away.maps} after the place in between${GENMAPS_OFF ? ' (off in this run)' : ''}`);
  return { maps: away.maps, problems };
}

async function measureRun(ctx, sc, renderer) {
  const scene = sc.scene;
  const name = `ab-${renderer === 'webgpu' ? 'gpu' : 'gl2'}-${slug(scene)}`.slice(0, 40);
  const dir = join(OUT, slug(scene));
  mkdirSync(dir, { recursive: true });
  const t0 = Date.now();
  let c = null;
  try {
    c = await ctx.launchClient(name, `&tier=${TIER}${renderer === 'webgl2' && TERRAINDIAG ? '&terraindiag=1' : ''}${EXTRA_QUERY}`, { ...BOOT, startCell: sc.start ?? scene, renderer,
      chromeArgs: UNCAPPED ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [] });
    const harnessJoinS = (Date.now() - t0) / 1000;
    await c.dismissTour();
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled').catch(() => {});
    await ctx.sleep(SETTLE_S * 1000);
    const boot = bootSummary(JSON.parse(await c.eval('JSON.stringify(window.__omwBoot || {})')), harnessJoinS);
    const pose = await poseNow(c);
    assert.ok(pose, `${scene} ${renderer}: the client has a pose`);
    const run = { renderer: c.renderer, pose, boot, problems: [], dead: null, shots: [], frameMs: [] };

    // Is the engine drawing at all? A dead pump answers nothing the steps below wait for.
    const probe = await sampleWindow(ctx, c, PROBE_S * 1000);
    const dead0 = deadClient(probe);
    if (dead0) {
      run.dead = `after the boot: ${dead0}`;
      ctx.log(`${scene} ${renderer}: ENGINE NOT DRAWING ${run.dead}`);
      return { ...run, frame: probe.frame, engine: probe.engine, presented: probe.presented };
    }

    // Noon on a frozen clock, then the first spot, its sky forced Clear, first person.
    const clock = await pinHour(ctx, c, HOUR);
    run.clock = { h0: clock.h0, rest: clock.rest, hour: clock.hour, requests: clock.requests, refused: clock.refused };
    if (clock.problem) run.problems.push(clock.problem);
    ctx.log(`${scene} ${renderer}: hour ${clock.h0} -> ${clock.hour} (want ${HOUR})${clock.problem ? ` WRONG: ${clock.problem}` : ''}`);
    await snapToSpot(ctx, c, sc.views[0]);
    run.weatherFiled = await forceWeather(ctx, c, sc.regions, WX_ID, sc.ref);
    for (const r of sc.regions) if (!run.weatherFiled.includes(r)) run.problems.push(`${WX_NAME} not filed in ${r} (ChangeWeather on ${sc.ref})`);
    run.camera = await setupCamera(ctx, c, sc.ref);
    ctx.log(`${scene} ${renderer}: ${WX_NAME} filed in ${run.weatherFiled.join(', ') || 'nothing'}; camera ${run.camera}, vanity off; ${WEATHER_S} s for the sky`);
    if (!sc.interior) await ctx.sleep(WEATHER_S * 1000);
    // OT3-1008: what the controller chose on its own until now, then the tier's ceiling for the shots.
    const pin = await pinViewDistance(ctx, c, { to: 'max' });
    run.viewDistFree = { vd: pin.free.vd, why: pin.free.raw, ceiling: pin.free.ceiling };
    run.viewDistPinned = pin.ok ? pin.pinned.vd : null;
    if (!pin.ok) run.problems.push(pin.problem);
    ctx.log(`${scene} ${renderer}: view distance free ${pin.free.raw}; ${pin.ok ? `pinned at ${pin.pinned.vd}` : `NOT PINNED: ${pin.problem}`}`);

    let views = sc.views;
    if (sc.interior) { // through its own door; every view is from where the door leads
      await enterDoor(ctx, c, sc.interior);
      await ctx.sleep(2000);
      const at = await poseNow(c);
      views = views.map((v) => ({ ...v, x: at.x, y: at.y, z: at.z }));
    }

    const engineMs = [];
    const cpuRun0 = chromeCpuSnapshot(c.chromePid);
    let spot = null;
    for (const v of views) {
      const firstAtSpot = v.spot !== spot;
      let reached, made = null;
      try {
        if (GENMAPS && firstAtSpot && !sc.interior) {
          await reachPose(ctx, c, v, { rec: sc.ref });
          made = await rebuildLand(ctx, c, v, `${scene} ${renderer} ${v.name}`);
        }
        reached = await reachPose(ctx, c, v, { snap: firstAtSpot && !sc.interior, rec: sc.ref });
      } catch (e) {
        run.shots.push({ spot: v.name, error: `pose: ${errMsg(e)}` });
        ctx.log(`${scene} ${renderer} ${v.name}: POSE FAILED ${errMsg(e)}`);
        if (firstAtSpot) spot = null; // the next view of this spot snaps again
        continue;
      }
      if (firstAtSpot) {
        spot = v.spot;
        const region = String(await c.eval('window.omw.state.region||""').catch(() => ''));
        if (region && !sc.regions.some((r) => r.toLowerCase() === region.toLowerCase())) run.problems.push(`${v.name}: the ${v.spot} spot is in ${region}, whose weather was not forced`);
      }
      const st = await settleScene(ctx, c, { minS: firstAtSpot ? SPOT_MIN_S : SPOT_SETTLE_S, quietS: QUIET_S, capS: Math.max(CAP_S, (firstAtSpot ? SPOT_MIN_S : SPOT_SETTLE_S) + 30) });
      if (made) { // a map made since the land was built again is one this ground does not show, and making it costs time
        const g = await mapsQuiet(ctx, c, GEN_WAIT_S), full = c.logMatches(BUDGET_RE).length;
        if (!g.ok) made.problems.push(`generated maps still being made at the measurement: ${JSON.stringify(g)}`);
        if (g.maps > made.maps) made.problems.push(`${g.maps - made.maps} generated maps were made after the return`);
        if (full && !made.problems.some((x) => /is full/.test(x))) made.problems.push('the memory for generated maps is full: some were never made');
        for (const x of made.problems) run.problems.push(`${v.name}: ${x}: the ground may lack some`);
      }
      // The settle may take a while: the pose is read again right before the shot.
      let chk = poseCheck(v, await poseNow(c));
      if (!chk.ok) {
        try { chk = await reachPose(ctx, c, v, { snap: chk.moved && !sc.interior, rec: sc.ref }); } catch (e) {
          run.shots.push({ spot: v.name, error: `pose drifted before the shot: ${errMsg(e)}` });
          ctx.log(`${scene} ${renderer} ${v.name}: POSE DRIFTED ${errMsg(e)}`);
          continue;
        }
      }
      const png = join(dir, `${renderer}-${v.name}.png`);
      const vdShot = await viewDistNow(c);
      await c.screenshot(png);
      const shotImg = decodePng(readFileSync(png));
      const stats = sceneStats(shotImg);
      // OT3-811: land drawn pure black, and what the engine's composite-map checks counted by now.
      const black = blackLand(shotImg);
      const composite = JSON.parse(await c.eval('JSON.stringify(globalThis.__omwCompositeStats || null)').catch(() => 'null'));
      const cpu0 = chromeCpuSnapshot(c.chromePid);
      const w = await sampleWindow(ctx, c, SAMPLE_S * 1000);
      const cpu = cpuUsage(cpu0, chromeCpuSnapshot(c.chromePid));
      pushAll(run.frameMs, w.raf); pushAll(engineMs, w.eng);
      const dead = deadClient(w);
      // OT3-983: the WebGPU recording's own breakdown (wgpu_scene.cpp, a 5 s window): where the
      // CPU time of a frame goes (drawMs inside Scene::draw, lookups, encoder calls, uploads).
      const wgpuPerf = renderer === 'webgpu'
        ? JSON.parse(await c.eval('JSON.stringify(globalThis.__omwWgpuPerf || null)').catch(() => 'null')) : null;
      // Item 45: WebGL2's own 5 s counters (index.html __omwGlPerf: draws, progs, texb, gpuMs), for the draws column.
      const glPerf = renderer === 'webgl2'
        ? JSON.parse(await c.eval('JSON.stringify(window.__omwGlPerf || null)').catch(() => 'null')) : null;
      const gen = await genMaps(c);
      run.shots.push({ spot: v.name, png, scene: stats, frame: w.frame, engine: w.engine, presented: w.presented, cpu, wgpuPerf, glPerf, genMaps: gen, dead, blackLand: black, composite,
        pose: chk.measured, poseTries: reached.tries ?? 1, settleS: Math.round(st.verdict.atMs / 100) / 10, settled: st.verdict.settled, settleReason: st.verdict.reason,
        viewDist: vdShot.vd, viewDistWhy: vdShot.why });
      ctx.log(`${scene} ${renderer} ${v.name}: pose ${JSON.stringify({ x: chk.measured.x, y: chk.measured.y, z: chk.measured.z, yaw: chk.measured.yaw, pitch: chk.measured.pitch, cam: chk.measured.cam?.mode })}, `
        + `settled ${Math.round(st.verdict.atMs / 100) / 10} s${st.verdict.settled ? '' : ` NOT (${st.verdict.reason})`}; frame p50 ${w.frame.p50} p95 ${w.frame.p95} p99 ${w.frame.p99} ms (${w.frame.frames} frames`
        + `${w.presented === null ? '' : `, ${w.presented} presented`}), engine p50 ${w.engine.p50} ms, ${stats.colours} colours lum ${stats.meanLum}; view distance ${vdShot.raw}`);
      ctx.log(`${scene} ${renderer} ${v.name}: ${cpuLine(cpu)}`);
      ctx.log(`${scene} ${renderer} ${v.name}: ${black.black ? 'BLACK LAND' : 'no black land'} (${Math.round(black.share * 1000) / 10}% pure black above the HUD); `
        + `composite maps ${composite ? JSON.stringify(composite) : 'not reported (engine without the OT3-811 counters)'}`);
      if (wgpuPerf) ctx.log(`${scene} ${renderer} ${v.name}: wgpu perf ${wgpuPerfLine(wgpuPerf)}`);
      // Item 45: one machine-read line per view (gfx-batch-read.mjs 45).
      ctx.log(`S989_WX ${WX_NAME} ${renderer} ${scene.replace(/ /g, '_')}/${v.name} p50=${w.frame.p50} p95=${w.frame.p95} draws=${wgpuPerf?.draws ?? glPerf?.draws ?? 'NaN'} keepMiss=${wgpuPerf?.keepMiss ?? 'NaN'} keptDraws=${wgpuPerf?.keptDraws ?? 'NaN'} gpuMs=${wgpuPerf?.gpuMs ?? glPerf?.gpuMs ?? 'NaN'} gpuScene=${wgpuPerf?.gpuScene ?? 'NaN'} genMaps=${gen?.maps ?? 'none'} genQueued=${gen?.queued ?? 'none'}`);
      if (dead) {
        run.dead = `${v.name}: ${dead}`;
        ctx.log(`${scene} ${renderer}: ENGINE NOT DRAWING ${run.dead} (the remaining views are not measured)`);
        break;
      }
    }
    if (!run.dead && run.clock) {
      const late = await hourStill(c, run.clock, HOUR);
      if (late) run.problems.push(late);
    }
    const cpu = cpuUsage(cpuRun0, chromeCpuSnapshot(c.chromePid));
    const heap = await c.cdp('Runtime.getHeapUsage').catch(() => null);
    const mem = JSON.parse(await c.eval('JSON.stringify(window.__omwMem ? { heapMb: window.__omwMem.heapMb, peakMb: window.__omwMem.peakMb } : null)').catch(() => 'null'));
    const memory = {
      jsHeapUsedMb: heap ? Math.round(heap.usedSize / 1048576) : null,
      jsHeapTotalMb: heap ? Math.round(heap.totalSize / 1048576) : null,
      wasmHeapMb: mem?.heapMb ?? null, wasmPeakMb: mem?.peakMb ?? null,
      tabMb: await c.evalAsync(TAB_MEM).catch(() => null),
      gpu: gpuProcessMemory(c.chromePid),
    };
    ctx.log(`${scene} ${renderer}: ${c.renderer?.tag}, first frame ${boot.firstFrameS} s, joined ${boot.harnessJoinS} s, js ${memory.jsHeapUsedMb} MB, wasm ${memory.wasmHeapMb} MB, gpu ${memory.gpu.drm ? `${memory.gpu.drm.totalMb} MB (${memory.gpu.drm.driver}, local ${memory.gpu.drm.localMb} MB)` : memory.gpu.error ?? `rss ${memory.gpu.rssMb} MB`}`);
    ctx.log(`${scene} ${renderer} whole run: ${cpuLine(cpu)}`);
    for (const p of run.problems) ctx.log(`${scene} ${renderer}: PROBLEM ${p}`);
    return { ...run, frame: frameSummary(run.frameMs), engine: frameSummary(engineMs), memory, cpu };
  } catch (e) {
    ctx.log(`${scene} ${renderer}: ERROR ${errMsg(e)}`);
    return { error: String(e?.message ?? e).slice(0, 4000) };
  } finally {
    await c?.close?.();
  }
}

function parityOf(sc, runs) {
  const [a, b] = ['webgl2', 'webgpu'].map((r) => runs[r]);
  // A run that errored or whose engine was not drawing has its own failure line; no pairs.
  if (!a || !b || a.error || b.error || a.dead || b.dead) return [];
  const out = [];
  for (const v of sc.views) {
    const sa = a.shots.find((x) => x.spot === v.name), sb = b.shots.find((x) => x.spot === v.name);
    if (sa?.error || sb?.error) continue; // the pose failure is the run's line
    if (!sa || !sb) { out.push({ spot: v.name, error: 'a screenshot is missing' }); continue; }
    try {
      const ia = decodePng(readFileSync(sa.png)), ib = decodePng(readFileSync(sb.png));
      const cmp = compareImages(ia, ib);
      const diff = join(dirname(sa.png), `${v.name}-diff.png`);
      writeFileSync(diff, encodePng(diffImage(ia, cmp)));
      const verdict = parityVerdict(cmp, { minSsim: MIN_SSIM, maxDiffShare: MAX_DIFF });
      const apart = poseApart(sa.pose, sb.pose);
      out.push({ spot: v.name, ssim: cmp.ssim, diffShare: cmp.diffShare, meanDelta: cmp.meanDelta, poseApart: Number.isFinite(apart) ? Math.round(apart) : null,
        viewDist: { webgl2: sa.viewDist ?? null, webgpu: sb.viewDist ?? null }, diff, ...verdict });
    } catch (e) {
      out.push({ spot: v.name, error: String(e?.message ?? e) });
    }
  }
  return out;
}

// OT3-1072: openmw-demo.* is the free ?nomw demo's own package (out of openmw.data): an online
// boot downloads the openmw.* set only.
const engineFiles = () => Object.fromEntries(['openmw.wasm', 'openmw.wasm.br', 'openmw.js', 'openmw.js.br', 'openmw.data', 'openmw.data.br',
  'openmw-demo.js', 'openmw-demo.js.br', 'openmw-demo.data', 'openmw-demo.data.br']
  .map((f) => { try { return [f, statSync(join(ROOT, 'play', f)).size]; } catch { return [f, null]; } }));

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1; docs/MEASUREMENTS.md)'); return; }
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  if (!/^webgpu-/.test(process.env.SMOKE_GL ?? '')) {
    ctx.log(`NOTE: SMOKE_GL=${process.env.SMOKE_GL ?? '(unset)'}: the WebGPU client needs the WEBGPU=1 harness image (HARNESS_RENDERER=webgpu); it fails fast without a Vulkan adapter`);
  }
  assert.ok(PLAN, `the plan: ${PLAN_ERROR}`);
  mkdirSync(OUT, { recursive: true });
  ctx.log(`scenes ${SCENES.join(' | ')}; renderers ${RENDERERS.join(',')}; tier ${TIER}; window ${windowSize}; hour ${HOUR}, weather ${WX_NAME} (${WEATHER_S} s); `
    + `views ${PLAN.map((sc) => `${sc.scene}: ${sc.views.map((v) => v.name).join(',')}`).join('; ')}; `
    + `${SAMPLE_S} s a view, frame cap ${UNCAPPED ? 'off' : 'on'}; parity ssim >= ${MIN_SSIM}, diff <= ${MAX_DIFF}; budget ${Math.round(timeoutMs / 60_000)} min`);
  const scenes = [];
  for (const sc of PLAN) {
    const runs = {};
    for (const r of RENDERERS) runs[r] = await measureRun(ctx, sc, r);
    const parity = parityOf(sc, runs);
    for (const p of parity) ctx.log(`${sc.scene} parity ${p.spot}: ${p.error ?? `ssim ${p.ssim}, ${Math.round(p.diffShare * 1000) / 10}% differ, apart ${p.poseApart} u, view distance ${p.viewDist.webgl2}/${p.viewDist.webgpu} -> ${p.pass ? 'ok' : p.reasons.join(', ')}`}`);
    // The raw rAF deltas stay out of the report (thousands a run): their summary is in run.frame.
    scenes.push({ scene: sc.scene, views: sc.views, runs, parity });
  }
  const verdict = abVerdict({ machine: MACHINE, scenes, thresholds: { perfTolerance: PERF_TOL, perfGate: PERF_GATE, maxPoseApart: 64 } });
  // OT3-960 (4): where each run's frame time went, side by side. Numbers, no verdict.
  const cpu = cpuTable(scenes);
  for (const row of cpu) {
    ctx.log(`cpu ${row.scene} ${row.renderer}: frame p50 ${row.frameMsP50} ms; gpu-process ${row.gpuProcessCores} cores (CrGpuMain ${row.gpuMainCores}), `
      + `renderer ${row.rendererCores} (CrRendererMain ${row.rendererMainCores}); GPU busy ${row.gpuBusy ? Object.entries(row.gpuBusy).map(([e, v]) => `${e} ${v}`).join(', ') : 'not reported'}`);
  }
  for (const sc of scenes) for (const r of Object.values(sc.runs)) delete r.frameMs;
  const thresholds = { minSsim: MIN_SSIM, maxDiffShare: MAX_DIFF, perfTolerance: PERF_TOL, perfGate: PERF_GATE, maxPoseApart: 64 };
  const file = writeResult(`measure-renderer-ab-${TIER}`, { measure: 'renderer-ab', ticket: 'OT3-257', machine: MACHINE, tier: TIER,
    window: windowSize, smokeGl: process.env.SMOKE_GL ?? null, uncapped: UNCAPPED, hour: HOUR, weather: WX_NAME, thresholds,
    engineFiles: engineFiles(), scenes, perf: verdict.perf, cpu, parity: verdict.parity, pass: verdict.pass, failures: verdict.failures });
  writeFileSync(file.replace(/\.json$/, '.perf.jsonl'), verdict.rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  ctx.log(`perf: ${verdict.perf.verdict}${verdict.perf.worse.length ? `: ${verdict.perf.worse.join('; ')}` : ''}`);
  ctx.log(`RESULT: ${verdict.pass ? 'PASS' : 'FAIL'}: parity ${verdict.parity.passed}/${verdict.parity.pairs} pairs`
    + (verdict.parity.worst ? ` (worst ${verdict.parity.worst.scene} ${verdict.parity.worst.spot} ssim ${verdict.parity.worst.ssim})` : '')
    + ` -> ${file}${verdict.pass ? '' : `: ${verdict.failures.join('; ')}`}`);
  assert.ok(verdict.pass, verdict.failures.join('; '));
}
