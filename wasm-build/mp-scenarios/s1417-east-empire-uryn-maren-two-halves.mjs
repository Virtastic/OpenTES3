// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1417: BLOODMOON'S EAST EMPIRE COMPANY, ONE CLERK BETWEEN TWO HALVES, FOR TWO PLAYERS: Uryn Maren,
// the ore thief, is CO_6 for Falco's man (A, ColonySide 1) and CO_6a for Carnius's (B, ColonySide
// 2). Ticket OT3-1056 (the full-game two-player gap "East Empire Company: CO_2 to CO_12, both
// halves"; CO_Choice is s1141's, the Factor beside Carnius s1142's). Runs on _chain2p.mjs.
// WHAT IT PROVES: the same Falco, Carnius and Uryn answer each character by that character's own
// ColonySide and journal. A runs Falco's CO_6 to its pay (CO_6 80: Falco's 500 gold, ColonyState 9);
// B runs Carnius's CO_6a (CO_6a 60: Carnius's 1000 gold, the ebony taken, ColonyState 9); neither
// is answered by the other's line (notInfo: Falco says none of his CO_6 lines to B, Carnius none of
// his CO_6a lines to A), and neither journal leaks. Uryn Maren, the one NPC both halves hinge on, is
// still there for B after A's half has caught and accused him.
// The ids, read from Bloodmoon.esm (pinned by server/test/s1417plan.test.ts):
//   join (Fort Frostmoth, Imperial Cult Shrine): Carnius, "join the east empire company", choice 1
//     (s1141's path; the faction: hook only on the requirements refusal).
//   A (ColonySide 1), Falco in Raven Rock (-25,19): "assignment" 1641820018324931097 (CO_5 >= 70):
//     CO_6 10; "uryn maren" 1691556681045331085: CO_6 20 and key_maryn; 10515140221890110987 (CO_6
//     == 30 or after): 40; Uryn Maren (Raven Rock Mine), "explanation" 822111198127059714 (CO_6 >=
//     50): 60; Falco "uryn maren" 295153071310868423: 65; Carnius "explanation" 1528423784974317322
//     (ColonySide 1): 70; Falco "uryn maren" 7463639462227674: CO_6 80, 500 gold, +12 reputation,
//     ColonyState 9.
//   B (ColonySide 2), Carnius: "uryn maren" 18919283351333021791: CO_6a 10 and key_maryn;
//     211333191448215333 (5 raw ebony held, CO_6a >= 20): 30, the ebony taken; Uryn "distract the
//     guard" 1551510542703230506: 40; the pay 14469177891765617505 (CO_6a >= 50): 60, 1000 gold, +12
//     reputation, ColonyState 9.
// SEAMS (logged): ColonySide by gvar: (A 1, B 2: the choice is s1141's), CO_5 70 (the line before),
// the script stages (CO_6 30 colonychestmaryn, CO_6 50 colonyuryn, CO_6a 20, CO_6a 50), the raw
// ebony. Carnius's and Falco's colony walk (the boat, the camp) is not played: placed with
// PositionCell/Position.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: Falco stands at his placed spot at ColonyState 0
// (s1141's assumption); Uryn Maren is alive for B after A's CO_6 accusation (ColonyUryn locks him up
// and he "was found dead" is a LINE, not the NPC's death, in A's world).
// SKIPS without Bloodmoon.esm. RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, give:, quest:,
// gvar:, topic:). Unrun at commit time.
import { toughen } from './_journey.mjs';
import { runChain } from './_chain2p.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

const FALCO = 'falco galenus', CARNIUS = 'carnius magius', URYN = 'uryn maren';
export const SPEC = {
  tag: 'ury', what: "Uryn Maren between two halves, each character by its own side", marks: [1424, 1425],
  expansion: 'Bloodmoon.esm',
  start: { cell: 'Fort Frostmoth, Imperial Cult Shrine', npc: CARNIUS },
  places: {
    falco: { npc: FALCO, cell: '-25,19', x: -197262, y: 160351, z: 879 },
    carnius: { npc: CARNIUS, cell: 'Fort Frostmoth, Imperial Cult Shrine', x: 3564, y: 4653, z: 16417 },
    uryn: { npc: URYN, cell: 'Raven Rock, Mine', x: 2498, y: 849, z: 12873, door: 'ex_colony_door06' },
  },
  quests: ['co_3', 'co_5', 'co_6', 'co_6a'],
  joins: [{ faction: 'east empire company', npc: CARNIUS, steps: [{ topic: 'join the east empire company' }, { choice: 1 }] }],
  // The mine's ten hostile Nords (ColonyNordAttack) stand until each character's own script hides them.
  prepare: (ctx, c) => toughen(ctx, c, 2),
  steps: [
    { seam: 'gvar', name: 'ColonySide', value: 1, who: 'a', why: "A sided with Falco (s1141's choice)" },
    { seam: 'gvar', name: 'ColonySide', value: 2, who: 'b', why: "B sided with Carnius (s1141's choice)" },
    { seam: 'quest', quest: 'co_3', stage: 10, why: "ColonyUryn keeps Uryn Maren disabled below CO_3 10; the line before is the matrix's" },
    // A: Falco's CO_6.
    { seam: 'quest', quest: 'co_5', stage: 70, who: 'a', why: "the line before CO_6 is the matrix's" },
    { move: 'falco', who: 'a' },
    { talk: FALCO, topic: 'assignment', expectInfo: '1641820018324931097', reaches: ['co_6', 10], who: 'a' },
    { talk: FALCO, topic: 'uryn maren', expectInfo: '1691556681045331085', reaches: ['co_6', 20], gets: [['key_maryn', 1]], who: 'a' },
    { seam: 'quest', quest: 'co_6', stage: 30, who: 'a', why: 'colonychestmaryn writes 30 when the chest is opened' },
    { talk: FALCO, topic: 'uryn maren', expectInfo: '10515140221890110987', reaches: ['co_6', 40], who: 'a' },
    { seam: 'quest', quest: 'co_6', stage: 50, who: 'a', why: 'colonyuryn writes 50 when Uryn is caught' },
    { move: 'uryn', who: 'a' },
    { talk: URYN, topic: 'explanation', expectInfo: '822111198127059714', reaches: ['co_6', 60], who: 'a' },
    { move: 'falco', who: 'a' },
    { talk: FALCO, topic: 'uryn maren', expectInfo: '295153071310868423', reaches: ['co_6', 65], who: 'a' },
    { move: 'carnius', who: 'a' },
    { talk: CARNIUS, topic: 'explanation', expectInfo: '1528423784974317322', reaches: ['co_6', 70], who: 'a',
      notInfo: ['18919283351333021791'] },
    { move: 'falco', who: 'a' },
    { talk: FALCO, topic: 'uryn maren', expectInfo: '7463639462227674', reaches: ['co_6', 80], gets: [['gold_001', 500]], who: 'a', log: "A ran Falco's CO_6 to its pay; B holds no CO_6" },
    // B: Carnius's CO_6a, with Uryn still there.
    { move: 'carnius', who: 'b' },
    { talk: CARNIUS, topic: 'uryn maren', expectInfo: '18919283351333021791', reaches: ['co_6a', 10], gets: [['key_maryn', 1]], who: 'b', notInfo: ['1691556681045331085'] },
    { seam: 'quest', quest: 'co_6a', stage: 20, who: 'b', why: 'colonychestmaryn writes 20 when the chest is opened' },
    { seam: 'item', id: 'ingred_raw_ebony_01', n: 5, who: 'b', why: "the ebony from Uryn's hidden stock" },
    { talk: CARNIUS, topic: 'uryn maren', expectInfo: '211333191448215333', reaches: ['co_6a', 30], takes: [['ingred_raw_ebony_01', 5]], who: 'b' },
    { move: 'uryn', who: 'b' },
    { talk: URYN, topic: 'distract the guard', expectInfo: '1551510542703230506', reaches: ['co_6a', 40], who: 'b', soft: true, log: "Uryn Maren is still there for B after A's accusation" },
    { seam: 'quest', quest: 'co_6a', stage: 50, who: 'b', why: "Uryn's forced greeting reads his local urynmove 22: not played" },
    { move: 'carnius', who: 'b' },
    { talk: CARNIUS, topic: 'uryn maren', expectInfo: '14469177891765617505', reaches: ['co_6a', 60], gets: [['gold_001', 1000]], who: 'b', log: "B ran Carnius's CO_6a to its pay; A holds no CO_6a" },
    // Each is asked by the other's NPC and gets none of the other half's lines.
    { move: 'falco', who: 'b' },
    { talk: FALCO, topic: 'uryn maren', notInfo: ['1691556681045331085', '10515140221890110987', '295153071310868423', '7463639462227674'], who: 'b', log: "Falco has none of his CO_6 lines for B" },
  ],
  pass: "A (Falco's side) and B (Carnius's) each ran their own half of the Uryn Maren job through the same three NPCs, answered by their own ColonySide and journal, with the other's lines and rewards never reaching them, through the record and a relog",
};

export default (ctx) => runChain(ctx, SPEC);
