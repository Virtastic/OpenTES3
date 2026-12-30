// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2388: A BAIT AND TWO SHIPMENTS (OT3-1060). The last three meetings of the roads (MV_*) for two strangers: goods that are handed out once, and people who turn on one of the two. Nobody had played these
//   with two characters. S2388_ONLY=106021 plays one.
//   106021. Lucan Ostorius and his weapons (MV_ThiefTrader). Both swear and are given the four pieces (20). B kills Yak gro-Skandar; A hands him the goods (100). WANTED: Yak stands for A; back on the road
//           Lucan turns on B and thanks A.
//   106022. Synette Jeline and her ring (MV_LostRing). A says yes (20), B no (30). With the ring in A's pack she and Tavynu Tedran turn on A. WANTED: they do not turn on B, and stand before B when A has
//           killed them.
//   106023. The hides of Marsus Tullius (MV_InnocentAshlanders). A, whom the Ashlanders do not know, kills Tinti and Hairan and brings the ten hides (105, 115); B, whom they know, then speaks with Tinti,
//           gives up the hides (80) and tells Marsus (110). WANTED: both Ashlanders stand for B.
// RED: nothing left for the second one; an enemy or a dead man of the other one's world; a line that answers the other one's story (expectInfo names what was said instead).
// NOT JUDGED: a kill that did not succeed, a place that could not be entered, no record in the server's store.
// HOOKED (logged as SEAM): the ways (Position, PositionCell), the blows (hitn:), more health, the ring in A's pack (it lies in the water near her), B's standing with the Ashlanders (A2_1_MeetSulMatuul 45),
//   the price on the head set to 0.
// NOT PLAYED: Lucan's other word for it (15, 25, 35) and the refusal (30), the second Lucan of Ald'ruhn (90; known, low, left: he is gone after a relog); whether a blow on Synette writes 40 is printed, not
//   judged; what the four camps say about the hides (45 to 50), Hairan instead of Tinti, the hides given back with their blessing (85, 100).
// Pinned to the retail files by server/test/s2388plan.test.ts. RETAIL DATA + phase tables + managed peer + TEST_HOOKS. About 8, 6 and 8 minutes, a guess. Unrun at commit time.
import { SCRIPT_CLASSES_RULES, standingExpr } from './_phase.mjs';
import { GOLD, LONG, STEP, countOf, give } from './_journey.mjs';
import { converse, reaches, seam, stageByHook, stageWithin } from './_trib.mjs';
import { runParts, tablesEnv, until } from './_parts.mjs';
import { HOME, allTo, beside, countedAs, fights, holds, meet, noPrice, paid, stillStands, strikes, strips } from './_errand.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  106021: 'Yak gro-Skandar, whom a stranger killed, takes my goods, and Lucan is the enemy of the other one only',
  106022: 'Synette Jeline and her man turn on the one with the ring and leave the stranger beside them alone',
  106023: 'the Ashlanders one stranger killed for the hides still speak to the other',
};
export const NEEDS = {};
export const ORDER = [106021, 106022, 106023], EXTRA = [];
export const LIMIT_MS = { 106021: 14 * 60_000, 106022: 11 * 60_000, 106023: 14 * 60_000 };
export const timeoutMs = 42 * 60_000;

export { HOME };
/** Who is met, as in s2383. */
export const WHO = {
  lucan: { who: 'lucan ostorius', cell: '-7,9', stands: [-55935, 77364, 1316], quest: 'mv_thieftrader',
    asks: [{ topic: 'do me a favor', expectInfo: '3025081672668520201' }, { choice: 1, expectInfo: '1059528040223128969' }] },
  yak: { who: 'yak gro-skandar', cell: 'Ald-ruhn, The Rat In The Pot', stands: [-302, -566, -503], quest: 'mv_thieftrader', asks: [{ topic: "lucan's shipment", expectInfo: '2814559022850731348' }] },
  synette: { who: 'synette jeline', cell: '-12,13', stands: [-96224, 113523, 618], quest: 'mv_lostring', asks: [] },
  marsus: { who: 'marsus tullius', cell: '11,2', stands: [95049, 19821, 752], quest: 'mv_innocentashlanders',
    asks: [{ greets: '32421322428824223' }, { topic: 'thieving ashlanders', expectInfo: '76991909872623933' }, { choice: 1, expectInfo: '1785912487227627851' }] },
  tinti: { who: 'tinti', cell: '13,-1', stands: [110763, -3975, 608], quest: 'mv_innocentashlanders', asks: [{ topic: 'guar hide shipment', expectInfo: '34869153249527509' }] },
  stentus: { who: 'stentus tullius', cell: '15,5', stands: [126801, 48154, 772], quest: 'mv_innocentashlanders', asks: [{ topic: "marsus tullius' hides", expectInfo: '1582818284250414443' }] },
};
export const GOODS = { items: ['steel shortsword', 'silver flameblade', 'steel staff', 'silver war axe'], angry: '2780525891654228653', pleased: '486931633131216969' };
/** Her answers differ for a man and a woman: yes, one of two lines; no. */
export const RING = { topic: 'lady in distress', no: '46087484445213878', yes: ['10718714332459322', '2111824053142022912'], item: 'expensive_ring_01_bill', man: 'tavynu tedran' };
export const HIDES = { item: 'ingred_guar_hide_marsus', other: 'hairan', each: 5, known: { quest: 'a2_1_meetsulmatuul', stage: 45 }, friend: '12375534273582296', keep: '10978552115465249', belt: "herder's belt",
  brought: '11577176101811226318', told: '139545371908222455', gold: 200 };

async function weapons(ctx, P) {
  const w = WHO.lucan, Y = WHO.yak, Q = w.quest;
  const cs = await meet(ctx, P, 's88goods', w), [a, b] = cs;
  for (const c of cs) { await converse(ctx, c, w.who, w.asks); await reaches(c, Q, 20, 'the oath'); }
  for (const c of cs) await holds(ctx, P, c, GOODS.items, 1, 'he gave them to each');
  await P.setup('both to Yak, and B kills him', async () => { await allTo(ctx, cs, w.who, beside(Y, 50), Y.who, 'the way to Ald-ruhn'); await strikes(ctx, b, Y.who); });
  await noPrice(ctx, b);
  await stillStands(ctx, a, Y.who, 8_000, 'a stranger killed theirs');
  await converse(ctx, a, Y.who, Y.asks);
  await reaches(a, Q, 100, 'he has the goods');
  await holds(ctx, P, a, GOODS.items, 0, 'A handed them over');
  await holds(ctx, P, b, GOODS.items, 1, 'a stranger handed theirs over');
  await countedAs(ctx, P, a, [Y.who], 0, 'a stranger killed theirs');
  await countedAs(ctx, P, b, [Y.who], 1, 'B killed him');
  await P.setup('both back to Lucan', () => allTo(ctx, cs, 'in_redoran_hut_door_01', beside(w), w.who, 'the way back'));
  await converse(ctx, b, w.who, [{ topic: 'do me a favor', expectInfo: GOODS.angry }]);
  if (!(await until(ctx, () => fights(b, w.who), STEP))) P.fault('Yak is dead for B, and Lucan does not turn on B');
  if (await fights(a, w.who)) P.fault('A delivered the goods, and Lucan turns on A, for a stranger killed Yak');
  await converse(ctx, a, w.who, [{ topic: 'do me a favor', expectInfo: GOODS.pleased }]);
}

async function bait(ctx, P) {
  const w = WHO.synette, Q = w.quest, two = [w.who, RING.man];
  const [a, b] = await meet(ctx, P, 's88ring', w);
  for (const [c, choice, stage] of [[a, 1, 20], [b, 2, 30]]) { await converse(ctx, c, w.who, [{ topic: RING.topic }, { choice, expectInfo: choice === 2 ? RING.no : null }]); await reaches(c, Q, stage, 'the answer'); }
  await P.setup('both see her man too', async () => { for (const c of [a, b]) await c.waitFor(standingExpr(RING.man), LONG, `${c.name} sees ${RING.man}`); });
  await P.setup('A has the ring', async () => { seam(ctx, a, RING.item); await give(ctx, a, RING.item); });
  if (!(await until(ctx, () => fights(a, w.who), LONG))) P.fault('A carries the ring, and she does not turn on A');
  for (const who of two) if (await fights(b, who)) P.fault(`${who} is after A's ring, and B's page has them fighting too`);
  await P.setup('A kills them', async () => { for (const who of two) await strikes(ctx, a, who); });
  ctx.log(`   A's journal ${await stageWithin(a, Q, 40, 10_000) ? 'has' : 'does not have'} 40, what a blow on her writes`);
  for (const who of two) await stillStands(ctx, b, who, 5_000, 'a stranger killed them');
  await countedAs(ctx, P, a, two, 1, 'A killed them');
  await countedAs(ctx, P, b, two, 0, 'a stranger killed them');
}

async function hides(ctx, P) {
  const w = WHO.marsus, T = WHO.tinti, S = WHO.stentus, Q = w.quest;
  const cs = await meet(ctx, P, 's88hides', w), [a, b] = cs;
  for (const c of cs) { await converse(ctx, c, w.who, w.asks); await reaches(c, Q, 30, 'they are to have his hides back'); }
  await P.setup('the Ashlanders know B', () => stageByHook(ctx, b, HIDES.known.quest, HIDES.known.stage, 'the main quest is not played'));
  await P.setup('both to the Ashlanders', async () => { await allTo(ctx, cs, w.who, beside(T), T.who); for (const c of cs) await c.waitFor(standingExpr(HIDES.other), LONG, `${c.name} sees ${HIDES.other}`); });
  await converse(ctx, a, T.who, T.asks);
  await reaches(a, Q, 75, 'they do not trust A');
  await P.setup('A kills both', async () => { for (const who of [T.who, HIDES.other]) await strikes(ctx, a, who); });
  await strips(ctx, P, a, T.who, HIDES.item, HIDES.each);
  await strips(ctx, P, a, HIDES.other, HIDES.item, HIDES.each, HIDES.each);
  await noPrice(ctx, a);
  for (const who of [T.who, HIDES.other]) await stillStands(ctx, b, who, 5_000, 'a stranger killed them');
  await converse(ctx, b, T.who, [{ topic: 'guar hide shipment', expectInfo: HIDES.friend }, { choice: 2, expectInfo: HIDES.keep }]);
  await reaches(b, Q, 80, 'they keep the hides');
  await holds(ctx, P, b, [HIDES.belt], 1, 'their thanks');
  await P.setup('both back to Marsus', () => allTo(ctx, cs, 'ex_ashl_door_02', beside(w), w.who, 'the way back'));
  await converse(ctx, a, w.who, [{ topic: 'guar hide shipment', expectInfo: HIDES.brought }]);
  await reaches(a, Q, 105, 'he has his hides');
  await holds(ctx, P, a, [HIDES.item], 0, 'he has them');
  await converse(ctx, b, w.who, [{ topic: 'guar hide shipment', expectInfo: HIDES.told }]);
  await reaches(b, Q, 110, 'he will not have them');
  await countedAs(ctx, P, b, [T.who, HIDES.other], 0, 'a stranger killed them');
  await P.setup('A to his brother', () => allTo(ctx, [a], w.who, beside(S), S.who, 'the way to Tel Aruhn'));
  const had = await countOf(a, GOLD);
  await converse(ctx, a, S.who, S.asks);
  await reaches(a, Q, 115, 'the reward');
  await paid(ctx, P, a, had, HIDES.gold, 'the reward');
}
export const PARTS = { 106021: weapons, 106022: bait, 106023: hides };
const SAID = /phase\.fork|quest\.corpse|private|player\.death|npc_kill|item\.unexplained/i;
export const LOOKS = {
  106021: [['mv_thieftrader'], ['yak gro-skandar', 'lucan ostorius'], SAID],
  106022: [['mv_lostring'], ['synette jeline', 'tavynu tedran'], SAID],
  106023: [['mv_innocentashlanders'], ['tinti', 'hairan', 'marsus tullius'], SAID],
};

export default (ctx) => runParts(ctx, '-3,-2', { id: 's2388', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2388_ONLY);
