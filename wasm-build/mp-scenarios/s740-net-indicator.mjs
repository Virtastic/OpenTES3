// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s740 (OT3-652): THE PLAYER SEES THEIR CONNECTION. The world runs behind the harness link shaper
// (net/netdelay.ts): a round trip of NETIND_RTT_MS (default 200) on every link, and every 40 s a
// 5 s freeze (OMWMP_NET_STALL=5000/40, what a TCP retransmit or a Wi-Fi roam looks like). The
// client's connection indicator (scripts/mp/netstatus.lua, drawn top right by the engine GUI) is
// read back through omw.state.netview = "<mode>|<band>|<ms>", which player.lua mirrors from the
// same view it draws.
//   1. within 10 s of the first round trip the band matches the link: 50 ms -> good,
//      200 ms -> fair, 500 ms -> poor (run it three times: NETIND_RTT_MS=50 / 200 / 500);
//   2. the 5 s freeze shows "Connection stalled" (mode stall) and recovery clears it (mode ok);
//   3. hud:net:off hides the corner but the view (and a stall notice) still runs.
// Single player draws nothing: no session ever joins (Lua runner, OT3-652 block).
//
//   [NETIND_RTT_MS=500] SCENARIOS="s740" bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';

const RTT = Number(process.env.NETIND_RTT_MS || 200);
const BAND = RTT < 100 ? 'good' : RTT < 350 ? 'fair' : 'poor';
export const serverEnv = { OMWMP_NET_DELAY_MS: String(RTT), OMWMP_NET_STALL: '5000/40' };
export const timeoutMs = 600_000;

const view = (c) => c.eval('String(window.omw.state.netview||"")');

export default async function run(ctx) {
  const a = await ctx.launchClient('netind-a', '', { joinTimeoutMs: 300_000 });
  ctx.log(`link: RTT ${RTT} ms + a 5 s freeze every 40 s; expecting band ${BAND}`);

  // 1. The band. The first answered ping starts the 10 s clock.
  await a.waitFor('/^ok\\|\\w+\\|\\d+$/.test(String(window.omw.state.netview||""))', 60_000, 'the indicator has a first round trip');
  const t0 = Date.now();
  await a.waitFor(`String(window.omw.state.netview||"").startsWith("ok|${BAND}|")`, 10_000,
    `the indicator shows ${BAND} for a ${RTT} ms link within 10 s`);
  ctx.log(`band ok after ${Date.now() - t0} ms: netview ${await view(a)} (rttMs ${await a.eval('String(window.omw.state.rttMs||"")')})`);

  // 2. The freeze (at most 40 s away) shows the notice, and the end of it clears it.
  await a.waitFor('String(window.omw.state.netview||"").startsWith("stall|")', 50_000, 'a 5 s freeze shows "Connection stalled"');
  const ts = Date.now();
  ctx.log(`stall shown: ${await view(a)}`);
  await a.waitFor('String(window.omw.state.netview||"").startsWith("ok|")', 15_000, 'recovery clears the stall notice');
  ctx.log(`stall cleared after ${Date.now() - ts} ms: ${await view(a)}`);
  assert.equal(String(await a.eval('String(window.omw.state.state||"")')), 'Joined', 'a 5 s stall is not a reconnect (liveness is 12 s)');

  // 3. The player's switch hides the corner; the view keeps running so a stall is still said.
  await a.cmd('hud:net:off');
  await ctx.sleep(1500);
  assert.match(await view(a), /^ok\|/, 'with the corner hidden the indicator still follows the link');
  await a.cmd('hud:net:on');
  ctx.log('PASS: band, stall and recovery shown; the switch hides only the corner');
}
