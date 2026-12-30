// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2094 (finding 829): THE BLACK LIFTS OVER A WHOLE PLACE. One retail player on WebGPU with nothing prepared
// (&wgprewarm=0) goes through three doors in Balmora and back out. While a frame leaves something out because its
// pipeline still compiles, the screen stays black, for a second at most; so each place has to be whole by then.
//
// FAILS: behind a door the picture had holes for longer than S2094_MS (1000) beside the frame that loads the place, or later for more
// than 0.2 s; a frame over 2 s that did not wait for a file; a WebGPU error, or not on WebGPU. A run where no frame had a hole says so and passes: the
// GPU was quicker than one frame.
//
// S2094_QUERY=wgfadehold=0 lifts the black at once, as before finding 829: holes behind the first door, if the GPU is slow enough.
//
// The harness runs in a container: HARNESS_DOCKER_ARGS='-e S2094_QUERY=...' sets it there.
// Run: HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS=s2094 ... bash ci/jenkins/run-harness.sh (a TEST_HOOKS engine).
// 28 December: the street of Balmora loads in one frame of 1.2 s with nothing prepared, and is whole in the next.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RETAIL, LOADING_CLEAR, decision, gpuErrors, webgpuRun } from './_wgproof.mjs';
import { snapTo, throughDoor } from './_dayone.mjs';
import { PLACES } from '../webgpu-walk.mjs';
import { RECORD, line, mark, smoothProblems, take } from './_smooth.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
const Q = (process.env.S2094_QUERY ?? '').trim().replace(/^[?&]+/, '');
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'harness-out', 's2094');
const MS = Number(process.env.S2094_MS) > 0 ? Number(process.env.S2094_MS) : 1000;

export default async function run(ctx) {
  if (!webgpuRun()) { ctx.log('SKIP: not a WebGPU run (HARNESS_RENDERER=webgpu)'); return; }
  const c = await ctx.launchClient('door', `&wgprewarm=0${Q ? `&${Q}` : ''}`, { ...RETAIL, renderer: 'webgpu', newDocScript: RECORD });
  await c.waitFor(LOADING_CLEAR, 60_000, 'the loading screen cleared');
  await c.dismissTour?.();
  await snapTo(ctx, c, PLACES.house.outside, { cell: PLACES.house.outsideCell, what: 'Balmora' });
  await ctx.sleep(12_000);
  await take(c);
  const problems = [];
  mkdirSync(OUT, { recursive: true });
  let holed = 0;
  for (const [i, want] of [/Caius Cosades/i, /^-?\d+,-?\d+$/, /Caius Cosades/i].entries()) {
    await mark(c, 'door', String(i));
    const cell = await throughDoor(ctx, c, want, i === 1 ? 'the street' : "Caius Cosades' house");
    await ctx.sleep(5_000);
    const s = await take(c);
    ctx.log(line(`door ${i + 1}, ${cell}`, s));
    ctx.log(`    holes at ${s.when.join(', ') || 'none'} ms of ${Math.round(s.a.durMs ?? 0) || '?'}`);
    await c.screenshot(join(OUT, `door-${i + 1}.png`)).catch(() => {});
    holed += s.h.holed;
    // A place loads in one frame, and a frame that takes 1.2 s shows nothing of what it lacks: the time in holes counts without the longest frame.
    const frozen = Math.max(0, ...s.a.hitches.map((x) => x.ms)), shown = s.h.longestMs - frozen;
    problems.push(...smoothProblems(`door ${i + 1}`, s, { worstMs: 2_000, over100: 1e9 }));
    if (shown > MS) problems.push(`door ${i + 1}: holes for ${s.h.longestMs} ms, ${Math.round(shown)} of them beside the longest frame, limit ${MS}: the black has lifted by then`);
    // Somebody who walks up later may bring a pipeline of their own: a moment, not a place with holes.
    for (const w of s.when.slice(1)) { const [f, t] = w.split('-').map(Number); if (t - f > 200) problems.push(`door ${i + 1}: holes again at ${w} ms`); }
  }
  assert.deepEqual(gpuErrors(c), []);
  const d = await decision(c);
  assert.deepEqual([d.chosen, !!d.fellBack], ['webgpu', false], JSON.stringify(d));
  assert.deepEqual(problems, []);
  ctx.log(holed ? `PASS: whole behind every door within ${MS} ms` : 'PASS, but no frame had a hole: the wait itself was not seen');
  c.close();
}
