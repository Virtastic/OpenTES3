// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1069: the texture atlas A/B (s1283). Pure helpers: what each boot asks, what a view's
// sample reads from the page, and the verdict over the runs. The scenario does the driving.
//
// Per scene, renderer and tier, two boots that differ only in ?atlas=0 / ?atlas=1 (the atlas is on
// by default since OT3-1069, so atlas=0 is the before) take the same fixed views (renderer-ab.mjs
// AB_SCENES, s989's) and report per view: draws per frame (WebGL2: the page's counter,
// window.__omwGlPerf, OT3-1074; WebGPU: the recorder's globalThis.__omwWgpuPerf), program switches
// and texture binds (WebGL2), GPU ms per frame where the browser has the timer query, displayed
// frame time p50/p95 and the engine's own; per run: the atlas's own counters (the engine's
// globalThis.__omwAtlas: meshes packed, state sets merged, live/peak MB, build ms, refusals), the
// boot marks, the wasm heap and GPU memory. Each atlas=1 shot is diffed against its atlas=0 twin
// (the look check: the atlas must not change the picture).

/** The two boots of a pair. */
export const ATLAS_VARIANTS = [
  { name: 'atlas0', atlas: 0, what: 'before: ?atlas=0, every shape on its own texture' },
  { name: 'atlas1', atlas: 1, what: 'after: ?atlas=1 (the default), sibling shapes on one atlas' },
];

/** The page query of a boot: the tier, the atlas switch, then any extra (MEASURE_AB_QUERY). */
export function variantQuery(tier, atlas, extra = '') {
  if (!/^(low|mid|high)$/.test(String(tier))) throw new Error(`tier ${tier}: low, mid or high`);
  if (atlas !== 0 && atlas !== 1) throw new Error(`atlas=${atlas}: 0 or 1`);
  if (/(^|[?&])atlas=/.test(String(extra ?? ''))) throw new Error('MEASURE_AB_QUERY must not set atlas= (the pair sets it)');
  const x = String(extra ?? '').trim().replace(/^[?&]+/, '');
  return `&tier=${tier}&atlas=${atlas}${x ? `&${x}` : ''}`;
}

/** What a view's sample reads from the page, in one eval: the GL counter, the WebGPU recorder, the atlas. */
export const PERF_SAMPLE = 'JSON.stringify({ gl: window.__omwGlPerf || null, wgpu: globalThis.__omwWgpuPerf || null, atlas: globalThis.__omwAtlas || null, now: Math.round(performance.now()) })';

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const r1 = (v) => (v === null ? null : Math.round(v * 10) / 10);

/**
 * One view's draw counts from a PERF_SAMPLE reading taken at `now`, for `renderer`. The window
 * must have ended after `since` (performance.now() when the view's sample started), or it measured
 * another view: then { stale: true }.
 * -> { source, draws, progs, texb, gpuMs, gpuMaxMs, frames, stale } (null fields where unknown).
 */
export function drawsOf(renderer, reading, since) {
  const out = { source: null, draws: null, progs: null, texb: null, gpuMs: null, gpuMaxMs: null, frames: null, stale: false };
  if (!reading) return out;
  if (renderer === 'webgpu') {
    const w = reading.wgpu;
    if (!w) return out;
    // The recorder has no timestamp; its window is the 5 s before the sample's end at the latest.
    return { ...out, source: 'wgpu', draws: r1(num(w.draws)), frames: num(w.frames) };
  }
  const g = reading.gl;
  if (!g) return out;
  return { source: 'gl', draws: r1(num(g.draws)), progs: r1(num(g.progs)), texb: r1(num(g.texb)),
    gpuMs: num(g.gpuMs) === null ? null : Math.round(g.gpuMs * 100) / 100, gpuMaxMs: num(g.gpuMaxMs),
    frames: num(g.frames), stale: Number.isFinite(since) && num(g.at) !== null && g.at < since };
}

/** The atlas's own counters from a reading (the engine's globalThis.__omwAtlas), or null. */
export function atlasOf(reading) {
  const a = reading?.atlas;
  if (!a || a.on === undefined) return null;
  const pick = ['meshes', 'atlases', 'tiles', 'shapes', 'merged', 'builtMb', 'inputMb', 'liveMb', 'peakMb', 'refusedFit', 'refusedWaste', 'refusedBudget', 'kept', 'buildMs'];
  const o = { on: a.on ? 1 : 0 };
  for (const k of pick) o[k] = num(a[k]) ?? 0;
  return o;
}

/** (after - before) / before in percent, one decimal; null where either is unknown or before is 0. */
export function pct(before, after) {
  return Number.isFinite(before) && Number.isFinite(after) && before > 0 ? Math.round(((after - before) / before) * 1000) / 10 : null;
}

/**
 * The verdict over the pairs. `pairs`: [{ scene, renderer, tier, runs: { atlas0, atlas1 }, views:
 * [{ name, atlas0: shot, atlas1: shot, look: { ssim, diffShare, pass, reasons } | { error } }] }],
 * a shot being { draws: drawsOf(...), frame: { p50, p95 }, engine: { p50 }, error? }.
 * thresholds: { drawGate } (MEASURE_ATLAS_DRAW_GATE=1: every view must draw fewer with the atlas),
 * { frameGate, frameTolerance } (MEASURE_ATLAS_FRAME_GATE=1: no view's frame p50 worse by more than
 * the tolerance). PASS: every run booted and drew, the atlas=0 boots report the atlas off and the
 * atlas=1 boots on with at least one mesh packed, every view measured on both boots, every look
 * pair within the parity thresholds, and the gates asked for.
 * -> { pass, failures, rows, summary }
 */
export function atlasVerdict(pairs, thresholds = {}) {
  const failures = [];
  const rows = [];
  const tol = Number.isFinite(thresholds.frameTolerance) ? thresholds.frameTolerance : 0.05;
  const by = {};
  for (const p of pairs ?? []) {
    const tag = `${p.scene} ${p.renderer} ${p.tier}`;
    const a0 = p.runs?.atlas0, a1 = p.runs?.atlas1;
    for (const [name, run] of [['atlas0', a0], ['atlas1', a1]]) {
      if (!run) { failures.push(`${tag} ${name}: no run`); continue; }
      if (run.error) { failures.push(`${tag} ${name}: ${run.error}`); continue; }
      if (run.dead) failures.push(`${tag} ${name}: ${run.dead}`);
      const at = run.atlas;
      if (!at) failures.push(`${tag} ${name}: the engine reported no atlas counters (globalThis.__omwAtlas: an engine before OT3-1069)`);
      else if (name === 'atlas0' && at.on) failures.push(`${tag} atlas0: the atlas is on (?atlas=0 did not reach the engine)`);
      else if (name === 'atlas1' && !at.on) failures.push(`${tag} atlas1: the atlas is off`);
      else if (name === 'atlas1' && !(at.meshes > 0)) failures.push(`${tag} atlas1: the atlas packed no mesh`);
      else if (name === 'atlas0' && at.meshes > 0) failures.push(`${tag} atlas0: ${at.meshes} meshes packed with the atlas off`);
    }
    for (const v of p.views ?? []) {
      const s0 = v.atlas0, s1 = v.atlas1;
      if (!s0 || !s1 || s0.error || s1.error) {
        failures.push(`${tag} ${v.name}: not measured on both boots${s0?.error ? ` (atlas0: ${s0.error})` : ''}${s1?.error ? ` (atlas1: ${s1.error})` : ''}`);
        continue;
      }
      const d0 = s0.draws?.draws ?? null, d1 = s1.draws?.draws ?? null;
      if (d0 === null || d1 === null) failures.push(`${tag} ${v.name}: no draw count (${p.renderer === 'webgpu' ? '__omwWgpuPerf' : '__omwGlPerf, OT3-1074'} missing)`);
      if (s0.draws?.stale || s1.draws?.stale) failures.push(`${tag} ${v.name}: the draw window ended before the view's sample (stale)`);
      const row = { scene: p.scene, renderer: p.renderer, tier: p.tier, view: v.name,
        draws0: d0, draws1: d1, drawsPct: pct(d0, d1),
        progs0: s0.draws?.progs ?? null, progs1: s1.draws?.progs ?? null,
        texb0: s0.draws?.texb ?? null, texb1: s1.draws?.texb ?? null,
        gpuMs0: s0.draws?.gpuMs ?? null, gpuMs1: s1.draws?.gpuMs ?? null,
        frameP50_0: s0.frame?.p50 ?? null, frameP50_1: s1.frame?.p50 ?? null, frameP50Pct: pct(s0.frame?.p50, s1.frame?.p50),
        frameP95_0: s0.frame?.p95 ?? null, frameP95_1: s1.frame?.p95 ?? null,
        engineP50_0: s0.engine?.p50 ?? null, engineP50_1: s1.engine?.p50 ?? null,
        ssim: v.look?.ssim ?? null, diffShare: v.look?.diffShare ?? null };
      rows.push(row);
      if (v.look?.error) failures.push(`${tag} ${v.name}: look pair: ${v.look.error}`);
      else if (v.look && !v.look.pass) failures.push(`${tag} ${v.name}: the atlas changes the picture: ${v.look.reasons.join(', ')}`);
      if (thresholds.drawGate && d0 !== null && d1 !== null && !(d1 < d0)) failures.push(`${tag} ${v.name}: draws ${d0} -> ${d1}, not fewer`);
      if (thresholds.frameGate && Number.isFinite(row.frameP50_0) && Number.isFinite(row.frameP50_1) && row.frameP50_1 > row.frameP50_0 * (1 + tol)) {
        failures.push(`${tag} ${v.name}: frame p50 ${row.frameP50_0} -> ${row.frameP50_1} ms (worse by more than ${tol * 100}%)`);
      }
      const k = `${p.renderer} ${p.tier}`;
      (by[k] ??= []).push(row);
    }
  }
  const mean = (xs) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
  const summary = Object.entries(by).map(([k, rs]) => {
    const [renderer, tier] = k.split(' ');
    const ok = (f) => rs.map(f).filter(Number.isFinite);
    return { renderer, tier, views: rs.length, drawsPct: mean(ok((r) => r.drawsPct)), frameP50Pct: mean(ok((r) => r.frameP50Pct)),
      draws0: mean(ok((r) => r.draws0)), draws1: mean(ok((r) => r.draws1)), frameP50_0: mean(ok((r) => r.frameP50_0)), frameP50_1: mean(ok((r) => r.frameP50_1)) };
  });
  return { pass: failures.length === 0 && rows.length > 0, failures: rows.length ? failures : [...failures, 'no view was measured'], rows, summary };
}

/** One log line per row. */
export function rowLine(r) {
  const f = (v, u = '') => (v === null || v === undefined ? '?' : `${v}${u}`);
  return `${r.scene} ${r.renderer} ${r.tier} ${r.view}: draws ${f(r.draws0)} -> ${f(r.draws1)} (${f(r.drawsPct, '%')}), `
    + `progs ${f(r.progs0)} -> ${f(r.progs1)}, texb ${f(r.texb0)} -> ${f(r.texb1)}, gpu ${f(r.gpuMs0, ' ms')} -> ${f(r.gpuMs1, ' ms')}, `
    + `frame p50 ${f(r.frameP50_0, ' ms')} -> ${f(r.frameP50_1, ' ms')} (${f(r.frameP50Pct, '%')}), p95 ${f(r.frameP95_0)} -> ${f(r.frameP95_1)}, `
    + `engine ${f(r.engineP50_0)} -> ${f(r.engineP50_1)}; look ssim ${f(r.ssim)}, ${r.diffShare === null ? '?' : `${Math.round(r.diffShare * 1000) / 10}%`} differ`;
}
