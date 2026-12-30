// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2384: ARRIVING TOGETHER (OT3-1060). The other people on the roads who are taken somewhere (MV_*): this time both players arrive, as friends with ONE traveller, or as strangers with one EACH, side by
//   side at the same place. Nobody had played these with two characters. S2384_ONLY=106005 plays one.
//   106005. Fonus Rathryon to Koal Cave (MV_PoorPilgrim), friends: A asks, both walk with him. WANTED: one Fonus for the two of them, both at 100, A has his 150 gold, B 150 or nothing, never more.
//   106006. Viatrix Petilia to the shrine at the Ghostgate (MV_RichPilgrim), strangers who arrive in the same minute. WANTED: each has their own, each at 100 with 100 gold, and sees one of her.
//   106007. Edras Oril, lost near his friend Thoronor (MV_StrayedPilgrim), friends: they kill one kagouti each, Edras wants two dead and follows A to Thoronor. WANTED: both kills count for both, once;
//           both end at 100 with one amulet each.
//   106008. Teris Raledran and his guar Rollie to Vivec (MV_RichTrader), strangers: B killed the guar before the first word. WANTED: A's guar lives and A is paid 200 (100), B 100 (105).
// RED: the friend beside A is left behind in the story; two of the traveller before one player, or none; one of the two arrivals is not noticed; a friend is paid twice; a kill that counts for one only, or twice; a line that answers the other one's story.
// NOT JUDGED: a kill that did not succeed, a place that could not be entered, no record in the server's store.
// HOOKED (logged as SEAM): the ways (Position, PositionCell; the traveller must come along by themselves), the blows (hitn:), more health, how the speakers came to like the player, the price on the head.
// NOT PLAYED: the complaints of the two pilgrims every 12 minutes (25 to 110, 40 to 120), refusing them, Edras led past the kagouti unseen (27, 45), the deaths of Edras and Thoronor (110, 115),
//   the stages of a pilgrim's death that their scripts write only while they still follow (120, 130, 110). KNOWN, LOW, LEFT: Rollie goes on following the Teris everybody sees, not the copy that walks with
//   the player; Teris only asks that the guar lives.
// Pinned to the retail files by server/test/s2384plan.test.ts. RETAIL DATA + phase tables + managed peer + TEST_HOOKS. About 7 minutes each, a guess. Unrun at commit time.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, rowOf, standingExpr } from './_phase.mjs';
import { GOLD, LONG, countOf } from './_journey.mjs';
import { converse, reaches, stageNow } from './_trib.mjs';
import { runParts, tablesEnv } from './_parts.mjs';
import { HOME, allTo, arrives, away, beside, brings, comesAlong, countedAs, forBoth, gamePlaces, holds, liked, meet, noPrice, paid, spotBy, stillStands, strikes, strikesAll, thanked, together } from './_errand.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  106005: 'Fonus Rathryon reaches Koal Cave with two friends, and nobody is paid twice',
  106006: 'two strangers bring Viatrix Petilia to the shrine side by side, and each is thanked',
  106007: 'two friends clear the way for Edras Oril and bring him to Thoronor, and each has the amulet',
  106008: 'Teris Raledran pays me for the guar that lives and a stranger for the one that does not',
};
export const NEEDS = {};
export const ORDER = [106005, 106006, 106007, 106008], EXTRA = [];
export const LIMIT_MS = { 106005: 11 * 60_000, 106006: 11 * 60_000, 106007: 13 * 60_000, 106008: 12 * 60_000 };
export const timeoutMs = 50 * 60_000;

export { HOME };
/** The travellers, as in s2383. */
export const WHO = {
  fonus: { who: 'fonus rathryon', cell: '-5,12', stands: [-34765, 100066, 1671], quest: 'mv_poorpilgrim', follows: 20,
    asks: [{ topic: 'help a poor pilgrim', expectInfo: '2672126521573514293' }, { choice: 1, expectInfo: '309231431952022127' }] },
  viatrix: { who: 'viatrix petilia', cell: '-3,5', stands: [-18472, 48352, 1183], quest: 'mv_richpilgrim', follows: 20, likes: 35,
    asks: [{ topic: 'escort', expectInfo: '2787118627358723517' }, { choice: 1, expectInfo: '32399121261368227557' }] },
  thoronor: { who: 'thoronor', cell: '2,-4', stands: [17079, -31064, 806], quest: 'mv_strayedpilgrim',
    asks: [{ topic: 'my friend', expectInfo: '16937111981711427434' }, { choice: 1, expectInfo: '289536152443426838' }] },
  edras: { who: 'edras oril', cell: '3,-4', stands: [24818, -32015, 999], quest: 'mv_strayedpilgrim',
    asks: [{ greets: '126541143720857347' }, { topic: 'my friend', expectInfo: '1785523218103341654' }, { choice: 3, expectInfo: '535518496471122057' }] },
  teris: { who: 'teris raledran', cell: '3,-7', stands: [31620, -55061, 773], quest: 'mv_richtrader', follows: 20,
    asks: [{ topic: 'be of some use', expectInfo: '9316114671971210465' }, { choice: 1, expectInfo: '61247831742318017' }] },
};
/** The ends: what their scripts measure to and how near, and the lines there. */
export const ENDS = {
  koal: { mark: 'ex_cave_door_01_koal', within: 400, arrived: 90, thanks: '21902236681720919358', gold: 150 },
  shrine: { mark: 'furn_shrine_vivec_cure_03', within: 512, from: { x: 21772, y: 38791 }, arrived: 95, thanks: '31423124081892923466', gold: 100 }, // from: the door of the Tower of Dawn
  friend: { arrived: 90, thanks: '1209127929138019572', amulet: 'amulet of slowfalling' },
  vivec: { mark: 'in_velothismall_ndoor_agrippina', within: 512, arrived: 90, alive: '1637761982177931739', gold: 200, dead: '3113587232413124358', less: 100 },
};
export const BEAST = 'kagouti_mating', BEASTS = { cell: '2,-4', at: [19930, -30970, 1380] }, FREED = { topic: 'kagouti', expectInfo: '2967828969255723460', stage: 48 };
export const GUAR = 'guar_rollie_unique';
let places; // read once
const spotOf = (e) => spotBy(places ??= gamePlaces([ENDS.koal.mark, ENDS.shrine.mark, ENDS.vivec.mark]), e.mark, e.from);

const oneOf = async (P, c, who) => { const n = (await rowOf(c, who))?.n ?? 1; if (n !== 1) P.fault(`${c.name} sees ${n} of ${who}`); };

async function fonus(ctx, P) {
  const w = WHO.fonus, E = ENDS.koal;
  const [a, b] = await meet(ctx, P, 's84fonus', w, { friends: true });
  await forBoth(ctx, P, [a, b], w, w.asks, w.follows);
  await comesAlong(ctx, P, a, w.who);
  const had = [await countOf(a, GOLD), await countOf(b, GOLD)];
  await brings(ctx, a, w.who, spotOf(E), 'the way to Koal Cave');
  await P.setup('B after them', () => away(ctx, b, 'ex_velothi_loaddoor_01', spotOf(E), 'the way to Koal Cave', { i: 1 }));
  assert.ok(await b.waitFor(standingExpr(w.who), LONG, w.who).then(() => true, () => false), `B, A's friend, does not see ${w.who} at the cave`);
  await oneOf(P, b, w.who);
  await thanked(ctx, a, w.who, E.thanks, w.quest, 100, 'he is at the shrine');
  await ctx.sleep(8_000);
  if ((await stageNow(b, w.quest)) !== 100) await thanked(ctx, b, w.who, E.thanks, w.quest, 100, 'he is at the shrine');
  await paid(ctx, P, a, had[0], E.gold, 'for the way');
  const got = await countOf(b, GOLD) - had[1];
  ctx.log(`   B was paid ${got}`);
  if (got !== 0 && got !== E.gold) P.fault(`B was paid ${got}: ${E.gold} or, thanked with A, nothing`);
  for (const c of [a, b]) await oneOf(P, c, w.who);
}

async function viatrix(ctx, P) {
  const w = WHO.viatrix, E = ENDS.shrine;
  const cs = await meet(ctx, P, 's84via', w);
  for (const c of cs) {
    await liked(ctx, c, w.who, w.likes);
    await converse(ctx, c, w.who, w.asks);
    await reaches(c, w.quest, w.follows, 'she comes along');
    await comesAlong(ctx, P, c, w.who);
  }
  const had = await Promise.all(cs.map((c) => countOf(c, GOLD))), p = spotOf(E);
  await Promise.all(cs.map((c, i) => brings(ctx, c, w.who, { cell: p.cell, at: [p.at[0] + 90 * i, p.at[1], p.at[2]] }, 'the way to the Ghostgate')));
  for (const c of cs) await oneOf(P, c, w.who);
  await Promise.all(cs.map((c) => thanked(ctx, c, w.who, E.thanks, w.quest, 100, 'she stands before the shrine')));
  for (const [i, c] of cs.entries()) await paid(ctx, P, c, had[i], E.gold, 'for the way');
}

async function edras(ctx, P) {
  const T = WHO.thoronor, w = WHO.edras, E = ENDS.friend;
  const cs = await meet(ctx, P, 's84edras', T, { friends: true }), [a, b] = cs;
  await together(ctx, cs, T, T.asks, 20);
  await P.setup('both to Edras Oril', () => allTo(ctx, cs, T.who, beside(w), w.who));
  await together(ctx, cs, w, w.asks, 40);
  await P.setup('both to the kagouti', () => allTo(ctx, cs, w.who, BEASTS, BEAST));
  await P.setup('A kills one, B the other', async () => { await strikesAll(ctx, a, BEAST, 1); await strikesAll(ctx, b, BEAST, 2); });
  for (const c of cs) await countedAs(ctx, P, c, [BEAST], 2, 'one each, in one fight of two friends');
  await P.setup('back to Edras Oril', () => allTo(ctx, cs, 'flora_comberry_01', beside(w), w.who));
  await forBoth(ctx, P, cs, w, [{ topic: FREED.topic, expectInfo: FREED.expectInfo }], FREED.stage);
  await comesAlong(ctx, P, a, w.who);
  await brings(ctx, a, w.who, beside(T), 'the way to Thoronor');
  await arrives(ctx, a, w.quest, E.arrived, 'he stands before his friend');
  await P.setup('B after them', async () => { await away(ctx, b, 'flora_comberry_01', beside(T), 'the way to Thoronor', { i: 1 }); await b.waitFor(standingExpr(T.who), LONG, T.who); });
  await oneOf(P, b, w.who);
  await together(ctx, cs, T, [{ topic: 'my friend', expectInfo: E.thanks }], 100);
  for (const c of cs) await holds(ctx, P, c, [E.amulet], 1, 'his thanks, once');
}

async function teris(ctx, P) {
  const w = WHO.teris, E = ENDS.vivec;
  const [a, b] = await meet(ctx, P, 's84teris', w);
  await P.setup('B kills the guar', async () => { await b.waitFor(standingExpr(GUAR), LONG, GUAR); await strikes(ctx, b, GUAR); });
  await noPrice(ctx, b);
  await stillStands(ctx, a, GUAR, 8_000, 'a stranger killed it');
  await countedAs(ctx, P, a, [GUAR], 0, 'a stranger killed it');
  for (const c of [a, b]) {
    await converse(ctx, c, w.who, w.asks);
    await reaches(c, w.quest, w.follows, 'he comes along');
    await comesAlong(ctx, P, c, w.who);
  }
  for (const [i, [c, line, stage, gold]] of [[a, E.alive, 100, E.gold], [b, E.dead, 105, E.less]].entries()) {
    const p = spotOf(E), had = await countOf(c, GOLD);
    await brings(ctx, c, w.who, { cell: p.cell, at: [p.at[0] + 45 * i, p.at[1], p.at[2]] }, 'the way to Vivec');
    await arrives(ctx, c, w.quest, E.arrived, "he is at Agrippina Herennia's door", 2 * LONG);
    await converse(ctx, c, w.who, [{ topic: 'compensation', expectInfo: line }]);
    await reaches(c, w.quest, stage, 'he pays');
    await paid(ctx, P, c, had, gold, stage === 100 ? 'the guar lives' : 'the guar is dead');
  }
}
export const PARTS = { 106005: fonus, 106006: viatrix, 106007: edras, 106008: teris };
const SAID = /phase\.escort|phase\.fork|quest\.party|quest\.corpse|player\.death|npc_kill|actor\.dropped|item\.unexplained/i;
export const LOOKS = {
  106005: [['mv_poorpilgrim'], ['fonus rathryon'], SAID],
  106006: [['mv_richpilgrim'], ['viatrix petilia'], SAID],
  106007: [['mv_strayedpilgrim'], ['edras oril', 'thoronor', BEAST], SAID],
  106008: [['mv_richtrader'], ['teris raledran', GUAR], SAID],
};

export default (ctx) => runParts(ctx, '-3,-2', { id: 's2384', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2384_ONLY);
