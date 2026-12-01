// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1404: THE TELVANNI HORTATOR VOTE COUNT READS EACH CHARACTER'S OWN DEATHS (B7_TelvanniHort).
// Ticket OT3-1054, the highest risk of the Hortator chains. The global script CountTelvanniHortator
// (started by Aryon's greeting 1 once B7_AryonHort >= 50, and by his "telvanni hortator" line) sets
// HortatorVotes from GetDeadCount of Aryon, Dratha, Gothren, Neloth, Therana (and Baladas) and their
// B7_*Hort stages; Gothren counts ONLY dead. Aryon's line 2247352503238118193 (HortatorVotes > 5) then
// writes B7_TelvanniHort 50 and 70 and gives the Hortator's robe. A global that is the WORLD's, or a
// GetDeadCount that is the world's, would let A's kill of Gothren give B the sixth vote. This proves
// the count is each character's own: A (who killed Gothren in A's fork) reads 6, B beside A reads 5.
// The ids, read from Morrowind.esm (pinned by server/test/mqplans.test.ts):
//   0. Start as s1400 (the Urshilaku yurt, marks 1408/1409, A2_6_Incarnate 50 by quest:, SEAMS).
//      Both get B7_AryonHort, B7_DrathaHort, B7_NelothHort and B7_TheranaHort at 50 by quest: (SEAM, logged:
//      the four councillors' own beats are not played). With Baladas (not a councillor: one "for good
//      measure") that is 5 votes each, and Gothren's would make 6.
//   1. ARYON, "Tel Vos, Aryon's Chambers" (SEAM: PositionCell). Both open a conversation: the greeting
//      236115187162469914 starts CountTelvanniHortator. HortatorVotes reads 5 for both. "telvanni
//      hortator" is answered by the empty line 289951909118602595 (B7_AryonHort >= 50, no vote won
//      yet): B7_TelvanniHort unset, no robe.
//   2. GOTHREN, "Tel Aruhn, Upper Tower" (SEAM: PositionCell) with his two dremora guards. A is toughened
//      and kills him through the holder. The server forks the fight into A's phase, A's GetDeadCount of
//      gothren is 1, B's is 0 and Gothren stands on B's screen.
//   3. ARYON again (SEAM: PositionCell). A's greeting restarts the count: HortatorVotes 6 for A, 5 for
//      B (the global is the character's own). "telvanni hortator": A = 2247352503238118193
//      (B7_TelvanniHort 50, 70, the Hortator's robe); B = 289951909118602595 again, no stage, no robe.
//   4. THE SERVER'S RECORDS: A holds HortatorVotes 6 and B7_TelvanniHort 70; B holds 5 and none.
//   5. B'S OWN KILL. B goes back to the tower and kills Gothren in B's own fork (he still stood for B);
//      A's tally stays 1. Back at Aryon: B's greeting counts 6 and "telvanni hortator" now answers B
//      with 2247352503238118193 (B7_TelvanniHort 70, a robe). Fresh logins: both read 70 and their own
//      HortatorVotes.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: HortatorVotes appears in the globals mirror; Aryon's greeting
// 1 is the greeting that opens (no earlier greeting of his passes); a 3-step toughened A outlasts
// Gothren's guards for the one blow of 1000; the script's StopScript clears so the next greeting
// restarts it; the tower and Aryon's chambers take a PositionCell at the placed spot +60 u.
// SERVER CONFIG as s490 (killRules). RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { countOf, mirror, pick, relogFresh } from './_journey.mjs';
import { greet } from './_mq.mjs';
import { RETAIL, answeredBy, askNot, besideNpc, converse, deadCount, forkCount, goTo, killRules, killThrough, privateKill, reach, seam, sees, startPair, stagesAre, storedOf, storedStages, toughenFor } from './_mqk.mjs';
import { realTables } from './_phase.mjs';

export const managedPeer = true;
export const serverRules = killRules;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

const ARYON = 'aryon', GOTHREN = 'gothren';
const ARYON_ROOM = besideNpc("Tel Vos, Aryon's Chambers", [3905.5, 2935.4, 15752]);
const TOWER = besideNpc('Tel Aruhn, Upper Tower', [508, -434, 64]);
const VOTES = ['b7_aryonhort', 'b7_drathahort', 'b7_nelothhort', 'b7_theranahort'];
const Q = 'b7_telvannihort';
const MARKS = [1408, 1409];

/** Every INFO the run clicks or expects (server/test/mqplans.test.ts checks each on the masters). */
export const INFO = {
  greeting: '236115187162469914',
  notYet: '289951909118602595',
  confirmed: '2247352503238118193',
};

const votesOf = async (c) => { const v = pick(await mirror(c, 'globalVars'), 'hortatorvotes'); return v === undefined ? null : Number(v); };
async function votesReach(c, n, what) {
  for (const until = Date.now() + 40_000; Date.now() < until;) { if ((await votesOf(c)) === n) return; await new Promise((r) => setTimeout(r, 1_000)); }
  assert.equal(await votesOf(c), n, `${c.name}: HortatorVotes after ${what} (globals mirror ${JSON.stringify(Object.keys(await mirror(c, 'globalVars')).slice(0, 30))})`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-4,18')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let { a, b, boot } = await startPair(ctx, 'tv', MARKS);
  const both = async (place, why, via) => { await goTo(ctx, a, place, why, { via, i: 0 }); await goTo(ctx, b, place, why, { via, i: 1 }); };

  // --- 0. Four votes each, by seam.
  for (const c of [a, b]) for (const q of VOTES) {
    seam(ctx, c, `${q} 50 by the quest: hook (the councillor's own beat is not played)`);
    await c.cmd(`quest:${q}:50`);
    await reach(c, q, 50, 'the quest: hook');
  }

  // --- 1. Aryon's greeting counts five for each.
  await both(ARYON_ROOM, "the road to Tel Vos is not played", 'sul-matuul');
  for (const c of [a, b]) await sees(c, ARYON, "in Aryon's chambers");
  await greet(ctx, a, ARYON, INFO.greeting);
  await greet(ctx, b, ARYON, INFO.greeting, { side: Math.PI });
  await votesReach(a, 5, "Aryon's greeting");
  await votesReach(b, 5, "Aryon's greeting");
  for (const c of [a, b]) {
    const r = await converse(ctx, c, ARYON, [{ topic: 'telvanni hortator', expectInfo: INFO.notYet }], { side: c === a ? 0 : Math.PI });
    assert.ok(answeredBy(r).includes(INFO.notYet), `${c.name}: Aryon's "telvanni hortator" at 5 votes was INFO ${r.info}, not the empty line ${INFO.notYet}`);
  }
  await stagesAre(a, { [Q]: null }, 'at five votes');
  await stagesAre(b, { [Q]: null }, 'at five votes');
  ctx.log('ok 1: five votes each (HortatorVotes 5), Aryon gives neither the robe');

  // --- 2. A kills Gothren.
  await both(TOWER, "the road to Tel Aruhn is not played", ARYON);
  for (const c of [a, b]) await sees(c, GOTHREN, 'in the upper tower');
  await toughenFor(ctx, a, 3);
  const forks0 = forkCount(ctx);
  const hits = await killThrough(ctx, a, GOTHREN, 1, { budgetMs: 120_000 });
  const fork = await privateKill(ctx, a, [b], GOTHREN, forks0);
  ctx.log(`ok 2: A killed Gothren in ${hits} blow(s) (fork ${fork.id} ${fork.refKey}); B's tally is 0 and he stands for B`);

  // --- 3. The recount: A 6, B 5.
  await both(ARYON_ROOM, 'back to Aryon', 'ex_t_door_01');
  await greet(ctx, a, ARYON, INFO.greeting);
  await greet(ctx, b, ARYON, INFO.greeting, { side: Math.PI });
  await votesReach(a, 6, "Aryon's greeting after A's kill of Gothren");
  await ctx.sleep(3_000);
  assert.equal(await votesOf(b), 5, "B's HortatorVotes is not 5: A's kill of Gothren (or A's count) reached B's global");
  await converse(ctx, a, ARYON, [{ topic: 'telvanni hortator', expectInfo: INFO.confirmed }]);
  await reach(a, Q, 50, "Aryon's confirmation");
  assert.ok(await countOf(a, 'hortatorrobe') >= 1, "A: the Hortator's robe did not arrive");
  const rb = await askNot(ctx, b, ARYON, 'telvanni hortator', [INFO.confirmed]);
  assert.ok(answeredBy(rb).includes(INFO.notYet), `B: Aryon answered "telvanni hortator" with INFO ${rb.info}, not the empty line ${INFO.notYet}`);
  assert.equal(await countOf(b, 'hortatorrobe'), 0, 'B holds the Hortator robe A earned');
  await stagesAre(b, { [Q]: null }, "A's confirmation");
  assert.equal(await votesOf(b), 5, "B's HortatorVotes moved after B's own ask");
  ctx.log('ok 3: A counted 6 and was confirmed (B7_TelvanniHort, the robe); B, beside A, counted 5 and was not');

  // --- 4. The server's records.
  await ctx.sleep(8_000);
  const [sa, sb] = [await storedOf(ctx, MARKS[0]), await storedOf(ctx, MARKS[1])];
  assert.ok(Number(pick(sa.journal ?? {}, Q) ?? 0) >= 50, `A's stored ${Q} is ${pick(sa.journal ?? {}, Q) ?? null}`);
  storedStages(sb, { [Q]: null }, 'B');
  assert.equal(Number(pick(sa.globals ?? {}, 'hortatorvotes')), 6, "A's stored HortatorVotes");
  assert.equal(Number(pick(sb.globals ?? {}, 'hortatorvotes')), 5, "B's stored HortatorVotes");
  ctx.log("ok 4: the server's records hold A at 6 votes and confirmed, B at 5 and unconfirmed");

  // --- 5. B's own kill.
  await both(TOWER, 'back to the tower for B', ARYON);
  for (const c of [a, b]) await sees(c, GOTHREN, 'in the upper tower (he stands for B)');
  await toughenFor(ctx, b, 3);
  const forksB = forkCount(ctx);
  const hitsB = await killThrough(ctx, b, GOTHREN, 1, { budgetMs: 120_000 });
  await privateKill(ctx, b, [], GOTHREN, forksB);
  assert.equal(await deadCount(a, GOTHREN), 1, "A's tally of Gothren moved with B's kill");
  await both(ARYON_ROOM, 'back to Aryon', 'ex_t_door_01');
  await greet(ctx, b, ARYON, INFO.greeting, { side: Math.PI });
  await votesReach(b, 6, "Aryon's greeting after B's own kill");
  await converse(ctx, b, ARYON, [{ topic: 'telvanni hortator', expectInfo: INFO.confirmed }], { side: Math.PI });
  await reach(b, Q, 50, "Aryon's confirmation of B");
  assert.ok(await countOf(b, 'hortatorrobe') >= 1, "B: the Hortator's robe did not arrive");
  ctx.log(`ok 5: B killed Gothren in B's own fork (${hitsB} blow(s)), counted 6 and was confirmed; A's tally stayed 1`);

  // --- 6. Fresh logins.
  await ctx.sleep(6_000);
  a = await relogFresh(ctx, a, 'tv-a', boot);
  b = await relogFresh(ctx, b, 'tv-b', boot);
  for (const c of [a, b]) {
    const v = Number(pick(await mirror(c, 'journalEngine'), Q) ?? 0);
    assert.ok(v >= 50, `${c.name}'s ${Q} is ${v} after the relog`);
    assert.equal(await votesOf(c), 6, `${c.name}'s HortatorVotes after the relog`);
  }
  ctx.log('ok 6: both came back confirmed with their own 6 votes');

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log("PASS: the Telvanni vote count is each character's own: Gothren's death counted for A alone (6 vs 5) until B killed him too");
}
