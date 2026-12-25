// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2059 (OT3-1063): RED MOUNTAIN AND THE END OF THE MAIN QUEST, PLAYED BY TWO FRIENDS IN A PARTY.
//
// Dagoth Odros killed and Keening taken from his tower by each; Sunder from Dagoth Vemyn's body, one for
// each friend from one kill;
// Dagoth Ur's own conversation by A, and B's blows on him, which open the two doors for both; the Heart
// struck by each. B never spoke to Dagoth Ur (he attacks once A has), so B has no entry of the quest and is
// not credited with its end: B's own HeartDestroyed, EndGame, sky and Azura are B's. Then Azura: A walks to
// her first, B is credited with 50 while she stands before B too, and must still meet her and have a ring.
//
// Both friends end with C3_DestroyDagoth 50, A1_SleepersAwake 50, DestroyBlight -1, the clear sky over Red
// Mountain and the Ring of Azura. A stranger finds Dagoth Ur waiting. Strangers side by side are s963,
// s446 and s1108; the doors after a relog are deathposes690.test.ts.
import assert from 'node:assert/strict';
import { STEP, barsOf, hasExpr, pick } from './_journey.mjs';
import { closeWindows, escapeWindows } from './_dayone.mjs';
import { ARRIVAL, CELL as CHAMBER, HEART, PREP_CELL, QUEST, destroyHeart, toughened } from './_heart.mjs';
import { takeFrom } from './_daedric.mjs';
import { STORY_RULES, playStory, storyEnv } from './_story.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES;
export const serverEnv = storyEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

const ACADEMY = 'Odrosal, Dwemer Training Academy', HALL = 'Vemynal, Hall of Torque', CAVERN = 'Dagoth Ur, Facility Cavern';
const UR = 'dagoth_ur_1', RING = 'ring of azura', AWAKE = 'a1_sleepersawake', REGION = 'red mountain region';
const BY_DOOR = { x: 4740, y: 3776, z: 14210 }; // beside door_dwrv_double00, past the two akula doors (s963)
const SPIRIT = { x: 4037, y: 5302, z: 14208 };

export const ANCHORS = {
  "seyda neen, arrille's tradehouse": 'in_c_door_arched',
  'odrosal, dwemer training academy': 'in_dwrv_hall4_01',
  'odrosal, tower': 'in_dwr_tower_int00',
  'vemynal, hall of torque': 'furn_6th_ashaltar',
  'dagoth ur, facility cavern': 'in_mudcave_lroom3_00',
  "akulakhan's chamber": 'akula_door00',
};

/** The yaw of an akula door on this engine, in degrees, or null. */
async function yaw(c, rec) {
  await c.eval("window.omw.state.objPose = ''; 1");
  await c.cmd(`objpose:${rec}`);
  await c.waitFor('String(window.omw.state.objPose||"").length > 0', 10_000, 'objpose').catch(() => {});
  const p = String(await c.eval('window.omw.state.objPose')).split('|');
  return p.length === 7 ? Math.round(Number(p[3]) * 180 / Math.PI) : null;
}

/** B kills the first form; his OnDeath turns the doors by 45 degrees on every engine that shares the kill. */
async function openTheWay(S, w) {
  const doors = ['akula door a', 'akula door b'], was = {};
  for (const c of S.both) was[c.name] = await Promise.all(doors.map((d) => yaw(c, d)));
  await S.kill(w, UR, { dmg: 200 });
  for (const c of S.both) for (const [i, d] of doors.entries()) {
    let now = null;
    for (const until = Date.now() + 20_000; Date.now() < until; await S.ctx.sleep(1_000)) { now = await yaw(c, d); if (now !== null && was[c.name][i] !== null && Math.abs(now - was[c.name][i]) >= 30) break; }
    if (now === null || was[c.name][i] === null || Math.abs(now - was[c.name][i]) < 30) S.find(`${c.name}'s "${d}" did not open when Dagoth Ur fell (${was[c.name][i]} -> ${now} degrees): the way to the Heart stays shut for them`);
  }
}

/** One friend to the Heart and back to the cavern, by the doors; the other waits outside. */
async function strike(S, c) {
  await closeWindows(S.ctx, c).catch(() => {});
  await S.guarded(`${c.name}'s way to the Heart`, async () => {
    await S.door(c, BY_DOOR, /akulakhan/i, CHAMBER);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(HEART)}]`, 300_000, `${c.name} sees the Heart`);
    await destroyHeart(S.ctx, c, c.name, S.key(c) === 'a' ? 0 : Math.PI); // ends at a door detector, with EndGame's 20
    await c.waitFor(hasExpr('globalVars', 'DestroyBlight', -1), STEP, `${c.name}: EndGame's DestroyBlight -1`);
    await S.door(c, ARRIVAL, /facility cavern/i, CAVERN);
  });
}

/** `c` walks up to Azura's spirit: her words, the film (Escape if it holds), the stage, and the ring from the pedestal. */
async function meetAzura(S, c) {
  const side = S.key(c) === 'a' ? 1 : -1;
  await S.stand(c, { x: SPIRIT.x + 150 * side, y: SPIRIT.y - 120, z: SPIRIT.z + 10 });
  if (!(await S.at(c, AWAKE, 50, 45_000))) await escapeWindows(S.ctx, c);
  assert.ok(await S.at(c, AWAKE, 50, STEP), `${c.name} stands before Azura's spirit and her ending never plays (no ${AWAKE} 50)`);
  await (await S.take(c, RING)).held();
}

export const STEPS = [
  { set: [['b8_meetvivec', 50]], why: 'Wraithguard is s2058' },
  { by: 'a', friend: 'free', name: 'Dagoth Odros', cell: ACADEMY, at: [60, -3016, -182], run: async (S, c) => { await S.clear(c, ['atronach_flame']); await S.kill(c, 'dagoth odros', { dmg: 900 }); }, dead: ['dagoth odros'] },
  { by: 'a', friend: 'first', q: 'c0_act_c', stage: 10, name: 'Keening, each their own', cell: 'Odrosal, Tower', at: [-206, -109, 193], gets: ['keening'], run: async (S, c) => { await (await S.take(c, 'keening')).held(); } },
  { by: 'b', q: 'c0_act_c', stage: 15, name: 'Sunder, from the body of Dagoth Vemyn', cell: HALL, at: [-115, -1323, -288], gets: ['sunder'],
    run: async (S, c) => { await S.clear(c, ['dagoth felmis', 'skeleton_vemynal']); await S.kill(c, 'dagoth vemyn', { dmg: 900, item: 'sunder' }); },
    alsoGets: ['sunder'], also: async (S, w, m) => { await takeFrom(S.ctx, m, 'dagoth vemyn', 'sunder'); } },
  { by: 'a', friend: 'free', q: QUEST, stage: 5, npc: UR, cell: CAVERN, at: [4120, 3950, 14190], preBoth: [{ item: ['wraithguard', 1], why: 'from Vivec: s2058' }],
    talk: [['final questions', '22753549287659774'], [4, '309361049185221584'], [2, '52072529196855721'], [8, '161812158673301622'], [3, '1908263561298011864'], [12, '3183226707231774121'], [17, '2571748642982115907']] },
  { by: 'b', friend: 'free', name: 'Dagoth Ur falls and the doors open', run: openTheWay },
  { by: 'a', friend: 'first', q: QUEST, stage: 20, name: 'the Heart of Lorkhan', run: strike, ms: 120_000 },
  { by: 'a', q: QUEST, stage: 50, name: 'Azura', run: meetAzura, gets: [RING], alsoGets: [RING], also: async (S, w, m) => { await meetAzura(S, m); } },
];

export const SPEC = {
  tag: 'st4', start: PREP_CELL, peer: ACADEMY, // they get strong before they go in: Odrosal kills a new character within the minute that takes
  anchors: ANCHORS, steps: STEPS,
  tough: async (ctx, c) => { await toughened(ctx, c, c.name); return (await barsOf(c)).b; },
  quests: ['b8_meetvivec', 'c0_act_c', QUEST, AWAKE],
  globals: ['HeartDestroyed', 'DestroyBlight'],
  items: { both: ['keening', 'sunder', 'wraithguard', RING] },
  finale: async (S) => {
    for (const c of S.both) {
      for (const [g, v] of [['HeartDestroyed', 1], ['DestroyBlight', -1]]) if (!(await c.waitFor(hasExpr('globalVars', g, v), STEP, 'x').then(() => true, () => false))) S.find(`${c.name} ends the main quest without ${g} ${v}`);
      await S.storedIs(c, (d) => !!pick(d.weatherOverrides?.modRegions ?? {}, REGION), 'the clear sky over Red Mountain').catch((e) => S.find(e.message));
    }
  },
  stranger: { cell: CAVERN, stands: [UR] },
  what: 's2059 Red Mountain by two friends',
  pass: 'two friends took Keening and Sunder, each their own, one spoke to Dagoth Ur and the other felled him, both struck the Heart, met Azura and hold her ring, under a clear sky and after a relog; a stranger finds him waiting',
};

export default (ctx) => playStory(ctx, SPEC);
