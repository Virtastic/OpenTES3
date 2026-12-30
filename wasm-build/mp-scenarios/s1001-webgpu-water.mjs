// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1001 (OT3-250, WG8 acceptance): THE WATER, WebGPU against WebGL2: reflections and refraction at
// the Seyda Neen docks and in an interior with water, the ripples, the clip plane. Run once per
// renderer pass (HARNESS_RENDERER=both on one OMW_WEBGPU=1 engine), s992's way: the same absolute
// cameras on both, side by side on a contact sheet.
//
// The plan (wasm-build/webgpu-accept-sky.mjs WATER_*, pinned by server/test/webgpu-accept-sky.test.ts):
// one retail client, the world clock frozen and the character rested to noon (look-ab.mjs
// SERVER_RULES), the sky forced Clear in the Bitter Coast and the Ascadian Isles (ChangeWeather on
// Fargoth), first person with the vanity orbit off; every view an absolute camera read back
// before the shot (look-ab.mjs poseCheck) and settled (_fixedpose.mjs settleScene):
//   bay, shore    the Seyda Neen start (s990's poses): the bay's waterline and reflection, the docks
//                 and the shore across the water;
//   dock          knee-deep beside the docks (snapto onto the seabed at -9856,-73216, 32 u under
//                 the water), facing the prison ship: its reflection, the pilings through the water;
//   ripples       S1001_STEPS short steps there (walk: forward and back), then at once, unsettled,
//                 down at the water round the feet: the ripples, of a wake the held engine makes itself (OT3-1193);
//   cabin, cabin-down   into Shunned Shipwreck, Cabin by PositionCell (a quest's way, _trib.mjs
//                 jump: an interior with water at 50, flooded over its furniture, no actor in it):
//                 across the cabin, then down into the water.
// Each a PNG wasm-build/harness-out/webgpu-water/<renderer>-<view>.png with S1001_SAMPLE_S (5 s)
// of displayed frames (p50/p95). OT3-250: the Clear sky is WAITED FOR (_webgpuab.mjs awaitSky on the
// page's skyWeather mirror, up to S1001_ARRIVE_S, default SKY_ARRIVE_S 180 s, at least
// S1001_WEATHER_S): webgpu-b7c6786's WebGL2 bay was shot in the rain the region was already
// turning to (the server said "bitter coast region|0|4|0.96"; the ChangeWeather was queued behind
// it), its WebGPU bay in the sun. The ripples and the two cabin views are judged as dim views
// (WATER_VIEWS dim: one water surface, a dark interior over dark water; isScene's 5-bit rule).
// OT3-1013: after the sky wait and the camera setup the client logs the view distance the dynamic
// controller chose free and is pinned at the tier's ceiling ('vdpin:max', _webgpuab.mjs
// pinViewDist): free, each renderer fogged the bay at the distance its own frame time earned.
// Every shot records its view distance and its sky.
//
// FAILS, on both passes: the hour, the weather (filed, and drawn by the engine), a view distance
//   that does not pin, a pose not reached, a shot that is not a rendered scene, the cabin not reached.
// FAILS, on the WebGPU pass only: THE CLIP PLANE (clipVerdict): no "[gpu] water clip plane:" line
//   (the reflection/refraction cameras never drew), or one that does not follow the device's
//   features ("[gpu] features: have=..."): with clip-distances a "clip-distances" line must appear,
//   without it "discard" and never "clip-distances" (a "discard" beside "clip-distances" is a
//   vertex module without its .clip variant: noted); THE RIPPLES (ripplesVerdict): no
//   "[gpu] ripples: compute" line; and (_webgpuab.mjs) frames dropped at a shot, any
//   "[gpu] error type=", "[gpu] ... not recorded" or "[gpu] device lost" line (the ripple compute
//   modules' validation included: read-only storage textures need Chrome 124+), the renderer
//   decision failing rendererVerdict at the end.
// The contact sheet (harness-out/webgpu-water/index.html, written by the pass that ends second
// when both are on record for one engine) is the by-eye match the ticket asks for: reflections,
// refraction, the ripples. Its ssim numbers are not a verdict in the cabin; outdoors waves and rings are held
// still (OT3-1193) and a pair under 0.97 FAILS that pass (stillPairVerdict), as does a pair shot at two
// view distances, or under two skies once settled (_webgpuab.mjs acceptPairVerdict: not the same picture).
//
// Run it (after an OMW_WEBGPU=1 TEST_HOOKS=1 engine bake tagged morrowind:webgpu-<tag>, with
// wgsl/out regenerated so the bake carries the .clip vertex variants, and the tier2 peer):
//   SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:webgpu-<tag> PEER_TAG=openmw-mp:tier2 \
//     HARNESS_RENDERER=both HARNESS_GPU=intel SCENARIOS="s1001" LOG=<file> bash ci/jenkins/run-harness.sh
// It SKIPS on an engine that is not a WebGPU bake (play/openmw.js preloads no
// /resources/shaders/wgsl), so a default sweep does not pay for it.
//
// RETAIL DATA REQUIRED; a TEST_HOOKS engine (snapto:, face:, walk:, rest:, mwscript:).
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { cellOf } from './_dayone.mjs';
import { jump } from './_trib.mjs';
import { forceWeather, pinHour, poseNow, reachPose, setupCamera } from './_fixedpose.mjs';
import { awaitSky, envNum, openPass, webgpuBakeHere } from './_webgpuab.mjs';
import { profileQuery } from '../frame-profile.mjs';
import { SERVER_RULES } from '../look-ab.mjs';
import { SKY_ARRIVE_S, SKY_REGIONS, SKY_WEATHER, WATER_INTERIOR, WATER_SPOTS, WATER_VIEWS, clipVerdict, ripplesVerdict } from '../webgpu-accept-sky.mjs';

const HOUR = envNum('S1001_HOUR', 12);
const WEATHER_S = envNum('S1001_WEATHER_S', 60);
const ARRIVE_S = envNum('S1001_ARRIVE_S', SKY_ARRIVE_S);
const SAMPLE_S = envNum('S1001_SAMPLE_S', 5);
const STEPS = envNum('S1001_STEPS', 3);
const UNCAPPED = process.env.S1001_UNCAPPED !== '0';
/** S1001_TIER=high: the page on that quality step (a pair of pictures for the eye, PICTURES section 11). Without it what this card gets by itself. */
const TIER = /^(low|mid|high)$/.test(process.env.S1001_TIER ?? '') ? `&tier=${process.env.S1001_TIER}` : '';

export const windowSize = process.env.S1001_WINDOW || '1280,720';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;
export const serverRules = SERVER_RULES; // [time] scale = 0, [rules] restSky = "personal" (OT3-979)

const errMsg = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 400);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (webgpuBakeHere() === false) { ctx.log('SKIP: play/ is not an OMW_WEBGPU=1 bake (openmw.js preloads no /resources/shaders/wgsl): the WebGL2/WebGPU pairs need one'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const pass = openPass(ctx, { dir: 'webgpu-water', title: 's1001 WebGPU water', ticket: 'OT3-250', sampleS: SAMPLE_S,
    intro: 'OT3-250, WG8 acceptance: the Seyda Neen docks (reflection, refraction, ripples) and an interior with water, the same cameras on both renderers.' });
  const { failures, manifest } = pass;
  ctx.log(`pass ${pass.renderer} (SMOKE_GL=${process.env.SMOKE_GL ?? '(unset)'}); hour ${HOUR}, Clear; views ${WATER_VIEWS.map((v) => v.name).join(',')}`);
  const chromeArgs = UNCAPPED ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [];

  try {
    const a = await ctx.launchClient('water', TIER + profileQuery(), { ...BOOT, chromeArgs });
    try {
      await a.dismissTour().catch(() => {});
      pass.client(a);
      await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled').catch(() => {});
      const hour = await pinHour(ctx, a, HOUR);
      ctx.log(`  hour ${hour.h0} -> ${hour.hour} (want ${HOUR})${hour.problem ? ` WRONG: ${hour.problem}` : ''}`);
      if (hour.problem) failures.push(hour.problem);
      const t0 = Date.now();
      const filed = await forceWeather(ctx, a, SKY_REGIONS, SKY_WEATHER.clear);
      for (const r of SKY_REGIONS) if (!filed.includes(r)) failures.push(`Clear not filed in ${r} (ChangeWeather on Fargoth)`);
      const sky = await awaitSky(ctx, a, SKY_WEATHER.clear, { timeoutS: ARRIVE_S });
      manifest.checks.sky = sky;
      ctx.log(`  Clear filed in ${filed.join(', ') || 'nothing'}; sky ${sky.arrived ? `arrived (${JSON.stringify(sky.sky)})` : `NOT arrived: ${sky.reason}`} ${Math.round((Date.now() - t0) / 1000)} s after the change`);
      if (sky.mirror && !sky.arrived) failures.push(`the sky never became clear in ${ARRIVE_S} s: ${sky.reason}`);
      if (!sky.mirror) failures.push(`${sky.reason}; Clear is unconfirmed`);
      const left = t0 + WEATHER_S * 1000 - Date.now();
      if (left > 0) await ctx.sleep(left);
      ctx.log(`  camera ${await setupCamera(ctx, a)}`);
      await pass.pinViewDist(a); // OT3-1013: the tier's ceiling on both renderers

      let spot = null;
      let inside = { ...WATER_INTERIOR.at };
      for (const v of WATER_VIEWS) {
        if (v.interior && spot !== 'interior') {
          await jump(ctx, a, WATER_INTERIOR.via, WATER_INTERIOR.cell, WATER_INTERIOR.at, 'the walk to the shipwreck is not played');
          spot = 'interior';
          const c = await cellOf(a);
          if (c.toLowerCase() !== WATER_INTERIOR.cell.toLowerCase()) { failures.push(`the cabin was not reached (in "${c}")`); break; }
          await ctx.sleep(3000); // the body settles at the surface
          const p = await poseNow(a);
          if (p) inside = { x: p.x, y: p.y, z: p.z };
          ctx.log(`  in the cabin at ${JSON.stringify(inside)} (PositionCell to ${JSON.stringify(WATER_INTERIOR.at)}, the water at ${WATER_INTERIOR.waterLevel})`);
        }
        // Indoors the body stays where PositionCell left it (afloat: a snap would trace it down onto
        // the cabin floor under the water); only the camera turns.
        const want = v.interior ? { ...inside, yaw: v.yaw, pitch: v.pitch } : { ...WATER_SPOTS[v.spot], yaw: v.yaw, pitch: v.pitch };
        try {
          await reachPose(ctx, a, want, { snap: !v.interior && v.spot !== spot });
        } catch (e) {
          failures.push(`${v.name}: pose: ${errMsg(e)}`);
          continue;
        }
        if (!v.interior) spot = v.spot;
        if (v.ripples) {
          // Steps in the water (forward and back), then the pose again at once: the ripples the
          // steps left are the picture, so no settle.
          for (let i = 0; i < STEPS; i++) {
            await a.cmd(`walk:0,${i % 2 ? -1 : 1},500`);
            await ctx.sleep(700);
          }
          // OT3-1193: held, the engine makes its own wake round the body, so it has to stand on the very spot again.
          await reachPose(ctx, a, want, { snap: true }).catch((e) => failures.push(`${v.name}: pose after the steps: ${errMsg(e)}`));
          await pass.shot(a, v.name, { what: v.what, dim: v.dim, still: v.still, settle: false });
        } else {
          await pass.shot(a, v.name, { what: v.what, dim: v.dim, still: v.still });
        }
        if (v.interior) {
          const z = (manifest.views.at(-1)?.pose?.z);
          if (Number.isFinite(z)) pass.note(v.name, `the body at z ${Math.round(z)}, the cabin's water at ${WATER_INTERIOR.waterLevel}`);
        }
      }

      if (pass.mode) {
        const lines = pass.gpuSince(a, 0);
        const clip = clipVerdict(lines);
        const rip = ripplesVerdict(lines);
        manifest.checks.clip = clip;
        manifest.checks.ripples = rip;
        ctx.log(`  WebGPU clip plane: ${clip.modes.join(', ') || 'no line'} (device clip-distances ${clip.clipDistances}) -> ${clip.ok ? 'ok' : clip.reason}${clip.note ? `; ${clip.note}` : ''}`);
        ctx.log(`  WebGPU ripples: ${rip.ok ? rip.line : rip.reason}`);
        if (!clip.ok) failures.push(`clip plane: ${clip.reason}`);
        if (!rip.ok) failures.push(`ripples: ${rip.reason}`);
        for (const v of ['dock', 'cabin']) pass.note(v, `clip plane ${clip.modes.join(', ') || '-'} (device clip-distances ${clip.clipDistances}); ripples ${rip.ok ? 'compute' : 'NOT on compute'}`);
      }
      await pass.endClient(a);
    } finally {
      await a.close?.();
    }
  } catch (e) {
    failures.push(`the run stopped: ${errMsg(e)}`);
    throw e;
  } finally {
    pass.finish(WATER_VIEWS.map((v) => v.name), (n) => WATER_VIEWS.find((v) => v.name === n)?.what ?? '');
  }
  for (const f of failures) ctx.log(`FAIL: ${f}`);
  ctx.log(`RESULT ${pass.renderer}: ${failures.length ? 'FAIL' : 'PASS'}: ${manifest.views.length}/${WATER_VIEWS.length} shots -> ${pass.out}`);
  assert.equal(failures.length, 0, failures.join('; '));
}
