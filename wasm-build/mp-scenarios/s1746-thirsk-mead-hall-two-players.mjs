// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1746: THE MEAD HALL MASSACRE AT THIRSK, FOR TWO PLAYERS (OT3-1895; FULLGAME-COVERAGE: the mead hall had no scenario).
// Table-driven (_tribplay.mjs playTwo on _solsplay.mjs):
//   - BM_MeadHall: Svenja's greeting (10) and the hunt (30: udyrfryktedead enables the beast in its lair for that player); A
//     kills it (40) and ends the line; then B plays it all: the beast must stand for B after A's kill, and the axe must answer B.
//   - The heart to Svenja outside (50), the last task (60), Hrothmund's axe in the barrow (70: hrothmundaxe on activation,
//     each player once), chief of Thirsk (100), Bereditte's book (BM_MeadHall_a 10) and the first mead (BM_MeadHall_b 10).
// Every step is pinned to the retail masters by server/test/s1741plan.test.ts. After every step the idle character's
// journal and weather are unchanged; both relog; players.db agrees.
// THE HOOKS (SEAMS): PositionCell between cells, BM_Trial 100, the activate: hook on the axe. The heart comes
// from the game (quest.corpse_loot; until 28 December a second one was given, and Svenja's line asks for exactly one). NOT PLAYED: Svenja's death (110, 120), the seven days of BM_MeadHall_b 20.
// RETAIL DATA (Morrowind + Tribunal + Bloodmoon) + managed peer + TEST_HOOKS. Unrun at commit time.
import { SOL_ANCH, solSkip, tablesEnv } from './_solsplay.mjs';
import { playTwo } from './_tribplay.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;
// Outdoors at its door, not `Solstheim, Thirsk`: a second door of the game's (ex_s_door_double_fixing, the one under repair)
// leads outside the hall, a start by the cell's name takes that place, and both fell into the void once a second (28 December).
export const START = '-19,23';
export const ANCHORS = SOL_ANCH;
const SVENJA = { npc: 'svenja snow-song', cell: 'solstheim, thirsk', at: [-93, -756, -246] };
const OUTSIDE = { npc: 'svenja_outside', cell: '-19,23', at: [-155027, 190025, 1813] };
const BEAST = 'beast must be stopped', Q = 'bm_meadhall';
const OPEN = { ...SVENJA, q: Q, stage: 10, talk: [['greets', '3276191812384925826']], pre: [{ quest: ['bm_trial', 100], why: 'the Test of Wisdom (s722)' }] };
const HUNT = { ...SVENJA, q: Q, stage: 30, talk: [[BEAST, '14575132012716315592'], [1, '1307729941889517608']] };
const REST = [
  { kill: 'bm_udyrfrykte', cell: 'solstheim, lair of the udyrfrykte', at: [-204, 6177, -1152], q: Q, stage: 40 },
  { ...OUTSIDE, q: Q, stage: 50, talk: [['greets', '45853406240032362']], pre: [{ item: ['ingred_udyrfrykte_heart', 1], own: true, why: "the beast's heart, which the server hands to whoever killed it; Svenja takes it from who has one, not two" }] },
  { ...OUTSIDE, q: Q, stage: 60, talk: [['one more task', '16522287571872312706']] },
  { use: 'act_bm_axe_hrothmund', cell: "solstheim, hrothmund's barrow", at: [4152, 6553, 15766], q: Q, stage: 70 },
  { ...SVENJA, q: Q, stage: 100, talk: [['greets', '332313450127732401']] },
  { npc: 'bereditte jastal', cell: 'solstheim, thirsk', at: [246, -378, 289], q: 'bm_meadhall_a', stage: 10, talk: [['greets', ['1025816887259352400', '329037752319230405']]] },
  { ...SVENJA, q: 'bm_meadhall_b', stage: 10, talk: [['mead hall business', '735327128316589149'], [1, '1471447882196521162']] },
];
export const HALL_A = [OPEN, HUNT, ...REST];
export const HALL_B = [OPEN, HUNT, ...REST];

export default async function run(ctx) {
  await playTwo(ctx, {
    tag: 'thirsk', start: START, anchors: ANCHORS, tough: 6, skip: solSkip('-19,23'),
    quests: [Q, 'bm_meadhall_a', 'bm_meadhall_b', 'bm_trial'], globals: ['stones'],
    rounds: [{ a: HALL_A, b: [] }, { a: [], b: HALL_B }],
    what: 'the mead hall for two players',
    pass: 'each character killed its own Udyrfrykte, took the axe once and became chief; the other never moved; both kept their stages across a relog',
  });
}
