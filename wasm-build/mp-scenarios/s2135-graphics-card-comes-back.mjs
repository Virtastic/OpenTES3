// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2135 (findings 1311, 1312, 1313, 1315): THE WAY DOWN FROM WEBGPU HAS STEPS, AND A WAY BACK. One player joins on
// WebGPU, and then:
//   1. the page is told of a pipeline that cannot be built: WebGPU anew, not WebGL2 (1311);
//   2. a tab marked for WebGL2 31 minutes ago is loaded again: WebGPU, and the page says why (1312);
//   3. the browser's GPU process is really crashed (CDP Browser.crashGpuProcess): the device and the hidden WebGL
//      context are lost together, and that is ONE reload, into WebGPU, Joined again and drawing (1313). The record of
//      step 1 is put 31 minutes back first: two faults within half an hour are WebGL2 by design;
//   4. the page is loaded while another tab is in front: the hidden WebGL context is quiet before anybody looks (1315).
//      A browser that does not call the page hidden cannot show it: 1315 is NOT JUDGED then and the scenario FAILS for
//      that alone, which says nothing about the game. (document.hidden is not forced: animation frames would go on,
//      and an engine without the fix would pass.)
// Not here: 1310, 1314 and 1316 need a computer that sleeps, a card that is silent and Safari (host tests).
//
// Run: HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS=s2135 ... bash ci/jenkins/run-harness.sh
// Steps 1 to 3 need the page of 5075442de, step 4 an engine with 8f85d3f59. WRITTEN, NOT RUN (2026-12-22).
import assert from 'node:assert/strict';
import { JOIN, KEEP_PAGE_LINES, decision, pageLines, webgpuRun } from './_wgproof.mjs';
import { verdicts } from './_verdicts.mjs';

export const allowGpuErrors = "the browser's GPU process is crashed on purpose";
export const timeoutMs = 25 * 60_000; // five boots; one bad one may take its whole wait
export const AGO = 31 * 60_000;
export const PIPELINE_ERROR = '[Invalid RenderPipeline "s2135"] is invalid due to a previous error.';
export const QUIET = /^\[gpu\] hidden GL quiet: on/;
export const TRIED_AGAIN = /^\[renderer\] webgpu failed in this tab \d+ min ago \(device-lost\): trying it again/;

export default async function run(ctx) {
  if (!webgpuRun()) { ctx.log('SKIP: not a WebGPU run (HARNESS_RENDERER=webgpu)'); return; }
  const v = verdicts(ctx, {
    1311: 'a refused pipeline starts WebGPU anew instead of WebGL2',
    1312: 'a WebGL2 mark of 31 minutes ago does not outlive the visit',
    1313: 'one crash of the GPU process is one reload, back into WebGPU',
    1315: 'a game loaded in a hidden tab makes the hidden WebGL context quiet at once',
  });
  await v.play(async () => {
    const c = await v.need('the join', () => ctx.launchClient('card-back', '', { ...JOIN, renderer: 'webgpu', newDocScript: KEEP_PAGE_LINES }));
    /** Waits for the page load after `at` to be Joined, and says what it runs on. */
    const back = async (at, what) => {
      await c.waitFor(`window.__omwRenderer && window.__omwRenderer.at > ${at} && window.omw && window.omw.state.state === "Joined"`, 240_000, `${what}: Joined again`);
      return decision(c);
    };
    /** A reload the page makes itself. An eval sent while the document is replaced may never be answered (mp-harness.mjs
     *  handle.reload), so nothing is asked between the trigger and the new page's load event. */
    const reloads = async (at, what, trigger) => {
      let loaded = false;
      const off = c.onCdp('Page.loadEventFired', () => { loaded = true; });
      try {
        await trigger();
        for (let i = 0; i < 180 && !loaded; i++) await ctx.sleep(500);
      } finally { off(); }
      if (!loaded) throw new Error(`${what}: the page did not reload in 90 s; its last lines: ${(await pageLines(c)).filter((l) => /^\[(gpu|renderer)\]/.test(l)).slice(-8).join(' | ')}`);
      return back(at, what);
    };
    const drawsOn = async (d, what) => {
      assert.deepEqual([d.chosen, !!d.fellBack], ['webgpu', false], `${what}: ${JSON.stringify(d)}`);
      const n = Number(await c.eval('String(Module._omw_webgpu_frames())'));
      await c.waitFor(`Module._omw_webgpu_frames() > ${n + 60}`, 60_000, `${what}: frames are presented`);
    };
    const pageReloads = async () => JSON.parse(await c.eval('sessionStorage.getItem("opentes3.gpuReloads") || "[]"')).length;
    const first = await decision(c);
    await v.need('WebGPU at the start', () => drawsOn(first, 'the first boot'));

    await v.beat([1311], 'a pipeline was refused', async () => drawsOn(await reloads(first.at, 'after a refused pipeline',
      () => c.eval(`String((window.omwWebGpuError(2, ${JSON.stringify(PIPELINE_ERROR)}), 1))`)), 'after a refused pipeline'));

    await v.beat([1312], 'the tab was marked 31 minutes ago', async () => {
      const { at } = await decision(c);
      await c.eval(`(function(){ sessionStorage.setItem('opentes3.gpuFallback', 'device-lost');
        sessionStorage.setItem('opentes3.gpuFallbackAt', String(Date.now() - ${AGO})); window.__omwAllowLeave = true; return '1'; })()`);
      await c.reload();
      await drawsOn(await back(at, 'the next visit'), 'the next visit');
      assert.ok((await pageLines(c)).some((l) => TRIED_AGAIN.test(l)), 'the page did not say that it dropped the mark');
    });

    await v.beat([1313], 'the GPU process crashed', async () => {
      const { at } = await decision(c), before = await pageReloads();
      await c.eval(`(function(){ var r = JSON.parse(sessionStorage.getItem('opentes3.gpuRetry') || 'null');
        if (r) { r.at = Date.now() - ${AGO}; sessionStorage.setItem('opentes3.gpuRetry', JSON.stringify(r)); } return '1'; })()`);
      // Whatever the page had asked the GPU process for is refused as it dies, once, in the page that then reloads (24 December).
      const thrown = c.jsErrors;
      c.jsErrors = () => thrown().filter((l) => !/A valid external Instance reference no longer exists/.test(l));
      await drawsOn(await reloads(at, 'after the crash', () => c.browserCdp('Browser.crashGpuProcess')), 'after the crash');
      assert.equal(await pageReloads() - before, 1, 'reloads the page made for one crash');
    });

    const other = await c.browserCdp('Target.createTarget', { url: 'about:blank' });
    await ctx.sleep(1_500);
    if ((await c.eval('document.hidden')) !== true) {
      v.skip(1315, 'this browser does not call the page hidden behind another tab');
    } else {
      await v.beat([1315], 'loaded behind another tab', async () => {
        const { at } = await decision(c);
        await c.eval('String((window.__omwAllowLeave = true))');
        await c.reload();
        const d = await back(at, 'hidden');
        assert.equal(d.chosen, 'webgpu', JSON.stringify(d));
        await c.waitFor('Module._omw_webgpu_frames() > 5', 60_000, 'frames are drawn while hidden');
        assert.ok((await pageLines(c)).some((l) => QUIET.test(l)), 'the hidden WebGL context still takes everything');
        assert.equal(await c.eval('document.hidden'), true, 'the page came to the front: nothing was tested');
      });
    }
    await c.browserCdp('Target.closeTarget', { targetId: other.targetId }).catch(() => {});
    c.close();
  });
}
