// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2058 (OT3-1063): ACT 3 OF THE MAIN QUEST, PLAYED BY TWO FRIENDS IN A PARTY.
//
// The tribes, the Houses, the Archcanon and Vivec. As s2057, one play per beat; here the friends also hand
// work over: one kills, the other reports it (the party shares a kill), one fetches a person, the other is
// thanked. Really done: Sinnammu walked to the shrine in Ald Daedroth (MirpalFollow); Calvario killed,
// Falura Llervu enabled and walked to the Zainab (FaluraScript); the four war lovers; Bolvyn Venim's duel
// in the Arena pit (vivecArenaScript, bolvynScript); Orvas Dren and Gothren killed for the votes that ask
// for it, the Telvanni count; the scripts of the ring that say the three Houses and the four tribes have
// named the Nerevarine, on each friend's own engine; the High Fane; Wraithguard from Vivec, for both.
// Votes and favours that are only talk are set by the quest: hook. server/test/storyplan.test.ts replays
// the table. The strangers' versions are s490 and s1400 to s1406, s491.
import { hasExpr } from './_journey.mjs';
import { greet } from './_mq.mjs';
import { STORY_RULES, playStory, storyEnv } from './_story.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES;
export const serverEnv = storyEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

const URSHILAKU = "Urshilaku Camp, Ashkhan's Yurt";
const AHEMMUSA = "Ahemmusa Camp, Wise Woman's Yurt", SHRINE = 'Ald Daedroth, Inner Shrine', SINNAMMU = 'sinnammu mirpal';
const ZAINAB = "Zainab Camp, Ashkhan's Yurt", FALURA = 'falura llervu';
const E_ASHKHAN = "Erabenimsun Camp, Ashkhan's Yurt", E_HAN = "Erabenimsun Camp, Han-Ammu's Yurt";
const PIT = 'Vivec, Arena Pit', ARYON = 'aryon', ARYON_ROOM = "Tel Vos, Aryon's Chambers";

/** Once-placed statics the PositionCell of the next trip runs on (storyplan.test.ts checks them). */
export const ANCHORS = {
  "urshilaku camp, ashkhan's yurt": 'in_ashl_tent_02',
  "ahemmusa camp, wise woman's yurt": 'furn_de_firepit',
  'ald daedroth, inner shrine': 'in_dae_platform_512_01',
  'nerano ancestral tomb': 'in_velothilarge_cap_01',
  "zainab camp, ashkhan's yurt": 'in_ashl_tent_02',
  "erabenimsun camp, ashkhan's yurt": 'in_ashl_tent_02',
  "erabenimsun camp, ashu-ahhe's yurt": 'in_ashl_tent_02',
  "erabenimsun camp, ranabi's yurt": 'in_ashl_tent_02',
  "erabenimsun camp, wise woman's yurt": 'furn_de_firepit',
  "erabenimsun camp, han-ammu's yurt": 'in_ashl_tent_02',
  'ald-ruhn, venim manor private quarters': 'in_r_l_int_stairs_01',
  'vivec, arena pit': 'in_v_arena_01',
  'ald-ruhn, sarethi manor': 'in_r_l_long_ramp_01',
  "dren plantation, dren's villa": 'in_hlaalu_hall_stairsr',
  'ules manor': 'in_hlaalu_doorjamb_load',
  'vivec, curio manor': 'in_velothismall_stairslong_01',
  'tel aruhn, upper tower': 'furn_de_rug_02',
  "tel vos, aryon's chambers": 'in_t_manor_01',
  '4,-13': 'ex_vivec_hf_02',
  'vivec, high fane': 'in_v_roomhf_01',
  'vivec, palace of vivec': 'in_v_palace_01',
};

const kill = (rec, opts) => (S, w) => S.kill(w, rec, opts);
const both50 = (...quests) => quests.map((q) => [q, 50]);

export const STEPS = [
  { set: [['a2_6_incarnate', 50], ['b1_unifyurshilaku', 50], ['b2_ahemmusasafe', 10]], why: 'the ring is s2057; the Urshilaku naming is talk (s490)' },
  { by: 'a', friend: 'first', name: "the ring's two scripts", run: async (S, c) => { // MoonAndStar starts them; the quest: hook does not
    await S.pre(c, { line: ['sul-matuul', 'StartScript All_Hortator'], why: 'the ring starts it: s2057' });
    await S.pre(c, { line: ['sul-matuul', 'StartScript All_Nerevarine'], why: 'the ring starts it: s2057' });
  } },
  // --- the Ahemmusa: Sinnammu goes with one friend, the other is named with them.
  { by: 'a', friend: 'free', q: 'b2_ahemmusawalk', stage: 10, npc: SINNAMMU, cell: AHEMMUSA, at: [-130, 781, -349], talk: [['accompany you', '22911232913039718394'], [1, '2682512249265228814']] },
  { by: 'a', q: 'b2_ahemmusasafe', stage: 40, name: 'Sinnammu is brought to the shrine', cell: SHRINE, at: [4411, 3620, -32], ms: 60_000,
    run: async (S, w) => { await S.kill(w, 'golden saint'); await S.kill(w, 'eigma'); } },
  { by: 'b', q: 'b2_ahemmusasafe', stage: 50, npc: SINNAMMU, talk: [['name you nerevarine', '212441521742418353']], gets: ['madstone'], hands: ['madstone'] },
  // --- the Zainab: one kills Calvario, the other reports it; Falura walks with one, the other is thanked.
  { set: [['b3_zainabbride', 5]], why: "Kaushad's task and the shoes: s1401" },
  { by: 'b', friend: 'free', name: 'Calvario', cell: 'Nerano Ancestral Tomb', at: [-1336, 1196, -682], run: kill('calvario'), dead: ['calvario'] },
  { by: 'a', q: 'b3_zainabbride', stage: 20, npc: 'kaushad', cell: ZAINAB, at: [-8, 577, -250], talk: [['nerevarine', '22466138011353127518'], [3, '3117512738144743548']] },
  { set: [['b3_zainabbride', 40]], why: "Savile's price and the clothes: s1401" },
  { by: 'b', q: 'b3_zainabbride', stage: 45, npc: FALURA, cell: '15,5', at: [124223, 48024, 828],
    pre: ['potion_t_bug_musk_01', 'exquisite_shirt_01', 'exquisite_skirt_01', 'exquisite_shoes_01'].map((i) => ({ item: [i, 1], why: 'bought for her: s1401' })), talk: [['some presents', '605882651780015993']] },
  { by: 'b', friend: 'free', name: 'Falura comes along', npc: FALURA, talk: [['travel together', '13254119051640113484'], [5, '1985028150171727364']] },
  { by: 'b', q: 'b3_zainabbride', stage: 47, name: 'Falura is brought to the Zainab', cell: ZAINAB, at: [-93, 366, -262], ms: 60_000 },
  { by: 'a', q: 'b3_zainabbride', stage: 50, npc: 'kaushad', talk: [['telvanni bride', '1772430844181427661']], gets: ['thong'], hands: ['thong'] },
  // --- the Erabenimsun: two each, and Manirai counts four for either.
  { set: [['b4_killwarlovers', 5]], why: "Manirai's ask: s1402" },
  { by: 'a', friend: 'free', name: 'Ulath-Pal', cell: E_ASHKHAN, at: [0, 480, -262], run: kill('ulath-pal'), dead: ['ulath-pal'] },
  { by: 'b', friend: 'free', name: 'Ahaz', run: kill('ahaz'), dead: ['ahaz'] },
  { by: 'a', friend: 'free', name: 'Ashu-Ahhe', cell: "Erabenimsun Camp, Ashu-Ahhe's Yurt", at: [34, 560, -262], run: kill('ashu-ahhe'), dead: ['ashu-ahhe'] },
  { by: 'b', friend: 'free', name: 'Ranabi, who carries the robe', cell: "Erabenimsun Camp, Ranabi's Yurt", at: [-34, 33, -126], run: kill('ranabi', { item: 'robe_of_erur_dan' }), dead: ['ranabi'], gets: ['robe_of_erur_dan'] },
  { by: 'b', q: 'b4_killwarlovers', stage: 10, npc: 'manirai', cell: "Erabenimsun Camp, Wise Woman's Yurt", at: [-105, 422, -328], talk: [['nerevarine prophecies', '2183088992902716713']] },
  { set: [['b4_heartfire', 1], ['b4_waraxe', 1]], why: "the heart and the axe are the same talk: s1402" },
  { by: 'b', q: 'b4_killwarlovers', stage: 41, npc: 'han-ammu', cell: E_HAN, at: [-105, 596, -252], pre: [{ disp: ['han-ammu', 90] }], talk: [['want to be ashkhan', '1279427268303017224'], [1, '23655935878867293']] },
  { by: 'a', q: 'b4_killwarlovers', stage: 50, npc: 'han-ammu', talk: [['name you nerevarine', '2540886782558121314']] },
  { by: 'a', friend: 'first', q: 'b8_all_nerevarine', stage: 50, name: 'All_Nerevarine counts the four tribes', ms: 60_000 },
  // --- House Redoran: the duel.
  { set: both50('b5_sarethihort', 'b5_arobarhort', 'b5_llethrihort', 'b5_ramoranhort', 'b5_morvaynhort'), why: 'five votes are talk: s1403' },
  { by: 'a', friend: 'first', q: 'b5_venimhort', stage: 30, npc: 'bolvyn venim', cell: 'Ald-ruhn, Venim Manor Private Quarters', at: [-990, -498, 1], talk: [['redoran hortator', '1463222556837720941']] },
  { by: 'b', q: 'b5_venimhort', stage: 50, name: 'the duel with Bolvyn Venim', cell: PIT, at: [-45, 700, -340], run: kill('bolvyn venim', { budgetMs: 150_000 }), dead: ['bolvyn venim'],
    also: async (S) => { for (const c of S.both) if (!(await c.waitFor(hasExpr('globalVars', 'duelactive', 0), 20_000, 'x').then(() => true, () => false))) S.find(`${c.name}'s DuelActive still reads 1 after the duel: no later duel would start in the pit`); } },
  { by: 'a', friend: 'first', q: 'b5_redoranhort', stage: 70, npc: 'athyn sarethi', cell: 'Ald-ruhn, Sarethi Manor', at: [143, 1986, -368], talk: [['redoran hortator', '22202199222505414571'], [3, '644392992292611115']], gets: ['hortatorring'] },
  // --- House Hlaalu: Orvas Dren's death is a vote.
  { set: [...both50('b6_berohort', 'b6_curiohort', 'b6_omanihort', 'b6_ynglinghort'), ['b6_uleshort', 20]], why: 'four votes: s490, s1405' },
  { by: 'b', friend: 'free', name: 'Orvas Dren', cell: "Dren Plantation, Dren's Villa", at: [3275, 3294, 16221], run: kill('orvas dren druglord'), dead: ['orvas dren druglord'] },
  { by: 'a', q: 'b6_uleshort', stage: 50, npc: 'nevena ules', cell: 'Ules Manor', at: [144, 1024, -112], talk: [['hlaalu hortator', '16740301221458726694']] },
  { by: 'b', friend: 'first', q: 'b6_hlaaluhort', stage: 50, npc: 'crassius curio', cell: 'Vivec, Curio Manor', at: [492, -216, -491], talk: [['hlaalu hortator', '347813577123929409']], gets: ['hortatorbelt'] },
  // --- House Telvanni: Gothren never votes; the count is each friend's own script.
  { set: both50('b7_aryonhort', 'b7_drathahort', 'b7_nelothhort', 'b7_theranahort'), why: 'four votes: the matrix' },
  { by: 'a', friend: 'free', name: 'Gothren', cell: 'Tel Aruhn, Upper Tower', at: [388, -434, 64], run: kill('gothren'), dead: ['gothren'] },
  { by: 'b', friend: 'first', q: 'b7_telvannihort', stage: 70, npc: ARYON, cell: ARYON_ROOM, at: [3906, 2935, 15752], gvars: { hortatorvotes: 6 },
    run: async (S, c) => { // his greeting starts CountTelvanniHortator, which counts the friend's kill too
      await S.sees(c, ARYON);
      await greet(S.ctx, c, ARYON, ['236115187162469914'], { side: S.key(c) === 'a' ? 0 : Math.PI });
      await c.waitFor(hasExpr('globalVars', 'hortatorvotes', 6), 40_000, `${c.name} counts six Telvanni votes, Gothren's death among them`);
    },
    talk: [['telvanni hortator', '2247352503238118193']], gets: ['hortatorrobe'] },
  { by: 'b', friend: 'first', q: 'b8_all_hortator', stage: 50, name: 'All_Hortator counts the three Houses', ms: 60_000 },
  // --- the Temple and Vivec.
  { by: 'a', q: 'b8_meetvivec', stage: 5, npc: 'danso indules', cell: '4,-13', at: [32874, -99485, 1091], talk: [['meet the archcanon', '10480127003029027954']] },
  { by: 'b', q: 'b8_meetvivec', stage: 20, npc: 'ordinator_high fane', at: [33642, -99720, 1083], talk: [['your plan', '2246248841493426053']] },
  { by: 'a', q: 'b8_meetvivec', stage: 30, npc: 'tholer saryoni', cell: 'Vivec, High Fane', at: [-1097, 604, -622],
    talk: [["temple's doctrine", '31552175137823012'], [3, '246461430041054536'], [4, '14850115581371211982']], gets: ['key_vivec_secret'], hands: ['key_vivec_secret'] },
  { by: 'b', q: 'b8_meetvivec', stage: 50, npc: 'vivec_god', cell: 'Vivec, Palace of Vivec', at: [12, -405, -314],
    talk: [['business', '9654141542779126358'], [1, '781611952132852829'], [2, '323618749958311718'], [5, '13783146652734014349'], [8, '1389871372227023138']], gets: ['wraithguard'], hands: ['wraithguard'] },
  { by: 'a', friend: 'free', q: 'c0_act_c_expo', stage: 1, npc: 'buoyant armiger_wander', cell: 'Ghostgate, Tower of Dusk', at: [562, 1070, 139], talk: [['inside the ghostfence', '19737113301854929492']] },
];

export const SPEC = {
  tag: 'st3', start: URSHILAKU, peer: URSHILAKU, anchors: ANCHORS, tough: 8, steps: STEPS,
  quests: ['a2_6_incarnate', 'b1_unifyurshilaku', 'b2_ahemmusasafe', 'b3_zainabbride', 'b4_killwarlovers', 'b5_venimhort', 'b5_redoranhort', 'b6_uleshort', 'b6_hlaaluhort',
    'b7_telvannihort', 'b8_all_nerevarine', 'b8_all_hortator', 'b8_meetvivec'],
  globals: ['hortatorvotes', 'duelactive', 'redoranmurdered'],
  items: { both: ['madstone', 'thong', 'hortatorring', 'hortatorbelt', 'hortatorrobe', 'key_vivec_secret', 'wraithguard'] },
  stranger: { cell: E_ASHKHAN, stands: ['ulath-pal', 'ahaz'] },
  what: 's2058 act 3 by two friends',
  pass: 'two friends were named by the four tribes and the three Houses and took Wraithguard from Vivec, each kill, escort and vote done by one and counted for both, kept after a relog; a stranger finds the war lovers alive',
};

export default (ctx) => playStory(ctx, SPEC);
