// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1690: COLONYTIMER MOVES THE THREE SETTLERS INTO RAVEN ROCK FOR THE PLAYER WHO RAN IT, AND ONLY
// THEM (OT3-1063, the open question of the last Bloodmoon pass: decided from the code, no defect;
// the reading is below and pinned by server/test/s1690plan.test.ts).
// Bloodmoon.esm (pinned by server/test/s1690plan.test.ts):
//   - Gidar Verothan, Gamin Girith and Sabinus Oranius are placed in "Fort Frostmoth" -22,16
//     (refs 8290, 8291, 8292). CO_1's hand-in (s987) runs StartScript ColonyTimer.
//   - ColonyTimer, client class: while ColonyState >= 1 and its local gidarmove is 0, and only when
//     `GetPCCell "Raven Rock" == 0`, it runs `"<npc>"->Position x y z r` + AiWander for the three
//     (to -25,19, "Raven Rock") and sets gidarmove 1. It runs once per character.
// What the code does with it (no defect found): the engine notes a `move` ScriptEffect under the
// cell the NPC left (-22,16) with destCellKey -25,19 (transformationextensions.cpp OpPosition ->
// noteMoveEffect); WorldState.scriptEffect admits it from afar because the game files place the
// ref in -22,16 (contentRefPos, OT3-1458); the refs are phase-relevant, so capture.ts files a
// cross-cell `moved` fact on the runner's character. The parallel 'position' claim is dropped on
// purpose (cross-cell on a phase ref: the fact carries it) or as "from afar". So:
//   1. A (CO_1 50, SEAM for the escort and the hand-in; B at CO_1 10, SEAM) stands in Raven Rock
//      -25,19 and runs StartScript ColonyTimer there (SEAM for the hand-in's line): ColonyState
//      reaches 1 on A, but over 15 s A holds no `moved` fact on the three (gidarmove waits).
//   2. A leaves for Fort Frostmoth -22,16 (outside Raven Rock): A's character gets a `moved` fact
//      on each of the three refs, to -25,19; B's gets none. A no longer sees them at Frostmoth.
//   3. B comes to Frostmoth beside A and sees the three standing at their placed spots.
//   4. A returns to Raven Rock: the three stand at ColonyTimer's posts for A. B, back in Raven
//      Rock too, does not see them there.
//   5. A relogs: still there for A (the fact, not A's old engine, puts them there).
// THE HOOKS: faction:, quest:, mwscript: (StartScript, Player->Position). SEAMS logged.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: that a client's Position on an actor in a cell it has
// not loaded finds the ref and notes the effect (vanilla OpenMW searches all cells); that the
// peer projects a cross-cell `moved` fact into -25,19 for A's phase (peertags.ts, OT3-271).
// SKIPS without Bloodmoon.esm or the phase tables. RETAIL DATA + managed peer + TEST_HOOKS.
// Written in the Bloodmoon follow-up pass (finding window 280-289), not run.
import assert from 'node:assert/strict';
import { BOOT, ownerToken, realTables } from './_phase.mjs';
import { relogFresh } from './_journey.mjs';
import { factSet, globalIs, goOut, noLuaErrors, pairIn, refsOf, seam, seamStage, skipWithoutBloodmoon, tablesEnv } from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

export const SHRINE = 'Fort Frostmoth, Imperial Cult Shrine';
export const FROSTMOTH = '-22,16', COLONY = '-25,19';
export const CARNIUS = 'carnius magius', FALCO = 'falco galenus', BASKS = 'basks_in_the_sun';
const EEC = 'east empire company';
const AT_FALCO = { x: -197322, y: 160200, z: 900 };
/** Where the game files place them (Bloodmoon.esm, -22,16) and where ColonyTimer Positions them. */
export const SETTLERS = {
  'gidar verothan': { home: { x: -174437, y: 138803, z: 383 }, post: { x: -199611.578, y: 160405.984, z: 997.603 } },
  'gamin girith': { home: { x: -174391, y: 138690, z: 401 }, post: { x: -198769.141, y: 160514.844, z: 966.327 } },
  'sabinus oranius': { home: { x: -174500, y: 138663, z: 393 }, post: { x: -199492.266, y: 161656.625, z: 1133.826 } },
};
export const START = { a: { co_1: 50 }, b: { co_1: 10 } };
const MARKS = [16900, 16901];
const NEAR = 600;
/** Beside the settlers' home, a little off so nobody stands inside them. */
const AT_HOME = { x: -174200, y: 138500, z: 420 };

const near = (p, q) => Math.hypot(p.x - q.x, p.y - q.y) <= NEAR;
const probe = async (c) => JSON.parse(String(await c.eval('window.omw.state.actorProbe||"{}"')) || '{}');
/** Which settlers `c` sees standing within NEAR of `where` ('home' | 'post'). */
async function standing(c, where) {
  const p = await probe(c);
  return Object.entries(SETTLERS).filter(([rec, s]) => p[rec] && p[rec].dead !== true && near(p[rec], s[where])).map(([rec]) => rec);
}
async function seesAll(ctx, c, where, what, ms = 60_000) {
  let got = [];
  for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(1_000)) {
    got = await standing(c, where);
    if (got.length === 3) return;
  }
  assert.fail(`${c.name}: ${what}: sees ${JSON.stringify(got)} of the three at their ${where} (probe ${JSON.stringify(await probe(c)).slice(0, 400)})`);
}
async function seesNone(ctx, c, where, what, ms = 10_000) {
  for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(1_000)) {
    const got = await standing(c, where);
    assert.equal(got.length, 0, `${c.name}: ${what}: sees ${JSON.stringify(got)} at their ${where}`);
  }
}
async function movedFacts(ctx, token, label, keys) {
  const s = await factSet(ctx, token, label, FROSTMOTH, 'moved');
  return keys.filter((k) => s.has(k));
}

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: no phase tables (the settlers are phase refs only with them)'); return; }
  if (!ctx.startSimPeer(COLONY)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const keys = Object.keys(SETTLERS).flatMap((rec) => refsOf(FROSTMOTH, rec));
  assert.equal(keys.length, 3, `the phase tables list ${keys.length} of the three settlers in ${FROSTMOTH}: ${JSON.stringify(keys)}`);
  const token = await ownerToken(ctx);
  let [a, b] = await pairIn(ctx, SHRINE, 'cm', MARKS);

  // --- 0. members at their stages; both in Raven Rock.
  for (const [c, who] of [[a, 'a'], [b, 'b']]) {
    seam(ctx, c, `faction:${EEC}:1 (the join is s987's)`);
    await c.cmd(`faction:${EEC}:1`);
    await seamStage(ctx, c, 'co_1', START[who].co_1, who === 'a' ? 'the escort and the ebony (CO_1 20-40) and the hand-in (s987)' : 'the contract just taken');
  }
  await goOut(ctx, a, CARNIUS, AT_FALCO, COLONY);
  await goOut(ctx, b, CARNIUS, { ...AT_FALCO, x: AT_FALCO.x + 200 }, COLONY);

  // --- 1. ColonyTimer starts while A is in Raven Rock: ColonyState 1, nobody moved yet.
  seam(ctx, a, "StartScript ColonyTimer by mwscript: (the hand-in's result line, s987 clicks it at the shrine)");
  await a.cmd(`mwscript:${FALCO}:StartScript ColonyTimer`);
  await globalIs(a, 'ColonyState', 1, 'ColonyTimer set ColonyState 1 on A');
  for (const until = Date.now() + 15_000; Date.now() < until; await ctx.sleep(1_000)) {
    const m = await movedFacts(ctx, token, 'cm-a', keys);
    assert.equal(m.length, 0, `A holds moved facts ${JSON.stringify(m)} while A stands in Raven Rock (ColonyTimer waits for GetPCCell "Raven Rock" == 0)`);
  }
  ctx.log('ok: in Raven Rock, ColonyTimer started and moved nobody');

  // --- 2. A leaves Raven Rock: the move is A's fact, not B's.
  await goOut(ctx, a, FALCO, AT_HOME, FROSTMOTH);
  let m = [];
  for (const until = Date.now() + 60_000; Date.now() < until && m.length < 3; await ctx.sleep(1_000)) m = await movedFacts(ctx, token, 'cm-a', keys);
  assert.equal(m.length, 3, `outside Raven Rock A holds moved facts on ${JSON.stringify(m)} of ${JSON.stringify(keys)} (the Position effects were dropped or filed elsewhere)`);
  assert.deepEqual(await movedFacts(ctx, token, 'cm-b', keys), [], "B holds a moved fact from A's ColonyTimer");
  await seesNone(ctx, a, 'home', 'after ColonyTimer moved them for A');
  ctx.log('ok: A left Raven Rock; the three are A\'s moved facts, B has none');

  // --- 3. B at Frostmoth sees them at home.
  await goOut(ctx, b, FALCO, { ...AT_HOME, x: AT_HOME.x + 200 }, FROSTMOTH);
  await seesAll(ctx, b, 'home', "B's world still has them at Fort Frostmoth");
  await seesNone(ctx, a, 'home', 'A beside B');

  // --- 4. Both back in Raven Rock: at their posts for A, not for B.
  await goOut(ctx, a, BASKS, AT_FALCO, COLONY);
  await seesAll(ctx, a, 'post', "ColonyTimer's posts in Raven Rock, for A");
  await goOut(ctx, b, BASKS, { ...AT_FALCO, x: AT_FALCO.x + 200 }, COLONY);
  await seesNone(ctx, b, 'post', "A's settlers in B's Raven Rock");
  ctx.log("ok: the settlers stand in Raven Rock for A and at Fort Frostmoth for B");

  // --- 5. A relogs: the fact, not A's old engine, keeps them there.
  a = await relogFresh(ctx, a, 'cm-a', { ...BOOT, startCell: COLONY });
  await seesAll(ctx, a, 'post', 'after a fresh login, for A');
  await globalIs(b, 'ColonyState', 0, "B's colony untouched");
  noLuaErrors(a, b);
  ctx.log('PASS s1690');
}
