// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1998 (finding 825): A PIPELINE REFUSED OFF THE MAIN THREAD IS NOT AN INVISIBLE OBJECT. A script that runs
// before the page makes every createRenderPipelineAsync fail, as a driver does that has no memory left to
// compile with. The engine makes each such pipeline itself at the next draw, so nothing stays skipped.
//
// One retail client on WebGPU with ?wgprewarm=0 (the prewarm uses the same call) in Seyda Neen, looking
// around. Asserted: some creations were refused (else nothing was tested), none is pending, and with the
// client standing still the count of skipped draws no longer rises; no WebGPU error, still on WebGPU.
//
// Run: HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS=s1998 ... bash ci/jenkins/run-harness.sh
// Pinned without a browser by server/test/webgpu-build.test.ts. WRITTEN, NOT RUN (2026-12-22).
import assert from 'node:assert/strict';
import { RETAIL, asyncPipes, decision, gpuErrors, webgpuRun } from './_wgproof.mjs';

export const bootTimeoutMs = 420_000;
export const REFUSE_SCRIPT = `(function(){
  if (typeof GPUDevice === 'undefined') return;
  GPUDevice.prototype.createRenderPipelineAsync = function(){
    window.__s1998 = (window.__s1998 || 0) + 1;
    return Promise.reject(new GPUPipelineError('s1998 refused', { reason: 'internal' }));
  };
})();`;

export default async function run(ctx) {
  if (!webgpuRun()) { ctx.log('NOTE: s1998 needs a WebGPU run (HARNESS_RENDERER=webgpu); nothing was tested'); return; }
  const c = await ctx.launchClient('refused', '&wgprewarm=0', { ...RETAIL, renderer: 'webgpu', newDocScript: REFUSE_SCRIPT });
  await c.dismissTour?.();
  const p = JSON.parse(String(await c.eval('window.omw.state.pose||"null"')) || 'null');
  assert.ok(p, 'no pose');
  for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    await c.eval(`window.omw.send('face:${Math.round(p.x + dx * 2000)},${Math.round(p.y + dy * 2000)},${Math.round(p.z + 100)}'); 1`);
    await ctx.sleep(4_000);
  }
  await ctx.sleep(5_000);
  const a = await asyncPipes(c);
  await ctx.sleep(5_000);
  const b = await asyncPipes(c);
  ctx.log(`pipelines ${JSON.stringify(a)}, 5 s later ${JSON.stringify(b)}, refused ${await c.eval('String(window.__s1998 || 0)')}`);
  assert.ok(a.failed > 0, 'no creation went off the main thread: nothing was tested');
  assert.equal(b.pending, 0, 'creations still pending');
  // One object that stays skipped is a draw a frame: 50 and more in 5 s, even at 10 fps.
  assert.ok(b.deferred - a.deferred < 20 + 20 * (b.failed - a.failed), `standing still, ${b.deferred - a.deferred} draws were skipped in 5 s: objects are missing`);
  assert.deepEqual(gpuErrors(c), []);
  const d = await decision(c);
  assert.deepEqual([d.chosen, !!d.fellBack], ['webgpu', false], JSON.stringify(d));
  ctx.log(`PASS: ${b.failed} pipelines refused off the main thread, none of their draws stayed skipped`);
  c.close();
}
