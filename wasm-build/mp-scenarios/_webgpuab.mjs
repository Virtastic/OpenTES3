// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// The browser half the WebGPU module acceptance scenarios share (s1000 sky and weather, s1001
// water, s1002 shadows): one PASS per renderer (HARNESS_RENDERER=both runs the scenario once as
// webgl2, once as webgpu, on one OMW_WEBGPU=1 engine), s992's way. A pass shoots named views into
// wasm-build/harness-out/<dir>/<renderer>-<view>.png with displayed-frame p50/p95; on the WebGPU
// pass each shot also checks the presented frames (webgpu-walk.mjs dropVerdict) and, at the end,
// the whole console of each client (gpuFaults: validation errors, "not recorded", device lost)
// and the renderer decision (gpu-modes.mjs rendererVerdict). Each pass writes <renderer>.json;
// the pass that ends second, when both are on record for the same engine, diffs every pair
// (image-diff.mjs) into index.html, a contact sheet judged by eye (webgpu-accept-sky.mjs acceptSheet).
// OT3-1013: every client is pinned at the tier's ceiling view distance before its shots
// (pinViewDist, 'vdpin:max'; what the controller chose free is logged and kept), every shot
// records its view distance and the sky the engine drew, and a pair taken at two distances (or
// under two skies) is "not the same picture": a failure of the pass that pairs them
// (webgpu-accept-sky.mjs acceptPairVerdict), never a renderer difference on the sheet.
// OT3-1193: a shot taken `still` (rain, lightning, waves and rings held) is judged by its ssim (stillPairVerdict).
// The pure half is wasm-build/webgpu-accept-sky.mjs (server/test/webgpu-accept-sky.test.ts).
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareImages, decodePng, diffImage, encodePng, sceneStats } from '../image-diff.mjs';
import { frameSummary, wgpuPerfLine } from '../renderer-ab.mjs';
import { RENDERER_EXPR, rendererVerdict, requiredVendor, webgpuMode } from '../gpu-modes.mjs';
import { GPU_COUNTERS_RE, dropVerdict, gpuFaults, isScene } from '../webgpu-walk.mjs';
import { SKY_ARRIVE_S, acceptPairVerdict, acceptSheet, isWebgpuBake, pairPasses, sampleExpr, skyArrived, skyOf, speedSummary, stillPairVerdict } from '../webgpu-accept-sky.mjs';
import { pinViewDistance, poseNow, settleScene, viewDistNow } from './_fixedpose.mjs';
import { captureFrameProfile, loadSymbols, phaseSummary, profileReport, profileWanted, splitLine } from '../frame-profile.mjs';
import { cpuLine } from '../gpu-memory.mjs';
import { keepPairFrames } from './_abrun.mjs';
import { inBrowserDir, wantsFirefox } from '../firefox-cdp.mjs';

export const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const errMsg = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 400);

/** The engine both passes must share: play/openmw.wasm's size and mtime (s992). */
export function engineStamp() {
  try { const s = statSync(join(ROOT, 'play', 'openmw.wasm')); return `${s.size}-${Math.round(s.mtimeMs)}`; } catch { return null; }
}

/** Is play/ a WebGPU bake (its loader preloads the WG5 modules)? null when openmw.js is absent. */
export function webgpuBakeHere() {
  try { return isWebgpuBake(readFileSync(join(ROOT, 'play', 'openmw.js'), 'utf8')); } catch { return null; }
}

const NONE = '__no_sky_mirror__';
const SKY_EXPR = `(function(){var v=window.omw&&window.omw.state&&window.omw.state.skyWeather;return v===undefined||v===null?${JSON.stringify(NONE)}:String(v);})()`;

/**
 * OT3-249: waits until the sky the engine draws is weather index `want` with no transition left
 * (webgpu-accept-sky.mjs skyArrived on window.omw.state.skyWeather), polling every 2 s for up to
 * `timeoutS`. Returns skyArrived's verdict plus { waitedS, reforced }; { mirror: false } at once on
 * an engine without the mirror (the caller falls back to a fixed wait and says so).
 * OT3-1021: `reforce` (async (sky) => void), when given, is called whenever the engine is heading
 * for another weather than `want` (its next, else its current: skyHeading), at most once every
 * `reforceS` seconds: s992's walk-a on 88b3e8a1 had Clear filed and drew Cloudy, settled, for
 * six minutes (a shared apply had queued Cloudy behind the forced Clear), and nothing asked again.
 */
export async function awaitSky(ctx, c, want, { timeoutS = SKY_ARRIVE_S, reforce = null, reforceS = REFORCE_S } = {}) {
  const t0 = Date.now();
  const read = async () => {
    const raw = await c.eval(SKY_EXPR).catch(() => NONE);
    return skyArrived(raw === NONE ? undefined : String(raw), want);
  };
  let v = await read();
  let reforced = 0;
  let lastForce = t0; // the caller has just forced it: a first re-force only after reforceS
  for (let misses = v.mirror ? 0 : 1; !v.arrived && Date.now() - t0 < timeoutS * 1000;) {
    if (!v.mirror && ++misses > 3) break; // the mirror is set every 0.5 s: three reads without it is an old bake
    const heading = skyHeading(v.sky);
    if (reforce && heading !== null && heading !== want && Date.now() - lastForce >= reforceS * 1000) {
      lastForce = Date.now();
      reforced++;
      try { await reforce(v.sky); } catch (e) { ctx.log(`  ${c.name}: re-force failed: ${errMsg(e)}`); }
    }
    await ctx.sleep(2000);
    v = await read();
  }
  return { ...v, reforced, waitedS: Math.round((Date.now() - t0) / 1000) };
}

/** OT3-1021: the least time between two re-forces of one wait (a transition is ~67 s). */
export const REFORCE_S = 30;

/** OT3-1021: the weather the engine is heading for: its next during a transition, else its
 *  current; null without a readable sky (indoors, no mirror). */
export const skyHeading = (sky) => (sky && Number.isFinite(sky.next) ? sky.next : sky && Number.isFinite(sky.current) ? sky.current : null);

const STILL = (n) => `(window.Module && typeof Module._omw_debug_still === 'function') ? Module._omw_debug_still(${n}) : -1`;
const ACTORS = (n) => `(window.Module && typeof Module._omw_debug_hide_actors === 'function') ? Module._omw_debug_hide_actors(${n}) : -1`;

/**
 * OT3-1193: rain, lightning, waves and rings the same in every run, and still (omw_debug_still, test bakes): the engine
 * takes 96 equal steps, then stands. Whoever walks through the view is hidden with it. Returns { held, reason, ms }.
 */
export async function holdStill(ctx, c, { timeoutS = 60 } = {}) {
  const t0 = Date.now();
  let state = Number(await c.eval(STILL(1)).catch(() => -1));
  if (!(state > 0)) return { held: false, reason: 'an engine without omw_debug_still', ms: 0 };
  await c.eval(ACTORS(1)).catch(() => {});
  while (state === 1 && Date.now() - t0 < timeoutS * 1000) {
    await ctx.sleep(200);
    state = Number(await c.eval(STILL(-1)).catch(() => -1));
  }
  const ms = Date.now() - t0;
  return state === 2 ? { held: true, reason: null, ms } : { held: false, reason: `not still after ${Math.round(ms / 1000)} s (state ${state})`, ms };
}

/** The end of holdStill's hold. */
export async function letGo(c) {
  await c.eval(STILL(0)).catch(() => {});
  await c.eval(ACTORS(0)).catch(() => {});
}

/** An env number, or the default. */
export const envNum = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(Number(process.env[k])) ? Number(process.env[k]) : d);

/**
 * Opens this renderer's pass: { mode, renderer, out, manifest, failures, client, pinViewDist, shot,
 * note, gpuMark, gpuSince, endClient, finish }. Clears this pass's own old files (and the sheet built
 * from them), so what is on disk afterwards is this run's.
 */
export function openPass(ctx, { dir, title, intro = '', ticket, sampleS = 5, maxDrop = 0.1, settle = { minS: 4, quietS: 3, capS: 60 } }) {
  const mode = webgpuMode(process.env.SMOKE_GL);
  const renderer = mode ? 'webgpu' : 'webgl2';
  const out = join(ROOT, 'wasm-build', 'harness-out', inBrowserDir(dir));
  mkdirSync(out, { recursive: true });
  for (const f of readdirSync(out)) {
    if (f.startsWith(`${renderer}-`) || f === `${renderer}.json` || f.startsWith('diff-') || f === 'index.html' || f === 'index.json') rmSync(join(out, f), { force: true, recursive: true });
  }
  const failures = [];
  const shots = [];
  const manifest = { renderer, browser: wantsFirefox() ? 'firefox' : 'chrome', ticket, engine: engineStamp(), smokeGl: process.env.SMOKE_GL ?? null, at: new Date().toISOString(),
    clients: {}, views: shots, checks: {}, failures };
  const faultMarks = new Map();
  const pins = new Map();
  const gpuLines = (c) => c.logMatches(/\[gpu\]/);

  const pass = {
    mode, renderer, out, manifest, failures,
    /** A client of this pass: on the renderer the pass asked for (asserted), its fault mark set. */
    client(c) {
      const r = c.renderer ?? {};
      manifest.clients[c.name] = { tag: r.tag ?? null, chosen: r.chosen ?? null, adapter: r.adapter ?? null, adapterInfo: r.adapterInfo ?? null };
      ctx.log(`${c.name}: renderer ${r.tag ?? '?'}${r.adapterInfo?.description ? ` (${r.adapterInfo.description})` : ''}`);
      if (mode) assert.equal(r.chosen, 'webgpu', `${c.name} is not on WebGPU on the webgpu pass (${r.tag})`);
      else assert.notEqual(r.chosen, 'webgpu', `${c.name} is on WebGPU on the webgl2 pass`);
      faultMarks.set(c.name, 0);
    },
    /**
     * OT3-1013 (OT3-1008's pin, s989's way): logs the view distance the controller chose on its
     * own so far (manifest.clients[name].viewDist.free) and holds the tier's ceiling ('vdpin:max').
     * Once per client: call it after the camera setup and the sky wait, before the first shot (a
     * shot pins a client that was not). A pin that does not land fails the pass.
     */
    async pinViewDist(c) {
      if (pins.has(c.name)) return pins.get(c.name);
      const pin = await pinViewDistance(ctx, c, { to: 'max' });
      const rec = { free: pin.free.vd, freeWhy: pin.free.raw, ceiling: pin.free.ceiling ?? pin.pinned?.ceiling ?? null, pinned: pin.ok ? pin.pinned.vd : null };
      pins.set(c.name, rec);
      manifest.clients[c.name] = { ...(manifest.clients[c.name] ?? {}), viewDist: rec };
      if (!pin.ok) failures.push(`${c.name}: ${pin.problem}`);
      ctx.log(`${c.name}: view distance free ${pin.free.raw}; ${pin.ok ? `pinned at ${pin.pinned.vd}` : `NOT PINNED: ${pin.problem}`}`);
      return rec;
    },
    /** How many [gpu] lines this client has logged so far (a mark for gpuSince). */
    gpuMark: (c) => gpuLines(c).length,
    /** The [gpu] lines this client logged since `mark`. */
    gpuSince: (c, mark) => gpuLines(c).slice(mark),
    /** A note on a shot already taken (shown under it on the sheet). */
    note(name, text) {
      const s = shots.find((x) => x.name === name);
      if (s) s.notes.push(String(text));
    },
    /**
     * A shot of the current camera: settle (StreamFS and paging quiet, frame steady; skip with
     * settle: false for a mid-transition shot), the PNG, then `sampleS` of displayed frames.
     * Fails the pass when it is not a rendered scene, and on the WebGPU pass when frames were
     * dropped. `night` or `dim` (OT3-249/250: dawn, the storms, a dark interior, one close water
     * surface) judge it by isScene's dim rule (one colour at 5 bits, not 4; a darker mean): a
     * black, white or one-colour frame still fails it. `still` (OT3-1193): the picture is taken with
     * what moves by chance held (holdStill), the frames after it are not. Returns { shot, img } (img: the decoded PNG).
     */
    async shot(c, name, { night = false, dim = false, sparse = false, still = false, what = '', settle: doSettle = true, sample = sampleS } = {}) {
      if (!pins.has(c.name)) await pass.pinViewDist(c);
      let settled = null;
      if (doSettle) {
        const st = await settleScene(ctx, c, settle);
        settled = { s: Math.round(st.verdict.atMs / 100) / 10, ok: st.verdict.settled, reason: st.verdict.reason ?? null };
      }
      // The distance and the sky this shot is taken at (acceptPairVerdict pairs on them).
      const vd = await viewDistNow(c);
      const skyRaw = await c.eval(SKY_EXPR).catch(() => NONE);
      const sky = skyRaw === NONE ? null : skyOf(skyRaw);
      const file = `${renderer}-${name}.png`;
      const png = join(out, file);
      let hold = null;
      try {
        if (still) hold = await holdStill(ctx, c);
        await c.screenshot(png);
      } finally {
        if (still) await letGo(c);
      }
      if (hold && !hold.held) failures.push(`${name}: not held still: ${hold.reason}`);
      const img = decodePng(readFileSync(png));
      const stats = sceneStats(img);
      await c.eval('globalThis.__omwLong=null').catch(() => {});
      const s = JSON.parse(await c.evalAsync(sampleExpr(sample * 1000)));
      // The engine's longest frame of 100 ms or more in the sample, by part (OT3-1825); null when the page's telemetry took it first.
      const longest = await c.eval('JSON.stringify(globalThis.__omwLong||null)').then((t) => JSON.parse(t || 'null')).catch(() => null);
      const frame = frameSummary(s.d);
      const shot = { name, what, who: c.name, file, cell: String(await c.eval('window.omw.state.cell||""').catch(() => '')), pose: await poseNow(c),
        scene: stats, frame: { p50: frame.p50, p95: frame.p95, p99: frame.p99, frames: frame.frames, times: s.d.map((x) => Math.round(x * 10) / 10), longest }, engineMs: s.engineMs || null, settled,
        viewDist: vd.vd, viewDistWhy: vd.why, sky, ...(hold ? { still: hold } : {}), notes: [] };
      const dimRule = night || dim;
      shot.judged = dimRule ? 'dim' : sparse ? 'sparse' : 'day';
      if (!isScene(stats, { night: dimRule, sparse })) failures.push(`${name}: not a rendered scene (${stats.colours} colours, ${Math.round(stats.dominant * 100)}% one colour at 4 bits, `
        + `${Math.round((stats.fineDominant ?? stats.dominant) * 100)}% at 5 bits, lum ${stats.meanLum}; judged ${shot.judged})`);
      let extra = '';
      if (mode) {
        const ticks = s.d.length + 1;
        shot.webgpu = { ticks, presented: s.presented, state: s.state, drop: dropVerdict({ ticks, presented: s.presented, state: s.state }, maxDrop) };
        if (!shot.webgpu.drop.ok) failures.push(`${name}: frames dropped: ${shot.webgpu.drop.reason}`);
        const lines = gpuLines(c);
        const fresh = gpuFaults(lines.slice(faultMarks.get(c.name) ?? 0));
        faultMarks.set(c.name, lines.length);
        shot.webgpu.counters = (c.logMatches(GPU_COUNTERS_RE).slice(-1)[0] ?? '').trim().slice(0, 240);
        shot.webgpu.newFaults = fresh;
        // OT3-1029: the recording's split at this shot (__omwWgpuPerf, the engine's last 5 s window).
        const perf = await c.eval('JSON.stringify(globalThis.__omwWgpuPerf||null)').then((t) => JSON.parse(t || 'null')).catch(() => null);
        shot.webgpu.perf = perf;
        extra = `; presented ${s.presented}/${ticks} (${shot.webgpu.drop.ok ? 'ok' : shot.webgpu.drop.reason}), new faults ${fresh.errors.length + fresh.notRecorded.length + fresh.lost.length}; ${shot.webgpu.counters || 'no counters line yet'}`
          + (perf ? `; perf: ${wgpuPerfLine(perf)}` : '');
      }
      shots.push(shot);
      // OT3-1029 (round 10): HARNESS_WG_PROFILE=<views|all>: where this view's frame goes, after the
      // unprofiled sample (frame-profile.mjs). Measurement only: never a failure.
      if (profileWanted(name)) {
        try {
          const cap = await captureFrameProfile(c, { seconds: envNum('HARNESS_WG_PROFILE_S', 4), sleep: ctx.sleep });
          const base = join(out, `${renderer}-${name}`);
          if (cap.profile) writeFileSync(`${base}.cpuprofile`, JSON.stringify(cap.profile));
          if (cap.trace) writeFileSync(`${base}.trace.json`, JSON.stringify(cap.trace));
          const rep = profileReport(cap, { symbols: loadSymbols() });
          rep.phases = phaseSummary(cap.phases, frame.mean);
          writeFileSync(`${base}.profile.json`, JSON.stringify({ view: name, renderer, frameP50: frame.p50, frameMean: frame.mean, cpu: cap.cpu, phase: cap.phase,
            perf: cap.perf, perfBefore: cap.perfBefore, phases: cap.phases, errors: cap.errors, report: rep }, null, 2) + '\n');
          shot.profile = { files: `${base}.*`, frames: rep.frames, errors: cap.errors };
          const busy = (rep.threads?.threads ?? []).slice(0, 5).map((t) => `${t.thread} ${Math.round(t.busyMs / Math.max(1, rep.frames ?? 1) * 100) / 100}`).join(', ');
          ctx.log(`PROFILE ${name} [${renderer}]: ${rep.split?.byPhase ? splitLine(rep.split) : 'no profile'}; traced busy ms a frame: ${busy || '-'}; `
            + `${cpuLine(cap.cpu)}; unprofiled engine phases ${JSON.stringify(rep.phases)}${cap.errors.length ? `; errors ${cap.errors.join(' | ')}` : ''}`);
        } catch (e) { ctx.log(`PROFILE ${name} [${renderer}]: not captured: ${errMsg(e)}`); }
      }
      ctx.log(`VIEW ${name} [${renderer}] by ${c.name} in ${shot.cell}: frame p50 ${frame.p50} p95 ${frame.p95} ms (${frame.frames} frames), `
        + `${stats.colours} colours lum ${stats.meanLum}${settled ? `, settled ${settled.s} s${settled.ok ? '' : ` NOT (${settled.reason})`}` : ''}, `
        + `view distance ${vd.raw}, sky ${sky ? JSON.stringify(sky) : 'none'} -> ${png}${extra}`);
      return { shot, img };
    },
    /** The WebGPU pass, before a client closes: its whole console and the renderer decision once more. */
    async endClient(c) {
      if (!mode) return;
      const f = gpuFaults(gpuLines(c));
      for (const l of [...f.errors, ...f.notRecorded, ...f.lost].slice(0, 12)) ctx.log(`  ${c.name} WebGPU: ${l.slice(0, 240)}`);
      if (f.errors.length) failures.push(`${c.name}: ${f.errors.length} distinct WebGPU validation error line(s) ("[gpu] error type="), first: ${f.errors[0].slice(0, 200)}`);
      if (f.notRecorded.length) failures.push(`${c.name}: ${f.notRecorded.length} "not recorded" line(s), first: ${f.notRecorded[0].slice(0, 200)}`);
      if (f.lost.length) failures.push(`${c.name}: the WebGPU device was lost: ${f.lost[0].slice(0, 200)}`);
      let d = null;
      try { d = JSON.parse((await c.eval(RENDERER_EXPR)) || 'null'); } catch { /* reported below */ }
      const bad = rendererVerdict(mode, d, { vendor: requiredVendor() });
      if (bad) failures.push(`${c.name} at the end: ${bad}`);
      ctx.log(`${c.name}: at the end renderer ${d?.chosen ?? '?'} adapter ${d?.adapter ?? '?'}${bad ? ` -- ${bad}` : ''}`);
    },
    /**
     * Writes <renderer>.json and, with both passes on record for one engine, the diffs and the
     * sheet. A pair that is not the same picture (acceptPairVerdict) fails this pass (OT3-1013).
     */
    finish(names = null, whatOf = () => '') {
      const save = () => writeFileSync(join(out, `${renderer}.json`), JSON.stringify(manifest, null, 2) + '\n');
      save();
      let problems = [];
      try { problems = writeSheet(ctx, out, { title, intro, names, whatOf }); } catch (e) { ctx.log(`contact sheet not written: ${errMsg(e)}`); }
      if (problems.length) { failures.push(...problems); save(); }
    },
  };
  return pass;
}

/** The diffs and the sheet; returns the pairs that are not the same picture, as failures. A failing
 *  pair's two frames, heat map and row are kept under kept-pairs/<scenario>-<stamp>/<view>/ beside
 *  `out` (OT3-1450, _abrun.mjs keepPairFrames; `keepRoot` overrides, `keep: false` skips). */
export function writeSheet(ctx, out, { title, intro, names, whatOf = () => '', keep = true, keepRoot } = {}) {
  const read = (r) => { try { return JSON.parse(readFileSync(join(out, `${r}.json`), 'utf8')); } catch { return null; } };
  const [gl, gpu] = [read('webgl2'), read('webgpu')];
  const { pairs, reason } = pairPasses(gl, gpu, names);
  if (!pairs.length) { ctx.log(`contact sheet: not yet (${reason})`); return []; }
  const problems = [];
  const shotOf = (m, v) => (m.views ?? []).find((x) => x.name === v) ?? {};
  const rows = pairs.map((p) => {
    const a = shotOf(gl, p.view), b = shotOf(gpu, p.view);
    const row = { view: p.view, what: whatOf(p.view) || a.what || '', webgl2: p.webgl2, webgpu: p.webgpu, gl: a.frame, gpu: b.frame,
      notes: [...(a.notes ?? []).map((n) => `webgl2: ${n}`), ...(b.notes ?? []).map((n) => `webgpu: ${n}`)],
      viewDist: { webgl2: a.viewDist ?? null, webgpu: b.viewDist ?? null } };
    const pv = acceptPairVerdict(a, b);
    try {
      if (!existsSync(join(out, p.webgl2)) || !existsSync(join(out, p.webgpu))) throw new Error('a screenshot is missing on disk');
      const ia = decodePng(readFileSync(join(out, p.webgl2))), ib = decodePng(readFileSync(join(out, p.webgpu)));
      const cmp = compareImages(ia, ib);
      row.diff = `diff-${p.view}.png`;
      writeFileSync(join(out, row.diff), encodePng(diffImage(ia, cmp)));
      Object.assign(row, { ssim: cmp.ssim, diffShare: cmp.diffShare, meanDelta: cmp.meanDelta });
    } catch (e) {
      row.error = errMsg(e);
    }
    row.reasons = [...pv.reasons, ...stillPairVerdict(a, b, row.ssim)];
    for (const r of row.reasons) problems.push(`pair ${p.view}: ${r}`);
    if (row.reasons.length && keep) {
      const kept = keepPairFrames(out, { ...row, name: p.view, webgl2: p.webgl2, webgpu: p.webgpu }, keepRoot);
      if (kept) { row.kept = kept; ctx.log(`pair ${p.view}: frames kept in ${kept}`); }
    }
    ctx.log(`pair ${p.view}: ${row.error ?? `ssim ${row.ssim}, ${Math.round(row.diffShare * 1000) / 10}% differ`}; frame p50 webgl2 ${row.gl?.p50} / webgpu ${row.gpu?.p50} ms; `
      + `view distance ${row.viewDist.webgl2 ?? '?'}/${row.viewDist.webgpu ?? '?'}${row.reasons.length ? `; ${row.reasons.join('; ')}` : ''}`);
    return row;
  });
  // OT3-1029 (round 7): WebGPU's frame p50 against WebGL2's on every comparable pair (target 0.9x).
  // OT3-1733: Firefox draws at the display's 60 a second, Chrome is told not to: no number to compare.
  const speed = wantsFirefox() ? { pairs: 0, ratios: [], median: null, worst: null, met: false, line: 'speed: not measured in Firefox, its frames keep to the display' } : speedSummary(rows);
  ctx.log(speed.line);
  writeFileSync(join(out, 'index.json'), JSON.stringify({ engine: gl.engine, webgl2: gl.at, webgpu: gpu.at, checks: { webgl2: gl.checks, webgpu: gpu.checks },
    clients: { webgl2: gl.clients, webgpu: gpu.clients }, rows, speed }, null, 2) + '\n');
  writeFileSync(join(out, 'index.html'), acceptSheet(rows, { title, intro, engine: gl.engine, when: `webgl2 ${gl.at}, webgpu ${gpu.at}` }));
  ctx.log(`contact sheet: ${join(out, 'index.html')} (${rows.length} shots; judge by eye)${problems.length ? `; ${problems.length} pair(s) failed` : ''}`);
  return problems;
}

/** The other pass's manifest, when it is on record for this engine (null otherwise). */
export function otherPass(pass) {
  const other = pass.renderer === 'webgpu' ? 'webgl2' : 'webgpu';
  try {
    const m = JSON.parse(readFileSync(join(pass.out, `${other}.json`), 'utf8'));
    return m && m.engine && m.engine === pass.manifest.engine ? m : null;
  } catch { return null; }
}
