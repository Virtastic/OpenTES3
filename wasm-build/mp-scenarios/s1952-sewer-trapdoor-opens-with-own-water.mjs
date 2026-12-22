// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1952: THE FORGOTTEN SEWER'S TRAP DOOR OPENS ON THE PULLER'S OWN WATER (OT3-1943, OT3-1063 finding 700).
// raiseWaterToOpen (Tribunal) opens ex_mh_swr_trapdr_blkd once GetWaterLevel is 10 above where it started. A
// crank's water is the puller's own (OT3-943), and the script ran on the sim peer, whose water never moves: the
// door said "The crates on this trap door prevent you from opening it" for good.
//   1. A tries the door at the content's water (0): it stays shut.
//   2. A turns the crank: A's water rises to 400; A uses the door and lands in the east room (x over 9000).
//   3. B, who turned nothing, uses the same door: shut.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the two spots below; activate: on a scripted load door runs the
// script's Activate. The ?start= spot is under the content's water (s943: both drowned there within 25 s): each player
// is lifted out right after their own boot, before the other's. RETAIL DATA (Tribunal) + managed peer + TEST_HOOKS.
// Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, SCRIPT_CLASSES_RULES } from './_phase.mjs';
import { STEP, toughen } from './_journey.mjs';
import { snapTo } from './_dayone.mjs';
import { skipped } from './_trib.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const START = 'Old Mournhold: Forgotten Sewer';
export const CRANK = 'act_h20crank_-550_400';
export const DOOR = 'ex_mh_swr_trapdr_blkd';
export const HIGH_DRY = { x: -354, y: 181, z: 805 }; // s943: a door landing above every level the crank sets
export const DOOR_AT = { x: 0, y: 3000, z: 60 }; // the door is at 0,3087,-30
/** The door's far side is at 9539,3013: in the east room, or still by the door? */
export const through = (pose) => !!pose && pose.x > 9_000;

const ownWaterIs = (level) => `(function(){var m=/\\|(-?\\d+)$/.exec(String(window.omw.state.ownWater||""));return !!m&&Number(m[1])===${level};})()`;
const poseOf = async (c) => JSON.parse(await c.eval('window.omw.state.pose||"null"'));

async function tryDoor(ctx, c) {
  await snapTo(ctx, c, DOOR_AT, { cell: START, within: 300, what: 'the trap door' });
  await c.cmd(`activate:${DOOR}`);
  await ctx.sleep(6_000);
  return through(await poseOf(c));
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const enter = async (tag) => {
    const c = await ctx.launchClient(tag, '', { ...BOOT, startCell: START });
    await snapTo(ctx, c, HIGH_DRY, { cell: START, within: 200, what: 'the high door landing' });
    return c;
  };
  const a = await enter('trapdoor-a'), b = await enter('trapdoor-b');
  await Promise.all([a, b].map(async (c) => {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 180_000, `${c.name}: "${START}" has a holder`);
    await toughen(ctx, c, 3);
    await snapTo(ctx, c, HIGH_DRY, { cell: START, within: 200, what: 'the high door landing' });
  }));
  assert.equal(await tryDoor(ctx, a), false, 'the trap door opened with the water down');
  await snapTo(ctx, a, HIGH_DRY, { cell: START, within: 200, what: 'the high door landing' });
  await a.cmd(`activate:${CRANK}`);
  await a.waitFor(ownWaterIs(400), 90_000, 'A\'s water rose to 400');
  assert.equal(await tryDoor(ctx, a), true, 'the trap door stayed shut on A\'s raised water (finding 700)');
  assert.equal(await tryDoor(ctx, b), false, 'the trap door opened for B, whose water is down');
  for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, 'Lua errors:\n' + c.luaErrors().join('\n'));
  ctx.log('PASS: the trap door opens on the puller\'s own water, and only for them');
}
