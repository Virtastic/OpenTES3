// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s217: AN EMPTIED EXTERIOR GOES IDLE AND COMES BACK WHOLE (OT3-288, server.ts simPeerPass "IDLE
// ANCHORS"). After anchorRingIdleSec without a player an exterior anchor is sent to the peer
// flagged idle: the peer keeps that one cell and unloads the 3x3 around it, and the server drops
// the ring cells from what it holds. A player who comes back must find the ring re-claimed and
// re-sent, with the state the world had: here, a door A locked beside the Seyda Neen spawn.
//
// THE SWITCH: [simPeer] anchorRingIdleSec = 15 (default 120) so the idle state is reached inside
// a scenario; anchorIdleSec = 240 keeps the anchor itself held (idle, not dropped) meanwhile.
// The server's OWN peer (managedPeer): the anchor lifecycle is the server's.
//   1. A in Seyda Neen locks the nearest door (door:lock:40: ObjectLock to the server).
//   2. A goes four cells north (-2,-5: outside -2,-9's 3x3) for 15 s + 20 s margin.
//   3. A comes back: Seyda Neen has a holder again within 60 s, A puppets its actors, and the door
//      reads locked on A's screen;
//   4. B, joining only now (a cell state built from the server's doc and the re-sent ring), sees
//      the same door locked.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SEYDA, STEP } from './_phase.mjs';

export const managedPeer = true;
const RING_IDLE_S = 15;
export const serverRules = `\n[simPeer]\nanchorRingIdleSec = ${RING_IDLE_S}\nanchorIdleSec = 240\n`;
const FAR = '-12288,-36864,1200'; // the middle of exterior -2,-5
const cellKeyOf = async (c) => {
  const census = JSON.parse(await c.eval('window.omw.state.actorCensus||"[]"'));
  const me = census.find((e) => e.startsWith('player@'));
  return me ? me.slice('player@'.length) : '';
};

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('ring-a', '', BOOT);
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A puppets Seyda Neen');
  const home = JSON.parse(await a.eval('window.omw.state.pose||"{}"'));
  assert.ok(Number.isFinite(home.x), 'no pose mirror');

  // --- 1. lock the nearest door.
  await a.waitFor('window.omw.state.doorLocked === "false" || window.omw.state.doorLocked === "true"', STEP, 'A has a nearest door');
  await a.cmd('door:lock:40');
  await a.waitFor('window.omw.state.doorLocked === "true"', STEP, 'the door is locked on A');
  await ctx.sleep(3_000); // the ObjectLock reaches the server's doc

  // --- 2. away past anchorRingIdleSec.
  await a.cmd(`snapto:${FAR}`);
  for (const until = Date.now() + STEP; Date.now() < until && (await cellKeyOf(a)) !== '-2,-5';) await ctx.sleep(500);
  ctx.log(`A is in ${await cellKeyOf(a)}; waiting ${RING_IDLE_S + 20} s for Seyda Neen to go idle`);
  await ctx.sleep((RING_IDLE_S + 20) * 1000);

  // --- 3. back.
  await a.cmd(`snapto:${Math.round(home.x)},${Math.round(home.y)},${Math.round(home.z)}`);
  for (const until = Date.now() + STEP; Date.now() < until && (await cellKeyOf(a)) !== SEYDA;) await ctx.sleep(500);
  assert.equal(await cellKeyOf(a), SEYDA, 'A did not get back to Seyda Neen');
  await a.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 60_000, 'Seyda Neen has a holder again (the ring re-claimed)');
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 60_000, 'A puppets Seyda Neen again');
  await ctx.sleep(3_000);
  assert.equal(await a.eval('window.omw.state.doorLocked'), 'true', 'the door A locked reads unlocked after the ring went idle and came back');

  // --- 4. a newcomer gets the same world.
  const b = await ctx.launchClient('ring-b', '', BOOT);
  await b.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'B puppets Seyda Neen');
  await b.cmd(`snapto:${Math.round(home.x)},${Math.round(home.y)},${Math.round(home.z)}`);
  await ctx.sleep(3_000);
  await b.waitFor('window.omw.state.doorLocked === "true"', STEP, 'B, joining after the idle round trip, sees the door locked');
  ctx.log('PASS: an exterior that went idle comes back with its ring re-claimed and its door state intact');
}
