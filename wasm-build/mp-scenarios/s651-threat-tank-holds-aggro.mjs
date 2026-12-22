// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s651: THE ONE WHO KEEPS HITTING HOLDS THE CREATURE, NOT THE ONE STANDING NEAREST (OT3-478).
//
// Vanilla's combat target choice (AiSequence::execute) takes the closest of the actor's combat
// targets, so in a party the creature always went for whoever stood nearest and a healer beside
// it could not be protected. On the sim peer an avatar that hit the actor in the last 6 s now
// counts 768 u closer, and the actor's current target 256 u closer ([simPeer] threatRule, on by
// default; NPC-vs-NPC and single player keep vanilla).
//   0. OT3-931: THE PLACED CRAB ALONE. Seyda Neen's shore spawns (levelled mudcrabs of -3,-9 and
//      around) wander up to it; every mudcrab SPAWN within 2000 u of its home is killed first
//      (A snaps beside each and strikes it while A's probe row is that spawn), and from then on
//      the crab is the placed one by its own key in A's received poses, never "the mudcrab row".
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
import { besideInCell, placedPose, spawnsNear } from './_realfight.mjs';

export const managedPeer = true;
// OT3-1077: the threat TABLE ([aggro], on by default) now picks the target, by threat, not
// threat-lite's distance bonus. B is engaged on sight in melee (first + near = 10); A's 1 hp blow
// from 400 u is worth pull + damage, so a health point is made worth 10 threat here (as s1310
// does: the crab has 15 hp) and A's first blow (5 + 1 + 10 = 16) beats B's 10 x 1.3 at range.
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n\n[aggro]\ndamage = 10.0\n';
export const timeoutMs = 12 * 60_000;
const CRAB = 'mudcrab';
const DMG = 1; // a scratch
// OT3-867: THE CRAB HAS 15 HP AND NO SEAM RAISES A PEER ACTOR'S HEALTH, so the blows are budgeted:
// one every HIT_EVERY_MS keeps A inside the peer's 6 s threat memory (threatrule.hpp
// kThreatMemorySec) with a blow to spare, and the whole run (20 s + 10 s) lands at most ~11 --
// the old one-per-1.5 s sample put up to 20 scratches on it, past its 15 hp if the turn came late.
const HIT_EVERY_MS = 3_000;
const SAMPLE_MS = 1_500;
// OT3-931: THE PLACED CRAB, NOT "A MUDCRAB". s651 on 53e84629: the probe row (the crab nearest
// the viewer, OT3-897) and hitn: (the nearest live one) were a shore spawn (net 22) 665 u from
// the placed crab's home; B stood 100 u from the spawn and the placed crab (L0x1053436, its swing
// probes on both screens) bit B all through the hold: "B kept taking damage (154 -> 153)". OT3-867's
// 80f43aa0 crab "30 u inside -2,-9" on the west edge was a spawn too (home is 1166 u from it).
const CRAB_AT = { x: -15218, y: -67712, z: 200 }; // its home (s401, s622)
const CRAB_INDEX = 341046;
const CLEAR_RADIUS = 2_000; // past a mudcrab's reach for a player standing at the scene
const tapOf = async (c) => JSON.parse(await c.eval(`JSON.stringify({ nets: JSON.parse(window.omw.state.netObjects||"{}"),
  last: (window.__omwActorTap||{}).last||{}, now: Date.now() })`));
const placedOn = async (c) => { const v = await tapOf(c); return placedPose(v.last, CRAB_INDEX, { now: v.now }); };
// A's probe row, when it is the placed crab (no net id, near home) and not a spawn or its corpse.
const placedRow = async (c) => {
  const r = await rowOf(c, CRAB);
  return r && r.net == null && Math.hypot(r.x - CRAB_AT.x, r.y - CRAB_AT.y) <= 900 ? r : null;
};

/** Kills every mudcrab spawn within CLEAR_RADIUS of the placed crab's home. A strikes only while
 *  its own probe row is that spawn (by net id), so the placed crab is never touched. */
async function clearSpawns(ctx, a) {
  const done = [];
  for (let round = 0; round < 10; round++) {
    const v = await tapOf(a);
    const left = spawnsNear(v.nets, v.last, CRAB, CRAB_AT, CLEAR_RADIUS, { now: v.now, skip: done });
    if (left.length === 0) break;
    const x = left[0];
    done.push(x.id);
    const at = besideInCell(x, 80);
    await a.cmd(`snapto:${at.x},${at.y},${at.z}`);
    const isX = async () => { const r = await rowOf(a, CRAB); return r && String(r.net) === x.id ? r : null; };
    let row = null;
    for (const until = Date.now() + 15_000; !row && Date.now() < until; await ctx.sleep(500)) row = await isX();
    if (!row) { ctx.log(`  (spawn net ${x.id} at ${Math.round(x.x)},${Math.round(x.y)}: A's probe row never became it: ${JSON.stringify(await rowOf(a, CRAB))}; left)`); continue; }
    for (let blow = 0; blow < 4 && row && !row.dead; blow++) {
      await a.cmd(`hitn:${CRAB}:100`);
      await ctx.sleep(1_500);
      row = await isX();
    }
    ctx.log(`  spawn net ${x.id} ${Math.round(x.d)} u from the placed crab's home: ${row?.dead ? 'killed' : `not killed (${JSON.stringify(row)})`}`);
  }
  const v = await tapOf(a);
  const still = spawnsNear(v.nets, v.last, CRAB, CRAB_AT, CLEAR_RADIUS, { now: v.now, skip: done });
  ctx.log(`cleared the mudcrab spawns around the placed crab (${done.length} tried${still.length ? `; ${still.length} more posed within ${CLEAR_RADIUS} u: ${still.map((s) => `net ${s.id} ${Math.round(s.d)} u`).join(', ')}` : ''})`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const [a, b] = await seydaPair(ctx, ['thr-a', 'thr-b']);
  for (const c of [a, b]) {
    await c.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(CRAB)}];return !!(r&&!r.dead);})()`,
      90_000, `${c.name} sees the ${CRAB} standing`);
  }
  // Neither may die to a mudcrab before the question is answered.
  await Promise.all([toughen(ctx, a), toughen(ctx, b)]);

  // 0. OT3-931: the placed crab alone in the scene, found by its own key.
  await clearSpawns(ctx, a);
  let placed = null; // the relay streams the cell and its neighbours: A needs no walk to it
  for (const until = Date.now() + 60_000; !placed && Date.now() < until; await ctx.sleep(1_000)) placed = await placedOn(a);
  assert.ok(placed, `A receives no pose for the placed ${CRAB} (Morrowind.esm ${CRAB_INDEX}) near its home ${CRAB_AT.x},${CRAB_AT.y}`);

  // 1. B beside the crab, A on the far side of it -- both in the crab's own cell (OT3-867: the
  // shore crab wanders to within a few units of the -2/-3 line, and A stood 400 u west of it in
  // -3,-9, where A's probe, which lists A's own cell only, never showed it: an empty sample and
  // a crab "dead" that the peer had at hp 3).
  const crab = placed;
  const side = flankInCell(crab, 100, 400);
  assert.ok(side, `no stand points 100 u / 400 u either side of the crab at ${Math.round(crab.x)},${Math.round(crab.y)} inside its cell`);
  await b.cmd(`snapto:${Math.round(side.near.x)},${Math.round(side.near.y)},${Math.round(crab.z + 8)}`);
  await a.cmd(`snapto:${Math.round(side.far.x)},${Math.round(side.far.y)},${Math.round(crab.z + 8)}`);
  await ctx.sleep(6_000); // the crab notices B (nearest, Fight 83) and turns on B
  const bStart = await barsOf(b);
  ctx.log(`set up: crab at ${Math.round(crab.x)},${Math.round(crab.y)}; B's health ${JSON.stringify(bStart)}`);

  // 2. A keeps hitting it from 400 u (a blow every 3 s), sampled every 1.5 s.
  const samples = [];
  const skipped = { absent: 0, dead: 0, noPose: 0 }; // absent: no fresh pose of THE placed crab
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
    const [row, pa, pb] = [await placedOn(a), await poseOf(a), await poseOf(b)];
    if (!row) { skipped.absent++; continue; }
    if ((await placedRow(a))?.dead) { skipped.dead++; continue; }
    if (!pa || !pb) { skipped.noPose++; continue; }
    const s = { toA: Math.round(dist(row, pa)), toB: Math.round(dist(row, pb)), bHp: (await barsOf(b))?.c };
    samples.push(s);
    if (s.toA < s.toB) { won = true; break; }
  }
  ctx.log(`crab distance to A / B while A hits: ${samples.map((s) => `${s.toA}/${s.toB}`).join(' ')} (${hits} blows; skipped ${JSON.stringify(skipped)})`);
  const crabNow = await placedOn(a);
  // Absent is not dead: say which, with the cell A stands in (the probe lists A's cell only).
  assert.ok(crabNow, `A receives no pose of the placed crab any more (A in cell "${await a.eval('window.omw.state.cell||""')}", A at ${JSON.stringify(await poseOf(a))})`);
  const rowNow = await placedRow(a);
  assert.ok(!rowNow?.dead, `the crab died before the question was answered (hp ${rowNow?.hp}; DMG too high?)`);
  assert.ok(won, `the crab stayed on B, the nearer player, while A hit it every 3 s (threat rule off or not reached: ${JSON.stringify(samples.slice(-3))})`);

  // 3. While A keeps the crab, B is left alone: B's health does not fall over 10 s.
  const bHeld = (await barsOf(b))?.c;
  for (const stop = Date.now() + 10_000; Date.now() < stop;) {
    await strike();
    await ctx.sleep(SAMPLE_MS);
  }
  const bAfter = (await barsOf(b))?.c;
  const crabEnd = (await placedOn(a)) && ((await placedRow(a)) ?? { hp: '?' });
  ctx.log(`B's health while A holds the crab: ${bHeld} -> ${bAfter} (${hits} blows in all; crab ${crabEnd ? `hp ${crabEnd.hp}${crabEnd.dead ? ', dead' : ''}` : 'not on A\'s probe'})`);
  // A dead crab hurts nobody, so step 3 means something only while it lives.
  assert.ok(crabEnd && !crabEnd.dead, `the crab did not live through the hold (${hits} blows of ${DMG}): B's quiet health proves nothing`);
  assert.ok(bAfter >= bHeld, `B kept taking damage (${bHeld} -> ${bAfter}) while A held the crab`);
  const [rowB, paB] = [await placedOn(b), await poseOf(a)];
  if (rowB && paB) ctx.log(`on B's screen the crab is ${Math.round(dist(rowB, paB))} u from A`);
  for (const c of [a, b]) assert.deepEqual(c.luaErrors(), [], `${c.name}: no Lua error along the way`);
  ctx.log('PASS: the player who kept striking held the creature off the nearer player');
}
