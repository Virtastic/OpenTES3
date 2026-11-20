// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s117: A COMPANION COMES INDOORS WITH YOU, AND YOUR FRIEND FINDS YOU BOTH THERE. The engine
// carries a follower through a load door only when it follows a PLAYER; on the peer the target
// is an avatar, so global.lua's MP_PlayerCellChange moves followers along with the avatar.
// Then the friend walks through the same door: the interior is simulated by the peer for
// the players in it, and the companion must be standing there on the friend's screen too.
// The whole "let's go into the shop together" beat -- one of the commonest things two people
// do -- in one scenario.
import assert from 'node:assert/strict';
import { goToCompanion } from './_companion.mjs';
import { PEACEFUL, pickShared, srvEvents } from './_phase.mjs';

// THE SERVER'S OWN PEER: only the production lifecycle anchors an INTERIOR (s118). With a
// hand-started peer the tradehouse had no holder and door:enter teleported by hook
// (backlog 243) -- nothing here proved the room was simulated.
export const managedPeer = true;
const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('bot-a', '', BOOT), ctx.launchClient('bot-b', '', BOOT)]);
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors`);

  // OT3-873 (as s114, OT3-866): THE COMPANION MUST NOT BE A QUEST NPC. The recruit happens out
  // here in Seyda Neen, before the door, and a phase-relevant NPC (fargoth, vodunius nuccius) is
  // not claimed: the recruit forks a copy into A's phase (s722, worldstate followClaim ->
  // escort.ts), so B -- in the shared phase -- would rightly never find it indoors. The old
  // open pick (any living non-guard, non-wildlife NPC) could draw one; the pick is now the
  // quest-free townsfolk s114/s561/s622 use, and the server's verdict on the claim is checked.
  const rec = await pickShared(ctx, [a, b], PEACEFUL);
  const start = (await probeOf(a))[rec];
  assert.ok(start, `need "${rec}" on A's probe`);

  // Recruit beside them, in a conversation (s114: #363 admits the claim only under the lock).
  await a.cmd(`snapto:${Math.round(start.x + 80)},${Math.round(start.y)},${Math.round(start.z + 8)}`);
  await ctx.sleep(4_000);
  // The NPC has to be an active actor here first (s114, #130), and the lock is the whole
  // point (#363): wait for the server's grant rather than a guessed 1.5 s; ask again if the
  // engine says the NPC is not there yet.
  await a.waitFor(`Object.prototype.hasOwnProperty.call(JSON.parse(window.omw.state.actorProbe||"{}"), ${JSON.stringify(rec)})`, 60_000, `"${rec}" is an active actor on A's client`);
  for (let attempt = 1; ; attempt++) {
    await a.cmd(`dlg:${rec}`);
    const granted = await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 15_000, `the dialogue lock on "${rec}" was granted`).then(() => true).catch(() => false);
    if (granted) break;
    const mirror = await a.eval('window.omw.state.dialogueLock');
    if (attempt >= 3) throw new Error(`the dialogue lock on "${rec}" was never granted (mirror: ${mirror})`);
    ctx.log(`  no lock yet (mirror: ${mirror}); asking again`);
    await ctx.sleep(3_000);
  }
  await ctx.sleep(500);
  const claimsAt = srvEvents(ctx, 'actor.follow_claim').length;
  await a.cmd(`follow:${rec}`);
  await a.cmd('dlg:release');
  await ctx.sleep(3_000);
  ctx.log(`A recruited "${rec}" (claim=${await a.eval('window.omw.state.followClaim')})`);
  // OT3-873: a SHARED claim, or nothing below tests the relay (by:"fork" = a per-phase copy B never sees).
  let claim = null;
  for (const until = Date.now() + 20_000; !claim && Date.now() < until;) {
    claim = srvEvents(ctx, 'actor.follow_claim').slice(claimsAt).find((e) => e.follow !== null && e.follow !== undefined) ?? null;
    if (!claim) await ctx.sleep(500);
  }
  assert.ok(claim, `the server logged no actor.follow_claim for A's recruit of "${rec}" (the claim never arrived)`);
  ctx.log(`server took the claim: ${JSON.stringify(claim)}`);
  assert.ok(claim.by !== 'fork', `"${rec}" forked for A (phase-relevant): B sees the original by design, so this run cannot test the companion indoors -- pick a quest-free NPC`);
  // The pre-dialogue probe was stale on a slow client (s114, #113: the peer had the NPC 1081 u
  // from the avatar, outside AiFollow's activation and global.lua's FOLLOW_RANGE at the door).
  // Now that the claim holds the NPC still, go and stand beside them for real. B follows
  // A's door from the same spot, so it is the door nearest THIS position that both take.
  const beside = await goToCompanion(ctx, a, rec, start);

  // Through the nearest load door.
  const outside = await cellOf(a);
  await a.cmd('door:enter');
  await ctx.sleep(1_000);
  ctx.log(`A door:enter -> ${await a.eval('window.omw.state.doorEnter')} (cell before: ${outside})`);
  await a.waitFor(`String(window.omw.state.cell||"") !== ${JSON.stringify(outside)}`, STEP, 'A changed cell through the door');
  const inside = await cellOf(a);
  ctx.log(`A went ${outside} -> ${inside} via ${await a.eval('window.omw.state.doorEnter')}`);
  // The room is SIMULATED: the peer holds it and A does not (s118's idiom). Without this a
  // companion "inside" is A's own unsimulated copy.
  await a.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 120_000, 'the interior has a holder');
  await a.waitFor('window.omw.state.isHolder === "false"', STEP, 'A does not hold it (the peer does)');
  ctx.log(`the interior is held by ${await a.eval('window.omw.state.authorityHolder')}`);
  await a.waitFor(`Object.prototype.hasOwnProperty.call(JSON.parse(window.omw.state.actorProbe||"{}"), ${JSON.stringify(rec)})`, 60_000,
    `A's companion "${rec}" is in the interior with A`);

  // The friend follows through the same door and finds them both.
  await b.cmd(`snapto:${Math.round(beside.x + 80)},${Math.round(beside.y)},${Math.round(beside.z + 8)}`);
  await ctx.sleep(2_000);
  await b.cmd('door:enter');
  await b.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(inside)}`, STEP, 'B entered the same interior');
  await b.waitFor(`Object.prototype.hasOwnProperty.call(JSON.parse(window.omw.state.actorProbe||"{}"), ${JSON.stringify(rec)})`, 60_000,
    `B sees the companion "${rec}" inside`);
  const qa = await probeOf(a), qb = await probeOf(b);
  const d = Math.hypot(qa[rec].x - qb[rec].x, qa[rec].y - qb[rec].y);
  ctx.log(`companion inside on both screens; positions differ by ${Math.round(d)} units`);
  assert.ok(d < 400, 'the companion stands somewhere else on B');
  ctx.log(`ok: "${rec}" came indoors with A, and B found them both there`);
}
