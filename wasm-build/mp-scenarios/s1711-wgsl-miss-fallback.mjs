// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1711 (OT3-1787, hotfix 15 WebGPU proof, docs/graphics-overhaul/hotfix15-webgpu-proof.md section 3):
// A WGSL MISS ON A WORLD-GEOMETRY TEMPLATE SENDS THE TAB TO WEBGL2. A module the bake did not carry
// for objects/terrain/groundcover is every mesh of that permutation invisible for the session
// (wgpu_scene.cpp moduleFor caches the miss), so play/index.html's Module.print hook hands such a
// '[gpu] wgsl miss: <template> <hash>' line to omwWebGpuFail('wgsl-miss') (omwWgslMissFatal), which
// marks the tab and reloads on WebGL2. A full bake has no miss to trigger, so the scenario feeds the
// page's own print hook the line the engine would print (window.Module.print), the exact path the
// fix watches.
//
// One retail client boots on real WebGPU (opts.renderer: the default verdict holds, it must NOT
// fall back at boot) and joins at Seyda Neen.
//   Control: '[gpu] wgsl miss: sky.frag <hash>' (not a scene template) -> NO reload within 15 s, the
//     decision still webgpu, the client still Joined.
//   Fatal: '[gpu] wgsl miss: compatibility/objects.frag 0123456789abcdef' -> the reloaded page
//     decided webgl2, fellBack, reason failed-this-tab:wgsl-miss, logged
//     '[renderer] webgl2 (fallback from webgpu, asked by url: failed-this-tab:wgsl-miss)', Joined again,
//     and the world draws (a rendered scene on the WebGL2 canvas). The pre-reload line
//     '[renderer] webgpu failed: wgsl-miss ... reloading on webgl2' is read from the page log (#log)
//     in the 2.5 s before the reload and asserted.
// Needs a WebGPU run (HARNESS_RENDERER=webgpu, the WEBGPU=1 image): otherwise SKIP with a NOTE.
// Order in a sweep: last (with s1613), it writes the sessionStorage fallback mark; the profile is
// fresh per launch anyway. One lane (HARNESS_LANES=1).
//   HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS=s1711 ... bash ci/jenkins/run-harness.sh
// First run 2026-12-22 (351078be5): the fallback worked, the scenario read the pre-reload line from
// the console, where page lines never go; it now reads #log.
import assert from 'node:assert/strict';
import { KEEP_PAGE_LINES, LOADING_CLEAR, RETAIL, decision, notScene, pageLines, webgpuRun } from './_wgproof.mjs';

export const allowGpuErrors = 'a missing shader is faked on purpose';
export const bootTimeoutMs = 420_000;
export const windowSize = '1280,720';
export const FATAL_MISS = '[gpu] wgsl miss: compatibility/objects.frag 0123456789abcdef';
export const CONTROL_MISS = '[gpu] wgsl miss: sky.frag 0123456789abcdef';
export const FELL_LINE = '[renderer] webgl2 (fallback from webgpu, asked by url: failed-this-tab:wgsl-miss)';
const feed = (line) => `(function(){ var p = window.Module && window.Module.print; if (typeof p !== 'function') return 'no print'; p(${JSON.stringify(line)}); return 'fed'; })()`;

export default async function run(ctx) {
  if (!webgpuRun()) {
    ctx.log(`NOTE: s1711 needs a WebGPU run (HARNESS_RENDERER=webgpu, SMOKE_GL=${process.env.SMOKE_GL ?? '(unset)'}); not run`);
    ctx.log('SKIP: not a WebGPU run');
    return;
  }
  const c = await ctx.launchClient('wgmiss', '', { ...RETAIL, renderer: 'webgpu', newDocScript: KEEP_PAGE_LINES });
  const d0 = await decision(c);
  assert.equal(d0 && d0.chosen, 'webgpu', `the client did not boot on WebGPU (${JSON.stringify(d0)})`);

  // ---- Control: a miss outside the scene templates is left alone.
  assert.equal(await c.eval(feed(CONTROL_MISS)), 'fed', 'the page has no Module.print to feed');
  await ctx.sleep(15_000);
  const d1 = await decision(c);
  assert.equal(d1 && d1.chosen, 'webgpu', `control: a sky.frag miss changed the renderer (${JSON.stringify(d1)})`);
  assert.ok(!d1.failed, `control: a sky.frag miss marked the renderer failed (${d1.failed})`);
  assert.equal(await c.eval('window.omw.state.state'), 'Joined', 'control: the client left Joined after a sky.frag miss');
  assert.ok(!(await pageLines(c)).some((l) => l.includes('[renderer] webgpu failed: wgsl-miss')), 'control: a sky.frag miss logged a wgsl-miss failure');
  ctx.log('control PASS: "[gpu] wgsl miss: sky.frag" -> still webgpu, no reload for 15 s');

  // ---- Fatal: an objects.frag miss -> reload on WebGL2.
  assert.equal(await c.eval(feed(FATAL_MISS)), 'fed', 'the page has no Module.print to feed');
  // append() writes page lines to #log (and the server log), never to the console, and omwWebGpuFail
  // logs synchronously and reloads 2.5 s later: read it now, the reload empties #log.
  const failed = (await pageLines(c)).find((l) => l.includes('[renderer] webgpu failed: wgsl-miss') && l.includes('reloading on webgl2'));
  await c.waitFor('window.__omwRenderer && window.__omwRenderer.reason === "failed-this-tab:wgsl-miss" && window.omw && window.omw.state.state === "Joined"',
    420_000, 'reloaded onto WebGL2 (failed-this-tab:wgsl-miss) and Joined again');
  const d2 = await decision(c);
  assert.deepEqual([d2.chosen, d2.fellBack, d2.reason], ['webgl2', true, 'failed-this-tab:wgsl-miss'], `decision after the reload ${JSON.stringify(d2)}`);
  assert.ok(failed, 'the page never logged "[renderer] webgpu failed: wgsl-miss ... reloading on webgl2" before the reload');
  assert.ok(failed.includes('compatibility/objects.frag 0123456789abcdef'), `the failure line does not name the miss: ${failed}`);
  const pl = await pageLines(c);
  assert.ok(pl.includes(FELL_LINE), `the reloaded page never logged "${FELL_LINE}"`);
  await c.waitFor(LOADING_CLEAR, 60_000, 'the loading screen cleared after the fallback'); // before it, the frame is the loading picture
  await c.dismissTour(); // the first-join card covers the frame, and has colours enough to pass for a scene
  await ctx.sleep(4_000); // the first frames on WebGL2
  const f = await c.frameStats();
  const why = notScene(f);
  assert.equal(why, '', `after the fallback the world does not draw: ${why}`);
  ctx.log(`fatal PASS: "${FATAL_MISS}" -> "${failed.trim().slice(0, 160)}" -> ${d2.chosen} (${d2.reason}), Joined, ${f.colours} colours`);
  c.close();
  ctx.log('PASS: OT3-1787 (a scene-template WGSL miss falls back to WebGL2; a sky miss does not)');
}
