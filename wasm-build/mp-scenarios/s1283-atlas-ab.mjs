// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1283 (OT3-1069): THE TEXTURE ATLAS, MEASURED. A measurement, not a gate: it SKIPS unless
// MEASURE_ON=1 (docs/MEASUREMENTS.md), like s989/s990. The atlas (OT3-211, made exact and the
// default by OT3-1069) packs sibling shapes' textures into one per mesh so they merge into fewer
// draw calls; the frame is CPU-bound on draws (s989: engine frame time tracks the displayed one,
// 1300-1700 draws a frame in towns). This puts numbers on it, on both renderers, at fixed views.
//
// Per tier (MEASURE_TIERS, default high; low,mid,high for the ticket's full table), per scene
// (MEASURE_SCENES, ';'-separated ?start= cells, default "Seyda Neen;Balmora;Vivec": s989's views,
// renderer-ab.mjs AB_SCENES) and per renderer (MEASURE_RENDERERS, default webgl2,webgpu; webgpu
// only on the WEBGPU=1 harness image, SMOKE_GL=webgpu-*, else it is left out with a note), boots
// of one retail client at 1280x720 (MEASURE_WINDOW), one after the other, that differ ONLY in
// ?atlas=0 / ?atlas=1 (wasm-build/atlas-ab.mjs ATLAS_VARIANTS): MEASURE_ATLAS_ROUNDS (2) per side,
// alternating B A A B (atlas-ab.mjs bootOrder; OT3-1069 A3: one boot per side could not see a 5%
// change, two "identical" boots of a view differed by up to 62% in frame time and 8% in draws in
// release 2c's run). The FIRST boot is an atlas=1 one, and it fails the run at once when the atlas
// packed no mesh after the settle (atlasGate, with the engine's reasons: __omwAtlas.why), before
// anything is measured. Each boot, like s989: the world
// clock frozen (look-ab.mjs SERVER_RULES) and the character rested to noon, the first spot's sky
// forced Clear (MEASURE_AB_WEATHER_S, 90 s), first person with the vanity orbit off, the view
// distance pinned at the tier's ceiling (vdpin:max), Chrome's frame cap off (MEASURE_UNCAPPED=0
// keeps it); then per view the absolute pose reached and read back, the scene settled
// (_fixedpose.mjs settleScene), a shot, and MEASURE_SAMPLE_S (20, at least 6 so the page's 5 s draw
// window falls inside the view) of displayed frames (rAF deltas) and the engine's 1 s means; then
// ONE reading of window.__omwGlPerf (WebGL2, OT3-1074: draws, program switches, texture binds and
// GPU ms per frame) or globalThis.__omwWgpuPerf (WebGPU: the recorder's draws) and of the engine's
// globalThis.__omwAtlas (atlas on/off, meshes packed, state sets merged, live/peak MB, build ms,
// refusals). Per boot: the boot marks (runtimeInit, firstFrame, netJoined), the wasm heap and GPU
// memory (wasm-build/gpu-memory.mjs).
// Per view the closest atlas=1/atlas=0 pair of shots is diffed (image-diff.mjs; MEASURE_ATLAS_MIN_SSIM
// 0.85, MEASURE_ATLAS_MAX_DIFF 0.08: the atlas must not change the picture), and so are two boots of
// the same side: a view whose atlas pair is no further apart than that passes too (atlas-ab.mjs
// lookCall: NPCs, water and particles move between boots). The shots are kept for the look check by
// eye (harness-out/s1283/<tier>/<scene>/<renderer>-<variant>-r<round>-<view>.png,
// <renderer>-<view>-diff.png): bleeding or stretched textures at tile edges, at grazing angles and at range.
// PASS (atlas-ab.mjs atlasVerdict): every boot drew, atlas=0 reported off and atlas=1 on with meshes
// packed, every view measured on every boot with a fresh draw window, every look pair passing.
// Reported per view: each side's median over its boots, the same-side spread and a call against it
// (a change no larger than two boots of one side differ is "no change"); per renderer and tier: the
// change in draws and frame p50 with its 95% interval over every view and round (pairedEffect) and
// whether the run resolves MEASURE_ATLAS_DETECT (5) percent. Judged only when asked: the draw
// reduction (MEASURE_ATLAS_DRAW_GATE=1: every view draws fewer, by more than its boots' spread) and
// the frame time (MEASURE_ATLAS_FRAME_GATE=1, MEASURE_PERF_TOLERANCE 0.05 plus the spread).
// Result: wasm-build/harness-out/measure-atlas-ab.json (pairs, rows, summary per renderer and tier,
// failures). NOT measured here: warm boots (a second boot on a primed cache) and first-boot time
// beyond the marks; the atlas's own build time is in __omwAtlas.buildMs.
//
//   MEASURE_ON=1 [HARNESS_RENDERER=webgpu] [MEASURE_TIERS=low,mid,high] [MEASURE_SCENES="Balmora"] \
//     SCENARIOS="s1283" bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measuring, num, writeResult } from './_measure.mjs';
import { compareImages, decodePng, diffImage, encodePng, sceneStats } from '../image-diff.mjs';
import { gpuProcessMemory } from '../gpu-memory.mjs';
import { AB_HOUR, AB_WEATHER, abPlan, bootSummary, deadClient, frameSummary, wgpuPerfLine } from '../renderer-ab.mjs';
import { ATLAS_VARIANTS, PERF_SAMPLE, atlasGate, atlasOf, atlasVerdict, bootOrder, drawsOf, lookCall, rowLine, summaryLine, variantQuery, whyLine } from '../atlas-ab.mjs';
import { SERVER_RULES, poseCheck } from '../look-ab.mjs';
import { forceWeather, pinHour, pinViewDistance, poseNow, reachPose, settleScene, setupCamera, snapToSpot } from './_fixedpose.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', 's1283');
const list = (v, d) => (v ?? d).split(/[;,]/).map((s) => s.trim()).filter(Boolean);
const SCENES = (process.env.MEASURE_SCENES ?? 'Seyda Neen;Balmora;Vivec').split(';').map((s) => s.trim()).filter(Boolean);
const TIERS = list(process.env.MEASURE_TIERS, 'high').filter((t) => /^(low|mid|high)$/.test(t));
const WEBGPU_HARNESS = /^webgpu-/.test(process.env.SMOKE_GL ?? '');
const ASKED = list(process.env.MEASURE_RENDERERS, 'webgl2,webgpu').filter((r) => r === 'webgl2' || r === 'webgpu');
const RENDERERS = ASKED.filter((r) => r === 'webgl2' || WEBGPU_HARNESS);
const SETTLE_S = num('MEASURE_SETTLE_S', 15);
const SPOT_SETTLE_S = num('MEASURE_SPOT_SETTLE_S', 4);
const SPOT_MIN_S = num('MEASURE_AB_SPOT_MIN_S', 15);
const QUIET_S = num('MEASURE_AB_QUIET_S', 4);
const CAP_S = num('MEASURE_AB_CAP_S', 60);
const WEATHER_S = num('MEASURE_AB_WEATHER_S', 90);
const HOUR = num('MEASURE_AB_HOUR', AB_HOUR);
const PROBE_S = num('MEASURE_AB_PROBE_S', 3);
const SAMPLE_S = Math.max(6, num('MEASURE_SAMPLE_S', 20));
const ROUNDS = Math.max(1, Math.floor(num('MEASURE_ATLAS_ROUNDS', 2)));
const DETECT = num('MEASURE_ATLAS_DETECT', 5);
const ORDER = bootOrder(ROUNDS);
const MIN_SSIM = num('MEASURE_ATLAS_MIN_SSIM', 0.85);
const MAX_DIFF = num('MEASURE_ATLAS_MAX_DIFF', 0.08);
const PERF_TOL = num('MEASURE_PERF_TOLERANCE', 0.05);
const DRAW_GATE = process.env.MEASURE_ATLAS_DRAW_GATE === '1';
const FRAME_GATE = process.env.MEASURE_ATLAS_FRAME_GATE === '1';
const UNCAPPED = process.env.MEASURE_UNCAPPED !== '0';
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const ONLY = list(process.env.MEASURE_SPOTS, '');
const EXTRA_QUERY = (process.env.MEASURE_AB_QUERY ?? '').trim();

let PLAN = null, PLAN_ERROR = null;
try { PLAN = abPlan(SCENES, ONLY); } catch (e) { PLAN_ERROR = String(e?.message ?? e); }

export const windowSize = process.env.MEASURE_WINDOW || '1280,720';
export const managedPeer = true; // the server's peer follows the client to Balmora and Vivec
const bootMinutes = (sc) => 8 + (SETTLE_S + PROBE_S + 60 + WEATHER_S + 30) / 60
  + sc.views.length * (SPOT_SETTLE_S + QUIET_S + SAMPLE_S + 20) / 60 + new Set(sc.views.map((v) => v.spot)).size * (SPOT_MIN_S + 40) / 60;
export const timeoutMs = ((PLAN ?? []).reduce((m, sc) => m + TIERS.length * Math.max(1, RENDERERS.length) * ORDER.length * bootMinutes(sc), 0) + 15) * 60_000;
export const serverRules = SERVER_RULES;

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const errMsg = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 400);
// Displayed frames (rAF deltas) over a window; on WebGPU also the frames the engine presented.
const sampleFrames = (ms) => `new Promise(function(r){var d=[],last=null,end=performance.now()+${ms};`
  + 'var M=window.Module,R=window.__omwRenderer,g=(M&&M._omw_webgpu_frames&&R&&R.chosen===\'webgpu\')?function(){return Number(M._omw_webgpu_frames());}:null,f0=g?g():null;'
  + 'function f(t){if(last!==null)d.push(+(t-last).toFixed(3));last=t;if(t<end)requestAnimationFrame(f);else r(JSON.stringify({d:d,presented:g?g()-f0:null}));}'
  + 'requestAnimationFrame(f);})';

async function sampleWindow(ctx, c, ms) {
  const rafP = c.evalAsync(sampleFrames(ms));
  const eng = [];
  for (const until = Date.now() + ms; Date.now() < until;) {
    await ctx.sleep(1000);
    const v = Number(await c.eval('window.__frameMs || 0').catch(() => 0));
    if (v > 0) eng.push(v);
  }
  const r = JSON.parse(await rafP);
  return { frame: frameSummary(r.d), engine: frameSummary(eng), presented: r.presented ?? null };
}

const reading = async (c) => JSON.parse(await c.eval(PERF_SAMPLE).catch(() => 'null'));

/** One boot: the views of `sc` on `renderer` at `tier` with the atlas `variant`, round `round`. */
async function measureBoot(ctx, sc, renderer, tier, variant, round) {
  const dir = join(OUT, tier, slug(sc.scene));
  mkdirSync(dir, { recursive: true });
  const name = `at${variant.atlas}r${round}-${renderer === 'webgpu' ? 'gpu' : 'gl2'}-${tier}-${slug(sc.scene)}`.slice(0, 40);
  const t0 = Date.now();
  let c = null;
  try {
    c = await ctx.launchClient(name, variantQuery(tier, variant.atlas, EXTRA_QUERY), { ...BOOT, startCell: sc.scene, renderer,
      chromeArgs: UNCAPPED ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [] });
    const harnessJoinS = (Date.now() - t0) / 1000;
    await c.dismissTour();
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled').catch(() => {});
    await ctx.sleep(SETTLE_S * 1000);
    const boot = bootSummary(JSON.parse(await c.eval('JSON.stringify(window.__omwBoot || {})')), harnessJoinS);
    const run = { renderer: c.renderer, variant: variant.name, round, boot, problems: [], dead: null, shots: {} };
    // OT3-1069 A3: an atlas=1 boot whose atlas packed nothing measures nothing (release 2c's run
    // spent 23 minutes measuring noise and failed at the end).
    const early = atlasOf(await reading(c));
    run.atlasAtSettle = early;
    if (variant.atlas === 1) {
      const gate = atlasGate(early);
      if (gate) return { ...run, error: gate, atlas: early, fatal: true };
      ctx.log(`${tier} ${sc.scene} ${renderer} ${variant.name} r${round}: atlas at the settle: ${early.meshes} meshes of ${early.scanned}, ${early.shapes} shapes, peak ${early.peakMb} MB; left alone: ${whyLine(early.why, 5) || '-'}`);
    }
    const probe = await sampleWindow(ctx, c, PROBE_S * 1000);
    const dead0 = deadClient(probe);
    if (dead0) { run.dead = `after the boot: ${dead0}`; return run; }

    const clock = await pinHour(ctx, c, HOUR);
    if (clock.problem) run.problems.push(clock.problem);
    await snapToSpot(ctx, c, sc.views[0]);
    const filed = await forceWeather(ctx, c, sc.regions, AB_WEATHER, sc.ref);
    for (const r of sc.regions) if (!filed.includes(r)) run.problems.push(`Clear not filed in ${r}`);
    run.camera = await setupCamera(ctx, c, sc.ref);
    await ctx.sleep(WEATHER_S * 1000);
    const pin = await pinViewDistance(ctx, c, { to: 'max' });
    if (!pin.ok) run.problems.push(pin.problem);
    run.viewDist = pin.ok ? pin.pinned.vd : null;

    let spot = null;
    for (const v of sc.views) {
      const first = v.spot !== spot;
      try {
        await reachPose(ctx, c, v, { snap: first, rec: sc.ref });
      } catch (e) {
        run.shots[v.name] = { error: `pose: ${errMsg(e)}` };
        if (first) spot = null;
        continue;
      }
      if (first) spot = v.spot;
      await settleScene(ctx, c, { minS: first ? SPOT_MIN_S : SPOT_SETTLE_S, quietS: QUIET_S, capS: CAP_S });
      let chk = poseCheck(v, await poseNow(c));
      if (!chk.ok) {
        try { chk = await reachPose(ctx, c, v, { snap: chk.moved, rec: sc.ref }); } catch (e) {
          run.shots[v.name] = { error: `pose drifted before the shot: ${errMsg(e)}` };
          continue;
        }
      }
      const png = join(dir, `${renderer}-${variant.name}-r${round}-${v.name}.png`);
      await c.screenshot(png);
      const scene = sceneStats(decodePng(readFileSync(png)));
      const since = Number(await c.eval('Math.round(performance.now())').catch(() => NaN));
      const w = await sampleWindow(ctx, c, SAMPLE_S * 1000);
      const rd = await reading(c);
      const draws = drawsOf(renderer, rd, since);
      const dead = deadClient(w);
      run.shots[v.name] = { png, scene, frame: w.frame, engine: w.engine, presented: w.presented, draws, dead };
      ctx.log(`${tier} ${sc.scene} ${renderer} ${variant.name} r${round} ${v.name}: draws ${draws.draws ?? '?'} (${draws.source ?? 'no counter'}${draws.stale ? ', STALE' : ''}), `
        + `progs ${draws.progs ?? '-'}, texb ${draws.texb ?? '-'}, gpu ${draws.gpuMs ?? '-'} ms; frame p50 ${w.frame.p50} p95 ${w.frame.p95} ms, engine p50 ${w.engine.p50} ms; ${scene.colours} colours`);
      if (renderer === 'webgpu' && rd?.wgpu) ctx.log(`${tier} ${sc.scene} ${renderer} ${variant.name} ${v.name}: wgpu perf ${wgpuPerfLine(rd.wgpu)}`);
      if (dead) { run.dead = `${v.name}: ${dead}`; break; }
    }
    const last = await reading(c);
    run.atlas = atlasOf(last);
    const mem = JSON.parse(await c.eval('JSON.stringify(window.__omwMem ? { heapMb: window.__omwMem.heapMb, peakMb: window.__omwMem.peakMb } : null)').catch(() => 'null'));
    run.memory = { wasmHeapMb: mem?.heapMb ?? null, wasmPeakMb: mem?.peakMb ?? null, gpu: gpuProcessMemory(c.chromePid) };
    ctx.log(`${tier} ${sc.scene} ${renderer} ${variant.name} r${round}: atlas ${run.atlas ? JSON.stringify(run.atlas) : 'not reported'}; first frame ${boot.firstFrameS} s, joined ${boot.harnessJoinS} s; `
      + `wasm ${run.memory.wasmHeapMb} MB, gpu ${run.memory.gpu.drm ? `${run.memory.gpu.drm.totalMb} MB (${run.memory.gpu.drm.driver})` : run.memory.gpu.error ?? `rss ${run.memory.gpu.rssMb} MB`}`);
    for (const p of run.problems) ctx.log(`${tier} ${sc.scene} ${renderer} ${variant.name}: PROBLEM ${p}`);
    return run;
  } catch (e) {
    ctx.log(`${tier} ${sc.scene} ${renderer} ${variant.name}: ERROR ${errMsg(e)}`);
    return { error: String(e?.message ?? e).slice(0, 2000) };
  } finally {
    await c?.close?.();
  }
}

// Per view: the shots of every boot of each side (round order), the closest atlas0/atlas1 pair diffed
// (its diff image kept) and the closest same-side pair as the noise reference (atlas-ab.mjs lookCall).
function lookPair(sc, renderer, runs, dir) {
  return sc.views.map((v) => {
    const s0 = runs.atlas0.map((r) => r?.error ? { error: `boot: ${r.error}` } : r?.shots?.[v.name] ?? { error: 'not measured' });
    const s1 = runs.atlas1.map((r) => r?.error ? { error: `boot: ${r.error}` } : r?.shots?.[v.name] ?? { error: 'not measured' });
    const view = { name: v.name, atlas0: s0, atlas1: s1, look: null };
    const p0 = s0.filter((s) => s?.png), p1 = s1.filter((s) => s?.png);
    if (!p0.length || !p1.length) return view;
    try {
      const img = new Map();
      const load = (s) => img.get(s.png) ?? img.set(s.png, decodePng(readFileSync(s.png))).get(s.png);
      const cmp = (a, b) => ({ a, b, ...compareImages(load(a), load(b)) });
      const cross = p0.flatMap((a) => p1.map((b) => cmp(a, b)));
      const noise = [p0, p1].filter((ps) => ps.length >= 2).flatMap((ps) => ps.slice(1).map((b) => cmp(ps[0], b)));
      const best = cross.slice().sort((x, y) => y.ssim - x.ssim)[0];
      writeFileSync(join(dir, `${renderer}-${v.name}-diff.png`), encodePng(diffImage(load(best.a), best)));
      view.look = lookCall(cross, noise, { minSsim: MIN_SSIM, maxDiffShare: MAX_DIFF });
    } catch (e) {
      view.look = { error: errMsg(e) };
    }
    return view;
  });
}

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1; docs/MEASUREMENTS.md)'); return; }
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  assert.ok(PLAN, `the plan: ${PLAN_ERROR}`);
  assert.ok(TIERS.length, `MEASURE_TIERS=${process.env.MEASURE_TIERS}: low, mid or high`);
  assert.ok(RENDERERS.length, `MEASURE_RENDERERS=${process.env.MEASURE_RENDERERS}: webgl2 or webgpu (webgpu needs the WEBGPU=1 harness image)`);
  if (ASKED.includes('webgpu') && !WEBGPU_HARNESS) ctx.log(`NOTE: SMOKE_GL=${process.env.SMOKE_GL ?? '(unset)'}: no WebGPU harness image, so the WebGPU pairs are left out (HARNESS_RENDERER=webgpu on an OMW_WEBGPU=1 bake runs them)`);
  mkdirSync(OUT, { recursive: true });
  ctx.log(`tiers ${TIERS.join(',')}; scenes ${SCENES.join(' | ')}; renderers ${RENDERERS.join(',')}; boots ${ORDER.map((b) => `${b.variant.name}#${b.round}`).join(' ')}; `
    + `window ${windowSize}; ${SAMPLE_S} s a view, frame cap ${UNCAPPED ? 'off' : 'on'}; look ssim >= ${MIN_SSIM}, diff <= ${MAX_DIFF}; `
    + `gates: draws ${DRAW_GATE ? 'on' : 'off'}, frame ${FRAME_GATE ? `on (${PERF_TOL})` : 'off'}; budget ${Math.round(timeoutMs / 60_000)} min`);
  const pairs = [];
  const result = (verdict) => ({ measure: 'atlas-ab', ticket: 'OT3-1069', tiers: TIERS, window: windowSize,
    smokeGl: process.env.SMOKE_GL ?? null, uncapped: UNCAPPED, hour: HOUR, weather: 'clear', sampleS: SAMPLE_S, rounds: ROUNDS,
    order: ORDER.map((b) => `${b.variant.name}#${b.round}`), detect: DETECT,
    thresholds: { minSsim: MIN_SSIM, maxDiffShare: MAX_DIFF, drawGate: DRAW_GATE, frameGate: FRAME_GATE, perfTolerance: PERF_TOL },
    pairs, rows: verdict.rows, summary: verdict.summary, pass: verdict.pass, failures: verdict.failures });
  for (const tier of TIERS) {
    for (const sc of PLAN) {
      for (const renderer of RENDERERS) {
        const runs = { atlas0: [], atlas1: [] };
        for (const { variant, round } of ORDER) {
          const run = await measureBoot(ctx, sc, renderer, tier, variant, round);
          runs[variant.name][round] = run;
          if (run.fatal) {
            // Nothing to measure: the atlas built nothing (atlasGate). Stop here, say why.
            pairs.push({ scene: sc.scene, renderer, tier, runs, views: [] });
            const file = writeResult('measure-atlas-ab', result({ rows: [], summary: [], pass: false, failures: [`${tier} ${sc.scene} ${renderer} ${variant.name}#${round}: ${run.error}`] }));
            ctx.log(`RESULT: FAIL at the first atlas=1 boot, nothing measured -> ${file}: ${run.error}`);
            assert.fail(`${tier} ${sc.scene} ${renderer}: ${run.error}`);
          }
        }
        const views = lookPair(sc, renderer, runs, join(OUT, tier, slug(sc.scene)));
        pairs.push({ scene: sc.scene, renderer, tier, runs, views });
      }
    }
  }
  const verdict = atlasVerdict(pairs, { drawGate: DRAW_GATE, frameGate: FRAME_GATE, frameTolerance: PERF_TOL, detect: DETECT });
  for (const r of verdict.rows) ctx.log(rowLine(r));
  for (const s of verdict.summary) ctx.log(summaryLine(s, DETECT));
  // The shots' paths stay; the per-view objects are already in the rows.
  const file = writeResult('measure-atlas-ab', result(verdict));
  ctx.log(`RESULT: ${verdict.pass ? 'PASS' : 'FAIL'}: ${verdict.rows.length} views measured -> ${file}${verdict.pass ? '' : `: ${verdict.failures.join('; ')}`}`);
  assert.ok(verdict.pass, verdict.failures.join('; '));
}
