// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1882: THE FIRST STEP ON SOLSTHEIM, INGMAR'S OFFER AND THE BLOODSKAL BLADE, FOR TWO PLAYERS (OT3-1063 quest audit;
// FULLGAME-COVERAGE: the Rumors and Ingmar openers and the blade had no scenario). Table-driven (_tribplay.mjs playTwo):
//   - Basks-In-The-Sun greets each arrival once (BM_Rumors 100).
//   - The Bloodskal blade: a placed sword whose own script writes BM_Bloodskal01 10 when it enters the pack. A takes it first;
//     the blade must still lie there for B, who takes its own.
//   - Ingmar: A tells him to do it alone (10, 20: an ending); B must still find him waiting and agrees to help (10, 30: he
//     follows B). A's refusal must not have moved B's Ingmar.
// Every step is pinned to the retail masters by server/test/s1741plan.test.ts. After every step the idle character's journal
// and weather are unchanged; both relog; players.db agrees.
// THE HOOKS (SEAMS): PositionCell between cells, the activate: hook on the blade, toughen. NOT PLAYED: the fight in Valbrandr Barrow
// (finding 633: only a played run shows whether Ingmar can win it), the undead the blade wakes, the rumor heard on Vvardenfell.
// RETAIL DATA (Morrowind + Tribunal + Bloodmoon) + managed peer + TEST_HOOKS. Unrun at commit time.
import { SOL_ANCH, solSkip, tablesEnv } from './_solsplay.mjs';
import { playTwo } from './_tribplay.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;
export const START = "Skaal Village, Shaman's Hut";
export const ANCHORS = { ...SOL_ANCH, '-22,16': 'ex_imp_plaza', 'solstheim, bloodskal barrow': 'in_bm_t_int_entrance_01' };
const BLADE = 'bm_nordic_silver_lgswd_bloodska', TOPIC = 'valbrandr draugr';
const INGMAR = { npc: 'ingmar', cell: '-20,20', at: [-159703, 167754, 942] };
const OFFER = { ...INGMAR, q: 'bm_ingmar', stage: 10, talk: [[TOPIC, '627514773120215849']] };
const HEAD = [
  { npc: 'basks_in_the_sun', cell: '-22,16', at: [-174334, 136861, 321], q: 'bm_rumors', stage: 100, talk: [['greets', '149479153259528429']] },
  { use: BLADE, cell: 'solstheim, bloodskal barrow', at: [-51, -3133, -56], q: 'bm_bloodskal01', stage: 10 },
];
export const FIRST_A = [...HEAD, { ...OFFER, stage: 20, talk: [...OFFER.talk, [1, '3102294442442729894']] }];
export const FIRST_B = [...HEAD, { ...OFFER, stage: 30, talk: [...OFFER.talk, [2, '28754201552050312126']] }];

export default async function run(ctx) {
  await playTwo(ctx, {
    tag: 'ingmar', start: START, anchors: ANCHORS, tough: 6, skip: solSkip('-22,16'), // the undead the blade wakes
    quests: ['bm_rumors', 'bm_bloodskal01', 'bm_ingmar'], globals: [],
    rounds: [{ a: FIRST_A, b: FIRST_B }],
    expect: { a: { items: [BLADE] }, b: { items: [BLADE] } },
    what: 'the rumor, the Bloodskal blade and Ingmar for two players',
    pass: 'each character was greeted, took its own blade and gave Ingmar its own answer; the other never moved; both kept their stages across a relog',
  });
}
