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
//   frames  at each spot, after MEASURE_SPOT_SETTLE_S (4): every displayed frame's time
//           (requestAnimationFrame deltas, Chrome's frame cap off: --disable-gpu-vsync
//           --disable-frame-rate-limit, MEASURE_UNCAPPED=0 keeps it) and the engine's own 1 s
//           mean (window.__frameMs) over MEASURE_SAMPLE_S (10): p50/p95/p99 per spot and per run;
//   memory  the JS heap (CDP Runtime.getHeapUsage), the wasm heap, the tab where Chrome says
//           (measureUserAgentSpecificMemory), and GPU memory where the box can say
//           (wasm-build/gpu-memory.mjs: the GPU process's DRM fdinfo on Linux -- VRAM on the Arc --
//           and its RSS);
//   cpu     (OT3-960) over each spot's sample window and over the whole run: CPU time per Chrome
//           process type (gpu-process, renderer, browser, utility; cores = CPU s per wall s) and
//           per thread (CrRendererMain = the engine's main thread, CrGpuMain / VizCompositorThread
//           = the GPU process's), and the share of wall time each GPU engine was busy (the GPU
//           process's DRM fdinfo drm-engine-*, i915/amdgpu; drm-cycles-* on xe) -- so a reader can
//           tell whether WebGPU frames are GPU-bound or CPU-bound (wasm-build/gpu-memory.mjs
//           cpuUsage). Reported only: the report's cpu table, no verdict;
//   shots   a PNG per spot (harness-out/s989/<scene>/<renderer>-<spot>.png); the spots are fixed
//           turns (face:) from where the character stands: the four compass horizons and one
//           view down onto the ground.
// Then per spot the WebGL2/WebGPU pair is diffed (wasm-build/image-diff.mjs: ssim, diffShare of
// perceptually different pixels, a heat map <spot>-diff.png). The world clock is frozen
// ([time] scale = 0, MEASURE_TIME_SCALE) so both runs of a scene see the same hour and sky.
// Result: wasm-build/harness-out/measure-renderer-ab-<tier>.json (scenes[].runs, scenes[].parity,
// perf: perf-table.mjs's table and verdict, parity summary, pass, failures) and
// measure-renderer-ab-<tier>.perf.jsonl (perf-ab.mjs rows: concatenate the files of several
// machines and `node wasm-build/perf-table.mjs all.jsonl` gives the cross-machine table).
// PASS: every run on the renderer it asked for, every shot a rendered scene, every pair within
// MEASURE_PARITY_MIN_SSIM (0.80) and MEASURE_PARITY_MAX_DIFF (0.10, share of pixels), the two
// runs within 64 u of each other; frame time only reported (MEASURE_PERF_GATE=1 fails where
// WebGPU is worse than MEASURE_PERF_TOLERANCE, 0.05). Thresholds are provisional: the first
// run's numbers set them. NOT measured: GPU time per frame (needs engine-side timestamp queries;
// the GPU engines' busy share over a window is in cpu),
// a door's cell load, download size (one dual-renderer engine: docs/WEBGPU.md WG3 has the delta).
// NPCs walk between the two runs of a scene, so a spot with one in view differs by that much.
//
//   MEASURE_ON=1 HARNESS_RENDERER=webgpu [MEASURE_SCENES="Seyda Neen"] [MEASURE_TIER=high] \
//     ENGINE_TAG=morrowind:webgpu SCENARIOS="s989" bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measuring, num, writeResult } from './_measure.mjs';
import { compareImages, decodePng, diffImage, encodePng, parityVerdict, sceneStats } from '../image-diff.mjs';
import { chromeCpuSnapshot, cpuLine, cpuUsage, gpuProcessMemory } from '../gpu-memory.mjs';
import { abVerdict, bootSummary, cpuTable, frameSummary, wgpuPerfLine } from '../renderer-ab.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', 's989');
const SCENES = (process.env.MEASURE_SCENES ?? 'Seyda Neen;Balmora;Vivec').split(';').map((s) => s.trim()).filter(Boolean);
const RENDERERS = (process.env.MEASURE_RENDERERS ?? 'webgl2,webgpu').split(',').map((s) => s.trim()).filter((r) => r === 'webgl2' || r === 'webgpu');
const TIER = /^(low|mid|high)$/.test(process.env.MEASURE_TIER ?? '') ? process.env.MEASURE_TIER : 'high';
const SETTLE_S = num('MEASURE_SETTLE_S', 15);
const SPOT_SETTLE_S = num('MEASURE_SPOT_SETTLE_S', 4);
const SAMPLE_S = num('MEASURE_SAMPLE_S', 10);
const MIN_SSIM = num('MEASURE_PARITY_MIN_SSIM', 0.8);
const MAX_DIFF = num('MEASURE_PARITY_MAX_DIFF', 0.1);
const PERF_TOL = num('MEASURE_PERF_TOLERANCE', 0.05);
const PERF_GATE = process.env.MEASURE_PERF_GATE === '1';
const UNCAPPED = process.env.MEASURE_UNCAPPED !== '0';
const MACHINE = process.env.MEASURE_MACHINE || process.env.PERF_MACHINE || 'local';
const BOOT = { retail: true, joinTimeoutMs: 420_000 };

// Offsets from the character's own pose (world units; +y north).
const ALL_SPOTS = [
  { name: 'north', dx: 0, dy: 9000, dz: 200 },
  { name: 'east', dx: 9000, dy: 0, dz: 200 },
  { name: 'south', dx: 0, dy: -9000, dz: 200 },
  { name: 'west', dx: -9000, dy: 0, dz: 200 },
  { name: 'ground', dx: 1500, dy: 3000, dz: -900 },
];
const SPOTS = process.env.MEASURE_SPOTS
  ? ALL_SPOTS.filter((s) => process.env.MEASURE_SPOTS.split(',').map((x) => x.trim()).includes(s.name))
  : ALL_SPOTS;

export const windowSize = process.env.MEASURE_WINDOW || '1280,720';
export const managedPeer = true; // the server's peer follows the client to Balmora and Vivec
export const timeoutMs = (SCENES.length * RENDERERS.length * (8 + SPOTS.length * (SPOT_SETTLE_S + SAMPLE_S + 3) / 60 + SETTLE_S / 60) + 15) * 60_000;
export const serverRules = `\n[time]\nscale = ${num('MEASURE_TIME_SCALE', 0)}\n`;

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const sampleFrames = (ms) => `new Promise(function(r){var d=[],last=null,end=performance.now()+${ms};`
  + 'function f(t){if(last!==null)d.push(+(t-last).toFixed(3));last=t;if(t<end)requestAnimationFrame(f);else r(JSON.stringify(d));}'
  + 'requestAnimationFrame(f);})';
const TAB_MEM = '(async function(){ if (!window.crossOriginIsolated || !performance.measureUserAgentSpecificMemory) return null;'
  + ' var t = new Promise(function(r){ setTimeout(function(){ r(null); }, 25000); });'
  + ' var m = performance.measureUserAgentSpecificMemory().then(function(x){ return Math.round(x.bytes / 1048576); }, function(){ return null; });'
  + ' return Promise.race([m, t]); })()';

async function measureRun(ctx, scene, renderer) {
  const name = `ab-${renderer === 'webgpu' ? 'gpu' : 'gl2'}-${slug(scene)}`.slice(0, 40);
  const dir = join(OUT, slug(scene));
  mkdirSync(dir, { recursive: true });
  const t0 = Date.now();
  let c = null;
  try {
    c = await ctx.launchClient(name, `&tier=${TIER}`, { ...BOOT, startCell: scene, renderer,
      chromeArgs: UNCAPPED ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [] });
    const harnessJoinS = (Date.now() - t0) / 1000;
    await c.dismissTour();
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled').catch(() => {});
    await ctx.sleep(SETTLE_S * 1000);
    const boot = bootSummary(JSON.parse(await c.eval('JSON.stringify(window.__omwBoot || {})')), harnessJoinS);
    const pose = JSON.parse(await c.eval('window.omw.state.pose||"null"'));
    assert.ok(pose, `${scene} ${renderer}: the client has a pose`);
    const shots = [], frameMs = [], engineMs = [];
    const cpuRun0 = chromeCpuSnapshot(c.chromePid);
    for (const s of SPOTS) {
      await c.eval(`window.omw.send('face:${Math.round(pose.x + s.dx)},${Math.round(pose.y + s.dy)},${Math.round(pose.z + s.dz)}'); 1`);
      await ctx.sleep(SPOT_SETTLE_S * 1000);
      const png = join(dir, `${renderer}-${s.name}.png`);
      await c.screenshot(png);
      const stats = sceneStats(decodePng(readFileSync(png)));
      const cpu0 = chromeCpuSnapshot(c.chromePid);
      const rafP = c.evalAsync(sampleFrames(SAMPLE_S * 1000));
      const eng = [];
      const until = Date.now() + SAMPLE_S * 1000;
      while (Date.now() < until) {
        await ctx.sleep(1000);
        const v = Number(await c.eval('window.__frameMs || 0').catch(() => 0));
        if (v > 0) eng.push(v);
      }
      const raf = JSON.parse(await rafP);
      const cpu = cpuUsage(cpu0, chromeCpuSnapshot(c.chromePid));
      frameMs.push(...raf); engineMs.push(...eng);
      const f = frameSummary(raf);
      // OT3-983: the WebGPU recording's own breakdown (wgpu_scene.cpp, a 5 s window): where the
      // CPU time of a frame goes (drawMs inside Scene::draw, lookups, encoder calls, uploads).
      const wgpuPerf = renderer === 'webgpu'
        ? JSON.parse(await c.eval('JSON.stringify(globalThis.__omwWgpuPerf || null)').catch(() => 'null')) : null;
      shots.push({ spot: s.name, png, scene: stats, frame: f, engine: frameSummary(eng), cpu, wgpuPerf });
      ctx.log(`${scene} ${renderer} ${s.name}: frame p50 ${f.p50} p95 ${f.p95} p99 ${f.p99} ms (${f.frames} frames), engine p50 ${frameSummary(eng).p50} ms, ${stats.colours} colours lum ${stats.meanLum}`);
      ctx.log(`${scene} ${renderer} ${s.name}: ${cpuLine(cpu)}`);
      if (wgpuPerf) ctx.log(`${scene} ${renderer} ${s.name}: wgpu perf ${wgpuPerfLine(wgpuPerf)}`);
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
    return { renderer: c.renderer, pose, boot, frame: frameSummary(frameMs), engine: frameSummary(engineMs), frameMs, memory, cpu, shots };
  } catch (e) {
    ctx.log(`${scene} ${renderer}: ERROR ${String(e?.message ?? e).split('\n')[0]}`);
    return { error: String(e?.message ?? e).slice(0, 4000) };
  } finally {
    await c?.close?.();
  }
}

function parityOf(scene, runs) {
  const [a, b] = ['webgl2', 'webgpu'].map((r) => runs[r]);
  if (!a || !b || a.error || b.error) return [];
  const apart = a.pose && b.pose ? Math.hypot(a.pose.x - b.pose.x, a.pose.y - b.pose.y, (a.pose.z ?? 0) - (b.pose.z ?? 0)) : NaN;
  return SPOTS.map((s) => {
    const sa = a.shots.find((x) => x.spot === s.name), sb = b.shots.find((x) => x.spot === s.name);
    if (!sa || !sb) return { spot: s.name, error: 'a screenshot is missing' };
    try {
      const ia = decodePng(readFileSync(sa.png)), ib = decodePng(readFileSync(sb.png));
      const cmp = compareImages(ia, ib);
      const diff = join(dirname(sa.png), `${s.name}-diff.png`);
      writeFileSync(diff, encodePng(diffImage(ia, cmp)));
      const v = parityVerdict(cmp, { minSsim: MIN_SSIM, maxDiffShare: MAX_DIFF });
      return { spot: s.name, ssim: cmp.ssim, diffShare: cmp.diffShare, meanDelta: cmp.meanDelta, poseApart: Number.isFinite(apart) ? Math.round(apart) : null, diff, ...v };
    } catch (e) {
      return { spot: s.name, error: String(e?.message ?? e) };
    }
  });
}

const engineFiles = () => Object.fromEntries(['openmw.wasm', 'openmw.wasm.br', 'openmw.js', 'openmw.js.br', 'openmw.data', 'openmw.data.br']
  .map((f) => { try { return [f, statSync(join(ROOT, 'play', f)).size]; } catch { return [f, null]; } }));

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1; docs/MEASUREMENTS.md)'); return; }
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  if (!/^webgpu-/.test(process.env.SMOKE_GL ?? '')) {
    ctx.log(`NOTE: SMOKE_GL=${process.env.SMOKE_GL ?? '(unset)'}: the WebGPU client needs the WEBGPU=1 harness image (HARNESS_RENDERER=webgpu); it fails fast without a Vulkan adapter`);
  }
  mkdirSync(OUT, { recursive: true });
  ctx.log(`scenes ${SCENES.join(' | ')}; renderers ${RENDERERS.join(',')}; tier ${TIER}; window ${windowSize}; spots ${SPOTS.map((s) => s.name).join(',')}; `
    + `${SAMPLE_S} s a spot, frame cap ${UNCAPPED ? 'off' : 'on'}; parity ssim >= ${MIN_SSIM}, diff <= ${MAX_DIFF}`);
  const scenes = [];
  for (const scene of SCENES) {
    const runs = {};
    for (const r of RENDERERS) runs[r] = await measureRun(ctx, scene, r);
    const parity = parityOf(scene, runs);
    for (const p of parity) ctx.log(`${scene} parity ${p.spot}: ${p.error ?? `ssim ${p.ssim}, ${Math.round(p.diffShare * 1000) / 10}% differ, apart ${p.poseApart} u -> ${p.pass ? 'ok' : p.reasons.join(', ')}`}`);
    // The raw rAF deltas stay out of the report (thousands a run): their summary is in run.frame.
    scenes.push({ scene, runs, parity });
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
    window: windowSize, smokeGl: process.env.SMOKE_GL ?? null, uncapped: UNCAPPED, timeScale: num('MEASURE_TIME_SCALE', 0), thresholds,
    engineFiles: engineFiles(), scenes, perf: verdict.perf, cpu, parity: verdict.parity, pass: verdict.pass, failures: verdict.failures });
  writeFileSync(file.replace(/\.json$/, '.perf.jsonl'), verdict.rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  ctx.log(`perf: ${verdict.perf.verdict}${verdict.perf.worse.length ? `: ${verdict.perf.worse.join('; ')}` : ''}`);
  ctx.log(`RESULT: ${verdict.pass ? 'PASS' : 'FAIL'}: parity ${verdict.parity.passed}/${verdict.parity.pairs} pairs`
    + (verdict.parity.worst ? ` (worst ${verdict.parity.worst.scene} ${verdict.parity.worst.spot} ssim ${verdict.parity.worst.ssim})` : '')
    + ` -> ${file}${verdict.pass ? '' : `: ${verdict.failures.join('; ')}`}`);
  assert.ok(verdict.pass, verdict.failures.join('; '));
}
