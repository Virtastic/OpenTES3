// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2096 (OT3-2302, finding 830): RECORDS THE WEBGPU PIPELINES A RELEASE SHIPS FOR FIRST VISITS. Per variant
// (wasm-build/pipeline-tour.mjs VARIANTS: which baked shaders and targets the settings choose) one retail client with an
// empty storage and nothing prepared (?wgprewarm=0) walks the tour (STOPS): places, hours, weathers, windows, a torch, a
// drawn weapon, a spell. What it drew with is in its localStorage, first drawn first, and goes to
// wasm-build/harness-out/gpu-pipelines/<variant>.txt after every stop. Then, in the worktree the run came from:
//   node wasm-build/webgpu/pipeline-list.mjs write      (-> play/gpu-pipelines.txt, to be committed)
//
// FAILS: the page chose another variant than asked for, a WebGPU error, a stop not reached (what was recorded is kept, but
// the list then lacks that place), fewer than MIN_RECORDS pipelines. The list goes by shader content, not by engine: a
// recording from the test images is good for the production build of the same shaders.
//
//   HARNESS_RENDERER=webgpu HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS=s2096 \
//     [HARNESS_DOCKER_ARGS='-e S2096_VARIANTS=low,igpu'] ... bash ci/jenkins/run-harness.sh
// RETAIL DATA + managed peer + TEST_HOOKS. WRITTEN, NOT RUN (2026-12-22).
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { acceptSkip, bootClient, errMsg } from './_abrun.mjs';
import { closeWindows } from './_dayone.mjs';
import { forceWeather, pinHour, poseNow, setupCamera, settleScene, snapToSpot } from './_fixedpose.mjs';
import { enterDoor } from './_journey.mjs';
import { ROOT, awaitSky } from './_webgpuab.mjs';
import { gpuErrors } from './_wgproof.mjs';
import { SERVER_RULES, faceCommand } from '../look-ab.mjs';
import { LOOKS, MIN_RECORDS, STOPS, recordedFile, recordsIn, variantsOf } from '../pipeline-tour.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = variantsOf(process.env.S2096_VARIANTS).length * 75 * 60_000;
export const serverRules = SERVER_RULES;
export const windowSize = '1280,720';

const STORED = `(function(){ for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i);
  if (k && k.indexOf('omw.wgpu.prewarm/') === 0) return localStorage.getItem(k) || ''; } return ''; })()`;
const OUTDOORS = '/^-?\\d+,-?\\d+$/.test(String(window.omw.state.cell||""))';

/** Things a player does that draw with pipelines of their own. Each is left as it was found. */
const ACTS = {
  windows: async (ctx, c) => {
    for (const mode of ['Interface', 'Journal']) { await c.cmd(`ui:${mode}`); await ctx.sleep(4_000); await closeWindows(ctx, c); }
  },
  torch: async (ctx, c) => { await c.cmd('give:torch'); await ctx.sleep(1_500); await c.cmd('equip:torch:17'); await ctx.sleep(3_000); },
  weapon: async (ctx, c) => {
    for (const id of ['iron longsword', 'iron flamesword']) { // plain, then the enchantment's glow
      await c.cmd(`give:${id}`); await ctx.sleep(1_500); await c.cmd(`equip:${id}:16`); await c.cmd('stance:weapon');
      await ctx.sleep(2_500); await c.cmd('press:500'); await ctx.sleep(2_000);
    }
    await c.cmd('stance:none');
  },
  spell: async (ctx, c) => {
    await c.cmd('learnspell:fire bite'); await c.cmd('setskill:destruction:65'); await c.cmd('stance:spell'); await ctx.sleep(1_500);
    for (let i = 0; i < 3; i++) { await c.cmd('press:500'); await ctx.sleep(2_000); }
    await c.cmd('stance:none');
  },
};

async function visit(ctx, c, stop) {
  if (stop.interior) await enterDoor(ctx, c, stop.interior);
  else {
    if (!await c.eval(OUTDOORS)) { await c.cmd('door:enter'); await c.waitFor(OUTDOORS, 60_000, 'back outdoors'); await ctx.sleep(1_500); }
    await snapToSpot(ctx, c, stop.spot);
  }
  const problems = [];
  if (stop.hour !== undefined) { const clock = await pinHour(ctx, c, stop.hour); if (clock.problem) problems.push(clock.problem); }
  for (const [region, weather] of stop.sky ?? [])
    if (!(await forceWeather(ctx, c, [region], weather)).length) problems.push(`weather ${weather} not filed in ${region}`);
  if (stop.weather !== undefined) {
    const sky = await awaitSky(ctx, c, stop.weather, { timeoutS: 180 });
    if (sky.mirror && !sky.arrived) problems.push(`the sky is not weather ${stop.weather}: ${sky.reason}`);
  }
  await settleScene(ctx, c, { minS: 6, quietS: 4, capS: 60 });
  const p = await poseNow(c);
  if (!p) throw new Error('no pose mirror');
  if (stop.spot && Math.hypot(p.x - stop.spot.x, p.y - stop.spot.y) > 1_500) problems.push(`stands at ${Math.round(p.x)},${Math.round(p.y)}, not at the stop`);
  for (const [yaw, pitch] of LOOKS) { await c.cmd(faceCommand(p, (stop.yaw ?? 0) + yaw, pitch)); await ctx.sleep(2_500); }
  for (const act of stop.acts ?? []) await ACTS[act](ctx, c).catch((e) => problems.push(`${act}: ${errMsg(e)}`));
  if (problems.length) throw new Error(problems.join('; '));
}

async function tour(ctx, variant, dir) {
  const missed = [];
  let c = null, stored = '';
  try {
    c = await bootClient(ctx, 'webgpu', `list-${variant.id}`, `${variant.query}&wgprewarm=0`);
    assert.equal(await c.eval('(globalThis.__omwGpuList||{}).variant || ""'), variant.name, `${variant.id}: the page works out this variant from the settings`);
    await setupCamera(ctx, c);
    for (const stop of STOPS) {
      const before = recordsIn(stored);
      try { await visit(ctx, c, stop); } catch (e) { missed.push(`${variant.id} ${stop.name}: ${errMsg(e)}`); }
      await ctx.sleep(3_000); // the engine saves what is new at most every 2 s
      stored = String(await c.eval(STORED));
      writeFileSync(join(dir, `${variant.id}.txt`), recordedFile(variant.name, stored));
      ctx.log(`S2096 ${variant.id} ${stop.name}: ${recordsIn(stored)} pipelines (+${recordsIn(stored) - before})`);
    }
    for (const l of gpuErrors(c).slice(0, 3)) missed.push(`${variant.id}: ${l.slice(0, 300)}`);
  } catch (e) { missed.push(`${variant.id}: ${errMsg(e)}`); } finally { await c?.close?.(); }
  if (recordsIn(stored) < MIN_RECORDS) missed.push(`${variant.id}: ${recordsIn(stored)} pipelines recorded, expected ${MIN_RECORDS} or more`);
  return missed;
}

export default async function run(ctx) {
  const skip = acceptSkip(ctx);
  if (skip) { ctx.log(`SKIP: ${skip}`); return; }
  const dir = join(ROOT, 'wasm-build', 'harness-out', 'gpu-pipelines');
  mkdirSync(dir, { recursive: true });
  const missed = [];
  for (const v of variantsOf(process.env.S2096_VARIANTS)) missed.push(...await tour(ctx, v, dir));
  for (const m of missed) ctx.log(`MISSED ${m}`);
  assert.equal(missed.length, 0, `${missed.length} problem(s), the first: ${missed[0]}`);
  ctx.log(`PASS: recorded in ${dir}; next: node wasm-build/webgpu/pipeline-list.mjs write`);
}
