// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2017 (OT3-2166, OT3-1063 finding 882): AN ENEMY THE WORLD BROUGHT BACK IS THERE FOR A PLAYER WHO RESTED.
// A cell load deletes a corpse 72 hours old by the engine's own clock, and a rest moves that clock for the
// rester alone (OT3-1096). When the shared world stood the actor up again, the rester's engine revived the
// deleted reference: it fought them and was drawn nowhere until the page was reloaded.
//
// s1567's cave and pacing (busy delay one game hour, two characters, killerHoldHours 0):
//   1. A and B walk into Addamasartus; A kills Melar Baram in the back room; dead on both screens.
//   2. Both walk out. A rests four days outside (rest:24 four times, the clock-only personal rest): A's
//      own clock is past the 72 hours at which the engine clears a corpse, B's and the world's are not.
//   3. Past the busy delay B walks in: she stands (world.revive_forgotten).
//   4. A walks in: A's engine clears her corpse as it loads the cave, and A MUST STILL SEE HER STANDING.
// ASSUMPTIONS ONLY A RUN CAN CONFIRM (written without a harness run):
//   - as s595/s1567 (door:enter both ways, the peer anchors the cave, her death is busy-paced);
//   - A's engine keeps the cave's cell in memory across the walk out, so the corpse it clears is the one it
//     saw die ("the engine had cleared the body" in A's log says so; without that line the pass proves only
//     that she is visible, not the fix).
// RETAIL DATA + the managed sim peer + an engine baked with this ticket's luabindings.cpp and actors.lua.
import assert from 'node:assert/strict';
import { METRICS_RULES, RETAIL, STEP, deadOrGoneExpr, hitUntil, seydaPair, srvEvents, standingExpr } from './_phase.mjs';
import { cellOf, heldByPeer, raisePool, snapTo, throughDoor, withEvidence } from './_dayone.mjs';

export const serverRules = METRICS_RULES + '\n[rules]\nrespawnCellKey = ""\n\n[respawn]\nbusyHours = 1\nbusyVisitors = 2\nkillerHoldHours = 0\n';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

const CAVE = 'Addamasartus';
const CAVE_MOUTH = { x: -6735, y: -67063, z: 400 }; // exterior -1,-9 (s400, s595)
const DOOR_GUARD = 'tanisie verethi'; // stands by the door; killed first so nobody fights while waiting
const VICTIM = 'melar baram'; // back room, Fight 90, not persistent, no quest item (s595, OT3-770)
const BACK_ROOM = { x: -1560, y: 3700, z: -500 };
const BUSY_DELAY_MS = 120_000; // one game hour at [time] scale 30
const sees = (rec) => `!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}]`;
const REST_DAYS = 4; // 96 h: past the 72 h (fCorpseClearDelay) of the engine's corpse clearing

async function intoCave(ctx, c) {
  await throughDoor(ctx, c, /^addamasartus$/i, CAVE);
  await heldByPeer(c, CAVE);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await seydaPair(ctx, ['rst-a', 'rst-b']);
  const pair = [a, b];

  // --- 1. both into the cave (busy); A kills Melar Baram.
  const entry = new Map();
  for (const c of pair) {
    await raisePool(c);
    await snapTo(ctx, c, CAVE_MOUTH, { cell: '-1,-9', what: 'the mouth of Addamasartus' });
    await intoCave(ctx, c);
    entry.set(c, JSON.parse(await c.eval('window.omw.state.pose||"null"')));
    await c.waitFor(sees(VICTIM), 120_000, `${c.name} sees "${VICTIM}" in the cave`);
  }
  await hitUntil(ctx, a, DOOR_GUARD, deadOrGoneExpr(DOOR_GUARD), { budgetMs: 120_000 });
  for (const [i, c] of pair.entries()) await snapTo(ctx, c, { x: BACK_ROOM.x + i * 90, y: BACK_ROOM.y, z: BACK_ROOM.z }, { what: 'the back room', within: 500 });
  const revives0 = srvEvents(ctx, 'world.revive_forgotten').length;
  const blows = await hitUntil(ctx, a, VICTIM, deadOrGoneExpr(VICTIM), { budgetMs: 120_000 });
  const killedAt = Date.now();
  assert.ok(blows >= 0, `"${VICTIM}" did not die from A's blows in 120 s`);
  for (const c of pair) await c.waitFor(deadOrGoneExpr(VICTIM), STEP, `"${VICTIM}" is dead on ${c.name}'s screen`);
  await ctx.sleep(4_000); // the death animation ends: only then does a cell load clear a corpse

  // --- 2. both out; A rests four days.
  for (const c of pair) {
    const at = entry.get(c);
    if (at) await snapTo(ctx, c, at, { what: 'the cave entrance', within: 300 });
    await throughDoor(ctx, c, /^-1,-9$/, 'the cave mouth outside (-1,-9)');
  }
  for (let d = 1; d <= REST_DAYS; d++) {
    const reqs = Number(await a.eval('Number(window.omw.state.timeRequests||0)'));
    await a.cmd('rest:24');
    await a.waitFor(`Number(window.omw.state.timeRequests||0) > ${reqs}`, STEP, `A's rest of day ${d} reached the server`);
    await ctx.sleep(1_500);
  }

  // --- 3. past the busy delay B finds her standing.
  const wait = killedAt + BUSY_DELAY_MS + 20_000 - Date.now();
  ctx.log(`both outside; waiting ${Math.max(0, Math.round(wait / 1000))} s for the busy delay (one game hour)`);
  if (wait > 0) await ctx.sleep(wait);
  await intoCave(ctx, b);
  await withEvidence(ctx, pair, /world\.revive_forgotten|world\.kill|actor\.dropped/, async () => {
    await b.waitFor(standingExpr(VICTIM), 120_000, `B finds "${VICTIM}" standing again after the busy delay`);
    assert.ok(srvEvents(ctx, 'world.revive_forgotten').length > revives0, 'the server never asked the holder to stand her up (world.revive_forgotten)');
  });

  // --- 4. the player who rested sees her too.
  const cleared0 = a.logMatches(/the engine had cleared the body/).length;
  await intoCave(ctx, a);
  assert.equal((await cellOf(a)).toLowerCase(), (await cellOf(b)).toLowerCase(), 'the two are not in the same interior');
  await withEvidence(ctx, pair, /had cleared the body|stood up|world\.revive_forgotten/, async () => {
    await a.waitFor(standingExpr(VICTIM), 90_000, `finding 882: A, who rested ${REST_DAYS} days, does not see "${VICTIM}" standing again (an invisible attacker)`);
  });
  const cleared = a.logMatches(/the engine had cleared the body/).length - cleared0;
  if (!cleared) { // 2e333f58, 2026-12-22: she stood there for A, and nothing in the run said why her corpse was not cleared
    ctx.log('A\'s own lines on her, on revives and on its clock:');
    for (const l of a.logMatches(/melar baram|revive|death forgotten|world clock|forgotten by the record/i).slice(-40)) ctx.log('  ' + String(l).slice(0, 220));
  }
  assert.ok(cleared > 0, `A sees "${VICTIM}", but A's engine never cleared her corpse: this run did not reach finding 882`);

  const errs = pair.flatMap((c) => c.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: an enemy the world brought back stood there for a player whose own clock had cleared her corpse');
}
