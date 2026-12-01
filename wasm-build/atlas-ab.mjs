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
//
// OT3-1069 (A3): release 2c's single pair of boots could not see a 5% change: two "identical" boots
// of one view differed by up to 62% in frame time and 8% in draws. So each side is booted
// MEASURE_ATLAS_ROUNDS times (default 2), alternating B A A B (bootOrder: drift over the run, such as
// the machine warming or the browser cache, falls on both sides alike), every view is sampled longer,
// and the verdict compares the sides' medians against the spread of the same side's own boots and
// gives a 95% confidence interval for the change over all views (pairedEffect). An atlas=1 boot that
// packed nothing fails the run at once, before anything is measured (atlasGate).

/** The two boots of a pair. */
export const ATLAS_VARIANTS = [
  { name: 'atlas0', atlas: 0, what: 'before: ?atlas=0, every shape on its own texture' },
  { name: 'atlas1', atlas: 1, what: 'after: ?atlas=1 (the default), sibling shapes on one atlas' },
];

/**
 * The boots of a pair in the order they run: `rounds` per side, alternating B A A B (A = atlas0,
 * B = atlas1), so a linear drift over the run weighs on both sides alike and the first boot is an
 * atlas=1 one (atlasGate can stop a run whose atlas packs nothing in minutes, not after it).
 * -> [{ variant, round }]
 */
export function bootOrder(rounds = 2) {
  const n = Math.max(1, Math.floor(Number(rounds) || 1));
  const [a, b] = ATLAS_VARIANTS;
  const out = [];
  for (let r = 0; r < n; ++r) {
    const pair = r % 2 === 0 ? [b, a] : [a, b];
    for (const v of pair) out.push({ variant: v, round: r });
  }
  return out;
}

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

export const WHY_KEYS = ['units', 'controllers', 'texMat', 'rigMorph', 'uvRange', 'notDxt', 'mipsShort', 'single', 'stateDiffers'];

/**
 * The atlas's own counters from a reading (the engine's globalThis.__omwAtlas), or null. `why`:
 * why the textured shapes it looked at were left alone (OT3-1069), null on an engine before that.
 */
export function atlasOf(reading) {
  const a = reading?.atlas;
  if (!a || a.on === undefined) return null;
  const pick = ['meshes', 'atlases', 'tiles', 'shapes', 'merged', 'builtMb', 'inputMb', 'liveMb', 'peakMb', 'refusedFit', 'refusedWaste', 'refusedBudget', 'kept', 'buildMs', 'scanned', 'shapesScanned', 'budgetMb'];
  const o = { on: a.on ? 1 : 0 };
  for (const k of pick) o[k] = num(a[k]) ?? 0;
  o.why = a.why && typeof a.why === 'object' ? Object.fromEntries(WHY_KEYS.map((k) => [k, num(a.why[k]) ?? 0])) : null;
  return o;
}

/** "mipsShort 5084, uvRange 2210, notDxt 93": the largest reasons first (at most `n`), or ''. */
export function whyLine(why, n = 3) {
  if (!why) return '';
  return Object.entries(why).filter(([, v]) => v > 0).sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)).slice(0, n)
    .map(([k, v]) => `${k} ${v}`).join(', ');
}

/**
 * The first check of an atlas=1 boot, before any view is measured: the atlas is on and packed at
 * least one mesh. -> null, or why not (with the engine's reasons when it has them).
 */
export function atlasGate(atlas) {
  if (!atlas) return 'the engine reported no atlas counters (globalThis.__omwAtlas: an engine before OT3-1069)';
  if (!atlas.on) return 'the atlas is off';
  if (atlas.meshes > 0) return null;
  const why = whyLine(atlas.why, 5);
  return `the atlas packed no mesh${atlas.scanned ? ` of ${atlas.scanned} loaded (${atlas.shapesScanned} textured shapes)` : ''}${why ? `: ${why}` : ''}`;
}

/** The median of the finite values, or null. */
export function median(xs) {
  const v = (xs ?? []).filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

/** One side's boots of a view: { median, n, spreadPct }, spreadPct = (max - min) / median (null under 2 boots). */
export function sideStats(xs) {
  const v = (xs ?? []).filter(Number.isFinite);
  const m = median(v);
  const spreadPct = v.length >= 2 && m > 0 ? Math.round(((Math.max(...v) - Math.min(...v)) / m) * 1000) / 10 : null;
  return { median: m === null ? null : Math.round(m * 100) / 100, n: v.length, spreadPct };
}

// Student's t, two-sided 95%, by degrees of freedom (1..30; beyond, the normal's 1.96).
const T95 = [12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131,
  2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042];
export const t95 = (df) => (df >= 1 && df <= 30 ? T95[df - 1] : 1.96);

/**
 * The change over matched (before, after) pairs (each a view's atlas0 and atlas1 boot of one round):
 * the mean log ratio and its 95% confidence interval (Student's t over the pairs), in percent.
 * `detect`: the change the run must be able to see (5 = 5%). -> { n, pct, lowPct, highPct, halfPct,
 * resolves, call }: call is 'fewer'/'more' when the interval excludes 0, 'no change' when it lies
 * inside +-detect, else 'unresolved' (the run cannot tell); resolves: the half-width is under detect.
 */
export function pairedEffect(pairs, detect = 5) {
  const d = (pairs ?? []).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && a > 0 && b > 0).map(([a, b]) => Math.log(b / a));
  const n = d.length;
  const out = { n, pct: null, lowPct: null, highPct: null, halfPct: null, resolves: false, call: 'unresolved' };
  if (!n) return out;
  const mean = d.reduce((x, y) => x + y, 0) / n;
  const pc = (x) => Math.round((Math.exp(x) - 1) * 1000) / 10;
  out.pct = pc(mean);
  if (n < 2) return out;
  const sd = Math.sqrt(d.reduce((x, y) => x + (y - mean) ** 2, 0) / (n - 1));
  const h = t95(n - 1) * sd / Math.sqrt(n);
  out.lowPct = pc(mean - h);
  out.highPct = pc(mean + h);
  out.halfPct = Math.round(((out.highPct - out.lowPct) / 2) * 10) / 10;
  out.resolves = out.halfPct < detect;
  if (out.highPct < 0) out.call = 'fewer';
  else if (out.lowPct > 0) out.call = 'more';
  else if (out.lowPct > -detect && out.highPct < detect) out.call = 'no change';
  return out;
}

/** A view's call from the two sides' medians and the same-side spread: a change no larger than the noise is no change. */
export function viewCall(deltaPct, spreads) {
  const noise = (spreads ?? []).filter(Number.isFinite);
  if (!Number.isFinite(deltaPct) || !noise.length) return null;
  const n = Math.max(...noise);
  if (Math.abs(deltaPct) <= n) return 'no change';
  return deltaPct < 0 ? 'lower' : 'higher';
}

/**
 * The look of a view: the closest atlas0/atlas1 pair of shots (`cross`: the image-diff comparisons
 * of each pair) against the closest same-side pair (`noise`: atlas0 against atlas0 and atlas1
 * against atlas1, when a side has two boots). It passes within the fixed thresholds, or when the
 * atlas pair is no further apart than two boots of the same side (NPCs and water move between boots;
 * the atlas must not add to that): ssim at most 0.02 below, at most 2 points more pixels apart.
 * -> { ssim, diffShare, noiseSsim, noiseDiffShare, pass, reasons, by }
 */
export function lookCall(cross, noise, { minSsim = 0.85, maxDiffShare = 0.08, ssimSlack = 0.02, diffSlack = 0.02 } = {}) {
  const best = (xs) => (xs ?? []).filter((c) => Number.isFinite(c?.ssim)).sort((a, b) => b.ssim - a.ssim)[0] ?? null;
  const c = best(cross), n = best(noise);
  if (!c) return { ssim: null, diffShare: null, noiseSsim: n?.ssim ?? null, noiseDiffShare: n?.diffShare ?? null, pass: false, reasons: ['no shot pair to compare'], by: null };
  const r = (v) => Math.round(v * 1000) / 1000;
  const reasons = [];
  if (!(c.ssim >= minSsim)) reasons.push(`ssim ${r(c.ssim)} < ${minSsim}`);
  if (!(c.diffShare <= maxDiffShare)) reasons.push(`${Math.round(c.diffShare * 1000) / 10}% of pixels differ > ${Math.round(maxDiffShare * 1000) / 10}%`);
  const out = { ssim: r(c.ssim), diffShare: r(c.diffShare), noiseSsim: n ? r(n.ssim) : null, noiseDiffShare: n ? r(n.diffShare) : null, pass: reasons.length === 0, reasons, by: 'thresholds' };
  if (!out.pass && n && c.ssim >= n.ssim - ssimSlack && c.diffShare <= n.diffShare + diffSlack) {
    out.pass = true;
    out.by = 'noise';
    out.reasons = [`${reasons.join(', ')}, but two boots of one side differ as much (ssim ${r(n.ssim)}, ${Math.round(n.diffShare * 1000) / 10}%)`];
  }
  if (!out.pass) out.reasons = reasons.concat(n ? [`same-side boots: ssim ${r(n.ssim)}, ${Math.round(n.diffShare * 1000) / 10}% apart`] : []);
  return out;
}

/** (after - before) / before in percent, one decimal; null where either is unknown or before is 0. */
export function pct(before, after) {
  return Number.isFinite(before) && Number.isFinite(after) && before > 0 ? Math.round(((after - before) / before) * 1000) / 10 : null;
}

/**
 * The verdict over the pairs. `pairs`: [{ scene, renderer, tier, runs: { atlas0, atlas1 }, views:
 * [{ name, atlas0, atlas1, look }] }]. A side (runs.atlas0, a view's atlas0) is one boot or an array
 * of them, in round order; a shot is { draws: drawsOf(...), frame: { p50, p95 }, engine: { p50 },
 * error? } and look is lookCall(...) (or { error }).
 * thresholds: { drawGate } (MEASURE_ATLAS_DRAW_GATE=1: every view must draw fewer with the atlas, by
 * more than its own boots' spread when a side has two), { frameGate, frameTolerance }
 * (MEASURE_ATLAS_FRAME_GATE=1: no view's frame p50 worse by more than the tolerance and its spread),
 * { detect } (the change the summary must resolve, percent, default 5).
 * PASS: every boot ran and drew, the atlas=0 boots report the atlas off and the atlas=1 boots on with
 * at least one mesh packed, every view measured on every boot, every look pair passing, and the gates
 * asked for. Per view a row with the sides' medians, their same-side spread and a call ('lower',
 * 'higher' or 'no change' against that spread); per renderer and tier a summary with the 95%
 * interval of the change in draws and frame p50 over every view and round (pairedEffect).
 * -> { pass, failures, rows, summary }
 */
export function atlasVerdict(pairs, thresholds = {}) {
  const failures = [];
  const rows = [];
  const tol = Number.isFinite(thresholds.frameTolerance) ? thresholds.frameTolerance : 0.05;
  const detect = Number.isFinite(thresholds.detect) ? thresholds.detect : 5;
  const arr = (x) => (Array.isArray(x) ? x : x ? [x] : []);
  const by = {};
  for (const p of pairs ?? []) {
    const tag = `${p.scene} ${p.renderer} ${p.tier}`;
    for (const name of ['atlas0', 'atlas1']) {
      const boots = arr(p.runs?.[name]);
      if (!boots.length) { failures.push(`${tag} ${name}: no run`); continue; }
      boots.forEach((run, i) => {
        const t = `${tag} ${name}${boots.length > 1 ? `#${i + 1}` : ''}`;
        if (!run) { failures.push(`${t}: no run`); return; }
        if (run.error) { failures.push(`${t}: ${run.error}`); return; }
        if (run.dead) failures.push(`${t}: ${run.dead}`);
        const at = run.atlas;
        if (!at) failures.push(`${t}: the engine reported no atlas counters (globalThis.__omwAtlas: an engine before OT3-1069)`);
        else if (name === 'atlas0' && at.on) failures.push(`${t}: the atlas is on (?atlas=0 did not reach the engine)`);
        else if (name === 'atlas1') { const g = atlasGate(at); if (g) failures.push(`${t}: ${g}`); }
        else if (name === 'atlas0' && at.meshes > 0) failures.push(`${t}: ${at.meshes} meshes packed with the atlas off`);
      });
    }
    for (const v of p.views ?? []) {
      const b0 = arr(v.atlas0), b1 = arr(v.atlas1);
      const bad = (bs, n) => bs.map((s, i) => (!s ? `${n}#${i + 1}: none` : s.error ? `${n}${bs.length > 1 ? `#${i + 1}` : ''}: ${s.error}` : null)).filter(Boolean);
      const errs = [...bad(b0, 'atlas0'), ...bad(b1, 'atlas1')];
      if (!b0.length || !b1.length || errs.length) {
        failures.push(`${tag} ${v.name}: not measured on ${b0.length > 1 || b1.length > 1 ? 'every' : 'both'} boot${b0.length > 1 || b1.length > 1 ? '' : 's'}${errs.length ? ` (${errs.join('; ')})` : ''}`);
        continue;
      }
      const draws = (bs) => bs.map((s) => s.draws?.draws ?? null);
      if ([...draws(b0), ...draws(b1)].some((d) => d === null)) failures.push(`${tag} ${v.name}: no draw count (${p.renderer === 'webgpu' ? '__omwWgpuPerf' : '__omwGlPerf, OT3-1074'} missing)`);
      if ([...b0, ...b1].some((s) => s.draws?.stale)) failures.push(`${tag} ${v.name}: the draw window ended before the view's sample (stale)`);
      const st = (bs, f) => sideStats(bs.map(f).map((x) => (x === null || x === undefined ? NaN : x)));
      const d0 = st(b0, (s) => s.draws?.draws), d1 = st(b1, (s) => s.draws?.draws);
      const f0 = st(b0, (s) => s.frame?.p50), f1 = st(b1, (s) => s.frame?.p50);
      const med = (bs, f) => { const m = median(bs.map(f).filter(Number.isFinite)); return m === null ? null : Math.round(m * 100) / 100; };
      const row = { scene: p.scene, renderer: p.renderer, tier: p.tier, view: v.name, boots0: b0.length, boots1: b1.length,
        draws0: d0.median, draws1: d1.median, drawsPct: pct(d0.median, d1.median), drawsSpread0: d0.spreadPct, drawsSpread1: d1.spreadPct,
        progs0: med(b0, (s) => s.draws?.progs), progs1: med(b1, (s) => s.draws?.progs),
        texb0: med(b0, (s) => s.draws?.texb), texb1: med(b1, (s) => s.draws?.texb),
        gpuMs0: med(b0, (s) => s.draws?.gpuMs), gpuMs1: med(b1, (s) => s.draws?.gpuMs),
        frameP50_0: f0.median, frameP50_1: f1.median, frameP50Pct: pct(f0.median, f1.median), frameSpread0: f0.spreadPct, frameSpread1: f1.spreadPct,
        frameP95_0: med(b0, (s) => s.frame?.p95), frameP95_1: med(b1, (s) => s.frame?.p95),
        engineP50_0: med(b0, (s) => s.engine?.p50), engineP50_1: med(b1, (s) => s.engine?.p50),
        ssim: v.look?.ssim ?? null, diffShare: v.look?.diffShare ?? null, noiseSsim: v.look?.noiseSsim ?? null };
      row.drawsCall = viewCall(row.drawsPct, [row.drawsSpread0, row.drawsSpread1]);
      row.frameCall = viewCall(row.frameP50Pct, [row.frameSpread0, row.frameSpread1]);
      // Matched (atlas0, atlas1) per round, for the summary's interval.
      row.pairsDraws = b0.map((s, i) => [s.draws?.draws, b1[i]?.draws?.draws]).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
      row.pairsFrame = b0.map((s, i) => [s.frame?.p50, b1[i]?.frame?.p50]).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b));
      rows.push(row);
      if (v.look?.error) failures.push(`${tag} ${v.name}: look pair: ${v.look.error}`);
      else if (v.look && !v.look.pass) failures.push(`${tag} ${v.name}: the atlas changes the picture: ${v.look.reasons.join(', ')}`);
      const noiseOf = (a, b) => Math.max(0, ...[a, b].filter(Number.isFinite));
      if (thresholds.drawGate && row.draws0 !== null && row.draws1 !== null && !(row.drawsPct < -noiseOf(row.drawsSpread0, row.drawsSpread1))) {
        failures.push(`${tag} ${v.name}: draws ${row.draws0} -> ${row.draws1}, not fewer${row.drawsSpread0 !== null ? ` by more than the boots' spread (${noiseOf(row.drawsSpread0, row.drawsSpread1)}%)` : ''}`);
      }
      if (thresholds.frameGate && Number.isFinite(row.frameP50_0) && Number.isFinite(row.frameP50_1)
        && row.frameP50Pct > tol * 100 + noiseOf(row.frameSpread0, row.frameSpread1)) {
        failures.push(`${tag} ${v.name}: frame p50 ${row.frameP50_0} -> ${row.frameP50_1} ms (worse by more than ${tol * 100}%${row.frameSpread0 !== null ? ` plus the boots' spread` : ''})`);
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
      draws0: mean(ok((r) => r.draws0)), draws1: mean(ok((r) => r.draws1)), frameP50_0: mean(ok((r) => r.frameP50_0)), frameP50_1: mean(ok((r) => r.frameP50_1)),
      drawsEffect: pairedEffect(rs.flatMap((r) => r.pairsDraws), detect), frameEffect: pairedEffect(rs.flatMap((r) => r.pairsFrame), detect) };
  });
  return { pass: failures.length === 0 && rows.length > 0, failures: rows.length ? failures : [...failures, 'no view was measured'], rows, summary };
}

/** The summary's line: the means and the 95% intervals, and whether the run can see `detect`%. */
export function summaryLine(s, detect = 5) {
  const eff = (e) => (e.halfPct === null ? `${e.pct ?? '?'}% (n=${e.n}, no interval)`
    : `${e.pct}% [${e.lowPct}, ${e.highPct}] 95% (n=${e.n}, ${e.call}; +-${e.halfPct}%: ${e.resolves ? 'can' : 'cannot'} see a ${detect}% change)`);
  return `summary ${s.renderer} ${s.tier}: ${s.views} views, draws ${s.draws0} -> ${s.draws1}: ${eff(s.drawsEffect)}; `
    + `frame p50 ${s.frameP50_0} -> ${s.frameP50_1} ms: ${eff(s.frameEffect)}`;
}

/** One log line per row. */
export function rowLine(r) {
  const f = (v, u = '') => (v === null || v === undefined ? '?' : `${v}${u}`);
  return `${r.scene} ${r.renderer} ${r.tier} ${r.view}: draws ${f(r.draws0)} -> ${f(r.draws1)} (${f(r.drawsPct, '%')}), `
    + `progs ${f(r.progs0)} -> ${f(r.progs1)}, texb ${f(r.texb0)} -> ${f(r.texb1)}, gpu ${f(r.gpuMs0, ' ms')} -> ${f(r.gpuMs1, ' ms')}, `
    + `frame p50 ${f(r.frameP50_0, ' ms')} -> ${f(r.frameP50_1, ' ms')} (${f(r.frameP50Pct, '%')}), p95 ${f(r.frameP95_0)} -> ${f(r.frameP95_1)}, `
    + `engine ${f(r.engineP50_0)} -> ${f(r.engineP50_1)}; look ssim ${f(r.ssim)}, ${r.diffShare === null ? '?' : `${Math.round(r.diffShare * 1000) / 10}%`} differ`
    + (r.boots0 > 1 || r.boots1 > 1 ? `; ${r.boots0}+${r.boots1} boots, spread draws ${f(r.drawsSpread0, '%')}/${f(r.drawsSpread1, '%')} (${r.drawsCall ?? '?'}), `
      + `frame ${f(r.frameSpread0, '%')}/${f(r.frameSpread1, '%')} (${r.frameCall ?? '?'}), same-side ssim ${f(r.noiseSsim)}` : '');
}
