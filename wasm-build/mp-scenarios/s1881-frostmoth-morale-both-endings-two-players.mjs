// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1881: THE LOW MORALE AT FORT FROSTMOTH, BOTH ENDINGS, FOR TWO PLAYERS (OT3-1063 quest audit; FULLGAME-COVERAGE: BM_Morale
// had no scenario past 20). Table-driven (_tribplay.mjs playTwo on _solsplay.mjs):
//   - Falx Carius sets each on it (10, 20); Zeno Faustus takes one bottle from each (30) and tells of the dry fort (40) and,
//     once he likes that character well enough (his disposition is per character), of Antonius Nuncius (60).
//   - Nuncius's desk in the armory: A finds the stash (80), and B must find the desk locked, unlock it and find it again.
//   - A reports the priest (95, 100: the silver sparkblade and the potions); B, who also hears his denial first (70), keeps
//     the secret (93, the key) and gets the potions alone (110). A's report must not have moved B's Nuncius.
// Every step is pinned to the retail masters by server/test/s1741plan.test.ts. After every step the idle character's journal,
// FoundBooze and weather are unchanged; both relog; players.db agrees.
// THE HOOKS (SEAMS): PositionCell between cells, one bottle of local brew and the desk's key by give:, the activate: hook on
// the desk. NOT PLAYED: Nuncius's death (200), his closet.
// RETAIL DATA (Morrowind + Tribunal + Bloodmoon) + managed peer + TEST_HOOKS. Unrun at commit time.
import { SOL_ANCH, solSkip, tablesEnv } from './_solsplay.mjs';
import { playTwo } from './_tribplay.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;
export const START = "Fort Frostmoth, Carius' Chambers";
export const ANCHORS = SOL_ANCH;
const CARIUS = { npc: 'falx carius', cell: "fort frostmoth, carius' chambers", at: [4095, 3943, 15124] };
const ZENO = { npc: 'zeno faustus', cell: 'fort frostmoth, armory', at: [-237, 519, -106] };
const NUNCIUS = { npc: 'antonius nuncius', cell: 'fort frostmoth, imperial cult shrine', at: [3755, 3541, 15889] };
const DESK = { use: 'de_p_desk_nuncius', cell: 'fort frostmoth, armory', at: [63, 585, 439] };
const Q = 'bm_morale', LOW = 'morale has been low', SHIP = 'shipments stopped arriving', CURE = 'p_cure_common_s', BLADE = 'silver sparkblade', KEY = 'key_nuncius';
const HEAD = [
  { ...CARIUS, q: Q, stage: 10, talk: [['edgy', '2110454261754829984']] },
  { ...CARIUS, q: Q, stage: 20, talk: [[LOW, '167471798754637703']] },
  { ...ZENO, q: Q, stage: 30, talk: [['booze', '109411329563451318'], [8, '13922851312211961']], pre: [{ item: ['potion_local_brew_01', 1], why: 'a bottle from any trader' }] },
  { ...ZENO, q: Q, stage: 40, talk: [['dry fort', '232673708231219126']] },
  { ...CARIUS, q: Q, stage: 50, talk: [[LOW, '3214093892553428763']] },
  { ...ZENO, q: Q, stage: 60, talk: [['antonius nuncius', '1546783332767126382']] },
];
const DENIES = { ...NUNCIUS, q: Q, stage: 70, talk: [[SHIP, '677637451945419460']] };
const STASH = [
  { ...DESK, pre: [{ item: ['key_nuncius2', 1], why: "the desk's key (or a pick): the first activation only unlocks" }] },
  { ...DESK, q: Q, stage: 80, sets: { foundbooze: 1 } },
];
const CONFESSES = [SHIP, '362532767723326978'];
export const MORALE_A = [...HEAD, ...STASH,
  { ...NUNCIUS, q: Q, stage: 95, talk: [CONFESSES, [1, '24136205242319227690']] },
  { ...CARIUS, q: Q, stage: 100, talk: [[LOW, '275995980103416424']], gets: [CURE, BLADE] },
];
export const MORALE_B = [...HEAD, DENIES, ...STASH,
  { ...NUNCIUS, q: Q, stage: 93, talk: [CONFESSES, [2, '265731538651344893']], gets: [KEY] },
  { ...CARIUS, q: Q, stage: 110, talk: [[LOW, '26577323112283225245']], gets: [CURE] },
];

export default async function run(ctx) {
  await playTwo(ctx, {
    tag: 'morale', start: START, anchors: ANCHORS, skip: solSkip('-22,17'),
    quests: [Q, 'bm_smugglers'], globals: ['foundbooze'],
    rounds: [{ a: MORALE_A, b: MORALE_B }],
    expect: { a: { globals: { foundbooze: 1 }, items: [CURE, BLADE] }, b: { globals: { foundbooze: 1 }, items: [CURE, KEY] } },
    what: 'the low morale at Fort Frostmoth, both endings, for two players',
    pass: 'each character bribed the same soldier, found the stash in its own locked desk and chose its own ending; the other never moved; both kept their stages across a relog',
  });
}
