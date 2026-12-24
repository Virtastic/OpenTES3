// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2240 (OT3-1063): AFTER THE WOLVES IN THE GREATHALL KORST WIND-EYE STANDS OUTSIDE IN THE VILLAGE, FOR BOTH FRIENDS.
//
// Tharsten's line (BM_Draugr 20) sends Korst from his hut to Lake Fjalding, and from there wereskaalScript's Position puts him
// into the village when the second wolf falls (BM_SkaalAttack 30). The friends are in the Greathall then and see neither place,
// so the server refuses the clients' own move ("position claim from afar") and only the script's effect can carry it.
// s2062 on e3469d9b (24 December, 14:08) set BM_Draugr 100 by hook: he was still in his hut, and Position takes nobody out of
// a house. This plays the way in its order, short: the line, the lake, the fight, his words outside, one login in between.
// READ: "VERDICT Korst".
// SEAMS: BM_Draugr 10 and 85, BM_SkaalAttack 25 (the siege is s2062) by quest:, the trips by PositionCell, the blows by hitn:.
import { mirror, relogFresh } from './_journey.mjs';
import { BOOT } from './_phase.mjs';
import { solSkip, tablesEnv } from './_solsplay.mjs';
import { STORY_RULES, playStory } from './_story.mjs';
import { ANCHORS as BM1, STEPS as BM1_STEPS } from './s2062-story-bloodmoon-one-two-friends.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

const TAG = 'kw', KORST = 'korst wind-eye', HALL = 'Skaal Village, The Greathall', HUT = "Skaal Village, Shaman's Hut", LAKE = '-20,23', VILLAGE = '-20,25';
const LAKE_AT = [-158513, 195175, 90], OUTSIDE_AT = [-159017, 212262, 2949];
export const ANCHORS = Object.fromEntries([HALL.toLowerCase(), LAKE, VILLAGE].map((k) => [k, BM1[k]]));
const beat = (q, stage) => BM1_STEPS.find((s) => s.q === q && s.stage === stage);

/** Each of `cs` sees Korst at `at` (300 units); the verdict says where each engine has him. */
async function stands(S, cs, at, where) {
  const said = [];
  let good = true;
  for (const c of cs) {
    const p = await S.sees(c, KORST).then(async () => (await mirror(c, 'actorProbe'))[KORST], () => null);
    const off = p ? Math.round(Math.hypot(p.x - at[0], p.y - at[1])) : null;
    if (off === null || off > 300) good = false;
    said.push(`${c.name} ${p ? `has him at ${[p.x, p.y, p.z].map(Math.round).join(', ')}, ${off} units from it` : 'does not see him'}`);
  }
  S.log(`VERDICT Korst ${where} ${good ? 'PASS' : 'FAIL'}: ${said.join('; ')}`);
  if (!good) throw new Error(`Korst does not stand ${where} for both: ${said.join('; ')}`);
}

export const STEPS = [
  { set: [['bm_draugr', 10]], why: 'the Test of Wisdom (s722) and what Tharsten says first' },
  beat('bm_draugr', 20),
  { by: 'b', friend: 'free', name: 'Korst at the lake', cell: LAKE, at: LAKE_AT, run: (S) => stands(S, S.both, LAKE_AT, 'at the lake') },
  { set: [['bm_draugr', 85]], why: 'Aesliip under Lake Fjalding' },
  beat('bm_draugr', 100),
  { set: [['bm_skaalattack', 25]], why: 'the alarm, the siege and Engar (s2062)' },
  { ...beat('bm_skaalattack', 30), preBoth: [{ gvar: ['SkaalAttack', 3], why: "the siege's own count" }] },
  { by: 'b', friend: 'free', name: 'Korst outside', cell: VILLAGE, at: OUTSIDE_AT, run: (S) => stands(S, S.both, OUTSIDE_AT, 'outside in the village') },
  beat('bm_skaalattack', 50),
  { by: 'b', friend: 'free', name: 'b logs out and in', run: async (S) => {
    S.b = await relogFresh(S.ctx, S.b, `${TAG}-b`, { ...BOOT, startCell: HALL });
    await S.bothTo(VILLAGE, OUTSIDE_AT, S.b, 'beside Korst again');
    await stands(S, S.both, OUTSIDE_AT, 'outside after the login');
  } },
  BM1_STEPS.find((s) => s.name === 'the cure'),
  beat('bm_skaalattack', 100),
  beat('bm_ceremony1', 10),
  beat('bm_ceremony1', 20),
];

export const SPEC = {
  tag: TAG, start: HALL, peer: VILLAGE, anchors: ANCHORS, steps: STEPS, tough: 8, skip: solSkip(VILLAGE),
  quests: ['bm_draugr', 'bm_skaalattack', 'bm_ceremony1'], globals: ['SkaalAttack'], spells: { neither: ['werewolf blood'] },
  stranger: { cell: HUT, stands: [KORST] },
  what: 's2240 Korst waits outside after the Greathall',
  pass: 'Korst went to the lake by Tharsten\'s line and into the village when the wolves in the Greathall fell, for both friends and after a login; he spoke of the disease, the cure and the ceremony; a newcomer finds him in his hut',
};

export default (ctx) => playStory(ctx, SPEC);
