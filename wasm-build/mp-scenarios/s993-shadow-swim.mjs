// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s993 (OT3-985): OBJECT-SHADOW SWIM WHILE THE CAMERA TURNS AND WALKS, base against ?objshadow=1
// on high and mid, for the coordinator's call on object shadows (OT3-956 left them off for the
// swim while the camera moves; s990's 1 s still pair cannot show it). A measurement, not a gate:
// it SKIPS unless MEASURE_ON=1 (docs/MEASUREMENTS.md), like s990. Retail, the managed sim peer,
// WebGL2 clients on the images as baked (no rebuild: ?objshadow=1 is the page's QA switch).
//
// The plan and the maths are wasm-build/shadow-swim.mjs (pinned by server/test/shadowswim.test.ts);
// the poses, the settle and the settings check are s990's (wasm-build/look-ab.mjs, _fixedpose.mjs).
// One boot per variant (high-base, high-objshadow, mid-base, mid-objshadow), one after the other.
// Per boot, as s990: the switches read back from /settings.cfg, the clock frozen and rested to
// MEASURE_SWIM_HOUR (12), the sky forced Clear in the Bitter Coast and the Ascadian Isles
// (ChangeWeather on Fargoth through mwscript:), first person with the vanity orbit off. Then per
// view (MEASURE_SWIM_VIEWS, default street,ground: s990's absolute poses at the Seyda Neen start):
//   before   the pose reached and read back, the scene settled (StreamFS / paging quiet, frame
//            steady), a shot;
//   still    the control: stand MEASURE_SWIM_STILL_S (the turn's length + 6 s), settle, a shot;
//   turn     yaw away MEASURE_SWIM_AWAY_DEG (60) at MEASURE_SWIM_RATE (10 deg/s) in
//            MEASURE_SWIM_STEP_DEG (5) steps and back, each step through face: and read back from
//            the camera mirror, a strip frame (half size) at every step; back at the exact pose a
//            shot at once (turn-now), then settled (turn);
//   walk     face the street (its yaw, the view's pitch), walk MEASURE_SWIM_WALK_M (6 m) forward in
//            500 ms chunks (walk:), a strip frame after each, turn round, walk back as far, snap the
//            last centimetres and turn back to the pose (reachPose): a shot at once (walk-now), then
//            settled (walk).
// Measured per leg: the share of changed pixels in the ground mask (shadow-swim.mjs GROUND_MASK:
// the lower half below the crosshair, the HUD strip excluded) between the settled shot before the
// leg and the shots after it; per turn step the swim itself, consecutive strip frames with the yaw
// removed (rotationWarp: a pure rotation about the eye is a homography, no depth; the fov is the
// boot's [Camera] field of view), and the same yaw on the way out against the way back. Per tier
// objshadow is read against base (compareSwim: "not worse" when every number is within 0.5 points).
//
// OT3-1415: both renderers (HARNESS_RENDERER=both, on an OMW_WEBGPU=1 engine) and a turning verdict:
// MEASURE_SWIM_TURN_MAX=<share> fails a view whose turn-step p95 or same-yaw out/back max exceeds it.
// Out, in wasm-build/harness-out/shadow-swim/<webgl2|webgpu>/: <variant>-<view>-{before,still,turn-now,turn,
// walk-now,walk}.png, <variant>-<view>-<leg>[-now]-diff.png (the heat map, the mask outlined in
// green), <variant>-<view>-turn-worststep.png (the turn step that changed most, the yaw removed:
// magenta changed, blue not compared), strips/<variant>-<view>-{turn,walk}-NN.png (the strips;
// MEASURE_SWIM_STRIP_KEEP=0 keeps none), index.json (per variant and view the numbers, the poses,
// the steps; the objshadow readings) and index.html (the contact sheet).
// PASS: every boot's switches applied, the weather filed, the clock at the hour, every shot at its
// pose (read back) and a rendered scene, at least half the turn steps read back still (a frame
// taken while the camera moved is not compared) and the walk at least half its distance. NOT
// judged: whether object shadows go on. That is the call the numbers and the strips are for.
//
//   MEASURE_ON=1 HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS="s993" [MEASURE_SWIM_VARIANTS=high-objshadow] \
//     SRC=<wt> HOST_SRC=<wt> ENGINE_TAG=... PEER_TAG=... LOG=<file> bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measuring, num } from './_measure.mjs';
import { webgpuMode } from '../gpu-modes.mjs';
import { runLine } from './_trib.mjs';
import { poseNow, reachPose, setupCamera } from './_fixedpose.mjs';
import { compareImages, decodePng, encodePng, sceneStats } from '../image-diff.mjs';
import { POSE_TOL, REGIONS, SERVER_RULES, SETTLE_SAMPLE, WEATHER, angleDiff, faceCommand, hourCheck, pickSettings, poseCheck, poseOf,
  restHoursTo, settingsMismatch, settleVerdict } from '../look-ab.mjs';
import { GROUND_MASK, buildSwimPlan, compareSwim, foldDeg, fovOf, legPairs, maskedDiffImage, maskedShare, rotationWarp, shotName,
  stripName, swimMinutes, swimSheet, viewSummary, walkDone, warpDiffImage } from '../shadow-swim.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
// OT3-1415: one output dir per renderer, so HARNESS_RENDERER=both keeps the WebGL2 and the WebGPU
// pass side by side (shadow-swim/webgl2, shadow-swim/webgpu).
const RENDERER = webgpuMode(process.env.SMOKE_GL) ? 'webgpu' : 'webgl2';
const OUT = join(ROOT, 'wasm-build', 'harness-out', 'shadow-swim', RENDERER);
// OT3-1415: turning in place is judged when MEASURE_SWIM_TURN_MAX is set (a share, e.g. 0.01): every
// view's turn-step p95 and its same-yaw out/back maximum must stay at or under it. Unset: not judged.
const TURN_MAX = process.env.MEASURE_SWIM_TURN_MAX ? num('MEASURE_SWIM_TURN_MAX', undefined) : null;
const list = (name) => (process.env[name] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const numOr = (name) => (process.env[name] ? num(name, undefined) : undefined);
const SETTLE_S = num('MEASURE_SETTLE_S', 15);
const MIN_S = num('MEASURE_SWIM_MIN_S', 6);
const SPOT_MIN_S = num('MEASURE_SWIM_SPOT_MIN_S', 15);
const QUIET_S = num('MEASURE_SWIM_QUIET_S', 4);
const CAP_S = num('MEASURE_SWIM_CAP_S', 90);
const WEATHER_S = num('MEASURE_SWIM_WEATHER_S', 90);
const HOUR = num('MEASURE_SWIM_HOUR', 12);
const KEEP_STRIP = process.env.MEASURE_SWIM_STRIP_KEEP !== '0';
const BOOT = { retail: true, joinTimeoutMs: 420_000 };

let PLAN = null, PLAN_ERROR = null;
try {
  PLAN = buildSwimPlan({ variants: list('MEASURE_SWIM_VARIANTS'), views: list('MEASURE_SWIM_VIEWS'), awayDeg: numOr('MEASURE_SWIM_AWAY_DEG'),
    stepDeg: numOr('MEASURE_SWIM_STEP_DEG'), rateDegS: numOr('MEASURE_SWIM_RATE'), walkM: numOr('MEASURE_SWIM_WALK_M') });
} catch (e) { PLAN_ERROR = String(e?.message ?? e); }
const STILL_S = num('MEASURE_SWIM_STILL_S', PLAN ? Math.round(PLAN.turn.durationMs / 1000) + 6 : 18);

export const windowSize = process.env.MEASURE_WINDOW || '1280,720';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = (PLAN ? swimMinutes(PLAN, { settleS: SETTLE_S, weatherS: WEATHER_S, capS: CAP_S }) : 15) * 60_000;
export const serverRules = SERVER_RULES; // [rules] restSky = "personal", [time] scale = 0 (OT3-979, as s990)

const READ_CFG = "(function(){try{var fs=(typeof FS!=='undefined')?FS:(window.Module&&Module.FS);return fs?fs.readFile('/settings.cfg',{encoding:'utf8'}):''}catch(e){return ''}})()";
const errMsg = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 400);
const sample1 = async (c) => JSON.parse(String(await c.eval(SETTLE_SAMPLE).catch(() => 'null')) || 'null');
const deg = (r) => (Number.isFinite(r) ? r * 180 / Math.PI : null);

async function forceWeather(ctx, c, weather) {
  const idx = WEATHER[weather];
  const filed = [];
  for (const region of REGIONS) {
    try {
      await runLine(ctx, c, 'fargoth', `ChangeWeather "${region}" ${idx}`);
      const mark = `w:${region.toLowerCase()}=${idx}`;
      await c.waitFor(`String(window.omw.state.weatherOverrides||"").split(",").indexOf(${JSON.stringify(mark)}) >= 0`, 30_000, `${c.name}: ${mark} filed`);
      filed.push(region);
    } catch (e) { ctx.log(`  ${c.name}: ${weather} in ${region} not filed: ${errMsg(e)}`); }
  }
  return filed;
}

/** s990's settle: the page counters polled until settleVerdict says done. */
async function settle(ctx, c, minS) {
  const t0 = Date.now();
  const samples = [];
  let v = null;
  for (;;) {
    const s = await sample1(c);
    if (s) samples.push({ ...s, t: Date.now() - t0 });
    v = settleVerdict(samples, { minMs: minS * 1000, quietMs: QUIET_S * 1000, capMs: CAP_S * 1000 });
    if (v.done || Date.now() - t0 > (CAP_S + 30) * 1000) break;
    await ctx.sleep(500);
  }
  return { settled: v.settled, settleS: Math.round(v.atMs / 100) / 10, reason: v.reason };
}

/** The camera's yaw/pitch (degrees) from the pose mirror, or null. */
const camOf = (p) => (p?.cam && Number.isFinite(p.cam.yaw) && Number.isFinite(p.cam.pitch) ? { yaw: deg(p.cam.yaw), pitch: deg(p.cam.pitch), mode: p.cam.mode } : null);

/** face: to yaw/pitch from wherever the body stands (no snap), then until the camera reads it (or 1.5 s). */
async function faceOnly(ctx, c, yaw, pitch) {
  const at = await poseNow(c);
  if (!at) throw new Error('no pose mirror');
  await c.cmd(faceCommand(at, yaw, pitch));
  let cam = null;
  for (const until = Date.now() + 1500; Date.now() < until;) {
    await ctx.sleep(100);
    cam = camOf(await poseNow(c));
    if (cam && Math.abs(angleDiff(cam.yaw, yaw)) <= POSE_TOL.deg && Math.abs(cam.pitch - pitch) <= POSE_TOL.deg) return { cam, reached: true };
  }
  return { cam, reached: false };
}

/** A strip frame: half size (clip.scale), decoded; written under strips/ when kept. The camera is
 *  read before and after the capture: a frame whose camera moved more than 0.3 deg is `moving`. */
async function stripFrame(c, vp, file) {
  const before = camOf(await poseNow(c));
  const shot = await c.cdp('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: vp.w, height: vp.h, scale: PLAN.opts.stripScale } });
  const after = camOf(await poseNow(c));
  const buf = Buffer.from(shot.data, 'base64');
  if (KEEP_STRIP && file) writeFileSync(join(OUT, file), buf);
  const moving = !before || !after || Math.abs(angleDiff(before.yaw, after.yaw)) > 0.3 || Math.abs(before.pitch - after.pitch) > 0.3;
  return { img: decodePng(buf), cam: after ?? before, moving, file: KEEP_STRIP ? file : null };
}

/** The turn: out and back in steps, a strip frame each, the swim per step with the yaw removed. */
async function turnLeg(ctx, c, vp, run, view, want, fovY) {
  const sched = PLAN.turn;
  const frames = [];
  const t0 = Date.now();
  let late = 0;
  for (const f of sched.frames) {
    if (f.k > 0) {
      const wait = t0 + f.tMs - Date.now();
      if (wait > 0) await ctx.sleep(wait);
      const r = await faceOnly(ctx, c, foldDeg(want.yaw + f.offset), want.pitch);
      if (!r.reached) late++;
    }
    frames.push({ ...f, ...(await stripFrame(c, vp, stripName(run.variant, view, 'turn', f.k))) });
  }
  const elapsedS = Math.round((Date.now() - t0) / 100) / 10;
  const steps = [], path = [];
  let worst = null;
  for (const [i, j] of sched.consecutive) {
    const a = frames[i], b = frames[j];
    if (a.moving || b.moving || !a.cam || !b.cam) { steps.push({ k: j, skipped: 'moving' }); continue; }
    const w = rotationWarp(a.img, b.img, a.cam, b.cam, { fovY, scale: PLAN.opts.compareScale, threshold: PLAN.opts.threshold });
    steps.push({ k: j, offset: b.offset, share: w.share, outside: w.outside, n: w.n, meanDelta: w.meanDelta, yawA: Math.round(a.cam.yaw * 100) / 100, yawB: Math.round(b.cam.yaw * 100) / 100 });
    if (!worst || w.share > worst.w.share) worst = { w, b, k: j };
  }
  for (const [i, j, offset] of sched.samePose) {
    const a = frames[i], b = frames[j];
    if (a.moving || b.moving || !a.cam || !b.cam) { path.push({ offset, skipped: 'moving' }); continue; }
    const w = rotationWarp(a.img, b.img, a.cam, b.cam, { fovY, scale: PLAN.opts.compareScale, threshold: PLAN.opts.threshold });
    path.push({ offset, out: i, back: j, share: w.share, n: w.n });
  }
  let worstFile = null;
  if (worst) {
    worstFile = shotName(run.variant, view, 'turn-worststep');
    writeFileSync(join(OUT, worstFile), encodePng(warpDiffImage(worst.b.img, worst.w)));
  }
  const strip = frames.filter((f) => f.file).map((f) => ({ file: f.file, title: `${f.leg} ${f.offset} deg, camera yaw ${f.cam ? Math.round(f.cam.yaw * 10) / 10 : '?'}${f.moving ? ' (moving)' : ''}` }));
  return { steps, path, late, moving: frames.filter((f) => f.moving).length, elapsedS, worst: worst ? { k: worst.k, share: worst.w.share, file: worstFile } : null, strip };
}

/** The walk: out along the street in chunks (a strip frame after each), round, back as far. */
async function walkLeg(ctx, c, vp, run, view, want) {
  const plan = PLAN.walk;
  const strip = [];
  const legOf = async (leg, yaw, outU) => {
    const f = await faceOnly(ctx, c, yaw, want.pitch);
    const p0 = await poseNow(c);
    let walkedU = 0, chunks = 0;
    while (!walkDone({ leg, walkedU, chunks, outU }, plan)) {
      await c.cmd(`walk:0,1,${plan.chunkMs}`);
      await ctx.sleep(plan.chunkMs + 200);
      chunks++;
      const p = await poseNow(c);
      walkedU = p && p0 ? Math.hypot(p.x - p0.x, p.y - p0.y) : 0;
      const fr = await stripFrame(c, vp, stripName(run.variant, view, 'walk', strip.length + 1));
      if (fr.file) strip.push({ file: fr.file, title: `${leg} chunk ${chunks}: ${Math.round(walkedU)} u` });
    }
    return { walkedU: Math.round(walkedU), chunks, faced: f.reached };
  };
  const out = await legOf('out', plan.outYaw, 0);
  const back = await legOf('back', plan.backYaw, out.walkedU);
  return { outU: out.walkedU, backU: back.walkedU, outChunks: out.chunks, backChunks: back.chunks, targetU: plan.targetU, strip };
}

async function shoot(c, file) {
  const path = join(OUT, file);
  await c.screenshot(path);
  return sceneStats(decodePng(readFileSync(path)));
}

async function swimRun(ctx, run) {
  const out = { name: run.name, variant: run.variant, tier: run.tier, query: run.query, problems: [], views: {} };
  let c = null;
  try {
    c = await ctx.launchClient(run.name, run.query, BOOT);
    await c.dismissTour();
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled').catch(() => {});
    await ctx.sleep(SETTLE_S * 1000);
    const cfg = await c.eval(READ_CFG).catch(() => '');
    out.settings = pickSettings(cfg);
    out.fovY = fovOf(cfg);
    for (const m of settingsMismatch(run.params, out.settings)) out.problems.push(`switch not applied: ${m}`);
    const vp = await c.eval('innerWidth+","+innerHeight').then((s) => { const [w, h] = String(s).split(',').map(Number); return { w, h }; });
    out.viewport = vp;
    ctx.log(`${run.name} ${run.query}: ${JSON.stringify(out.settings)}; fov ${out.fovY}; viewport ${vp.w}x${vp.h}`);
    await c.waitFor('String(window.omw.state.restoreHold||"") !== "1"', 20_000, 'the restore hold lapsed').catch(() => {});

    // The hour (s990, OT3-979): rest to it, wait for the WorldTimeRequest and for the clock to stop moving.
    const hourOf = async () => Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"').catch(() => '{}')) || '{}').gameHour);
    const h0 = await hourOf();
    const rest = restHoursTo(h0, HOUR);
    if (rest > 0) {
      const reqs0 = Number(await c.eval('window.omw.state.timeRequests||0').catch(() => 0));
      await c.cmd(`rest:${rest}`).catch((e) => out.problems.push(`rest:${rest}: ${errMsg(e)}`));
      await c.waitFor(`Number(window.omw.state.timeRequests||0) > ${reqs0}`, 15_000, `rest:${rest} sent its WorldTimeRequest`).catch(() => out.problems.push(`rest:${rest} sent no WorldTimeRequest`));
      let hour = await hourOf();
      for (const end = Date.now() + 30_000; Date.now() < end;) {
        await ctx.sleep(2000);
        const prev = hour;
        hour = await hourOf();
        if (Math.abs(hour - prev) < 0.02) break;
      }
    }
    out.hour = await hourOf();
    const hourMiss = hourCheck({ h0, rest, hour: out.hour, want: HOUR });
    if (hourMiss) out.problems.push(hourMiss);

    out.weatherFiled = await forceWeather(ctx, c, 'clear');
    if (!out.weatherFiled.includes(REGIONS[0])) out.problems.push(`weather clear not filed in ${REGIONS[0]} (the spawn's region)`);
    await ctx.sleep(WEATHER_S * 1000);
    out.camera = await setupCamera(ctx, c);
    ctx.log(`  ${run.name}: hour ${h0} -> ${out.hour}, weather clear in ${out.weatherFiled.join(', ')}, camera ${out.camera}`);

    let first = true;
    for (const view of run.views) {
      const want = poseOf(view);
      const rec = { shots: {}, legs: [], diffs: {} };
      out.views[view] = rec;
      // A settled shot at the exact pose: reach (read back), settle, read again, shoot.
      const settledShot = async (what, { snap, minS }) => {
        let chk = await reachPose(ctx, c, want, { snap });
        const st = await settle(ctx, c, minS);
        const again = poseCheck(want, await poseNow(c));
        if (!again.ok) chk = await reachPose(ctx, c, want, { snap: again.moved });
        const scene = await shoot(c, shotName(run.variant, view, what));
        rec.shots[what] = { pose: chk.measured, ...st, scene: scene.scene, colours: scene.colours, meanLum: scene.meanLum };
        if (!scene.scene) out.problems.push(`${view} ${what}: not a rendered scene (${scene.colours} colours, lum ${scene.meanLum})`);
        if (!st.settled) ctx.log(`  ${run.name} ${view} ${what}: NOT SETTLED after ${st.settleS} s: ${st.reason} (shot anyway, marked)`);
      };
      const nowShot = async (what, snap) => {
        const chk = await reachPose(ctx, c, want, { snap });
        const scene = await shoot(c, shotName(run.variant, view, what));
        rec.shots[what] = { pose: chk.measured, scene: scene.scene };
        if (!scene.scene) out.problems.push(`${view} ${what}: not a rendered scene`);
      };
      try {
        await settledShot('before', { snap: first, minS: first ? SPOT_MIN_S : MIN_S });
        first = false;
        await ctx.sleep(STILL_S * 1000);
        await settledShot('still', { snap: false, minS: MIN_S });
        const turn = await turnLeg(ctx, c, vp, run, view, want, out.fovY);
        rec.turn = turn;
        const counted = turn.steps.filter((s) => Number.isFinite(s.share)).length;
        if (counted < turn.steps.length / 2) out.problems.push(`${view}: only ${counted} of ${turn.steps.length} turn steps read back still`);
        await nowShot('turn-now', false);
        await settledShot('turn', { snap: false, minS: MIN_S });
        const walk = await walkLeg(ctx, c, vp, run, view, want);
        rec.walked = walk;
        if (walk.outU < walk.targetU / 2) out.problems.push(`${view}: the walk covered ${walk.outU} of ${walk.targetU} u (blocked?)`);
        await nowShot('walk-now', true);
        await settledShot('walk', { snap: false, minS: MIN_S });
        ctx.log(`  ${run.name} ${view}: turn ${turn.elapsedS} s (${turn.late} steps late, ${turn.moving} frames moving), walked ${walk.outU} u out / ${walk.backU} u back`);
      } catch (e) {
        rec.error = errMsg(e);
        out.problems.push(`${view}: ${rec.error}`);
        ctx.log(`  ${run.name} ${view}: FAILED ${rec.error}`);
      }
    }
  } catch (e) {
    out.problems.push(`ERROR ${errMsg(e)}`);
    ctx.log(`${run.name}: ERROR ${errMsg(e)}`);
  } finally {
    await c?.close?.();
  }
  return out;
}

/** A leg's diff: compareImages, the share inside the ground mask, the heat map with the mask outlined. */
function legDiff(a, b, diffFile) {
  const pa = join(OUT, a), pb = join(OUT, b);
  if (!existsSync(pa) || !existsSync(pb)) return { error: 'a screenshot is missing' };
  try {
    const ia = decodePng(readFileSync(pa)), ib = decodePng(readFileSync(pb));
    const cmp = compareImages(ia, ib);
    writeFileSync(join(OUT, diffFile), encodePng(maskedDiffImage(ia, cmp)));
    const m = maskedShare(cmp);
    return { share: m.share, n: m.n, wholeFrame: cmp.diffShare, ssim: cmp.ssim, diff: diffFile };
  } catch (e) { return { error: errMsg(e) }; }
}

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1; docs/MEASUREMENTS.md)'); return; }
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  assert.ok(PLAN, `the plan: ${PLAN_ERROR}`);
  mkdirSync(join(OUT, 'strips'), { recursive: true });
  ctx.log(`variants ${PLAN.variants.join(', ')}; views ${PLAN.views.join(', ')}; turn ${PLAN.opts.awayDeg} deg at ${PLAN.opts.rateDegS} deg/s in ${PLAN.opts.stepDeg} deg steps; `
    + `walk ${PLAN.opts.walkM} m (${PLAN.walk.targetU} u) along yaw ${PLAN.walk.outYaw}; control ${STILL_S} s; mask ${JSON.stringify(GROUND_MASK)}; budget ${Math.round(timeoutMs / 60_000)} min`);
  const runs = [];
  for (const r of PLAN.runs) runs.push(await swimRun(ctx, r));

  const results = {}, summaries = {};
  for (const r of runs) {
    results[r.variant] = {};
    summaries[r.variant] = {};
    for (const view of PLAN.views) {
      const rec = r.views[view];
      if (!rec || rec.error) { results[r.variant][view] = { error: rec?.error ?? (r.problems.find((p) => p.startsWith('ERROR')) || 'not shot') }; continue; }
      const legs = legPairs(r.variant, view).map((p) => {
        const d = legDiff(p.a, p.b, p.b.replace(/\.png$/, '-diff.png'));
        return { ...p, ...d };
      });
      const steps = (rec.turn?.steps ?? []).map((s) => s.share).filter(Number.isFinite);
      const path = (rec.turn?.path ?? []).map((s) => s.share).filter(Number.isFinite);
      const summary = viewSummary({ legs, steps, path });
      summaries[r.variant][view] = summary;
      const diffOf = (leg) => legs.find((l) => l.leg === leg && l.settled)?.diff ?? null;
      results[r.variant][view] = { summary, legs, shots: rec.shots, turn: { ...rec.turn, strip: undefined }, walked: rec.walked ? { ...rec.walked, strip: undefined } : null,
        diffs: { still: diffOf('still'), turn: diffOf('turn'), walk: diffOf('walk') }, strips: { turn: rec.turn?.strip ?? [], walk: rec.walked?.strip ?? [] } };
      if (TURN_MAX !== null) {
        for (const [what, v] of [['turn step p95', summary.turnStepP95], ['same yaw out/back max', summary.turnPathMax]]) {
          if (!Number.isFinite(v)) r.problems.push(`${view}: ${what} not measured (${RENDERER})`);
          else if (v > TURN_MAX) r.problems.push(`${view}: ${what} ${v} over MEASURE_SWIM_TURN_MAX ${TURN_MAX} (${RENDERER}: the shadows move while turning in place)`);
        }
      }
      ctx.log(`${r.variant} ${view}: still ${summary.still}, turn ${summary.turnNow}/${summary.turnReturn}, walk ${summary.walkNow}/${summary.walkReturn} (now/settled); `
        + `turn steps p50 ${summary.turnStepP50} p95 ${summary.turnStepP95} max ${summary.turnSteps.max}; same yaw out/back max ${summary.turnPathMax}`);
    }
  }
  const readings = compareSwim(PLAN.pairs, summaries);
  for (const x of readings) {
    ctx.log(`READING ${x.tier} ${x.view}: ${x.variant} vs ${x.base}: ${JSON.stringify(x.delta)} -> ${x.notWorse === null ? `no reading (${x.missing.join(', ')})` : x.notWorse ? 'not worse' : `worse (${x.worse.join('; ')})`}`);
  }
  const failures = runs.flatMap((r) => r.problems.map((p) => `${r.name} ${r.query}: ${p}`));
  const index = { measure: 'shadow-swim', ticket: 'OT3-985', renderer: RENDERER, turnMax: TURN_MAX, window: windowSize, smokeGl: process.env.SMOKE_GL ?? null, hour: HOUR, stillS: STILL_S, mask: GROUND_MASK,
    opts: PLAN.opts, turn: PLAN.turn, walk: PLAN.walk, variants: PLAN.variants, views: PLAN.views, pairs: PLAN.pairs,
    boots: runs.map(({ views, ...r }) => r), results, readings, pass: failures.length === 0, failures };
  writeFileSync(join(OUT, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  writeFileSync(join(OUT, 'index.html'), swimSheet(index));
  ctx.log(`RESULT: ${failures.length ? 'FAIL' : 'PASS'} -> ${join(OUT, 'index.json')} (contact sheet index.html)${failures.length ? `: ${failures.slice(0, 8).join('; ')}` : ''}`);
  ctx.log('NOT JUDGED: whether object shadows go on. Read harness-out/shadow-swim/index.html and the strips.');
  assert.equal(failures.length, 0, failures.join('; '));
}
