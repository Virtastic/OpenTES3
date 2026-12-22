// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s51 (M5): shared NPC combat. Both players attack the SAME actor -- the mudcrab since OT3-270,
// whose death is still shared (a peaceful townsperson's fight is private now: s207) — one of them holds the
// cell's authority (applies damage locally), the other is a non-holder whose hit must be
// forwarded to the holder. The NPC dies exactly ONCE on both clients and the shared kill
// tally increments exactly once (M4 ActorDeath dedup by (ref, deathNo)).
//
// RETAIL DATA REQUIRED (the clean Example Suite places no NPCs) — skips without it.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bodyDeadExpr, pinForBoth } from './_realfight.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const STEP_TIMEOUT = 25_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };

const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));

export default async function run(ctx) {
  // A SIMULATING peer holds the cell. Both browsers are therefore NON-holders, which is the
  // real shape of shared NPC combat: nobody fighting an NPC owns it.
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required for shared NPCs)');
    return;
  }
  // Start the peer FIRST: it boots a whole retail game before it can take a cell (~2.5 min on a
  // GPU-less box), so it needs to overlap the browsers rather than follow them.
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) {
    ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset). '
      + 'Run under wasm-build/Dockerfile.harness-peer.');
    return;
  }
  const [a, b] = await Promise.all([
    ctx.launchClient('bot-a', '', BOOT),
    ctx.launchClient('bot-b', '', BOOT),
  ]);
  const clients = [a, b];
  for (const c of [a, b]) {
    await c.waitFor('Number(window.omw.state.actorCount||0) > 0', STEP_TIMEOUT, `${c.name} sees actors`);
  }

  // AUTHORITY IS THE PEER'S. This scenario used to elect one of the two CLIENTS as holder and
  // assert the other's hit was forwarded to it. `canSimulate` is `p.system === true` now, so
  // neither client holds anything and BOTH hits have to travel — which is a better test of the
  // same thing, and the shape real play has.
  let ownerSeen = 'none';
  const authDeadline = Date.now() + Number(process.env.S51_PEER_TIMEOUT ?? 300_000);
  while (Date.now() < authDeadline) {
    ownerSeen = await a.eval('window.omw.state.authorityHolder');
    if (ownerSeen && ownerSeen !== 'none') break;
    await ctx.sleep(500);
  }
  assert.notEqual(ownerSeen, 'none', 'the simulating peer never took the cell');
  assert.equal(await a.eval('window.omw.state.isHolder'), 'false', 'client A must not hold');
  assert.equal(await b.eval('window.omw.state.isHolder'), 'false', 'client B must not hold');
  ctx.log(`cell owner=${ownerSeen}; neither client holds it`);

  for (const c of clients) {
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', STEP_TIMEOUT,
      `${c.name} puppeted the cell actors`);
  }


  // THE MUDCRAB, not any actor (OT3-270). A peaceful unique townsperson (Fight < 80, a content ref
  // without the Respawn flag) now FORKS on a player's first blow: the attacker fights a private
  // copy and the other player keeps seeing the original standing, so "both hit it, it dies once
  // for both" is no longer true of them (s207 asserts that private fight). Seyda Neen's mudcrab
  // is hostile by default (Fight 83): it fights in the SHARED world and dies for everyone (an
  // open-world mob, back after 72 game hours), which is exactly the shared-combat path this
  // scenario guards: two non-holders' hits routed to the peer, one death, one tally each.
  // ONE BODY, PINNED (OT3-1005, s59's twin): the pick wanted the 'mudcrab' row n 1 on both, and
  // the peer names shore-spawn mudcrabs in -2,-9 beside the placed one (s59 on 0ed264dd: world.spawn
  // net 1 five seconds before its pick, which failed). The mark is the body both probes show
  // (pinForBoth, the same tap key; both players beside it when B's row is another), hitn: strikes
  // the nearest living one of the record to each hitter (global.lua mpTestHit) -- that body -- and
  // the dead checks read that body only (bodyDeadExpr).
  const victim = 'mudcrab';
  const mark = await pinForBoth(ctx, a, b, victim, { timeoutMs: 120_000, moveAfterMs: 15_000 });
  ctx.log(`both clients attacking "${victim}" ${mark.key}`);

  // BOTH clients are non-holders, so every one of these hits must be intercepted locally,
  // forwarded, routed by the server to the peer, and applied there. Nothing a browser does
  // to this NPC counts unless that whole chain works — which is precisely the path that was
  // reported broken as "hits are not registering".
  const deadExpr = bodyDeadExpr(victim, mark.key); // that body's own row, dead (OT3-1005)
  // OT3-1473: BOTH MUST FIGHT IT. A's first 40-point blow one-shots the mudcrab (peer: hp 15), so
  // B never swung and was a bystander -- and since OT3-1452 a bystander's own tally does not count
  // the death (s1340: a witness is not credited with a kill they took no part in), so 'kill tally =
  // 1 on client B' could never hold (91d737a5 x2). Each player first lands a 1-point blow (B first),
  // so both are fighters (combat.ts actorHit -> killeffects noteFight, the peer's hitters) before
  // the killing blows below.
  await b.cmd('hitn:' + victim + ':1');
  await ctx.sleep(600);
  await a.cmd('hitn:' + victim + ':1');
  await ctx.sleep(600);
  const swingDeadline = Date.now() + 90_000;
  let died = false;
  while (Date.now() < swingDeadline && !died) {
    // c.cmd, not a raw slot write: the slot holds ONE command and drains about once per frame,
    // so swinging on a 600 ms timer overwrote most of these before the engine saw them. The NPC
    // then never died and this scenario reported the "my attacks do nothing" bug it exists to
    // catch -- from the harness, not the product. It passed solo and failed in-suite for exactly
    // that reason.
    await a.cmd('hitn:' + victim + ':40');
    await ctx.sleep(600);
    await b.cmd('hitn:' + victim + ':40');
    await ctx.sleep(600);
    died = (await a.eval(deadExpr)) === true || (await b.eval(deadExpr)) === true;
  }
  assert.ok(died,
    'the NPC never died: hits from non-holders are not reaching the cell owner, which is the '
    + '"my attacks do nothing" failure');
  ctx.log('ok: the NPC died from hits routed through the cell owner');

  // The death is authored by the peer and must reach BOTH players, not just whoever swung last.
  // 60 s, and say whether A is even running if it misses (#116: B saw the death, A did not in
  // 25 s; the 478 freezes look exactly like this from the outside).
  const framesA = Number(await a.eval('window.omw.state.actorBatchesIn||0'));
  await a.waitFor(deadExpr, 60_000, 'NPC dead on client A').catch(async (e) => {
    ctx.log(`  A actorBatchesIn ${framesA} -> ${await a.eval('window.omw.state.actorBatchesIn')} over the wait; probe=${JSON.stringify((await probeOf(a))[victim])}`);
    throw e;
  });
  await b.waitFor(deadExpr, STEP_TIMEOUT, 'NPC dead on client B');

  // Exactly ONE kill counted on both clients (server dedups by (ref, deathNo)) — two players
  // hitting the same NPC must not score it twice.
  const tally = `window.omw.state.killCountOf === ${JSON.stringify(victim + '=1')}`;
  await a.waitFor(tally, STEP_TIMEOUT, 'kill tally = 1 on client A');
  await b.waitFor(tally, STEP_TIMEOUT, 'kill tally = 1 on client B');
  ctx.log('ok: NPC died once for both players, shared kill count = 1');
}
