// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2390: THE WRONG WORD TO A PRINCE (OT3-1062). The ways a Daedric quest is lost, or put off, by a word: one of two players says it, the other goes on. s1261 to s1263 play the good ends of the same quests.
//   S2390_ONLY=106205 plays one.
//   106205. Azura's wager, friends (finding 1851). A disturbs Rayna Drolan (25: the wager is lost). WANTED: B stays at 10, finds Staada, kills her and has Azura's Star.
//   106206. Mehrunes Dagon's question, friends (findings 1850, 1851). It is open on B's page while A says no to his (25). WANTED: B stays at 10 with the question open; B's page is loaded anew, and the statue
//           asks B again and takes the yes (20).
//   106207. Malacath, strangers. A is an Orc, and A's page is loaded anew as soon as he has spoken (finding 1618); B lets Farvyn Oreyn off (the second answer: his two companions turn on B). WANTED: A kills
//           Farvyn and has the Helm; he stands for B, who can still kill him (60).
// RED: a stage by what the other one said; somebody gone who is still wanted; a statue silent for who has not failed; a line that answers the other one's story.
// NOT JUDGED: a kill that did not succeed, a place that could not be entered. PRINTED only: what the friend who failed gets from the other one's next steps (kinder than the original, as finding 1851 left it), and
//   what A sees of the companions' fight with B. Which of his two greetings Malacath speaks cannot be read by the page: an Orc and anybody else are both sent (10).
// HOOKED (logged as SEAM): the ways (Position, PositionCell), the blows (hitn:), more health, the race (applyrace:; the server keeps the old one, so it lasts until the new page), the box's button (bot:msgbox:), whoever attacks on sight in a shrine killed first.
// NOT PLAYED: what Azura says to who has failed; a second Star or Razor (s1261, s1262).
// Pinned to the retail files by server/test/s2390plan.test.ts. RETAIL DATA + phase tables + managed peer + TEST_HOOKS. About 8, 7 and 11 minutes, a guess. Unrun at commit time.
import { SCRIPT_CLASSES_RULES, partyUp, standingExpr } from './_phase.mjs';
import { LONG, reloadPage } from './_journey.mjs';
import { converse, reaches, seam, stageNow } from './_trib.mjs';
import { activateAnswer } from './_hookanswer.mjs';
import { atStatue, boxOf, clearFoes, takeFrom } from './_daedric.mjs';
import { players, runParts, strong, tablesEnv, until } from './_parts.mjs';
import { HOME, allFrom, countedAs, fights, gamePlaces, holds, placeIn, spotBy, stillStands, strikes } from './_errand.mjs';
import * as MEHR from './s1261-mehrunes-razor.mjs';
import * as AZU from './s1262-azura-star.mjs';
import * as MAL from './s1263-malacath-bearclaw-helm.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  106205: "my friend disturbed Rayna Drolan, and I still win Azura's Star",
  106206: 'my friend said no to Mehrunes Dagon, my page was lost with his question open, and he asks me again',
  106207: 'Malacath pays the Orc whose page was lost, and Farvyn Oreyn lives for the one who let him off',
};
export const NEEDS = {};
export const ORDER = [106206, 106205, 106207], EXTRA = [];
export const LIMIT_MS = { 106205: 14 * 60_000, 106206: 12 * 60_000, 106207: 17 * 60_000 };
export const timeoutMs = 46 * 60_000;

export const PLACES = {
  azura: placeIn(AZU, 'shrine', AZU.SHRINE, -150), island: placeIn(AZU, 'island', AZU.ISLAND, 100), dagon: placeIn(MEHR, 'shrine', MEHR.SHRINE, 80),
  malacath: placeIn(MAL, 'shrine', MAL.SHRINE, -150), camp: placeIn(MAL, 'camp', MAL.CAMP, 150),
};
export const RAYNA = { who: AZU.RAYNA, disturbed: '130520164205134028' };
export const FARVYN = { off: '30958179731638013255', companions: ['dreynis nothro', 'vala herennius'] };
export const ORC = { race: 'orc', head: 'b_n_orc_m_head_01', hair: 'b_n_orc_m_hair_01' };
let places; // read once
const go = (ctx, cs, p, why, more = {}) => allFrom(ctx, cs, { ...PLACES, ...more }, p, why);

/** Two players in the shrine `p`, strangers or a party that A leads, with more health, and nobody left there who attacks on sight. */
const begin = (ctx, P, tag, p, { friends = false, first = async () => {} } = {}) => P.setup(`two ${friends ? 'friends' : 'strangers'} in "${p.cell}"`, async () => {
  const { cs } = await players(ctx, P, tag, HOME.cell);
  await first(cs);
  await strong(ctx, P, cs, 5);
  if (friends) await partyUp(ctx, cs[0], [[cs[1], `${tag}-b`]]);
  await go(ctx, cs, p, 'the way there');
  await ctx.sleep(3_000);
  for (const c of cs) await clearFoes(ctx, c);
  return cs;
});
const sees = async (c, who, why) => { if (!(await c.waitFor(standingExpr(who), 120_000, who).then(() => true, () => false))) throw new Error(`${c.name} does not see ${who}: ${why}`); };

async function wager(ctx, P) {
  const Q = AZU.QUEST, cs = await begin(ctx, P, 's90azura', PLACES.azura, { friends: true }), [a, b] = cs;
  for (const c of cs) await atStatue(ctx, c, AZU.STATUE, Q, 10, { what: "Azura's statue" });
  const shack = await P.setup('A into the shack of Rayna Drolan, B on the island', async () => {
    const s = { ...spotBy(places ??= gamePlaces([RAYNA.who]), RAYNA.who), via: RAYNA.who };
    await go(ctx, cs, PLACES.island, 'the voyage to the island');
    await go(ctx, [a], s, 'through her door');
    return s;
  });
  await converse(ctx, a, RAYNA.who, [{ greets: RAYNA.disturbed }]);
  await reaches(a, Q, 25, 'A disturbed her');
  await ctx.sleep(8_000);
  if ((await stageNow(b, Q)) !== 10) P.fault(`A disturbed her, and B's ${Q} reads ${await stageNow(b, Q)}, not 10`);
  await sees(b, AZU.STAADA, `${Q} reads ${await stageNow(b, Q)}`);
  await P.setup('B kills Staada', () => strikes(ctx, b, AZU.STAADA, 240_000));
  await reaches(b, Q, 20, "Staada's death", LONG);
  ctx.log(`   the ring: ${await takeFrom(ctx, b, AZU.STAADA, AZU.RING)}`);
  await P.setup('both back to the shrine', () => go(ctx, [b, a], PLACES.azura, 'the voyage back', { shack }));
  await atStatue(ctx, b, AZU.STATUE, Q, 30, { what: "Azura's statue" });
  await holds(ctx, P, b, [AZU.STAR], 1, 'her thanks');
  ctx.log(`   A, who failed her, reads ${Q} ${await stageNow(a, Q)}`);
}

/** The statue's question is open on `c`'s page. */
async function isAsked(ctx, c) {
  const got = await activateAnswer(ctx, c, MEHR.STATUE);
  if (got.missed) throw new Error(`${c.name} finds no statue of Mehrunes Dagon`);
  const open = await until(ctx, async () => { const r = await boxOf(c); return r?.msgbox && (r.msgboxButtons ?? []).length === 2; }, 180_000, 1_000);
  if (!open) throw new Error(`Mehrunes Dagon asks ${c.name} nothing (${MEHR.QUEST} ${await stageNow(c, MEHR.QUEST)})`);
}
async function question(ctx, P) {
  const Q = MEHR.QUEST, [a, b] = await begin(ctx, P, 's90dagon', PLACES.dagon, { friends: true });
  await isAsked(ctx, b);
  await reaches(b, Q, 10, 'the question');
  await atStatue(ctx, a, MEHR.STATUE, Q, 25, { button: 1, what: "Mehrunes Dagon's statue" });
  await ctx.sleep(8_000);
  if ((await stageNow(b, Q)) !== 10) P.fault(`A said no, and B's ${Q} reads ${await stageNow(b, Q)}, not 10`);
  if (!(await boxOf(b))?.msgbox) P.fault("A answered, and the question on B's page is gone");
  await P.setup("B's page is loaded anew", () => reloadPage(b));
  const back = await stageNow(b, Q);
  if (back !== null) P.fault(`B never answered, and ${Q} reads ${back} after the new page: he asks nobody who has a stage`);
  await atStatue(ctx, b, MEHR.STATUE, Q, 20, { button: 0, what: "Mehrunes Dagon's statue" });
  ctx.log(`   A, who said no, reads ${Q} ${await stageNow(a, Q)}`);
}

/** `c` is an Orc, as if made so at the beginning. */
async function isOrc(ctx, c) {
  seam(ctx, c, 'an Orc by applyrace:');
  await c.cmd(`applyrace:${ORC.race}:${ORC.head}:${ORC.hair}`);
  await ctx.sleep(1_500);
  await c.eval('window.omw.state.whoami = null; 1');
  await c.cmd('whoami');
  await c.waitFor('typeof window.omw.state.whoami === "string"', 15_000, `${c.name}: whoami answered`);
  const who = JSON.parse(await c.eval('window.omw.state.whoami'));
  if (String(who.race).toLowerCase() !== ORC.race) throw new Error(`${c.name} is no Orc but ${who.race}`);
}
async function falseHero(ctx, P) {
  const Q = MAL.QUEST, cs = await begin(ctx, P, 's90orc', PLACES.malacath, { first: ([a]) => isOrc(ctx, a) }), [a, b] = cs;
  await atStatue(ctx, a, MAL.STATUE, Q, 10, { what: "Malacath's statue" });
  await P.setup("A's page is loaded anew", () => reloadPage(a));
  await atStatue(ctx, b, MAL.STATUE, Q, 10, { what: "Malacath's statue" });
  await reaches(a, Q, 10, 'the charge before the new page');
  await P.setup('both to the camp', () => go(ctx, cs, PLACES.camp, 'the way to the camp near Gnaar Mok'));
  for (const c of cs) await sees(c, MAL.FARVYN, `${Q} reads ${await stageNow(c, Q)}`);
  await converse(ctx, b, MAL.FARVYN, [{ topic: 'kharag gro-khar', expectInfo: MAL.INFO.confront }, { choice: 2, expectInfo: FARVYN.off }]);
  await reaches(b, Q, 50, 'he has owned up to it');
  if (!(await until(ctx, async () => (await Promise.all(FARVYN.companions.map((w) => fights(b, w)))).some(Boolean), LONG))) P.fault('B let him off, and neither of his companions turns on B');
  ctx.log(`   on A's page: ${(await Promise.all(FARVYN.companions.map(async (w) => `${w} ${await fights(a, w) ? 'fights' : 'does not fight'}`))).join(', ')}`);
  if ((await stageNow(a, Q)) !== 10) P.fault(`B talked with him, and A's ${Q} reads ${await stageNow(a, Q)}, not 10`);
  await P.setup('A kills him', () => strikes(ctx, a, MAL.FARVYN, 240_000));
  await reaches(a, Q, 60, 'the last of the Oreyns is dead', LONG);
  await stillStands(ctx, b, MAL.FARVYN, 10_000, 'a stranger killed theirs');
  if ((await stageNow(b, Q)) !== 50) P.fault(`a stranger killed him, and B's ${Q} reads ${await stageNow(b, Q)}, not 50`);
  await countedAs(ctx, P, b, [MAL.FARVYN], 0, 'a stranger killed theirs');
  await P.setup('B kills him after all', () => strikes(ctx, b, MAL.FARVYN, 240_000));
  await reaches(b, Q, 60, 'the last of the Oreyns is dead', LONG);
  await countedAs(ctx, P, a, [MAL.FARVYN], 1, 'A killed him once');
  await P.setup('A back to the shrine', () => go(ctx, [a], PLACES.malacath, 'the way back'));
  await atStatue(ctx, a, MAL.STATUE, Q, 70, { what: "Malacath's statue" });
  await holds(ctx, P, a, [MAL.HELM], 1, 'his thanks');
}
export const PARTS = { 106205: wager, 106206: question, 106207: falseHero };
const LINES = /phase\.fork|quest\.party|quest\.corpse|stuck_repair|private|player\.death|npc_kill|item\.unexplained/i;
export const LOOKS = {
  106205: [['da_azura'], ['golden saint_staada', 'rayna drolan'], LINES],
  106206: [['da_mehrunes'], [], LINES],
  106207: [['da_malacath'], ['farvyn oreyn', 'dreynis nothro', 'vala herennius'], LINES],
};

export default (ctx) => runParts(ctx, '-3,-2', { id: 's2390', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2390_ONLY);
