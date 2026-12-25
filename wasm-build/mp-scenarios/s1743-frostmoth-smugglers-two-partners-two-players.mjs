// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1743: FORT FROSTMOTH BEFORE THE ATTACK, FOR TWO PLAYERS (OT3-1895; FULLGAME-COVERAGE: BM_Smugglers before 93 and
// BM_Morale had no scenario; s720 plays 93 to 100). Table-driven (_tribplay.mjs playTwo on _solsplay.mjs):
//   - BM_Smugglers BRANCHING: both hear Carius (10 enables Saenus Lusius and Gaea Artoria: each player's own fact). A takes
//     Saenus (30: LuciusChosen, Gaea goes from A's world and Saenus follows A). B, afterwards, must still find BOTH standing
//     and takes Gaea (35: ArtoriaChosen, Saenus goes from B's world). Then each asks its own partner and Zeno Faustus.
//   - The deal in Gandrung Caverns: smugcheckscript writes 80 when the player stands by its marker. Gualtierus Spurius talks only
//     to who comes with Saenus (spuriousScript: Fight 100 until Saenus is within 512 and luciuschosen is 1): A makes the deal (90,
//     93, the silver axe). With Gaea there is no deal in the game, so B only has to find him standing after A's, and leaves.
//   - BM_Morale 10 first and 20 last for both.
// Every step is pinned to the retail masters by server/test/s1741plan.test.ts. After every step the idle character's
// journal, the two partner globals and weather are unchanged; both relog; players.db agrees.
// THE HOOKS (SEAMS): PositionCell between cells (Saenus to the deal too), Zeno's disposition, toughen. NOT PLAYED: the walk
// with the partner, the fights with the smugglers (hostile to A until 93, to B for good), BM_Morale's drinks and Antonius
// Nuncius's desk.
// RETAIL DATA (Morrowind + Tribunal + Bloodmoon) + managed peer + TEST_HOOKS. Unrun at commit time.
import { SCRIPT_CLASSES_RULES } from './_phase.mjs';
import { SOL_ANCH, solSkip, tablesEnv } from './_solsplay.mjs';
import { playTwo } from './_tribplay.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
// As production will have it: Spurius's calm beside Saenus (spuriousScript: StopCombat, SetFight 30) is an order of a client
// class script, which the server drops with the switch off (finding 184): Fight 100, he would strike A through the talk.
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;
export const START = "Fort Frostmoth, Carius' Chambers";
export const ANCHORS = SOL_ANCH;
const CARIUS = { npc: 'falx carius', cell: "fort frostmoth, carius' chambers", at: [4095, 3943, 15124] };
const SAENUS = { npc: 'saenus lusius', cell: 'fort frostmoth, general quarters', at: [-1451, 37, -111] };
const GAEA = { npc: 'gaea artoria', cell: 'fort frostmoth, general quarters, upper level', at: [5286, 4306, 12791] };
const ZENO = { npc: 'zeno faustus', cell: 'fort frostmoth, armory', at: [-237, 519, -106] };
const SPURIUS = { npc: 'gualtierus spurius', cell: 'solstheim, gandrung caverns', at: [10103, 9273, 13331] };
const MARKER = { near: true, cell: 'solstheim, gandrung caverns', at: [3972, 5178, 14334], q: 'bm_smugglers', stage: 80 };
const WITH_SAENUS = { bring: ['saenus lusius', 'Solstheim, Gandrung Caverns', 10120, 9170, 13331], via: 'furn_com_cauldron_02', why: 'he follows A in the game' };
const SMUG = 'weapons being smuggled', AXE = 'bm nordic silver axe_spurius';
const HEAD = [
  { ...CARIUS, q: 'bm_morale', stage: 10, talk: [['edgy', '2110454261754829984']] },
  { ...CARIUS, q: 'bm_smugglers', stage: 10, talk: [[SMUG, '14175157721824729733']] },
  { ...CARIUS, q: 'bm_smugglers', stage: 20, talk: [['bit of help', '1231127201388311321']] },
];
// Last: with BM_Morale at 20 every guard of the fort, Zeno too, has only a goodbye for who brings no drink (GREETING 1
// 4929342116069897, as in the original; seen on 65b8c54f, 24 December). It also brings each out of the caverns.
const MORALE_20 = { ...CARIUS, q: 'bm_morale', stage: 20, talk: [['morale has been low', '167471798754637703']] };
export const SMUG_A = [
  ...HEAD,
  { ...SAENUS, q: 'bm_smugglers', stage: 30, talk: [['assist you', '29269206844150370'], [1, '1379215723152159737']] },
  { ...SAENUS, q: 'bm_smugglers', stage: 40, talk: [[SMUG, '6351719912543269']] },
  { ...ZENO, q: 'bm_smugglers', stage: 70, talk: [[SMUG, '4216202492227512446']], pre: [{ disp: ['zeno faustus', 60], why: 'the line asks for it' }] },
  MARKER,
  { ...SPURIUS, q: 'bm_smugglers', stage: 90, talk: [['make a deal', '14337273261010026742']], pre: [WITH_SAENUS] },
  { ...SPURIUS, q: 'bm_smugglers', stage: 93, talk: [['make a deal', '143901736224822775'], [1, '1016716040111612897']], gets: [AXE] },
  MORALE_20, // out of the caverns while B plays
];
export const SMUG_B = [
  ...HEAD,
  { ...GAEA, q: 'bm_smugglers', stage: 35, talk: [['assist you', '484311056140511865'], [3, '250507164541925610']] },
  { ...GAEA, q: 'bm_smugglers', stage: 45, talk: [[SMUG, '1611129920402023395']] },
  { ...ZENO, q: 'bm_smugglers', stage: 65, talk: [[SMUG, '3253516254219556980']] },
  MARKER,
  SPURIUS, // no line: he must stand there on B's screen after A's deal
  MORALE_20,
];

export default async function run(ctx) {
  await playTwo(ctx, {
    tag: 'frost', start: START, anchors: ANCHORS, tough: 6, classes: true, skip: solSkip('-22,17'),
    quests: ['bm_smugglers', 'bm_morale'], globals: ['luciuschosen', 'artoriachosen'],
    rounds: [{ a: SMUG_A, b: SMUG_B }],
    expect: { a: { globals: { luciuschosen: 1, artoriachosen: 0 }, items: [AXE] }, b: { globals: { luciuschosen: 0, artoriachosen: 1 } } },
    what: 'Fort Frostmoth before the attack for two players',
    pass: 'each character chose its own partner, still found both standing first, and dealt with its own Gualtierus Spurius; the other never moved; both kept their stages across a relog',
  });
}
