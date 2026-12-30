// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2382: THE ERRANDS OF THE TOWNS, FOR TWO (OT3-1059). Nobody had played a town_* quest with two characters. Four parts, those first where the other one can break something. S2382_ONLY=105901 plays one.
//   105901. Larrius Varro and the five of the Council Club (town_balmora). Each hears his story. A, still a stranger, kills Thanelen Velas: he must stand for B. Then they are a party (B leads), B kills
//           him with A beside, and they share the other four. WANTED: each of the five counts ONCE in each one's record (his line asks for exactly one), he thanks both, one ring and one book each,
//           and whoever asks again gets nothing more.
//   105902. Ienas Sarandas and his one set of clothes (town_aldruhn, the five shops town_ald_*), strangers. A talks him into giving his things and going to the Temple; B, in the same room, then kills him
//           at home. WANTED: A has a set and so has B, nobody a second one; the five shops take A's as his debt (3) and B's as a dead man's (10); in the Temple he lives for A and not for B.
//   105903. The Gateway ghost and Uleni Heleran (town_sadrith), strangers. A persuades her: the ghost is gone for A, not for B. B kills her: the ghost is gone for B, and she still speaks to A.
//           Angaredhel thanks A for the papers (85) and B for her death (105), one ring each.
//   105904. The trade with the Zainab (town_tel_vos and its wise, she, he), friends. A asks the wise woman, B a woman and a man of the camp; both come back to Turedus Talanian. WANTED: both end at 35
//           with ONE amulet each, however much of it came through the friend.
// RED: a death that counts for the stranger beside it, or twice for the friend; somebody gone (or back) in the other one's world; a line that answers the other one's story (expectInfo names what
//   was said instead); two rings. HOW IT WOULD LOOK BEFORE ITS MENDS: 105901 without finding 642's says that A's record counts Thanelen Velas twice.
// NOT JUDGED: a kill that did not succeed, a room that could not be entered, no record in the server's store.
// HOOKED (logged as SEAM): the walks, the blows (hitn:), more health, how the speakers came to like the player, the price on the head set to 0 before a talk.
// NOT PLAYED: the rumours that begin the stories (town_balmora 1, 5, 10, 27, 29; town_sadrith 1; town_ald_ienas), Larrius's thanks with a price on the head (30: server/test/pardon2374.test.ts), the
//   ghost killed instead of banished (8: he stands up again and his death is everybody's, known and left), Ienas threatened or left alone (40, 35), the stages no line can reach (town_ald_* 5,
//   town_sadrith 50 to 60). town_vivec is OT3-3481.
// Pinned to the retail files by server/test/s2382plan.test.ts. RETAIL DATA + phase tables + managed peer + TEST_HOOKS. About 9, 10, 9 and 7 minutes, a guess. Unrun at commit time.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, deadOrGoneExpr, goneExpr, partyUp, standingExpr } from './_phase.mjs';
import { GOLD, LONG, countOf } from './_journey.mjs';
import { converse, reaches, stageNow } from './_trib.mjs';
import { takeFrom } from './_daedric.mjs';
import { players, runParts, strong, tablesEnv } from './_parts.mjs';
import { countedAs, holds, holdsTrue, liked, noPrice, stillStands, strikes, to } from './_errand.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  105901: 'the five of the Council Club count once for each of two friends, and Larrius Varro thanks both once',
  105902: 'Ienas Sarandas lives for the one who helped him and is dead for the one who killed him, and each has one set of his clothes',
  105903: 'the Gateway ghost and Uleni Heleran are gone only for the one who ended their story, each in their own way',
  105904: 'two friends bring the Zainab trade home together, and each is paid once',
};
export const NEEDS = {};
export const ORDER = [105901, 105902, 105903, 105904], EXTRA = [];
export const LIMIT_MS = { 105901: 13 * 60_000, 105902: 15 * 60_000, 105903: 13 * 60_000, 105904: 10 * 60_000 };
export const timeoutMs = 55 * 60_000;

const HUT = 'in_redoran_hut_door_01', TENT = 'in_ashl_door_02';
export const PLACES = {
  fort: { cell: 'Moonmoth Legion Fort, Interior', at: [244, 1862, -350], door: 'in_impsmall_loaddoor_01', who: 'larrius varro', stands: [244, 1962, -357] },
  club: { cell: 'Balmora, Council Club', at: [65, 424, -240], door: 'rent_balmora_council_door', who: 'marasa aren', stands: [-12, 403, -245] },
  house: { cell: "Ald-ruhn, Ienas Sarandas's House", at: [3845, 4690, 13735], door: HUT, who: 'ienas sarandas', stands: [3845, 4753, 13723] },
  temple: { cell: 'Ald-ruhn, Temple', at: [4552, 3921, 14756], door: 'in_velothismall_ndoor_01' }, // MoveSarandas puts him at 4612, 3921, 14746
  bevene: { cell: 'Ald-ruhn, Bevene Releth: Clothier', at: [-12, 320, -105], door: HUT, who: 'bevene releth', stands: [-12, 379, -115] },
  bivale: { cell: 'Ald-ruhn, Bivale Teneran: Clothier', at: [-142, 640, -110], door: 'in_r_s_door_01', who: 'bivale teneran', stands: [-142, 696, -123] },
  daynes: { cell: 'Ald-ruhn, Daynes Redothril: Pawnbroker', at: [-1, 305, -91], door: HUT, who: 'daynes redothril', stands: [-1, 364, -101] },
  llether: { cell: 'Ald-ruhn, Llether Vari: Enchanter', at: [970, 0, -502], door: 'in_ar_door_01', who: 'llether vari', stands: [1026, -46, -512] },
  tiras: { cell: 'Ald-ruhn, Tiras Sadus: General Merchandise', at: [-19, -160, -102], door: HUT, who: 'tiras sadus', stands: [-19, -102, -112] },
  inn: { cell: 'Sadrith Mora, Gateway Inn', at: [4057, 4658, 531], door: 'in_t_s_plain_door', who: 'angaredhel', stands: [3997, 4658, 521] },
  wing: { cell: 'Sadrith Mora, Gateway Inn: South Wing', at: [500, -110, 180], door: 'in_t_s_plain_door', who: 'gateway_haunt', stands: [734, -166, 173] },
  council: { cell: 'Sadrith Mora, Telvanni Council House', at: [250, 316, 365], door: 'in_t_door_small', who: 'arara uvulas', stands: [310, 316, 355] },
  guild: { cell: "Sadrith Mora, Wolverine Hall: Mage's Guild", at: [300, 430, 96], door: 'in_impsmall_loaddoor_01', who: 'arielle phiencel', stands: [241, 267, 86] },
  vos: { cell: "Tel Vos, Aryon's Chambers", at: [3105, 2328, 15487], door: 'in_t_l_door_01', who: 'turedus talanian', stands: [3105, 2388, 15477] },
  wise: { cell: "Zainab Camp, Wise Woman's Yurt", at: [195, 607, -334], door: 'in_ashl_door_01', who: 'sonummu zabamat', stands: [135, 607, -344] },
  tussi: { cell: "Zainab Camp, Tussi's Yurt", at: [-91, 536, -233], door: TENT, who: 'tussi', stands: [-151, 536, -243] },
  ababael: { cell: "Zainab Camp, Ababael Timsar-Dadisun's Yurt", at: [47, 600, -237], door: TENT, who: 'ababael timsar-dadisun', stands: [107, 604, -247] },
};
export const FIVE = ['thanelen velas', 'vadusa sathryon', 'marasa aren', 'madrale thirith', 'sovor trandel'];
const [THANELEN, ...FOUR] = FIVE;
export const LARRIUS = { story: '18193258797136311', told: ['136439944193813255', '28956259792824512752', '16124219811729521868', '10487264542732116629'], bloodbath: '305841595426487649', present: '224556293123381480',
  thanks: '1246037692797226500', again: '3014621102722632318', gives: ['ring_surrounding_unique', 'bookskill_speechcraft1'] };
export const CLOTHES = ['sarandas_amulet', 'sarandas_belt', 'sarandas_pants_2', 'sarandas_shirt_2', 'sarandas_ring_1', 'sarandas_ring_2', 'sarandas_shoes_2'];
export const IENAS = { asked: '755621398870423083', friendly: '783494950023670', on: '23939876240323066', gives: '1266284481779822971', temple: '261981432231976266' };
/** Each shop: who, its quest, what is said first (1), to who has his things from him (3), to who has them from his body (10). */
export const SHOPS = [
  { at: 'bevene', quest: 'town_ald_bevene', first: '30278122061007110588', debt: '649341947214187', dead: '32556192323116825901' },
  { at: 'bivale', quest: 'town_ald_bivale', first: '1570919043091617989', debt: '31656195732675914452', dead: '1730915595141957029' },
  { at: 'daynes', quest: 'town_ald_daynes', first: '16765227591265824402', debt: '24145139920453395', dead: '232153034183510400' },
  { at: 'llether', quest: 'town_ald_llethri', first: '16230191812744024182', debt: '26976122002561730362', dead: '2686059252347028537' },
  { at: 'tiras', quest: 'town_ald_tiras', first: '5037184171251128858', debt: '1182372591914630546', dead: '13512289772635318464' },
];
export const GHOST = { job: '951829803251657388', haunting: '21050220211288029122', arara: '220207212153138530', expert: '719013681137827099', uleni: '4100315981020626804', rumour: '102361280251481491',
  tells: ['2693016410435916237', '46547322305774795'], told: '1456224538238555412', papers: '2132219571122579920', deliver: '9713105022672519536', mage: '3272132299150223291',
  slain: '2894357981232220231', mageSlain: '261963968885613487', after: '8891108291020417774', ring: 'mage_ring', item: "bk_uleni's_papers" };
export const TRADE = { job: '14565236722240224144', yes: '1626524535912927357', wise: '2522726248437415432', wiseOn: '2310216424468220905', she: '4789216531527029884', he: '16264196901221710107',
  paidWise: '63898813151632051', paidShe: '255325752673924651', after: '2422028623156785801', amulet: 'amulet of levitating', gold: 100 };

const goes = (ctx, c, name, why, o) => to(ctx, c, PLACES, name, why, o);

async function council(ctx, P) {
  const Q = 'town_balmora', he = PLACES.fort.who;
  const [a, b] = await P.setup('both before Larrius Varro', async () => { const { cs } = await players(ctx, P, 's82club', PLACES.fort.cell); await strong(ctx, P, cs, 5); return cs; });
  for (const c of [a, b]) {
    await liked(ctx, c, he);
    await converse(ctx, c, he, [{ topic: 'nice present', expectInfo: LARRIUS.present }]);
    await reaches(c, Q, 3, 'he likes to be brought something nice');
    await converse(ctx, c, he, [{ topic: 'little story', expectInfo: LARRIUS.story }, ...LARRIUS.told.map((expectInfo, i) => ({ choice: i + 1, expectInfo }))]);
    await reaches(c, Q, 15, 'his little story');
    await converse(ctx, c, he, [{ topic: 'bloodbath', expectInfo: LARRIUS.bloodbath }]);
    await reaches(c, Q, 20, 'what he did not say');
  }
  await P.setup('both in the Council Club', () => Promise.all([a, b].map(async (c, i) => { await goes(ctx, c, 'club', 'the walk to Balmora', { i }); await c.waitFor(standingExpr(THANELEN), LONG, `${c.name} sees ${THANELEN}`); })));
  await P.setup(`A, a stranger, kills ${THANELEN}`, () => strikes(ctx, a, THANELEN));
  await stillStands(ctx, b, THANELEN, 8_000, "a stranger killed him, and B's own errand needs him");
  await countedAs(ctx, P, b, [THANELEN], 0, 'a stranger killed him');
  await P.setup('a party, B leading', () => partyUp(ctx, b, [[a, 's82club-a']]));
  if (!(await a.waitFor(standingExpr(THANELEN), LONG, 'him').then(() => true, () => false))) P.fault(`A is in B's party and does not see ${THANELEN}, whom B still has to kill`);
  await P.setup('B kills him, and they share the four', async () => {
    await strikes(ctx, b, THANELEN);
    for (const [i, who] of FOUR.entries()) await strikes(ctx, i % 2 ? b : a, who);
  });
  for (const c of [a, b]) await countedAs(ctx, P, c, FIVE, 1, 'his line asks for exactly one');
  await P.setup('back to the fort', async () => { for (const [i, c] of [a, b].entries()) { await noPrice(ctx, c); await goes(ctx, c, 'fort', 'the walk back', { i }); } });
  await converse(ctx, a, he, [{ topic: 'work', expectInfo: LARRIUS.thanks }]);
  await reaches(a, Q, 35, 'his thanks');
  await ctx.sleep(8_000); // a friend one step behind may be told with A
  const with_ = (await stageNow(b, Q)) === 35;
  ctx.log(`   B, beside A, is ${with_ ? 'thanked with A' : 'not yet thanked'}`);
  await converse(ctx, b, he, [{ topic: 'work', expectInfo: with_ ? LARRIUS.again : LARRIUS.thanks }]);
  await reaches(b, Q, 35, 'his thanks');
  await converse(ctx, a, he, [{ topic: 'work', expectInfo: LARRIUS.again }]);
  for (const c of [a, b]) await holds(ctx, P, c, LARRIUS.gives, 1, 'his present, once');
}

async function clothes(ctx, P) {
  const he = PLACES.house.who;
  const [a, b] = await P.setup('two strangers in his house', async () => { const { cs } = await players(ctx, P, 's82clothes', PLACES.house.cell); await strong(ctx, P, cs, 5); return cs; });
  await P.setup('he likes A well enough to listen', () => liked(ctx, a, he, 60));
  await converse(ctx, a, he, [{ topic: 'overdue payment', expectInfo: IENAS.asked }, { choice: 5, expectInfo: IENAS.friendly }, { choice: 7, expectInfo: IENAS.on }, { choice: 9, expectInfo: IENAS.gives }]);
  await reaches(a, 'town_aldruhn', 45, 'he gives his things and goes to the Temple');
  await holds(ctx, P, a, CLOTHES, 1, 'what he gave');
  await holds(ctx, P, b, CLOTHES, 0, 'he gave them to a stranger');
  assert.equal(await stageNow(b, 'town_aldruhn'), null, "a stranger's talk is in B's journal");
  await P.setup('A leaves', () => goes(ctx, a, 'bevene', 'the walk to the shops'));
  await stillStands(ctx, b, he, 10_000, 'he went to the Temple for A alone');
  await P.setup('B kills him at home', () => strikes(ctx, b, he));
  for (const id of CLOTHES) await takeFrom(ctx, b, he, id);
  await holds(ctx, P, b, CLOTHES, 1, 'what he wore');
  await holds(ctx, P, a, CLOTHES, 1, 'a stranger killed him');
  await noPrice(ctx, b);
  const shop = async (c, s, line, stage) => {
    const who = PLACES[s.at].who;
    await goes(ctx, c, s.at, 'the walk through Ald-ruhn');
    await liked(ctx, c, who);
    await converse(ctx, c, who, [{ topic: 'work', expectInfo: s.first }]);
    await reaches(c, s.quest, 1, 'what Ienas owes');
    await converse(ctx, c, who, [{ topic: 'work', expectInfo: s[line] }]);
    await reaches(c, s.quest, stage, line === 'dead' ? 'taken from a dead man' : 'the debt is paid');
  };
  for (let i = 0; i < SHOPS.length; i++) await Promise.all([shop(a, SHOPS[i], 'debt', 3), shop(b, SHOPS[(i + 2) % SHOPS.length], 'dead', 10)]);
  for (const c of [a, b]) await holds(ctx, P, c, CLOTHES, 0, 'all of it was handed in');
  await countedAs(ctx, P, a, [he], 0, 'a stranger killed him');
  await countedAs(ctx, P, b, [he], 1, 'B killed him');
  await P.setup('both to the Temple', () => Promise.all([a, b].map((c, i) => goes(ctx, c, 'temple', 'the walk to the Temple', { i: 2 * i }))));
  assert.ok(await a.waitFor(standingExpr(he), LONG, 'he').then(() => true, () => false), `A sent ${he} to the Temple and does not find him there`);
  await converse(ctx, a, he, [{ topic: 'study for the priesthood', expectInfo: IENAS.temple }]);
  if (!(await holdsTrue(ctx, b, deadOrGoneExpr(he), 20_000))) P.fault(`B killed ${he}, and he stands in the Temple before B`);
}

async function ghost(ctx, P) {
  const Q = 'town_sadrith', HAUNT = PLACES.wing.who, ULENI = 'uleni heleran', AN = PLACES.inn.who;
  const [a, b] = await P.setup('two strangers in the Gateway Inn', async () => { const { cs } = await players(ctx, P, 's82ghost', PLACES.inn.cell); await strong(ctx, P, cs, 5); return cs; });
  for (const c of [a, b]) {
    await converse(ctx, c, AN, [{ topic: 'work', expectInfo: GHOST.job }]);
    await reaches(c, Q, 5, 'the ghost in the south wing');
    await converse(ctx, c, AN, [{ topic: 'gateway haunting', expectInfo: GHOST.haunting }]);
    await reaches(c, Q, 6, 'what is known of it');
  }
  await P.setup('A to the Telvanni council house', () => goes(ctx, a, 'council', 'the walk through Sadrith Mora'));
  await converse(ctx, a, PLACES.council.who, [{ topic: 'gateway haunting', expectInfo: GHOST.arara }]);
  await reaches(a, Q, 10, 'somebody who is good at conjuration');
  await P.setup('both to the guild in Wolverine Hall', () => Promise.all([a, b].map((c, i) => goes(ctx, c, 'guild', 'the walk to Wolverine Hall', { i }))));
  await converse(ctx, a, PLACES.guild.who, [{ topic: 'conjuration expert', expectInfo: GHOST.expert }]);
  await reaches(a, Q, 15, 'who the expert is');
  await converse(ctx, a, PLACES.guild.who, [{ topic: ULENI, expectInfo: GHOST.uleni }]);
  await reaches(a, Q, 20, 'what they think of her');
  await converse(ctx, a, 'dabienne mornardl', [{ topic: 'conjuration expert', expectInfo: GHOST.rumour }]);
  await reaches(a, 'town_sadrith_expert', 1, 'another one says it too');
  await liked(ctx, a, ULENI, 50);
  await converse(ctx, a, ULENI, [{ topic: 'gateway haunting', expectInfo: GHOST.tells }]);
  await reaches(a, Q, 35, 'she sends the ghost away');
  await holds(ctx, P, a, [GHOST.item], 1, 'her papers');
  await holds(ctx, P, b, [GHOST.item], 0, 'she gave them to a stranger');
  await P.setup('both to the south wing', () => Promise.all([a, b].map((c, i) => goes(ctx, c, 'wing', 'the walk to the inn', { i, who: false }))));
  assert.ok(await b.waitFor(standingExpr(HAUNT), LONG, 'the ghost').then(() => true, () => false), 'a stranger talked with Uleni, and the ghost B is after is gone');
  if (!(await holdsTrue(ctx, a, goneExpr(HAUNT), 20_000))) P.fault('she sent the ghost away, and it still stands before A');
  await P.setup('both back to the guild', () => Promise.all([a, b].map(async (c, i) => { await goes(ctx, c, 'guild', 'the walk to Wolverine Hall', { i }); await c.waitFor(standingExpr(ULENI), LONG, `${c.name} sees ${ULENI}`); })));
  await P.setup('B kills her beside A', () => strikes(ctx, b, ULENI));
  await stillStands(ctx, a, ULENI, 8_000, 'a stranger killed her');
  await converse(ctx, a, ULENI, [{ topic: 'gateway haunting', expectInfo: GHOST.told }]);
  await noPrice(ctx, b);
  await P.setup('B to the south wing', () => goes(ctx, b, 'wing', 'the walk to the inn', { who: false }));
  if (!(await holdsTrue(ctx, b, goneExpr(HAUNT), 30_000))) P.fault('B killed the one who called the ghost, and it still stands');
  await P.setup('both to Angaredhel', () => Promise.all([a, b].map((c, i) => goes(ctx, c, 'inn', 'to report', { i }))));
  await converse(ctx, a, AN, [{ topic: 'work', expectInfo: GHOST.papers }, { choice: 3, expectInfo: GHOST.deliver }, { choice: 11, expectInfo: GHOST.mage }]);
  await reaches(a, Q, 85, 'thanked for the papers');
  await converse(ctx, b, AN, [{ topic: 'work', expectInfo: GHOST.slain }, { choice: 14, expectInfo: GHOST.mageSlain }]);
  await reaches(b, Q, 105, 'thanked for her death');
  for (const c of [a, b]) await converse(ctx, c, AN, [{ topic: 'work', expectInfo: GHOST.after }]);
  for (const c of [a, b]) await holds(ctx, P, c, [GHOST.ring], 1, 'one ring for the errand');
  await countedAs(ctx, P, a, [ULENI], 0, 'a stranger killed her');
  await countedAs(ctx, P, b, [ULENI], 1, 'B killed her');
}

async function trade(ctx, P) {
  const Q = 'town_tel_vos', TU = PLACES.vos.who, GOODS = 'trade goods wanted';
  const [a, b] = await P.setup('two friends before Turedus Talanian', async () => { const { cs } = await players(ctx, P, 's82trade', PLACES.vos.cell); await partyUp(ctx, cs[0], [[cs[1], 's82trade-b']]); return cs; });
  const job = async (c) => { await converse(ctx, c, TU, [{ topic: 'work', expectInfo: TRADE.job }, { choice: 1, expectInfo: TRADE.yes }]); await reaches(c, Q, 10, 'the job'); };
  await job(a);
  await ctx.sleep(8_000);
  if ((await stageNow(b, Q)) !== 10) await job(b);
  await P.setup('both to the Zainab camp', () => Promise.all([goes(ctx, a, 'wise', 'the way to the camp'), goes(ctx, b, 'tussi', 'the way to the camp')]));
  const [WISE, SHE, HE] = ['wise', 'tussi', 'ababael'].map((n) => PLACES[n].who);
  await Promise.all([
    (async () => { await liked(ctx, a, WISE, 50); await converse(ctx, a, WISE, [{ topic: GOODS, expectInfo: TRADE.wise }, { choice: 1, expectInfo: TRADE.wiseOn }]); await reaches(a, `${Q}_wise`, 1, 'what the wise woman wants'); })(),
    (async () => {
      await liked(ctx, b, SHE, 50); await converse(ctx, b, SHE, [{ topic: GOODS, expectInfo: TRADE.she }]); await reaches(b, `${Q}_she`, 1, 'what the women want');
      await goes(ctx, b, 'ababael', 'to the next yurt');
      await liked(ctx, b, HE); await converse(ctx, b, HE, [{ topic: GOODS, expectInfo: TRADE.he }]); await reaches(b, `${Q}_he`, 1, 'what the men want');
    })(),
  ]);
  await P.setup('both back to Turedus', () => Promise.all([a, b].map((c, i) => goes(ctx, c, 'vos', 'the way back', { i }))));
  const had = [await countOf(a, GOLD), await countOf(b, GOLD)];
  await converse(ctx, a, TU, [{ topic: 'work', expectInfo: TRADE.paidWise }]);
  await reaches(a, Q, 35, 'paid');
  await ctx.sleep(8_000);
  const with_ = (await stageNow(b, Q)) === 35;
  await converse(ctx, b, TU, [{ topic: 'work', expectInfo: with_ ? TRADE.after : TRADE.paidShe }]);
  await reaches(b, Q, 35, 'paid');
  await converse(ctx, a, TU, [{ topic: 'work', expectInfo: TRADE.after }]);
  for (const c of [a, b]) await holds(ctx, P, c, [TRADE.amulet], 1, 'one amulet for the trade');
  const got = [await countOf(a, GOLD) - had[0], await countOf(b, GOLD) - had[1]];
  ctx.log(`   gold: A ${got[0]}, B ${got[1]} (B ${with_ ? 'was thanked with A' : 'was paid by him'})`);
  if (got[0] !== TRADE.gold) P.fault(`A was paid ${got[0]}, not ${TRADE.gold}`);
  if (got[1] > TRADE.gold || (!with_ && got[1] !== TRADE.gold)) P.fault(`B was paid ${got[1]}, not ${TRADE.gold}`);
}
export const PARTS = { 105901: council, 105902: clothes, 105903: ghost, 105904: trade };
const SAID = /phase\.fork|private|quest\.party|quest\.corpse|player\.death|npc_kill|item\.unexplained/i;
export const LOOKS = {
  105901: [['town_balmora'], ['larrius varro', ...FIVE], SAID],
  105902: [['town_aldruhn', ...SHOPS.map((s) => s.quest)], ['ienas sarandas'], SAID],
  105903: [['town_sadrith', 'town_sadrith_expert'], ['gateway_haunt', 'uleni heleran', 'angaredhel'], SAID],
  105904: [['town_tel_vos', 'town_tel_vos_wise', 'town_tel_vos_she', 'town_tel_vos_he'], ['turedus talanian'], SAID],
};

export default (ctx) => runParts(ctx, '-3,-2', { id: 's2382', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2382_ONLY);
