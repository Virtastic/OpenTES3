// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2066 (OT3-1063): THE RISTAAG, THE WHOLE WAY WITH ROLF LONG-TOOTH, BY TWO FRIENDS IN A PARTY (OT3-2531).
//
// Both go behind the three hunters: Sattir is found dead (30, 40, 45), Grerid is found dead (50, 55, 60), the
// werewolves come and fall (70), then the Spirit Bear (75, 80) and Korst's thanks (100). trackerScript runs for each friend, and each
// one's copy halts all three hunters while its player is more than 500 units from Rolf, so both must keep up: they do.
// s2062 and s1462 set 55 by hook; no other scenario plays the way.
//
// [sharing] scriptClasses is on: with it off the hunters walk too, but Rolf does not follow at 70, and two strangers pull at
// one Rolf (docs/quest-audit/script-orders.md).
// At the end the server's log is asked whether an order was lost because the copy it waited for got another name (VERDICT 2521, OT3-3440, _waitingorders.mjs): on 24 December Grerid and Sattir were
// not told to walk with Rolf, twice, and the story went on all the same. A lost one is a finding where the mend is in the tree (those two logs are the control, red); NOT JUDGED is none.
// SEAMS: BM_Ceremony1 100, half past nine in the evening on both clocks (he talks at night only, and rolfScript ends the hunt in the daylight after it), the ways between cells
// and to the two bodies. The place behind Rolf is snapped to, on ground he has walked himself.
import { LONG, mirror } from './_journey.mjs';
import { closeAll } from './_dialogue.mjs';
import { SCRIPT_CLASSES_RULES } from './_phase.mjs';
import { solSkip } from './_solsplay.mjs';
import { STORY_RULES, playStory, storyEnv } from './_story.mjs';
import { ordersKept } from './_waitingorders.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES + SCRIPT_CLASSES_RULES;
export const serverEnv = storyEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

const HUT = "Skaal Village, Shaman's Hut", WOODS = '-22,23', DEN = '-21,23', ROLF = 'rolf long-tooth', WOLF = 'werewolf_bearhunt', BEAR = 'bm_bear_spr_unique', HEART = 'bm_bearheart_unique', Q = 'bm_bearhunt1';
const korst = { npc: 'korst wind-eye', cell: HUT, at: [0, -80, -216] }, rolf = { npc: ROLF, cell: WOODS, at: [-172348, 196352, 938] }; // he stands at -172076, 196573, 44 and 35 units from two edges: the friends south-west of him, on a knot of the path grid, so that they are in his cell

// He walks along the edge between -22,23 and -21,23 and stops east of it (45), then west of it (60): the ways back lie on his side, or the page has nobody to talk to.
export const ANCHORS = { [WOODS]: 'terrain_rock_bm_23', [DEN]: 'terrain_rock_bm_05' };

const shut = (S) => Promise.all(S.both.map((c) => closeAll(c).catch(() => {})));
/** Both behind Rolf until he halts and speaks: his own line writes `stage`; `stop` is where trackerScript sends him, and he must have walked there. */
const leg = (stage, stop, from = null) => async (S, c) => {
  const { at } = await S.trail([c, S.other(c)], ROLF, () => S.at(c, Q, stage, 500), { beside: ['sattir the bold', 'grerid axe-wife'], from });
  const off = at ? Math.round(Math.hypot(at.x - stop[0], at.y - stop[1])) : null;
  S.ctx.log(`   ${ROLF} spoke at ${at ? [at.x, at.y, at.z].map(Math.round) : '(not seen)'}, ${off} units from the stop of this way`);
  if (!(off <= 400)) S.find(`${stage}: ${ROLF} spoke ${off} units from the stop he was sent to: he did not walk this way`);
  await shut(S);
};
/** trackerScript writes the stage within 200 units of the body: whoever goes where the hunter was sent must find it from there. (A walk may end some 134 short,
 *  aitravel.cpp, endTolerance, and the fall carries the body on: 146 and 166 on 36aaf16f6, 105 and 29 on 65b8c54f.) */
export const REACH = 200;
/** trackerScript's own goals (AiTravel): Rolf's two stops, and where the others go to be found. */
export const STOPS = { first: [-172008, 195049], second: [-172090, 193469], sattir: [-173941, 194911], grerid: [-169822, 193691] };
/** Both beside the body: the script looks for it only when they are away from Rolf, and within 200 units of it, wherever it lies. `at`: where the friends
 *  begin to look; `goal`: where trackerScript sends the hunter, and he must have got there. */
const body = (rec, at, goal) => async (S) => {
  await S.stand(S.both, at);
  await S.ctx.sleep(2_500); // the page's list of actors is a second old
  const r = Object.assign({}, ...(await Promise.all(S.both.map((c) => mirror(c, 'actorProbe')))))[rec] ?? null, off = r && Math.round(Math.hypot(r.x - goal[0], r.y - goal[1]));
  S.ctx.log(`   ${rec}: ${r ? `${r.dead ? 'dead' : 'ALIVE'} at ${[r.x, r.y, r.z].map(Math.round)}, ${off} units from where his or her script sends them` : 'in nobody\'s cell'}`);
  if (r?.dead !== true) S.find(`${rec} does not lie dead where the hunters were sent`);
  else {
    if (off > REACH) S.find(`${rec} lies ${off} units from the goal of the walk: a player who goes there does not find the body from the goal (${REACH})`);
    await S.stand(S.both, r);
  }
};
const back = (at) => async (S) => { await S.stand(S.both, at); await shut(S); };

async function wolves(S, c) {
  await S.trail([c, S.other(c)], ROLF, async () => { const seen = (await Promise.all(S.both.map((x) => mirror(x, 'actorProbe')))).some((p) => p[WOLF] && p[WOLF].dead !== true); return seen || S.at(c, Q, 70, 300); }, { ms: 420_000, from: { x: STOPS.second[0], y: STOPS.second[1], z: 442 } });
  await S.fell(c, [WOLF], { dmg: 900, budgetMs: 240_000, done: () => S.at(c, Q, 70, 300) });
}

export const STEPS = [
  { set: [['bm_ceremony1', 100]], why: 'the totem brought back (s2062)' },
  { by: 'b', friend: 'first', q: Q, stage: 15, ...korst, talk: [['ristaag', '7585277012213828179']],
    // At noon he greets with a goodbye and nobody gets a word in (rolftime 0); in the first daylight after the night rolfScript ends the hunt (105).
    also: async (S) => { await Promise.all(S.both.map((c) => S.restTo(c, 21.5))); } },
  // One conversation: from 20 on his greeting is a goodbye again.
  { by: 'a', q: Q, stage: 25, ...rolf, talk: [['ristaag', '26117263882304727628'], ['ensure our success', '33121380253777860']] },
  { by: 'a', q: Q, stage: 30, name: 'the first way, to the first scream', ms: LONG, run: leg(30, STOPS.first) },
  { by: 'b', q: Q, stage: 40, name: 'Sattir', ms: LONG, dead: ['sattir the bold'], run: body('sattir the bold', { x: -173845, y: 194816, z: 640 }, STOPS.sattir) },
  { by: 'a', friend: 'free', name: 'back to Rolf', run: back({ x: -171960, y: 194860, z: 790 }) },
  { by: 'a', q: Q, stage: 45, npc: ROLF, talk: [['greets', '4845265142190616165']] },
  { by: 'b', q: Q, stage: 50, name: 'the second way, to the second scream', ms: LONG, run: leg(50, STOPS.second, { x: STOPS.first[0], y: STOPS.first[1], z: 802 }) },
  { by: 'a', q: Q, stage: 55, name: 'Grerid', ms: LONG, dead: ['grerid axe-wife'], run: body('grerid axe-wife', { x: -169816, y: 193590, z: 150 }, STOPS.grerid) },
  { by: 'b', friend: 'free', name: 'back to Rolf again', run: back({ x: -172200, y: 193600, z: 490 }) },
  { by: 'b', q: Q, stage: 60, npc: ROLF, talk: [['greets', '2481581481971429807']] },
  { by: 'a', q: Q, stage: 70, name: 'the werewolves', ms: LONG, dead: [WOLF], run: wolves },
  { by: 'b', q: Q, stage: 75, name: 'the Spirit Bear', cell: DEN, at: [-171540, 189016, 950], ms: LONG, dead: [BEAR], gets: [HEART],
    run: async (S, c) => { await S.stand([c, S.other(c)], { x: -171540, y: 189016, z: 950 }); await S.kill(c, BEAR, { dmg: 900, item: HEART }); } },
  { by: 'b', q: Q, stage: 80, name: 'the heart in the pack', ms: LONG },
  { by: 'b', q: Q, stage: 100, ...korst, talk: [['ristaag', '402925034215549759']], takes: [HEART] },
];

/** S2066_SHORT=1: the same way from the start to stage 50 and no further, to play the moment between 45 and 50 often (OT3-3047). Nothing before it is left
 *  out: the first walk and the halt after it are what the friends' pages remember when the second walk is ordered. Its PASS says nothing of the hunt. */
const SHORT = process.env.S2066_SHORT === '1';

export const SPEC = {
  short: SHORT, tag: 'str', start: HUT, peer: WOODS, anchors: ANCHORS, steps: SHORT ? STEPS.slice(0, STEPS.findIndex((s) => s.stage === 50) + 1) : STEPS, tough: 8, skip: solSkip(WOODS), quests: [Q], globals: ['wereBdead', 'trackerpause'],
  spells: { both: ['bm_summonbear'] },
  stranger: { cell: WOODS, hidden: [ROLF, 'sattir the bold', 'grerid axe-wife', WOLF] },
  finale: (S) => { const lost = ordersKept(S.ctx); if (lost) S.find(`finding 2521: ${lost}`); },
  what: 's2066 the Ristaag walked by two friends',
  pass: "both friends went the whole way behind Rolf, found Sattir and Grerid, one felled the werewolves and the other the Spirit Bear, and Korst thanked both; both keep it after a relog, and a stranger in the woods sees no hunt",
};

export default (ctx) => playStory(ctx, SPEC);
