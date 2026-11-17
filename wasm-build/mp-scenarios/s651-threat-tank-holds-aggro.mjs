// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s651: THE ONE WHO KEEPS HITTING HOLDS THE CREATURE, NOT THE ONE STANDING NEAREST (OT3-478).
//
// Vanilla's combat target choice (AiSequence::execute) takes the closest of the actor's combat
// targets, so in a party the creature always went for whoever stood nearest and a healer beside
// it could not be protected. On the sim peer an avatar that hit the actor in the last 6 s now
// counts 768 u closer, and the actor's current target 256 u closer ([simPeer] threatRule, on by
// default; NPC-vs-NPC and single player keep vanilla).
//   1. A and B in Seyda Neen beside the shore mudcrab (Morrowind.esm ref 341046, Fight 83: it
//      attacks a player on sight). B stands 100 u from it and never strikes; A stands ~400 u off
//      on the other side.
//   2. A strikes it every 1.5 s with small blows (hitn: the relayed hit, which the peer notes as
//      the avatar's: luabindings noteAvatarHit). By vanilla's rule it stays on B (100 u vs 400 u);
//      by the threat rule A counts 400-768 = -368 u, ahead of B's 100-256 = -156 u.
//   3. Asserted: within 20 s the crab, as A's client draws it, is nearer A than B, and B's health
//      stops falling while A keeps hitting.
// RETAIL DATA + the managed sim peer required. Unrun at commit time (needs an engine + tier2 bake).
import assert from 'node:assert/strict';
import { RETAIL, rowOf, seydaPair } from './_phase.mjs';
import { barsOf, poseOf, dist, toughen } from './_journey.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const timeoutMs = 12 * 60_000;
const CRAB = 'mudcrab';
const DMG = 1; // a scratch: the crab must live through ~30 of them

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const [a, b] = await seydaPair(ctx, ['thr-a', 'thr-b']);
  for (const c of [a, b]) {
    await c.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(CRAB)}];return !!(r&&!r.dead);})()`,
      90_000, `${c.name} sees the ${CRAB} standing`);
  }
  // Neither may die to a mudcrab before the question is answered.
  await Promise.all([toughen(ctx, a), toughen(ctx, b)]);

  // 1. B beside the crab, A on the far side of it.
  const crab = await rowOf(a, CRAB);
  await b.cmd(`snapto:${Math.round(crab.x + 100)},${Math.round(crab.y)},${Math.round(crab.z + 8)}`);
  await a.cmd(`snapto:${Math.round(crab.x - 400)},${Math.round(crab.y)},${Math.round(crab.z + 8)}`);
  await ctx.sleep(6_000); // the crab notices B (nearest, Fight 83) and turns on B
  const bStart = await barsOf(b);
  ctx.log(`set up: crab at ${Math.round(crab.x)},${Math.round(crab.y)}; B's health ${JSON.stringify(bStart)}`);

  // 2. A keeps hitting it from 400 u.
  const samples = [];
  let won = false;
  const until = Date.now() + 20_000;
  while (Date.now() < until) {
    await a.cmd(`hitn:${CRAB}:${DMG}`);
    await ctx.sleep(1_500);
    const [row, pa, pb] = [await rowOf(a, CRAB), await poseOf(a), await poseOf(b)];
    if (!row || row.dead || !pa || !pb) continue;
    const s = { toA: Math.round(dist(row, pa)), toB: Math.round(dist(row, pb)), bHp: (await barsOf(b))?.c };
    samples.push(s);
    if (s.toA < s.toB) { won = true; break; }
  }
  ctx.log(`crab distance to A / B while A hits: ${samples.map((s) => `${s.toA}/${s.toB}`).join(' ')}`);
  const crabNow = await rowOf(a, CRAB);
  assert.ok(crabNow && !crabNow.dead, 'the crab died before the question was answered (DMG too high?)');
  assert.ok(won, `the crab stayed on B, the nearer player, while A hit it every 1.5 s (threat rule off or not reached: ${JSON.stringify(samples.slice(-3))})`);

  // 3. While A keeps the crab, B is left alone: B's health does not fall over 10 s.
  const bHeld = (await barsOf(b))?.c;
  for (const stop = Date.now() + 10_000; Date.now() < stop;) {
    await a.cmd(`hitn:${CRAB}:${DMG}`);
    await ctx.sleep(1_500);
  }
  const bAfter = (await barsOf(b))?.c;
  ctx.log(`B's health while A holds the crab: ${bHeld} -> ${bAfter}`);
  assert.ok(bAfter >= bHeld, `B kept taking damage (${bHeld} -> ${bAfter}) while A held the crab`);
  const [rowB, paB] = [await rowOf(b, CRAB), await poseOf(a)];
  if (rowB && paB) ctx.log(`on B's screen the crab is ${Math.round(dist(rowB, paB))} u from A`);
  for (const c of [a, b]) assert.deepEqual(c.luaErrors(), [], `${c.name}: no Lua error along the way`);
  ctx.log('PASS: the player who kept striking held the creature off the nearer player');
}
