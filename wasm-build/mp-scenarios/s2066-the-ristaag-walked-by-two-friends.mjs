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
// SEAMS: BM_Ceremony1 100, noon on both clocks (rolfScript ends the hunt in the daylight after a night), the ways between cells
// and to the two bodies. The place behind Rolf is snapped to, on ground he has walked himself.
import { LONG, mirror } from './_journey.mjs';
import { closeAll } from './_dialogue.mjs';
import { SCRIPT_CLASSES_RULES } from './_phase.mjs';
import { solSkip } from './_solsplay.mjs';
import { STORY_RULES, playStory, storyEnv } from './_story.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES + SCRIPT_CLASSES_RULES;
export const serverEnv = storyEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

const HUT = "Skaal Village, Shaman's Hut", WOODS = '-22,23', DEN = '-21,23', ROLF = 'rolf long-tooth', WOLF = 'werewolf_bearhunt', BEAR = 'bm_bear_spr_unique', HEART = 'bm_bearheart_unique', Q = 'bm_bearhunt1';
const korst = { npc: 'korst wind-eye', cell: HUT, at: [0, -80, -216] }, rolf = { npc: ROLF, cell: WOODS, at: [-172348, 196352, 938] }; // he stands at -172076, 196573, 44 and 35 units from two edges: the friends south-west of him, on a knot of the path grid, so that they are in his cell

export const ANCHORS = { [WOODS]: 'terrain_rock_bm_23', [DEN]: 'terrain_rock_bm_05' };

const shut = (S) => Promise.all(S.both.map((c) => closeAll(c).catch(() => {})));
/** Both behind Rolf until he halts and speaks: his own line writes `stage`. */
const leg = (stage) => async (S, c) => { await S.trail([c, S.other(c)], ROLF, () => S.at(c, Q, stage, 500), { beside: ['sattir the bold', 'grerid axe-wife'] }); await shut(S); };
/** Both beside the body (their scripts look for it only when they are away from Rolf). */
const body = (rec, at) => async (S) => {
  await S.stand(S.both, at);
  if ((await mirror(S.a, 'actorProbe'))[rec]?.dead !== true) S.find(`${rec} does not lie dead where the hunters were sent`);
};
const back = (at) => async (S) => { await S.stand(S.both, at); await shut(S); };

async function wolves(S, c) {
  await S.trail([c, S.other(c)], ROLF, async () => { const w = (await mirror(c, 'actorProbe'))[WOLF]; return (w && w.dead !== true) || S.at(c, Q, 70, 300); }, { ms: 420_000 });
  await S.fell(c, [WOLF], { dmg: 900, budgetMs: 240_000, done: () => S.at(c, Q, 70, 300) });
}

/** Seen on the replay of 65b8c54f: from the next cell, 60 units away, neither Rolf nor Sattir (both of -22,23) was on the page, Grerid (-21,23) was. A log line, no finding. */
const fromNextDoor = async (S) => {
  await S.ctx.sleep(20_000);
  for (const c of S.both) {
    const on = await mirror(c, 'actorProbe'), off = await mirror(c, 'actorProbeOff'), me = await mirror(c, 'pose');
    S.log(`   NEXT DOOR ${c.name} in "${await S.cell(c)}" at ${Math.round(me?.x)},${Math.round(me?.y)}: ${[ROLF, 'sattir the bold', 'grerid axe-wife'].map((r) => `${r} ${on[r] ? `seen at ${Math.round(on[r].x)},${Math.round(on[r].y)}` : off[r] ? 'hidden' : 'on neither list'}`).join('; ')}`);
  }
};

export const STEPS = [
  { set: [['bm_ceremony1', 100]], why: 'the totem brought back (s2062)' },
  { by: 'b', friend: 'first', q: Q, stage: 15, ...korst, talk: [['ristaag', '7585277012213828179']], also: async (S) => { await Promise.all(S.both.map((c) => S.restTo(c, 12))); } },
  { by: 'a', friend: 'free', name: 'who is seen from the next cell', cell: DEN, at: [-171836, 196352, 944], run: fromNextDoor },
  { by: 'a', q: Q, stage: 20, ...rolf, talk: [['ristaag', '26117263882304727628']] },
  { by: 'b', q: Q, stage: 25, ...rolf, talk: [['ensure our success', '33121380253777860']] },
  { by: 'a', q: Q, stage: 30, name: 'the first way, to the first scream', ms: LONG, run: leg(30) },
  { by: 'b', q: Q, stage: 40, name: 'Sattir', ms: LONG, dead: ['sattir the bold'], run: body('sattir the bold', { x: -173845, y: 194816, z: 640 }) },
  { by: 'a', friend: 'free', name: 'back to Rolf', run: back({ x: -172032, y: 194860, z: 790 }) },
  { by: 'a', q: Q, stage: 45, npc: ROLF, talk: [['greets', '4845265142190616165']] },
  { by: 'b', q: Q, stage: 50, name: 'the second way, to the second scream', ms: LONG, run: leg(50) },
  { by: 'a', q: Q, stage: 55, name: 'Grerid', ms: LONG, dead: ['grerid axe-wife'], run: body('grerid axe-wife', { x: -169816, y: 193590, z: 150 }) },
  { by: 'b', friend: 'free', name: 'back to Rolf again', run: back({ x: -172032, y: 193560, z: 490 }) },
  { by: 'b', q: Q, stage: 60, npc: ROLF, talk: [['greets', '2481581481971429807']] },
  { by: 'a', q: Q, stage: 70, name: 'the werewolves', ms: LONG, dead: [WOLF], run: wolves },
  { by: 'b', q: Q, stage: 75, name: 'the Spirit Bear', cell: DEN, at: [-171540, 189016, 950], ms: LONG, dead: [BEAR], gets: [HEART], 
    run: async (S, c) => { await S.stand([c, S.other(c)], { x: -171540, y: 189016, z: 950 }); await S.kill(c, BEAR, { dmg: 900, item: HEART }); } },
  { by: 'b', q: Q, stage: 80, name: 'the heart in the pack', ms: LONG },
  { by: 'b', q: Q, stage: 100, ...korst, talk: [['ristaag', '402925034215549759']], takes: [HEART] },
];

export const SPEC = {
  tag: 'str', start: HUT, peer: WOODS, anchors: ANCHORS, steps: STEPS, tough: 8, skip: solSkip(WOODS), quests: [Q], globals: ['wereBdead', 'trackerpause'],
  spells: { both: ['bm_summonbear'] },
  stranger: { cell: WOODS, hidden: [ROLF, 'sattir the bold', 'grerid axe-wife', WOLF] },
  what: 's2066 the Ristaag walked by two friends',
  pass: "both friends went the whole way behind Rolf, found Sattir and Grerid, one felled the werewolves and the other the Spirit Bear, and Korst thanked both; both keep it after a relog, and a stranger in the woods sees no hunt",
};

export default (ctx) => playStory(ctx, SPEC);
