// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s406: ONE FRIEND AHEAD, ONE BEHIND, THE SAME QUEST, ONE PARTY (OT3-432; the audit's missing
// scenario 12, finding SO2; package N03). s198 proved party credit when the member behind was
// exactly one stage back. The rule since bf70b606 ([rules] partyCredit = "adjacent") is narrower
// on purpose: copying a stage NUMBER to a member who skipped stages gives them a journal that
// disagrees with their world (the skipped stages' items, globals and NPC facts never happened
// for them), so only a member at the stage right before is moved up.
//
// The quest is MS_Lookout ("Fargoth's Hiding Place"), whose scanned stage list is
// [10, 20, 30, 40, 100] (phase-quests.json from Morrowind.esm). A is ahead (30), B behind (10).
// PROVES:
//   1. A advances 30 -> 40. B is two stages back (20 and 30 skipped): B's journal STAYS at 10,
//      the server logs quest.party_credit_gap {have: 10, index: 40, skipped: [20, 30]} naming B,
//      logs no quest.party_credit for B, tells B in chat to catch up, and pays B as a helper
//      (HELPER_GOLD 40, party.helper_reward).
//   2. B catches up alone (20, 30, 40 on B's own journal): none of B's writes moves A, who is
//      ahead of each of them.
//   3. A advances 40 -> 100 with B at 40, the stage right before: B's OWN engine journal moves to
//      100 (quest.party_credit for B), and B is not also paid for that stage.
// Journal writes are the quest: hook (the engine's own setJournalIndex -> onQuestUpdate ->
// JournalEntry path, s197/s198); no dialogue is driven (no hook can click a topic yet).
//
// SERVER CONFIG: [rules] partyCredit = "adjacent" (the shipped default, written out so the
// scenario says what it tests) and the scanner's real phase tables (OMW_PHASE_TABLES from
// _phase.mjs realTables(), or HARNESS_PHASE_TABLES): WITHOUT A STAGE TABLE THE RULE CANNOT TELL
// and credits as "any", so the scenario fails early, by name, when the server loaded none.
// No sim peer is needed (journals and party credit are the server's and the clients').
//
// ASSUMPTIONS ONLY A RUN CAN CONFIRM (written without a harness run):
//   - the server's stage list for ms_lookout is the scanner's [10,20,30,40,100] (checked against
//     the tables generated from this machine's Morrowind.esm on 2026-11-12);
//   - two fresh characters standing where they spawn in Seyda Neen are co-present for credit
//     (partyNear) and a short walk counts as "at the keyboard" (presentForCredit);
//   - the server's catch-up line reaches the chatLog mirror on B (ChatMessage channel "server").
// RETAIL DATA REQUIRED (the quest and the tables are Morrowind.esm's).
import assert from 'node:assert/strict';
import { RETAIL, BOOT, STEP, partyUp, realTables, srvEvents, tablesNote, waitSrv } from './_phase.mjs';
import { countOf, withEvidence } from './_journey.mjs';

export const serverRules = 'partyCredit = "adjacent"';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;

const QUEST = 'ms_lookout';
const GOLD = 'gold_001';
const HELPER_GOLD = 40; // core/helperrewards.ts
const SETTLE_MS = 5_000; // proving that NOTHING arrives

const stageExpr = (stage) =>
  `Object.entries(JSON.parse(window.omw.state.journalEngine||"{}")).some(([k,v])=>k.toLowerCase()===${JSON.stringify(QUEST)}&&v===${Number(stage)})`;
const stageOf = async (c) => {
  for (const [k, v] of Object.entries(JSON.parse(await c.eval('window.omw.state.journalEngine||"{}"')))) if (k.toLowerCase() === QUEST) return v;
  return undefined;
};
const forQuest = (e) => String(e.questId ?? '').toLowerCase() === QUEST;
const names = (e, label) => String(e.to ?? e.helper ?? '').toLowerCase().includes(label);

async function write(c, stage) {
  await c.cmd(`quest:${QUEST}:${stage}`);
  await c.waitFor(stageExpr(stage), STEP, `${c.name}'s own engine journal reached ${QUEST} ${stage}`)
    .catch(async (e) => { throw new Error(`${e.message}\n${c.name}'s journalEngine: ${String(await c.eval('window.omw.state.journalEngine||"{}"')).slice(0, 300)}`); });
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const a = await ctx.launchClient('ahead', '', BOOT);
  const b = await ctx.launchClient('behind', '', BOOT);
  const pair = [a, b];
  for (const c of pair) await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name} consumed JournalSync`);

  // The rule needs the stage list: say so now rather than fail three steps later on "B moved".
  const eff = srvEvents(ctx, 'content_table.phase_ref_effects').at(-1);
  assert.ok(eff && Number(eff.quests) > 0, `the server loaded no quest stage table (content_table.phase_ref_effects: ${JSON.stringify(eff ?? null)}): `
    + `partyCredit = "adjacent" then credits as "any". Is OMW_PHASE_TABLES / HARNESS_PHASE_TABLES set?${tablesNote(ctx)}`);

  // Stages BEFORE the party exists, so these writes credit and pay nobody (s198).
  await write(a, 30);
  await write(b, 10);
  await partyUp(ctx, a, [[b, 'behind']]);
  // Both at the keyboard (creditParty skips a member idle past PARTY_CREDIT_AFK_MS).
  for (const c of pair) await c.walk(0, 1, 800, 10).catch((e) => ctx.log(`note: ${c.name}'s presence walk did not cover ground (${String(e.message).split('\n')[0]})`));
  await ctx.sleep(3_000); // the party and both poses are the server's before the first credited write
  ctx.log('ok: A at 30, B at 10, partied and co-present');

  // --- 1. A moves on; B is two stages back.
  const goldB0 = await countOf(b, GOLD);
  const gapsBefore = srvEvents(ctx, 'quest.party_credit_gap').filter(forQuest).length;
  await write(a, 40);
  await withEvidence(ctx, pair, /quest\.party_credit|party\.helper_reward|quest\.dropped|quest\.journal_regress|party\.(anchor|lead)_away/, async () => {
    const gap = await waitSrv(ctx, 'quest.party_credit_gap', (es) => es.filter(forQuest).slice(gapsBefore).find((e) => Number(e.index) === 40 && names(e, 'behind')), STEP,
      'the server withheld stage 40 from B and logged why (quest.party_credit_gap): is B co-present and active, and is the rule "adjacent"?');
    ctx.log(`server: ${JSON.stringify(gap)}`);
    assert.equal(Number(gap.have), 10, `the gap line has B at ${gap.have}, not 10`);
    assert.deepEqual((gap.skipped ?? []).map(Number), [20, 30], `the stages B would have skipped are ${JSON.stringify(gap.skipped)}, expected [20, 30] (the scanned list is [10,20,30,40,100])`);
    await ctx.sleep(SETTLE_MS);
    assert.equal(await stageOf(b), 10, `B's journal moved to ${await stageOf(b)} although B skipped stages 20 and 30 (partyCredit = "adjacent")`);
    assert.equal(srvEvents(ctx, 'quest.party_credit').filter((e) => forQuest(e) && names(e, 'behind')).length, 0, 'the server credited B a stage it also logged as a gap');
    // Told, and paid as a helper instead.
    await b.waitFor('String(window.omw.state.chatLog||"").indexOf("Catch up on your own") >= 0', STEP, 'B was told in chat to catch up on their own (the server line)');
    let goldB1 = goldB0;
    for (const until = Date.now() + STEP; Date.now() < until && goldB1 - goldB0 < HELPER_GOLD; await ctx.sleep(1_000)) goldB1 = await countOf(b, GOLD);
    assert.equal(goldB1 - goldB0, HELPER_GOLD, `B, behind with a gap, must be paid the helper gold (${HELPER_GOLD}); got ${goldB1 - goldB0}`);
    assert.ok(srvEvents(ctx, 'party.helper_reward').some((e) => forQuest(e) && Number(e.index) === 40 && names(e, 'behind')), 'no party.helper_reward line for B at stage 40');
  });
  ctx.log('ok: two stages behind: not moved, told why, paid as a helper');

  // --- 2. B catches up alone; A, ahead of every one of B's writes, never moves.
  for (const s of [20, 30, 40]) await write(b, s);
  await ctx.sleep(SETTLE_MS);
  assert.equal(await stageOf(a), 40, `B's own catch-up writes moved A's journal to ${await stageOf(a)}`);
  const goldB2 = await countOf(b, GOLD);
  ctx.log('ok: B caught up to 40 on B\'s own journal; A still at 40');

  // --- 3. the next step is shared: B is at the stage right before.
  await write(a, 100);
  await withEvidence(ctx, pair, /quest\.party_credit|party\.helper_reward|quest\.dropped/, async () => {
    await b.waitFor(stageExpr(100), STEP, "B's own engine journal advanced to 100 by party credit (B was at 40, the stage right before)");
    assert.ok(srvEvents(ctx, 'quest.party_credit').some((e) => forQuest(e) && Number(e.index) === 100 && names(e, 'behind')), 'B\'s journal moved but the server logged no quest.party_credit for it');
    assert.equal(srvEvents(ctx, 'quest.party_credit_gap').filter((e) => forQuest(e) && Number(e.index) === 100).length, 0, 'the adjacent step was logged as a gap');
    await ctx.sleep(SETTLE_MS);
    assert.equal(await countOf(b, GOLD), goldB2, 'B was credited the stage and must not also be paid for it');
    assert.equal(await stageOf(a), 100, 'A lost the stage A wrote');
  });

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: a member with a gap is not moved (told and paid instead); once adjacent, the party\'s next step is theirs too');
}
