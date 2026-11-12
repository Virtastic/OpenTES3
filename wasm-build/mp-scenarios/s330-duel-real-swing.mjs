// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s330: ONE PvP RULE FOR WEAPONS. The peer resolves a player's sword blow on another player
// natively, and used to check only rules.pvp: with pvp on anyone could cut anyone, and a duel
// was never what let a blow through. The server now pushes the pvp plugin's own answer per pair
// (PvpPairs) and the peer refuses the rest. Every other PvP scenario (s116 spells, the downed
// helpers' hitp:) goes through the server hit path; this one swings a REAL sword:
//   1. pvp = false (duels = true), no duel: A swings at B for real; B's health never moves.
//   2. A and B duel: A swings until B's health drops on the peer's report.
import assert from 'node:assert/strict';
import { focus, swingUntil, armMelee, poseOf } from './_realfight.mjs';
import { twoPlayers, duel, bars } from './_downed.mjs';

export const serverRules = `
[content]
enforce = "off"
[rules]
pvp = false
duels = true
`;
export const managedPeer = true;
export const bootTimeoutMs = 420_000;

export default async function run(ctx) {
  const { a, b, idB } = await twoPlayers(ctx, 's330a', 's330b');
  await b.cmd('setskill:longblade:5'); // B does not need to fight back; keep B still
  await armMelee(a);
  // The PvpPairs table goes out every 2 s; let one pass land after the bodies exist.
  await ctx.sleep(5_000);
  const target = async () => {
    const p = await poseOf(b);
    const hp = await bars(b);
    return p && hp ? { ...p, hp: hp.c } : null;
  };
  const start = await bars(b);
  assert.ok(start && start.c > 0, `B has no bars: ${JSON.stringify(start)}`);
  ctx.log(`B starts at ${start.c}/${start.b} (player #${idB})`);
  await focus(a);

  // 1. No consent: real swings, nothing lands.
  const hurt = async () => { const now = await bars(b); return now !== null && now.c < start.c; };
  const free = await swingUntil(ctx, a, target, hurt, { reach: 110, budgetMs: 60_000, maxSwings: 8 });
  ctx.log(`no duel: ${free.swings} swing(s), B at ${(await bars(b))?.c}`);
  assert.ok(free.swings >= 4, `A swung only ${free.swings} time(s) at B: the no-consent half proved nothing`);
  assert.equal(free.done, false, 'a real sword blow landed on B with no duel: the peer ignored PvP consent');

  // 2. The duel: the same swings now land.
  await duel(ctx, { a, b });
  await ctx.sleep(3_000); // the server pushes PvpPairs at once; give the peer a beat
  const before = (await bars(b)).c;
  const landed = async () => { const now = await bars(b); return now !== null && now.c < before; };
  const fight = await swingUntil(ctx, a, target, landed, { reach: 110, budgetMs: 120_000 });
  ctx.log(`duel: ${fight.swings} swing(s), B ${before} -> ${(await bars(b))?.c}`);
  assert.ok(fight.done, `in an accepted duel ${fight.swings} real swing(s) never hurt B: the peer refused a consented blow`);
  ctx.log('PASS: a real sword blow lands on another player only inside a duel');
}
