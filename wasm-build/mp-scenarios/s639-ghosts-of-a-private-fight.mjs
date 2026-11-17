// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s639: A FIGHT IN ANOTHER PHASE IS SHOWN AS GHOSTS, AND ONLY WHILE IT LASTS. Ticket OT3-274 (P12;
// maintainer decision 2026-11-11: ghosts, not a shimmer). When B fights a variant of townsperson X
// that exists only in B's phase (s207's fork) beside A, A must see B and B's X as translucent
// ghosts next to A's own solid X; the ghosts end within ~2 s of the fight ending, and nothing is
// ghosted when both players' phases hold the ref. The server decides who is ghosted for whom
// (phase/ghosts.ts) and reports it as gauges: omwmp_phase_ghost_players (viewer->player pairs),
// omwmp_phase_ghost_targets (ghost targets summed over viewers), omwmp_phase_ghost_engagements.
//
// What it proves:
//   1. Before any fight, with A and B side by side in one phase: no ghost pair, no ghost target.
//   2. While B fights X's variant (hitn: relay hook, small slow blows), A (not in B's party, so
//      not in B's phase) is shown B as a ghost (ghost_players >= 1) and B's X as a ghost target
//      (ghost_targets >= 1), and A's own X keeps standing on A's screen.
//   3. B kills X; within 10 s (LINGER_MS 1.5 s + one metrics scrape) both gauges are back to 0,
//      A's own X still stands, and the shared world recorded no kill.
// NOT PROVEN HERE: the translucency on A's screen (the client exposes no ghost mirror; ghosts.lua
// draws it with a local Chameleon), dialogue / escort / loot ghosts (one wire test each in
// server/test/phaseghosts.test.ts). RETAIL DATA + a simulating sim peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { METRICS_RULES, PEACEFUL, RETAIL, SEYDA, STEP, deadOrGoneExpr, hitUntil, metric, pickShared, rowOf, seydaPair, srvEvents, standingExpr, waitSrv } from './_phase.mjs';

export const serverRules = METRICS_RULES + '\n[rules]\nrespawnCellKey = ""\n';
export const timeoutMs = 20 * 60_000;

const gauges = async (ctx) => ({
  players: (await metric(ctx, 'omwmp_phase_ghost_players')) ?? 0,
  targets: (await metric(ctx, 'omwmp_phase_ghost_targets')) ?? 0,
  engaged: (await metric(ctx, 'omwmp_phase_ghost_engagements')) ?? 0,
});

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await seydaPair(ctx, ['gh-a', 'gh-b']);
  const X = await pickShared(ctx, [a, b], PEACEFUL);
  ctx.log(`the mark: "${X}"`);
  const x0 = await rowOf(a, X);
  await a.cmd(`snapto:${Math.round(x0.x + 150)},${Math.round(x0.y)},${Math.round(x0.z + 8)}`);
  await b.cmd(`snapto:${Math.round(x0.x - 90)},${Math.round(x0.y + 30)},${Math.round(x0.z + 8)}`);
  await ctx.sleep(5_000);

  // --- 1. no fight, no ghosts.
  const g0 = await gauges(ctx);
  ctx.log(`before: ${JSON.stringify(g0)}`);
  assert.equal(g0.players, 0, `a ghost pair is shown before anyone fights: ${JSON.stringify(g0)}`);
  assert.equal(g0.targets, 0, `a ghost target is shown before anyone fights: ${JSON.stringify(g0)}`);

  // --- 2. B's private fight: A is shown ghosts.
  await b.cmd(`hitn:${X}:2`);
  const fork = await waitSrv(ctx, 'phase.fork', (es) => es.find((e) => e.refId === X), 30_000, `B's blow on "${X}" forked it`);
  let peak = { players: 0, targets: 0, engaged: 0 };
  for (const until = Date.now() + 30_000; Date.now() < until;) {
    await b.cmd(`hitn:${X}:2`);
    await ctx.sleep(2_500);
    const g = await gauges(ctx);
    peak = { players: Math.max(peak.players, g.players), targets: Math.max(peak.targets, g.targets), engaged: Math.max(peak.engaged, g.engaged) };
    assert.equal(await a.eval(standingExpr(X)), true, `A's own "${X}" fell or vanished during B's private fight`);
  }
  ctx.log(`during fork ${fork.id}: peak ${JSON.stringify(peak)}`);
  assert.ok(peak.engaged >= 1, `the server never saw B engaged with a phased ref (ghost_engagements 0): the fight was not recorded as an engagement`);
  assert.ok(peak.players >= 1, `A was never shown B as a ghost while B fought a variant A cannot see (ghost_players 0)`);
  assert.ok(peak.targets >= 1, `A was never shown B's "${X}" as a ghost target (ghost_targets 0)`);

  // --- 3. the fight ends; the ghosts go.
  const n = await hitUntil(ctx, b, X, deadOrGoneExpr(X), { dmg: 60, budgetMs: 120_000 });
  assert.ok(n >= 0, `"${X}" never died on B's screen`);
  await waitSrv(ctx, 'phase.fork_end', (es) => es.find((e) => e.id === fork.id), STEP, "B's fork ended");
  const endAt = Date.now();
  let g = await gauges(ctx);
  while ((g.players > 0 || g.targets > 0) && Date.now() - endAt < 10_000) { await ctx.sleep(500); g = await gauges(ctx); }
  ctx.log(`after the kill: ${JSON.stringify(g)} at +${Date.now() - endAt} ms`);
  assert.equal(g.players, 0, `B is still a ghost to A 10 s after the fight ended: ${JSON.stringify(g)}`);
  assert.equal(g.targets, 0, `a ghost target is still shown 10 s after the fight ended: ${JSON.stringify(g)}`);
  assert.equal(await a.eval(standingExpr(X)), true, `A's own "${X}" is gone after B's private kill`);
  assert.equal(srvEvents(ctx, 'world.kill').filter((e) => String(e.refId).toLowerCase() === X).length, 0, 'the shared world recorded the private kill');
  assert.deepEqual(a.luaErrors().concat(b.luaErrors()).slice(0, 5), [], 'no Lua error along the way');
  ctx.log('PASS: a private fight beside A is ghosted for A while it lasts and the ghosts go when it ends');
}
