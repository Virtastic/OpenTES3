// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-257 (WG15): the pure half of s989 (WebGPU vs WebGL2 side by side): frame-time summaries,
// boot times, the perf-ab-shaped rows perf-table.mjs aggregates across machines, and the
// verdict. Kept out of the scenario so server/test can pin it without a browser.

import { perfVerdict } from './perf-table.mjs';

/** Nearest-rank quantile (as _measure.mjs); NaN when empty. */
export function quantile(xs, q) {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil(q * s.length) - 1))];
}

const r2 = (x) => (Number.isFinite(x) ? Number(x.toFixed(2)) : null);

/**
 * Frame times in ms (requestAnimationFrame deltas, or the engine's own 1 s means) ->
 * { frames, p50, p95, p99, max, mean, fps }. Non-finite and non-positive samples are dropped.
 */
export function frameSummary(ms) {
  const xs = (ms ?? []).map(Number).filter((x) => Number.isFinite(x) && x > 0);
  if (!xs.length) return { frames: 0, p50: null, p95: null, p99: null, max: null, mean: null, fps: null };
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return { frames: xs.length, p50: r2(quantile(xs, 0.5)), p95: r2(quantile(xs, 0.95)), p99: r2(quantile(xs, 0.99)),
    max: r2(Math.max(...xs)), mean: r2(mean), fps: r2(1000 / mean) };
}

/**
 * Boot times in seconds from the page's window.__omwBoot marks (performance.now() of the
 * navigation: runtimeInit, firstFrame, netJoined, released) and the harness's launch-to-Joined
 * wall time. A missing mark is null.
 */
export function bootSummary(marks, harnessJoinS) {
  const s = (k) => (marks && Number.isFinite(Number(marks[k])) && marks[k] !== null ? r2(Number(marks[k]) / 1000) : null);
  return { runtimeInitS: s('runtimeInit'), firstFrameS: s('firstFrame'), joinedS: s('netJoined'), releasedS: s('released'),
    harnessJoinS: Number.isFinite(harnessJoinS) ? r2(harnessJoinS) : null };
}

/**
 * One row per (scene, renderer) in perf-ab.mjs's shape, so perf-table.mjs can merge machines:
 * frameMsMedian / frameMsP99 over every displayed frame sampled at every spot of the run,
 * firstFrameS from the boot. `runs[r].frameMs` is the run's raw rAF deltas.
 */
export function perfRows(machine, scenes) {
  const rows = [];
  for (const sc of scenes) {
    for (const [asked, run] of Object.entries(sc.runs ?? {})) {
      if (!run || run.error) continue;
      const f = frameSummary(run.frameMs ?? []);
      rows.push({ label: `s989-${asked}`, machine, scene: sc.scene, renderer: run.renderer?.chosen ?? asked,
        rendererReason: run.renderer?.reason ?? null, adapter: run.renderer?.adapter ?? null,
        frameMsMedian: f.p50 ?? 0, frameMsP99: f.p99 ?? 0, firstFrameS: run.boot?.firstFrameS ?? 0, samples: f.frames });
    }
  }
  return rows;
}

/**
 * The verdict of a whole s989 run.
 * scenes: [{ scene, runs: { webgl2: run, webgpu: run }, parity: [{ spot, ssim, diffShare, pass, reasons,
 *   poseApart }] }], run: { error } | { renderer: { chosen, adapter, reason }, boot, frameMs, shots: [{ spot, scene }] }.
 * thresholds: { perfTolerance, perfGate, maxPoseApart }.
 * Fails on: a run that errored or ran the other renderer, a screenshot that is not a rendered
 * scene, a parity pair outside the thresholds, two runs that stood too far apart for their views
 * to be the same picture; and, only with perfGate, a measurement where WebGPU is worse.
 */
export function abVerdict({ machine, scenes, thresholds = {} }) {
  const { perfTolerance = 0.05, perfGate = false, maxPoseApart = 64 } = thresholds;
  const failures = [];
  for (const sc of scenes) {
    for (const [asked, run] of Object.entries(sc.runs ?? {})) {
      if (!run) { failures.push(`${sc.scene} ${asked}: no run`); continue; }
      if (run.error) { failures.push(`${sc.scene} ${asked}: ${String(run.error).split('\n')[0]}`); continue; }
      if (run.renderer?.chosen !== asked) failures.push(`${sc.scene} ${asked}: the client ran ${run.renderer?.chosen ?? 'unknown'}`);
      for (const s of run.shots ?? []) if (s.scene && !s.scene.scene) failures.push(`${sc.scene} ${asked} ${s.spot}: not a rendered scene (${s.scene.colours} colours, ${Math.round(s.scene.dominant * 100)}% one colour, lum ${s.scene.meanLum})`);
    }
    for (const p of sc.parity ?? []) {
      if (p.error) { failures.push(`${sc.scene} ${p.spot}: parity not measured: ${p.error}`); continue; }
      if (Number.isFinite(p.poseApart) && p.poseApart > maxPoseApart) failures.push(`${sc.scene} ${p.spot}: the two runs stood ${Math.round(p.poseApart)} u apart (max ${maxPoseApart}): not the same view`);
      else if (!p.pass) failures.push(`${sc.scene} ${p.spot}: parity ${p.reasons.join(', ')}`);
    }
  }
  const rows = perfRows(machine, scenes);
  const perf = perfVerdict(rows, perfTolerance);
  if (perfGate) for (const w of perf.worse) failures.push(`perf: WebGPU worse: ${w}`);
  const pairs = scenes.flatMap((sc) => (sc.parity ?? []).filter((p) => !p.error).map((p) => ({ scene: sc.scene, ...p })));
  const worst = pairs.length ? pairs.reduce((a, b) => (b.ssim < a.ssim ? b : a)) : null;
  return { pass: failures.length === 0, failures, rows,
    perf: { table: perf.table, worse: perf.worse, unpaired: perf.unpaired, fallbacks: perf.fallbacks, verdict: perf.verdict },
    parity: { pairs: pairs.length, passed: pairs.filter((p) => p.pass).length, worst: worst && { scene: worst.scene, spot: worst.spot, ssim: worst.ssim, diffShare: worst.diffShare } } };
}

/**
 * OT3-960 (4): one row per (scene, renderer) of where the frame time went, from each run's
 * cpuUsage() over the whole run (wasm-build/gpu-memory.mjs): { scene, renderer, adapter,
 * frameMsP50, gpuProcessCores, gpuMainCores, rendererCores, rendererMainCores, browserCores,
 * gpuBusy } (null where the box could not say). Numbers only; no verdict.
 */
export function cpuTable(scenes) {
  const rows = [];
  for (const sc of scenes ?? []) {
    for (const [asked, run] of Object.entries(sc.runs ?? {})) {
      if (!run || run.error) continue;
      const u = run.cpu && !run.cpu.error ? run.cpu : null;
      const type = (t) => (u && u.byType[t] ? u.byType[t].cores : null);
      const thread = (t, comm) => { const x = u ? u.threads.find((y) => y.type === t && y.comm === comm) : null; return x ? x.cores : (u ? 0 : null); };
      rows.push({ scene: sc.scene, renderer: run.renderer?.chosen ?? asked, adapter: run.renderer?.adapter ?? null,
        frameMsP50: run.frame?.p50 ?? null, gpuProcessCores: type('gpu-process'), gpuMainCores: thread('gpu-process', 'CrGpuMain'),
        rendererCores: type('renderer'), rendererMainCores: thread('renderer', 'CrRendererMain'), browserCores: type('browser'),
        gpuBusy: u ? u.gpuBusy : null, error: run.cpu && run.cpu.error ? run.cpu.error : undefined });
    }
  }
  return rows;
}

// OT3-983: globalThis.__omwWgpuPerf (per-frame averages over the engine's last 5 s window).
export function wgpuPerfLine(p) {
  const r = (v, d = 1) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : '?');
  return `draws ${r(p.draws)}, recording ${r(p.drawMs, 2)} of ${r(p.frameMs, 2)} ms (max ${r(p.maxFrameMs, 2)}), submit ${r(p.submitMs, 2)} ms, `
    + `uniform lookups ${r(p.lookups)}, encoder calls ${r(p.encoder)} (${r(p.skipped)} skipped), uniform ${r(p.uniformKiB)} KiB `
    + `(${r(p.reused)} blocks reused), writeBuffer ${r(p.writeBuffers)} / ${r(p.writeBufferKiB)} KiB, created: pipelines ${r(p.pipelines, 2)}, bind groups ${r(p.bindGroups, 2)}`;
}
