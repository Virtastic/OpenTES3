// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2094 (finding 829): THE BLACK LIFTS OVER A WHOLE PLACE. One retail player on WebGPU with nothing prepared
// (&wgprewarm=0) goes through three doors in Balmora and back out. While a frame leaves something out because its
// pipeline still compiles, the screen stays black, for a second at most; so each place has to be whole by then.
//
// FAILS: behind a door the picture had holes for longer than S2094_MS (1200: the second, and a slow frame); a frame over 1 s that
// did not wait for a file; a WebGPU error, or not on WebGPU. A run where no frame had a hole says so and passes: the
// GPU was quicker than one frame.
//
// S2094_QUERY=wgfadehold=0 lifts the black at once, as before finding 829: holes behind the first door, if the GPU is slow enough.
//
// The harness runs in a container: HARNESS_DOCKER_ARGS='-e S2094_QUERY=...' sets it there.
// Run: HARNESS_RENDERER=webgpu HARNESS_LANES=1 SCENARIOS=s2094 ... bash ci/jenkins/run-harness.sh (a TEST_HOOKS engine).
// WRITTEN, NOT RUN (2026-12-22).
import assert from 'node:assert/strict';
import { RETAIL, LOADING_CLEAR, decision, gpuErrors, webgpuRun } from './_wgproof.mjs';
import { snapTo, throughDoor } from './_dayone.mjs';
import { PLACES } from '../webgpu-walk.mjs';
import { RECORD, line, mark, smoothProblems, take } from './_smooth.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
const Q = (process.env.S2094_QUERY ?? '').trim().replace(/^[?&]+/, '');
const MS = Number(process.env.S2094_MS) > 0 ? Number(process.env.S2094_MS) : 1200;

export default async function run(ctx) {
  if (!webgpuRun()) { ctx.log('SKIP: not a WebGPU run (HARNESS_RENDERER=webgpu)'); return; }
  const c = await ctx.launchClient('door', `&wgprewarm=0${Q ? `&${Q}` : ''}`, { ...RETAIL, renderer: 'webgpu', newDocScript: RECORD });
  await c.waitFor(LOADING_CLEAR, 60_000, 'the loading screen cleared');
  await c.dismissTour?.();
  await snapTo(ctx, c, PLACES.house.outside, { cell: PLACES.house.outsideCell, what: 'Balmora' });
  await ctx.sleep(12_000);
  await take(c);
  const problems = [];
  let holed = 0;
  for (const [i, want] of [/Caius Cosades/, /^-?\d+,-?\d+$/, /Caius Cosades/].entries()) {
    await mark(c, 'door', String(i));
    const cell = await throughDoor(ctx, c, want, i === 1 ? 'the street' : "Caius Cosades' house");
    await ctx.sleep(5_000);
    const s = await take(c);
    ctx.log(line(`door ${i + 1}, ${cell}`, s));
    holed += s.h.holed;
    problems.push(...smoothProblems(`door ${i + 1}`, s, { over100: 1e9, wholeAtEndMs: 1_000 }));
    if (s.h.longestMs > MS) problems.push(`door ${i + 1}: holes for ${s.h.longestMs} ms, limit ${MS}: the black has lifted by then`);
  }
  assert.deepEqual(gpuErrors(c), []);
  const d = await decision(c);
  assert.deepEqual([d.chosen, !!d.fellBack], ['webgpu', false], JSON.stringify(d));
  assert.deepEqual(problems, []);
  ctx.log(holed ? `PASS: whole behind every door within ${MS} ms` : 'PASS, but no frame had a hole: the wait itself was not seen');
  c.close();
}
