// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s460: THE GREEDYSLAVER KILL BRANCH. Ticket OT3-439 ("TG_SS_GreedySlaver kill branch: loot
// Brallion's ring"; quests-main #15). The Thieves Guild errand TG_SS_GreedySlaver sends the
// player for Brallion's ring: Gentleman Jim Stacey (Vivec, Simine Fralinie: Bookseller) writes
// journal 10, the ring (exquisite_ring_brallion) is bought (30), stolen (20), or taken off the
// body; Ilmeni Dren takes it (50/55) and Stacey pays (100). The branch the audit names is the
// bloody one: Stacey, told Brallion is dead, "did not want to be associated with his death"
// (journal 120).
//
// OT3-756: WHEN THAT ANSWER IS GIVEN. Read from Morrowind.esm, Stacey's "brallion's ring" INFOs:
//   139727119662819232  Journal TG_SS_GreedySlaver < 10, Dead brallion > 0  -> Journal 120
//   842127711436028439  Item ring >= 1, Journal >= 10 and < 100, PC faction Thieves Guild
//   6823307032644721683 Journal < 10, TG_SS_Enamor >= 100, PC faction Thieves Guild -> Journal 10
// so the kill answer is for a Brallion killed BEFORE the errand is given; once the journal reads
// 10 nothing answers a player outside the Guild. The first version set journal 10, killed him
// in Fara's (where brallionScript moves him at 10) and asked: the sweep of ee5bc661 failed twice
// with "not-offered" (topics ["ilmeni dren"]), the engine's filter working as written. The
// stage-10 relocation and its corpse (OT3-628, OT3-678) moved to s810; this one plays the branch
// as the data has it.
//
// What it proves (one player, A, outside the Thieves Guild, TG_SS_GreedySlaver never started):
//   1. A starts in Sadrith Mora (17,4) and sees Brallion in the Great Market.
//   2. A kills him there (hitn: relay hook); the body is dead on A's screen.
//   3. The ring is A's: Brallion is a story actor, the kill was A's private fork, and the server
//      pays its quest loot at once (quest.corpse_loot; OT3-756): exactly one in the pack, still
//      one 12 s later, never an unexplained item; the rest of the body is A's own copy to loot
//      (finding 069, OT3-1447), or, with nothing else on it, it leaves A's screen (OT3-758).
//   4. A is placed in Stacey's room (mwscript PositionCell), talks to her by the real dialogue
//      handlers, asks "brallion's ring": INFO 139727119662819232 answers and the journal reads
//      120; A still holds the ring.
//   5. THE SERVER'S RECORD (players.db) holds journal 120 and the ring for A.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - A's engine counts Brallion's death (GetDeadCount, the shared kill tally mp.setDeadCount)
//     by the time A talks to Stacey.
//   - the Great Market's guards do not kill A before the loot (toughen first; bounty cleared
//     after the kill so a guard's arrest does not take the conversation).
// RETAIL DATA + managed sim peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, goneExpr, killUntil, privateKillProof, waitSrv } from './_phase.mjs';
import { STEP, LONG, cellOf, countOf, countUntil, docByGlobal, hasExpr, pick, srv, toughen, waitInCell } from './_journey.mjs';
import { goodbye, pickTopic, stageOf, talkTo, teachTopic } from './_dialogue.mjs';
import { scriptMove } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const START = '17,4', BRALLION = 'brallion', RING = 'exquisite_ring_brallion', STACEY = 'stacey';
const QUEST = 'tg_ss_greedyslaver', TOPIC = "brallion's ring", KILL_INFO = '139727119662819232';
const ROOM = 'Vivec, Simine Fralinie: Bookseller', MARK = 'FreedSlavesCounter', MARK_A = 61;
// OT3-756: the move's anchor, a Great Market static no phase or kill disables (Morrowind.esm 17,4,
// at 146624,39616, beside Brallion's spot), as _heart.mjs anchors on in_c_door_arched.
const ANCHOR = 'furn_bannerd_goods_01';

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(START)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('gs-a', '', { ...BOOT, startCell: START });
  await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'journal synced');
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `Sadrith Mora is peer-held (cell "${await cellOf(a)}")`);
  await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(BRALLION)}]`, 180_000, `A sees ${BRALLION} in ${START}`);
  await a.cmd(`gvar:${MARK}:${MARK_A}`);
  await a.waitFor(hasExpr('globalVars', MARK, MARK_A), STEP, 'marker global set');
  const stage0 = Number(await stageOf(a, QUEST) ?? 0);
  assert.ok(stage0 < 10, `A starts with ${QUEST} at ${stage0} (the kill answer needs it below 10)`);
  assert.equal(await countOf(a, RING), 0, 'A starts with the ring');
  await toughen(ctx, a, 3);

  // --- 2. the kill, in the Great Market.
  // OT3-756 follow-up (sweep of 468af73c, both tries): every hitn answered "mpTestHit: no victim
  // for brallion" for 180 s, and the server's relay stats had A in -2,-9 by then: the run never
  // said where A stood or what A's engine held of Brallion. Said now, before and after.
  const where = async () => `A in "${await cellOf(a)}", bars ${await a.eval('String(window.omw.state.selfStats||"")')}, `
    + `${BRALLION} on A's screen ${JSON.stringify(JSON.parse(await a.eval('window.omw.state.actorProbe||"{}"'))[BRALLION] ?? null)}, `
    + `hidden ${JSON.stringify(JSON.parse(await a.eval('window.omw.state.actorProbeOff||"{}"'))[BRALLION] ?? null)}`;
  ctx.log(`  before the kill: ${await where()}`);
  assert.equal(String(await cellOf(a)), START, `A left ${START} before the kill (respawned or moved?): ${await where()}`);
  // OT3-756: the private corpse leaves A's screen ~1 s after the death (OT3-758), usually before
  // a probe poll sees it dead: killUntil counts "seen alive, then gone", and a gone is proven by
  // the server (the corpse hidden from A, or the ring paid to A) or the ring in the pack.
  const kill = await killUntil(ctx, a, BRALLION, { dmg: 40, budgetMs: 180_000 });
  assert.ok(kill.n >= 0, `${BRALLION} never died on A's screen from A's blows (hitn: hook): ${await where()}`);
  await a.cmd('bounty:0'); // at once: the murder's bounty sends the Great Market's guards after A
  const proof = kill.how === 'corpse' ? { corpse: true } : await privateKillProof(ctx, a, BRALLION, kill.marks, { item: RING });
  ctx.log(`A killed ${BRALLION} in ${kill.n} blow(s) (${kill.how}; ${JSON.stringify(proof)})`);
  // OT3-758 acceptance: a take from the body within 2 s of the kill meets no phase refusal (the
  // private corpse leaves A's screen as the loot is paid; the loot: hook finds no body).
  const refused = () => a.logMatches(/\[mp\] container op rejected/);
  const refused0 = refused().length;
  await ctx.sleep(1_000);
  await a.eval('window.omw.state.lootTest = ""; 1');
  await a.cmd(`loot:${BRALLION}:${RING}`);
  await a.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, 'the loot: hook never answered');
  const early = String(await a.eval('window.omw.state.lootTest'));
  ctx.log(`a take 1 s after the kill: loot: answered "${early}"`);
  await a.cmd('bounty:0'); // again: a witness's report may have landed since
  await ctx.sleep(3_000);
  assert.equal(refused().length, refused0, `a take right after the kill was refused: ${refused().slice(-2).join(' | ')}`);

  // --- 3. the ring. OT3-756: Brallion is a story actor, so A's blows forked him into A's private
  // copy and the kill wrote A's `dead` fact; the original stands on for everyone else and the
  // copy's corpse is A's for a moment only (the fact hides it), so the server pays a private
  // fight's quest loot to its members at once (questloot.ts onDead 'fork', OT3-337/338:
  // quest.corpse_loot, an AdminGive). The sweep of 58613fc9 failed here twice: the scenario
  // looted the corpse in the seconds before it went, the take was refused absent_in_phase (the
  // body is not in A's phase any more), and the ring was already in A's pack from the grant.
  const paid = await waitSrv(ctx, 'quest.corpse_loot', (l) => l.find((e) => e.name === a.name && String(e.item).toLowerCase() === RING), STEP,
    `the server did not pay A ${RING} for the private kill (no quest.corpse_loot line)`);
  ctx.log(`quest loot paid: ${JSON.stringify(paid)}`);
  // OT3-758 + OT3-1063 finding 069 (OT3-1447): what the body carried for the story is paid; the
  // rest of it is A's own copy of the body (phase.fork_corpse_seeded: the holder's read, the ring
  // left out), which A loots as in vanilla, so it stays on A's screen. Only a body with nothing
  // else on it, or no answer from the holder, leaves A's screen at once (phase.private_corpse_hidden).
  let after;
  for (const until = Date.now() + STEP; !after; await ctx.sleep(500)) {
    const seeded = srv(ctx, 'phase.fork_corpse_seeded').find((e) => e.refKey === paid.refKey);
    const hidden = srv(ctx, 'phase.private_corpse_hidden').find((e) => (e.viewers ?? []).includes(a.name));
    after = seeded ? { event: 'phase.fork_corpse_seeded', ...seeded } : hidden ? { event: 'phase.private_corpse_hidden', ...hidden } : undefined;
    if (!after && Date.now() > until) {
      throw new Error('the server neither gave A the body of their copy (phase.fork_corpse_seeded) nor took it off A\'s screen (phase.private_corpse_hidden)');
    }
  }
  ctx.log(`A's corpse of ${BRALLION}: ${after.event}`);
  if (after.event === 'phase.private_corpse_hidden') {
    await a.waitFor(goneExpr(BRALLION), 15_000, `${BRALLION}'s private corpse still lies on A's screen after the loot was paid`);
  }
  assert.equal(await countUntil(ctx, a, RING, (c) => c === 1, 15_000), 1, 'the ring is not in A\'s pack');

  // --- 4. Stacey, AT ONCE: the Great Market's guards are after A for the murder (bounty:0 clears
  // the bounty, not a pursuit already started: d28601ee lane3 killed A ~59 s after the kill), so
  // A leaves 17,4 now and the ring's 12 s re-check runs in Stacey's room. The move's MWScript line
  // is anchored on a Great Market static (OT3-756): the first version used Brallion himself, and
  // his private corpse is already off A's screen (OT3-758), so the hook found "no ref of
  // brallion" and never moved A (opentes3-work/diag/s460.md). scriptMove waits out the restore
  // hold, retries an undone move and names the console line on a failure.
  await a.cmd('bounty:0');
  await scriptMove(ctx, a, ANCHOR, `Player->PositionCell 6300 -800 -200 0 ${JSON.stringify(ROOM)}`,
    new RegExp(`^${ROOM.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), `placed in ${ROOM}`);
  await waitInCell(a, ROOM, LONG, `A never reached ${ROOM}`);
  await ctx.sleep(12_000);
  assert.equal(await countOf(a, RING), 1, 'the paid ring was taken back or doubled');
  const unexplained = srv(ctx, 'item.unexplained_increase').filter((e) => e.item === RING);
  assert.equal(unexplained.length, 0, `the server could not explain the ring: ${JSON.stringify(unexplained.slice(-1))}`);
  const died = srv(ctx, 'respawn.sent'); // A is the run's only player (respawn.sent names the id only)
  assert.equal(died.length, 0, `A was killed and respawned before reaching Stacey: ${JSON.stringify(died.slice(-1))}`);
  await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(STACEY)}]`, LONG, 'A sees Stacey');
  // Taught to the engine BEFORE the window opens (teachTopic): learntopic: only feeds the topic
  // sync, and the window reads its topic list when it opens, so it was never offered.
  await teachTopic(a, TOPIC);
  await talkTo(ctx, a, STACEY);
  const r = await pickTopic(a, TOPIC, { expectInfo: KILL_INFO });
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
  ctx.log('PASS: Brallion was killed before the errand, his ring looted from the body, and Stacey\'s answer wrote journal 120, all kept by the server');
}
