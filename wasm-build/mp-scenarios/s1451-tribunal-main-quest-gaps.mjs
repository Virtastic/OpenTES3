// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1451: THE TRIBUNAL MAIN-QUEST STAGES THE s71x SCENARIOS HOOK, PLAYED FOR TWO PLAYERS (OT3-1050):
//   - TR_ShrineDead 10-40 and 100 (s715 names it a gap): Fedris Hler, then the Lord Archcanon
//     Gavas Drin's "service to our lady", "shrine of the dead", "must be cleansed". The sewer walk
//     (Urvel Dulni, the Profane liches, the cleansing: profanescript 50, dulniscript 60) is a SEAM,
//     TR_ShrineDead 60 by the quest: hook; the death branches 70/110/115/116 are NOT played.
//   - TR_MazedBand 10-55, 80, 90 (s716 hooks 20): Gavas (10), Fedris (20), Gavas (40), Barenziah
//     (50), Plitinius Mero (53), Torasa Aram (55); mazedbandscript's 70 and the band are seams.
//   - TR_Champion 10-70, BRANCHING (s714 goes 20 -> 70): Helseth (10, 20), Barenziah (30), Ra'Tesh in
//     the Winged Guar: A takes "I will do my best not to harm him" (50, Set KarrodBribe 1), B takes
//     "I can promise nothing" (60, no bribe); the King's duel line differs by KarrodBribe (INFO
//     29068919923063464 for A, 367250812126122308 for B), stage 70 for both. Karrod is ONE actor:
//     A's bribe must not be B's.
//   - TR_ShowPower 40-60 (s717 hooks the coherer): Meralyn Othan "sevil", "end of times" (Great
//     Bazaar), Eno Romari "end of times", "the cleansing" (Godsreach).
// Every step is pinned to the retail masters by server/test/s1451plan.test.ts. After every step the
// idle character's journal, globals (KarrodBribe, KarrodFightStart) and weather are unchanged
// (_tribplay.mjs). Both relog and keep their stages; players.db agrees (A's KarrodBribe 1, B's not).
// THE HOOKS (SEAMS): TR_KillGoblins 100, TR_ShrineDead 60, TR_MazedBand 70, the mazed band item,
// TR_Bamz 100 (the King is back), KarrodFightStart 2 (the day's wait).
// RETAIL DATA (Morrowind + Tribunal) + managed peer + TEST_HOOKS. Unrun at commit time.
import { realTables } from './_phase.mjs';
import { playTwo } from './_tribplay.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;
export const START = 'Mournhold, Royal Palace Throne Room';
const REC = 'mournhold temple: reception area', OFFICE = 'mournhold temple: office of the lord archcanon', BAR = "mournhold, royal palace: barenziah's chambers";
const COURT = 'mournhold, royal palace: courtyard', MUSEUM = 'mournhold, museum of artifacts', THRONE = 'mournhold, royal palace throne room';
const GUAR = 'mournhold, the winged guar', BAZAAR = 'mournhold, great bazaar', GODS = 'mournhold, godsreach';
const FEDRIS = { npc: 'fedris hler', cell: REC, at: [-116, 383, -684] }, GAVAS = { npc: 'gavas drin', cell: OFFICE, at: [-1120, 0, -229] };
const HELSETH = { npc: 'king hlaalu helseth', cell: THRONE, at: [2, -47, -92] }, RATESH = { npc: "ra'tesh", cell: GUAR, at: [-96, 492, -371] };

export const SHRINE = [
  { ...FEDRIS, q: 'tr_shrinedead', stage: 10, talk: [['service to our lady', '1982919053165317100']], pre: [{ quest: ['tr_killgoblins', 100], why: 'the goblin warchiefs (s713)' }] },
  { ...GAVAS, q: 'tr_shrinedead', stage: 20, talk: [['service to our lady', '23475290791936127480']] },
  { ...GAVAS, q: 'tr_shrinedead', stage: 30, talk: [['shrine of the dead', '258756018263922673']] },
  { ...GAVAS, q: 'tr_shrinedead', stage: 40, talk: [['must be cleansed', '16030276502417825843']] },
  { ...GAVAS, q: 'tr_shrinedead', stage: 100, talk: [['shrine of the dead', '10373127657056040']],
    pre: [{ quest: ['tr_shrinedead', 60], why: 'the sewer walk with Urvel Dulni, the Profane liches and the cleansing (profanescript, dulniscript)' }] },
];
export const MAZED = [
  { ...GAVAS, q: 'tr_mazedband', stage: 10, talk: [['service to our lady', '3095912007739921190']] },
  { ...FEDRIS, q: 'tr_mazedband', stage: 20, talk: [["barilzar's mazed band", '2884823021355625687']] },
  { ...GAVAS, q: 'tr_mazedband', stage: 40, talk: [["barilzar's mazed band", '101043159716126970']] },
  { npc: 'barenziah', cell: BAR, at: [-105, -135, -112], q: 'tr_mazedband', stage: 50, talk: [["barilzar's mazed band", '2610620129228787432']] },
  { npc: 'plitinius mero', cell: COURT, at: [-361, -581, 3775], q: 'tr_mazedband', stage: 53, talk: [["barilzar's mazed band", '4351258781176015618']] },
  { npc: 'torasa aram', cell: MUSEUM, at: [1, 311, -110], q: 'tr_mazedband', stage: 55, talk: [["barilzar's mazed band", '1764329076152436329']] },
  { ...FEDRIS, q: 'tr_mazedband', stage: 80, talk: [["barilzar's mazed band", '200419903282923223']], pre: [{ quest: ['tr_mazedband', 70], why: "mazedbandscript's walk to the lich (s716)" }] },
  { ...GAVAS, q: 'tr_mazedband', stage: 90, talk: [["barilzar's mazed band", '94403376266721707']], pre: [{ item: ['mazed_band', 1], why: "the lich's band (s716)" }] },
];
const CHAMPION_HEAD = [
  { ...HELSETH, q: 'tr_champion', stage: 10, talk: [['karrod', '50241039637886880']], pre: [{ quest: ['tr_bamz', 100], why: 'the Bamz-Amschend report that brings the King back (s714)' }] },
  { ...HELSETH, q: 'tr_champion', stage: 20, talk: [['fight my champion', '110562582019886957']] },
  { npc: 'barenziah', cell: BAR, at: [-105, -135, -112], q: 'tr_champion', stage: 30, talk: [['karrod', '810993852835025018']] },
];
export const CHAMPION_A = [
  ...CHAMPION_HEAD,
  { ...RATESH, q: 'tr_champion', stage: 50, talk: [['losing a new customer', '2502455282139131423'], [1, '390810409135788050']] },
  { ...HELSETH, q: 'tr_champion', stage: 70, talk: [['fight my champion', '29068919923063464']], pre: [{ gvar: ['KarrodFightStart', 2], why: "the day's wait before the duel" }] },
];
export const CHAMPION_B = [
  ...CHAMPION_HEAD,
  { ...RATESH, q: 'tr_champion', stage: 60, talk: [['losing a new customer', '2502455282139131423'], [2, '25782308992801615099']] },
  { ...HELSETH, q: 'tr_champion', stage: 70, talk: [['fight my champion', '367250812126122308']], pre: [{ gvar: ['KarrodFightStart', 2], why: "the day's wait before the duel" }] },
];
export const SHOWPOWER = [
  { npc: 'meralyn othan', cell: BAZAAR, at: [3262, -205, 345], q: 'tr_showpower', stage: 40, talk: [['sevil', '2206382451871429663']] },
  { npc: 'meralyn othan', cell: BAZAAR, at: [3262, -205, 345], q: 'tr_showpower', stage: 50, talk: [['end of times', '12652210122557017686']] },
  { npc: 'eno romari', cell: GODS, at: [1605, -598, 234], q: 'tr_showpower', stage: 55, talk: [['end of times', '307116005277014479']] },
  { npc: 'eno romari', cell: GODS, at: [1605, -598, 234], q: 'tr_showpower', stage: 60, talk: [['the cleansing', '279916338606412388']] },
];

export default async function run(ctx) {
  await playTwo(ctx, {
    tag: 'main', start: START,
    quests: ['tr_shrinedead', 'tr_mazedband', 'tr_champion', 'tr_showpower', 'tr_killgoblins', 'tr_bamz'], globals: ['karrodbribe', 'karrodfightstart', 'karrodbeaten'],
    rounds: [
      { a: [...SHRINE, ...MAZED], b: [] },
      { a: [], b: [...SHRINE, ...MAZED] },
      { a: CHAMPION_A, b: CHAMPION_B },
      { a: SHOWPOWER, b: SHOWPOWER },
    ],
    expect: { a: { globals: { karrodbribe: 1 } }, b: { globals: { karrodbribe: 0 } } },
    what: "The Tribunal main-quest gaps for two players",
    pass: "each character played the shrine of the dead, the mazed band, Helseth's champion (A bribed Karrod, B did not) and the End of Times on its own; the other never moved; both kept their stages across a relog",
  });
}
