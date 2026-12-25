// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2001 (OT3-2084, OT3-2100): WHAT IS DRAWN ONCE IS WHOLE, AND NO BLACK FRAME WHILE AN EFFECT COMPILES. Since
// OT3-1789 a WebGPU draw whose pipeline is still compiling is skipped until it lands. The inventory doll was drawn
// for one frame, and the last post-processing pass cleared the screen to black before its own draw was skipped.
//
// One retail client on WebGPU, an empty profile and ?wgprewarm=0 (every pipeline is new), Arrille's Tradehouse
// (webgpu-accept.mjs GUI_CELL, GUI_POSE: no sky, weather or clock behind the windows).
//   1. EFFECTS: from the end of the loading screen on, and after each of two chains nobody ran yet (pp: hook: each
//      ends in another pass than the one before, so the pass that covers the canvas is a new pipeline), FRAMES (12)
//      screenshots as fast as they come: none is black (isBlack). Screenshots can miss a single black frame: the log
//      line "[gpu] post: a pass is still compiling" is reported too and says the path was taken.
//   2. DOLL: a set nobody drew is put on (equip:), the inventory opened: shot A after SETTLE_S. The boots come off
//      and go on again (unequip:, use: the doll is drawn again, now with every pipeline there), shot B. The two must
//      be the same picture where the doll is (DOLL: the world around the windows moves), at most SAME of it
//      different (a pair of boots is about 1.6% of it): without the fix a piece is missing from A.
// The world map, which copies minimap tiles once, needs an exterior: s2003. Out: wasm-build/harness-out/s2001/.
// Needs a TEST_HOOKS OMW_WEBGPU=1 engine and a WebGPU run, else SKIP:
//   HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS=s2001 ... bash ci/jenkins/run-harness.sh
// WRITTEN, NOT RUN (2026-12-22).
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareImages, decodePng } from '../image-diff.mjs';
import { GUI_CELL, GUI_NPC, GUI_POSE } from '../webgpu-accept.mjs';
import { atPose, setChain } from './_abrun.mjs';
import { LOADING_CLEAR, asyncPipes, decision, gpuErrors, lines, webgpuRun } from './_wgproof.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', 's2001');
export const bootTimeoutMs = 420_000;
export const windowSize = '1280,720';
export const FRAMES = 12;
export const SETTLE_S = 4;
export const SAME = 0.005;
/** The doll in the inventory window at its default place ([Windows] inventory x/y/w/h, settings-default.cfg), of the frame. */
export const DOLL = { x: 0.015, y: 0.54, w: 0.18, h: 0.38 };
/** [record, equipment slot]: pieces with env-mapped, glowing and plain materials (all in Morrowind.esm). */
export const SET = [['glass_cuirass', 1], ['glass_greaves', 2], ['daedric_boots', 7], ['ebony_closed_helm', 0], ['daedric_shield', 17]];
export const CHAINS = [['bloomlinear'], ['adjustments', 'bloomlinear']];

/** A frameStats() result with nothing but the HUD on black: why it is one, else ''. Pure. */
export function isBlack(f) {
  if (!f) return 'no frame stats';
  const dark = Math.max(...f.dominantRgb) <= 17;
  return dark && f.dominant >= 0.8 ? `${Math.round(f.dominant * 100)}% black, mean luminance ${Math.round(f.meanLum)}` : '';
}

/** A part of a decoded picture (fractions of it). Pure. */
export function part(img, r) {
  const x = Math.round(img.width * r.x), y = Math.round(img.height * r.y), width = Math.round(img.width * r.w), height = Math.round(img.height * r.h);
  const data = new Uint8Array(width * height * 4);
  for (let j = 0; j < height; j++) data.set(img.data.subarray(((y + j) * img.width + x) * 4, ((y + j) * img.width + x + width) * 4), j * width * 4);
  return { width, height, data };
}

export default async function run(ctx) {
  if (!webgpuRun()) { ctx.log('SKIP: not a WebGPU run (HARNESS_RENDERER=webgpu)'); return; }
  mkdirSync(OUT, { recursive: true });
  const failures = [];
  const c = await ctx.launchClient('once', '&wgprewarm=0', { retail: true, joinTimeoutMs: 420_000, startCell: GUI_CELL, renderer: 'webgpu' });
  const d = await decision(c);
  assert.equal(d?.chosen, 'webgpu', `the client did not boot on WebGPU (${JSON.stringify(d)})`);

  // ---- 1. No black frame while a pass compiles.
  const watch = async (what) => {
    let bad = 0, first = '';
    for (let i = 0; i < FRAMES; i++) {
      const why = isBlack(await c.frameStats(undefined, join(OUT, `${what}-${i}.png`)));
      if (why && !bad++) first = `frame ${i}: ${why}`;
    }
    ctx.log(`EFFECTS ${what}: ${FRAMES - bad} of ${FRAMES} frames are not black; pipelines ${JSON.stringify(await asyncPipes(c))}`);
    if (bad) failures.push(`${what}: ${bad} of ${FRAMES} frames are black (${first})`);
  };
  await c.waitFor(LOADING_CLEAR, 120_000, 'the loading screen is gone');
  await watch('joined');
  await c.dismissTour?.();
  await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled').catch(() => {});
  await atPose(ctx, c, GUI_POSE, { rec: GUI_NPC });
  for (const chain of CHAINS) {
    await setChain(ctx, c, chain);
    await watch(chain.join('+'));
  }
  ctx.log(`EFFECTS: frames shown without post-processing while a pass compiled: ${lines(c).some((l) => l.includes('[gpu] post: a pass is still compiling')) ? 'yes' : 'none logged'}`);

  // ---- 2. The doll.
  for (const [id, slot] of SET) { await c.cmd(`equip:${id}:${slot}`); await ctx.sleep(1_500); }
  const inventory = async (name) => {
    await c.cmd('ui:Interface');
    await c.waitFor('String(window.omw.state.uiMode||"none") === "Interface"', 15_000, 'the inventory is open');
    await ctx.sleep(SETTLE_S * 1000);
    await c.screenshot(join(OUT, name));
    await c.cmd('bot:close');
    await c.waitFor('String(window.omw.state.uiMode||"none") === "none"', 15_000, 'the inventory is closed');
    return part(decodePng(readFileSync(join(OUT, name))), DOLL);
  };
  const a = await inventory('doll-first.png');
  await c.cmd(`unequip:${SET[2][1]}`);
  await ctx.sleep(1_500);
  await c.cmd(`use:${SET[2][0]}`); // not equip: again, which grants a second pair and changes the list
  await ctx.sleep(1_500);
  const cmp = compareImages(a, await inventory('doll-again.png'));
  const pct = (x) => `${Math.round(x * 1000) / 10}%`;
  ctx.log(`DOLL: first opening against the doll drawn again: ${pct(cmp.diffShare)} of it differ, ssim ${cmp.ssim}`);
  if (!(cmp.diffShare <= SAME)) failures.push(`the doll's first picture is not the one drawn again (${pct(cmp.diffShare)} differ, more than ${pct(SAME)}): a piece is missing; see doll-first.png and doll-again.png`);

  for (const l of [...new Set(gpuErrors(c))].slice(0, 5)) failures.push(l.trim().slice(0, 200));
  c.close();
  if (failures.length) assert.fail(failures.join('\n'));
  ctx.log('PASS: no black frame, the doll was whole at its first picture');
}
