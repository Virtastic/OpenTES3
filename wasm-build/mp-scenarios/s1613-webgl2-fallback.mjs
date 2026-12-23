// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1613 (OT3-1065 pass 269 gap): THE WEBGL2 FALLBACK, proven. WebGPU is the live default for every
// browser family ([renderer] policy, /worlds), so a browser where WebGPU fails must still play on
// WebGL2. The harness stops any client that falls back (gpu-modes.mjs rendererVerdict); this
// scenario is the one place a fallback is the expected outcome (launchClient
// opts.allowRendererFallback, a RegExp on the page's reason; every other client keeps the stop).
//
// Leg 1, WEBGPU MISSING AT BOOT (any run): one client asks for WebGPU (?renderer=webgpu, the
//   operator override: no server round trip) with navigator.gpu removed before the page runs
//   (opts.newDocScript, NO_GPU_SCRIPT). The page's probe answers no-navigator-gpu
//   (play/index.html omwWebGpuProbe), so omwRendererDecide falls back. Asserted: the decision is
//   webgl2 with fellBack and reason no-navigator-gpu, the page logged the ONE-LINE reason
//   '[renderer] webgl2 (fallback from webgpu, asked by url: no-navigator-gpu)', and the client joins.
// Leg 2, DEVICE LOST WHILE RUNNING (only on a WebGPU run: HARNESS_RENDERER=webgpu|both, the WEBGPU=1
//   image; skipped with a NOTE otherwise): one client boots on real WebGPU (opts.renderer, so the
//   default verdict holds: it must NOT fall back at boot) and joins. The scenario then calls the
//   page's own device-lost handler, window.omwWebGpuDeviceLost (what the engine's device-lost
//   callback calls), with a forced reason. What the page does first (OT3-1823): it reloads back into
//   WebGPU, and the client joins again there (asserted: webgpu, a new decision, no fallback), and
//   after a second loss moments later once more, now with the lighter settings (finding 1515; a first
//   loss within 120 s of the start takes them at once, so the page may be on WebGL2 already then). The
//   scenario then loses the device again. What the page does (OT3-255): it
//   marks the tab (sessionStorage opentes3.gpuFallback = device-lost), logs '[renderer] webgpu failed:
//   device-lost ... -- reloading on webgl2' and reloads; the reload boots WebGL2 without a probe.
//   Asserted: the reloaded page decided webgl2, fellBack, reason failed-this-tab:device-lost, logged
//   '[renderer] webgl2 (fallback from webgpu, asked by url: failed-this-tab:device-lost)', and the
//   client is Joined again. The pre-reload line reaches the server as a client log; it is reported
//   when present (the page log is gone with the reload).
//
// Run (images already baked):
//   SCENARIOS=s1613 ... bash ci/jenkins/run-harness.sh                         # leg 1
//   HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS=s1613 ... run-harness.sh  # legs 1 and 2
// Pinned without a browser by server/test/s1613plan.test.ts.
import assert from 'node:assert/strict';
import { KEEP_PAGE_LINES, pageLines } from './_wgproof.mjs';

export const FALLBACK_LINE = '[renderer] webgl2 (fallback from webgpu, asked by url: no-navigator-gpu)';
export const LOST_LINE = '[renderer] webgl2 (fallback from webgpu, asked by url: failed-this-tab:device-lost)';
export const NO_GPU_SCRIPT = "try { Object.defineProperty(Navigator.prototype, 'gpu', { get: function(){ return undefined; }, configurable: true }); } catch (e) {}"
  + " try { Object.defineProperty(navigator, 'gpu', { get: function(){ return undefined; }, configurable: true }); } catch (e) {}";
export const ALLOW = /^no-navigator-gpu$/;
const JOIN = { joinTimeoutMs: 240_000 };
const DECISION = 'JSON.stringify(window.__omwRenderer || null)';
export const webgpuRun = (env = process.env) => /^(webgpu|both)$/.test(env.HARNESS_RENDERER ?? '') || /^webgpu-/.test(env.SMOKE_GL ?? '');

export default async function run(ctx) {
  // ---- Leg 1: no navigator.gpu at boot -> WebGL2, joined, one-line reason.
  const a = await ctx.launchClient('fb-nogpu', '&renderer=webgpu', { ...JOIN, newDocScript: NO_GPU_SCRIPT + KEEP_PAGE_LINES, allowRendererFallback: ALLOW });
  const da = JSON.parse(await a.eval(DECISION));
  assert.ok(da, 'leg 1: the page made no renderer decision');
  assert.deepEqual([da.chosen, da.fellBack, da.reason, da.source], ['webgl2', true, 'no-navigator-gpu', 'url'], `leg 1: decision ${JSON.stringify(da)}`);
  assert.equal(await a.eval('window.omw.state.state'), 'Joined', 'leg 1: the fallback client did not join');
  const la = await pageLines(a);
  assert.ok(la.includes(FALLBACK_LINE), `leg 1: the page never logged the one-line reason "${FALLBACK_LINE}"`);
  // Finding 1397: beside it one 'boot to=' line for the server to count.
  assert.deepEqual(la.filter((l) => l.startsWith('[renderer]') && l !== FALLBACK_LINE).map((l) => l.replace(/ fam=\S+$/, '')),
    ['[renderer] boot to=webgl2 why=no-navigator-gpu'], 'leg 1: other [renderer] lines than the reason and the start');
  ctx.log(`leg 1 PASS: no navigator.gpu -> ${da.chosen} (${da.reason}), joined, "${FALLBACK_LINE}"`);
  await a.close();

  // ---- Leg 2: WebGPU device lost while running -> reload onto WebGL2, joined again.
  if (!webgpuRun()) {
    ctx.log(`NOTE: leg 2 (device lost while running) needs a WebGPU run (HARNESS_RENDERER=webgpu, SMOKE_GL=${process.env.SMOKE_GL ?? '(unset)'}); not run`);
    ctx.log('PASS: leg 1 (WebGL2 fallback at boot)');
    return;
  }
  const b = await ctx.launchClient('fb-lost', '', { ...JOIN, renderer: 'webgpu', newDocScript: KEEP_PAGE_LINES });
  const db = JSON.parse(await b.eval(DECISION));
  assert.equal(db && db.chosen, 'webgpu', `leg 2: the client did not boot on WebGPU (${JSON.stringify(db)})`);
  // The first loss: back on WebGPU as it was, joined. (The decision's time tells the reloaded page from this one.)
  // The page is made old enough for that: a loss in a start's first 120 s says the settings are too heavy.
  const AGE = '(function(){ window.__omwRenderer.at -= 200000; return String(window.__omwRenderer.at); })()';
  const LOSE = 'String(typeof window.omwWebGpuDeviceLost === "function" && (window.omwWebGpuDeviceLost(1, "s1613 forced device loss"), true))';
  await b.eval(AGE);
  assert.equal(await b.eval(LOSE), 'true', 'leg 2: the page has no omwWebGpuDeviceLost handler');
  await b.waitFor(`window.__omwRenderer && window.__omwRenderer.at > ${db.at} && window.omw && window.omw.state.state === "Joined"`,
    JOIN.joinTimeoutMs, 'leg 2: reloaded after the first loss and Joined again');
  const d1 = JSON.parse(await b.eval(DECISION));
  assert.deepEqual([d1.chosen, !!d1.fellBack], ['webgpu', false], `leg 2: the first loss must come back on WebGPU (${JSON.stringify(d1)})`);
  ctx.log('leg 2: first loss -> reload -> webgpu, joined');
  assert.equal(await b.eval('String(window.__omwRt ? window.__omwRt.mask : -1)'), '0', 'leg 2: the first loss must come back with the same settings');
  // The second one, moments later: WebGPU once more, lighter (R2 + R4 = 20; finding 1515).
  await b.eval(AGE);
  assert.equal(await b.eval(LOSE), 'true', 'leg 2: the handler is gone after the reload');
  await b.waitFor(`window.__omwRenderer && window.__omwRenderer.at > ${d1.at} && window.omw && window.omw.state.state === "Joined"`,
    JOIN.joinTimeoutMs, 'leg 2: reloaded after the second loss and Joined again');
  const d1b = JSON.parse(await b.eval(DECISION));
  assert.deepEqual([d1b.chosen, !!d1b.fellBack], ['webgpu', false], `leg 2: the second loss must come back on WebGPU, lighter (${JSON.stringify(d1b)})`);
  assert.equal(Number(await b.eval('String(window.__omwRt ? window.__omwRt.mask : -1)')) & 20, 20, 'leg 2: not on the lighter settings');
  ctx.log('leg 2: second loss -> reload -> webgpu, lighter, joined');
  // The third: WebGL2.
  const fired = await b.eval(LOSE);
  assert.equal(fired, 'true', 'leg 2: the page has no omwWebGpuDeviceLost handler');
  await b.waitFor('window.__omwRenderer && window.__omwRenderer.reason === "failed-this-tab:device-lost" && window.omw && window.omw.state.state === "Joined"',
    JOIN.joinTimeoutMs, 'leg 2: reloaded onto WebGL2 (failed-this-tab:device-lost) and Joined again');
  const d2 = JSON.parse(await b.eval(DECISION));
  assert.deepEqual([d2.chosen, d2.fellBack, d2.reason], ['webgl2', true, 'failed-this-tab:device-lost'], `leg 2: decision ${JSON.stringify(d2)}`);
  const lb = await pageLines(b);
  assert.ok(lb.includes(LOST_LINE), `leg 2: the reloaded page never logged "${LOST_LINE}"`);
  const srv = typeof ctx.serverLogTail === 'function' ? String(ctx.serverLogTail(2000)) : '';
  const before = srv.split('\n').find((l) => l.includes('[renderer] webgpu failed: device-lost'));
  ctx.log(`leg 2: the pre-reload line ${before ? 'reached the server: ' + before.slice(0, 200) : 'is not in the server log tail (reported, not asserted)'}`);
  ctx.log(`leg 2 PASS: device lost three times -> reload -> ${d2.chosen} (${d2.reason}), joined, "${LOST_LINE}"`);
  b.close();
  ctx.log('PASS: legs 1 and 2 (WebGL2 fallback at boot and after a device loss)');
}
