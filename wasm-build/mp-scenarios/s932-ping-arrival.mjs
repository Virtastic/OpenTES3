// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s932 (OT3-764): THE PING NUMBER IS THE LINK, NOT THE FRAME. net.lua used to time SessionPing on
// the Lua frame that handled the pong, so every sample carried a frame or two (40-105 ms frames on
// a loaded box, seconds in a hitch). The engine now stamps each pong in the socket's message
// callback (mp.takePongArrival) and net.lua drops a sample whose callback waited behind a long
// frame. On the harness loopback (no link shaper) the true round trip is a few ms:
//   1. over 40 s the shown round trip (omw.state.rttMs, one per answered 3 s ping) has a median
//      under S932_MAX_MS (default 30), whatever the client's frame time;
//   2. the indicator's view (omw.state.netview) is ok|good.
// s740 still proves the bands against a shaped link (the shaper delays the pong frame itself).
//
//   SCENARIOS="s932" bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';

const MAX_MS = Number(process.env.S932_MAX_MS || 30);
export const timeoutMs = 420_000;

export default async function run(ctx) {
  const a = await ctx.launchClient('ping-a', '', { joinTimeoutMs: 300_000 });
  await a.waitFor('/^ok\\|\\w+\\|\\d+$/.test(String(window.omw.state.netview||""))', 60_000, 'the indicator has a first round trip');
  const samples = [];
  let last = '';
  const t0 = Date.now();
  while (Date.now() - t0 < 40_000) {
    const v = String(await a.eval('String(window.omw.state.rttMs||"")'));
    if (v && v !== last) { samples.push(Number(v)); last = v; }
    await ctx.sleep(500);
  }
  const fps = await a.eval('String(window.omw.state.fps||"")').catch(() => '');
  ctx.log(`rttMs samples (distinct consecutive): ${samples.join(', ')}; fps ${fps}`);
  assert.ok(samples.length >= 3, `at least 3 round trips in 40 s (got ${samples.length})`);
  const sorted = [...samples].sort((x, y) => x - y);
  const median = sorted[Math.floor(sorted.length / 2)];
  assert.ok(median < MAX_MS, `the loopback round trip shows under ${MAX_MS} ms (median ${median})`);
  const view = String(await a.eval('String(window.omw.state.netview||"")'));
  assert.match(view, /^ok\|good\|/, `the indicator is green on the loopback (${view})`);
  ctx.log(`PASS: median ${median} ms over ${samples.length} samples; ${view}`);
}
