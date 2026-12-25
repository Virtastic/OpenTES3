// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2240 (OT3-1063): AFTER THE WOLVES IN THE GREATHALL KORST WIND-EYE STANDS OUTSIDE IN THE VILLAGE, FOR BOTH FRIENDS.
//
// Tharsten's line (BM_Draugr 20) sends Korst from his hut to Lake Fjalding, and from there wereskaalScript's Position puts him
// into the village when the second wolf falls (BM_SkaalAttack 30). The friends are in the Greathall then and see neither place,
// so the server refuses the clients' own move ("position claim from afar") and only the script's effect can carry it.
// s2062 on e3469d9b (24 December, 14:08) set BM_Draugr 100 by hook: he was still in his hut, and Position takes nobody out of
// a house. This plays the way in its order, short: the line, the lake, the fight, his words outside, one login in between.
// On e3469d9b (24 December, 14:26) he stood there for both, and after B's login for A only: B's page had the village without him.
// The seven werewolves of the siege, set to 25 by hook, were alive then and killed B again and again; now the siege is fought.
// READ: "VERDICT Korst". "outside after the login" is the control, red on e3469d9b. Is it red, four more say what brings him back
// for B: into his hut and out again, a second login beside him, out of the cell and back, a login in the Greathall and out into the village.
// SEAMS: BM_Draugr 10 and 85, BM_SkaalAttack 10 and 25 by quest:, the trips by PositionCell, the blows by hitn:.
import { mirror, relogFresh, toughen } from './_journey.mjs';
import { BOOT, acctName, factsOf, ownerToken } from './_phase.mjs';
import { solSkip, tablesEnv } from './_solsplay.mjs';
import { STORY_RULES, engineHas, playStory, spot } from './_story.mjs';
import { ANCHORS as BM1, STEPS as BM1_STEPS } from './s2062-story-bloodmoon-one-two-friends.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES;
export const serverEnv = () => ({ ...tablesEnv(), LOG_LEVEL: 'debug' }); // phase.capture and world.script_effect of kind "move" are logged at debug only
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

const TAG = 'kw', KORST = 'korst wind-eye', KORST_REF = 'c:11561:3', HALL = 'Skaal Village, The Greathall', HUT = "Skaal Village, Shaman's Hut", LAKE = '-20,23', VILLAGE = '-20,25', FAR = '-22,17';
const LAKE_AT = [-158513, 195175, 90], FAR_AT = [-174937, 144676, 1050], HALL_AT = [0, 150, -240], HUT_AT = [0, 60, -200], OUTSIDE_AT = [-159017, 212262, 2949];
export const ANCHORS = { ...Object.fromEntries([HALL.toLowerCase(), LAKE, VILLAGE, FAR].map((k) => [k, BM1[k]])), [HUT.toLowerCase()]: 'in_s_longhouse_small' };
const beat = (q, stage) => BM1_STEPS.find((s) => s.q === q && s.stage === stage);

/** What the server keeps of Korst for each friend, in whatever cell: the facts of the character's own. */
async function sayFacts(S, when) {
  try {
    S.token ??= await ownerToken(S.ctx);
    for (const k of ['a', 'b']) {
      const f = await factsOf(S.ctx, S.token, acctName(S.ctx, `${TAG}-${k}`)), own = (f?.cells ?? []).flatMap((c) => (c.facts ?? []).filter((x) => x.refKey === KORST_REF).map((x) => `${c.cellKey}: ${JSON.stringify(x.fact)}`));
      S.log(`   FACTS ${when}: ${k} ${f?.error ? `not read (${f.error})` : own.length ? own.join(' | ') : `none of ${KORST_REF} (${f?.cells?.length ?? '?'} cells with facts)`}`);
    }
  } catch (e) { S.log(`   FACTS ${when}: not read (${String(e?.message ?? e).split('\n')[0]})`); }
}
/** Each of `cs` sees Korst at `at` (300 units); the verdict says where each engine has him. True when all do. */
async function stands(S, cs, at, where, ms = 60_000) {
  const said = [];
  let good = true;
  for (const c of cs) {
    const t0 = Date.now(), p = await S.sees(c, KORST, ms).then(async () => (await mirror(c, 'actorProbe'))[KORST], () => null);
    const off = p ? Math.round(Math.hypot(p.x - at[0], p.y - at[1])) : null;
    if (off === null || off > 300) good = false;
    const has = p ? null : await engineHas(c, KORST).then((h) => (h ? `its engine has him at ${[h.x, h.y, h.z].map(Math.round).join(', ')}` : 'its engine has nobody of that name switched on in its nine cells'), () => 'its engine gave no answer');
    said.push(`${c.name} ${p ? `has him at ${[p.x, p.y, p.z].map(Math.round).join(', ')}, ${off} units from it, after ${((Date.now() - t0) / 1000).toFixed(1)} s` : `does not see him in ${ms / 1000} s: ${has}`}`);
  }
  S.log(`VERDICT Korst ${where} ${good ? 'PASS' : 'FAIL'}: ${said.join('; ')}`);
  await sayFacts(S, where);
  return good ? null : `Korst does not stand ${where}: ${said.join('; ')}`;
}
const must = async (S, cs, at, where) => { const bad = await stands(S, cs, at, where); if (bad) throw new Error(bad); };

/** B logs out and in where they stand. The record puts the health back to a newcomer's, so it is raised again, in the background. */
async function login(S) {
  S.b = await relogFresh(S.ctx, S.b, `${TAG}-b`, { ...BOOT, startCell: HALL });
  toughen(S.ctx, S.b, 4).catch(() => {}); // a later login ends it
}
/** The control, and what brings him back when it is red. Each way is judged, whatever the one before it said. */
async function afterLogin(S) {
  await sayFacts(S, 'before B logs out');
  await login(S);
  await S.bothTo(VILLAGE, OUTSIDE_AT, S.b, 'beside Korst again');
  const bad = await stands(S, S.both, OUTSIDE_AT, 'outside after the login');
  if (!bad) { S.log('   he stands there after the login: no way out is needed'); return; }
  S.find(bad);
  const back = () => S.move(S.b, VILLAGE, spot(OUTSIDE_AT, 0), 'back into the village');
  for (const [where, way] of [
    ['for B who went into his hut and came out', async () => { await S.move(S.b, HUT, spot(HUT_AT, 0), 'into his hut'); await S.ctx.sleep(5_000); await back(); }],
    ['for B after a second login beside him', () => login(S)],
    ['for B who left the cell and came back', async () => { await S.move(S.b, FAR, spot(FAR_AT, 0), 'eight cells away'); await S.ctx.sleep(8_000); await back(); }],
    ['for B after a login in the Greathall and the way out', async () => { await S.move(S.b, HALL, spot(HALL_AT, 0), 'into the Greathall'); await login(S); await back(); }],
  ]) {
    try {
      // A way counts only from a page without him: one that has him logs in once more first (the second login is that login itself).
      let first = 'missing before';
      if (await S.sees(S.b, KORST, 3_000).then(() => true, () => false)) {
        first = 'there before that login';
        if (!where.includes('second login')) {
          await login(S);
          first = await S.sees(S.b, KORST, 20_000).then(() => 'THERE after one more login, so this way is not judged', () => 'missing again after one more login');
        }
      }
      S.log(`   ${where}: he was ${first}`);
      if (first.startsWith('THERE')) continue;
      await way();
      await stands(S, [S.b], OUTSIDE_AT, where, 30_000);
    } catch (e) { S.find(`${where}: not judged: ${String(e?.message ?? e).split('\n')[0]}`); }
  }
}

export const STEPS = [
  { set: [['bm_draugr', 10]], why: 'the Test of Wisdom (s722) and what Tharsten says first' },
  beat('bm_draugr', 20),
  { by: 'b', friend: 'free', name: 'Korst at the lake', cell: LAKE, at: LAKE_AT, run: (S) => must(S, S.both, LAKE_AT, 'at the lake') },
  { set: [['bm_draugr', 85]], why: 'Aesliip under Lake Fjalding' },
  beat('bm_draugr', 100),
  { set: [['bm_skaalattack', 10]], why: 'the alarm (s2062)' },
  beat('bm_skaalattack', 20),
  { set: [['bm_skaalattack', 25]], why: 'Engar (s2062)' },
  beat('bm_skaalattack', 30),
  { by: 'b', friend: 'free', name: 'Korst outside', cell: VILLAGE, at: OUTSIDE_AT, run: (S) => must(S, S.both, OUTSIDE_AT, 'outside in the village') },
  beat('bm_skaalattack', 50),
  { by: 'b', friend: 'free', name: 'B logs out and in', run: afterLogin },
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
