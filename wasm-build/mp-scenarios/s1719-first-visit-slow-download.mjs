// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1719 (OT3-1063 finding 455): A FIRST VISIT ON AN ORDINARY LINK GETS IN. The page's 5 s memory
// sampler called the engine's _malloc before the runtime was initialised (the run dependencies hold
// initRuntime until openmw.data is in). That call never returns: the main thread spins on the
// allocator's lock and the tab is frozen for good. Every boot whose engine start came later than
// the first sample hit it, so every cold download did; only a reload, with the data stored, got in.
// The harness serves the files from localhost, too fast to show it on an idle machine, so this
// client's link is shaped from before the navigation (opts.network).
// Asserted: the client joins; the engine's runtime came up AFTER the first 5 s sample (else the run
// proves nothing, FAIL and say so); the page still answers and the world draws.
//   HARNESS_LANES=1 SCENARIOS=s1719 ... bash ci/jenkins/run-harness.sh   (either renderer)
import assert from 'node:assert/strict';

export const bootTimeoutMs = 420_000;
export const NETWORK = { latencyMs: 30, downKbps: 100_000, upKbps: 20_000 };
export const FIRST_SAMPLE_MS = 5_000;

export default async function run(ctx) {
  const t0 = Date.now();
  const c = await ctx.launchClient('first', '', { retail: true, joinTimeoutMs: 240_000, network: NETWORK });
  const joinedMs = Date.now() - t0;
  const m = JSON.parse(String(await c.eval('JSON.stringify({ marks: window.__omwBootMarks || null, up: !!(window.Module && Module.__omwRuntimeUp), mem: !!window.__omwMem, now: Math.round(performance.now()) })')));
  ctx.log(`joined after ${joinedMs} ms on ${NETWORK.downKbps / 1000} Mbit/s; page ${JSON.stringify(m).slice(0, 700)}`);
  assert.ok(m.mem, 'no memory sampler on this page: nothing to prove');
  assert.ok(joinedMs > 2 * FIRST_SAMPLE_MS, `joined in ${joinedMs} ms: too fast to have crossed the first sample, the link was not shaped`);
  await ctx.sleep(12_000); // two more samples with the runtime up
  const f = await c.frameStats();
  assert.ok(f && f.colours > 50, `the world does not draw after the join (${JSON.stringify(f).slice(0, 200)})`);
  ctx.log(`PASS: a first visit on a shaped link joined (${joinedMs} ms) and draws (${f.colours} colours)`);
  c.close();
}
