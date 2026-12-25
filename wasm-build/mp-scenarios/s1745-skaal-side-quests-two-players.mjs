// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1745: FOUR SOLSTHEIM SIDE QUESTS THAT NOTHING PLAYED, FOR TWO PLAYERS (OT3-1895; FULLGAME-COVERAGE: the draugr, the
// Falmer, Brodir Grove, Tymvaul). Table-driven (_tribplay.mjs playTwo on _solsplay.mjs). A and B take opposite ends:
//   - BM_Tymvaul: A helps Lassnr (10, 30), hears Tymvaul (40), kills him (60) and reports (100, the pelts). B asks AFTER that
//     death: Lassnr must still offer the search and Tymvaul must still stand in Rimhull; B talks him out of it (50, the robe).
//   - BM_BrodirGrove: Ulfgar's tale (10, 20) and the book (40): A refuses him (50), B offers the fight (60).
//   - BM_Falmer: Athellor in the Raven Rock bar, 10 to 30, then A turns him down (40), B asks for gold (50).
//   - BM_Draugr: Tharsten sends each to Lake Fjalding (20 moves Korst there by PositionCell). A's Korst stands at the lake
//     (30, 40, 50) while B, not yet sent, must still see Korst standing in his hut; then B is sent too.
// Every step is pinned to the retail masters by server/test/s1741plan.test.ts. After every step the idle character's
// journal and weather are unchanged; both relog; players.db agrees.
// THE HOOKS (SEAMS): PositionCell between cells, BM_Trial 90, bk_sovngarde by give:. NOT PLAYED: the well,
// the grove's ghost, the Falmer book (snowprincebook), Aesliip (a creature speaks).
// RETAIL DATA (Morrowind + Tribunal + Bloodmoon) + managed peer + TEST_HOOKS. Unrun at commit time.
import { SOL_ANCH, solSkip, tablesEnv } from './_solsplay.mjs';
import { playTwo } from './_tribplay.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 75 * 60_000;
export const START = 'Skaal Village, The Greathall';
export const ANCHORS = SOL_ANCH;
const LASSNR = { npc: 'lassnr', cell: "skaal village, lassnr's house", at: [-128, -192, -220] };
const TYMVAUL = { cell: 'solstheim, rimhull', at: [1378, 2593, -136], clear: true }; // two skeletons (Fight 90) stand within 300 of him
const ULFGAR = { npc: 'ulfgar the unending', cell: "solstheim, ulfgar the unending's dwelling", at: [-56, -1101, -205] };
const ATHELLOR = { npc: 'athellor', cell: 'raven rock, bar', at: [129, -221, 63] };
const THARSTEN = { npc: 'tharsten heart-fang', cell: 'skaal village, the greathall', at: [-27, -149, -244] };
const HUT = { npc: 'korst wind-eye', cell: "skaal village, shaman's hut", at: [0, -80, -216] };
const LAKE = { npc: 'korst wind-eye', cell: '-20,23', at: [-158513, 195175, 90], movedHere: true };
const PLEA = "old man's anguish", WOE = 'mantle of woe', FAIL = 'failed in our quest';
const SEARCH = { ...LASSNR, q: 'bm_tymvaul', stage: 30, talk: [[PLEA, '432236251715715971'], [2, '3151747212577130105']] };
export const TYMVAUL_A = [
  SEARCH,
  { npc: 'tymvaul', ...TYMVAUL, q: 'bm_tymvaul', stage: 40, talk: [[WOE, '806130380249905604']] },
  { kill: 'tymvaul', ...TYMVAUL, q: 'bm_tymvaul', stage: 60 },
  { ...LASSNR, q: 'bm_tymvaul', stage: 100, talk: [[PLEA, '10838214951360828948'], [5, '2172169722028113362']], gets: ['ingred_snowbear_pelt_unique'] },
];
export const TYMVAUL_B = [
  SEARCH,
  { npc: 'tymvaul', ...TYMVAUL, q: 'bm_tymvaul', stage: 50, talk: [[WOE, '806130380249905604'], [2, '27548157401229012753']], gets: ['mantle of woe'] },
];
const TALE = [
  { ...ULFGAR, q: 'bm_brodirgrove', stage: 10, talk: [["barbarian's sad tale", '191342994444195886']] },
  { ...ULFGAR, q: 'bm_brodirgrove', stage: 20, talk: [[FAIL, '14503199851187811627']] },
];
const BOOK = [{ item: ['bk_sovngarde', 1], why: "the book of Sovngarde (sovngardebook's 30)" }];
export const GROVE_A = [...TALE, { ...ULFGAR, q: 'bm_brodirgrove', stage: 50, pre: BOOK, talk: [[FAIL, '105981973125481769'], [1, '28357324331720217418'], [2, '43142177162243714']] }];
export const GROVE_B = [...TALE, { ...ULFGAR, q: 'bm_brodirgrove', stage: 60, pre: BOOK, talk: [[FAIL, '105981973125481769'], [1, '28357324331720217418'], [3, '427228952896820789']] }];
const ELVES = [
  { ...ATHELLOR, q: 'bm_falmer', stage: 10, talk: [['some research', '2825917023607604']], gets: ['potion_cyro_brandy_01'] },
  { ...ATHELLOR, q: 'bm_falmer', stage: 20, talk: [['absurd notion', '2336626427211545337']] },
  { ...ATHELLOR, q: 'bm_falmer', stage: 30, talk: [['elven ancestry', '73568883172923504']] },
];
export const FALMER_A = [...ELVES, { ...ATHELLOR, q: 'bm_falmer', stage: 40, talk: [['hire an explorer', '12999313612484813733'], [2, '291199704243078759']] }];
export const FALMER_B = [...ELVES, { ...ATHELLOR, q: 'bm_falmer', stage: 50, talk: [['hire an explorer', '12999313612484813733'], [1, '29691247171687613591']] }];
export const DRAUGR = [
  { ...THARSTEN, q: 'bm_draugr', stage: 10, talk: [['greets', '21669170401701418130']], pre: [{ quest: ['bm_trial', 90], why: 'the Test of Wisdom (s722)' }] },
  { ...THARSTEN, q: 'bm_draugr', stage: 20, talk: [['prove your strength', '32258278733275029945']] },
  { ...LAKE, q: 'bm_draugr', stage: 30, talk: [['greets', '12996248862841332351']] },
  { ...LAKE, q: 'bm_draugr', stage: 40, talk: [['prove your strength', '12121272521404025336']] },
  { ...LAKE, q: 'bm_draugr', stage: 50, talk: [['aesliip', '2661814100341231315']] },
];
export const STILL_HOME = [
  HUT, // no line: he must stand there on B's screen (playTwo's standing check)
];

export default async function run(ctx) {
  await playTwo(ctx, {
    tag: 'skaal', start: START, anchors: ANCHORS, tough: 6, skip: solSkip('-22,23'),
    quests: ['bm_tymvaul', 'bm_brodirgrove', 'bm_falmer', 'bm_draugr', 'bm_trial'], globals: ['stones'],
    rounds: [{ a: TYMVAUL_A, b: TYMVAUL_B }, { a: GROVE_A, b: GROVE_B }, { a: FALMER_A, b: FALMER_B }, { a: DRAUGR, b: STILL_HOME }, { a: [], b: DRAUGR }],
    expect: { b: { items: ['mantle of woe'] } },
    what: 'Tymvaul, Brodir Grove, the Falmer and the draugr for two players',
    pass: 'each character ended the four quests its own way with the same NPCs; the other never moved; both kept their stages across a relog',
  });
}
