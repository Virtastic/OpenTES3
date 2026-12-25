// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1936: THE STRANGERS' DEAD DO NOT RISE AROUND THE PARTY (OT3-2523; OT3-1063 finding 1145). A cave comes back sooner the more
// characters use it, and that is judged at every entry: the friend who came in last stood the enemies up beside the first.
// Here a cave is due after 72 hours for one character, 36.5 for two, one hour for three.
//   1. A, a stranger to B and C, kills Melar Baram in Addamasartus's back room and leaves. More than an hour of the game's time goes by.
//   2. B comes in, finds her dead and stands by the body. C comes in: the third, so she is due. For 30 s she
//      stays down on B's screen, and B takes something from her body.
//   3. B and C leave. B comes in again: she stands (nobody was beside her).
//   4. No Lua error on any client.
// SEAMS (logged): hitn: kills her, snapto: into the back room, the loot: hook.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: s595's. RETAIL DATA + managed peer + TEST_HOOKS; server with 1145. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, deadExpr, deadOrGoneExpr, hitUntil, rowOf, seydaPair, srvEvents, standingExpr } from './_phase.mjs';
import { CAVE, STEP, enterCave, poseOf, toughen } from './_journey.mjs';
import { closeWindows, heldByPeer, snapTo, throughDoor } from './_dayone.mjs';
import { findings, seam, skipped } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n\n[respawn]\nbusyHours = 1\nbusyVisitors = 3\n';
const FOE = 'melar baram', GUARD = 'tanisie verethi';
const BACK_ROOM = { x: -1560, y: 3700, z: -500 }; // s595
const GAME_HOUR_MS = 120_000; // [time] scale 30

/** Of samples 'dead' | 'up' | null: the first index at which she was up, or -1. Pure. */
export const roseAt = (samples) => samples.indexOf('up');

async function go(ctx, c) { await enterCave(ctx, c); await heldByPeer(c, CAVE.cell); const at = await poseOf(c); return at; }
async function out(ctx, c, entry) { await snapTo(ctx, c, entry, { what: 'the cave entrance', within: 300 }); await throughDoor(ctx, c, /^-1,-9$/, 'the cave mouth outside'); }

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx);
  const [a, b] = await seydaPair(ctx, ['cl-a', 'cl-b']);
  const c = await ctx.launchClient('cl-c', '', BOOT);
  await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors`);
  for (const x of [a, b, c]) await toughen(ctx, x, 2);

  // --- 1. the stranger.
  const door = await go(ctx, a);
  seam(ctx, a, `kills ${GUARD} at the door and ${FOE} in the back room by hitn:`);
  await hitUntil(ctx, a, GUARD, deadOrGoneExpr(GUARD), { budgetMs: 120_000 });
  await snapTo(ctx, a, BACK_ROOM, { what: 'the back room', within: 500 });
  await a.waitFor(standingExpr(FOE), 60_000, `A sees ${FOE}`);
  assert.ok(await hitUntil(ctx, a, FOE, deadExpr(FOE), { budgetMs: 120_000 }) >= 0, `the setup: ${FOE} did not die`);
  const killed = Date.now();
  await out(ctx, a, door);
  await ctx.sleep(Math.max(0, killed + GAME_HOUR_MS + 20_000 - Date.now()));

  // --- 2. the party.
  const entryB = await go(ctx, b);
  await b.waitFor(deadExpr(FOE), 60_000, `B finds ${FOE} dead: two characters are not enough for her to be back`);
  const body = await rowOf(b, FOE);
  await snapTo(ctx, b, { x: body.x + 80, y: body.y, z: body.z + 20 }, { what: `${FOE}'s body`, within: 300 });
  await ctx.sleep(15_000); // longer than WorldState.SETTLED_IN_MS
  const n0 = srvEvents(ctx, 'world.revive_forgotten').length;
  const entryC = await go(ctx, c);
  const seen = [];
  for (const end = Date.now() + 30_000; Date.now() < end; await ctx.sleep(500)) { const r = await rowOf(b, FOE); seen.push(!r ? null : r.dead === true ? 'dead' : 'up'); }
  const others = srvEvents(ctx, 'world.revive_forgotten').length - n0;
  ctx.log(`2: ${seen.length} looks at ${FOE}, first up at ${roseAt(seen)}; ${others} others of the cave stood up`);
  if (roseAt(seen) >= 0) f.add(`${FOE} rose beside B when C came in`);
  await b.eval('window.omw.state.lootTest = ""; 1');
  await b.cmd(`loot:${FOE}:*`);
  await b.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, 'B: the loot: hook never answered');
  const got = String(await b.eval('window.omw.state.lootTest'));
  ctx.log(`2: B at her body: ${got}`);
  if (!/^moved:[1-9]/.test(got)) f.add(`B finds nothing on the body the stranger left (${got})`);
  await closeWindows(ctx, b).catch(() => {});

  // --- 3. nobody beside her.
  await out(ctx, c, entryC);
  await out(ctx, b, entryB);
  await ctx.sleep(3_000);
  await go(ctx, b);
  if (!await b.waitFor(standingExpr(FOE), 90_000, 'she stands').then(() => true, () => false)) f.add(`${FOE} is still dead at the next entry with nobody beside her`);

  for (const x of [a, b, c]) { const errs = x.luaErrors(); if (errs.length) f.add(`${x.name}: Lua errors:\n${errs.join('\n')}`); }
  f.check('s1936 a party in a cave strangers cleared');
  ctx.log('PASS: the strangers\' dead stayed down beside the party and were back at the next visit');
}
