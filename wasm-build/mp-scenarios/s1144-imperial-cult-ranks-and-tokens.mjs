// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1144: THE IMPERIAL CULT'S RANKS FOR TWO PLAYERS: promotion by Lalatia Varian's real
// "advancement" line, and the rank-gated gift that follows (the Maran Amulet, IC0_Maran_token),
// each character on its own. Ticket OT3-1030 (the full-game map's gap "Imperial Cult: middle
// (alms, tokens, the oracle line)" and "Rank-ups: none"; docs/FULLGAME-COVERAGE.md).
// Lalatia greets a member of PC rank >= 2 (0-based; the cult's third rank) once with the
// Maran Amulet (greeting 2394357342382936: IC0_Maran_token < 5 -> 5, modreputation 1), and the
// later tokens at ranks 3, 5 and 6. A rank is the character's own: B, beside A through A's two
// promotions and A's gift, must keep its rank, be refused advancement by its own standing, and be
// greeted without the gift; after the relog A is not given a second amulet; then B earns its own.
// The ids, read from Morrowind.esm (pinned by server/test/s1144plan.test.ts), all in Ebonheart,
// Imperial Chapels:
//   join: Lalatia, "join the imperial cult", choice 1 (s483's path; 100 gold given first).
//   seams (logged, setattr:/setskill:/mwscript:): Personality and Willpower 40, Speechcraft 30,
//         Unarmored 15, Conjuration 15 (the cult's rank-2 needs: favoured attributes 30/30, the best
//         faction skill 20, the second AND third 8: npcstats.cpp hasSkillsForRank, OT3-1460), 10 Imperial Cult reputation (ModPCFacRep; the reputation the cult's
//         quests pay, s1140 and s1143).
//   promotion: Lalatia, "advancement" = 824626281811019302 (RankRequirement 3): PCRaiseRank,
//         Goodbye; twice (rank 1 -> 3, 1-based as the factions mirror reports it).
//   refusal: B, without the seams, "advancement" = 901818461101694338 (RankRequirement 0) or
//         7122108372643522238 (1: skills met, reputation not); B's rank stays 1.
//   gift: Lalatia's greeting 2394357342382936 (PC rank >= 2, IC0_Maran_token < 5): the amulet,
//         IC0_Maran_token 5. Not for B at rank 1; not again for A.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the rank-0 join; ModPCFacRep run through mwscript: on
// Lalatia's ref raises the PLAYER's reputation in the named faction.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, setattr:, setskill:, mwscript:, give:, faction:
// fallback). Unrun at commit time.
import assert from 'node:assert/strict';
import { STEP, countOf, countUntil, pick } from './_journey.mjs';
import { RETAIL } from './_phase.mjs';
import { converse, joinFaction, joined, setStat, standingOf } from './_contract.mjs';
import { MARKS, findings, pair, relogBoth, seam, stageNow, stored, storedHas, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;

const FACTION = 'imperial cult', TOKEN = 'ic0_maran_token', AMULET = 'maran amulet';
const LALATIA = 'lalatia varian', CELL = 'Ebonheart, Imperial Chapels';
export const INFO = { promote: '824626281811019302', refuse: ['901818461101694338', '7122108372643522238'], gift: '2394357342382936' };
const rankOf = async (c) => (await standingOf(c, FACTION))?.rank ?? 0;

/** What the cult's rank 2 (0-based) asks, by hooks: the attributes, the three best faction skills
 *  (the engine checks the best against the primary and the next TWO against the favoured level),
 *  the reputation. */
async function meetRank2(ctx, c) {
  const why = "the cult's rank-2 requirement (training and levelling not played)";
  await setStat(ctx, c, 'attr', 'personality', 40, why);
  await setStat(ctx, c, 'attr', 'willpower', 40, why);
  await setStat(ctx, c, 'skill', 'speechcraft', 30, why);
  await setStat(ctx, c, 'skill', 'unarmored', 15, why);
  await setStat(ctx, c, 'skill', 'conjuration', 15, why);
  const rep0 = (await standingOf(c, FACTION))?.reputation ?? 0;
  seam(ctx, c, `10 Imperial Cult reputation by ModPCFacRep (the reputation the cult's quests pay: s1140, s1143) on top of ${rep0}`);
  await c.cmd(`mwscript:${LALATIA}:ModPCFacRep 10 "Imperial Cult"`);
  for (const until = Date.now() + STEP; Date.now() < until && ((await standingOf(c, FACTION))?.reputation ?? 0) < rep0 + 10;) await ctx.sleep(1_000);
  assert.ok(((await standingOf(c, FACTION))?.reputation ?? 0) >= rep0 + 10, `${c.name}: ModPCFacRep did not raise the Imperial Cult reputation (${rep0} -> ${(await standingOf(c, FACTION))?.reputation})`);
}

/** Two real promotions by Lalatia's "advancement": rank 1 -> 3 (1-based). */
async function promoteTwice(ctx, c, side) {
  for (const want of [2, 3]) {
    await converse(ctx, c, LALATIA, [{ topic: 'advancement', expectInfo: INFO.promote }], { side });
    for (const until = Date.now() + STEP; Date.now() < until && (await rankOf(c)) < want;) await ctx.sleep(1_000);
    assert.equal(await rankOf(c), want, `${c.name}: Lalatia's "advancement" (INFO ${INFO.promote}) did not raise the rank to ${want}`);
  }
}

/** Lalatia's greeting: the gift line or not; returns the INFO that greeted. */
async function greet(ctx, c, side) {
  const r = await converse(ctx, c, LALATIA, [], { side });
  const said = [String(r.info), ...(r.responses ?? []).filter((x) => x && x.type !== 'voice').map((x) => String(x.info))];
  return said.includes(INFO.gift) ? INFO.gift : String(r.info);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'rnk', CELL);
  for (const c of [a, b]) {
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(LALATIA)}]`, 180_000, `${c.name} sees ${LALATIA}`);
    seam(ctx, c, "100 gold given with give:gold_100 (the join's 50 gold, s483)");
    await c.cmd('give:gold_100');
    assert.ok((await countUntil(ctx, c, 'gold_001', (n) => n >= 50, 20_000)) >= 50, `${c.name}: under 50 gold for the join`);
  }
  const spec = { faction: FACTION, join: { npc: LALATIA, steps: [{ topic: 'join the imperial cult' }, { choice: 1 }] } };
  const real = await Promise.all([joinFaction(ctx, a, spec, 0), joinFaction(ctx, b, spec, Math.PI)]);
  ctx.log(`ok: both joined the Imperial Cult (${real.map((x) => (x ? 'real dialogue' : 'faction: hook')).join(', ')})`);
  for (const c of [a, b]) assert.equal(await rankOf(c), 1, `${c.name} joined at rank ${await rankOf(c)}, not 1`);

  // --- 1. A meets rank 2 and is promoted twice; B is refused by its own standing.
  await meetRank2(ctx, a);
  await promoteTwice(ctx, a, 0);
  await converse(ctx, b, LALATIA, [{ topic: 'advancement', expectInfo: INFO.refuse }], { side: Math.PI });
  await ctx.sleep(3_000);
  assert.equal(await rankOf(b), 1, `B's rank moved to ${await rankOf(b)} beside A's promotions`);
  ctx.log('ok: A rose to rank 3 by two real promotions; B, refused by its own standing, stayed at 1');

  // --- 2. the gift is A's: once, and not B's.
  assert.equal(await greet(ctx, a, 0), INFO.gift, "Lalatia did not greet A at rank 3 with the Maran Amulet");
  await a.waitFor(`(function(){var j=JSON.parse(window.omw.state.journalEngine||"{}");for(var k in j){if(k.toLowerCase()==="${TOKEN}")return j[k]===5;}return false;})()`, STEP, `A: the gift did not write ${TOKEN} 5`);
  assert.equal(await countUntil(ctx, a, AMULET, (n) => n >= 1, 15_000), 1, 'A: the Maran Amulet did not arrive');
  const bGreet = await greet(ctx, b, Math.PI);
  if (bGreet === INFO.gift) f.add('Lalatia greeted B at rank 1 with the Maran Amulet (A\'s rank or A\'s gift reached B)');
  if ((await countOf(b, AMULET)) > 0) f.add('B holds a Maran Amulet beside A\'s gift');
  if ((await stageNow(b, TOKEN)) !== null) f.add(`B holds ${TOKEN} ${await stageNow(b, TOKEN)} beside A's gift`);
  if ((await greet(ctx, a, 0)) === INFO.gift) f.add('Lalatia gave A the Maran Amulet a second time');
  assert.equal(await countOf(a, AMULET), 1, 'A holds more than one Maran Amulet');
  ctx.log(`ok: A was given the Maran Amulet once; B (rank 1) was greeted with INFO ${bGreet}`);

  // --- 3. the server's record.
  const recOk = async (m, rank, token) => {
    let d = null;
    for (const until = Date.now() + STEP; Date.now() < until; await ctx.sleep(1_000)) {
      d = await stored(ctx, m);
      if (pick(d.factions ?? {}, FACTION)?.rank === rank && storedStage(d, TOKEN) === token) break;
    }
    return d;
  };
  const sa = await recOk(MARKS.a, 3, 5), sb = await recOk(MARKS.b, 1, undefined);
  assert.equal(pick(sa.factions ?? {}, FACTION)?.rank, 3, "the server's record of A: Imperial Cult rank");
  assert.equal(storedStage(sa, TOKEN), 5, `the server's record of A: ${TOKEN}`);
  assert.ok(storedHas(sa, AMULET), "the server's record of A holds no Maran Amulet");
  assert.equal(pick(sb.factions ?? {}, FACTION)?.rank, 1, "the server's record of B: Imperial Cult rank");
  assert.equal(storedStage(sb, TOKEN), undefined, `the server's record of B holds ${TOKEN}`);

  // --- 4. fresh logins: ranks kept, no second gift.
  [a, b] = await relogBoth(ctx, a, b, 'rnk', boot);
  assert.equal(await rankOf(a), 3, "A's rank after the relog");
  assert.equal(await rankOf(b), 1, "B's rank after the relog");
  for (const c of [a, b]) assert.ok(await joined(c, FACTION), `${c.name} came back outside the cult`);
  if ((await greet(ctx, a, 0)) === INFO.gift) f.add('Lalatia gave A the Maran Amulet again after the relog');
  assert.equal(await countOf(a, AMULET), 1, 'A holds more than one Maran Amulet after the relog');

  // --- 5. B earns its own rank and its own gift; A does not move.
  await meetRank2(ctx, b);
  await promoteTwice(ctx, b, Math.PI);
  assert.equal(await greet(ctx, b, Math.PI), INFO.gift, 'Lalatia did not greet B at rank 3 with its own Maran Amulet');
  assert.equal(await countUntil(ctx, b, AMULET, (n) => n >= 1, 15_000), 1, "B: its own Maran Amulet did not arrive");
  assert.equal(await rankOf(a), 3, "B's promotions moved A's rank");
  assert.equal(await countOf(a, AMULET), 1, "B's gift reached A");
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the Imperial Cult ranks and the Maran Amulet for two players');
  ctx.log("PASS: two cult members each rose by Lalatia's real \"advancement\" and were given the Maran Amulet once, at their own rank; neither's rank or gift reached the other, through the record and a relog");
}
