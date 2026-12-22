// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1744: THE DYING HORKERS AND CASTLE KARSTAAG, FOR TWO PLAYERS (OT3-1895; FULLGAME-COVERAGE: BM_FrostGiant1 had no
// scenario). Table-driven (_tribplay.mjs playTwo on _solsplay.mjs):
//   - Korst Wind-Eye's two lines (10, 30) for A, then for B: B hears them from the start after A is far ahead.
//   - The Caverns of Karstaag: karstaagentryscript writes 40 when the player stands by its marker, for each player once.
//   - Krish (a creature with a script on every player's own engine): A's Krish dies (krishscript OnDeath writes 85 between 75
//     and 90). Fight 90 and standing for all, he dies for the world and is back two game hours on (OT3-270): B waits that
//     out in Korst's hut, then he must stand for B, who kills him for its own quest.
//   - The reward: Korst at 90 gives the ice longsword (100) to each.
// Every step is pinned to the retail masters by server/test/s1741plan.test.ts. After every step the idle character's
// journal, TrollsDead, KrishCount and weather are unchanged; both relog; players.db agrees.
// THE HOOKS (SEAMS): PositionCell between cells, BM_CariusGone 100, BM_BearHunt1 100, BM_FrostGiant1 75 (Krish's and the
// trolls' talk: a creature speaks), 90 (Dulk's line: a creature). NOT PLAYED: the eight ice trolls, BM_FrostGiant2 (the
// werewolf's siege).
// RETAIL DATA (Morrowind + Tribunal + Bloodmoon) + managed peer + TEST_HOOKS. Unrun at commit time.
import { SOL_ANCH, solSkip, tablesEnv } from './_solsplay.mjs';
import { playTwo } from './_tribplay.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;
export const START = "Skaal Village, Shaman's Hut";
export const ANCHORS = SOL_ANCH;
const KORST = { npc: 'korst wind-eye', cell: "skaal village, shaman's hut", at: [0, -80, -216] };
const KRISH = 'bm_riekling_krish_uniqu', CAVERNS = 'solstheim, castle karstaag, caverns of karstaag', Q = 'bm_frostgiant1', SWORD = 'bm ice longsword_fg_unique';
export const GIANT = [
  { ...KORST, q: Q, stage: 10, talk: [['ominous signs', '15628193861261426220']], pre: [{ quest: ['bm_cariusgone', 100], why: "the captain's trail (s720)" }] },
  { ...KORST, q: Q, stage: 30, talk: [['castle karstaag', '28183214392602821366']], pre: [{ quest: ['bm_bearhunt1', 100], why: 'the Ristaag (s1462)' }] },
  { near: true, after: KRISH, cell: CAVERNS, at: [-8604, 7842, -2228], q: Q, stage: 40 },
  { kill: KRISH, cell: CAVERNS, at: [-8582, 3852, -1112], q: Q, stage: 85, pre: [{ quest: [Q, 75], why: "Krish's own talk (50 to 75): a creature speaks" }] },
  { ...KORST, q: Q, stage: 100, talk: [['death of the horkers', '33065093224215091']], gets: [SWORD], pre: [{ quest: [Q, 90], why: "Dulk's line: a creature speaks" }] },
];

export default async function run(ctx) {
  await playTwo(ctx, {
    tag: 'karst', start: START, anchors: ANCHORS, tough: 6, skip: solSkip('-22,23'),
    quests: [Q, 'bm_frostgiant2', 'bm_cariusgone', 'bm_bearhunt1'], globals: ['trollsdead', 'krishcount'],
    rounds: [{ a: GIANT, b: GIANT }],
    expect: { a: { items: [SWORD] }, b: { items: [SWORD] } },
    what: 'the horkers and Castle Karstaag for two players',
    pass: 'each character took the quest, entered the caverns, killed its own Krish and got its own sword; the other never moved; both kept their stages across a relog',
  });
}
