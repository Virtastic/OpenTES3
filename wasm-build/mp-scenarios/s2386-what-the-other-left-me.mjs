// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2386: WHAT THE OTHER ONE LEFT ME (OT3-1060). Four more meetings of the roads (MV_*) that hang on somebody who can be killed, or on a thing there is one of. Nobody had played these with two characters.
//   S2386_ONLY=106013 plays one.
//   106013. Drerel Indaren and his wife Falanu (MV_MissingCompanion), strangers. B kills her while A is on the way with him. WANTED: she stands for A, and he gives A his book (60).
//   106014. Tinos Drothan and his glass (MV_AngryTrader), friends. A kills Dondir, B Alvur Hleran. WANTED: both deaths count once for each, and he hears of two dead from either (110).
//   106015. The dead tax collector (MV_DeadTaxman), strangers. B believes Foryn Gilnith (80), has the ring from him and gives it to Thavere (90). A does not (85), kills him and is paid 500 for it (100).
//           WANTED: he stands in his shack for B all the time.
//   106016. The jewels of Aeta Wave-Breaker (MV_BanditVictim), strangers. A talks Dro'Zhirr into giving them (50, then 110); B kills him and takes them off the body (100). WANTED: one amulet and one ring for
//           each, 300 gold for each, and he still stands for A.
// RED: somebody gone in the other one's world; a death that counts for the stranger, or twice for the friend; no jewels, or two pairs; a line that answers the other one's story.
// NOT JUDGED: a kill that did not succeed, a place that could not be entered, no record in the server's store.
// HOOKED (logged as SEAM): the ways (Position, PositionCell), the blows (hitn:), more health, the glass (10 for each: its chest is not played) and the tax record, the bandits of the two caves killed first,
//   the price on the head set to 0.
// NOT PLAYED: the wife met first (10 to 31, 40), the husband killed on the way (70: his script writes it only while he follows); one of the two thieves left alive (100, 105); the gold of the tax collector
//   (10, 30, 45 to 48: s1610), the rumours of Seyda Neen (50); half of the reward for Dro'Zhirr (120), the jewels brought before the first word (105).
// Pinned to the retail files by server/test/s2386plan.test.ts. RETAIL DATA + phase tables + managed peer + TEST_HOOKS. About 6, 8, 7 and 8 minutes, a guess. Unrun at commit time.
import { SCRIPT_CLASSES_RULES, deadOrGoneExpr, standingExpr } from './_phase.mjs';
import { GOLD, LONG, countOf, give } from './_journey.mjs';
import { converse, reaches, seam, stageNow } from './_trib.mjs';
import { clearFoes, takeFrom } from './_daedric.mjs';
import { runParts, tablesEnv } from './_parts.mjs';
import { HOME, allTo, away, beside, brings, comesAlong, countedAs, forBoth, gamePlaces, holds, holdsTrue, meet, noPrice, paid, spotBy, stillStands, strikes, thanked } from './_errand.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  106013: 'Drerel Indaren finds his wife with me, though a stranger killed her',
  106014: 'the two thieves of Beshara count once for each of two friends, and Tinos Drothan knows it',
  106015: 'Foryn Gilnith is dead for the one who punished him and gives his ring to the one who believed him',
  106016: "Aeta Wave-Breaker's jewels come once to the one who talked and once to the one who killed",
};
export const NEEDS = {};
export const ORDER = [106013, 106014, 106015, 106016], EXTRA = [];
export const LIMIT_MS = { 106013: 11 * 60_000, 106014: 14 * 60_000, 106015: 13 * 60_000, 106016: 14 * 60_000 };
export const timeoutMs = 55 * 60_000;

export { HOME };
/** Who is met, as in s2383. */
export const WHO = {
  drerel: { who: 'drerel indaren', cell: '-4,7', stands: [-28461, 59706, 2331], quest: 'mv_missingcompanion', follows: 35,
    asks: [{ topic: 'wild nix hounds', expectInfo: '3073219652969714991' }, { choice: 3, expectInfo: '2015026164306208821' }] },
  falanu: { who: 'falanu indaren', cell: '-3,7', stands: [-20253, 57431, 1609], quest: 'mv_missingcompanion', asks: [] },
  tinos: { who: 'tinos drothan', cell: '5,-9', stands: [45991, -73150, 1232], quest: 'mv_angrytrader',
    asks: [{ topic: 'stole all my goods', expectInfo: '247051467517838384' }, { choice: 1, expectInfo: '32452274732759623696' }] },
  socucius: { who: 'chargen class', cell: 'Seyda Neen, Census and Excise Office', stands: [242, -111, 211], quest: 'mv_deadtaxman', asks: [] },
  foryn: { who: 'foryn gilnith', cell: "Seyda Neen, Foryn Gilnith's Shack", stands: [-107, 24, 22], quest: 'mv_deadtaxman', asks: [{ topic: 'murder of processus vitellius', expectInfo: '321671945225437535' }] },
  thavere: { who: 'thavere vedrano', cell: 'Seyda Neen, Lighthouse', stands: [168, -30, -792], quest: 'mv_deadtaxman', asks: [] },
  aeta: { who: 'aeta wave-breaker', cell: '-1,2', stands: [-6685, 19466, 1401], quest: 'mv_banditvictim',
    asks: [{ greets: '1739486073054529413' }, { topic: 'some notorious thieves', expectInfo: '23322234183080623390' }, { choice: 1, expectInfo: '165673581115367045' }] },
  dro: { who: "dro'zhirr", cell: 'Shushishi', stands: [2048, 3762, -905], quest: 'mv_banditvictim', asks: [{ topic: 'nord woman', expectInfo: '1333416029989022865' }, { choice: 1, expectInfo: '3190416226829188' }] },
};
export const BOOK = { thanks: '9612153832520718217', item: 'bookskill_block3' };
export const GLASS = { item: 'ingred_raw_glass_tinos', n: 10, thieves: ['dondir', 'alvur hleran'], cave: 'beshara', both: '124578435416012955' };
export const TAX = { record: 'bk_seydaneentaxrecord', topic: 'murder of processus vitellius', poor: '242392067944577534', rich: '4412256843171812107', no: '1023211710410632024', punish: '11335257311729916544',
  believe: '215421237372325771', ring: 'exquisite_ring_processus', reward: '222445677129166576', gold: 500, give: '132381979266658957', potion: 'p_restore_health_s' };
export const JEWELS = { items: ['expensive_amulet_aeta', 'expensive_ring_aeta'], topic: 'family heirlooms', talked: '2542930563131077074', killed: '36289612230810856', gold: 300 };
let places; // read once
const game = () => (places ??= gamePlaces(GLASS.thieves));

async function wife(ctx, P) {
  const w = WHO.drerel, she = WHO.falanu.who, Q = w.quest;
  const [a, b] = await meet(ctx, P, 's86wife', w);
  await converse(ctx, a, w.who, w.asks);
  await reaches(a, Q, w.follows, 'they go to look for her');
  await comesAlong(ctx, P, a, w.who);
  await P.setup('B goes ahead and kills her', async () => { await away(ctx, b, w.who, beside(WHO.falanu), 'the way to her', { i: 1 }); await b.waitFor(standingExpr(she), 90_000, she); await strikes(ctx, b, she); });
  await noPrice(ctx, b);
  await brings(ctx, a, w.who, beside(WHO.falanu), 'the way to her');
  await stillStands(ctx, a, she, 5_000, 'a stranger killed her');
  await thanked(ctx, a, w.who, BOOK.thanks, Q, 60, 'he has found her');
  await holds(ctx, P, a, [BOOK.item], 1, 'his thanks');
  await holds(ctx, P, b, [BOOK.item], 0, 'he thanked a stranger');
  await countedAs(ctx, P, a, [she], 0, 'a stranger killed her');
  await countedAs(ctx, P, b, [she], 1, 'B killed her');
  if (!(await holdsTrue(ctx, b, deadOrGoneExpr(she), 20_000))) P.fault('B killed her, and she stands there since A came');
}

async function glass(ctx, P) {
  const w = WHO.tinos, Q = w.quest, [ONE, TWO] = GLASS.thieves;
  const cs = await meet(ctx, P, 's86glass', w, { friends: true }), [a, b] = cs;
  await forBoth(ctx, P, cs, w, w.asks, 23);
  await P.setup('both in Beshara, and the two fall', async () => {
    await allTo(ctx, cs, w.who, spotBy(game(), ONE), ONE);
    for (const c of cs) await c.waitFor(standingExpr(TWO), LONG, `${c.name} sees ${TWO}`);
    await strikes(ctx, a, ONE); await strikes(ctx, b, TWO);
  });
  for (const c of cs) await countedAs(ctx, P, c, GLASS.thieves, 1, 'one fight of two friends');
  await P.setup('both have the glass and are back', async () => {
    for (const c of cs) { seam(ctx, c, `${GLASS.n} ${GLASS.item}`); await give(ctx, c, GLASS.item, GLASS.n); await noPrice(ctx, c); }
    await allTo(ctx, cs, game().exits[GLASS.cave], beside(w), w.who, 'the way back');
  });
  await converse(ctx, a, w.who, [{ topic: 'stole all my goods', expectInfo: GLASS.both }]);
  await reaches(a, Q, 110, 'he has his glass, and both thieves are dead');
  await ctx.sleep(8_000);
  if ((await stageNow(b, Q)) !== 110) { await converse(ctx, b, w.who, [{ topic: 'stole all my goods', expectInfo: GLASS.both }]); await reaches(b, Q, 110, 'the same from B'); }
  await holds(ctx, P, a, [GLASS.item], 0, 'he took it back');
}

async function tax(ctx, P) {
  const S = WHO.socucius, F = WHO.foryn, T = WHO.thavere, Q = S.quest;
  const cs = await meet(ctx, P, 's86tax', S), [a, b] = cs;
  await P.setup('each has the tax record', async () => { for (const c of cs) { seam(ctx, c, TAX.record); await give(ctx, c, TAX.record); } });
  for (const c of cs) {
    await converse(ctx, c, S.who, [{ topic: TAX.topic, expectInfo: await countOf(c, GOLD) < 200 ? TAX.poor : TAX.rich }, { choice: 2, expectInfo: TAX.no }]);
    await reaches(c, Q, 40, 'who killed him');
  }
  await P.setup("both in Foryn Gilnith's shack", () => allTo(ctx, cs, S.who, beside(F, 50), F.who));
  await converse(ctx, b, F.who, [...F.asks, { choice: 5, expectInfo: TAX.believe }]);
  await reaches(b, Q, 80, 'B believes him');
  await holds(ctx, P, b, [TAX.ring], 1, 'he gave it to B');
  await converse(ctx, a, F.who, [...F.asks, { choice: 6, expectInfo: TAX.punish }]);
  await reaches(a, Q, 85, 'A does not');
  await P.setup('A kills him', () => strikes(ctx, a, F.who));
  await stillStands(ctx, b, F.who, 10_000, 'a stranger punished him');
  await countedAs(ctx, P, a, [F.who], 1, 'A killed him');
  await countedAs(ctx, P, b, [F.who], 0, 'a stranger killed him');
  await noPrice(ctx, a);
  await P.setup('A to the office, B to the lighthouse', async () => {
    for (const [c, w] of [[a, S], [b, T]]) await allTo(ctx, [c], 'in_de_shack_door', beside(w, 50), w.who);
  });
  const had = await countOf(a, GOLD);
  await converse(ctx, a, S.who, [{ topic: TAX.topic, expectInfo: TAX.reward }]);
  await reaches(a, Q, 100, 'the reward');
  await paid(ctx, P, a, had, TAX.gold, 'the murderer is dead');
  const potions = await countOf(b, TAX.potion);
  await converse(ctx, b, T.who, [{ topic: "processus' ring", expectInfo: TAX.give }]);
  await reaches(b, Q, 90, 'she has the ring');
  await holds(ctx, P, b, [TAX.ring], 0, 'B gave it away');
  await holds(ctx, P, b, [TAX.potion], potions + 2, 'her thanks');
}

async function jewels(ctx, P) {
  const she = WHO.aeta, he = WHO.dro, Q = she.quest;
  const cs = await meet(ctx, P, 's86jewels', she), [a, b] = cs;
  for (const c of cs) { await converse(ctx, c, she.who, she.asks); await reaches(c, Q, 30, 'her jewels'); }
  await P.setup("both before Dro'Zhirr, and it is quiet there", async () => {
    await allTo(ctx, cs, she.who, beside(he), he.who, 'the way into Shushishi');
    for (const c of cs) { await clearFoes(ctx, c, { keep: [he.who] }); await noPrice(ctx, c); }
  });
  await converse(ctx, a, he.who, he.asks);
  await reaches(a, Q, 50, 'he gives them to A');
  await holds(ctx, P, a, JEWELS.items, 1, 'he gave them to A');
  await P.setup('B kills him', () => strikes(ctx, b, he.who));
  for (const id of JEWELS.items) await takeFrom(ctx, b, he.who, id);
  await holds(ctx, P, b, JEWELS.items, 1, 'what he had on him');
  await holds(ctx, P, a, JEWELS.items, 1, 'a stranger killed theirs');
  await stillStands(ctx, a, he.who, 5_000, 'a stranger killed theirs');
  await countedAs(ctx, P, a, [he.who], 0, 'a stranger killed theirs');
  await noPrice(ctx, b);
  await P.setup('both back to her', () => allTo(ctx, cs, 'ex_cave_door_01', beside(she), she.who, 'the way back'));
  for (const [c, line, stage] of [[a, JEWELS.talked, 110], [b, JEWELS.killed, 100]]) {
    const had = await countOf(c, GOLD);
    await converse(ctx, c, she.who, [{ topic: JEWELS.topic, expectInfo: line }]);
    await reaches(c, Q, stage, 'she has them back');
    await paid(ctx, P, c, had, JEWELS.gold, 'her reward');
    await holds(ctx, P, c, JEWELS.items, 0, 'she has them back');
  }
}
export const PARTS = { 106013: wife, 106014: glass, 106015: tax, 106016: jewels };
const SAID = /phase\.escort|phase\.fork|quest\.party|quest\.corpse|player\.death|npc_kill|actor\.dropped|item\.unexplained/i;
export const LOOKS = {
  106013: [['mv_missingcompanion'], ['drerel indaren', 'falanu indaren'], SAID],
  106014: [['mv_angrytrader'], ['tinos drothan', ...GLASS.thieves], SAID],
  106015: [['mv_deadtaxman'], ['foryn gilnith', 'chargen class', 'thavere vedrano'], SAID],
  106016: [['mv_banditvictim'], ["dro'zhirr", 'aeta wave-breaker'], SAID],
};

export default (ctx) => runParts(ctx, '-3,-2', { id: 's2386', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2386_ONLY);
