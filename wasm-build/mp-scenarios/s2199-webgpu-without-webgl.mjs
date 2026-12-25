// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2199: A BROWSER WITH WEBGPU AND WITHOUT WEBGL 2 PLAYS THE GAME (finding 1346, OT3-2839). The page used to refuse it: "Graphics are turned
// off in this browser". Now the engine's hidden WebGL context is a stand-in (omwGlStandIn) and WebGPU draws. A browser has been through it once,
// single player on a software driver; here it is the real card, online.
//   1. A player whose browser has no WebGL 2 joins, on WebGPU, and stands in Seyda Neen: the picture is a scene.
//   2. Into Arrille's Tradehouse and out again (new textures and buffers): a scene both times, and no graphics error.
// NOT JUDGED (red): the browser gave WebGL 2 after all, so nothing was tested.
// Chrome's --disable-webgl and --disable-webgl2; Firefox's webgl.disabled with HARNESS_BROWSER=firefox. HARNESS_RENDERER=webgpu.
// Pictures: harness-out/s2199. Retail data + managed peer. One client, about 4 minutes, estimated. Unrun at commit time.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng, sceneStats } from '../image-diff.mjs';
import { gpuFaults, isScene } from '../webgpu-walk.mjs';
import { enterDoor } from './_journey.mjs';
import { BOOT, RETAIL, SEYDA } from './_phase.mjs';
import { SHOP } from './s2198-the-first-thirty-seconds.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 12 * 60_000;
export const windowSize = '1280,720';
export const NO_WEBGL = { chromeArgs: ['--disable-webgl', '--disable-webgl2'], firefoxPrefs: { 'webgl.disabled': true } };
const OUT = join(dirname(dirname(fileURLToPath(import.meta.url))), 'harness-out', 's2199');
const OUTDOORS = '/^-?\\d+,-?\\d+$/.test(String(window.omw.state.cell||""))';

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  mkdirSync(OUT, { recursive: true });
  const c = await ctx.launchClient('nogl', '', { ...BOOT, ...NO_WEBGL, renderer: 'webgpu' });
  assert.equal(await c.eval('window.__omwNoGl === true'), true, 'NOT JUDGED: this browser gave the page WebGL 2, so nothing was tested');
  await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, 'the character is settled');
  await c.dismissTour().catch(() => {});
  const failures = [];
  const look = async (name) => {
    await ctx.sleep(8_000);
    const file = join(OUT, `${name}.png`);
    await c.screenshot(file);
    const s = sceneStats(decodePng(readFileSync(file)));
    ctx.log(`${name}: ${s.colours} colours, ${Math.round(s.dominant * 100)}% one colour, brightness ${s.meanLum}`);
    if (!isScene(s, { night: true })) failures.push(`${name}: the picture is no scene`); // the hour is the world's own, so the rule for the dark
  };
  await look('street');
  await enterDoor(ctx, c, SHOP);
  await look('shop');
  await c.cmd('door:enter');
  await c.waitFor(OUTDOORS, 60_000, 'back on the street');
  await look('street-again');
  const faults = gpuFaults(c.logMatches(/\[gpu\]/));
  for (const [kind, list] of Object.entries(faults)) if (Array.isArray(list) && list.length) failures.push(`${list.length} graphics lines (${kind}), the first: ${String(list[0]).slice(0, 200)}`);
  assert.deepEqual(failures, []);
  ctx.log('PASS: WebGPU draws the game in a browser without WebGL 2');
}
