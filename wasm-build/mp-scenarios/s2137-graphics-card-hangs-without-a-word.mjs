// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2137 (finding 1319): A GRAPHICS CARD THAT HANGS AND NEVER REPORTS A LOSS. One player joins on WebGPU and plays; then
// the browser stops answering that a frame's work is done (GPUQueue.onSubmittedWorkDone never comes back, as with a
// hung card). The page must notice within 60 s (20 s once the game has run for two minutes), reload into WebGPU,
// lighter, Joined again and drawing. Before that, a minute of play with real answers must not set it off.
// What this proves and a host test cannot: that the engine tells the page which frame it waits for. The hang itself is
// not made: a real one was made in a plain page (see the finding).
//
// Run: HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS=s2137 ... bash ci/jenkins/run-harness.sh
// Needs an engine with omw_webgpu_stuck_frame. WRITTEN, NOT RUN (2026-12-22).
import assert from 'node:assert/strict';
import { JOIN, KEEP_PAGE_LINES, decision, webgpuRun } from './_wgproof.mjs';
import { verdicts } from './_verdicts.mjs';

export const timeoutMs = 15 * 60_000; // two boots
export const MUTE = `;(function(){ var P = window.GPUQueue && GPUQueue.prototype; if (!P) return; var real = P.onSubmittedWorkDone;
  P.onSubmittedWorkDone = function(){ return window.__s2137Mute ? new Promise(function(){}) : real.call(this); };
  window.addEventListener('pagehide', function(){ sessionStorage.setItem('s2137', JSON.stringify((window.__pageKept || []).slice(-30))); }); })();`;
export const SAID = /^\[renderer\] webgpu failed: gpu-stuck \(frame \d+ did not finish in (20|60) s, new pipelines \d+\) -- reloading on webgpu, lighter/;

export default async function run(ctx) {
  if (!webgpuRun()) { ctx.log('SKIP: not a WebGPU run (HARNESS_RENDERER=webgpu)'); return; }
  const v = verdicts(ctx, { 1319: 'a card that hangs without a reported loss: WebGPU anew, not a frozen picture' });
  await v.play(async () => {
    const c = await v.need('the join', () => ctx.launchClient('card-hangs', '', { ...JOIN, renderer: 'webgpu', newDocScript: KEEP_PAGE_LINES + MUTE }));
    const frames = async () => Number(await c.eval('String(Module._omw_webgpu_frames())'));
    const first = await decision(c);
    await v.need('WebGPU, and an engine that says which frame it waits for', async () => {
      assert.deepEqual([first.chosen, !!first.fellBack], ['webgpu', false], JSON.stringify(first));
      assert.equal(await c.eval('typeof Module._omw_webgpu_stuck_frame'), 'function', 'an engine from before finding 1319');
    });
    await v.beat([1319], 'the card hangs', async () => {
      const n = await frames();
      await ctx.sleep(60_000);
      assert.equal((await decision(c)).at, first.at, 'the page reloaded while the card was well');
      assert.ok(await frames() > n + 60, 'no frames in a minute of play');
      let loaded = false;
      const off = c.onCdp('Page.loadEventFired', () => { loaded = true; });
      try {
        await c.eval('String((window.__s2137Mute = true))');
        for (let i = 0; i < 240 && !loaded; i++) await ctx.sleep(500); // nothing is asked while the document is replaced
      } finally { off(); }
      assert.ok(loaded, 'two minutes with a hung card and the page did nothing');
      await c.waitFor(`window.__omwRenderer && window.__omwRenderer.at > ${first.at} && window.omw && window.omw.state.state === "Joined"`, 240_000, 'Joined again');
      const d = await decision(c);
      assert.deepEqual([d.chosen, !!d.fellBack], ['webgpu', false], JSON.stringify(d));
      const lines = JSON.parse(await c.eval('sessionStorage.getItem("s2137") || "[]"')); // the page before
      assert.ok(lines.some((l) => SAID.test(l)), `the reload had another reason: ${lines.slice(-8).join(' | ')}`);
      assert.ok(lines.some((l) => /^\[gpu\] at the hang: frame \d+ was sent \d+ ms before and did not finish \(\d+ draws/.test(l)), `OT3-2107: the engine did not say what the frame held: ${lines.slice(-8).join(' | ')}`);
      const m = await frames();
      await c.waitFor(`Module._omw_webgpu_frames() > ${m + 60}`, 60_000, 'frames are presented after the reload');
    });
    c.close();
  });
}
