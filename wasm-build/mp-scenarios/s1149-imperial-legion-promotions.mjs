// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1149: THE IMPERIAL LEGION'S PROMOTIONS FOR TWO PLAYERS: General Darius's real "advancement",
// each step paid in the Legion's armor for the rank it leaves (the shield, then the cuirass), each
// character on its own. Ticket OT3-1030 (the full-game map's gaps "Imperial Legion: middle" and
// "Rank-ups: none"; docs/FULLGAME-COVERAGE.md). s1144 is the same proof for the Imperial Cult.
// The Legion's "advancement" lines are said by any Legion officer of rank >= 7 (Darius is one) and
// split by the PC's own rank: 23219116441422357 (PC rank 0, 0-based: PCRaiseRank and an imperial
// shield), 326478402283706212 (PC rank 1: PCRaiseRank and the imperial cuirass), and so on up. A
// rank and the armor it pays are the character's: B, beside A through A's two promotions, keeps
// its rank, is refused by its own standing and holds none of A's armor; then B is promoted and
// paid on its own, and A's rank and armor do not move.
// The ids, read from Morrowind.esm (pinned by server/test/s1149plan.test.ts), in Gnisis, Madach
// Tradehouse:
//   join: Darius, "join the imperial legion", choice 1 (s482's path: PCJoinFaction and the
//         imperial_chain_cuirass); both put it on (the uniform: s482's dress).
//   seams (logged): Endurance and Personality 40, Long Blade 25 (the Legion's rank-2 need: favoured
//         attributes 30/30, the best faction skill 20), 10 Legion reputation (ModPCFacRep; what
//         Darius's orders pay, s482).
//   promotion: "advancement" = 23219116441422357 (RankRequirement 3, PC rank >= 0): PCRaiseRank, an
//         imperial shield; then 326478402283706212 (PC rank >= 1): PCRaiseRank, imperial
//         cuirass_armor. Rank 1 -> 3, 1-based as the factions mirror reports it.
//   refusal: B, without the seams: 2330319711296419700 (RankRequirement 0), 18353261331048130250 (1)
//         or 2694017565242772001 (2).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the rank-0 join (else the faction: hook, WARN); the
// uniform keeps Darius's out-of-uniform greeting away; ModPCFacRep through mwscript: on Darius's
// ref raises the PLAYER's reputation in the named faction.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, setattr:, setskill:, mwscript:, equip:). Unrun at
// commit time.
import assert from 'node:assert/strict';
import { STEP, countOf, countUntil, hasExpr, pick } from './_journey.mjs';
import { RETAIL } from './_phase.mjs';
import { converse, joinFaction, joined, seam, setStat, standingOf } from './_contract.mjs';
import { MARKS, findings, pair, relogBoth, stored, storedHas } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;

const FACTION = 'imperial legion', DARIUS = 'general darius', CELL = 'Gnisis, Madach Tradehouse';
export const INFO = {
  shield: '23219116441422357', cuirass: '326478402283706212',
  refuse: ['2330319711296419700', '18353261331048130250', '2694017565242772001'],
};
const SHIELD = 'imperial shield', CUIRASS = 'imperial cuirass_armor';
const rankOf = async (c) => (await standingOf(c, FACTION))?.rank ?? 0;

async function dress(ctx, c) {
  await c.cmd('equip:imperial_chain_cuirass:1');
  const worn = await c.waitFor(hasExpr('globalVars', 'WearingLegionUni', 1), 20_000, 'uniform').then(() => true, () => false);
  if (!worn) {
    seam(ctx, c, 'the equipped imperial_chain_cuirass did not set WearingLegionUni 1 (LegionUniform OnPCEquip); set with gvar:');
    await c.cmd('gvar:WearingLegionUni:1');
    await c.waitFor(hasExpr('globalVars', 'WearingLegionUni', 1), 20_000, `${c.name}: WearingLegionUni 1`);
  }
}

/** What the Legion's rank 2 (0-based) asks, by hooks. */
async function meetRank2(ctx, c) {
  const why = "the Legion's rank-2 requirement (training and levelling not played)";
  await setStat(ctx, c, 'attr', 'endurance', 40, why);
  await setStat(ctx, c, 'attr', 'personality', 40, why);
  await setStat(ctx, c, 'skill', 'longblade', 25, why);
  const rep0 = (await standingOf(c, FACTION))?.reputation ?? 0;
  seam(ctx, c, `10 Legion reputation by ModPCFacRep (what Darius's orders pay, s482) on top of ${rep0}`);
  await c.cmd(`mwscript:${DARIUS}:ModPCFacRep 10 "Imperial Legion"`);
  for (const until = Date.now() + STEP; Date.now() < until && ((await standingOf(c, FACTION))?.reputation ?? 0) < rep0 + 10;) await ctx.sleep(1_000);
  assert.ok(((await standingOf(c, FACTION))?.reputation ?? 0) >= rep0 + 10, `${c.name}: ModPCFacRep did not raise the Legion reputation`);
}

/** Two real promotions: the shield at rank 1 -> 2, the cuirass at 2 -> 3 (1-based). */
async function promoteTwice(ctx, c, side) {
  for (const [want, info, item] of [[2, INFO.shield, SHIELD], [3, INFO.cuirass, CUIRASS]]) {
    const had = await countOf(c, item);
    await converse(ctx, c, DARIUS, [{ topic: 'advancement', expectInfo: info }], { side });
    for (const until = Date.now() + STEP; Date.now() < until && (await rankOf(c)) < want;) await ctx.sleep(1_000);
    assert.equal(await rankOf(c), want, `${c.name}: Darius's "advancement" (INFO ${info}) did not raise the rank to ${want}`);
    assert.equal(await countUntil(ctx, c, item, (n) => n > had, 15_000), had + 1, `${c.name}: the ${item} for rank ${want} did not arrive`);
  }
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'ilp', CELL);
  for (const c of [a, b]) await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(DARIUS)}]`, 180_000, `${c.name} sees ${DARIUS}`);
  const spec = { faction: FACTION, join: { npc: DARIUS, steps: [{ topic: 'join the imperial legion' }, { choice: 1 }] } };
  const real = await Promise.all([joinFaction(ctx, a, spec, 0), joinFaction(ctx, b, spec, Math.PI)]);
  ctx.log(`ok: both joined the Imperial Legion (${real.map((x) => (x ? 'real dialogue' : 'faction: hook')).join(', ')})`);
  for (const c of [a, b]) {
    if ((await countOf(c, 'imperial_chain_cuirass')) < 1) { seam(ctx, c, 'imperial_chain_cuirass given with give: (the join was the hook)'); await c.cmd('give:imperial_chain_cuirass'); await countUntil(ctx, c, 'imperial_chain_cuirass', (n) => n >= 1, 15_000); }
    await dress(ctx, c);
    assert.equal(await rankOf(c), 1, `${c.name} joined at rank ${await rankOf(c)}, not 1`);
  }

  // --- 1. A is promoted twice; B, beside it, is refused by its own standing.
  await meetRank2(ctx, a);
  await promoteTwice(ctx, a, 0);
  await converse(ctx, b, DARIUS, [{ topic: 'advancement', expectInfo: INFO.refuse }], { side: Math.PI });
  await ctx.sleep(3_000);
  assert.equal(await rankOf(b), 1, `B's rank moved to ${await rankOf(b)} beside A's promotions`);
  for (const item of [SHIELD, CUIRASS]) if ((await countOf(b, item)) > 0) f.add(`B holds an ${item} beside A's promotions`);
  ctx.log('ok: A rose to rank 3 with the shield and the cuirass; B, refused by its own standing, stayed at 1 with neither');

  // --- 2. the record, then fresh logins.
  let sa = null;
  for (const until = Date.now() + STEP; Date.now() < until && pick(sa?.factions ?? {}, FACTION)?.rank !== 3; await ctx.sleep(1_000)) sa = await stored(ctx, MARKS.a);
  const sb = await stored(ctx, MARKS.b);
  assert.equal(pick(sa.factions ?? {}, FACTION)?.rank, 3, "the server's record of A: Legion rank");
  assert.equal(pick(sb.factions ?? {}, FACTION)?.rank, 1, "the server's record of B: Legion rank");
  for (const item of [SHIELD, CUIRASS]) {
    if (!storedHas(sa, item)) f.add(`the server's record of A holds no ${item}`);
    if (storedHas(sb, item)) f.add(`the server's record of B holds an ${item}`);
  }
  [a, b] = await relogBoth(ctx, a, b, 'ilp', boot);
  for (const c of [a, b]) { assert.ok(await joined(c, FACTION), `${c.name} came back outside the Legion`); await dress(ctx, c); }
  assert.equal(await rankOf(a), 3, "A's rank after the relog");
  assert.equal(await rankOf(b), 1, "B's rank after the relog");

  // --- 3. B's own promotions; A does not move.
  await meetRank2(ctx, b);
  await promoteTwice(ctx, b, Math.PI);
  assert.equal(await rankOf(a), 3, "B's promotions moved A's rank");
  for (const item of [SHIELD, CUIRASS]) assert.equal(await countOf(a, item), 1, `B's promotion gave A another ${item}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the Imperial Legion promotions for two players');
  ctx.log("PASS: two legionaries each rose by Darius's real \"advancement\", each paid in its own armor for the rank it left; neither's rank or armor reached the other, through the record and a relog");
}
