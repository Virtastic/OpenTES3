// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2116: WHO THE WORLD BRINGS BACK STANDS AT ITS OWN PLACE (OT3-1063 finding 529, OT3-2419).
//
// s1567's cave and pacing (Addamasartus, one game hour, two characters). Tanisie Verethi stands by the door. A
// draws her to the back room, 1,900 units away, and kills her there. Both leave and wait past the delay. When B
// comes in she must stand within NEAR_U of the spot the content files give her, not in the back room.
// RETAIL DATA + the managed sim peer with the fix + TEST_HOOKS. Unrun at commit time.
// ASSUMPTIONS ONLY A RUN CAN CONFIRM: she follows A to the back room (else the run says so and stops: a kill
// at her own spot proves nothing), and s1567's.
import assert from 'node:assert/strict';
import { METRICS_RULES, RETAIL, STEP, deadOrGoneExpr, hitUntil, seydaPair, srvEvents, standingExpr } from './_phase.mjs';
import { heldByPeer, raisePool, snapTo, throughDoor, withEvidence } from './_dayone.mjs';

export const serverRules = METRICS_RULES + '\n[rules]\nrespawnCellKey = ""\n\n[respawn]\nbusyHours = 1\nbusyVisitors = 2\nkillerHoldHours = 0\n';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

const CAVE = 'Addamasartus';
const CAVE_MOUTH = { x: -6735, y: -67063, z: 400 };
const VICTIM = 'tanisie verethi';
export const HOME = { x: 896, y: 1774, z: 177 }; // Morrowind.esm
const BACK_ROOM = { x: -1560, y: 3700, z: -500 };
const BUSY_DELAY_MS = 120_000;
export const DRAWN_U = 600, NEAR_U = 300;
const spotOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'))[VICTIM];
const fromHome = (p) => (p ? Math.hypot(p.x - HOME.x, p.y - HOME.y, p.z - HOME.z) : NaN);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await seydaPair(ctx, ['home-a', 'home-b']);
  const pair = [a, b];
  const entry = new Map();
  for (const c of pair) {
    await raisePool(c);
    await snapTo(ctx, c, CAVE_MOUTH, { cell: '-1,-9', what: 'the mouth of Addamasartus' });
    await throughDoor(ctx, c, /^addamasartus$/i, CAVE);
    await heldByPeer(c, CAVE);
    entry.set(c, JSON.parse(await c.eval('window.omw.state.pose||"null"')));
  }
  await a.waitFor(standingExpr(VICTIM), 120_000, `A sees "${VICTIM}" in the cave`);

  // --- 1. A strikes her once, runs to the back room, and kills her when she has come.
  await a.cmd(`hitn:${VICTIM}:1`);
  await ctx.sleep(1_500);
  await snapTo(ctx, a, BACK_ROOM, { what: 'the back room', within: 500 });
  let drawn = 0;
  for (const until = Date.now() + 120_000; drawn < DRAWN_U && Date.now() < until; await ctx.sleep(1_000)) drawn = fromHome(await spotOf(a)) || 0;
  assert.ok(drawn >= DRAWN_U, `"${VICTIM}" did not follow A (${Math.round(drawn)} u from her spot): this run proves nothing`);
  await hitUntil(ctx, a, VICTIM, deadOrGoneExpr(VICTIM), { budgetMs: 120_000 });
  const killedAt = Date.now();
  await a.waitFor(deadOrGoneExpr(VICTIM), STEP, `"${VICTIM}" is dead on A's screen`);
  ctx.log(`"${VICTIM}" fell ${Math.round(fromHome(await spotOf(a)))} u from her own spot`);

  // --- 2. both out, past the delay, B in again.
  for (const c of pair) {
    const at = entry.get(c);
    if (at) await snapTo(ctx, c, at, { what: 'the cave entrance', within: 300 });
    await throughDoor(ctx, c, /^-1,-9$/, 'the cave mouth outside (-1,-9)');
  }
  const wait = killedAt + BUSY_DELAY_MS + 20_000 - Date.now();
  if (wait > 0) await ctx.sleep(wait);
  await throughDoor(ctx, b, /^addamasartus$/i, CAVE);
  await heldByPeer(b, CAVE);
  await withEvidence(ctx, pair, /world\.revive_forgotten|comes back at its own place/, async () => {
    await b.waitFor(standingExpr(VICTIM), 120_000, `B finds "${VICTIM}" standing again`);
    assert.ok(srvEvents(ctx, 'world.revive_forgotten').length > 0, 'the server never asked the holder to stand her up');
    // At once: she would see B at the door and leave her spot, but never from the back room within 2 s.
    await ctx.sleep(1_000);
    const off = fromHome(await spotOf(b));
    assert.ok(off < NEAR_U, `finding 529: "${VICTIM}" came back ${Math.round(off)} u from her own spot`);
  });
  ctx.log('PASS: she stands at her own spot again');
}
