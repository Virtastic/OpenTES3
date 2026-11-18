// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s810: BRALLION KILLED WHERE HIS STAGE-10 SCRIPT PUT HIM. Split out of s460 (OT3-756), which
// carried this first half until the sweep of ee5bc661 showed its ending could not be reached:
// at TG_SS_GreedySlaver 10 Stacey's "brallion's ring" has no answer for a player outside the
// Thieves Guild (every stage-10 INFO names PC faction Thieves Guild; the kill answer, journal
// 120, needs the journal BELOW 10, Morrowind.esm INFO 139727119662819232). s460 now plays the
// vanilla kill branch (journal 0, Brallion in the Great Market); this one keeps the proofs of
// the relocated kill.
//
// OT3-628: WHERE BRALLION IS AT STAGE 10. His own script (brallionScript, Morrowind.esm) runs
//   if ( GetJournalIndex TG_SS_GreedySlaver >= 10 )
//       brallion->PositionCell 80,100,140,0 "Sadrith Mora, Fara's Hole in the Wall"
// so the moment the errand is given he leaves the Great Market for Fara's tavern. The client-class
// script's move is relocated per character (OT3-271: the `moved` fact hides him at home and
// stands him in the destination for that character).
//
// What it proves (one player, A):
//   1. A has TG_SS_GreedySlaver 10 (quest: hook) and starts in Sadrith Mora (17,4).
//   1b. Brallion leaves 17,4 on A's screen; A walks into Fara's through its door (18,4) and sees
//       him there, near the script's 80,100,140.
//   2. A kills Brallion (hitn: relay hook) in Fara's. OT3-678: the death is filed for A under
//      his home cell (phase.relocated_killed), and the holder was asked for the copy's corpse.
//   3. A loots exquisite_ring_brallion from the body (loot: hook): exactly one in the pack, still
//      one 12 s later, no "container op rejected"; the body's contents are the holder's read of
//      its copy (no container_seed_timeout in Fara's) and the ring is never an unexplained item.
//   4. THE SERVER'S RECORD (players.db) holds journal 10 and the ring for A.
// RETAIL DATA + managed sim peer + TEST_HOOKS. Unrun at commit time (the steps are s460's as
// they passed on ee5bc661 up to the loot).
import assert from 'node:assert/strict';
import { BOOT, RETAIL, goneExpr, killUntil, rowOf, waitSrv } from './_phase.mjs';
import { STEP, LONG, cellOf, countOf, countUntil, docByGlobal, enterDoor, hasExpr, pick, srv, toughen } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const START = '17,4', BRALLION = 'brallion', RING = 'exquisite_ring_brallion';
const QUEST = 'tg_ss_greedyslaver';
const MARK = 'FreedSlavesCounter', MARK_A = 62;
// OT3-628: where brallionScript puts him at stage 10, and the way in: Fara's door (ex_t_door_01)
// stands in 18,4 at (147533,39900); `outside` is the tavern exit's own destination (DODT of its
// in_t_s_plain_door), 160 u from that door, the nearest load door there.
const FARA = { cell: "Sadrith Mora, Fara's Hole in the Wall", outsideCell: '18,4', outside: { x: 147590, y: 39748, z: 1037 } };
const FARA_SPOT = { x: 80, y: 100, z: 140 };

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(START)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('s810-a', '', { ...BOOT, startCell: START });
  await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'journal synced');
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `Sadrith Mora is peer-held (cell "${await cellOf(a)}")`);
  await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(BRALLION)}]`, 180_000, `A sees ${BRALLION} in ${START}`);
  await a.cmd(`gvar:${MARK}:${MARK_A}`);
  await a.waitFor(hasExpr('globalVars', MARK, MARK_A), STEP, 'marker global set');
  await a.cmd(`quest:${QUEST}:10`);
  await a.waitFor(hasExpr('journalEngine', QUEST, 10), STEP, `the journal never read ${QUEST} 10`);
  assert.equal(await countOf(a, RING), 0, 'A starts with the ring');

  // --- 1b. stage 10 sends him to Fara's (brallionScript's PositionCell), for A.
  await a.waitFor(goneExpr(BRALLION), LONG, `${BRALLION} is still in ${START} on A's screen at ${QUEST} 10 (brallionScript moves him to Fara's)`);
  await enterDoor(ctx, a, FARA);
  await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(BRALLION)}]`, LONG,
    `A does not see ${BRALLION} in ${FARA.cell} at ${QUEST} 10 (the moved fact did not stand him there; cell "${await cellOf(a)}")`);
  const row = await rowOf(a, BRALLION);
  const off = Math.hypot(row.x - FARA_SPOT.x, row.y - FARA_SPOT.y);
  ctx.log(`${BRALLION} in Fara's: ${Math.round(off)} u from the script's spot, puppet=${row.puppet}, n=${row.n}`);
  assert.ok(off < 800, `${BRALLION} stands ${Math.round(off)} u from where brallionScript put him (${JSON.stringify(row)})`);
  await toughen(ctx, a, 2);

  // --- 2. the kill.
  const n = (await killUntil(ctx, a, BRALLION, { dmg: 40, budgetMs: 180_000 })).n /* OT3-756: seen alive then gone counts (the private corpse is hidden fast) */;
  assert.ok(n >= 0, `${BRALLION} never died on A's screen from A's blows (hitn: hook)`);
  ctx.log(`A killed ${BRALLION} in ${n} blow(s)`);
  // OT3-678: the copy that died in Fara's is A's kill: `dead` for A under his home cell, and the
  // holder was asked for the corpse of the copy before the phase lost it.
  const killed = await waitSrv(ctx, 'phase.relocated_killed', (l) => l.find((e) => e.refId === BRALLION), STEP,
    `the server did not file ${BRALLION}'s death in ${FARA.cell} for A (no dead fact: he would stand there again)`);
  assert.equal(killed.home, START, `the death was filed under ${killed.home}, not his home cell`);
  assert.equal(killed.corpseAsked, true, 'the holder was not asked for the corpse of the copy');
  await ctx.sleep(3_000);

  // --- 3. the ring off the body.
  const refused = () => a.logMatches(/\[mp\] container op rejected/);
  const refused0 = refused().length;
  await a.eval('window.omw.state.lootTest = ""; 1');
  await a.cmd(`loot:${BRALLION}:${RING}`);
  await a.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, 'the loot: hook never answered');
  const res = String(await a.eval('window.omw.state.lootTest'));
  assert.equal(res, 'moved:1', `A could not take ${RING} from ${BRALLION}'s body (loot: answered "${res}")`);
  assert.equal(await countUntil(ctx, a, RING, (c) => c === 1, 8_000), 1, 'the ring is not in A\'s pack');
  await ctx.sleep(12_000);
  assert.equal(await countOf(a, RING), 1, 'the looted ring was taken back');
  assert.equal(refused().length, refused0, `the take was refused: ${refused().slice(-2).join(' | ')}`);
  // OT3-678: the body's contents came from the holder's copy, not from a timed-out ask, and the
  // ring in the pack is a container take the server knows (never an unexplained item).
  const timedOut = srv(ctx, 'world.container_seed_timeout').filter((e) => String(e.cellKey).toLowerCase() === FARA.cell.toLowerCase());
  assert.equal(timedOut.length, 0, `the holder never answered for the body: ${JSON.stringify(timedOut.slice(-1))}`);
  const unexplained = srv(ctx, 'item.unexplained_increase').filter((e) => e.item === RING);
  assert.equal(unexplained.length, 0, `the server could not explain the ring: ${JSON.stringify(unexplained.slice(-1))}`);

  // --- 4. the record.
  await ctx.sleep(6_000);
  const d = await docByGlobal(ctx, MARK, MARK_A);
  assert.ok(d, 'the server record of A was not found');
  assert.equal(pick(d.journal ?? {}, QUEST), 10, `the server's journal for ${QUEST} is ${pick(d.journal ?? {}, QUEST)}`);
  const held = (d.inventory ?? []).filter((i) => String(i.id).toLowerCase() === RING).reduce((s, i) => s + Number(i.n || 0), 0);
  assert.equal(held, 1, `the server's record holds ${held} ${RING}`);
  assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  ctx.log('PASS: at stage 10 Brallion was found in Fara\'s, killed there (filed under his home cell) and his ring looted from the body, kept by the server');
}
