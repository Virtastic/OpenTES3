// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1741: BAMZ-AMSCHEND AND THE PLOT AGAINST HELSETH, FOR TWO PLAYERS (OT3-1895; FULLGAME-COVERAGE: TR_Bamz and
// TR_Assassins had no scenario; s1742 plays the night ambush). Table-driven (_tribplay.mjs playTwo):
//   - TR_Bamz by its two orders: A hears of it from Fedris Hler (10), is met by Tienius Delitian (12), walks to the fight
//     in the Hearthfire Hall (fab_cent_fight_watch writes 50) and reports to the Palace (100). B asks Tienius first (15),
//     is met by Fedris (17), stands at the same fight (50) and reports to the Temple (105). Tienius and Fedris are one
//     actor each: every greeting must be the listener's own stage.
//   - TR_Assassins 10 to 80 for A (Helseth, Barenziah, Plitinius Mero, Bakh gro-Sham, then all again), while B stops at 30:
//     Barenziah's and Plitinius's lines turn on the HelAss global, which is 2 for A and 1 for B.
// Every step is pinned to the retail masters by server/test/s1741plan.test.ts (speaker, line, state, stage, cell). After
// every step the idle character's journal, HelAss and weather are unchanged; both relog; players.db agrees.
// THE HOOKS (SEAMS): PositionCell between cells, TR_KillGoblins 100, TR_Champion 100, Bakh gro-Sham's disposition.
// RETAIL DATA (Morrowind + Tribunal) + managed peer + TEST_HOOKS. Unrun at commit time.
import { realTables } from './_phase.mjs';
import { playTwo } from './_tribplay.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;
export const START = 'Mournhold, Royal Palace Throne Room';
export const ANCHORS = { 'bamz-amschend, hearthfire hall': 'in_lavacave2_s_00' };
const FEDRIS = { npc: 'fedris hler', cell: 'mournhold temple: reception area', at: [-116, 383, -684] };
const TIENIUS = { npc: 'tienius delitian', cell: 'mournhold, royal palace throne room', at: [193, -38, -90] };
const HELSETH = { npc: 'king hlaalu helseth', cell: 'mournhold, royal palace throne room', at: [2, -47, -92] };
const BARENZIAH = { npc: 'barenziah', cell: "mournhold, royal palace: barenziah's chambers", at: [-105, -135, -112] };
const PLITINIUS = { npc: 'plitinius mero', cell: 'mournhold, royal palace: courtyard', at: [-361, -581, 3775] };
const BAKH = { npc: 'bakh gro-sham', cell: 'mournhold, the winged guar', at: [-480, -174, -357] };
const FIGHT = { near: true, cell: 'bamz-amschend, hearthfire hall', at: [3688, 3788, 13447], q: 'tr_bamz', stage: 50 };
const ASK = 'investigate the disturbance', GOBLINS = { quest: ['tr_killgoblins', 100], why: 'the goblin warchiefs (s713)' };

export const BAMZ_A = [
  { ...FEDRIS, q: 'tr_bamz', stage: 10, talk: [[ASK, '670117236176892167']], pre: [GOBLINS] },
  { ...TIENIUS, q: 'tr_bamz', stage: 12, talk: [['greets', '127023503205033708']] },
  FIGHT,
  { ...TIENIUS, q: 'tr_bamz', stage: 100, talk: [[ASK, '13337227452428020193']] },
];
export const BAMZ_B = [
  { ...TIENIUS, q: 'tr_bamz', stage: 15, talk: [[ASK, '373813341298522527']], pre: [GOBLINS] },
  { ...FEDRIS, q: 'tr_bamz', stage: 17, talk: [['greets', '1020187692984913978']] },
  FIGHT,
  { ...FEDRIS, q: 'tr_bamz', stage: 105, talk: [[ASK, '2473522454227912742']] },
];
const PLOT_HEAD = [
  { ...HELSETH, q: 'tr_assassins', stage: 10, talk: [['this matter', '1691123165242221147']], pre: [{ quest: ['tr_champion', 100], why: "Karrod's duel and Helseth's thanks (s714, s1451)" }] },
  { ...BARENZIAH, q: 'tr_assassins', stage: 20, talk: [['plot', '27344112721791021374']] },
  { ...PLITINIUS, q: 'tr_assassins', stage: 30, talk: [['plot', '2321262691074212333']] },
];
export const PLOT_A = [
  ...PLOT_HEAD,
  { ...BAKH, q: 'tr_assassins', stage: 40, talk: [["uncle's farm", '1042420696336013991']], pre: [{ disp: ['bakh gro-sham', 60], why: 'the line asks for 60' }] },
  { ...BAKH, q: 'tr_assassins', stage: 50, talk: [['disturbing information', '2052928225302921166']] },
  { ...BARENZIAH, q: 'tr_assassins', stage: 60, talk: [['plot', '1719327794267986']] },
  { ...PLITINIUS, q: 'tr_assassins', stage: 70, talk: [['plot', '2320847242466921805']] },
  { ...HELSETH, q: 'tr_assassins', stage: 80, talk: [['protect barenziah', '14621163341000426850']] },
];
export const PLOT_B = PLOT_HEAD;

export default async function run(ctx) {
  await playTwo(ctx, {
    tag: 'bamz', start: START, anchors: ANCHORS, tough: 3, // the machines of the Hearthfire Hall
    quests: ['tr_bamz', 'tr_assassins', 'tr_champion', 'tr_killgoblins'], globals: ['helass'],
    rounds: [{ a: BAMZ_A, b: BAMZ_B }, { a: PLOT_A, b: PLOT_B }],
    expect: { a: { globals: { helass: 2 } }, b: { globals: { helass: 1 } } },
    what: 'Bamz-Amschend and the plot against Helseth for two players',
    pass: 'each character reported Bamz-Amschend to its own side and followed the plot at its own pace; the other never moved; both kept their stages across a relog',
  });
}
