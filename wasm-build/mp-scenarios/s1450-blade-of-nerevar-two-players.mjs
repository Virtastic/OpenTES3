// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1450: THE BLADE OF NEREVAR (TR_Blade, stages 10-100) FOR TWO PLAYERS (OT3-1050). No two-player
// scenario played this quest: the planner calls it unplayable (creature speakers, no setter for
// 55) and s1204 only proves one museum donation. From Tribunal.esm (pinned step by step by
// server/test/s1450plan.test.ts against the retail masters):
//   10/15/20  Almalexia, High Chapel: "you are the one" (needs TR_MissingHand_02 >= 100), "twin
//             blades", "trueflame" (bladepiece_02);
//   25/30     Barenziah: "karrod" (TR_Champion 0), "pieces of the blade" (TR_Champion >= 100);
//   35        Karrod (ONE actor in the throne room): "pieces of the blade" (TR_Champion >= 80,
//             KGaveBlade 0): bladepiece_01, Set KGaveBlade 1, and Karrod->removeItem / AddItem on
//             the shared actor's own pack;
//   40/45     Torasa Aram, Museum of Artifacts: "compensation" (40); at TR_Blade 40 each artifact's
//             menu offers "Donate" (Set MuseumDonations to MuseumDonations + 1, a story global);
//             "compensation" at MuseumDonations >= 2 (45): the Dwemer battle shield;
//   50        Alds Baro, Maar Gan: "dwemer battle shield" (bladepiece_03);
//   60/65     Yagak gro-Gluk, Craftsmen's Hall: "forge the blade" with the three pieces (60,
//             bladefixScript sets BladeFix 1 and, two days later, 2), again at BladeFix 2 (65: the
//             unburning blade nerevarblade_01); 70 "talk to a dwemer";
//   75/77/80  Radac's ghost in Bamz-Amschend (a CREATURE speaker): "add fire", "myn dhrur"; 80
//             "pyroil tar" (the tar from Norenen-dur, a given item here): the flame blade;
//   100       Almalexia: "forge the blade" (nerevarblade_01_flame).
// What it proves, for A then B, each from nothing, with the other standing idle the whole time:
//   1. every stage is written by the real dialogue (clicks, not the quest: hook) and pays its item;
//   2. after EVERY step the idle character's journal, story globals (MuseumDonations, KGaveBlade,
//      BladeFix) and weather are unchanged and none of the pieces appeared in its pack;
//   3. Karrod's give (KGaveBlade 1 on A's engine, his pack changed by A's INFO) does not stop B
//      getting bladepiece_01 from the same Karrod (FINDING otherwise);
//   4. both donate two artifacts for real (MuseumDonations 2 each, never 4 for one); both relog and
//      keep stage 100, the flame blade, and players.db agrees.
// THE HOOKS (every one a logged SEAM): TR_MissingHand_02 100 and TR_Champion 100 (other quests),
// the two artifacts and the story globals their scripts set on pickup (ringphynaster,
// staffhasedoki 1), BladeFix 2 (the two-day wait), the Pyroil Tar. The Radac steps are `soft`: a
// creature speaker the harness cannot open is logged UNPLAYED and set by the quest: hook.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the pickup scripts of the two artifacts set the globals
// the museum's menus read; Radac's ghost answers the bot's talk; the 40-stage compensation line
// still answers after the donations were made at 40.
// RETAIL DATA (Morrowind + Tribunal) + managed peer + TEST_HOOKS. Unrun at commit time.
import { realTables } from './_phase.mjs';
import { playTwo } from './_tribplay.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;
export const START = 'Mournhold, Royal Palace Throne Room';
export const QUEST = 'tr_blade';
const CHAPEL = 'mournhold temple: high chapel', BAR = "mournhold, royal palace: barenziah's chambers", THRONE = 'mournhold, royal palace throne room';
const MUSEUM = 'mournhold, museum of artifacts', MAAR = 'maar gan, outpost', HALL = "mournhold, craftsmen's hall", FORGE = "bamz-amschend, radac's forge";
export const BLADE = [
  { q: QUEST, stage: 10, npc: 'almalexia', cell: CHAPEL, at: [1, -51, -659], talk: [['you are the one', '128222541607924142']], pre: [{ quest: ['tr_missinghand_02', 100], why: 'the Missing Hand quest that Almalexia\'s line wants done' }] },
  { q: QUEST, stage: 15, npc: 'almalexia', cell: CHAPEL, at: [1, -51, -659], talk: [['twin blades', '875511454298682155']] },
  { q: QUEST, stage: 20, npc: 'almalexia', cell: CHAPEL, at: [1, -51, -659], talk: [['trueflame', '160306841980319182']], gets: ['bladepiece_02'] },
  { q: QUEST, stage: 25, npc: 'barenziah', cell: BAR, at: [-105, -135, -112], talk: [['karrod', '125921085894130037']] },
  { q: QUEST, stage: 30, npc: 'barenziah', cell: BAR, at: [-105, -135, -112], talk: [['pieces of the blade', '196615291979615131']], pre: [{ quest: ['tr_champion', 100], why: "the champion quest's end (Karrod's duel is s714)" }] },
  { q: QUEST, stage: 35, npc: 'karrod', cell: THRONE, at: [-188, -49, -93], talk: [['pieces of the blade', '3022328870691630643']], gets: ['bladepiece_01'] },
  { q: QUEST, stage: 40, npc: 'torasa aram', cell: MUSEUM, at: [1, 311, -110], talk: [['compensation', '1690280142105732407']] },
  { npc: 'torasa aram', cell: MUSEUM, at: [1, 311, -110], talk: [['ring of phynaster', '1065281441673720930'], [3, '22001669616515827']],
    pre: [{ item: ['ring_phynaster_unique', 1], why: 'an artifact from elsewhere' }, { gvar: ['ringphynaster', 1], why: "the ring's pickup script" }] },
  { npc: 'torasa aram', cell: MUSEUM, at: [1, 311, -110], talk: [['staff of hasedoki', '9911230473036018388'], [3, '216564781641718722']],
    pre: [{ item: ['staff_hasedoki_unique', 1], why: 'an artifact from elsewhere' }, { gvar: ['staffhasedoki', 1], why: "the staff's pickup script" }] },
  { q: QUEST, stage: 45, npc: 'torasa aram', cell: MUSEUM, at: [1, 311, -110], talk: [['compensation', '21445224882320713163']], gets: ['dwemer_shield_battle_unique'] },
  { q: QUEST, stage: 50, npc: 'alds baro', cell: MAAR, at: [-219, -1238, -128], talk: [['dwemer battle shield', '1860927287954315624']], gets: ['bladepiece_03'] },
  { q: QUEST, stage: 60, npc: 'yagak gro-gluk', cell: HALL, at: [-11, 1525, -119], talk: [['forge the blade', '223891965526824559']] },
  { q: QUEST, stage: 65, npc: 'yagak gro-gluk', cell: HALL, at: [-11, 1525, -119], talk: [['forge the blade', '579216669543731025']], gets: ['nerevarblade_01'],
    pre: [{ gvar: ['BladeFix', 2], why: "bladefixScript's two-day wait" }] },
  { q: QUEST, stage: 70, npc: 'yagak gro-gluk', cell: HALL, at: [-11, 1525, -119], talk: [['talk to a dwemer', '21490174462795716160']] },
  { q: QUEST, stage: 75, npc: 'dwarven ghost_radac', cell: FORGE, at: [-2382, 6257, 13934], talk: [['add fire', '1902315279187616752']], soft: true },
  { q: QUEST, stage: 77, npc: 'dwarven ghost_radac', cell: FORGE, at: [-2382, 6257, 13934], talk: [['myn dhrur', '2978479209707870']], soft: true },
  { q: QUEST, stage: 80, npc: 'dwarven ghost_radac', cell: FORGE, at: [-2382, 6257, 13934], talk: [['pyroil tar', '20800164032569316370']], gets: ['nerevarblade_01_flame'], soft: true,
    pre: [{ item: ['pyroil_tar_unique', 1], why: "Norenen-dur's tar" }] },
  { q: QUEST, stage: 100, npc: 'almalexia', cell: CHAPEL, at: [1, -51, -659], talk: [['forge the blade', '21502324831334826970']] },
];

export default async function run(ctx) {
  await playTwo(ctx, {
    tag: 'blade', start: START,
    quests: [QUEST, 'tr_champion', 'tr_missinghand_02'], globals: ['museumdonations', 'kgaveblade', 'bladefix', 'ringphynaster', 'staffhasedoki'],
    rounds: [{ a: BLADE, b: BLADE }],
    expect: { a: { globals: { museumdonations: 2 }, items: ['nerevarblade_01_flame'] }, b: { globals: { museumdonations: 2 }, items: ['nerevarblade_01_flame'] } },
    what: 'The Blade of Nerevar for two players',
    pass: 'each character played the Blade of Nerevar from Almalexia to the flame blade on its own; the other never moved; both kept stage 100 across a relog',
  });
}
