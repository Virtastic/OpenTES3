// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// The browser half of the WebGPU acceptance scenarios s1010-s1013 (the pure half, the plans and
// the verdicts, is wasm-build/webgpu-accept.mjs). One client at a time, WebGL2 then WebGPU on the
// same engine (s989's way: launchClient opts.renderer), the same fixed poses (_fixedpose.mjs,
// s990's way), the pairs diffed with image-diff.mjs and a contact sheet written beside them.
// Library, not a scenario (leading underscore).
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { RETAIL } from './_phase.mjs';
import { compareImages, decodePng, diffImage, encodePng, sceneStats } from '../image-diff.mjs';
import { poseCheck } from '../look-ab.mjs';
import { webgpuMode } from '../gpu-modes.mjs';
import { gpuFaults } from '../webgpu-walk.mjs';
import { acceptSheet, chainCommands, chainIs, chainOfMirror, pairVerdict } from '../webgpu-accept.mjs';
import { forceWeather, pinHour, pinViewDistance, poseNow, reachPose, settleScene, setupCamera } from './_fixedpose.mjs';

export const RENDERERS = ['webgl2', 'webgpu'];
export const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const errMsg = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 400);
const num = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(Number(process.env[k])) ? Number(process.env[k]) : d);
export const SETTLE = { minS: num('ACCEPT_SPOT_MIN_S', 15), viewS: num('ACCEPT_VIEW_MIN_S', 4), quietS: num('ACCEPT_QUIET_S', 4), capS: num('ACCEPT_CAP_S', 60) };
export const WEATHER_S = num('ACCEPT_WEATHER_S', 90);
export const TOGGLE_S = num('ACCEPT_TOGGLE_S', 2); // after a chain change: frames for the new chain to draw

/**
 * Why this run cannot be an acceptance run, or null: retail data, the managed sim peer, and a
 * WebGPU harness container (HARNESS_RENDERER=webgpu, or the webgpu pass of `both`: SMOKE_GL
 * webgpu-*). A webgl2-only container would fail every WebGPU client at boot, so it skips.
 */
export function acceptSkip(ctx) {
  if (!RETAIL) return 'play/mwdata/Morrowind.esm absent (retail data required)';
  if (!webgpuMode(process.env.SMOKE_GL)) {
    return `a WebGPU acceptance scenario: SMOKE_GL=${process.env.SMOKE_GL ?? '(unset)'} is not a WebGPU mode (run with HARNESS_RENDERER=webgpu on an OMW_WEBGPU=1 engine)`;
  }
  if (!ctx.startSimPeer('-2,-9')) return 'no simulating sim peer available (OMW_SIM_PEER_BIN unset).';
  return null;
}

/** One retail client on `renderer`, settled: the tour closed, the restore hold lapsed. */
export async function bootClient(ctx, renderer, name, query = '', { startCell, chromeArgs = [], newDocScript } = {}) {
  const c = await ctx.launchClient(name, query, { ...BOOT, ...(startCell ? { startCell } : {}), renderer, chromeArgs, newDocScript });
  assert.equal(c.renderer?.chosen, renderer, `${name}: the client asked for ${renderer} and ran ${c.renderer?.chosen ?? 'unknown'} (${c.renderer?.tag})`);
  await c.dismissTour().catch(() => {});
  await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled').catch(() => {});
  await c.waitFor('String(window.omw.state.restoreHold||"") !== "1"', 20_000, 'the restore hold lapsed').catch(() => {});
  ctx.log(`${name}: renderer ${c.renderer?.tag ?? '?'}${c.renderer?.adapterInfo?.description ? ` (${c.renderer.adapterInfo.description})` : ''}`);
  return c;
}

/**
 * The same world on both renderers: outdoors the clock rested to `hour` on a frozen clock
 * (serverRules SERVER_RULES) and the weather forced in `regions` (then WEATHER_S for the sky);
 * first person with the vanity orbit off (`rec`: a content ref standing near, for mwscript:);
 * the dynamic view distance pinned at the tier's ceiling (OT3-1008: free, the slower renderer's
 * frames lower it, and s989's WebGPU shots fogged a few cells out). Returns the problems ([]).
 */
export async function sameWorld(ctx, c, { hour = null, regions = [], weather = 0, rec = 'fargoth' } = {}) {
  const problems = [];
  if (hour !== null) {
    const clock = await pinHour(ctx, c, hour);
    if (clock.problem) problems.push(clock.problem);
    ctx.log(`  ${c.name}: hour ${clock.h0} -> ${clock.hour} (want ${hour})`);
  }
  if (regions.length) {
    const filed = await forceWeather(ctx, c, regions, weather, rec);
    for (const r of regions) if (!filed.includes(r)) problems.push(`weather ${weather} not filed in ${r}`);
    await ctx.sleep(WEATHER_S * 1000);
  }
  ctx.log(`  ${c.name}: camera ${await setupCamera(ctx, c, rec)}, vanity off`);
  const pin = await pinViewDistance(ctx, c, { to: 'max' });
  ctx.log(`  ${c.name}: view distance free ${pin.free.raw}; ${pin.ok ? `pinned at ${pin.pinned.vd}` : 'NOT PINNED'}`);
  if (!pin.ok) problems.push(pin.problem);
  return problems;
}

/** At a fixed pose, settled, read back once more: { pose, settled, reason }. Throws when the
 *  pose cannot be reached or held. */
export async function atPose(ctx, c, want, { snap = true, rec = 'fargoth', minS = SETTLE.minS } = {}) {
  await reachPose(ctx, c, want, { snap, rec });
  const st = await settleScene(ctx, c, { minS, quietS: SETTLE.quietS, capS: SETTLE.capS });
  let chk = poseCheck(want, await poseNow(c));
  if (!chk.ok) chk = await reachPose(ctx, c, want, { snap: chk.moved, rec });
  return { pose: chk.measured, settled: st.verdict.settled, reason: st.verdict.reason };
}

/** The pose still holds (a drift between the settle and the shot is the shot's problem). */
export async function poseHolds(c, want) {
  const chk = poseCheck(want, await poseNow(c));
  return chk.ok ? null : `the camera moved off its pose: ${chk.off.join('; ')}`;
}

/** A screenshot and its scene statistics. */
export async function shoot(c, png, opts = {}) {
  await c.screenshot(png);
  return sceneStats(decodePng(readFileSync(png)), opts);
}

/** The chain as the engine has it now (pp:chain re-reads it). */
export async function chainNow(c) {
  await c.cmd('pp:chain');
  return chainOfMirror(await c.eval('window.omw.state.ppChain||""'));
}

/**
 * Turns the post-processing chain into `want` (names) LIVE, the HUD's way (pptoggle.lua), and
 * waits until the engine's chain reads back as asked. Returns { from, to, commands, ms }.
 */
export async function setChain(ctx, c, want, timeoutMs = 20_000) {
  const t0 = Date.now();
  const from = await chainNow(c);
  const commands = chainCommands(from, want);
  for (const cmd of commands) {
    await c.cmd(cmd);
    const r = JSON.parse(String(await c.eval('window.omw.state.ppResult||"null"')) || 'null');
    assert.ok(r && r.ok, `${c.name}: ${cmd} failed: ${r?.err ?? 'no ppResult (an engine baked before OT3-252\'s pp: hook: rebake)'}`);
  }
  let got = from;
  for (const until = Date.now() + timeoutMs; Date.now() < until;) {
    got = await chainNow(c);
    if (chainIs(got.join(','), want)) return { from, to: got, commands, ms: Date.now() - t0 };
    await ctx.sleep(250);
  }
  throw new Error(`${c.name}: the chain is ${JSON.stringify(got)} ${timeoutMs} ms after ${commands.join(' ')} (wanted ${JSON.stringify(want)})`);
}

/** Two PNGs compared, the heat map written to `diffPath`: { ssim, diffShare, meanDelta } or { error }. */
export function comparePngs(a, b, diffPath = null) {
  if (!a || !b || !existsSync(a) || !existsSync(b)) return { error: 'a screenshot is missing' };
  try {
    const ia = decodePng(readFileSync(a)), ib = decodePng(readFileSync(b));
    const cmp = compareImages(ia, ib);
    if (diffPath) writeFileSync(diffPath, encodePng(diffImage(ia, cmp)));
    return { ssim: cmp.ssim, diffShare: cmp.diffShare, meanDelta: cmp.meanDelta, lumShift: cmp.lumShift };
  } catch (e) {
    return { error: errMsg(e) };
  }
}

/** The WebGL2/WebGPU pair of one shot: a contact-sheet row with its verdict. `files` are names
 *  inside `dir`; `opts`: { t (thresholds), poseApart, notes }. */
export function pairRow(dir, name, what, glFile, gpuFile, opts = {}) {
  const diff = `diff-${name}.png`;
  const cmp = comparePngs(glFile && join(dir, glFile), gpuFile && join(dir, gpuFile), join(dir, diff));
  const v = pairVerdict(cmp, { t: opts.t, poseApart: opts.poseApart ?? null });
  const row = { name, what, webgl2: glFile, webgpu: gpuFile, diff: cmp.error ? null : diff, ssim: cmp.ssim ?? null, diffShare: cmp.diffShare ?? null,
    poseApart: opts.poseApart ?? null, pass: v.pass, reasons: v.reasons, notes: opts.notes ?? [] };
  if (!v.pass && opts.keep !== false) row.kept = keepPairFrames(dir, row, opts.keepRoot);
  return row;
}

/** One stamp per process: the retry and the next run write the same names into `dir`, so a
 *  failing pair's frames go under their own stamped folder (OT3-1450: s1010's 17.1% fail on
 *  bada13b8 lost its frames to the retry). */
export const KEEP_STAMP = new Date().toISOString().replace(/[:.]/g, '-');

/**
 * OT3-1450: copies a failing pair's WebGL2 frame, WebGPU frame, heat map and row (row.json) into
 * <keepRoot>/<scenario dir>-<stamp>/<name>/ (keepRoot: wasm-build/harness-out/kept-pairs beside
 * `dir`), where neither the retry nor the next run overwrites them. Returns that folder, or null.
 * Never throws: keeping evidence must not change a verdict.
 */
export function keepPairFrames(dir, row, keepRoot = join(dirname(dir), 'kept-pairs')) {
  try {
    const to = join(keepRoot, `${basename(dir)}-${KEEP_STAMP}`, row.name);
    mkdirSync(to, { recursive: true });
    for (const f of [row.webgl2, row.webgpu, row.diff]) if (f && existsSync(join(dir, f))) copyFileSync(join(dir, f), join(to, f));
    writeFileSync(join(to, 'row.json'), JSON.stringify(row, null, 2) + '\n');
    return to;
  } catch {
    return null;
  }
}

/** Distance (u) between two read-back poses, or null. */
export const apart = (a, b) => (a && b ? Math.round(Math.hypot(a.x - b.x, a.y - b.y, (a.z ?? 0) - (b.z ?? 0))) : null);

/** A WebGPU client's whole-run faults (webgpu-walk.mjs gpuFaults), as failure lines. */
export function faultLines(c) {
  const f = gpuFaults(c.logMatches(/\[gpu\]/));
  const out = [];
  if (f.errors.length) out.push(`${c.name}: ${f.errors.length} distinct WebGPU validation error line(s), first: ${f.errors[0].slice(0, 200)}`);
  if (f.notRecorded.length) out.push(`${c.name}: ${f.notRecorded.length} "not recorded" line(s), first: ${f.notRecorded[0].slice(0, 200)}`);
  if (f.lost.length) out.push(`${c.name}: the WebGPU device was lost: ${f.lost[0].slice(0, 200)}`);
  return out;
}

/** index.json and index.html (the contact sheet) in `dir`. */
export function writeReport(dir, { title, intro, rows, extra = {} }) {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'index.json'), JSON.stringify({ title, at: new Date().toISOString(), rows, ...extra }, null, 2) + '\n');
  writeFileSync(join(dir, 'index.html'), acceptSheet(title, intro, rows));
}
