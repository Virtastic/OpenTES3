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
//      on the other side, both inside the crab's cell (OT3-867).
//   2. A strikes it every 3 s with small blows (hitn: the relayed hit, which the peer notes as
//      the avatar's: luabindings noteAvatarHit). By vanilla's rule it stays on B (100 u vs 400 u);
//      by the threat rule A counts 400-768 = -368 u, ahead of B's 100-256 = -156 u.
//   3. Asserted: within 20 s the crab, as A's client draws it, is nearer A than B, and B's health
//      stops falling while A keeps hitting.
// RETAIL DATA + the managed sim peer required. Unrun at commit time (needs an engine + tier2 bake).
import assert from 'node:assert/strict';
import { RETAIL, rowOf, seydaPair } from './_phase.mjs';
import { barsOf, poseOf, dist, flankInCell, toughen } from './_journey.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const timeoutMs = 12 * 60_000;
const CRAB = 'mudcrab';
const DMG = 1; // a scratch
// OT3-867: THE CRAB HAS 15 HP AND NO SEAM RAISES A PEER ACTOR'S HEALTH, so the blows are budgeted:
// one every HIT_EVERY_MS keeps A inside the peer's 6 s threat memory (threatrule.hpp
// kThreatMemorySec) with a blow to spare, and the whole run (20 s + 10 s) lands at most ~11 --
// the old one-per-1.5 s sample put up to 20 scratches on it, past its 15 hp if the turn came late.
const HIT_EVERY_MS = 3_000;
const SAMPLE_MS = 1_500;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const [a, b] = await seydaPair(ctx, ['thr-a', 'thr-b']);
  for (const c of [a, b]) {
    await c.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(CRAB)}];return !!(r&&!r.dead);})()`,
      90_000, `${c.name} sees the ${CRAB} standing`);
  }
  // Neither may die to a mudcrab before the question is answered.
  await Promise.all([toughen(ctx, a), toughen(ctx, b)]);

  // 1. B beside the crab, A on the far side of it -- both in the crab's own cell (OT3-867: the
  // shore crab wanders to within a few units of the -2/-3 line, and A stood 400 u west of it in
  // -3,-9, where A's probe, which lists A's own cell only, never showed it: an empty sample and
  // a crab "dead" that the peer had at hp 3).
  const crab = await rowOf(a, CRAB);
  const side = flankInCell(crab, 100, 400);
  assert.ok(side, `no stand points 100 u / 400 u either side of the crab at ${Math.round(crab.x)},${Math.round(crab.y)} inside its cell`);
  await b.cmd(`snapto:${Math.round(side.near.x)},${Math.round(side.near.y)},${Math.round(crab.z + 8)}`);
  await a.cmd(`snapto:${Math.round(side.far.x)},${Math.round(side.far.y)},${Math.round(crab.z + 8)}`);
  await ctx.sleep(6_000); // the crab notices B (nearest, Fight 83) and turns on B
  const bStart = await barsOf(b);
  ctx.log(`set up: crab at ${Math.round(crab.x)},${Math.round(crab.y)}; B's health ${JSON.stringify(bStart)}`);

  // 2. A keeps hitting it from 400 u (a blow every 3 s), sampled every 1.5 s.
  const samples = [];
  const skipped = { absent: 0, dead: 0, noPose: 0 };
  let won = false, hits = 0, lastHit = -Infinity;
  const strike = async () => {
    if (Date.now() - lastHit < HIT_EVERY_MS) return;
    lastHit = Date.now();
    hits++;
    await a.cmd(`hitn:${CRAB}:${DMG}`);
  };
  const until = Date.now() + 20_000;
  while (Date.now() < until) {
    await strike();
    await ctx.sleep(SAMPLE_MS);
    const [row, pa, pb] = [await rowOf(a, CRAB), await poseOf(a), await poseOf(b)];
    if (!row) { skipped.absent++; continue; }
    if (row.dead) { skipped.dead++; continue; }
    if (!pa || !pb) { skipped.noPose++; continue; }
    const s = { toA: Math.round(dist(row, pa)), toB: Math.round(dist(row, pb)), bHp: (await barsOf(b))?.c };
    samples.push(s);
    if (s.toA < s.toB) { won = true; break; }
  }
  ctx.log(`crab distance to A / B while A hits: ${samples.map((s) => `${s.toA}/${s.toB}`).join(' ')} (${hits} blows; skipped ${JSON.stringify(skipped)})`);
  const crabNow = await rowOf(a, CRAB);
  // Absent is not dead: say which, with the cell A stands in (the probe lists A's cell only).
  assert.ok(crabNow, `the crab left A's probe (A in cell "${await a.eval('window.omw.state.cell||""')}", A at ${JSON.stringify(await poseOf(a))})`);
  assert.ok(!crabNow.dead, `the crab died before the question was answered (hp ${crabNow.hp}; DMG too high?)`);
  assert.ok(won, `the crab stayed on B, the nearer player, while A hit it every 3 s (threat rule off or not reached: ${JSON.stringify(samples.slice(-3))})`);

  // 3. While A keeps the crab, B is left alone: B's health does not fall over 10 s.
  const bHeld = (await barsOf(b))?.c;
  for (const stop = Date.now() + 10_000; Date.now() < stop;) {
    await strike();
    await ctx.sleep(SAMPLE_MS);
  }
  const bAfter = (await barsOf(b))?.c;
  const crabEnd = await rowOf(a, CRAB);
  ctx.log(`B's health while A holds the crab: ${bHeld} -> ${bAfter} (${hits} blows in all; crab ${crabEnd ? `hp ${crabEnd.hp}${crabEnd.dead ? ', dead' : ''}` : 'not on A\'s probe'})`);
  // A dead crab hurts nobody, so step 3 means something only while it lives.
  assert.ok(crabEnd && !crabEnd.dead, `the crab did not live through the hold (${hits} blows of ${DMG}): B's quiet health proves nothing`);
  assert.ok(bAfter >= bHeld, `B kept taking damage (${bHeld} -> ${bAfter}) while A held the crab`);
  const [rowB, paB] = [await rowOf(b, CRAB), await poseOf(a)];
  if (rowB && paB) ctx.log(`on B's screen the crab is ${Math.round(dist(rowB, paB))} u from A`);
  for (const c of [a, b]) assert.deepEqual(c.luaErrors(), [], `${c.name}: no Lua error along the way`);
  ctx.log('PASS: the player who kept striking held the creature off the nearer player');
}
