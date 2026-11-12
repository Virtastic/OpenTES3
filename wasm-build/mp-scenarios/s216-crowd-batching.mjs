// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s216: THE CROWD RULE BATCHES POSES PAST 12 NEAR OBSERVERS (OT3-280, core/movement.ts
// relayCrowdThreshold). A variant of s42: two retail browsers plus protocol bots (bots/soak.ts
// --attach --onecell) in one cell, so every sender has more than 12 near-tier observers.
//
//   1. SPARSE: the two browsers alone in Seyda Neen, both walking (walk: hook) for 10 s. Every
//      pose that goes out goes out on arrival: omwmp_move_crowd_deferred_total does not move,
//      omwmp_move_relay_now_total rises.
//   2. CROWD: 20 bots join the same cell ([limits] relayCrowdThreshold = 12, the default, set
//      explicitly here). Over 15 s of the crowd moving: the deferred counter rises, and the
//      immediate relays stay bounded -- fewer than the deferred poses (only jump/use edges
//      still relay now in a crowd) -- while the tick's batch frames keep flowing
//      (omwmp_move_batch_frames_total rises).
// The control (relayCrowdThreshold = 0: the counter never moves) is the server suite's
// movement.test.ts "threshold 0" case; a second server config is not worth a second boot here.
//
// RETAIL DATA + a simulating sim peer required (s42's setup).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { BOOT, METRICS_RULES, RETAIL, ROOT, SEYDA, metric } from './_phase.mjs';

const NPX = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const CLIENTS = 2;
const BOTS = 20;
// s42's raw TOML: room for the bots (one IP), content gate off (the bots carry no manifest),
// metrics on with _phase.mjs's token, the crowd threshold pinned at its default.
export const serverRules =
  `\n[server]\nmaxPlayers = ${(CLIENTS + BOTS) * 2 + 16}\n`
  + `\n[content]\nenforce = "off"\n`
  + `\n[limits]\nmaxConnsPerIp = ${(CLIENTS + BOTS) * 4 + 16}\nloginPerMinPerIp = 100000\nrelayCrowdThreshold = 12\n`
  + METRICS_RULES;

const counters = async (ctx) => ({
  deferred: (await metric(ctx, 'omwmp_move_crowd_deferred_total')) ?? NaN,
  now: (await metric(ctx, 'omwmp_move_relay_now_total')) ?? NaN,
  batch: (await metric(ctx, 'omwmp_move_batch_frames_total')) ?? NaN,
});
const delta = (a, b) => ({ deferred: b.deferred - a.deferred, now: b.now - a.now, batch: b.batch - a.batch });

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('cb-a', '', BOOT);
  const b = await ctx.launchClient('cb-b', '', BOOT);
  for (const c of [a, b]) await c.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 300_000, `${c.name}: Seyda Neen has a holder`);
  const c0 = await counters(ctx);
  assert.ok(Number.isFinite(c0.deferred) && Number.isFinite(c0.now) && Number.isFinite(c0.batch),
    `the crowd counters are not on /metrics: ${JSON.stringify(c0)}`);

  // --- 1. sparse: a handful in view, every pose immediate.
  await a.cmd('walk:1,0,10000');
  await b.cmd('walk:-1,0,10000');
  await ctx.sleep(11_000);
  const sparse = delta(c0, await counters(ctx));
  ctx.log(`sparse (2 players): ${JSON.stringify(sparse)}`);
  assert.equal(sparse.deferred, 0, `poses were deferred with only ${CLIENTS} players in view: ${JSON.stringify(sparse)}`);
  assert.ok(sparse.now > 0, `no pose was relayed on arrival while two players walked in view of each other: ${JSON.stringify(sparse)}`);

  // --- 2. crowd: 20 bots in the same cell.
  const soak = spawn(NPX, ['tsx', 'bots/soak.ts', '--attach', String(ctx.serverPort), '--onecell', '--cellkey', SEYDA,
    '--bots', String(BOTS), '--minutes', '2'], { cwd: join(ROOT, 'server'), stdio: ['ignore', 'pipe', 'pipe'] });
  const soakOut = [];
  soak.stdout.on('data', (d) => soakOut.push(String(d)));
  soak.stderr.on('data', (d) => soakOut.push(String(d)));
  const soakDone = new Promise((resolve) => soak.on('exit', (code) => resolve(code)));
  try {
    let players = 0;
    for (const until = Date.now() + 120_000; Date.now() < until; await ctx.sleep(1_000)) {
      players = (await ctx.serverStatus()).players.length;
      if (players >= CLIENTS + BOTS) break;
    }
    if (players < CLIENTS + BOTS) ctx.log(`soak output:\n${soakOut.join('').split('\n').slice(-30).join('\n')}`);
    assert.ok(players >= CLIENTS + BOTS, `the crowd never fully joined: ${players}/${CLIENTS + BOTS}`);
    await ctx.sleep(3_000); // a tick or two: near-watcher counts known
    const c1 = await counters(ctx);
    await a.cmd('walk:1,0,15000');
    await ctx.sleep(15_000);
    const crowd = delta(c1, await counters(ctx));
    ctx.log(`crowd (${CLIENTS} + ${BOTS} bots, threshold 12): ${JSON.stringify(crowd)}`);
    assert.ok(crowd.deferred > 0, `no pose was deferred with ${CLIENTS + BOTS} players in one cell: the crowd rule never engaged: ${JSON.stringify(crowd)}`);
    assert.ok(crowd.now < crowd.deferred, `immediate relays (${crowd.now}) did not stay below the deferred poses (${crowd.deferred}) in the crowd: ${JSON.stringify(crowd)}`);
    assert.ok(crowd.batch > 0, `no batch frames went out while poses were deferred to the tick: ${JSON.stringify(crowd)}`);

    ctx.log('PASS: past 12 near observers poses ride the tick batch (deferred counter rose, immediate relays stayed below it); with two players every pose went out on arrival');
  } finally {
    const code = await Promise.race([soakDone, ctx.sleep(150_000).then(() => 'timeout')]);
    if (code === 'timeout') { try { soak.kill('SIGKILL'); } catch {} }
    ctx.log(`soak bots exited ${code}`);
  }
}
