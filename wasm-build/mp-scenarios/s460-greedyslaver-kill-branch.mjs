// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s460: THE GREEDYSLAVER KILL BRANCH. Ticket OT3-439 ("TG_SS_GreedySlaver kill branch: loot
// Brallion's ring"; quests-main #15). The Thieves Guild errand TG_SS_GreedySlaver sends the
// player for Brallion's ring: Gentleman Jim Stacey (Vivec, Simine Fralinie: Bookseller) writes
// journal 10, the ring (exquisite_ring_brallion) is bought (30), stolen (20), or taken off the
// body; Ilmeni Dren takes it (50/55) and Stacey pays (100). The branch the audit names is the
// bloody one: Brallion, the slave-trader in Sadrith Mora's Great Market (17,4), is killed, the
// ring is looted from the body, and Stacey, told of it, "did not want to be associated with his
// death" (journal 120, read from Morrowind.esm). It crosses three systems: a kill on a
// non-hostile NPC, a looted item from a unique actor (the quest-item strip must leave the ring),
// and the per-character journal.
//
// OT3-628: WHERE BRALLION IS AT STAGE 10. His own script (brallionScript, Morrowind.esm) runs
//   if ( GetJournalIndex TG_SS_GreedySlaver >= 10 )
//       brallion->PositionCell 80,100,140,0 "Sadrith Mora, Fara's Hole in the Wall"
// so the moment the errand is given he leaves the Great Market for Fara's tavern (and at 50 he is
// put back). The first version swung at him in 17,4 after writing journal 10: sweep 4 (34ad269c)
// logged "mpTestHit: no victim for brallion" on every blow, twice, because he was no longer in
// the loaded grid at all. Not a game bug: the script is client-class (reads-player), the phase
// tables list the move (phase-refs: c:359946:0, home 17,4, stage tg_ss_greedyslaver:10), and the
// player at stage 10 is meant to find him in Fara's (OT3-271: the `moved` fact hides him at home
// and stands him in the destination for that character). The scenario now proves that too: he
// leaves 17,4 on A's screen, and A walks into Fara's through its door and finds him there.
//
// What it proves (one player, A):
//   1. A has TG_SS_GreedySlaver 10 (quest: hook: the Stacey conversations that give it are
//      Thieves Guild membership steps not played here) and starts in Sadrith Mora, where
//      Brallion stands in the Great Market (17,4) until the journal reads 10.
//   1b. Brallion's own script moves him to Fara's Hole in the Wall: he leaves 17,4 on A's screen,
//      A walks in through Fara's door (18,4) and sees him there, near the script's 80,100,140.
//   2. A kills Brallion (hitn: relay hook) in Fara's and the body is dead on A's screen.
//   3. A loots exquisite_ring_brallion from the body (loot: hook = the container window's
//      take): the pack holds exactly one, still one 12 s later, no "container op rejected".
//      OT3-678: the death is filed for A under Brallion's home cell (phase.relocated_killed), the
//      body's contents are the holder's read of its copy (no container_seed_timeout in Fara's),
//      and the ring is never an unexplained item. The bake-9 sweep (cbaf0687) failed here: the
//      holder was asked about the original (alive, in 17,4) and the take was refused `nostate`.
//   4. A is placed in Stacey's room (mwscript PositionCell, the line MHTransportScript-style
//      results run), talks to her by the real dialogue handlers, asks "brallion's ring" and the
//      journal reads 120; A still holds the ring (it was not handed over).
//   5. THE SERVER'S RECORD (players.db) holds journal 120 and the ring for A.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the stage-10 move (a client-class PositionCell into an interior) is relocated for A, and
//     the peer holds Fara's when A walks in, and the ring is on the body in A's engine (the actor strip keeps quest-critical loot; with no
//     content-table.json on a harness server nothing is stripped).
//   - Fara's patrons and Sadrith Mora's guards do not kill A before the loot (toughen: +120
//     health first).
//   - Stacey's "brallion's ring" topic answers 120 once Brallion's death count is 1 (the INFO
//     whose result is Journal TG_SS_GreedySlaver 120); if another INFO answers the report says so.
//   - the mwscript: hook runs PositionCell on the dead Brallion's ref (the nearest content ref
//     of that record).
// RETAIL DATA + managed sim peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, deadExpr, goneExpr, hitUntil, rowOf, waitSrv } from './_phase.mjs';
import { STEP, LONG, cellOf, countOf, countUntil, docByGlobal, enterDoor, hasExpr, pick, srv, toughen } from './_journey.mjs';
import { goodbye, pickTopic, stageOf, talkTo, teachTopic } from './_dialogue.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const START = '17,4', BRALLION = 'brallion', RING = 'exquisite_ring_brallion', STACEY = 'stacey';
const QUEST = 'tg_ss_greedyslaver', TOPIC = "brallion's ring";
const ROOM = 'Vivec, Simine Fralinie: Bookseller', MARK = 'FreedSlavesCounter', MARK_A = 61;
// OT3-628: where brallionScript puts him at stage 10, and the way in: Fara's door (ex_t_door_01)
// stands in 18,4 at (147533,39900); `outside` is the tavern exit's own destination (DODT of its
// in_t_s_plain_door), 160 u from that door, the nearest load door there.
const FARA = { cell: "Sadrith Mora, Fara's Hole in the Wall", outsideCell: '18,4', outside: { x: 147590, y: 39748, z: 1037 } };
const FARA_SPOT = { x: 80, y: 100, z: 140 };

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(START)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('gs-a', '', { ...BOOT, startCell: START });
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
  const n = await hitUntil(ctx, a, BRALLION, deadExpr(BRALLION), { dmg: 40, budgetMs: 180_000 });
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

  // --- 4. Stacey.
  await a.cmd(`mwscript:${BRALLION}:Player->PositionCell 6300 -800 -200 0 ${JSON.stringify(ROOM)}`);
  await a.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(ROOM)}`, LONG, `A never reached ${ROOM} (cell "${await cellOf(a)}")`);
  await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(STACEY)}]`, LONG, 'A sees Stacey');
  // Taught to the engine BEFORE the window opens (teachTopic): learntopic: only feeds the topic
  // sync, and the window reads its topic list when it opens, so it was never offered.
  await teachTopic(a, TOPIC);
  await talkTo(ctx, a, STACEY);
  const r = await pickTopic(a, TOPIC);
  await a.waitFor(hasExpr('journalEngine', QUEST, 120), STEP, `Stacey's answer did not write ${QUEST} 120 (INFO ${r.info}, stage ${await stageOf(a, QUEST)})`);
  await goodbye(a).catch(() => {});
  assert.equal(await countOf(a, RING), 1, 'the ring left A\'s pack when Stacey was told');

  // --- 5. the record.
  await ctx.sleep(6_000);
  const d = await docByGlobal(ctx, MARK, MARK_A);
  assert.ok(d, 'the server record of A was not found');
  assert.equal(pick(d.journal ?? {}, QUEST), 120, `the server's journal for ${QUEST} is ${pick(d.journal ?? {}, QUEST)}`);
  const held = (d.inventory ?? []).filter((i) => String(i.id).toLowerCase() === RING).reduce((s, i) => s + Number(i.n || 0), 0);
  assert.equal(held, 1, `the server's record holds ${held} ${RING}`);
  assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  ctx.log('PASS: Brallion was killed, his ring looted from the body, and Stacey\'s answer wrote journal 120, all kept by the server');
}
