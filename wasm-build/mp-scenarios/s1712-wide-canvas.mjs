// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1712 (OT3-1799 and OT3-1790, docs/graphics-overhaul/hotfix15-webgpu-proof.md section 3): THE CANVAS
// SIZE ON SCREENS PAST THE PAGE'S PIXEL BUDGET, WebGPU, one retail client, Seyda Neen, three boots.
//
// Leg A, OT3-1799, the caps as shipped. The live 36 MP case (2026-12-13, 2026-12-17: 2841x1410, then
// 3840x2160, then 8001x4500): a 1280x635 css window at DPR 3 goes fullscreen, 1280x720. Asserted at the
// boot and after the resize:
//   - the canvas holds at most 5.5 MP (window.__maxRenderPixels' default), at the window's aspect;
//   - the WebGPU surface AND the scene's post targets have the canvas's size. The clamp only limits the
//     canvas: an engine that still believes in 8001x4500 allocates 36 MP of targets behind a 5.5 MP canvas;
//   - an oversize write to the canvas itself is clamped (9144x3936, put back in the same task);
//   - no WebGPU error, over 200 draws, a rendered scene.
// Leg B, OT3-1790, the caps lifted. With them no window under 12:1 gets a canvas over 8192 px, so a new-
// document script lifts both page knobs (__maxPixels, __maxRenderPixels) when the URL has s1712=lift.
// 9144x720 css at DPR 1 is 6.6 MP: about 0.7 GB of post targets at 108 bytes a pixel (HDR, 4x MSAA,
// normals; an estimate, webgpu-rt-oom-stepdown.md section 2), where 9144x3936 would ask for 3.9 GB.
// Asserted: the limits line, a canvas, surface and post targets of 9144x720, no error, missTextures=0.
//
// The viewport is CDP Emulation.setDeviceMetricsOverride (harness-input.mjs tabletEmulation uses it),
// mobile off; it outlives a reload. ?ss= and the DPR cannot lift the clamp: both end at __maxRenderPixels.
// SKIP with a NOTE: not a WebGPU run; leg B only, when the adapter's maxTextureDimension2D is under 9144.
//   HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS=s1712 ... bash ci/jenkins/run-harness.sh
// WRITTEN, NOT RUN (2026-12-22).
import assert from 'node:assert/strict';
import { RETAIL, decision, gpuErrors, healthWindows, lastDraws, limitsOf, lines, notScene, pageLines, reloadJoined, webgpuRun } from './_wgproof.mjs';

export const bootTimeoutMs = 420_000;
export const windowSize = '1280,720';
export const CAP = 16384;            // OT3-1790: wg_adapter.hpp kWantMaxTexture2D
export const BUDGET = 5_500_000;     // play/index.html __maxRenderPixels default
export const HIDPI = { dpr: 3, boot: [1280, 635], full: [1280, 720] };
export const WIDE = [9144, 720];
export const LIFT = 'if (/[?&]s1712=lift(?:&|#|$)/.test(location.search)) { window.__maxPixels = 4e7; window.__maxRenderPixels = 4e7; }';

const last = (all, re) => { let r = null; for (const l of all) { const m = re.exec(l); if (m) r = [Number(m[1]), Number(m[2])]; } return r; };
/** The newest '[gpu] surface configured WxH' (omw_webgpu.cpp) and '[gpu] post targets WxH' (wg_post.cpp). */
export const surfaceOf = (all) => last(all, /\[gpu\] surface configured (\d+)x(\d+)/);
export const postOf = (all) => last(all, /\[gpu\] post targets (\d+)x(\d+)/);

/** '' when canvas, surface and post targets are one size inside the budget at the window's aspect, else why not. */
export function sizeVerdict({ css, canvas, surface, post, budget = BUDGET }) {
  const s = (v) => (v ? v.join('x') : 'none logged');
  const mp = (v) => (v[0] * v[1] / 1e6).toFixed(1);
  if (canvas[0] * canvas[1] > budget * 1.01) return `the canvas is ${s(canvas)} (${mp(canvas)} MP), past the ${budget / 1e6} MP budget`;
  if (Math.abs((canvas[0] / canvas[1]) / (css[0] / css[1]) - 1) > 0.01) return `the canvas ${s(canvas)} has not the window's aspect ${s(css)}`;
  const near = (v) => v && Math.abs(v[0] - canvas[0]) <= 1 && Math.abs(v[1] - canvas[1]) <= 1;
  if (!near(surface)) return `the WebGPU surface is ${s(surface)}, the canvas ${s(canvas)}`;
  if (!near(post)) return `the engine draws ${s(post)}${post ? ` (${mp(post)} MP)` : ''} behind a ${s(canvas)} canvas: SDL's size and the canvas disagree`;
  return '';
}

const viewport = (c, [width, height], dpr) => c.cdp('Emulation.setDeviceMetricsOverride',
  { width, height, deviceScaleFactor: dpr, mobile: false, screenWidth: width, screenHeight: height });

const PAGE_SIZES = `(function () { var c = document.getElementById('canvas');
  return JSON.stringify({ css: [innerWidth, innerHeight], dpr: devicePixelRatio, canvas: [c.width, c.height], clamps: window.__omwCanvasClamps || 0 }); })()`;
async function sizes(c) {
  const p = JSON.parse(String(await c.eval(PAGE_SIZES)));
  return { ...p, surface: surfaceOf(lines(c)), post: postOf(lines(c)) };
}
const text = (z) => `css ${z.css.join('x')} at DPR ${z.dpr}, canvas ${z.canvas.join('x')}, surface ${z.surface?.join('x')}, post targets ${z.post?.join('x')}, clamped writes ${z.clamps}`;

// The page's 'Leave site?' guard would hold a scripted reload for ever; its own reload buttons set this too.
const allowLeave = (c) => c.eval('window.__omwAllowLeave = true');

async function drawn(ctx, c, what, errsBefore) {
  const errs = gpuErrors(c).slice(errsBefore);
  for (const l of [...new Set(errs)].slice(0, 10)) ctx.log(`  WebGPU: ${l.slice(0, 240)}`);
  assert.equal(errs.length, 0, `${what}: WebGPU reported ${errs.length} error(s), first: ${errs[0]?.slice(0, 200)}`);
  const draws = await lastDraws(c);
  assert.ok(draws > 200, `${what}: only ${draws} draws in the last WebGPU frame`);
  const why = notScene(await c.frameStats());
  assert.equal(why, '', `${what}: ${why}`);
  return draws;
}

export default async function run(ctx) {
  if (!webgpuRun()) {
    ctx.log('NOTE: s1712 needs a WebGPU run (HARNESS_RENDERER=webgpu); not run');
    ctx.log('SKIP: not a WebGPU run');
    return;
  }
  const c = await ctx.launchClient('wide', '', { ...RETAIL, renderer: 'webgpu', newDocScript: LIFT });
  const d = await decision(c);
  assert.equal(d && d.chosen, 'webgpu', `the client did not boot on WebGPU (${JSON.stringify(d)})`);
  const lim = limitsOf(lines(c));
  assert.ok(lim, 'no "[gpu] limits: maxTextureDimension2D=N (adapter M)" line: an engine without OT3-1790, rebake');
  ctx.log(lim.line);
  assert.equal(lim.max, Math.min(lim.adapter, CAP), `the device limit ${lim.max} is not min(adapter ${lim.adapter}, ${CAP})`);

  // ---- Leg A: DPR 3, the shipped caps.
  let errs = gpuErrors(c).length;
  await viewport(c, HIDPI.boot, HIDPI.dpr);
  await allowLeave(c);
  await reloadJoined(ctx, c, { what: 'Joined at DPR 3' });
  await ctx.sleep(10_000);
  let z = await sizes(c);
  ctx.log(`A boot: ${text(z)}`);
  assert.equal(z.dpr, HIDPI.dpr, `the DPR override did not take (${z.dpr})`);
  assert.equal(sizeVerdict(z), '', `A, boot at DPR 3: ${sizeVerdict(z)}`);
  await viewport(c, HIDPI.full, HIDPI.dpr); // a real 'resize': SDL's handler at once, the page's timer 300 ms later
  await ctx.sleep(8_000);
  z = await sizes(c);
  ctx.log(`A resized: ${text(z)}`);
  for (const l of (await pageLines(c)).filter((x) => x.startsWith('[resize]')).slice(-4)) ctx.log(`  ${l}`);
  assert.equal(z.css.join('x'), HIDPI.full.join('x'), 'the resize did not reach the page');
  assert.ok(z.css[0] * z.css[1] * z.dpr ** 2 > BUDGET, 'the window is not past the budget: nothing to clamp');
  assert.equal(sizeVerdict(z), '', `A, resized at DPR 3: ${sizeVerdict(z)}`);
  const w = JSON.parse(String(await c.eval(`(function () { var c = document.getElementById('canvas'), w = c.width, h = c.height;
    c.width = 9144; c.height = 3936; var r = [c.width, c.height]; c.width = w; c.height = h; return JSON.stringify(r); })()`)));
  assert.ok(w[0] * w[1] <= BUDGET * 1.01, `a 9144x3936 write gave a ${w.join('x')} canvas: no clamp (OT3-1799)`);
  await ctx.sleep(2_000);
  const drawsA = await drawn(ctx, c, 'A', errs);
  ctx.log(`A PASS: OT3-1799 (${z.canvas.join('x')} canvas and targets, a 9144x3936 write clamped to ${w.join('x')}, ${drawsA} draws)`);

  // ---- Leg B: over 8192 px, the caps lifted.
  if (lim.adapter < WIDE[0]) {
    ctx.log(`NOTE: leg B not run: the adapter allows ${lim.adapter} px < ${WIDE[0]} (OT3-1790 has only its limits line here)`);
    c.close();
    return;
  }
  errs = gpuErrors(c).length;
  await viewport(c, WIDE, 1);
  await allowLeave(c);
  await reloadJoined(ctx, c, { search: { s1712: 'lift' }, what: 'Joined at 9144 px' });
  await ctx.sleep(15_000);
  z = await sizes(c);
  ctx.log(`B: ${text(z)}`);
  assert.ok(z.canvas[0] > 8192, `the canvas is ${z.canvas[0]} px wide, not over 8192: the viewport or the cap lift did not take`);
  assert.equal(sizeVerdict({ ...z, budget: 4e7 }), '', `B: ${sizeVerdict({ ...z, budget: 4e7 })}`);
  const drawsB = await drawn(ctx, c, 'B', errs);
  const h = await healthWindows(ctx, c, 2);
  if (h) assert.equal(h.missTextures, 0, `missTextures=${h.missTextures} in the last windows`);
  else ctx.log('NOTE: no health telemetry (an engine without OT3-1793): missTextures not read');
  ctx.log(`B PASS: OT3-1790 (${z.canvas.join('x')} on WebGPU, device limit ${lim.max}, ${drawsB} draws, no error)`);
  c.close();
  ctx.log('PASS: OT3-1799 and OT3-1790');
}
