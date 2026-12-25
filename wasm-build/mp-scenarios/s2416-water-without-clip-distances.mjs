// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2416 (OT3-3573, finding 2640): A CARD WHOSE DRIVER REFUSES THE CLIP SHADERS STAYS ON WEBGPU. Live on a phone
// (Adreno 840): the driver could not build the pipelines that cut the world off at the water with clip-distances, two
// starts failed and the game went to WebGL2. Phones are not offered the feature any more; there is no such card here, so
// this plays the other half, any card whose driver turns out to refuse them. One player knee-deep at the Seyda Neen docks:
//   1. the first start clips the water with clip-distances (a card without the feature: NOT JUDGED);
//   2. the page is told what the phone's page was told: ONE reload, on WebGPU, the feature left out, the water
//      clipped by the fragment shaders ("discard"), frames drawn and not one GPU error;
//   3. the next visit starts so at once, without a failure;
// Two pictures of the same view, before and after, for the eye: harness-out/noclip/{with,without}.png. The waves move, so
// they are not compared by numbers; s1001 does that between the renderers.
//
// Run: HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS=s2416 ... bash ci/jenkins/run-harness.sh
// Needs the page of OT3-3573 and a TEST_HOOKS engine (snapto:, face:, mwscript:); any engine since OT3-250. WRITTEN, NOT RUN (2026-12-25).
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOOT, RETAIL } from './_phase.mjs';
import { reachPose, setupCamera } from './_fixedpose.mjs';
import { KEEP_PAGE_LINES, decision, gpuErrors, pageLines, webgpuRun } from './_wgproof.mjs';
import { verdicts } from './_verdicts.mjs';
import { WATER_SPOTS, WATER_VIEWS, clipVerdict } from '../webgpu-accept-sky.mjs';

export const allowGpuErrors = 'the page is told of a refused pipeline on purpose';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
export const REFUSED = 'CreateGraphicsPipelines failed with VK_ERROR_UNKNOWN\n - While calling [Device].CreateRenderPipeline([RenderPipelineDescriptor "545986b4db03b34a.vert.clip.wgsl"]).';
export const LEFT_OUT = /^\[gpu\] clip-distances left out: refused-before$/;
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'harness-out', 'noclip');

export default async function run(ctx) {
  if (!webgpuRun()) { ctx.log('SKIP: not a WebGPU run (HARNESS_RENDERER=webgpu)'); return; }
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  mkdirSync(OUT, { recursive: true });
  const v = verdicts(ctx, { 2640: 'refused clip shaders cost one reload, and the game stays on WebGPU without them' });
  await v.play(async () => {
    const c = await v.need('the join', () => ctx.launchClient('noclip', '', { ...BOOT, renderer: 'webgpu', newDocScript: KEEP_PAGE_LINES }));
    const dock = WATER_VIEWS.find((w) => w.name === 'dock');
    /** At the docks, looking over the water: how the engine clips it, read from the lines of this page. */
    const atTheWater = async (what, picture) => {
      const d = await decision(c);
      assert.deepEqual([d?.chosen, !!d?.fellBack], ['webgpu', false], `${what}: ${JSON.stringify(d)}`);
      await c.dismissTour().catch(() => {});
      await setupCamera(ctx, c);
      await reachPose(ctx, c, { ...WATER_SPOTS[dock.spot], yaw: dock.yaw, pitch: dock.pitch });
      let clip = null;
      for (let i = 0; i < 60 && !clip?.modes.length; i++) { await ctx.sleep(1000); clip = clipVerdict(await pageLines(c)); }
      assert.ok(clip.ok, `${what}: ${clip.reason}`);
      const n = Number(await c.eval('String(Module._omw_webgpu_frames())'));
      await c.waitFor(`Module._omw_webgpu_frames() > ${n + 60}`, 60_000, `${what}: frames are presented`);
      if (picture) await c.screenshot(join(OUT, `${picture}.png`));
      return clip;
    };
    const joinedAfter = (at, what) => c.waitFor(
      `window.__omwRenderer && window.__omwRenderer.at > ${at} && window.omw && window.omw.state.state === "Joined"`, 300_000, `${what}: Joined again`);
    /** Waits for the document the trigger loads (an eval sent while it is replaced may never be answered). */
    const loads = async (what, trigger) => {
      const { at } = await decision(c);
      let loaded = false;
      const off = c.onCdp('Page.loadEventFired', () => { loaded = true; });
      try { await trigger(); for (let i = 0; i < 180 && !loaded; i++) await ctx.sleep(500); } finally { off(); }
      assert.ok(loaded, `${what}: the page did not reload in 90 s`);
      await joinedAfter(at, what);
    };
    const without = async (what, picture, errorsBefore) => {
      const clip = await atTheWater(what, picture);
      assert.deepEqual([clip.clipDistances, clip.modes], [false, ['discard']], `${what}: the water is clipped by ${clip.modes}`);
      assert.ok((await pageLines(c)).some((l) => LEFT_OUT.test(l)), `${what}: the page does not say that the feature was left out`);
      assert.deepEqual(gpuErrors(c).slice(errorsBefore, errorsBefore + 3), [], `${what}: GPU errors`);
    };

    const first = await v.need('the water at the first start', () => atTheWater('the first start', 'with'));
    if (first.clipDistances !== true) { v.skip(2640, 'this card has no clip-distances: there is nothing to refuse'); c.close(); return; }
    assert.ok(first.modes.includes('clip-distances'), `the first start clips by ${first.modes}`);
    const errors = gpuErrors(c).length;

    await v.beat([2640], 'the driver refused a clip shader', async () => {
      await loads('after the refusal', () => c.eval(`String((window.omwWebGpuError(4, ${JSON.stringify(REFUSED)}), 1))`));
      // The first start's own list of prepared pipelines names clip shaders: refused quietly, never an error.
      ctx.log(`prepared pipelines of the start before: ${(await pageLines(c)).filter((l) => /^\[gpu\] prewarm: /.test(l)).join(' | ') || 'no line'}`);
      await without('after the refusal', 'without', errors);
    });
    await v.beat([2640], 'the next visit', async () => {
      await c.eval("String((sessionStorage.removeItem('opentes3.gpuRetry'), window.__omwAllowLeave = true))");
      await loads('the next visit', () => c.reload());
      await without('the next visit', null, errors);
    });
    c.close();
  });
}
