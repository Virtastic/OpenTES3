// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2239 (OT3-1063): THE FRIEND KILLED GOTHREN, I ONLY STOOD THERE: IS THE TELVANNI VOTE STILL TO BE HAD?
//
// s2058 on 109ab210 (24 December, 12:57): one friend killed Gothren, the other struck no blow and was spared his death (finding
// 1180: he still has lines for them). CountTelvanniHortator counts that death and nothing else of Gothren's, so the other stood
// at five votes of six before Aryon. Party credit cannot help: it never begins a quest for a friend, and b7_telvannihort begins
// and ends in Aryon's one line. This plays the only way left after the fight: B goes back alone, still in the party, while A
// stays in Tel Vos; Gothren stands for B again (phase.respawned); B kills him; Aryon counts six and gives the robe.
// READ: "VERDICT Gothren".
// S2239_WITH=1: B goes back WITH A beside them, and A, who killed him, leads the party. B then sees A's world, where Gothren is dead for good. Whether he
// stands for B there or his death now counts for B, only Aryon's count says it: "VERDICT Gothren with the killer". Red on 109ab210 by reading.
// A build where the friend's kill counts for whoever stood by (OT3-3460) gives six at the first visit: PASS, and nobody goes back.
// SEAMS: the four other votes and the Incarnate by quest:, the trips by PositionCell, the blows by hitn:.
import { hasExpr, mirror, pick } from './_journey.mjs';
import { closeWindows } from './_dayone.mjs';
import { greet } from './_mq.mjs';
import { STORY_RULES, playStory, spot, storyEnv } from './_story.mjs';
import { ANCHORS as ACT3, STEPS as ACT3_STEPS } from './s2058-story-act-3-two-friends.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES;
export const serverEnv = storyEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

const URSHILAKU = "Urshilaku Camp, Ashkhan's Yurt", TOWER = 'Tel Aruhn, Upper Tower', TOWER_AT = [388, -434, 64];
const ARYON = 'aryon', ARYON_ROOM = "Tel Vos, Aryon's Chambers", ARYON_AT = [3906, 2935, 15752];
export const ANCHORS = Object.fromEntries(["urshilaku camp, ashkhan's yurt", 'tel aruhn, upper tower', "tel vos, aryon's chambers"].map((k) => [k, ACT3[k]]));

const WITH = process.env.S2239_WITH === '1';
const votes = async (c) => Number(pick(await mirror(c, 'globalVars'), 'hortatorvotes') ?? 0);
/** Aryon's greeting starts the count; how many votes `c` has after it. */
async function counted(S, c, ms) {
  await S.sees(c, ARYON);
  await greet(S.ctx, c, ARYON, ['236115187162469914'], { side: S.key(c) === 'a' ? 0 : Math.PI });
  await c.waitFor(hasExpr('globalVars', 'hortatorvotes', 6), ms, 'x').catch(() => {});
  return votes(c);
}

export const STEPS = [
  { set: [['a2_6_incarnate', 50], ...['b7_aryonhort', 'b7_drathahort', 'b7_nelothhort', 'b7_theranahort'].map((q) => [q, 50])], why: 'the ring is s2057, four votes: the matrix' },
  ACT3_STEPS.find((s) => s.name === 'Gothren'), // killed by A, B beside, as in s2058
  { by: 'b', friend: 'free', name: 'Gothren, who fell to the friend, a second time', cell: ARYON_ROOM, at: ARYON_AT, dead: ['gothren'],
    run: async (S, c) => {
      const before = await counted(S, c, 15_000);
      await closeWindows(S.ctx, c).catch(() => {});
      if (before >= 6) { S.log(`VERDICT Gothren${WITH ? ' with the killer' : ''} PASS: ${before} votes at the first visit, the friend's kill counts for ${c.name} (finding 1180's rule does not spare them); nobody has to go back`); return; }
      S.log(`   ${c.name} counts ${before} votes: Gothren's death is not theirs`);
      const t0 = Date.now(), secs = () => ((Date.now() - t0) / 1000).toFixed(0);
      if (WITH) await S.bothTo(TOWER, TOWER_AT, c, 'the way back to Gothren, both');
      else await S.move(c, TOWER, spot(TOWER_AT, 0), 'the way back to Gothren, alone');
      // Alone: at once when they have left the tower, else two game hours, which are four minutes. With the killer he may never stand: his death may count instead.
      const stands = await S.sees(c, 'gothren', WITH ? 60_000 : 330_000).then(() => true, (e) => { if (WITH) return false; throw e; });
      S.log(`   ${stands ? `Gothren stands for ${c.name} again` : `no Gothren for ${c.name}`} ${secs()} s after they set out${WITH ? ', the killer beside them' : ''}`);
      if (stands) await S.kill(c, 'gothren');
      if (WITH) await S.bothTo(ARYON_ROOM, ARYON_AT, c, 'back to Aryon, both');
      else await S.move(c, ARYON_ROOM, spot(ARYON_AT, 0), 'back to Aryon');
      const after = await counted(S, c, 40_000);
      await closeWindows(S.ctx, c).catch(() => {});
      S.log(`VERDICT Gothren${WITH ? ' with the killer' : ''} ${after >= 6 ? 'PASS' : 'FAIL'}: ${before} votes after the friend's kill, ${after} after ${stands ? `${c.name}'s own` : 'going back, where he did not stand'}`);
      if (after < 6) throw new Error(`${c.name} ${stands ? 'killed Gothren too' : 'went back and found no Gothren'} and still counts ${after} votes of six: the Telvanni vote is closed to them`);
    } },
  { ...ACT3_STEPS.find((s) => s.q === 'b7_telvannihort') }, // Aryon names both, B first
];

export const SPEC = {
  tag: 'gk', start: URSHILAKU, peer: URSHILAKU, anchors: ANCHORS, tough: 8, steps: STEPS,
  quests: ['a2_6_incarnate', 'b7_telvannihort'], globals: ['hortatorvotes'], items: { both: ['hortatorrobe'] },
  stranger: { cell: TOWER, stands: ['gothren'] },
  what: 's2239 Gothren killed by the friend first',
  pass: 'whoever only stood by when a friend killed Gothren finds him standing again, kills him, and Aryon counts six votes and gives the robe',
};

export default (ctx) => playStory(ctx, SPEC);
