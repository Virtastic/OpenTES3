// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s740 (OT3-652, OT3-1036): THE CLIENT MEASURES ITS LINK, AND SHOWS THE PLAYER NOTHING OF IT. The
// world runs behind the harness link shaper (net/netdelay.ts): a round trip of NETIND_RTT_MS
// (default 200) on every link, and every 40 s a 5 s freeze (OMWMP_NET_STALL=5000/40, what a TCP
// retransmit or a Wi-Fi roam looks like). OT3-652 drew this as a top-right latency meter; the
// maintainer had it removed (OT3-1036, 2026-12-01), so the measurement is read where only the
// harness looks: omw.state.rttMs (each answered ping) and omw.state.silence (seconds since the
// last session frame, which net.lua's 1 s stall probe keeps honest).
//   1. the median round trip matches the link: 50 ms -> under 150, 200 ms -> 150 to 400,
//      500 ms -> 400 or more (run it three times: NETIND_RTT_MS=50 / 200 / 500);
//   2. the 5 s freeze reads as silence >= 2.5 s, the end of it as silence < 1 s, and the session
//      stays Joined (liveness is 12 s): no reconnect, no chat line, no Reconnecting screen;
//   3. nothing is drawn: no netview mirror, and hud:net is not a HUD piece any more.
//
//   [NETIND_RTT_MS=500] SCENARIOS="s740" bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';

const RTT = Number(process.env.NETIND_RTT_MS || 200);
const band = (ms) => (ms < 150 ? 'good' : ms < 400 ? 'fair' : 'poor');
const BAND = RTT < 100 ? 'good' : RTT < 350 ? 'fair' : 'poor';
export const serverEnv = { OMWMP_NET_DELAY_MS: String(RTT), OMWMP_NET_STALL: '5000/40' };
export const timeoutMs = 600_000;

const st = (c, k) => c.eval(`String(window.omw.state[${JSON.stringify(k)}]||"")`);

export default async function run(ctx) {
  const a = await ctx.launchClient('netind-a', '', { joinTimeoutMs: 300_000 });
  ctx.log(`link: RTT ${RTT} ms + a 5 s freeze every 40 s; expecting the ${BAND} range`);

  // 1. The round trip. Distinct samples over 12 s (pings every 3 s, a probe each second in a stall).
  await a.waitFor('/^\\d+$/.test(String(window.omw.state.rttMs||""))', 60_000, 'a first round trip');
  const samples = [];
  let last = '';
  const t0 = Date.now();
  while (Date.now() - t0 < 12_000) {
    const v = await st(a, 'rttMs');
    if (v && v !== last) { samples.push(Number(v)); last = v; }
    await ctx.sleep(400);
  }
  const sorted = [...samples].sort((x, y) => x - y);
  const median = sorted[Math.floor(sorted.length / 2)];
  ctx.log(`rttMs samples ${samples.join(', ')}; median ${median}`);
  assert.ok(samples.length >= 2, `at least 2 round trips in 12 s (got ${samples.length})`);
  assert.equal(band(median), BAND, `a ${RTT} ms link measures in the ${BAND} range (median ${median} ms)`);

  // 2. The freeze (at most 40 s away), and its end.
  const chat0 = await st(a, 'lastChatLine');
  await a.waitFor('Number(window.omw.state.silence||0) >= 2.5', 50_000, 'a 5 s freeze reads as silence');
  const ts = Date.now();
  await a.waitFor('Number(window.omw.state.silence||0) < 1', 15_000, 'the end of the freeze resets the silence');
  ctx.log(`stall measured, cleared after ${Date.now() - ts} ms`);
  assert.equal(await st(a, 'state'), 'Joined', 'a 5 s stall is not a reconnect (liveness is 12 s)');
  const chat = await st(a, 'lastChatLine');
  assert.ok(chat === chat0 || !/connection|reconnect|stall/i.test(chat), `a connection line reached chat: "${chat}"`);
  const screen = await a.eval('!!(window.__omwLoading && window.__omwLoading.up()) && String((document.getElementById("ld-status") || {}).textContent || "")');
  assert.notEqual(screen, 'Reconnecting', 'no Reconnecting screen for a stall');

  // 3. Nothing drawn, nothing to switch.
  assert.equal(await st(a, 'netview'), '', 'no indicator view is mirrored (OT3-1036)');
  await a.cmd('hud:net:off');
  await ctx.sleep(1500);
  assert.equal(await st(a, 'hud_net'), '', 'hud:net is not a HUD piece (OT3-1036)');
  ctx.log('PASS: round trip and stall measured for the harness; no meter, no chat line, no screen');
}
