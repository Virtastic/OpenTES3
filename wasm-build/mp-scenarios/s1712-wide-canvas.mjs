// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1712 (OT3-1790, hotfix 15 WebGPU proof, docs/graphics-overhaul/hotfix15-webgpu-proof.md section 3):
// A CANVAS WIDER THAN 8192 PX DRAWS ON WEBGPU. The device used to be requested with the default
// limits (maxTextureDimension2D 8192), so on a wide or high-DPI screen the depth target and the
// post-processing scene target (omw-depth, omw-pp-scene, omw-pp-depth) were bigger than the device
// allowed: validation errors and a blank frame. omw_webgpu.cpp now requests the adapter's value,
// capped at 16384, and logs '[gpu] limits: maxTextureDimension2D=N (adapter M)'.
//
// One retail client on WebGPU in a 9144x3936 css px window at DPR 1 (export windowSize), Seyda Neen.
// Asserted, after the scene settles:
//   - the limits line is logged, N = min(M, 16384), N >= 9144;
//   - the canvas backing store is wider than 8192 px (else the window did not take: reported, FAIL);
//   - no '[gpu] error type=' line at all, and no line naming omw-depth / omw-pp-scene / omw-pp-depth
//     with 'validation' or 'invalid';
//   - Module._omw_wgpu_last_draws() > 200, and the last telemetry window has missTextures = 0.
// SKIP with a NOTE: not a WebGPU run, or the adapter reports maxTextureDimension2D < 9144 (it cannot
// hold this canvas; the limits line still has to be there). Risk (proof plan section 4): on the Arc
// through ANGLE the swapchain may refuse this size; that shows as a validation error, a FAIL to read.
//   HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS=s1712 ... bash ci/jenkins/run-harness.sh
// WRITTEN, NOT RUN (2026-12-13).
import assert from 'node:assert/strict';
import { RETAIL, decision, gpuErrors, healthWindows, lastDraws, limitsOf, lines, webgpuRun } from './_wgproof.mjs';

export const bootTimeoutMs = 420_000;
export const WIDE = 9144;
export const windowSize = `${WIDE},3936`;
export const CAP = 16384;
const TARGETS = /omw-depth|omw-pp-scene|omw-pp-depth/;

export default async function run(ctx) {
  if (!webgpuRun()) {
    ctx.log(`NOTE: s1712 needs a WebGPU run (HARNESS_RENDERER=webgpu); not run`);
    ctx.log('SKIP: not a WebGPU run');
    return;
  }
  const c = await ctx.launchClient('wide', '', { ...RETAIL, renderer: 'webgpu' });
  const d = await decision(c);
  assert.equal(d && d.chosen, 'webgpu', `the client did not boot on WebGPU (${JSON.stringify(d)})`);
  const lim = limitsOf(lines(c));
  assert.ok(lim, 'no "[gpu] limits: maxTextureDimension2D=N (adapter M)" line: an engine without OT3-1790, rebake');
  ctx.log(lim.line);
  assert.equal(lim.max, Math.min(lim.adapter, CAP), `the device limit ${lim.max} is not min(adapter ${lim.adapter}, ${CAP})`);
  if (lim.adapter < WIDE) {
    ctx.log(`NOTE: the adapter allows ${lim.adapter} px < ${WIDE}: this canvas cannot be held on it`);
    ctx.log('SKIP: adapter maxTextureDimension2D below the test width (the limits line is asserted)');
    c.close();
    return;
  }
  const dpr = Number(await c.eval('window.devicePixelRatio || 1'));
  const cw = Number(await c.eval('(document.getElementById("canvas") || {}).width || 0'));
  ctx.log(`canvas backing store ${cw} px wide at DPR ${dpr}`);
  assert.ok(cw > 8192, `the canvas is ${cw} px wide, not over 8192: the window did not take (windowSize ${windowSize})`);

  await c.dismissTour?.();
  await ctx.sleep(15_000); // the restore, the cell and the post chain at full size
  const draws = await lastDraws(c);
  const h = await healthWindows(ctx, c, 2);
  const errs = gpuErrors(c);
  const named = lines(c).filter((l) => TARGETS.test(l) && /validation|invalid/i.test(l));
  for (const l of [...new Set([...errs, ...named])].slice(0, 10)) ctx.log(`  WebGPU: ${l.slice(0, 240)}`);
  assert.equal(named.length, 0, `a validation error names a full-size target (${named[0]?.slice(0, 200)})`);
  assert.equal(errs.length, 0, `WebGPU reported ${errs.length} validation error(s) at ${cw} px`);
  assert.ok(draws > 200, `only ${draws} draws in the last WebGPU frame at ${cw} px`);
  if (h) assert.equal(h.missTextures, 0, `missTextures=${h.missTextures} in the last windows`);
  else ctx.log('NOTE: no health telemetry (an engine without OT3-1793): missTextures not read');
  ctx.log(`PASS: OT3-1790 (${cw} px canvas on WebGPU, device limit ${lim.max}, ${draws} draws, no validation error)`);
  c.close();
}
