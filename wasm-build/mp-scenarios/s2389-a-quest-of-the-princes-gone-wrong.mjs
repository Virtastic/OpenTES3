// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2389: A QUEST OF THE PRINCES GONE WRONG (OT3-1062). The ways a Daedric quest is lost by a kill or by being seen, by one of two players, while the other goes on. s1264 to s1266 play the good ends of the
//   same quests. S2389_ONLY=106201 plays one.
//   106201. Sheogorath's netch, strangers, each with a Fork of Horripilation in the pack. B kills it without the Fork in hand (55: lost). WANTED: A's netch floats and A stays at 10; A kills it with the Fork
//           (60) and has the Spear (70), and the statue has nothing for B.
//   106202. The same netch, friends (finding 1619). B is at 50 and kills it with the Fork (60); A, still at 10, has no Fork yet and strikes no blow. WANTED: A comes back with a Fork, the netch is there, and
//           A's own blows bring 60.
//   106203. Balyn Omavel, strangers, both with the poison (40). A is caught at his door (55); B kills him in the street and says so (57). WANTED: A's 55 is not B's, Balyn stands for A, and Taros Dral has the
//           word for the caught one for A and the word for the murderer for B.
//   106204. Duma gro-Lag, strangers. A kills him before asking anything; B hears of the shrine from M'Aiq (10). WANTED: Boethiah is silent for A and sends B (30), and Duma stands for B and takes the work (50).
// RED: somebody gone, or a stage, by what the other one did; no second Fork; a line that answers the other one's story (expectInfo names what was said instead); a statue that speaks to the wrong one.
// NOT JUDGED: a kill that did not succeed, a place that could not be entered, Balyn not seeing A at his door (it depends on the spot), no record in the server's store.
// HOOKED (logged as SEAM): the ways (Position, PositionCell), the blows (hitn:), more health, the Fork picked up by takeref: and wielded by use:, whoever attacks on sight in a shrine killed first, the price
//   on the head set to 0.
// NOT PLAYED: 55 between friends in step (it is shared, as finding 1851 left it); the refusals of Taros Dral (30) and Duma (45); Balyn's words while the poison is on its way.
// Pinned to the retail files by server/test/s2389plan.test.ts. RETAIL DATA + phase tables + managed peer + TEST_HOOKS. About 9, 11, 9 and 9 minutes, a guess. Unrun at commit time.
import { SCRIPT_CLASSES_RULES, deadOrGoneExpr, partyUp, standingExpr } from './_phase.mjs';
import { LONG, countUntil } from './_journey.mjs';
import { converse, reaches, stageNow } from './_trib.mjs';
import { activateAnswer } from './_hookanswer.mjs';
import { atStatue, clearFoes } from './_daedric.mjs';
import { Unjudged, players, runParts, strong, tablesEnv } from './_parts.mjs';
import { HOME, allFrom, arrives, countedAs, gamePlaces, holds, holdsTrue, noPrice, placeIn, spotBy, stillStands, strikes } from './_errand.mjs';
import * as SHEO from './s1264-sheogorath-bitter-mercy.mjs';
import * as BOE from './s1265-boethiah-goldbrand.mjs';
import * as MEPH from './s1266-mephala-khajiit-ring.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  106201: "the giant netch a stranger killed without the Fork is still mine to kill with it",
  106202: 'the giant netch my friend killed is there when I come back with a Fork of my own',
  106203: 'one is caught by Balyn, the other murders him, and Taros Dral tells them apart',
  106204: 'Boethiah is silent for the one who killed the sculptor and sends the other to him',
};
export const NEEDS = {};
export const ORDER = [106201, 106202, 106203, 106204], EXTRA = [];
export const LIMIT_MS = { 106201: 15 * 60_000, 106202: 16 * 60_000, 106203: 14 * 60_000, 106204: 14 * 60_000 };
export const timeoutMs = 62 * 60_000;

export const MAIQ = "m'aiq", DOOR = 'hlaalu_loaddoor_ 02_balyn';
export const PLACES = {
  sheogorath: placeIn(SHEO, 'shrine', SHEO.SHRINE, -150), shack: placeIn(SHEO, 'shack', SHEO.SHACK, 40), shore: placeIn(SHEO, 'shore', SHEO.SHORE, -150),
  hall: placeIn(MEPH, 'hall', MEPH.HALL, 60), street: placeIn(MEPH, 'street', MEPH.STREET, 120),
  manor: placeIn(BOE, 'manor', BOE.MANOR, 120), sea: placeIn(BOE, 'sea', BOE.SEA, BOE.SEA_DX),
};
/** What is said to the one who was caught, to the murderer, and to the murderer the second time; M'Aiq's word. */
export const SAID = { caught: '167835806235413657', murdered: '910887013066421075', again: '6182187442282824457', maiq: '304717208245646250' };
let places; // read once
const spotOf = (id) => spotBy(places ??= gamePlaces([MAIQ, DOOR]), id);
const go = (ctx, cs, p, why, more = {}) => allFrom(ctx, cs, { ...PLACES, ...more }, p, why);

/** Two players in `p`, strangers or a party that A leads, with more health, and nobody left there who attacks on sight. */
const begin = (ctx, P, tag, p, { friends = false, keep = [] } = {}) => P.setup(`two ${friends ? 'friends' : 'strangers'} in "${p.cell}"`, async () => {
  const { cs } = await players(ctx, P, tag, HOME.cell);
  await strong(ctx, P, cs, 5);
  if (friends) await partyUp(ctx, cs[0], [[cs[1], `${tag}-b`]]);
  await go(ctx, cs, p, 'the way there');
  await ctx.sleep(3_000);
  for (const c of cs) await clearFoes(ctx, c, { keep });
  return cs;
});
/** `c` picks up its own Fork in the shack, and wields it if `wield`. */
async function takesFork(ctx, c, wield) {
  await c.cmd(`takeref:${SHEO.FORK}`);
  if ((await countUntil(ctx, c, SHEO.FORK, (n) => n >= 1, 20_000)) < 1) throw new Error(`${c.name} finds no Fork of Horripilation in the shack`);
  if (wield) { await c.cmd(`use:${SHEO.FORK}`); await ctx.sleep(3_000); }
}
const seesNetch = async (c, why) => { if (!(await c.waitFor(standingExpr(SHEO.NETCH), 120_000, 'the netch').then(() => true, () => false))) throw new Error(`${c.name} sees no giant netch: ${why}`); };
/** `c` strikes the netch down with the Fork in hand. */
async function killsWithFork(ctx, P, c) {
  await P.setup(`${c.name} kills the netch with the Fork`, () => strikes(ctx, c, SHEO.NETCH, 240_000));
  await reaches(c, SHEO.QUEST, 60, 'the netch dead by the Fork', LONG);
}

async function barehanded(ctx, P) {
  const Q = SHEO.QUEST, cs = await begin(ctx, P, 's89netch', PLACES.sheogorath), [a, b] = cs;
  for (const c of cs) await atStatue(ctx, c, SHEO.STATUE, Q, 10, { what: "Sheogorath's statue" });
  await P.setup('both to the shack', () => go(ctx, cs, PLACES.shack, "the way to Big Head's island"));
  await takesFork(ctx, a, true);
  await takesFork(ctx, b, false);
  await P.setup('both to the shore', () => go(ctx, cs, PLACES.shore, 'the way to the netch'));
  for (const c of cs) await seesNetch(c, `${Q} reads ${await stageNow(c, Q)}`);
  await P.setup('B kills it without the Fork in hand', () => strikes(ctx, b, SHEO.NETCH, 240_000));
  await reaches(b, Q, 55, 'the netch dead by something else', LONG);
  await stillStands(ctx, a, SHEO.NETCH, 20_000, 'a stranger killed theirs');
  if ((await stageNow(a, Q)) !== 10) P.fault(`a stranger killed the netch, and A's ${Q} reads ${await stageNow(a, Q)}`);
  await killsWithFork(ctx, P, a);
  await countedAs(ctx, P, a, [SHEO.NETCH], 1, 'A killed one');
  await countedAs(ctx, P, b, [SHEO.NETCH], 1, 'B killed one');
  if ((await stageNow(b, Q)) !== 55) P.fault(`A killed the netch with the Fork, and B's ${Q} reads ${await stageNow(b, Q)}, not 55`);
  await P.setup('both back to the shrine', () => go(ctx, cs, PLACES.sheogorath, 'the way back'));
  await activateAnswer(ctx, b, SHEO.STATUE);
  await atStatue(ctx, a, SHEO.STATUE, Q, 70, { what: "Sheogorath's statue" });
  await holds(ctx, P, a, [SHEO.SPEAR], 1, 'his thanks');
  await holds(ctx, P, b, [SHEO.SPEAR], 0, 'B has failed him');
  await holds(ctx, P, a, [SHEO.FORK], 0, 'he took it back');
  if ((await stageNow(b, Q)) !== 55) P.fault(`B has failed, and the statue brought ${Q} to ${await stageNow(b, Q)}`);
}

async function friendsNetch(ctx, P) {
  const Q = SHEO.QUEST, cs = await begin(ctx, P, 's89step', PLACES.sheogorath, { friends: true }), [a, b] = cs;
  await atStatue(ctx, b, SHEO.STATUE, Q, 10, { what: "Sheogorath's statue" });
  await P.setup('B to the shack', () => go(ctx, [b], PLACES.shack, "the way to Big Head's island"));
  await converse(ctx, b, 'big head', [{ greets: SHEO.INFO.greetAt10 }, { topic: 'fork of horripilation', expectInfo: SHEO.INFO.fork }]);
  await reaches(b, Q, 50, 'Big Head on the Fork');
  await takesFork(ctx, b, true);
  await atStatue(ctx, a, SHEO.STATUE, Q, 10, { what: "Sheogorath's statue" }); // only now: a friend who is level with B would have B's steps
  await P.setup('both to the shore', () => go(ctx, [b, a], PLACES.shore, 'the way to the netch'));
  for (const c of cs) await seesNetch(c, `${Q} reads ${await stageNow(c, Q)}`);
  await killsWithFork(ctx, P, b);
  await ctx.sleep(8_000);
  if ((await stageNow(a, Q)) !== 10) P.fault(`A had no Fork and struck no blow, and ${Q} reads ${await stageNow(a, Q)}, not 10`);
  await countedAs(ctx, P, a, [SHEO.NETCH], 0, 'A struck no blow');
  ctx.log(`   the netch ${await a.eval(standingExpr(SHEO.NETCH)) ? 'floats' : 'is down'} on A's page now (either is right)`);
  await P.setup('A to the shack', () => go(ctx, [a], PLACES.shack, "the way to Big Head's island"));
  await takesFork(ctx, a, true);
  await P.setup('A back to the shore', () => go(ctx, [a], PLACES.shore, 'the way to the netch'));
  await seesNetch(a, 'a friend killed it while A had no Fork');
  await killsWithFork(ctx, P, a);
}

async function balyn(ctx, P) {
  const Q = MEPH.QUEST, cs = await begin(ctx, P, 's89balyn', PLACES.hall, { keep: [MEPH.TAROS] }), [a, b] = cs;
  for (const c of cs) {
    await converse(ctx, c, MEPH.TAROS, [{ topic: 'sensitive matters', expectInfo: MEPH.INFO.job }, { choice: 1, expectInfo: MEPH.INFO.help }]);
    await reaches(c, Q, 40, "Taros Dral's job");
  }
  await P.setup('B to the street, A to his door', async () => {
    await go(ctx, [b], PLACES.street, 'the way to Balmora');
    await b.waitFor(standingExpr(MEPH.BALYN), 90_000, `${b.name} sees ${MEPH.BALYN}`);
    await go(ctx, [a], spotOf(DOOR), 'the way to his door');
    await arrives(ctx, a, Q, 55, 'Balyn sees A at his door', 2 * LONG);
  });
  await ctx.sleep(8_000);
  if ((await stageNow(b, Q)) !== 40) P.fault(`Balyn caught A, and B's ${Q} reads ${await stageNow(b, Q)}, not 40`);
  await P.setup('B kills him', () => strikes(ctx, b, MEPH.BALYN));
  await noPrice(ctx, b);
  await stillStands(ctx, a, MEPH.BALYN, 8_000, 'a stranger killed theirs');
  await P.setup('both back to Taros Dral', () => go(ctx, cs, PLACES.hall, 'the way back'));
  await converse(ctx, b, MEPH.TAROS, [{ topic: 'sensitive matters', expectInfo: SAID.murdered }]);
  await reaches(b, Q, 57, 'he has heard of the murder');
  await converse(ctx, a, MEPH.TAROS, [{ topic: 'sensitive matters', expectInfo: SAID.caught }]);
  if ((await stageNow(a, Q)) !== 55) P.fault(`A was caught and killed nobody, and ${Q} reads ${await stageNow(a, Q)}, not 55`);
  await converse(ctx, b, MEPH.TAROS, [{ topic: 'sensitive matters', expectInfo: SAID.again }]);
  await countedAs(ctx, P, a, [MEPH.BALYN], 0, 'a stranger killed theirs');
  await countedAs(ctx, P, b, [MEPH.BALYN], 1, 'B killed him');
}

async function sculptor(ctx, P) {
  const Q = BOE.QUEST, [a, b] = await begin(ctx, P, 's89duma', PLACES.manor, { keep: [BOE.DUMA] });
  for (const c of [a, b]) await P.setup(`${c.name} sees Duma`, () => c.waitFor(standingExpr(BOE.DUMA), 90_000, BOE.DUMA));
  const m = await P.setup("where M'Aiq is", async () => ({ ...spotOf(MAIQ), via: MAIQ }));
  await P.setup("B to M'Aiq, and A kills Duma", async () => {
    await go(ctx, [b], m, "the way to M'Aiq");
    await b.waitFor(standingExpr(MAIQ), 90_000, `${b.name} sees ${MAIQ}`);
    await strikes(ctx, a, BOE.DUMA);
  });
  await noPrice(ctx, a);
  await converse(ctx, b, MAIQ, [{ topic: 'shrine of boethiah', expectInfo: SAID.maiq }]);
  await reaches(b, Q, 10, "M'Aiq's word");
  await P.setup('both out to the ruin', async () => { await go(ctx, [a, b], PLACES.sea, 'the swim to the ruin', { m }); for (const c of [a, b]) await clearFoes(ctx, c); });
  const said = await activateAnswer(ctx, a, BOE.RUIN);
  if (said.missed) throw new Unjudged('A found no statue at the ruin');
  await atStatue(ctx, b, BOE.RUIN, Q, 30, { what: "Boethiah's ruined shrine" });
  await ctx.sleep(20_000); // A asked first: whatever was to come for A has come by now
  if ((await stageNow(a, Q)) !== null) P.fault(`A killed the only sculptor, and Boethiah still sends A to him (${Q} ${await stageNow(a, Q)})`);
  await P.setup('both back to the manor', () => go(ctx, [a, b], PLACES.manor, 'the way back'));
  if (!(await b.waitFor(standingExpr(BOE.DUMA), 90_000, BOE.DUMA).then(() => true, () => false))) throw new Error('Boethiah sent B to Duma gro-Lag, whom a stranger killed, and he is not there');
  await converse(ctx, b, BOE.DUMA, [{ topic: 'sculptor', expectInfo: BOE.INFO.commission }, { choice: 1, expectInfo: BOE.INFO.agree }]);
  await reaches(b, Q, 50, 'he takes the work');
  if (!(await holdsTrue(ctx, a, deadOrGoneExpr(BOE.DUMA), 30_000))) P.fault('A killed Duma, and he stands before A again');
  await countedAs(ctx, P, a, [BOE.DUMA], 1, 'A killed him');
  await countedAs(ctx, P, b, [BOE.DUMA], 0, 'a stranger killed theirs');
}
export const PARTS = { 106201: barehanded, 106202: friendsNetch, 106203: balyn, 106204: sculptor };
const LINES = /phase\.fork|quest\.party|quest\.corpse|private|player\.death|npc_kill|item\.unexplained/i;
export const LOOKS = {
  106201: [['da_sheogorath'], ['netch_giant_unique'], LINES],
  106202: [['da_sheogorath'], ['netch_giant_unique', 'big head'], LINES],
  106203: [['da_mephala'], ['balyn omavel', 'taros dral'], LINES],
  106204: [['da_boethiah'], ['duma gro-lag', "m'aiq"], LINES],
};

export default (ctx) => runParts(ctx, '-3,-2', { id: 's2389', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2389_ONLY);
