// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2387: LETTERS AND SECRETS (OT3-1060). Four small favours of the roads (MV_*) with things there is one of, and people who go away when somebody has done with them. Nobody had played these with two
//   characters. S2387_ONLY=106017 plays one.
//   106017. The letters of Bugrol and Bashuk (MV_Bugrol), friends. WANTED: both end at 100 with one diamond each, and no letter is left over.
//   106018. Maurrie Aurmine and Nelos Onmar (MV_VictimRomance), strangers. Each is given her one glove. A brings the two together, and they go away (maurrieScript). WANTED: gone for A; both still there for
//           B, who goes on to the same end.
//   106019. The slave Daric Bielle looks for (MV_BountyHunter), strangers. B tells him (140, 150 gold) and has the slave for an enemy; A keeps the secret (120). WANTED: he fights B and not A, and lives for A
//           when B has killed him.
//   106020. The dead man with the pipe (MV_SkoomaCorpse), strangers. Both take the one pipe and the letter off him; A sells it back to Tsiya (20), B says that there was nothing (30) and keeps it.
// RED: the second one finds the body or the hand empty; two of a thing; somebody gone, or an enemy, in the other one's world; a line that answers the other one's story.
// NOT JUDGED: a kill that did not succeed, a place that could not be entered, no record in the server's store.
// HOOKED (logged as SEAM): the ways (Position, PositionCell), the blows (hitn:), more health, the price on the head set to 0.
// NOT PLAYED: the refusals (MV_Bugrol 25, MV_VictimRomance 50, MV_BountyHunter 40), what the people of Suran say about the slave (50, 60) and the shorter ways for an Argonian or somebody very well liked
//   (90, 100), the slave told to his face (130), the pipe sold on the second try (15).
// Pinned to the retail files by server/test/s2387plan.test.ts. RETAIL DATA + phase tables + managed peer + TEST_HOOKS. About 7, 8, 7 and 5 minutes, a guess. Unrun at commit time.
import { SCRIPT_CLASSES_RULES, deadExpr, goneExpr, standingExpr } from './_phase.mjs';
import { GOLD, LONG, countOf } from './_journey.mjs';
import { converse, reaches, stageNow } from './_trib.mjs';
import { players, runParts, tablesEnv, until } from './_parts.mjs';
import { HOME, allTo, away, beside, countedAs, fights, gamePlaces, holds, holdsTrue, meet, noPrice, paid, spotBy, stillStands, strikes, strips, together } from './_errand.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  106017: 'two friends carry the letters of Bugrol and Bashuk, and each has one diamond',
  106018: 'Maurrie and Nelos go away for the one who brought them together and wait for the other',
  106019: 'the slave is the enemy of the one who told, and speaks to the one who did not',
  106020: 'each of two strangers finds the pipe on the dead man',
};
export const NEEDS = {};
export const ORDER = [106017, 106018, 106019, 106020], EXTRA = [];
export const LIMIT_MS = { 106017: 12 * 60_000, 106018: 15 * 60_000, 106019: 13 * 60_000, 106020: 9 * 60_000 };
export const timeoutMs = 52 * 60_000;

export { HOME };
/** Who is met, as in s2383. */
export const WHO = {
  bugrol: { who: 'bugrol gro-bagul', cell: '-4,3', stands: [-25655, 26072, 1463], quest: 'mv_bugrol',
    asks: [{ greets: '2640199572654020499' }, { topic: 'help me', expectInfo: '206761854481713449' }, { choice: 1, expectInfo: '1822523079911950' }] },
  bashuk: { who: 'bashuk gra-bat', cell: "Caldera, Bashuk gra-Bat's House", stands: [126, 81, -114], quest: 'mv_bugrol',
    asks: [{ greets: '1893303262702017171' }, { topic: 'note from bugrol', expectInfo: '2315126544231858736' }] },
  maurrie: { who: 'maurrie aurmine', cell: '-2,-6', stands: [-10021, -42122, 356], quest: 'mv_victimromance',
    asks: [{ greets: '21922250931343914764' }, { topic: "maurrie's jewels", expectInfo: '31393271201148415693' }, { choice: 1, expectInfo: '3246023492512728471' }] },
  daric: { who: 'daric bielle', cell: "Suran, Desele's House of Earthly Delights", stands: [-552, -216, 10], quest: 'mv_bountyhunter',
    asks: [{ greets: '7369323042729617853' }, { topic: 'stupid slaves', expectInfo: '68263808293265924' }, { choice: 1, expectInfo: '17556321133049020413' }] },
  dranas: { who: 'dranas sarathram', cell: 'Suran, Suran Slave Market', stands: [33, -302, 10], quest: 'mv_bountyhunter',
    asks: [{ topic: 'haj-ei', expectInfo: '2594644062683919640' }, { topic: 'not his real name', expectInfo: '378827494105215493' }] },
  slave: { who: 'hides_his_eyes', cell: 'Suran, Suran Tradehouse', stands: [245, 493, 522], quest: 'mv_bountyhunter', asks: [] },
  tsiya: { who: 'tsiya', cell: "Balmora, Tsiya's House", stands: [136, -46, 135], quest: 'mv_skoomacorpse', asks: [{ topic: 'note from ernil', expectInfo: '25959573123342439' }] },
};
export const LETTERS = { back: '7466327432458532550', present: '90098216319059077', diamond: 'ingred_diamond_01', notes: ['bk_notefrombugrol', 'bk_notefrombashuk'] };
/** Nelos; the end of it, which depends on whether the player is a man (105) or a woman (100), and who is glad of it then. */
export const LOVE = { nelos: 'nelos onmar', topic: "maurrie's glove", takes: '2330831989973316120', glove: 'extravagant_glove_left_maur', note: 'bk_notefromnelos',
  ends: { 105: { says: '1774643442223216683', friend: 'emusette bracques', glad: '18467256072786617284', stage: 115 }, 100: { says: '2829522118217825567', friend: 'barnand erelie', glad: '482124058322145462', stage: 110 } } };
export const SLAVE = { topic: 'hides his eyes is haj-ei', told: '626856532363514661', gold: 150, angry: '83652556926559507', asked: '7783853278979516', kept: '810575671423331853' };
export const PIPE = { body: 'ernil omoran', item: 'apparatus_a_spipe_tsiya', note: 'bk_notefromernil', sold: '31458209292949325837', gold: 50, sugar: 'ingred_moon_sugar_01', none: '2186131443169943633' };
let places; // read once
const spotOf = (id) => spotBy(places ??= gamePlaces([LOVE.nelos, ...Object.values(LOVE.ends).map((e) => e.friend), PIPE.body]), id);

async function letters(ctx, P) {
  const w = WHO.bugrol, H = WHO.bashuk;
  const cs = await meet(ctx, P, 's87letters', w, { friends: true });
  await together(ctx, cs, w, w.asks, 20);
  await P.setup('both to Bashuk', () => allTo(ctx, cs, w.who, beside(H, 50), H.who, 'the way to Caldera'));
  await together(ctx, cs, H, H.asks, 35);
  await P.setup('both back to Bugrol', () => allTo(ctx, cs, H.who, beside(w), w.who, 'the way back'));
  await together(ctx, cs, w, [{ topic: 'note from bashuk', expectInfo: LETTERS.back }], 40);
  await together(ctx, cs, w, [{ topic: 'present', expectInfo: LETTERS.present }], 100);
  for (const c of cs) { await holds(ctx, P, c, [LETTERS.diamond], 1, 'his present, once'); await holds(ctx, P, c, LETTERS.notes, 0, 'both letters were handed over'); }
}

/** From Nelos with the glove to Maurrie with his letter; the stage it ends with. */
async function bringTogether(ctx, P, c, from) {
  const w = WHO.maurrie, Q = w.quest;
  await P.setup(`${c.name} to Nelos Onmar`, () => away(ctx, c, from, spotOf(LOVE.nelos), 'the way to Pelagiad'));
  if (!(await c.waitFor(standingExpr(LOVE.nelos), LONG, LOVE.nelos).then(() => true, () => false))) throw new Error(`${c.name} has her glove for Nelos Onmar, and he is not there`);
  await converse(ctx, c, LOVE.nelos, [{ topic: LOVE.topic, expectInfo: LOVE.takes }]);
  await reaches(c, Q, 60, 'he sends her a letter');
  await holds(ctx, P, c, [LOVE.glove], 0, 'he has it');
  await P.setup(`${c.name} back to Maurrie`, () => allTo(ctx, [c], LOVE.nelos, beside(w), w.who, 'the way back'));
  await converse(ctx, c, w.who, [{ topic: 'note from nelos' }]);
  const end = await until(ctx, async () => { const n = await stageNow(c, Q); return LOVE.ends[n] ? n : null; }, LONG);
  if (!end) throw new Error(`${c.name} gave Maurrie the letter, and ${Q} reads ${await stageNow(c, Q)}`);
  await holds(ctx, P, c, [LOVE.note], 0, 'she has it');
  return LOVE.ends[end];
}
async function lovers(ctx, P) {
  const w = WHO.maurrie, Q = w.quest;
  const cs = await meet(ctx, P, 's87love', w), [a, b] = cs;
  for (const c of cs) { await converse(ctx, c, w.who, w.asks); await reaches(c, Q, 40, 'she gives her glove'); }
  for (const c of cs) await holds(ctx, P, c, [LOVE.glove], 1, 'she gave it to each');
  const end = await bringTogether(ctx, P, a, w.who);
  await P.setup('A to the one who is glad of it', () => allTo(ctx, [a], w.who, spotOf(end.friend), end.friend));
  await converse(ctx, a, end.friend, [{ topic: 'maurrie aurmine', expectInfo: end.glad }]);
  await reaches(a, Q, end.stage, 'they are gone together');
  await stillStands(ctx, b, w.who, 10_000, 'she went away with him for A alone');
  await P.setup('A back to where she stood', () => away(ctx, a, end.friend, beside(w), 'the way back'));
  if (!(await holdsTrue(ctx, a, goneExpr(w.who), 30_000))) P.fault('they went away together, and Maurrie stands there before A');
  await bringTogether(ctx, P, b, w.who);
}

async function slave(ctx, P) {
  const D = WHO.daric, M = WHO.dranas, S = WHO.slave, Q = D.quest;
  const cs = await meet(ctx, P, 's87slave', D), [a, b] = cs;
  for (const c of cs) { await converse(ctx, c, D.who, D.asks); await reaches(c, Q, 30, 'whom he looks for'); }
  await P.setup('both to the slave market', () => allTo(ctx, cs, D.who, beside(M, 50), M.who, 'the way through Suran'));
  for (const c of cs) { await converse(ctx, c, M.who, M.asks); await reaches(c, Q, 80, 'who he is'); }
  await P.setup('B back to Daric Bielle', () => allTo(ctx, [b], M.who, beside(D), D.who, 'the way back'));
  const had = await countOf(b, GOLD);
  await converse(ctx, b, D.who, [{ topic: SLAVE.topic, expectInfo: SLAVE.told }]);
  await reaches(b, Q, 140, 'B told');
  await paid(ctx, P, b, had, SLAVE.gold, 'for the name');
  await P.setup('both to the tradehouse', async () => { await allTo(ctx, [a], M.who, beside(S), S.who, 'the way through Suran'); await allTo(ctx, [b], D.who, beside(S, 105), S.who, 'the way through Suran'); });
  await converse(ctx, b, S.who, [{ topic: SLAVE.topic, expectInfo: SLAVE.angry }]);
  if (!(await until(ctx, () => fights(b, S.who), 30_000))) P.fault('B told his master, and he does not turn on B');
  if (await fights(a, S.who)) P.fault("A's page has him fighting: he turned on a stranger");
  await converse(ctx, a, S.who, [{ topic: SLAVE.topic, expectInfo: SLAVE.asked }, { choice: 1, expectInfo: SLAVE.kept }]);
  await reaches(a, Q, 120, 'A keeps his secret');
  await P.setup('B kills him', () => strikes(ctx, b, S.who));
  await stillStands(ctx, a, S.who, 8_000, 'a stranger killed theirs');
  await countedAs(ctx, P, a, [S.who], 0, 'a stranger killed theirs');
  await countedAs(ctx, P, b, [S.who], 1, 'B killed him');
  await noPrice(ctx, b);
}

async function pipe(ctx, P) {
  const w = WHO.tsiya, Q = w.quest, TOOK = [PIPE.item, PIPE.note];
  const cs = await P.setup('two strangers beside the dead man', async () => {
    const two = (await players(ctx, P, 's87pipe', HOME.cell)).cs;
    for (const [i, c] of two.entries()) { await away(ctx, c, HOME.door, spotOf(PIPE.body), 'the way there', { i }); await c.waitFor(deadExpr(PIPE.body), 90_000, `${c.name} sees the dead man`); }
    return two;
  }), [a, b] = cs;
  for (const c of cs) for (const id of TOOK) await strips(ctx, P, c, PIPE.body, id, 1);
  for (const c of cs) await holds(ctx, P, c, TOOK, 1, 'each found it on him');
  await P.setup('both to Tsiya', () => allTo(ctx, cs, PIPE.body, beside(w, 50), w.who, 'the way to Balmora'));
  const gold = await countOf(a, GOLD), sugar = await countOf(a, PIPE.sugar), his = await countOf(b, GOLD);
  await converse(ctx, a, w.who, [...w.asks, { choice: 1, expectInfo: PIPE.sold }]);
  await reaches(a, Q, 20, 'she has it back');
  await converse(ctx, b, w.who, [...w.asks, { choice: 2, expectInfo: PIPE.none }]);
  await reaches(b, Q, 30, 'B says nothing of it');
  await paid(ctx, P, a, gold, PIPE.gold, 'for the pipe');
  await holds(ctx, P, a, [PIPE.sugar], sugar + 10, 'for the pipe');
  await holds(ctx, P, a, TOOK, 0, 'she has them');
  await paid(ctx, P, b, his, 0, 'she paid a stranger');
  await holds(ctx, P, b, TOOK, 1, 'a stranger sold theirs');
}
export const PARTS = { 106017: letters, 106018: lovers, 106019: slave, 106020: pipe };
const SAID = /phase\.fork|quest\.party|quest\.corpse|private|player\.death|npc_kill|item\.unexplained/i;
export const LOOKS = {
  106017: [['mv_bugrol'], ['bugrol gro-bagul', 'bashuk gra-bat'], SAID],
  106018: [['mv_victimromance'], ['maurrie aurmine', 'nelos onmar'], SAID],
  106019: [['mv_bountyhunter'], ['hides_his_eyes', 'daric bielle'], SAID],
  106020: [['mv_skoomacorpse'], ['ernil omoran', 'tsiya'], SAID],
};

export default (ctx) => runParts(ctx, '-3,-2', { id: 's2387', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2387_ONLY);
