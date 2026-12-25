// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s437: ONE AHEAD, ONE BEHIND, IN A PARTY. Two friends are at different points of the same
// quests. In a party the member behind sees the anchor's world, is moved up only one step at
// a time, and is never handed a stage whose in-between steps they skipped. Ticket OT3-432
// (audit player-journey-and-test-coverage.md, missing scenario #12); the adjacent-credit rule
// of 3b044d07 ([rules] partyCredit = "adjacent"); OT3-273 (a party sees the anchor's world).
// s208 proves the party world with a private KILL; s198 proves party credit under the old
// "any" rule. Neither has a member who is behind on a quest whose stage REMOVED an NPC, and
// nothing exercised the adjacent rule in a browser.
//
// Three quests, on the scanner's real stage lists (HARNESS_PHASE_TABLES or built from
// play/mwdata; each list is checked at run time):
//   ms_nuccius  [1, 100]             A (ahead) at 100: Vodunius Nuccius is disabled for A.
//                                    B (behind) at 1: he still stands for B.
//   ms_lookout  [10, 20, 30, 40, 100] both at 10.
//   fg_rathunt  [10, 50, 100, ...]   A at 50, B at 10.
// What it proves:
//   1. THE ANCHOR'S WORLD. A invites B (A leads and is the anchor). B, co-present, follows A's
//      world: Vodunius is gone on B's screen too (server: phase.party_shift for B, reason
//      joined). B's own journal still reads ms_nuccius 1: seeing A's world is not credit.
//   2. ADJACENT CREDIT. A advances ms_lookout 10 -> 20. B was at the stage just before, so B's
//      own journal moves to 20 (server: quest.party_credit) and B is NOT paid for it.
//   3. NO SKIPPED STAGE. A advances fg_rathunt 50 -> 100. B is at 10 and stage 50 lies between:
//      B's journal stays at 10 (server: quest.party_credit_gap naming the skipped stage 50),
//      B is told in chat to catch up, and is paid as a helper (40 gold).
//   4. BACK TO ONE'S OWN WORLD. B leaves the party: Vodunius stands on B's screen again; he is
//      still gone on A's. B keeps ms_lookout 20 (credit is the character's) and ms_nuccius 1.
//   5. THE LEADER LOGS OUT (finding 1187, OT3-2541; its own line: VERDICT 1187). B joins A once more and sees A's world; A's tab
//      closes: Vodunius stands on B's screen again though B never left the place, and B's journal has not moved. Before the
//      fix he stayed away until B went off and came back.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the quest: hook's write of ms_nuccius 100 makes A's engine (or the setenabled: hook, as
//     s206) disable Vodunius and the server captures it as A's fact on the real tables.
//   - both players count as present and at the keyboard for credit (each walks a step first,
//     as s198 does; no window is open).
//   - helper gold is the flat 40 (helperrewards.ts HELPER_GOLD) with both characters level 1.
// SERVER CONFIG: the scanner's real phase tables (OMW_PHASE_TABLES); [rules] partyCredit is
// left at its default ("adjacent") and asserted through its effect.
// RETAIL DATA + a simulating sim peer + an engine baked with TEST_HOOKS=1. Unrun at commit time.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { RETAIL, SEYDA, STEP, VODUNIUS, goneExpr, partyUp, realTables, seydaPair, srvEvents, standingExpr, waitSrv, acctName } from './_phase.mjs';
import { GOLD, LONG, countOf, countUntil, hasExpr, partySizeExpr, stageOf } from './_journey.mjs';
import { verdicts } from './_verdicts.mjs';

export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
const HELPER_GOLD = 40; // core/helperrewards.ts
const NUCCIUS = VODUNIUS.quest, LOOKOUT = 'ms_lookout', RATS = 'fg_rathunt';
const V = VODUNIUS.id;

async function setStage(c, quest, stage) {
  await c.cmd(`quest:${quest}:${stage}`);
  await c.waitFor(hasExpr('journalEngine', quest, stage), STEP, `${c.name}: the journal never read ${quest} ${stage} (quest: hook)`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  // The stage lists the adjacent rule will use, as the server builds them (phase-quests.json).
  const quests = JSON.parse(readFileSync(join(realTables(), 'phase-quests.json'), 'utf8'));
  const stages = (q) => quests[q]?.stages ?? [];
  assert.deepEqual(stages(LOOKOUT).filter((s) => s > 10 && s < 20), [], `SCENARIO ASSUMPTION: ${LOOKOUT} has a stage between 10 and 20 in the scanned list ${JSON.stringify(stages(LOOKOUT))}`);
  assert.ok(stages(LOOKOUT).includes(10) && stages(LOOKOUT).includes(20), `SCENARIO ASSUMPTION: ${LOOKOUT} stages are ${JSON.stringify(stages(LOOKOUT))}`);
  assert.ok(stages(RATS).some((s) => s > 10 && s < 100), `SCENARIO ASSUMPTION: ${RATS} has no stage between 10 and 100 in the scanned list ${JSON.stringify(stages(RATS))}`);

  const [a, b] = await seydaPair(ctx, ['ab-a', 'ab-b']);
  const nameB = acctName(ctx, 'ab-b');
  for (const c of [a, b]) await c.waitFor(standingExpr(V), LONG, `${c.name} sees ${V} standing at the start`);

  // --- before the party: who is where (these writes credit and pay nobody).
  await setStage(a, NUCCIUS, 100);
  try { await a.waitFor(goneExpr(V), 15_000, 'voduniusscript disabled him on A'); }
  catch { await a.cmd(`setenabled:${V}:0`); await a.waitFor(goneExpr(V), STEP, `${V} never left A's screen at ${NUCCIUS} 100`); }
  await setStage(b, NUCCIUS, 1);
  await setStage(a, LOOKOUT, 10); await setStage(b, LOOKOUT, 10);
  await setStage(a, RATS, 50); await setStage(b, RATS, 10);
  await ctx.sleep(5_000); // journals and A's fact are on the server
  assert.equal(await b.eval(standingExpr(V)), true, `${V} is gone on B's screen before any party: A's quest step changed B's world`);

  // --- 1. the party: B follows A's world.
  await partyUp(ctx, a, [[b, 'ab-b']]);
  await waitSrv(ctx, 'phase.party_shift', (es) => es.find((e) => String(e.name).toLowerCase() === nameB.toLowerCase() && e.reason === 'joined'), STEP,
    "the server never shifted B into the anchor's world (phase.party_shift reason joined)");
  await b.waitFor(goneExpr(V), STEP, `B, following the anchor A, still sees ${V}: the party does not show the anchor's facts`);
  assert.equal(await stageOf(b, NUCCIUS), 1, `seeing the anchor's world moved B's own journal (${NUCCIUS} is ${await stageOf(b, NUCCIUS)})`);
  ctx.log(`ok: in A's party B sees A's world (${V} gone) and keeps its own journal`);
  for (const c of [a, b]) await c.walk(0, 1, 800, 10).catch(() => {}); // at the keyboard, for credit
  await ctx.sleep(2_000);

  // --- 2. adjacent credit.
  let goldB = await countOf(b, GOLD);
  const credits0 = srvEvents(ctx, 'quest.party_credit').length;
  await setStage(a, LOOKOUT, 20);
  await b.waitFor(hasExpr('journalEngine', LOOKOUT, 20), STEP,
    `B, at the stage just before, was not moved up to ${LOOKOUT} 20 (gaps logged: ${JSON.stringify(srvEvents(ctx, 'quest.party_credit_gap').slice(-2))})`);
  assert.ok(srvEvents(ctx, 'quest.party_credit').length > credits0, 'B moved up but the server logged no quest.party_credit');
  await ctx.sleep(3_000);
  assert.equal(await countOf(b, GOLD), goldB, 'B was credited the stage and also paid for it');
  ctx.log('ok: the adjacent member was moved up one stage, unpaid');

  // --- 3. no skipped stage.
  const gaps0 = srvEvents(ctx, 'quest.party_credit_gap').length;
  await setStage(a, RATS, 100);
  const gap = await waitSrv(ctx, 'quest.party_credit_gap', (es) => es.length > gaps0 && es.at(-1), STEP,
    `the server logged no quest.party_credit_gap for B (at ${RATS} 10 while the party reached 100)`);
  ctx.log(`gap: ${JSON.stringify(gap)}`);
  assert.equal(String(gap.questId).toLowerCase(), RATS, `the gap names ${gap.questId}`);
  assert.ok((gap.skipped ?? []).includes(50), `the gap does not name the skipped stage 50: ${JSON.stringify(gap.skipped)}`);
  await b.waitFor(`/behind on/i.test(String(window.omw.state.lastChat||"") + String(window.omw.state.chatLog||""))`, STEP, 'B was not told to catch up (no server chat line in the lastChat / chatLog mirrors)');
  const paid = await countUntil(ctx, b, GOLD, (n) => n >= goldB + HELPER_GOLD, STEP);
  assert.equal(paid - goldB, HELPER_GOLD, `B, too far behind to be credited, should be paid as a helper (${HELPER_GOLD}); got ${paid - goldB}`);
  await ctx.sleep(3_000);
  assert.equal(await stageOf(b, RATS), 10, `B was handed ${RATS} ${await stageOf(b, RATS)} over the skipped stage 50`);
  ctx.log('ok: the member two stages behind kept their stage, was told, and was paid as a helper');

  // --- 4. B leaves: back to B's own world.
  await b.cmd('social:PartyLeave:');
  await b.waitFor(partySizeExpr(0), STEP, 'B is still in the party after PartyLeave');
  await b.waitFor(standingExpr(V), STEP, `back in its own world B does not see ${V} standing again`);
  assert.equal(await a.eval(goneExpr(V)), true, `${V} came back on A's screen when B left`);
  assert.equal(await stageOf(b, LOOKOUT), 20, 'B lost the credited stage on leaving the party');
  assert.equal(await stageOf(b, NUCCIUS), 1, `B's ${NUCCIUS} moved`);
  ctx.log('ok: B is back in their own world after leaving');

  // --- 5. the leader logs out beside B.
  let errsA = [];
  const v = verdicts(ctx, { 1187: "the leader logs out and the friend has their own world back at once" });
  await v.play(async () => {
    await v.need("B in A's world once more", async () => {
      await partyUp(ctx, a, [[b, 'ab-b']]);
      await b.waitFor(goneExpr(V), STEP, `B, back in A's party, still sees ${V}`);
      await ctx.sleep(3_000);
    });
    await v.beat([1187], `${V} after A's tab closed`, async () => {
      const cell = String(await b.eval('window.omw.state.cell||""')), t0 = Date.now();
      errsA = a.luaErrors();
      a.close();
      await waitSrv(ctx, 'phase.party_shift', (es) => es.filter((e) => String(e.name).toLowerCase() === nameB.toLowerCase() && e.viewing === 'own' && Date.parse(e.ts) >= t0)[0],
        120_000, 'the server never gave B their own world back');
      await b.waitFor(standingExpr(V), 15_000, `the leader is gone and ${V} is still missing on B's screen`);
      assert.equal(String(await b.eval('window.omw.state.cell||""')), cell, 'B changed cells: that alone would bring him back');
      assert.equal(await stageOf(b, NUCCIUS), 1, `B's ${NUCCIUS} moved`);
    });
  });
  const errs = errsA.concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log("PASS: the member behind saw the anchor's world, was credited one adjacent stage, never a skipped one, and got its own world back on leaving");
}
