// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1002 (OT3-251, WG9 acceptance): THE SHADOWS, WebGPU against WebGL2: shimmer while the camera
// turns and acne near the light's near plane side by side, and the shadow-map memory lines. Run
// once per renderer pass (HARNESS_RENDERER=both on one OMW_WEBGPU=1 engine), s992's way: the same
// absolute cameras and the same camera turn on both.
//
// The plan (wasm-build/webgpu-accept-sky.mjs SHADOW_*, pinned by server/test/webgpu-accept-sky.test.ts):
// one retail client, the world clock frozen (look-ab.mjs SERVER_RULES), Clear forced in the
// Bitter Coast and the Ascadian Isles, first person with the vanity orbit off; the page's shadow
// settings read back from /settings.cfg. Every view an absolute camera read back (look-ab.mjs
// poseCheck) and settled (_fixedpose.mjs settleScene):
//   at noon   ground (s990/s993's pose among the Seyda Neen buildings) with THE SHIMMER LEG:
//             ground (before), S1002_STILL_S standing (the turn + 6 s), ground-still (the control),
//             s993's slow yaw (shadow-swim.mjs turnSchedule: 60 deg out and back at 10 deg/s in
//             5 deg face: steps, a half-size strip frame at each, read back still), the pose
//             again, ground-turn. Measured in the ground mask (shadow-swim.mjs GROUND_MASK): the
//             still control and the return (compareImages against before), each turn step with
//             the yaw removed (rotationWarp) and the same yaw out against back -> viewSummary.
//             Then street; then the hilltop (cell -1,-8, the highest land near Seyda Neen, the
//             casters nearest the light's near plane): hill-slope and hill-ground (acne).
//   at 17h    ground-low and street-low: long shadows under grazing light.
//   Each a PNG wasm-build/harness-out/webgpu-shadows/<renderer>-<view>.png with S1002_SAMPLE_S
//   (5 s) of displayed frames; per shot the speckle in the ground mask (mean |Laplacian|, acne's
//   fine pattern; texture detail too, so reported beside the picture, never judged).
// THE SKY AND THE VIEW DISTANCE (OT3-1013): after each hour is set, the Clear sky is WAITED FOR
// (_webgpuab.mjs awaitSky on the skyWeather mirror, up to S1002_ARRIVE_S, default SKY_ARRIVE_S
// 180 s; forced again when a rest re-rolled the region; S1002_WEATHER_S only on an engine without
// the mirror), then the client logs the view distance the controller chose free and is pinned at
// the tier's ceiling ('vdpin:max', pinViewDist). Every shot records its distance and its sky.
//
// FAILS, on both passes: the hour, the weather (filed, and drawn by the engine), a view distance
//   that does not pin, a pose not reached, a shot that is not a rendered scene, fewer than half
//   the turn steps read back still.
// FAILS, the pass that ends second (both summaries on record for one engine): THE SHIMMER
//   (shimmerVerdict): WebGPU's turn-step p50/p95, the same-yaw maximum or the return to the pose
//   more than S1002_SHIMMER_TOL (0.01 of the ground mask) above WebGL2's (the stabilisation must
//   hold on WebGPU: texel snap, per-view latch, world-up basis, pow2 ortho; docs/WEBGPU.md WG9).
// FAILS, on the WebGPU pass: THE SHADOW-MAP MEMORY (shadowMemoryVerdict): no
//   "[gpu] shadow map omw-shadow-array-N: RxR xL depth32float (B bytes)" line, an array whose
//   bytes are not RxR xL x 4 or whose R is not the page's [Shadows] shadow map resolution, no
//   "[gpu] shadow maps: A arrays, C cascades, B bytes (WebGL2, same cascades: W bytes)" line, B
//   above W, or no "[gpu] hidden GL quiet: on" line (OT3-920: else the hidden WebGL2 context holds
//   every cascade a second time); and (_webgpuab.mjs) dropped frames, any "[gpu] error type=",
//   "[gpu] ... not recorded" or "[gpu] device lost" line, rendererVerdict at the end. The GPU
//   process memory (DRM fdinfo) is recorded on both passes, not judged.
// The contact sheet (harness-out/webgpu-shadows/index.html) is the side-by-side for shimmer and
// acne the ticket asks for, judged by eye; its ssim numbers are not a verdict; that pass FAILS a
// pair shot at two view distances or under two skies (_webgpuab.mjs acceptPairVerdict: not the same picture).
//
// Run it (after an OMW_WEBGPU=1 TEST_HOOKS=1 engine bake tagged morrowind:webgpu-<tag>, and the
// tier2 peer), on an otherwise idle box (the turn's strip frames are timed):
//   SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:webgpu-<tag> PEER_TAG=openmw-mp:tier2 \
//     HARNESS_RENDERER=both HARNESS_GPU=intel SCENARIOS="s1002" LOG=<file> bash ci/jenkins/run-harness.sh
// S1002_TIER=low|mid|high picks the tier (default high: two 4096 cascades since OT3-1048, the 128 MiB case; one 8192 map before). It
// SKIPS on an engine that is not a WebGPU bake (play/openmw.js preloads no /resources/shaders/wgsl).
//
// RETAIL DATA REQUIRED; a TEST_HOOKS engine (snapto:, face:, rest:, mwscript:).
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { forceWeather, pinHour, poseNow, reachPose, setupCamera } from './_fixedpose.mjs';
import { awaitSky, envNum, openPass, otherPass, webgpuBakeHere } from './_webgpuab.mjs';
import { POSE_TOL, SERVER_RULES, angleDiff, faceCommand, pickSettings } from '../look-ab.mjs';
import { compareImages, decodePng } from '../image-diff.mjs';
import { gpuProcessMemory } from '../gpu-memory.mjs';
import { GROUND_MASK, fovOf, foldDeg, maskedShare, rotationWarp, turnSchedule, viewSummary } from '../shadow-swim.mjs';
import { SHADOW_SPOTS, SHADOW_VIEWS, SHIMMER_TOL, SHIMMER_TURN, SKY_ARRIVE_S, SKY_REGIONS, SKY_WEATHER, shadowMemoryVerdict, shadowShots, shimmerVerdict,
  speckle } from '../webgpu-accept-sky.mjs';

const TIER = /^(low|mid|high)$/.test(process.env.S1002_TIER ?? '') ? process.env.S1002_TIER : 'high';
const WEATHER_S = envNum('S1002_WEATHER_S', 60);
const ARRIVE_S = envNum('S1002_ARRIVE_S', SKY_ARRIVE_S);
const SAMPLE_S = envNum('S1002_SAMPLE_S', 5);
const TOL = envNum('S1002_SHIMMER_TOL', SHIMMER_TOL);
const TURN = turnSchedule(SHIMMER_TURN);
const STILL_S = envNum('S1002_STILL_S', Math.round(TURN.durationMs / 1000) + 6);
const UNCAPPED = process.env.S1002_UNCAPPED !== '0';
const READ_CFG = "(function(){try{var fs=(typeof FS!=='undefined')?FS:(window.Module&&Module.FS);return fs?fs.readFile('/settings.cfg',{encoding:'utf8'}):''}catch(e){return ''}})()";

export const windowSize = process.env.S1002_WINDOW || '1280,720';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;
export const serverRules = SERVER_RULES; // [time] scale = 0, [rules] restSky = "personal" (OT3-979)

const errMsg = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 400);
const deg = (r) => (Number.isFinite(r) ? r * 180 / Math.PI : null);
const camOf = (p) => (p?.cam && Number.isFinite(p.cam.yaw) && Number.isFinite(p.cam.pitch) ? { yaw: deg(p.cam.yaw), pitch: deg(p.cam.pitch) } : null);

/** face: to yaw/pitch from where the body stands, then until the camera reads it (or 1.5 s): s993's faceOnly. */
async function faceOnly(ctx, c, yaw, pitch) {
  const at = await poseNow(c);
  if (!at) throw new Error('no pose mirror');
  await c.cmd(faceCommand(at, yaw, pitch));
  for (const until = Date.now() + 1500; Date.now() < until;) {
    await ctx.sleep(100);
    const cam = camOf(await poseNow(c));
    if (cam && Math.abs(angleDiff(cam.yaw, yaw)) <= POSE_TOL.deg && Math.abs(cam.pitch - pitch) <= POSE_TOL.deg) return true;
  }
  return false;
}

/** A half-size strip frame, the camera read before and after (moved > 0.3 deg: `moving`, not compared). */
async function stripFrame(c, vp) {
  const before = camOf(await poseNow(c));
  const shot = await c.cdp('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: vp.w, height: vp.h, scale: 0.5 } });
  const after = camOf(await poseNow(c));
  const moving = !before || !after || Math.abs(angleDiff(before.yaw, after.yaw)) > 0.3 || Math.abs(before.pitch - after.pitch) > 0.3;
  return { img: decodePng(Buffer.from(shot.data, 'base64')), cam: after ?? before, moving };
}

/** The slow yaw out and back (s993's turn): the swim per step with the yaw removed, and the same yaw out against back. */
async function turnLeg(ctx, c, vp, want, fovY) {
  const frames = [];
  const t0 = Date.now();
  let late = 0;
  for (const f of TURN.frames) {
    if (f.k > 0) {
      const wait = t0 + f.tMs - Date.now();
      if (wait > 0) await ctx.sleep(wait);
      if (!(await faceOnly(ctx, c, foldDeg(want.yaw + f.offset), want.pitch))) late++;
    }
    frames.push({ ...f, ...(await stripFrame(c, vp)) });
  }
  const warp = (a, b) => (a.moving || b.moving || !a.cam || !b.cam ? null : rotationWarp(a.img, b.img, a.cam, b.cam, { fovY }));
  const steps = TURN.consecutive.map(([i, j]) => warp(frames[i], frames[j])?.share ?? null);
  const path = TURN.samePose.map(([i, j]) => warp(frames[i], frames[j])?.share ?? null);
  return { steps, path, late, moving: frames.filter((f) => f.moving).length, elapsedS: Math.round((Date.now() - t0) / 100) / 10 };
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (webgpuBakeHere() === false) { ctx.log('SKIP: play/ is not an OMW_WEBGPU=1 bake (openmw.js preloads no /resources/shaders/wgsl): the WebGL2/WebGPU pairs need one'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const pass = openPass(ctx, { dir: 'webgpu-shadows', title: 's1002 WebGPU shadows', ticket: 'OT3-251', sampleS: SAMPLE_S,
    intro: `OT3-251, WG9 acceptance: shimmer on a camera turn and acne near the light's near plane, tier ${TIER}, the same cameras on both renderers.` });
  const { failures, manifest } = pass;
  ctx.log(`pass ${pass.renderer} (SMOKE_GL=${process.env.SMOKE_GL ?? '(unset)'}); tier ${TIER}; turn ${SHIMMER_TURN.awayDeg} deg out and back at ${SHIMMER_TURN.rateDegS} deg/s, still ${STILL_S} s; shimmer tolerance ${TOL}`);
  const chromeArgs = UNCAPPED ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [];
  const notesFor = (name, img) => {
    const sp = speckle(img, GROUND_MASK);
    pass.note(name, `speckle in the ground mask ${sp} (acne raises it; texture detail too)`);
    return sp;
  };

  try {
    const a = await ctx.launchClient('shadows', `&tier=${TIER}`, { ...BOOT, chromeArgs });
    try {
      await a.dismissTour().catch(() => {});
      pass.client(a);
      await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled').catch(() => {});
      const cfg = await a.eval(READ_CFG).catch(() => '');
      const settings = pickSettings(cfg);
      const fovY = fovOf(cfg);
      const resolution = Number(settings['Shadows/shadow map resolution']);
      manifest.checks.settings = { tier: TIER, ...settings, fovY };
      ctx.log(`  settings ${JSON.stringify(settings)}; fov ${fovY}`);
      const vp = await a.eval('innerWidth+","+innerHeight').then((s) => { const [w, h] = String(s).split(',').map(Number); return { w, h }; });
      const filed = await forceWeather(ctx, a, SKY_REGIONS, SKY_WEATHER.clear);
      for (const r of SKY_REGIONS) if (!filed.includes(r)) failures.push(`Clear not filed in ${r} (ChangeWeather on Fargoth)`);
      ctx.log(`  camera ${await setupCamera(ctx, a)}`);

      let hourNow = null, spot = null, weatherWaited = false;
      // OT3-1013: the sky this engine DRAWS must be Clear before the shots (a ChangeWeather during a
      // transition is queued behind it, and a rest can re-roll the region: force it again).
      const clearSky = async (label) => {
        const now = await awaitSky(ctx, a, SKY_WEATHER.clear, { timeoutS: 0 });
        if (now.mirror && !now.arrived && weatherWaited) {
          ctx.log(`  ${label}: ${now.reason} (a rest re-rolled the region?): Clear forced again`);
          const again = await forceWeather(ctx, a, SKY_REGIONS, SKY_WEATHER.clear);
          for (const r of SKY_REGIONS) if (!again.includes(r)) failures.push(`${label}: Clear not filed in ${r} again (ChangeWeather on Fargoth)`);
        }
        const sky = await awaitSky(ctx, a, SKY_WEATHER.clear, { timeoutS: ARRIVE_S });
        manifest.checks[`sky-${label}`] = sky;
        if (sky.mirror) {
          ctx.log(`  ${label}: sky ${sky.arrived ? `Clear (${sky.waitedS} s)` : `NOT Clear after ${sky.waitedS} s: ${sky.reason}`}`);
          if (!sky.arrived) failures.push(`${label}: the sky never became clear in ${ARRIVE_S} s: ${sky.reason}`);
        } else if (!weatherWaited) {
          ctx.log(`  ${sky.reason}: ${WEATHER_S} s for the sky to settle on Clear (unconfirmed)`);
          await ctx.sleep(WEATHER_S * 1000);
        }
        weatherWaited = true;
      };
      for (const v of SHADOW_VIEWS) {
        if (v.hour !== hourNow) {
          const h = await pinHour(ctx, a, v.hour);
          ctx.log(`  hour ${h.h0} -> ${h.hour} (want ${v.hour})${h.problem ? ` WRONG: ${h.problem}` : ''}`);
          if (h.problem) failures.push(`${v.name}: ${h.problem}`);
          hourNow = v.hour;
          await clearSky(`hour ${v.hour}`);
          await pass.pinViewDist(a); // OT3-1013: the tier's ceiling on both renderers (once)
        }
        const want = { ...SHADOW_SPOTS[v.spot], yaw: v.yaw, pitch: v.pitch };
        try {
          await reachPose(ctx, a, want, { snap: v.spot !== spot });
        } catch (e) {
          failures.push(`${v.name}: pose: ${errMsg(e)}`);
          spot = null;
          continue;
        }
        spot = v.spot;
        const { img: before } = await pass.shot(a, v.name, { what: v.what, dim: !!v.dim });
        notesFor(v.name, before);
        if (!v.turn) continue;

        // The shimmer leg (s993's, on both renderers alike).
        await ctx.sleep(STILL_S * 1000);
        await reachPose(ctx, a, want, { snap: false }).catch((e) => failures.push(`${v.name}-still: pose: ${errMsg(e)}`));
        const { img: still } = await pass.shot(a, `${v.name}-still`, { what: `${v.what}: after ${STILL_S} s standing (the control)` });
        notesFor(`${v.name}-still`, still);
        const turn = await turnLeg(ctx, a, vp, want, fovY);
        const counted = turn.steps.filter(Number.isFinite).length;
        if (counted < turn.steps.length / 2) failures.push(`${v.name}: only ${counted} of ${turn.steps.length} turn steps read back still (a loaded box?)`);
        await reachPose(ctx, a, want, { snap: false }).catch((e) => failures.push(`${v.name}-turn: pose: ${errMsg(e)}`));
        const { img: back } = await pass.shot(a, `${v.name}-turn`, { what: `${v.what}: back at the pose after the turn` });
        notesFor(`${v.name}-turn`, back);
        const legs = [{ leg: 'still', settled: true, share: maskedShare(compareImages(before, still)).share },
          { leg: 'turn', settled: true, share: maskedShare(compareImages(before, back)).share }];
        const summary = viewSummary({ legs, steps: turn.steps, path: turn.path });
        manifest.checks.shimmer = { view: v.name, ...summary, late: turn.late, moving: turn.moving, elapsedS: turn.elapsedS, steps: turn.steps, path: turn.path };
        const line = `still ${summary.still}, turn steps p50 ${summary.turnStepP50} p95 ${summary.turnStepP95}, same yaw max ${summary.turnPathMax}, return ${summary.turnReturn}`;
        ctx.log(`  ${v.name} shimmer [${pass.renderer}]: ${line} (${counted}/${turn.steps.length} steps compared, ${turn.late} late, ${turn.elapsedS} s)`);
        pass.note(`${v.name}-turn`, `shimmer: ${line}`);
      }

      if (pass.mode) {
        const mem = shadowMemoryVerdict(pass.gpuSince(a, 0), { resolution: Number.isFinite(resolution) && resolution > 0 ? resolution : null });
        manifest.checks.shadowMemory = mem;
        ctx.log(`  WebGPU shadow maps: ${mem.arrays.map((x) => `${x.label} ${x.res}x${x.res} x${x.layers} ${x.bytes} B`).join('; ') || 'no array line'}; `
          + `last ${mem.last ? `${mem.last.arrays} arrays ${mem.last.cascades} cascades ${mem.mib.webgpu} MiB (WebGL2 ${mem.mib.webgl2} MiB)` : 'no summary line'}; hidden GL quiet ${mem.quiet}`);
        for (const p of mem.problems) failures.push(`shadow memory: ${p}`);
        pass.note('ground', `shadow maps ${mem.mib.webgpu ?? '?'} MiB on WebGPU against WebGL2's ${mem.mib.webgl2 ?? '?'} MiB at the same cascades${mem.ok ? '' : ` (${mem.problems.length} problem(s))`}`);
      }
      manifest.checks.gpuProcess = gpuProcessMemory(a.chromePid);
      const g = manifest.checks.gpuProcess;
      ctx.log(`  GPU process memory [${pass.renderer}]: ${g.drm ? `${g.drm.totalMb} MB (${g.drm.driver}, local ${g.drm.localMb} MB)` : g.error ?? `rss ${g.rssMb} MB`} (recorded, not judged)`);
      await pass.endClient(a);
    } finally {
      await a.close?.();
    }

    // Both summaries on record for this engine: WebGPU's shimmer against WebGL2's.
    const other = otherPass(pass);
    const mine = manifest.checks.shimmer, theirs = other?.checks?.shimmer;
    if (mine && theirs) {
      const [gl, gpu] = pass.mode ? [theirs, mine] : [mine, theirs];
      const sv = shimmerVerdict(gl, gpu, TOL);
      manifest.checks.shimmerVerdict = sv;
      ctx.log(`  shimmer WebGPU against WebGL2: ${sv.ok === null ? `no reading (missing ${sv.missing.join(', ')})` : sv.ok ? 'not worse' : `WORSE: ${sv.worse.join('; ')}`}; delta ${JSON.stringify(sv.delta)}, still delta ${sv.stillDelta}`);
      if (sv.ok === false) failures.push(`shimmer: WebGPU shimmers more than WebGL2 on the camera turn: ${sv.worse.join('; ')}`);
      if (sv.ok === null) failures.push(`shimmer: no reading (${sv.missing.join(', ')} missing on a pass)`);
    } else ctx.log(`  shimmer: ${theirs ? 'this pass has no summary' : 'the other renderer\'s pass is not on record for this engine yet'}; judged by the pass that ends second`);
  } catch (e) {
    failures.push(`the run stopped: ${errMsg(e)}`);
    throw e;
  } finally {
    pass.finish(shadowShots()); // each shot carries its own `what`
  }
  for (const f of failures) ctx.log(`FAIL: ${f}`);
  ctx.log(`RESULT ${pass.renderer}: ${failures.length ? 'FAIL' : 'PASS'}: ${manifest.views.length}/${shadowShots().length} shots -> ${pass.out}`);
  assert.equal(failures.length, 0, failures.join('; '));
}
