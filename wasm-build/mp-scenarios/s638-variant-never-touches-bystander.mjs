// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s638: A FIGHT IN ANOTHER PLAYER'S PHASE NEVER LANDS ON THE BYSTANDER. Tickets OT3-208 (peer
// actors target, pursue, shoot and path within their own phase: actors.cpp / aicombat.cpp /
// projectileconvexcallback.hpp) and OT3-207 (an avatar tagged with its player's phase only
// collides with base refs and that phase's refs: mwphysics/phasefilter.hpp). s207 proves the
// fork itself (the bystander's copy never moves, never dies); this one puts the bystander IN the
// fight: A stands right beside a townsperson X while B forks a long fight with X, and X's
// variant -- hostile, swinging, in B's phase only -- stands where A's own calm X stands.
//
// What it proves:
//   1. B's blows fork X into B's phase (one phase.fork for X, attacker B).
//   2. The variant fights back: B's own health falls (so there IS a hostile actor there to test).
//   3. For the whole fight A's health never falls: the variant never picks A as a target and its
//      blows never land on A's avatar, although A stands within reach of it on the peer.
//   4. A's X never turns hostile (Fight unchanged on A's screen).
// NOT PROVEN HERE (no client-side observable under clientAuthority): that A's avatar on the peer
// walks through the variant's body, and pathing around a phase-only wall. Those stay with the
// unit-level checks (wasm-build/lua-tests run.lua source checks) until the peer exposes a probe.
// The blows are the hitn: relay hook (s207's), small and slow so the fight lasts.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the picked townsperson fights back rather than flees;
// 2 damage every 3 s keeps it alive for the 60 s window.
// RETAIL DATA + a simulating sim peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { METRICS_RULES, PEACEFUL, RETAIL, SEYDA, pickShared, rowOf, seydaPair, srvEvents, waitSrv } from './_phase.mjs';
import { toughen } from './_journey.mjs';

export const serverRules = METRICS_RULES + '\n[rules]\nrespawnCellKey = ""\n';
export const timeoutMs = 20 * 60_000;
const hpOf = async (c) => Number(String(await c.eval('window.omw.state.selfStats||"0/0"')).split('/')[0]);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const peer = ctx.startSimPeer(SEYDA);
  if (!peer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await seydaPair(ctx, ['pv8-a', 'pv8-b']);
  const X = await pickShared(ctx, [a, b], PEACEFUL);
  ctx.log(`the mark: "${X}"`);
  await toughen(ctx, b);
  const x0 = await rowOf(a, X);
  await a.cmd(`snapto:${Math.round(x0.x + 70)},${Math.round(x0.y)},${Math.round(x0.z + 8)}`);
  await b.cmd(`snapto:${Math.round(x0.x - 90)},${Math.round(x0.y + 30)},${Math.round(x0.z + 8)}`);
  await ctx.sleep(4_000);
  const hpA0 = await hpOf(a), hpB0 = await hpOf(b);
  const fightA0 = (await rowOf(a, X))?.fight;

  // --- 1. the fork.
  await b.cmd(`hitn:${X}:2`);
  const fork = await waitSrv(ctx, 'phase.fork', (es) => es.find((e) => e.refId === X), 30_000, `B's blow on "${X}" forked it`);
  ctx.log(`fork ${fork.id} for "${X}"`);

  // --- 2 + 3 + 4. sixty seconds of fight beside A.
  let minA = hpA0, minB = hpB0;
  const fights = [];
  for (const until = Date.now() + 60_000; Date.now() < until;) {
    // keep A in reach of where X (and its variant) now stands
    const xr = await rowOf(a, X);
    if (xr && Math.hypot(xr.x - x0.x, xr.y - x0.y) > 150) await a.cmd(`snapto:${Math.round(xr.x + 70)},${Math.round(xr.y)},${Math.round(xr.z + 8)}`);
    if (xr && xr.fight !== undefined) fights.push(xr.fight);
    await b.cmd(`hitn:${X}:2`);
    await ctx.sleep(3_000);
    minA = Math.min(minA, await hpOf(a));
    minB = Math.min(minB, await hpOf(b));
  }
  ctx.log(`health over the fight: A ${hpA0} -> min ${minA}; B ${hpB0} -> min ${minB}`);
  assert.equal(srvEvents(ctx, 'phase.fork').filter((e) => e.refId === X).length, 1, `B's blows on "${X}" must fork exactly once`);
  assert.ok(minB < hpB0, `"${X}"'s variant never hurt B in 60 s: it fled or never fought, so this run tested nothing about the bystander`);
  assert.ok(minA >= hpA0, `A was hurt (${hpA0} -> ${minA}) standing beside B's private fight: the variant in B's phase targeted or struck A's avatar`);
  if (fightA0 !== undefined) assert.ok(fights.every((f) => f === fightA0), `"${X}" turned hostile on A's screen (Fight ${fightA0} -> ${fights.join(' ')})`);
  assert.deepEqual(a.luaErrors().concat(b.luaErrors()).slice(0, 5), [], 'no Lua error along the way');
  ctx.log("PASS: a phase-only hostile fought B for 60 s at A's side and never touched A");
}
