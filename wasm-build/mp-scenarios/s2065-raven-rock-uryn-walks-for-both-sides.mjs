// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2065 (OT3-1063): THE ORE THIEF OF RAVEN ROCK WALKS, FOR TWO FRIENDS ON OPPOSITE SIDES (OT3-2531).
//
// A is Falco's (CO_6), B is Carnius's (CO_6a). A stays behind Uryn Maren until he stands at the ore he hides and is caught
// (50), tells Falco and Carnius (80). Then B buys the watchman off with Uryn's bottle, Uryn goes to the ore and back and
// speaks to B (50), and Carnius pays (60). Only these two endings set ColonyState 9: without the walk no later errand
// of the colony opens, for either side. s1417 sets both 50s by hook; no other scenario plays the walk.
//
// VERDICT 1475: he walks it. On 60271e3a each leg counted as done before he was there, and he spoke to B after 15 s, somewhere on
// the way; that passed here. Judged by where he was seen and by the length of the way (walkWrong), for B; A's half is 1474's, and
// is taken in when he walks it.
//
// A STAYS OUTSIDE THE MINE WHILE B WALKS. A leads the party, and a party that stands together sees its leader's world (finding 2270); in
// A's, Uryn is gone from CO_6 70 on. On 65b8c54f (24 December, 06:21) A came in, B's copy of him was taken down, and he stood for 480 s.
// S2065_LEADER=1 plays that by itself, short: B's walk alone; A comes in while he walks, and leaves again: does he go on for B, and after how
// long? It is a look (LOOK 2270), no verdict, and turns nothing red.
//
// [sharing] scriptClasses is on: his walks arrive with it off too (docs/quest-audit/script-orders.md).
// SEAMS: the sides (gvar:), the errands before the walk (CO_3 10, CO_5 70, CO_6 40, CO_6a 30), the ways between cells. The
// place behind him is snapped to, on ground he has walked himself.
import { LONG, STEP, hasExpr, mirror } from './_journey.mjs';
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

/** Where the script (ColonyUryn) sends him, as far as he has to be seen there: to the ore, and for Carnius's man on to the end. */
export const WAY = { co_6: [[6003.94, 3417.528]], co_6a: [[6003.94, 3417.528], [5180.572, 4727.381]] };
/** Nobody in the game walks faster than this at Speed 100 (fMaxWalkSpeed); he sneaks for half of it, slower still. */
export const FASTEST = 200;
/** What is wrong with a walk of which `path` was seen and which took `secs`; '' = nothing. The least he can need is the straight
 *  line from where he was first seen over WAY, at FASTEST. */
export function walkWrong(q, path, secs) {
  if (!path.length) return 'he was not seen at all';
  const d = (p, [x, y]) => Math.hypot(p.x - x, p.y - y), last = path.at(-1);
  for (const [x, y] of WAY[q]) {
    const near = Math.min(...path.map((p) => d(p, [x, y])));
    if (near > 300) return `he never came to ${Math.round(x)},${Math.round(y)}: ${Math.round(near)} units away at the nearest, and he spoke at ${Math.round(last.x)},${Math.round(last.y)} after ${Math.round(secs)} s`;
  }
  const units = WAY[q].reduce((n, to, i) => n + d(i ? { x: WAY[q][i - 1][0], y: WAY[q][i - 1][1] } : path[0], to), 0) - 300, least = units / FASTEST;
  return secs < least ? `he was there after ${Math.round(secs)} s; ${Math.round(units)} units take ${Math.round(least)} s at the least` : '';
}

/** Behind him to the end of his way: the script asks for the player within 512 of him there. */
const follow = (q) => async (S, c) => {
  let bad = null;
  try {
    await S.sees(c, URYN);
    const { path, secs } = await S.guarded('the walk through the mine', () => S.trail(c, URYN, () => S.at(c, q, 50, 500), { gap: 200, ms: 480_000 }));
    bad = walkWrong(q, path, secs);
    S.log(`   ${q}: seen at ${path.length} places over ${Math.round(secs)} s, first ${Math.round(path[0]?.x)},${Math.round(path[0]?.y)}, last ${Math.round(path.at(-1)?.x)},${Math.round(path.at(-1)?.y)}`);
    if (bad) S.find(`1475: ${c.name}'s Uryn did not walk his way (${q}): ${bad}`);
  } finally {
    if (q === 'co_6' && bad) S.rushed = bad;
    if (q === 'co_6a') {
      const why = [S.rushed && `for A: ${S.rushed}`, bad && `for B: ${bad}`].filter(Boolean).join('; ');
      S.log(`VERDICT 1475 ${why ? `FAIL: ${why}` : bad === null ? 'NOT JUDGED: his walk for B never came to its end' : 'PASS: he walks the whole way to the ore and back before he speaks'}`);
    }
  }
  await closeAll(c).catch(() => {});
};

/** A look, no verdict: B's walk; after 300 units the leader comes in for 20 s and leaves. How long until he goes on for B? */
export const STAYS = 20_000, WAITS = 240_000;
const leaderIn = async (S, c) => {
  const a = S.other(c), where = async () => (await mirror(c, 'actorProbe'))[URYN] ?? null, d = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  const spotOf = (p) => (p ? `${Math.round(p.x)},${Math.round(p.y)}` : "nowhere on B's page");
  let now = 'before', since = Date.now(), from = null, said = 'NOT JUDGED: he did not set out for B within 120 s';
  const look = async () => {
    const r = await where(), t = Date.now() - since;
    if (await S.at(c, 'co_6a', 50, 500)) { if (now !== 'on') said = `he had walked to the end of his way before the look was over (${now})`; return true; }
    if (now === 'before') {
      from ??= r;
      if (!r || !from || d(r, from) < 300) return t > 120_000;
      await S.move(a, MINE, r, 'the leader comes in while he walks');
      S.log(`   the leader is in the mine; Uryn was at ${spotOf(r)}`);
      [now, since, from, said] = ['the leader inside', Date.now(), r, 'NOT JUDGED: the look ended with the leader inside'];
    } else if (now === 'the leader inside') {
      if (t < STAYS) return false;
      S.log(`   20 s with the leader inside: Uryn is at ${spotOf(r)}${r ? `, ${Math.round(d(r, from))} units on` : ''}`);
      await S.move(a, SHRINE, carnius.at, 'the leader leaves the mine');
      [now, since, from] = ['the leader gone', Date.now(), await where()];
    } else if (now === 'the leader gone') {
      from ??= r;
      if (r && d(r, from) > 150) { said = `he goes on for B, ${Math.round(t / 1000)} s after the leader left (from ${spotOf(from)})`; [now, since] = ['on', Date.now()]; }
      else if (t > WAITS) { said = `he STILL STANDS for B ${WAITS / 1000} s after the leader left, at ${spotOf(r)}`; return true; }
    } else if (t > 150_000) { said += `; the end of his way did not come within 150 s, he is at ${spotOf(r)}`; return true; }
    return false;
  };
  try {
    await S.sees(c, URYN);
    await S.guarded('the walk with the leader coming in', () => S.trail(c, URYN, look, { gap: 200, ms: 720_000 }));
  } finally { S.log(`LOOK 2270 (no verdict): ${said}`); }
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
  { by: 'b', friend: 'free', q: 'co_6a', stage: 40, npc: URYN, cell: MINE, at: [2438, 849, 12873], alone: true, gets: [BOTTLE],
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

/** S2065_LEADER=1: A's side is set by hook, B's walk is played up to the look. */
export const LEADER = {
  ...SPEC, what: 's2065 Uryn Maren, and the leader who comes in while he walks',
  steps: [STEPS[0],
    { by: 'a', friend: 'free', name: 'A has done his side', pre: [{ gvar: ['ColonySide', 1], why: 'A chose Falco (s1141)' }, { quest: ['co_6', 80], why: "A's half is the other run's" }] },
    ...STEPS.filter((s) => s.stage === 40 || s.npc === ALDAM),
    { by: 'b', friend: 'free', name: "Uryn's way, and the leader comes in and leaves", run: leaderIn }],
  pass: 'the look was taken; what it showed stands in the line LOOK 2270',
};

export default (ctx) => (process.env.S2065_LEADER === '1' ? playStory(ctx, LEADER) : playStory(ctx, SPEC));
