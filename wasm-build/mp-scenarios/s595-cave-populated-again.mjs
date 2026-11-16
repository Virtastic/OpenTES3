// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s595: A CLEARED CAVE IS POPULATED AGAIN FOR THE NEXT VISITOR (OT3-641). A shared death of an
// open-world hostile (a cave bandit no quest needs) was forgotten after a fixed 72 game hours,
// about 2.4 real hours, however many players used the cave. The delay now falls with the cell's
// traffic ([respawn], server/src/core/respawnpace.ts), and the server asks the holder to stand
// the actor up when it forgets the death (the OT3-634 revive).
//
// PROVES, with the busy delay set to ONE game hour (two real minutes at scale 30) for two
// characters:
//   1. A and B walk into Addamasartus (two characters used the cell: it is busy); A kills the
//      first smuggler (hitn:, applied by the cave's holder) and she is dead on both screens;
//   2. both walk out; after the busy delay B walks back in and finds her STANDING, the server
//      having counted a busy-paced respawn (omwmp_actor_respawns_total{pace="busy"}) and asked
//      the holder to stand her up (world.revive_forgotten);
//   3. A walks in too and sees her standing (an open-world death is back for its killer as well,
//      OT3-270), and A's own kill tally for her record is still 1.
// The wait for a killer who never left (killerHoldHours) is covered by the server suite
// (respawnpace-wired.test.ts): a harness wait for it would be a race against two cell loads.
//
// ASSUMPTIONS ONLY A RUN CAN CONFIRM (written without a harness run):
//   - as s400: door:enter at the cave mouth picks the cave door, the peer anchors the cave, and
//     "tanisie verethi" is in both probes from the entrance;
//   - door:enter from just inside the cave picks the door back out to -1,-9;
//   - she is no quest's actor in the generated tables (else her death is a 2 h `reset`, not a
//     paced open-world one): step 2 says so if the busy counter did not move;
//   - the peer keeps the cave's cell in memory after both left, so its copy of her is the corpse
//     the revive stands up (with a fresh load she would be alive already and the step passes).
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1. Server only otherwise.
import assert from 'node:assert/strict';
import { METRICS_RULES, RETAIL, STEP, deadOrGoneExpr, hitUntil, metric, seydaPair, srvEvents, standingExpr } from './_phase.mjs';
import { cellOf, heldByPeer, raisePool, snapTo, tallyExpr, tallyOf, throughDoor, withEvidence } from './_dayone.mjs';

export const serverRules = METRICS_RULES + '\n[rules]\nrespawnCellKey = ""\n\n[respawn]\nbusyHours = 1\nbusyVisitors = 2\nkillerHoldHours = 0\n';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

const CAVE = 'Addamasartus';
const CAVE_MOUTH = { x: -6735, y: -67063, z: 400 }; // exterior cell -1,-9 (s400)
const FIRST = 'tanisie verethi';
const BUSY_DELAY_MS = 120_000; // one game hour at [time] scale 30
const sees = (rec) => `!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}]`;

async function intoCave(ctx, c) {
  await throughDoor(ctx, c, /^addamasartus$/i, CAVE);
  await heldByPeer(c, CAVE);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await seydaPair(ctx, ['rsp-a', 'rsp-b']);
  const pair = [a, b];

  // --- 1. both into the cave (two characters: busy); A kills the first smuggler.
  for (const c of pair) {
    await raisePool(c);
    await snapTo(ctx, c, CAVE_MOUTH, { cell: '-1,-9', what: 'the mouth of Addamasartus' });
    await intoCave(ctx, c);
    await c.waitFor(sees(FIRST), 120_000, `${c.name} sees "${FIRST}" in the cave`);
  }
  const tally0 = await tallyOf(a, FIRST);
  const busy0 = (await metric(ctx, 'omwmp_actor_respawns_total', /pace="busy"/)) ?? 0;
  const revives0 = srvEvents(ctx, 'world.revive_forgotten').length;
  const blows = await hitUntil(ctx, a, FIRST, deadOrGoneExpr(FIRST), { budgetMs: 120_000 });
  const killedAt = Date.now();
  await withEvidence(ctx, pair, /world\.kill|phase\.fork|actor\.dropped/, async () => {
    assert.ok(blows >= 0, `"${FIRST}" did not die from A's blows in 120 s`);
    for (const c of pair) await c.waitFor(deadOrGoneExpr(FIRST), STEP, `"${FIRST}" is dead (or gone) on ${c.name}'s screen`);
    await a.waitFor(tallyExpr(FIRST, tally0 + 1), STEP, `A's own kill tally for "${FIRST}" went ${tally0} -> ${tally0 + 1}`);
  });
  ctx.log(`ok: A killed "${FIRST}" (${blows} blows); dead for both`);

  // --- 2. both leave; past the busy delay B finds the cave populated.
  for (const c of pair) await throughDoor(ctx, c, /^-1,-9$/, 'the cave mouth outside (-1,-9)');
  const wait = killedAt + BUSY_DELAY_MS + 20_000 - Date.now();
  ctx.log(`both outside; waiting ${Math.max(0, Math.round(wait / 1000))} s for the busy delay (one game hour)`);
  if (wait > 0) await ctx.sleep(wait);
  await intoCave(ctx, b);
  await withEvidence(ctx, pair, /world\.revive_forgotten|world\.stale_corpse_death|world\.kill|actor\.dropped/, async () => {
    await b.waitFor(standingExpr(FIRST), 120_000, `B finds "${FIRST}" standing again one game hour after the kill (72 before OT3-641)`);
    const busy = (await metric(ctx, 'omwmp_actor_respawns_total', /pace="busy"/)) ?? 0;
    assert.ok(busy > busy0, `"${FIRST}" stands, but the server counted no busy-paced respawn (${busy0} -> ${busy}): her death was not a paced open-world one (a quest's actor resets after 2 game hours by OT3-270)`);
    const revives = srvEvents(ctx, 'world.revive_forgotten').filter((e) => String(e.cellKey).toLowerCase() === CAVE.toLowerCase());
    assert.ok(srvEvents(ctx, 'world.revive_forgotten').length > revives0 && revives.length > 0, 'the server never asked the cave\'s holder to stand her up (world.revive_forgotten)');
  });
  ctx.log(`ok: B found "${FIRST}" standing again after the busy delay`);

  // --- 3. the killer sees her too, and keeps the kill.
  await intoCave(ctx, a);
  assert.equal((await cellOf(a)).toLowerCase(), (await cellOf(b)).toLowerCase(), 'the two are not in the same interior');
  await a.waitFor(standingExpr(FIRST), 60_000, `A, her killer, sees "${FIRST}" standing again too`);
  assert.equal(await tallyOf(a, FIRST), tally0 + 1, 'A\'s own kill tally changed when the shared death was forgotten');

  const errs = pair.flatMap((c) => c.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: a cave bandit killed in a busy cave stood again after the busy delay for the next visitor and for her killer');
}
