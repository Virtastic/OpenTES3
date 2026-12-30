// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2383: THE SAME TRAVELLER, TWO ENDS (OT3-1060). Four of the people on the roads who ask to be taken along (MV_*). In each part two strangers stand before the same one, both offer to help, and each
//   has a copy who follows. Then A brings theirs home, and B's comes to another end. Nobody had played these with two characters. S2383_ONLY=106001 plays one.
//   106001. Paur Maston (MV_TraderMissed). B's is killed on the way (90); A brings theirs to Vanjirra in Molag Mar. She thanks A with her amulet (100) and pays B for the news of the death (130).
//   106002. Pemenie (MV_TraderAbandoned). B kills theirs (110) and takes the boots off the body; A brings theirs to Gnaar Mok and is given them (100). WANTED: one pair each.
//   106003. Malexa, out of the shrine of Ashalmawia (MV_CultistVictim), with a door between. B's dies in the shrine, A's comes home to Sason. He pays A 200 (100) and hears of her death from B (110).
//   106004. Reeh-Jah (MV_RunawaySlave). A brings him to the Argonian Mission (100, a belt), B back to the slave market of Tel Aruhn (105, 150 gold). Nobody dies.
// RED: he or she does not follow the second of the two, or does not come along; B's one is dead and A's is gone too, or the other way round; a death in the wrong record; a line that answers the other
//   one's story (expectInfo names what was said instead); two rewards.
// NOT JUDGED: a kill that did not succeed, a place that could not be entered, no record in the server's store.
// HOOKED (logged as SEAM): the ways (Position, PositionCell; the traveller must come along by themselves), the blows (hitn:), more health, how the speakers came to like the player, the cultists of the
//   shrine killed first, the price on the head set to 0.
// NOT PLAYED: the walk itself with its fights, refusing them, leaving them somewhere ("Wait here"), Pemenie asked about the bounty (40 to 70), Paur Maston met after Vanjirra (15), the stages of a death on
//   the way that their scripts write only while they still follow (MV_RunawaySlave 90). The pilgrims and Teris Raledran are s2384.
// Pinned to the retail files by server/test/s2383plan.test.ts. RETAIL DATA + phase tables + managed peer + TEST_HOOKS. About 7 minutes each, a guess. Unrun at commit time.
import { SCRIPT_CLASSES_RULES, deadOrGoneExpr, standingExpr } from './_phase.mjs';
import { GOLD, LONG, countOf } from './_journey.mjs';
import { converse, reaches } from './_trib.mjs';
import { clearFoes, takeFrom } from './_daedric.mjs';
import { runParts, tablesEnv } from './_parts.mjs';
import { HOME, arrives, away, beside, brings, comesAlong, countedAs, gamePlaces, holds, holdsTrue, liked, meet, noPrice, paid, spotBy, stillStands, strikes, thanked } from './_errand.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  106001: 'Paur Maston reaches his partner with me, though he died on the way with a stranger, and she tells us apart',
  106002: 'Pemenie gives me her boots, and the stranger who killed her has a pair too, one each',
  106003: 'Malexa comes home with me out of the shrine where a stranger lost her, and Sason tells us apart',
  106004: 'Reeh-Jah goes free with me and back to his owner with a stranger',
};
export const NEEDS = {};
export const ORDER = [106001, 106002, 106003, 106004], EXTRA = [];
export const LIMIT_MS = { 106001: 11 * 60_000, 106002: 10 * 60_000, 106003: 13 * 60_000, 106004: 11 * 60_000 };
export const timeoutMs = 48 * 60_000;

export { HOME };
/** The travellers: where they stand, the talk that has them follow (its last line does it) and the stage of it. */
export const WHO = {
  paur: { who: 'paur maston', cell: '5,-8', stands: [48934, -62266, 988], quest: 'mv_tradermissed', follows: 30,
    asks: [{ topic: 'business partner', expectInfo: '1299818210450917823' }, { topic: 'dangerous trip', expectInfo: '30315275591875210745' }, { choice: 1, expectInfo: '1007580052588126661' }] },
  pemenie: { who: 'pemenie', cell: '-4,3', stands: [-32489, 31812, 1380], quest: 'mv_traderabandoned', follows: 20,
    asks: [{ topic: 'making a deal', expectInfo: '27049231571584021920' }, { choice: 1, expectInfo: '2776131344260117780' }] },
  sason: { who: 'sason', cell: '-8,15', stands: [-57527, 125066, 1129], quest: 'mv_cultistvictim', // he sends for her; she is in the shrine
    asks: [{ greets: '13612846372145457' }, { topic: 'taken by cultists', expectInfo: '12283819899019726' }, { topic: 'unholy ritual', expectInfo: '1059827279277047471' }, { choice: 1, expectInfo: '2905825901273472750' }] },
  malexa: { who: 'malexa', cell: 'Ashalmawia, Shrine', stands: [-1854, 1513, -451], quest: 'mv_cultistvictim', follows: 50, asks: [{ greets: '14456235171159527725' }] },
  reeh: { who: 'reeh_jah', cell: '11,-1', stands: [97575, -1846, 703], quest: 'mv_runawayslave', likes: 50,
    asks: [{ greets: '20727251481385023481' }, { topic: 'must get home', expectInfo: '1346910058101422147' }] },
};
/** What follows on Reeh-Jah's "must get home": A takes him to the mission, B back. */
export const FREE = { choice: 1, expectInfo: '2620220904355927702', stage: 30 }, BACK = { choice: 2, expectInfo: '6773302951545014614', stage: 35 };
/** The ends: whose place, or which cell, and the lines there. */
export const ENDS = {
  vanjirra: { who: 'vanjirra', arrived: 95, thanks: '19440298672556929048', amulet: 'light amulet', sorry: '905232419206199259', gold: 50 },
  mok: { cell: '-8,3', at: [-59353, 26264, 256], thanks: '29300200673009117112', boots: 'boots of blinding speed[unique]' }, // beside Caryarel, who lives there
  sason: { who: 'sason', thanks: '31636170671217310457', gold: 200, sorry: '251241723426664399' },
  mission: { cell: 'Ebonheart, Argonian Mission', at: [-268, -488, 341], who: 'im_kilaya', arrived: 97, thanks: '1311318669934126791', belt: 'blood belt' }, // its street door puts one there
  market: { who: 'savile imayn', arrived: 103, thanks: '44032433680631332', gold: 150 },
};
let places; // read once
const spotOf = (id) => spotBy(places ??= gamePlaces([ENDS.vanjirra.who, ENDS.market.who]), id);

/** Both ask, one after the other; each has their own to follow them. */
async function bothAsk(ctx, P, cs, w) {
  for (const c of cs) {
    await converse(ctx, c, w.who, w.asks);
    await reaches(c, w.quest, w.follows, `${w.who} comes along`);
    await comesAlong(ctx, P, c, w.who);
  }
}
/** B's dies; A's does not, and the server's records say so. */
async function bLoses(ctx, P, a, b, w, stage) {
  await P.setup(`B kills their ${w.who}`, () => strikes(ctx, b, w.who));
  if (stage) await reaches(b, w.quest, stage, 'a death on the way');
  await countedAs(ctx, P, b, [w.who], 1, 'B killed the one who followed B');
  await countedAs(ctx, P, a, [w.who], 0, 'a stranger killed theirs');
  await noPrice(ctx, b);
}

async function paur(ctx, P) {
  const w = WHO.paur, V = ENDS.vanjirra;
  const [a, b] = await meet(ctx, P, 's83paur', w);
  await bothAsk(ctx, P, [a, b], w);
  await brings(ctx, a, w.who, spotOf(V.who), 'the way to Molag Mar');
  await arrives(ctx, a, w.quest, V.arrived, 'he stands before his partner');
  await bLoses(ctx, P, a, b, w, 90);
  await stillStands(ctx, a, w.who, 5_000, 'a stranger lost theirs');
  await converse(ctx, a, V.who, [{ topic: 'reward', expectInfo: V.thanks }]);
  await reaches(a, w.quest, 100, 'her thanks');
  await P.setup('B to Molag Mar', async () => { await away(ctx, b, 'ex_de_shack_door', spotOf(V.who), 'the way to Molag Mar', { i: 1 }); await b.waitFor(standingExpr(V.who), LONG, V.who); });
  const had = await countOf(b, GOLD);
  await converse(ctx, b, V.who, [{ topic: 'reward', expectInfo: V.sorry }]);
  await reaches(b, w.quest, 130, 'what she says to his death');
  await paid(ctx, P, b, had, V.gold, 'for the news');
  await holds(ctx, P, a, [V.amulet], 1, 'her thanks');
  await holds(ctx, P, b, [V.amulet], 0, 'she thanked a stranger');
  if (!(await holdsTrue(ctx, b, deadOrGoneExpr(w.who), 20_000))) P.fault("B's Paur Maston is dead, and he stands beside his partner before B");
  if (!(await a.eval(standingExpr(w.who)))) P.fault("A brought him, and he is gone for A since B came");
}

async function pemenie(ctx, P) {
  const w = WHO.pemenie, E = ENDS.mok;
  const [a, b] = await meet(ctx, P, 's83pem', w);
  await bothAsk(ctx, P, [a, b], w);
  await bLoses(ctx, P, a, b, w, 110);
  await stillStands(ctx, a, w.who, 5_000, 'a stranger killed theirs');
  await takeFrom(ctx, b, w.who, E.boots);
  await holds(ctx, P, a, [E.boots], 0, 'a stranger took them off theirs');
  await brings(ctx, a, w.who, E, 'the way to Gnaar Mok');
  await thanked(ctx, a, w.who, E.thanks, w.quest, 100, 'she is where she wanted to go');
  for (const c of [a, b]) await holds(ctx, P, c, [E.boots], 1, 'one pair each');
}

async function malexa(ctx, P) {
  const he = WHO.sason, w = WHO.malexa, E = ENDS.sason;
  const [a, b] = await meet(ctx, P, 's83mal', he);
  for (const c of [a, b]) { await converse(ctx, c, he.who, he.asks); await reaches(c, he.quest, 40, 'he sends for her'); }
  await P.setup('both in the shrine, and it is quiet there', async () => {
    for (const [i, c] of [a, b].entries()) await away(ctx, c, he.who, beside(w), 'the way into Ashalmawia', { i });
    for (const c of [a, b]) { await clearFoes(ctx, c, { keep: [w.who] }); await c.waitFor(standingExpr(w.who), LONG, `${c.name} sees ${w.who}`); await noPrice(ctx, c); }
  });
  await bothAsk(ctx, P, [a, b], w);
  await bLoses(ctx, P, a, b, w);
  await stillStands(ctx, a, w.who, 5_000, 'a stranger lost theirs');
  const had = await countOf(a, GOLD);
  await brings(ctx, a, w.who, beside(he), 'the way out of Ashalmawia');
  await thanked(ctx, a, he.who, E.thanks, he.quest, 100, 'she is home');
  await paid(ctx, P, a, had, E.gold, 'his thanks');
  await P.setup('B back to Sason', async () => { await away(ctx, b, 'ex_dae_door_load_oval', beside(he), 'the way out of Ashalmawia', { i: 1 }); await b.waitFor(standingExpr(he.who), LONG, he.who); });
  const before = await countOf(b, GOLD);
  await converse(ctx, b, he.who, [{ topic: 'unholy ritual', expectInfo: E.sorry }]);
  await reaches(b, he.quest, 110, 'he knows that she is dead');
  await paid(ctx, P, b, before, 0, 'he pays for her life');
  if (!(await holdsTrue(ctx, b, deadOrGoneExpr(w.who), 20_000))) P.fault('B lost her, and she stands beside Sason before B');
  if (!(await a.eval(standingExpr(w.who)))) P.fault('A brought her home, and she is gone for A since B came');
}

async function reeh(ctx, P) {
  const w = WHO.reeh, M = ENDS.mission, S = ENDS.market;
  const [a, b] = await meet(ctx, P, 's83reeh', w);
  for (const [c, way] of [[a, FREE], [b, BACK]]) {
    await liked(ctx, c, w.who, w.likes);
    await converse(ctx, c, w.who, [...w.asks, { choice: way.choice, expectInfo: way.expectInfo }]);
    await reaches(c, w.quest, way.stage, 'he comes along');
    await comesAlong(ctx, P, c, w.who);
  }
  await brings(ctx, a, w.who, M, 'the way to Ebonheart');
  await arrives(ctx, a, w.quest, M.arrived, 'he is in the mission');
  await stillStands(ctx, b, w.who, 5_000, 'he left with a stranger');
  await brings(ctx, b, w.who, spotOf(S.who), 'the way to Tel Aruhn');
  await arrives(ctx, b, w.quest, S.arrived, 'he is back with his owner');
  const had = await countOf(b, GOLD);
  await converse(ctx, a, M.who, [{ topic: 'reeh-jah', expectInfo: M.thanks }]);
  await reaches(a, w.quest, 100, 'he is free');
  await converse(ctx, b, S.who, [{ topic: 'reeh-jah', expectInfo: S.thanks }]);
  await reaches(b, w.quest, 105, 'she has him back');
  await paid(ctx, P, b, had, S.gold, 'her reward');
  await holds(ctx, P, a, [M.belt], 1, "the mission's thanks");
  await holds(ctx, P, b, [M.belt], 0, 'the mission thanked a stranger');
  for (const c of [a, b]) if (!(await c.eval(standingExpr(w.who)))) P.fault(`${c.name} brought him there, and he is gone`);
}
export const PARTS = { 106001: paur, 106002: pemenie, 106003: malexa, 106004: reeh };
const SAID = /phase\.escort|phase\.fork|quest\.corpse|quest\.ondeath|player\.death|npc_kill|actor\.dropped|item\.unexplained/i;
export const LOOKS = {
  106001: [['mv_tradermissed'], ['paur maston', 'vanjirra'], SAID],
  106002: [['mv_traderabandoned'], ['pemenie'], SAID],
  106003: [['mv_cultistvictim'], ['malexa', 'sason'], SAID],
  106004: [['mv_runawayslave'], ['reeh_jah', 'im_kilaya', 'savile imayn'], SAID],
};

export default (ctx) => runParts(ctx, '-3,-2', { id: 's2383', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2383_ONLY);
