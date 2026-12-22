// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1452: THE ROYAL GUARD AND KING HELSETH'S SIDE TASKS FOR TWO PLAYERS (OT3-1051). Tienius Delitian
// (Royal Palace Throne Room) hands out five tasks; no scenario played any of them. From Tribunal.esm
// (pinned step by step by server/test/s1452plan.test.ts):
//   - TR07_Guard "Disloyalty Among the Guards": Tienius (1), Ivulen Irano's "join the royal guards"
//     menu (5: Helseth, 10: the Hlaalu connections), Aleri Aren in the guards' quarters (15), the
//     report to Tienius (100);
//   - TR05_People "Speak to the People": Tienius (1), Donus Serethi in Llethan Manor (50), Tienius
//     (100, 110);
//   - TR06_Temple "A Temple Informant": Tienius (1), Galsa Andrano in the infirmary (50), Tienius (100);
//   - TR08_Hlaalu "Evidence of Conspiracy": Tienius (1), then TWO BRANCHES of one menu: choice 5 (60)
//     or choice 4 (70), and the variant quest TR08_Hlaalu_Alen with Bedal Alen (the bookseller);
//   - TR09_Journalist "Muckraking Journalist": Tienius (1), Diradeni Farano (10), Ten-Tongues
//     Weerhat (20), Bols Indalen (30), Trels Varis in his secret office (40). Varis's death (80/90)
//     and the Granny/Gee-Pop Varis variants are NOT played.
// Tienius's plain greeting is a Goodbye until DBAttack/TR_MHAttack (s1201): DBAttack 1 is a SEAM
// (the planner's), as are TR_Bamz 105 (the report that lets Tienius take the answers), the
// irano_note/alen_note script stages, a pinned disposition, the books and A1_10_MehraMilo 50.
// What it proves, in two rounds:
//   round 1: A takes TR05, TR06, TR07; B opens TR05 (1), then takes TR08 (the 70 branch, then Bedal
//   Alen's variant) and TR09; after every step the idle character's journal and globals (DBAttack) stand;
//   round 2: B plays the rest of A's three tasks through the SAME Tienius, Ivulen, Aleri, Donus and Galsa
//   (a shared actor's conversation is each character's own) and A plays TR08 down the OTHER branch
//   (60). Both relog: A: 07/100, 05/110, 06/100, 08/60; B: 08/70 (alen 1), 09/40, and A's three.
// RETAIL DATA (Morrowind + Tribunal) + managed peer + TEST_HOOKS. Unrun at commit time.
import { realTables } from './_phase.mjs';
import { playTwo } from './_tribplay.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;
export const START = 'Mournhold, Royal Palace Throne Room';
const THRONE = 'mournhold, royal palace throne room';
const TIENIUS = { npc: 'tienius delitian', cell: THRONE, at: [193, -38, -90] };
const IVULEN = { npc: 'ivulen irano', cell: THRONE, at: [447, 274, -127] };
const DB = { gvar: ['DBAttack', 1], why: "Tienius's plain greeting is a Goodbye until the attack (s1201)" };
const BAMZ = { quest: ['tr_bamz', 105], why: 'the Bamz-Amschend report the answers wait for' };
const JOIN = 'join the royal guards', MENU = '3224656232826229107';

export const GUARD = [
  { ...TIENIUS, q: 'tr07_guard', stage: 1, talk: [['disloyalty among the guards', '189208220516211179'], [1, '10952298432452118889']], pre: [DB] },
  { ...IVULEN, q: 'tr07_guard', stage: 5, talk: [[JOIN, MENU], [2, '23604239301151429151']] },
  { ...IVULEN, q: 'tr07_guard', stage: 10, talk: [[JOIN, MENU], [3, '64355862422620038']] },
  { npc: 'aleri aren', cell: "mournhold, royal palace: guards' quarters", at: [-109, 631, -95], q: 'tr07_guard', stage: 15, talk: [[JOIN, '254779490176819368'], [3, '3195228414655217745']] },
  { ...TIENIUS, q: 'tr07_guard', stage: 100, talk: [['disloyalty among the guards', '571316436292146115']], pre: [BAMZ, { quest: ['tr07_guard', 50], why: "irano_note's stage" }] },
];
export const PEOPLE = [
  { ...TIENIUS, q: 'tr05_people', stage: 1, talk: [['official matter', '24131101771206420422'], [1, '12376100441375027711'], [4, '32017246936863611']], pre: [DB] },
  { npc: 'donus serethi', cell: 'mournhold, llethan manor', at: [-180, 1264, -95], q: 'tr05_people', stage: 50, talk: [["king llethan's death", '3162426754117599']], pre: [{ disp: ['donus serethi', 100], why: 'the planner pins 70' }] },
  { ...TIENIUS, q: 'tr05_people', stage: 100, talk: [["king llethan's death", '13474276322280213969']], pre: [BAMZ] },
  { ...TIENIUS, q: 'tr05_people', stage: 110, talk: [["king llethan's death", '13749106453169320440']], pre: [{ item: ['bk_commontongue_irano', 1], why: "the book Irano's note names" }] },
];
export const TEMPLE = [
  { ...TIENIUS, q: 'tr06_temple', stage: 1, talk: [['temple informant', '69913192522855382'], [1, '18138301841546825741']], pre: [DB] },
  { npc: 'galsa andrano', cell: 'mournhold temple: infirmary', at: [4119, 4320, 14866], q: 'tr06_temple', stage: 50, talk: [['discontent in the temple', '2250715554873626266'], [3, '3061732459285127428']], pre: [{ quest: ['a1_10_mehramilo', 50], why: "the Mehra Milo quest Galsa's line wants" }] },
  { ...TIENIUS, q: 'tr06_temple', stage: 100, talk: [['temple informant', '207903074616370281']], pre: [BAMZ] },
];
const CONSPIRACY = { ...TIENIUS, q: 'tr08_hlaalu', stage: 1, talk: [['evidence of conspiracy', '1277319948387327597'], [1, '25921050121785337']], pre: [DB] };
export const CONSPIRACY_A = [
  CONSPIRACY,
  { ...TIENIUS, q: 'tr08_hlaalu', stage: 60, talk: [['evidence of conspiracy', '1634286842608823514'], [5, '21218246162851630212']], pre: [BAMZ, { quest: ['tr08_hlaalu', 50], why: "alen_note's stage" }, { item: ['bk_alen_note', 1], why: "Bedal Alen's note" }] },
];
export const CONSPIRACY_B = [
  CONSPIRACY,
  { ...TIENIUS, q: 'tr08_hlaalu', stage: 70, talk: [['evidence of conspiracy', '1634286842608823514'], [4, '2769721614108754923']], pre: [BAMZ, { quest: ['tr08_hlaalu', 50], why: "alen_note's stage" }, { item: ['bk_alen_note', 1], why: "Bedal Alen's note" }] },
  { npc: 'bedal alen', cell: 'mournhold, bookseller', at: [138, 302, -97], q: 'tr08_hlaalu_alen', stage: 1, talk: [['evidence of conspiracy', '166172163062182704'], [2, '2943615344769027125']] },
];
export const JOURNALIST = [
  { ...TIENIUS, q: 'tr09_journalist', stage: 1, talk: [['anonymous writer', '27563308082580831229'], [1, '300349432975627435'], [4, '62633078045703506']], pre: [DB] },
  { npc: 'diradeni farano', cell: THRONE, at: [39, 479, -115], q: 'tr09_journalist', stage: 10, talk: [['anonymous writer', '2650212341770911832']], pre: [{ disp: ['diradeni farano', 100], why: 'the planner pins 70' }] },
  { npc: 'ten-tongues_weerhat', cell: 'mournhold, pawnbroker', at: [-29, 303, -365], q: 'tr09_journalist', stage: 20, talk: [['anonymous writer', '25799307421703815813']], pre: [{ disp: ['ten-tongues_weerhat', 100], why: 'the planner pins 80' }] },
  { npc: 'bols indalen', cell: "mournhold, craftsmen's hall", at: [79, 1421, -101], q: 'tr09_journalist', stage: 30, talk: [['trels varis', '15589156702312211491']], pre: [{ disp: ['bols indalen', 100], why: 'the planner pins 70' }] },
  { npc: 'trels varis', cell: 'mournhold, secret office', at: [3871, 4087, 15630], q: 'tr09_journalist', stage: 40, talk: [['greets', '22959208171161821005'], [4, '30435174891710219995']] },
  { cell: THRONE, at: [193, -38, -90], pre: [] }, // his last line starts a fight: do not idle beside him
];

export default async function run(ctx) {
  await playTwo(ctx, {
    tag: 'guard', start: START,
    quests: ['tr07_guard', 'tr05_people', 'tr06_temple', 'tr08_hlaalu', 'tr08_hlaalu_alen', 'tr09_journalist', 'tr_bamz', 'a1_10_mehramilo'], globals: ['dbattack'],
    rounds: [
      // "official matter" offers TR05 only while no other task of Tienius's is open, so it comes first.
      { a: [...PEOPLE, ...TEMPLE, ...GUARD], b: [PEOPLE[0], ...CONSPIRACY_B, ...JOURNALIST] },
      { a: CONSPIRACY_A, b: [...PEOPLE.slice(1), ...TEMPLE, ...GUARD] },
    ],
    what: "The Royal Guard and King Helseth's side tasks for two players",
    pass: "each character took Tienius's tasks on its own (two branches of the Evidence of Conspiracy menu); a shared Tienius, Ivulen, Aleri, Donus and Galsa answered each one separately; the other never moved; both relogged onto their own stages",
  });
}
