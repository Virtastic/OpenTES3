// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2067 (OT3-1063): TAREN ANDOREN'S WALK THROUGH GODSREACH, WATCHED BY TWO FRIENDS IN A PARTY (OT3-2531).
//
// Deldrise asks each of them (MS_Adulterer 10). They see him from afar (20) and stay behind him to his meeting with Velyna Seran
// (30); five seconds within 500 units of either friend and he turns round (110). One reports (150), the
// other is credited (never with gold: the 250 septims are the speaker's). s661 looks at his enabling only and s1453 at the talk; no other scenario plays the walk.
//
// [sharing] scriptClasses is on: with it off tarenScript's AiTravel is dropped and 30 never comes (finding 184).
// SEAMS: the ways between cells. The place behind him is snapped to, on ground he has walked himself.
import { LONG } from './_journey.mjs';
import { SCRIPT_CLASSES_RULES } from './_phase.mjs';
import { STORY_RULES, playStory, storyEnv } from './_story.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES + SCRIPT_CLASSES_RULES;
export const serverEnv = storyEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;

const MANOR = 'Mournhold, Andoren Manor', STREET = 'Mournhold, Godsreach', TAREN = 'taren andoren', Q = 'ms_adulterer';
const deldrise = { npc: 'deldrise andoren', cell: MANOR, at: [-44, 387, -97] };

export const ANCHORS = { 'mournhold, andoren manor': 'active_de_r_bed_06', 'mournhold, godsreach': 'furn_planter_01' };

export const STEPS = [
  { by: 'a', friend: 'first', q: Q, stage: 10, ...deldrise, talk: [['see my husband', '196521057230520643'], [1, '1788920755303231903']] },
  // He stands at -45,-1195: farther than 500 from both, nearer than 1024.
  { by: 'a', q: Q, stage: 20, name: 'he is seen, from afar', cell: STREET, at: [-60, -512, 80], ms: LONG },
  { by: 'b', q: Q, stage: 30, name: 'behind him to the meeting', ms: LONG,
    run: (S, c) => S.trail([c, S.other(c)], TAREN, async () => {
      if (await S.at(c, Q, 110, 300)) throw new Error(`${TAREN} noticed them (${Q} 110)`);
      return S.at(c, Q, 30, 300);
    }, { gap: 640, far: 900, ms: 420_000 }) },
  { by: 'a', q: Q, stage: 150, ...deldrise, talk: [['see my husband', '991919139729526371']], gets: ['gold_001'] },
];

export const SPEC = {
  tag: 'stt', start: MANOR, peer: STREET, anchors: ANCHORS, steps: STEPS, tough: 1, quests: [Q],
  stranger: { cell: STREET, stands: ['velyna seran'], hidden: [TAREN] },
  what: "s2067 Taren Andoren's walk watched by two friends",
  pass: 'he walked to his meeting with both friends behind him and noticed neither, one of them told his wife and was paid, the other was credited; both keep it after a relog, and a stranger does not meet him in the street',
};

export default (ctx) => playStory(ctx, SPEC);
