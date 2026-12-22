// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1422: THE DARK BROTHERHOOD CONTACT CHAIN (MT_DB_Contact) FOR TWO PLAYERS, whose steps are gated
// by dispositions. Ticket OT3-1052 (hand-written gap 3: "the Dark Brotherhood contacts chain, whose
// disposition seams (Miun-Gei 70, Tsrazami 90) are per character"). The ids, read from
// Morrowind.esm (pinned by server/test/s1422plan.test.ts), all topic "dark brotherhood":
//   10:  Eno Hlaalu (Vivec, Arena Hidden Area) 2175921259213211577: MT_DB_Contact 10.
//   50:  Miun-Gei (Vivec, Miun-Gei: Enchanter) 72392188172573143, a line of disposition 70:
//        MT_DB_Contact 50. Below 70 he answers other lines and writes nothing.
//   70:  Tsrazami (Vivec, Foreign Quarter Plaza): the greeting menu 89002161171687025 (choice 2,
//        "You will tell me of the Dark Brotherhood", is 238622910963088348, a line of disposition
//        90): MT_DB_Contact 70.
//   100: Eno 100473047913081416 (at 70): MT_DB_Contact 100, two scrolls of Inasi's Mystic Finger
//        and two of invisibility, +5 Morag Tong reputation.
// An NPC's disposition toward the player is per character in this game; the disposition raises
// here (mwscript ModDisposition, the persuasion is not played: SEAMS, logged) are each character's
// own. A fresh Dark Elf (Personality 30) stands at about 40 with both NPCs (base 50, -10 from
// Personality; Miun-Gei is an Argonian, Tsrazami a Khajiit: no race bonus), under both lines.
// Steps:
//   1. both Morag Tong at rank 3 (faction: SEAM) in Eno's hall. A takes the contact: 10.
//   2. A raises Miun-Gei, is told of Tsrazami: 50. B, who raised nobody, asks him: not the
//      disposition-70 line, nothing written (FINDING otherwise: A's raise was B's).
//   3. A raises Tsrazami and chooses 2: 70; A hands in to Eno: 100 and the scrolls. B asks Tsrazami
//      choice 2 without a raise: not the disposition-90 line (FINDING otherwise).
//   4. B takes the contact from Eno: Eno answers B with the first line (10), not the 100 one
//      (the 100 lines are filtered by B's own journal; FINDING otherwise). B then raises both, takes
//      50, 70, 100 itself, and gets its own scrolls once.
//   5. A's stage, A's scrolls and A's rank are what they were; both relog with fresh browsers: 100
//      for each, engine and server record.
// THE HOOKS: faction:, mwscript: (the trips, the ModDisposition seams), bot: (dialogue), give: none.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the landings (100 units from each NPC's placed spot) are
// loaded with the NPC; ModDisposition through mwscript: reaches the filter the dialogue reads (as
// s1165's); a fresh character's disposition is under 70 and 90 (it is the estimate above).
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, standingExpr } from './_phase.mjs';
import { countOf } from './_journey.mjs';
import { MARKS, converse, findings, pair, reaches, relogBoth, seam, snapshotOf, sameAs, stageNow, stored, storedStage } from './_trib.mjs';
import { scriptMove, seamRank } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;
export const CELL = 'Vivec, Arena Hidden Area';
export const ENO = 'eno hlaalu';
export const MIUN = 'miun_gei';
export const TSRAZAMI = 'tsrazami';
export const QUEST = 'mt_db_contact';
export const RANK = 3;
export const RAISE = { miun: 40, tsrazami: 60 }; // 40 + 40 = 80 >= 70; 40 + 60 = 100 >= 90
export const SCROLLS = [['sc_inasismysticfinger', 2], ['sc_invisibility', 2]];
export const INFO = { take: '2175921259213211577', miun: '72392188172573143', menu: '89002161171687025', choice2: '238622910963088348', paid: '100473047913081416' };
export const PLACES = {
  hall: { line: 'Player->PositionCell 540 298 25 0 "Vivec, Arena Hidden Area"', re: /^vivec, arena hidden area$/i }, // s1162's
  miun: { line: 'Player->PositionCell 150 -229 -104 0 "Vivec, Miun-Gei: Enchanter"', re: /^vivec, miun-gei: enchanter$/i },
  tsrazami: { line: 'Player->PositionCell -44 293 266 0 "Vivec, Foreign Quarter Plaza"', re: /^vivec, foreign quarter plaza$/i },
};
const WATCH = { quests: [QUEST], globals: [], actors: [] };

/** `c` placed at `place` and the NPC there on its screen. */
async function go(ctx, c, via, place, npc) {
  seam(ctx, c, `the walk to ${npc} is not played: ${PLACES[place].line}`);
  await scriptMove(ctx, c, via, PLACES[place].line, PLACES[place].re, `placed at ${place}`);
  await c.waitFor(standingExpr(npc), 120_000, `${c.name} sees ${npc}`);
}
async function raise(ctx, c, npc, n) {
  seam(ctx, c, `${npc}'s disposition toward ${c.name} raised by ${n} (mwscript ModDisposition: the persuasion is not played)`);
  await c.cmd(`mwscript:${npc}:ModDisposition ${n}`);
  await ctx.sleep(2_000);
}

/** One character's whole chain, from the take to the hand-in. */
async function chain(ctx, c, side, f) {
  const scrolls0 = await Promise.all(SCROLLS.map(([id]) => countOf(c, id)));
  await converse(ctx, c, ENO, [{ topic: 'dark brotherhood', expectInfo: INFO.take }], { side });
  await reaches(c, QUEST, 10, `Eno's "dark brotherhood" (INFO ${INFO.take})`);
  await go(ctx, c, ENO, 'miun', MIUN);
  // The probe: without a raise, Miun-Gei's line of disposition 70 is not his answer.
  const r0 = await converse(ctx, c, MIUN, [{ topic: 'dark brotherhood' }]);
  await ctx.sleep(2_000);
  if (String(r0.info) === INFO.miun || (await stageNow(c, QUEST)) !== 10) f.add(`${c.name}, who raised nobody, was answered ${r0.info} by ${MIUN} and reads ${QUEST} ${await stageNow(c, QUEST)}: another character's raise was this one's`);
  await raise(ctx, c, MIUN, RAISE.miun);
  await converse(ctx, c, MIUN, [{ topic: 'dark brotherhood', expectInfo: INFO.miun }]);
  await reaches(c, QUEST, 50, `${MIUN}'s line (INFO ${INFO.miun})`);
  await go(ctx, c, MIUN, 'tsrazami', TSRAZAMI);
  const r1 = await converse(ctx, c, TSRAZAMI, [{ topic: 'dark brotherhood', expectInfo: INFO.menu }, { choice: 2 }]);
  await ctx.sleep(2_000);
  if (String(r1.info) === INFO.choice2 || (await stageNow(c, QUEST)) === 70) f.add(`${c.name} chose 2 with ${TSRAZAMI} before any raise and was answered ${r1.info} (the disposition-90 line): another character's raise was this one's`);
  await raise(ctx, c, TSRAZAMI, RAISE.tsrazami);
  await converse(ctx, c, TSRAZAMI, [{ topic: 'dark brotherhood', expectInfo: INFO.menu }, { choice: 2, expectInfo: INFO.choice2 }]);
  await reaches(c, QUEST, 70, `${TSRAZAMI}'s choice 2 (INFO ${INFO.choice2})`);
  await go(ctx, c, TSRAZAMI, 'hall', ENO);
  await converse(ctx, c, ENO, [{ topic: 'dark brotherhood', expectInfo: INFO.paid }], { side });
  await reaches(c, QUEST, 100, `Eno's hand-in (INFO ${INFO.paid})`);
  await ctx.sleep(2_000);
  for (const [i, [id, n]] of SCROLLS.entries()) assert.equal((await countOf(c, id)) - scrolls0[i], n, `${c.name}: ${n} ${id} were not given once`);
  ctx.log(`ok: ${c.name} played the Dark Brotherhood contact chain (10, 50, 70, 100) and has the scrolls`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('3,-12')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'dbc', CELL);

  // --- 1. members.
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(ENO), 180_000, `${c.name} sees ${ENO} in "${CELL}"`);
    assert.equal(await stageNow(c, QUEST), null, `${c.name} already has ${QUEST}`);
    await seamRank(ctx, c, 'morag tong', RANK, 'the contact lines want a member of some standing; s485/s494 play the joins and rank-ups');
  }

  // --- 2-3. A's whole chain, B waiting in the hall.
  const b0 = await snapshotOf(b, WATCH);
  await chain(ctx, a, 0, f);
  f.add(sameAs(b0, await snapshotOf(b, WATCH), 'B', 'A played the whole contact chain'));
  const scrollsA = await Promise.all(SCROLLS.map(([id]) => countOf(a, id)));

  // --- 4. B's chain: the same lines for B on B's own journal and dispositions.
  await chain(ctx, b, Math.PI, f);

  // --- 5. A is as A was; fresh logins.
  if ((await stageNow(a, QUEST)) !== 100) f.add(`B's chain moved A's ${QUEST} to ${await stageNow(a, QUEST)}`);
  for (const [i, [id]] of SCROLLS.entries()) if ((await countOf(a, id)) !== scrollsA[i]) f.add(`A's ${id} count moved from ${scrollsA[i]} to ${await countOf(a, id)} when B played the chain`);
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'dbc', boot);
  const [da, db] = [await stored(ctx, MARKS.a), await stored(ctx, MARKS.b)];
  for (const [c, d] of [[a, da], [b, db]]) {
    assert.equal(await stageNow(c, QUEST), 100, `${c.name} came back with ${QUEST} at ${await stageNow(c, QUEST)}`);
    assert.equal(storedStage(d, QUEST), 100, `the server's record of ${c.name} holds ${QUEST} at ${storedStage(d, QUEST)}`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the Dark Brotherhood contact chain for two players');
  ctx.log("PASS: two players each played the contact chain on their own dispositions and journal; neither's raises, stages or scrolls were the other's, and the records and a relog kept both");
}
