// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1997 (finding 820): THE GPU COMES BACK A MOMENT LATER. After a lost device the browser restarts its GPU
// process: for a moment requestAdapter answers null, or the device is refused or dead on arrival. The
// reload after the loss (OT3-1823) must wait that out and be on WebGPU again, not on WebGL2.
//
// One client joins on WebGPU and loses its device (the page's own handler, as in s1613). A script that
// runs before the page (newDocScript, so before the reloaded page too) answers the next requests as
// ANSWERS says: the page's probe gets no adapter, then a dead device, then a good one; the engine's own
// first device is refused, its second is real. Asserted: the client is Joined again, every answer was used, both waits
// are in the page's log, frames are being presented, and the page is on webgpu with no fallback after them.
//
// Run: HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS=s1997 ... bash ci/jenkins/run-harness.sh (a run
// without WebGPU has nothing to prove and says so). Pinned without a browser by server/test/webgpu-start.test.ts.
import assert from 'node:assert/strict';
import { KEEP_PAGE_LINES, pageLines, webgpuRun } from './_wgproof.mjs';

export const ANSWERS = ['null', 'dead', 'good', 'refused', 'good'];
export const PAGE_WAITS = /^\[renderer\] the GPU is not back yet \((no-adapter|no-device)\): asking again in \d+ ms$/;
export const ENGINE_WAITS = /^\[gpu\] start refused \(requestDevice: .*s1997 refused.*\), asking again in \d+ ms/;
export const GPU_SCRIPT = `(function(){
  if (typeof GPU === 'undefined' || !navigator.gpu) return;
  var real = GPU.prototype.requestAdapter;
  GPU.prototype.requestAdapter = function(o){
    var left = []; try { left = JSON.parse(sessionStorage.getItem('omwTestGpu') || '[]'); } catch (e) {}
    var what = left.shift(); if (!what) return real.call(this, o);
    sessionStorage.setItem('omwTestGpu', JSON.stringify(left));
    if (what === 'null') return Promise.resolve(null);
    return real.call(this, o).then(function(a){
      if (!a || what === 'good') return a;
      var make = a.requestDevice.bind(a);
      a.requestDevice = function(d){
        if (what === 'refused') return Promise.reject(new Error('s1997 refused'));
        return make(d).then(function(dev){ dev.destroy(); return dev; });
      };
      return a;
    });
  };
})();`;
const JOIN = 240_000;
const DECISION = 'JSON.stringify(window.__omwRenderer || null)';

export default async function run(ctx) {
  if (!webgpuRun()) { ctx.log('SKIP: not a WebGPU run (HARNESS_RENDERER=webgpu)'); return; }
  const c = await ctx.launchClient('gpu-back', '', { joinTimeoutMs: JOIN, renderer: 'webgpu', newDocScript: GPU_SCRIPT + KEEP_PAGE_LINES });
  const before = JSON.parse(await c.eval(DECISION));
  assert.equal(before.chosen, 'webgpu', `the client did not boot on WebGPU (${JSON.stringify(before)})`);
  await c.eval(`sessionStorage.setItem('omwTestGpu', ${JSON.stringify(JSON.stringify(ANSWERS))}); String(1)`);
  await c.eval('String((window.omwWebGpuDeviceLost(1, "s1997 forced device loss"), 1))');
  await c.waitFor(`window.__omwRenderer && window.__omwRenderer.at > ${before.at} && window.omw && window.omw.state.state === "Joined"`,
    JOIN, 'reloaded after the loss and Joined again');
  // Joined comes first: the engine's second request is a 250 ms timer, which the loading world holds up (first run,
  // 2e333f58: read at once, the last answer was still there and its pipelines landed on the new device after it).
  await c.waitFor('sessionStorage.getItem("omwTestGpu") === "[]"', 30_000, 'every injected answer was used: the engine asked again');
  // The join does not wait for the device: the engine's second request may come after Joined.
  await c.waitFor('sessionStorage.getItem("omwTestGpu") === "[]"', 60_000, 'the engine asked a second time (every injected answer used)');
  const lines = await pageLines(c);
  assert.equal(lines.filter((l) => PAGE_WAITS.test(l)).length, 2, 'the page waited twice');
  assert.equal(lines.filter((l) => ENGINE_WAITS.test(l)).length, 1, 'the engine asked again once');
  const n = Number(await c.eval('String(Module._omw_webgpu_frames())'));
  await c.waitFor(`Module._omw_webgpu_frames() > ${n + 60}`, 60_000, 'frames are presented on the new device');
  const after = JSON.parse(await c.eval(DECISION));
  assert.deepEqual([after.chosen, !!after.fellBack], ['webgpu', false], `a GPU that needed a moment ended on ${JSON.stringify(after)}`);
  ctx.log('PASS: no adapter, a dead device and a refused device later, the session is back on WebGPU');
  c.close();
}
