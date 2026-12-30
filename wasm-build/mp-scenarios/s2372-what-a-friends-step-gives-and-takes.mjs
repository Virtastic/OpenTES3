// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2372: WHAT A FRIEND'S STEP GIVES ME AND WHAT IT TAKES FROM ME: [rules] partyHoldSteps = true and helperGold = "step".
//   160401. Findings 1604 and 1622 (OT3-3321, OT3-3430). A is ahead; B stands beside A, has met Adusamsi Assurnarairan (IC27_Oracle_A 10) and was never sent there by Lalatia Varian.
//           A gives Adusamsi the ring and hears the goodbye (40). ON: B stays at 10, is sent by Lalatia afterwards (IC27_Oracle 1), frees Adusamsi in B's own story (40) and is thanked (50).
//           OFF: B is credited 40, and Lalatia never speaks of the errand again. With it, by the journal alone: BM_CursedCaptain 40 (it shuts BM_SadSeer) and BM_Draugr 100 (it shuts BM_CariusGone).
//   179701. Finding 1797 (OT3-3029). Three friends each take one quest within a minute. ON: 40 gold for each. OFF: 80, once for every friend who takes it.
// THE CONTROL: each part is played with the switch off first; when that does not show what is said under OFF, the part is NOT JUDGED. 160401 has two other friends for it, since a journal does not go
// back; 179701 the same three with another quest.
// HOOKED (logged as SEAM): the career before (s1144, s1416), the ring (Llaren Terano is not fought), Bloodmoon's steps, the three takers' step, the trips, more health.
// THE SWITCHES ARE ON ot3-jan-quest AND NOT YET HERE: until then each part is a SKIP, and NOT JUDGED when it is named (S2372_ONLY=179701).
// NOT PLAYED: Geilir's and Tharsten Heart-Fang's own talks (their steps are held by the same list; heldsteps1604.test.ts), a mentor's 20 gold on top.
// Pinned to the retail files by server/test/s2372plan.test.ts. RETAIL DATA with Bloodmoon + phase tables + managed peer + TEST_HOOKS. A guess from s1416 and s2362: 9 and 4 minutes. Unrun at commit time.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, partyUp, standingExpr } from './_phase.mjs';
import { LONG, countOf, give } from './_journey.mjs';
import { besideNpc, goTo } from './_mq.mjs';
import { seamRank } from './_contract.mjs';
import { converse, reaches, stageByHook, stageNow } from './_trib.mjs';
import { inTree, players, runParts, strong, tablesEnv } from './_parts.mjs';
import { control, rulesOff, turn } from './_switch.mjs';

export const HOLD = [['rules', 'partyHoldSteps', 'false', 'true']], GOLD = [['rules', 'helperGold', '"friend"', '"step"']];
export const managedPeer = true;
export const serverRules = `${SCRIPT_CLASSES_RULES}\n[rules]\npartyCredit = "adjacent"\n${rulesOff([...HOLD, ...GOLD])}`;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  160401: 'a step that would shut another quest of mine waits for me, and I can still play that quest',
  179701: 'three friends take a quest together and each is paid once for helping',
};
export const NEEDS = { 160401: ['server/src/core/quests.ts', "'ic27_oracle_a:40': ["], 179701: ['server/src/core/helperrewards.ts', 'this.d.oncePerStep'] };
export const { ORDER, EXTRA } = inTree([160401, 179701], NEEDS);
export const LIMIT_MS = { 160401: 14 * 60_000, 179701: 7 * 60_000 };
export const timeoutMs = 24 * 60_000;

export const RING = "adusamsi's_ring";
export const LALATIA = { who: 'lalatia varian', cell: 'Ebonheart, Imperial Chapels', at: [49, -376, 22], sends: '844813578620715410', thanks: '55971413168782832' };
export const ADA = { who: 'adusamsi assurnarairan', cell: 'Rotheran, Arena', at: [1029, 34, -681], bye: '2359534103050821244' };
/** What both have behind them, so that Lalatia's next word is the errand (s1416, oracleheld3430.test.ts). */
export const BEFORE = [['ic0_maran_token', 5], ['ic0_stendarr_token', 5], ['ic0_septim_token', 5], ['ic0_akatosh_token', 5], ['ic25_jonhawker', 50], ['ic26_amanin', 50], ['ic27_oracle_a', 10]];
/** [quest, where both stand, A's next step, the quest it would shut, B's step of that one]. */
export const SHUTS = [['bm_cursedcaptain', 30, 40, 'bm_sadseer', 10], ['bm_draugr', 85, 100, 'bm_cariusgone', 30]];
export const TAKEN = { off: ['ms_lookout', 10], on: ['ms_fargothring', 10] }, PAID = 40;
const CHAPEL = besideNpc(LALATIA.cell, LALATIA.at), ARENA = besideNpc(ADA.cell, ADA.at);

/** Two friends; A does the steps; what B's journal says of each of them 12 s later. */
async function aheadOfB(ctx, P, tag) {
  return await P.setup(`${tag}: A is ahead of B`, async () => {
    const { cs: [a, b] } = await players(ctx, P, tag, LALATIA.cell);
    await strong(ctx, P, [a, b], 5); // the arena is hostile
    for (const c of [a, b]) {
      await seamRank(ctx, c, 'imperial cult', 4, 's1144 plays the ranks');
      for (const [q, i] of BEFORE) await stageByHook(ctx, c, q, i, 'the errands before are played in s1416');
      for (const [q, at] of SHUTS) await stageByHook(ctx, c, q, at, 'the way to this step is not played');
      await give(ctx, c, RING);
    }
    await stageByHook(ctx, a, 'ic27_oracle', 1, 'A was sent, on an evening without B');
    for (const [, , past, other, short] of SHUTS) { await stageByHook(ctx, a, other, past === 40 ? 40 : 100, 'A has done the other quest'); await stageByHook(ctx, b, other, short, 'B has not'); }
    await partyUp(ctx, a, [[b, `${tag}-b`]]);
    for (const [i, c] of [a, b].entries()) await goTo(ctx, c, ARENA, 'the way to Rotheran is not played', { via: LALATIA.who, i });
    for (const c of [a, b]) await c.waitFor(standingExpr(ADA.who), LONG, `${c.name} sees ${ADA.who}`);
    await converse(ctx, a, ADA.who, [{ greets: ADA.bye }]);
    await reaches(a, 'ic27_oracle_a', 40, 'the ring given to Adusamsi');
    for (const [q, , next] of SHUTS) await stageByHook(ctx, a, q, next, "A's next step");
    await ctx.sleep(12_000);
    const got = { ic27_oracle_a: await stageNow(b, 'ic27_oracle_a') };
    for (const [q] of SHUTS) got[q] = await stageNow(b, q);
    ctx.log(`   ${tag}: B's journal: ${JSON.stringify(got)}`);
    return { a, b, got };
  });
}
/** Three friends take `quest`; what each has been paid. */
async function allTake(ctx, cs, [quest, stage]) {
  const had = [];
  for (const c of cs) had.push(await countOf(c, 'gold_001'));
  for (const c of cs) { await stageByHook(ctx, c, quest, stage, 'the giver is not visited'); await ctx.sleep(3_000); }
  await ctx.sleep(10_000);
  const paid = [];
  for (const [i, c] of cs.entries()) paid.push(await countOf(c, 'gold_001') - had[i]);
  ctx.log(`   ${quest} ${stage}, taken by ${cs.length}: paid ${paid.join(', ')}`);
  return paid;
}

export const PARTS = {
  async 160401(ctx, P) {
    await P.setup('the switch off', () => turn(ctx, HOLD, false));
    const first = await aheadOfB(ctx, P, 's72carried');
    await control(P, 'B is carried over all three', () => (first.got.ic27_oracle_a === 40 && SHUTS.every(([q, , next]) => first.got[q] === next)) || JSON.stringify(first.got));
    await P.setup('two others, with the switch on', async () => { for (const x of [first.a, first.b]) { P.off(x); await x.close(); } await turn(ctx, HOLD, true); });
    const { a, b, got } = await aheadOfB(ctx, P, 's72held');
    for (const [q, at, next, other] of SHUTS) if (got[q] !== at) P.fault(`B is at ${q} ${got[q]} by A's ${next}, and ${other} is shut for B`);
    assert.equal(got.ic27_oracle_a, 10, `B, whom nobody has sent, was credited the goodbye: Lalatia never speaks of the errand to B`);
    // B plays it alone, in B's own story.
    await P.setup('B back to the chapels', () => goTo(ctx, b, CHAPEL, 'the way back is not played'));
    await converse(ctx, b, LALATIA.who, [{ greets: LALATIA.sends }]);
    await reaches(b, 'ic27_oracle', 1, 'Lalatia sends B');
    await P.setup('A away, B to the arena', async () => { // in A's story Adusamsi is gone
      await goTo(ctx, a, CHAPEL, 'B goes alone');
      await goTo(ctx, b, ARENA, 'the way to Rotheran is not played', { via: LALATIA.who });
    });
    assert.ok(await b.waitFor(standingExpr(ADA.who), LONG, 'there').then(() => true, () => false), 'Adusamsi is gone for B, who has just been sent');
    await converse(ctx, b, ADA.who, [{ greets: ADA.bye }]);
    await reaches(b, 'ic27_oracle_a', 40, 'the ring given by B');
    await P.setup('B back once more', () => goTo(ctx, b, CHAPEL, 'the way back is not played'));
    await converse(ctx, b, LALATIA.who, [{ greets: LALATIA.thanks }]);
    await reaches(b, 'ic27_oracle', 50, "Lalatia's thanks");
  },
  async 179701(ctx, P) {
    const cs = await P.setup('three friends', async () => {
      await turn(ctx, GOLD, false);
      const { cs: all } = await players(ctx, P, 's72gold', LALATIA.cell, 3);
      await partyUp(ctx, all[0], [[all[1], 's72gold-b'], [all[2], 's72gold-c']]);
      await ctx.sleep(3_000);
      return all;
    });
    await control(P, 'each is paid for every friend who takes it', async () => { const p = await allTake(ctx, cs, TAKEN.off); return p.every((n) => n === 2 * PAID) || `paid ${p.join(', ')}`; });
    await P.setup('the switch on', () => turn(ctx, GOLD, true, cs));
    const paid = await allTake(ctx, cs, TAKEN.on);
    assert.deepEqual(paid, [PAID, PAID, PAID], 'each of the three is paid once for a quest they all took');
  },
};
export const LOOKS = {
  160401: [['ic27_oracle', 'ic27_oracle_a', ...SHUTS.map(([q]) => q)], [ADA.who], /party_credit|party_behind|held|oracle/i],
  179701: [[TAKEN.off[0], TAKEN.on[0]], [], /helper_reward|party_credit/i],
};

export default (ctx) => runParts(ctx, '1,-13', { id: 's2372', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2372_ONLY);
