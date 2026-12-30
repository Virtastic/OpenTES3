// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2385: THE ONE YOU KILLED STILL SPEAKS TO ME (OT3-1060). Four meetings on the roads (MV_*) where one player settles the matter with a weapon and the other, a stranger beside them, does not. Nobody had
//   played these with two characters. S2385_ONLY=106009 plays one.
//   106009. Hlormar Wine-Sot and Sosia Caristiana (MV_AbusedHealer). Each brings him to her. A sides with him (60): she falls, he has his axe back (85). B sides with her (70): he falls, she thanks B (75).
//           WANTED: in A's world he stands and she is dead, in B's the other way round, though all of it happens in one place.
//   106010. Tul and Sterdecan (MV_FakeSlave). Each brings Tul to the farm. B leaves him to it (70) and then kills Sterdecan; A will not have it (60): Tul falls (80), and Sterdecan, alive for A, gives his
//           ring (100).
//   106011. Nels Llendo (MV_3_Charming). A pays the robber (100) and meets him again in the Halfway Tavern of Pelagiad (140). B refuses (90) and kills him. WANTED: he sits there for A, not for B.
//   106012. Din, who is ill (MV_MonsterDisease). B kills him (70); A takes him to the healer in Gnisis (50) and has 30 gold (60). He is of a kind that stands up again: not for B while the quest is open.
// RED: somebody gone, or back, in the other one's world; a death in the wrong record; a fight that a line starts and that turns on the other one's people; a line that answers the other one's story.
// NOT JUDGED: a kill that did not succeed, a place that could not be entered, no record in the server's store.
// HOOKED (logged as SEAM): the ways (Position, PositionCell), the blows (hitn:), more health, 100 gold for A in 106011, the price on the head set to 0.
// NOT PLAYED: refusing them; Hlormar's axe kept or refused (80), Sosia's bargain without him; Tul for a member of the Twin Lamps (20, 40: the same walk), the slaves of the farm (55); Nels's kiss (120,
//   130); Din cured on the spot by the player's own spell (46 to 49).
// Pinned to the retail files by server/test/s2385plan.test.ts. RETAIL DATA + phase tables + managed peer + TEST_HOOKS. About 8, 8, 6 and 6 minutes, a guess. Unrun at commit time.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, deadOrGoneExpr, goneExpr, standingExpr } from './_phase.mjs';
import { GOLD, LONG, countOf } from './_journey.mjs';
import { converse, reaches, seam, stageNow, stageWithin } from './_trib.mjs';
import { takeFrom } from './_daedric.mjs';
import { runParts, tablesEnv } from './_parts.mjs';
import { HOME, arrives, away, beside, brings, comesAlong, countedAs, gamePlaces, holds, holdsTrue, meet, noPrice, paid, spotBy, stillStands, strikes, thanked } from './_errand.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  106009: 'Sosia is dead and Hlormar has his axe for the one who sided with him, and the other way round for the stranger beside them',
  106010: 'Sterdecan, whom a stranger killed, thanks me for Tul',
  106011: 'Nels Llendo, whom a stranger killed, sits in the Halfway Tavern for the one who paid him',
  106012: 'Din, whom a stranger killed, comes with me to the healer',
};
export const NEEDS = {};
export const ORDER = [106009, 106010, 106011, 106012], EXTRA = [];
export const LIMIT_MS = { 106009: 14 * 60_000, 106010: 13 * 60_000, 106011: 11 * 60_000, 106012: 11 * 60_000 };
export const timeoutMs = 52 * 60_000;

export { HOME };
/** Who is met, as in s2383. */
export const WHO = {
  hlormar: { who: 'hlormar wine-sot', cell: '-3,3', stands: [-23067, 26255, 1423], quest: 'mv_abusedhealer', follows: 30,
    asks: [{ topic: 'festering witch', expectInfo: '2763820566258111868' }, { choice: 2, expectInfo: '30533140152978823634' }] },
  sosia: { who: 'sosia caristiana', cell: '-4,4', stands: [-27637, 37611, 1761], quest: 'mv_abusedhealer',
    asks: [{ topic: 'hlormar', expectInfo: '6214273581581826775' }, { topic: 'cloudcleaver', expectInfo: '58882709432450534' }] },
  tul: { who: 'tul', cell: '5,-6', stands: [46162, -46265, 778], quest: 'mv_fakeslave', follows: 45,
    asks: [{ topic: 'aid a poor argonian', expectInfo: '30831231841368617250' }, { choice: 2, expectInfo: '1200857251798013404' }] },
  nels: { who: 'nels llendo', cell: '0,-9', stands: [6582, -68929, 536], quest: 'mv_3_charming', asks: [{ topic: 'proposition', expectInfo: '3104511809334630768' }] },
  din: { who: 'din', cell: '-12,13', stands: [-92608, 108864, 2128], quest: 'mv_monsterdisease', follows: 40,
    asks: [{ topic: 'muddled', expectInfo: '3838125121486224273' }, { choice: 1, expectInfo: '3003414966380822615' }] },
};
export const OFFER = { topic: "sosia's offer", expectInfo: '13867582706920928', his: '30647273571651030033', hers: '2239543419732420' };
export const AXE = { item: 'cloudcleaver_unique', topic: 'taking cloudcleaver', expectInfo: '2757230905834523173', back: '26332259411248911020' };
export const POTIONS = { expectInfo: '75769062165320288', items: ['p_restore_health_e', 'p_restore_fatigue_q', 'p_fortify_health_q'] };
export const FARM = { who: 'sterdecan', topic: 'the choice i give you', expectInfo: '1305721498373519320', no: '1222775192271831727', yes: '196461299188713836', thanks: '14745209621699217101', ring: 'first barrier ring' };
export const NELS = { pays: '25678167392892913449', price: 50, never: '5184237901321513008', town: { cell: '0,-7', at: [2383, -56456, 1400] }, // beside the thing whose script moves him
  tavern: { cell: 'Pelagiad, Halfway Tavern', at: [564, 220, 90] }, sits: [564, 140, 71] };
export const HEALER = { who: 'mehra drora', cell: 'gnisis, temple', arrived: 50, thanks: '1504370591030625983', gold: 30 };
let places; // read once
const spotOf = (id) => spotBy(places ??= gamePlaces([FARM.who, HEALER.who]), id, null, id === HEALER.who ? 0 : 350); // Din's script wants her within 256

/** Each says yes, and each has their own who follows. */
async function hire(ctx, P, cs, w) {
  for (const c of cs) {
    await converse(ctx, c, w.who, w.asks);
    await reaches(c, w.quest, w.follows, 'he comes along');
    await comesAlong(ctx, P, c, w.who);
  }
}
/** Who lives and who is dead for `c`, now, a while later, and in the server's record. */
async function world(ctx, P, c, alive, dead) {
  if (!(await holdsTrue(ctx, c, standingExpr(alive), 20_000))) P.fault(`${alive} is gone for ${c.name}, who did him or her no harm`);
  if (!(await holdsTrue(ctx, c, deadOrGoneExpr(dead), 20_000))) P.fault(`${dead} is dead for ${c.name} and stands there`);
  await countedAs(ctx, P, c, [alive], 0, 'only the stranger did it');
}

async function healer(ctx, P) {
  const he = WHO.hlormar, she = WHO.sosia, Q = he.quest;
  const [a, b] = await meet(ctx, P, 's85axe', he);
  await hire(ctx, P, [a, b], he);
  for (const [i, c] of [a, b].entries()) await brings(ctx, c, he.who, beside(she, 60 + 45 * i), 'the way to Sosia');
  for (const c of [a, b]) { await converse(ctx, c, she.who, she.asks); await reaches(c, Q, 50, 'her side of it'); }
  await converse(ctx, a, he.who, [{ topic: OFFER.topic, expectInfo: OFFER.expectInfo }, { choice: 4, expectInfo: OFFER.his }]);
  await reaches(a, Q, 60, 'A sides with him');
  await P.setup('she falls, by his hand or by A\'s', async () => { if (!(await a.waitFor(deadOrGoneExpr(she.who), 5_000, 'dead').then(() => true, () => false))) await strikes(ctx, a, she.who); });
  await stillStands(ctx, b, she.who, 8_000, "a stranger's Hlormar turned on her");
  await converse(ctx, b, he.who, [{ topic: OFFER.topic, expectInfo: OFFER.expectInfo }, { choice: 5, expectInfo: OFFER.hers }]);
  await reaches(b, Q, 70, 'B sides with her');
  await P.setup('he falls', () => strikes(ctx, b, he.who));
  await stillStands(ctx, a, he.who, 8_000, 'a stranger killed theirs');
  for (const c of [a, b]) await noPrice(ctx, c);
  await converse(ctx, b, she.who, [{ topic: 'cloudcleaver', expectInfo: POTIONS.expectInfo }]);
  await reaches(b, Q, 75, 'her thanks');
  await holds(ctx, P, b, POTIONS.items, 1, 'her thanks');
  await takeFrom(ctx, a, she.who, AXE.item);
  await converse(ctx, a, he.who, [{ topic: AXE.topic, expectInfo: AXE.expectInfo }, { choice: 1, expectInfo: AXE.back }]);
  await reaches(a, Q, 85, 'he has his axe back');
  await holds(ctx, P, b, [AXE.item], 0, 'a stranger took it');
  await world(ctx, P, a, he.who, she.who);
  await world(ctx, P, b, she.who, he.who);
  await countedAs(ctx, P, b, [he.who], 1, 'B killed him');
}

async function farm(ctx, P) {
  const w = WHO.tul, S = FARM.who, Q = w.quest;
  const [a, b] = await meet(ctx, P, 's85farm', w);
  await hire(ctx, P, [a, b], w);
  const p = spotOf(S);
  for (const [i, c] of [a, b].entries()) {
    await brings(ctx, c, w.who, { cell: p.cell, at: [p.at[0] + 60 * i, p.at[1], p.at[2]] }, "the way to Sterdecan's farm");
    await arrives(ctx, c, Q, 60, 'he stands before Sterdecan');
  }
  await converse(ctx, b, w.who, [{ topic: FARM.topic, expectInfo: FARM.expectInfo }, { choice: 2, expectInfo: FARM.yes }]);
  await reaches(b, Q, 70, 'B leaves him to it');
  await P.setup('B kills Sterdecan', async () => { await b.waitFor(standingExpr(S), LONG, S); await strikes(ctx, b, S); });
  await noPrice(ctx, b);
  await stillStands(ctx, a, S, 8_000, 'a stranger killed him');
  await converse(ctx, a, w.who, [{ topic: FARM.topic, expectInfo: FARM.expectInfo }, { choice: 1, expectInfo: FARM.no }]);
  await P.setup('Tul falls, by A\'s hand or by Sterdecan\'s', async () => { if (!(await stageWithin(a, Q, 80, 5_000))) await strikes(ctx, a, w.who); });
  await reaches(a, Q, 80, 'the end of Tul');
  await stillStands(ctx, b, w.who, 5_000, 'a stranger killed theirs');
  await noPrice(ctx, a);
  await thanked(ctx, a, S, FARM.thanks, Q, 100, 'his thanks');
  await holds(ctx, P, a, [FARM.ring], 1, 'his thanks');
  await holds(ctx, P, b, [FARM.ring], 0, 'he thanked a stranger');
  await world(ctx, P, a, S, w.who);
  await world(ctx, P, b, w.who, S);
}

async function robber(ctx, P) {
  const w = WHO.nels, Q = w.quest;
  const [a, b] = await meet(ctx, P, 's85nels', w);
  await P.setup('A has something to give', async () => { seam(ctx, a, '100 gold'); await a.cmd('give:gold_100'); await ctx.sleep(5_000); assert.ok(await countOf(a, GOLD) >= NELS.price, 'no gold'); });
  const had = await countOf(a, GOLD);
  await converse(ctx, a, w.who, [...w.asks, { choice: 1, expectInfo: NELS.pays }]);
  await reaches(a, Q, 100, 'A pays');
  await paid(ctx, P, a, had, -NELS.price, 'the robber asks for so much');
  await converse(ctx, b, w.who, [...w.asks, { choice: 2, expectInfo: NELS.never }]);
  await reaches(b, Q, 90, 'B does not');
  await P.setup('B kills him', () => strikes(ctx, b, w.who));
  await stillStands(ctx, a, w.who, 8_000, 'a stranger killed theirs');
  await countedAs(ctx, P, b, [w.who], 1, 'B killed him');
  await countedAs(ctx, P, a, [w.who], 0, 'a stranger killed theirs');
  await P.setup('both to Pelagiad', async () => { await away(ctx, a, w.who, NELS.town, 'the way to Pelagiad'); await away(ctx, b, 'flora_bc_shelffungus_04', NELS.town, 'the way to Pelagiad', { i: 1 }); });
  await arrives(ctx, a, Q, 140, 'he is in the tavern before A');
  await P.setup('both into the tavern', async () => { for (const [i, c] of [a, b].entries()) await away(ctx, c, 'ex_nord_door_01', NELS.tavern, 'through the door', { i }); });
  assert.ok(await a.waitFor(standingExpr(w.who), LONG, w.who).then(() => true, () => false), 'Nels Llendo went to the Halfway Tavern for A, and is not there');
  if (!(await holdsTrue(ctx, b, goneExpr(w.who), 30_000))) P.fault('B killed Nels Llendo, and he is in the tavern before B');
  const now = await stageNow(b, Q);
  if (now !== 90) P.fault(`B killed him, and B's journal says ${now}, as if he had gone to the tavern`);
}

async function ill(ctx, P) {
  const w = WHO.din, Q = w.quest;
  const [a, b] = await meet(ctx, P, 's85din', w);
  await hire(ctx, P, [a, b], w);
  await P.setup('B kills him', () => strikes(ctx, b, w.who));
  await reaches(b, Q, 70, 'a death on the way');
  await noPrice(ctx, b);
  await stillStands(ctx, a, w.who, 5_000, 'a stranger killed theirs');
  const had = await countOf(a, GOLD);
  await brings(ctx, a, w.who, spotOf(HEALER.who), 'the way to Gnisis');
  await thanked(ctx, a, w.who, HEALER.thanks, Q, 60, 'he is with the healer');
  await paid(ctx, P, a, had, HEALER.gold, 'for the way');
  await countedAs(ctx, P, b, [w.who], 1, 'B killed him');
  await countedAs(ctx, P, a, [w.who], 0, 'a stranger killed theirs');
  if (await b.eval(standingExpr(w.who))) P.fault('B killed Din, and he stands there again before B');
}
export const PARTS = { 106009: healer, 106010: farm, 106011: robber, 106012: ill };
const SAID = /phase\.escort|phase\.fork|quest\.corpse|quest\.ondeath|player\.death|npc_kill|actor\.dropped|item\.unexplained/i;
export const LOOKS = {
  106009: [['mv_abusedhealer'], ['hlormar wine-sot', 'sosia caristiana'], SAID],
  106010: [['mv_fakeslave'], ['tul', 'sterdecan'], SAID],
  106011: [['mv_3_charming'], ['nels llendo'], SAID],
  106012: [['mv_monsterdisease'], ['din', 'mehra drora'], SAID],
};

export default (ctx) => runParts(ctx, '-3,-2', { id: 's2385', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2385_ONLY);
