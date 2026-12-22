// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2065 (OT3-1063): THE ORE THIEF OF RAVEN ROCK WALKS, FOR TWO FRIENDS ON OPPOSITE SIDES (OT3-2531).
//
// A is Falco's (CO_6), B is Carnius's (CO_6a). A stays behind Uryn Maren until he stands at the ore he hides and is caught
// (50), tells Falco and Carnius (80). Then B buys the watchman off with Uryn's bottle, Uryn goes to the ore and back and
// speaks to B (50), and Carnius pays (60). Only these two endings set ColonyState 9: without the walk no later errand
// of the colony opens, for either side. s1417 sets both 50s by hook; no other scenario plays the walk.
//
// [sharing] scriptClasses is on: with it off colonyUryn's AiTravel is dropped and he never moves (finding 184).
// SEAMS: the sides (gvar:), the errands before the walk (CO_3 10, CO_5 70, CO_6 40, CO_6a 30), the ways between cells. The
// place behind him is snapped to, on ground he has walked himself.
import { LONG, STEP, hasExpr } from './_journey.mjs';
import { closeAll } from './_dialogue.mjs';
import { SCRIPT_CLASSES_RULES } from './_phase.mjs';
import { solSkip } from './_solsplay.mjs';
import { STORY_RULES, playStory, storyEnv } from './_story.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES + SCRIPT_CLASSES_RULES;
export const serverEnv = storyEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;

const MINE = 'Raven Rock, Mine', SHRINE = 'Fort Frostmoth, Imperial Cult Shrine', URYN = 'uryn maren', ALDAM = 'aldam berendus', BOTTLE = 'potion_cyro_whiskey_01';
const falco = { npc: 'falco galenus', cell: '-25,19', at: [-197322, 160351, 869] }, carnius = { npc: 'carnius magius', cell: SHRINE, at: [3504, 4653, 16407] };

export const ANCHORS = { 'raven rock, mine': 'in_bm_tomb_3way_01' };

/** Behind him to the end of his way: the script asks for the player within 512 of him there. */
const follow = (q) => async (S, c) => {
  await S.sees(c, URYN);
  await S.guarded('the walk through the mine', () => S.trail(c, URYN, () => S.at(c, q, 50, 500), { gap: 200, ms: 480_000 }));
  await closeAll(c).catch(() => {});
};
const colony = async (S, c) => { if (!(await c.waitFor(hasExpr('globalVars', 'ColonyState', 9), STEP, 'x').then(() => true, () => false))) S.find(`${c.name}'s colony does not go on: ColonyState is not 9`); };

export const STEPS = [
  { set: [['co_3', 10], ['co_5', 70]], why: 'the errands before (s1141, the quest matrix)' },
  { by: 'a', friend: 'free', q: 'co_6', stage: 50, name: "Uryn's way to the ore, A behind him", cell: MINE, at: [2456, 846, 12869], ms: LONG,
    pre: [{ gvar: ['ColonySide', 1], why: 'A chose Falco (s1141)' }, { quest: ['co_6', 40], why: "Falco's word and the ore in Uryn's chest" }], run: follow('co_6') },
  { by: 'a', friend: 'free', q: 'co_6', stage: 60, npc: URYN, talk: [['explanation', '822111198127059714']] },
  { by: 'a', friend: 'free', q: 'co_6', stage: 65, ...falco, talk: [['uryn maren', '295153071310868423']] },
  { by: 'a', friend: 'free', q: 'co_6', stage: 70, ...carnius, talk: [['explanation', '1528423784974317322']] },
  { by: 'a', friend: 'free', q: 'co_6', stage: 80, ...falco, talk: [['uryn maren', '7463639462227674']], gets: ['gold_001'], also: colony },
  { by: 'b', friend: 'free', q: 'co_6a', stage: 40, npc: URYN, cell: MINE, at: [2438, 849, 12873], gets: [BOTTLE],
    pre: [{ gvar: ['ColonySide', 2], why: 'B chose Carnius (s1141)' }, { quest: ['co_6a', 30], why: "Carnius's word and the five lumps of ebony" }], talk: [['distract the guard', '1551510542703230506']] },
  { by: 'b', friend: 'free', name: 'the watchman takes the bottle', npc: ALDAM, talk: [['boring', '13262352819572651'], [1, '1312622174627579'], [3, '47868462177818176']] },
  { by: 'b', friend: 'free', q: 'co_6a', stage: 50, name: "Uryn's way to the ore and back, B behind him", ms: LONG, run: follow('co_6a') },
  { by: 'b', friend: 'free', q: 'co_6a', stage: 60, ...carnius, talk: [['uryn maren', '14469177891765617505']], gets: ['gold_001'], also: colony },
];

export const SPEC = {
  tag: 'stu', start: SHRINE, peer: MINE, anchors: ANCHORS, steps: STEPS, tough: 3, skip: solSkip('-25,19'), quests: ['co_6', 'co_6a'], globals: ['ColonySide', 'ColonyState'],
  stranger: { cell: MINE, hidden: [URYN, ALDAM] },
  what: 's2065 Uryn Maren walks for both sides of Raven Rock',
  pass: "Uryn went to his ore with Falco's man behind him and was caught, and went there and back for Carnius's man; each friend was paid by their own side, the colony goes on for both, both keep it after a relog, and a stranger meets neither of the two",
};

export default (ctx) => playStory(ctx, SPEC);
