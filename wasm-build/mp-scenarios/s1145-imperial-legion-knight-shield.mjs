// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1145: THE IMPERIAL LEGION'S KNIGHTHOOD FOR TWO PLAYERS: Varus Vatinius's "Lord's Mail" (the
// Lord's Mail, then Chrysamere: IL_KnightShield, the step before the Grandmaster duel s496 plays),
// each on their own. Ticket OT3-1030 (the full-game map's gap "Imperial Legion: middle (the rescues,
// IL_KnightShield, IL_Courtesy)"; docs/FULLGAME-COVERAGE.md). Skeleton: _contract.mjs.
// Two unique artifacts change hands here. Varus keeps each one (AddItem on himself, RemoveItem from
// the player), pays the Lord's Mail with the Order's silver cuirass and 5 reputation, and
// Chrysamere with a rank: each character's artifacts, armor, reputation and rank must be its own.
// The ids, read from Morrowind.esm (pinned by server/test/s1145plan.test.ts), all in Ebonheart,
// Grand Council Chambers:
//   join: SEAM. Imperial Legion rank 8 (1-based; Varus's lines want PC rank >= 7, 0-based) by the
//         faction: hook: the line before (Darius's join and orders, s482; the middle ranks) is not
//         played. Each character is given the join's imperial_chain_cuirass and puts it on (the
//         Legion's uniform: a member out of uniform is turned away, s482).
//   take: Varus, "lord's mail" = 15110249272105531728 (PC Legion rank >= 7): IL_KnightShield 10.
//   work: the Lord's Mail, lords_cuirass_unique (SEAM: given with give:; Furius Acilius in the
//         Ebonheart Underground Caves is not played). "lord's mail" = 3246322653208635335 (holds
//         it) offers 1 / 3; choice 1 = 6618179852210128456: 50, ModPCFacRep 5, the mail leaves,
//         silver_dukesguard_cuirass arrives. "chrysamere" = 31963175611400924827: 60. Chrysamere,
//         claymore_chrysamere_unique (SEAM: given; Draramu Hloran in Abanabi is not played).
//   hand: "chrysamere" = 28657131431411516608 (holds it, >= 50) offers 1 / 2; choice 1 =
//         18533321852598013334: 100, PCRaiseRank, the blade leaves.
// B stands beside A through A's whole errand (not a party): stage 10, no mail, no blade, no silver
// cuirass, its rank and reputation unmoved (beside, on the record, after the relog); then B
// plays its own and A does not move.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the faction: hook's rank is the factions mirror's
// 1-based rank; Varus's out-of-uniform greeting stays away once WearingLegionUni is 1.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, give:, equip:, gvar: fallback). Unrun at
// commit time.
import assert from 'node:assert/strict';
import { STEP, countOf, hasExpr } from './_journey.mjs';
import { stageExpr, stageOf } from './_dialogue.mjs';
import { converse, handOver, run as contract, seam, standingOf, storedStanding } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;

const QUEST = 'il_knightshield', FACTION = 'imperial legion', VARUS = 'varus vatinius';
const MAIL = 'lords_cuirass_unique', BLADE = 'claymore_chrysamere_unique', SILVER = 'silver_dukesguard_cuirass';
export const RANK = 8; // 1-based: Varus's lines want PC rank >= 7 (0-based)
const MARKS = [146, 147];
const before = {};

/** Into the Legion's uniform (s482): the join's cuirass, equipped (LegionUniform OnPCEquip ->
 *  WearingLegionUni 1); the gvar: hook only when the item script did not set it, logged. */
async function dress(ctx, c) {
  if ((await countOf(c, 'imperial_chain_cuirass')) < 1) await handOver(ctx, c, 'imperial_chain_cuirass', 1, "Darius's join gives it (s482); the join is not played");
  await c.cmd('equip:imperial_chain_cuirass:1');
  const worn = await c.waitFor(hasExpr('globalVars', 'WearingLegionUni', 1), 20_000, 'uniform').then(() => true, () => false);
  if (!worn) {
    seam(ctx, c, 'the equipped imperial_chain_cuirass did not set WearingLegionUni 1 (LegionUniform OnPCEquip); set with gvar:');
    await c.cmd('gvar:WearingLegionUni:1');
    await c.waitFor(hasExpr('globalVars', 'WearingLegionUni', 1), 20_000, `${c.name}: WearingLegionUni 1`);
  }
}

async function work(ctx, c, h) {
  const me = h.who === 'a' ? 0 : 1;
  before[h.who] = { rank: (await standingOf(c, FACTION))?.rank, rep: (await standingOf(c, FACTION))?.reputation ?? 0, otherRank: (await standingOf(h.other, FACTION))?.rank, otherRep: (await storedStanding(ctx, MARKS[1 - me], FACTION))?.reputation ?? 0 };
  await handOver(ctx, c, MAIL, 1, 'the Lord\'s Mail from Furius Acilius in the Ebonheart Underground Caves');
  await converse(ctx, c, VARUS, [{ topic: "lord's mail", expectInfo: '3246322653208635335' }, { choice: 1, expectInfo: '6618179852210128456' }]);
  await c.waitFor(stageExpr(QUEST, 50), STEP, `${c.name}: the Lord's Mail did not write ${QUEST} 50 (engine ${JSON.stringify(await stageOf(c, QUEST))})`);
  await ctx.sleep(2_000);
  assert.equal(await countOf(c, MAIL), 0, `${c.name}: Varus did not take the Lord's Mail`);
  assert.equal(await countOf(c, SILVER), 1, `${c.name}: the Order's silver cuirass did not arrive`);
  assert.equal((await standingOf(c, FACTION))?.reputation, before[h.who].rep + 5, `${c.name}: the Lord's Mail did not pay 5 Legion reputation`);
  assert.equal((await standingOf(c, FACTION))?.rank, before[h.who].rank, `${c.name}: the Lord's Mail moved the rank (the line's PCRaiseRank is commented out)`);
  await converse(ctx, c, VARUS, [{ topic: 'chrysamere', expectInfo: '31963175611400924827' }]);
  await c.waitFor(stageExpr(QUEST, 60), STEP, `${c.name}: "chrysamere" did not write ${QUEST} 60`);
  await handOver(ctx, c, BLADE, 1, 'Chrysamere from Draramu Hloran in Abanabi');
}

async function afterA(ctx, { a, b }) {
  assert.equal((await standingOf(a, FACTION))?.rank, before.a.rank + 1, "A's Chrysamere did not raise A's rank by one");
  assert.equal((await standingOf(b, FACTION))?.rank, before.a.otherRank, "A's promotion moved B's rank");
  for (const item of [MAIL, BLADE, SILVER]) assert.equal(await countOf(b, item), 0, `B holds ${item} after A's errand`);
  let ra = null;
  for (const until = Date.now() + STEP; Date.now() < until && ra?.rank !== before.a.rank + 1; await ctx.sleep(1_000)) ra = await storedStanding(ctx, MARKS[0], FACTION);
  assert.deepEqual([ra?.rank, ra?.reputation], [before.a.rank + 1, before.a.rep + 5], "the server's record of A: rank + 1 and reputation + 5");
  const rb = await storedStanding(ctx, MARKS[1], FACTION);
  assert.deepEqual([rb?.rank, rb?.reputation ?? 0], [before.a.otherRank, before.a.otherRep], "the server's record of B moved with A's knighthood");
  ctx.log(`ok: A rose to rank ${before.a.rank + 1} with +5 reputation and the silver cuirass; B holds none of it`);
}

async function afterRelog(ctx, { a, b }) {
  assert.equal((await standingOf(a, FACTION))?.rank, before.a.rank + 1, "A came back without its promotion");
  assert.equal((await standingOf(b, FACTION))?.rank, before.a.otherRank, "B came back with A's promotion");
  assert.equal(await countOf(a, SILVER), 1, 'A came back without the silver cuirass');
  assert.equal(await countOf(b, SILVER), 0, "B came back with A's silver cuirass");
}

async function afterB(ctx, { a, b }) {
  assert.equal((await standingOf(b, FACTION))?.rank, before.b.rank + 1, "B's Chrysamere did not raise B's rank by one");
  assert.equal((await standingOf(a, FACTION))?.rank, before.b.otherRank, "B's promotion moved A's rank");
  assert.equal(await countOf(a, SILVER), 1, "B's Lord's Mail gave A a second silver cuirass");
  ctx.log('ok: B earned its own knighthood; A unchanged');
}

export default (ctx) => contract(ctx, {
  tag: 'ilk', cell: 'Ebonheart, Grand Council Chambers', mark: MARKS, faction: FACTION,
  dress, afterA, afterRelog, afterB,
  join: { npc: VARUS, seam: RANK, why: "Darius's join and orders (s482) and the middle ranks are not played" },
  take: { npc: VARUS, quest: QUEST, stage: 10, steps: [{ topic: "lord's mail", expectInfo: '15110249272105531728' }] },
  work,
  hand: { npc: VARUS, stage: 100, takes: [[BLADE, 1]], steps: [{ topic: 'chrysamere', expectInfo: '28657131431411516608' }, { choice: 1, expectInfo: '18533321852598013334' }] },
});
