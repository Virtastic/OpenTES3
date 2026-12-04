// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1567 (OT3-1629, OT3-1063 finding 158): A CORPSE DISPOSED OF COMES BACK WHEN THE WORLD RESPAWNS IT.
// The loot window's "Dispose of Corpse" deleted the client's copy of a content actor for the rest
// of the session (Lua lists no deleted object). When the shared world forgot the death (the OT3-641
// paced respawn, the OT3-634 revive) the peer stood the actor up and it walked and fought, while the
// disposer saw nothing: an invisible attacker. Now an MP client disables and marks the corpse
// (no enable note to the server), and actors.lua shows it again and stands it up once a cell record
// composed after the disposal no longer lists the death.
//
// s595's cave and pacing (busy delay one game hour, two characters, killerHoldHours 0):
//   1. A and B walk into Addamasartus; A kills Melar Baram (an ordinary, non-persistent hostile,
//      no quest item: her death is paced) in the back room; dead on both screens.
//   2. A opens her loot window (activate:, the engine's own activation) and presses Dispose of Corpse
//      (dispose:, the button's own handler, TEST_HOOKS): she is gone from A's screen, and B still
//      sees her corpse (the disposal is A's alone: no enable note reached the server).
//   3. Both walk out and wait past the busy delay, staying in the session (A's engine keeps the
//      cave's cell, the disposal with it). B walks in: she stands (world.revive_forgotten).
//   4. A walks in: A SEES HER STANDING. On the old code she was missing from A's actorProbe for good.
// ASSUMPTIONS ONLY A RUN CAN CONFIRM (written without a harness run):
//   - as s595 (door:enter both ways, the peer anchors the cave, her death is busy-paced);
//   - activate:melar baram on her corpse opens the loot window (uiMode "Container"), and the Dispose
//     button is on it (an actor's window);
//   - A's engine keeps the cave cell cached across the walk out and back in (a fresh load would
//     show her from the content files and pass without the fix: the log line says which).
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1 and 909cad102 + this
// scenario's hook (mp.testDisposeCorpse).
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
const uiMode = (c) => c.eval('String(window.omw.state.uiMode||"")');

async function intoCave(ctx, c) {
  await throughDoor(ctx, c, /^addamasartus$/i, CAVE);
  await heldByPeer(c, CAVE);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await seydaPair(ctx, ['dsp-a', 'dsp-b']);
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
  await ctx.sleep(4_000); // the death animation ends (the button still works before; this is the usual case)

  // --- 2. A loots and disposes of her.
  const n0 = a.logMatches(/mpTestDisposeCorpse/).length;
  await a.cmd(`activate:${VICTIM}`);
  await a.waitFor('String(window.omw.state.uiMode||"") === "Container"', STEP, `A's loot window on "${VICTIM}" opened`);
  await a.cmd('dispose');
  await a.waitFor(`(function(){return !(${sees(VICTIM)});})()`, STEP, `"${VICTIM}" is gone from A's screen after Dispose of Corpse`);
  const said = a.logMatches(/mpTestDisposeCorpse/).slice(n0);
  assert.ok(!said.some((l) => /without OMW_TEST_HOOKS/.test(l)), 'the engine has no mp.testDisposeCorpse: bake it with TEST_HOOKS=1');
  ctx.log(`ok: A disposed of "${VICTIM}" (ui ${await uiMode(a)}; ${said.join(' | ') || 'no hook line'})`);
  await ctx.sleep(3_000);
  assert.ok(await b.eval(sees(VICTIM)), `B lost "${VICTIM}"'s corpse when A disposed of it: the disposal reached the shared world`);

  // --- 3. both out; past the busy delay B finds her standing.
  for (const c of pair) {
    const at = entry.get(c);
    if (at) await snapTo(ctx, c, at, { what: 'the cave entrance', within: 300 });
    await throughDoor(ctx, c, /^-1,-9$/, 'the cave mouth outside (-1,-9)');
  }
  const wait = killedAt + BUSY_DELAY_MS + 20_000 - Date.now();
  ctx.log(`both outside; waiting ${Math.max(0, Math.round(wait / 1000))} s for the busy delay (one game hour)`);
  if (wait > 0) await ctx.sleep(wait);
  await intoCave(ctx, b);
  await withEvidence(ctx, pair, /world\.revive_forgotten|world\.kill|actor\.dropped/, async () => {
    await b.waitFor(standingExpr(VICTIM), 120_000, `B finds "${VICTIM}" standing again after the busy delay`);
    assert.ok(srvEvents(ctx, 'world.revive_forgotten').length > revives0, 'the server never asked the holder to stand her up (world.revive_forgotten)');
  });

  // --- 4. the disposer sees her too.
  await intoCave(ctx, a);
  assert.equal((await cellOf(a)).toLowerCase(), (await cellOf(b)).toLowerCase(), 'the two are not in the same interior');
  await withEvidence(ctx, pair, /undispose|disposed|world\.revive_forgotten/, async () => {
    await a.waitFor(standingExpr(VICTIM), 90_000, `finding 158: A, who disposed of "${VICTIM}", does not see her standing again (an invisible attacker)`);
  });
  const shown = a.logMatches(/undispose|disposed/).length;
  ctx.log(`A sees "${VICTIM}" standing (${shown ? 'shown again by actors.lua' : 'no undispose line: the cave may have loaded fresh'})`);

  const errs = pair.flatMap((c) => c.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: a corpse disposed of came back for its disposer when the world respawned it, and the friend kept the corpse meanwhile');
}
