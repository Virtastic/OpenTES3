// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2463: NCHULEFTINGTH'S WALL (finding 2761). The Test of Pattern has three cranks and one wall, and behind the wall lie the Lower Levels,
// which have no other door. Two strangers before the wall.
//   27611. A turns the right crank and walks through where the wall was. B, who has turned nothing, is still stopped by it.
//   27612. A's page is loaded anew beyond the wall: A walks out through it. Loaded anew before it, A walks in again.
//   27613. B comes back from the Lower Levels without having turned the crank (as who followed a friend there) and walks out.
// BEFORE: the crank ran on the simulator. The wall went for B as well, for good after the next visit; and after a restart before that it
// stood again, with A behind it.
// MEASURED FIRST: that the shut wall stops a walk at all. If it does not, nothing is judged.
// SEAMS (logged): the crank by activate: (the engine's own activation by the player); the trips (PositionCell, snapto:).
// Pinned to the retail master by server/test/s2463plan.test.ts. RETAIL DATA + phase tables with script classes + managed peer + TEST_HOOKS.
// Unrun at commit time.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, scriptClassesEnv, waitClasses } from './_phase.mjs';
import { reloadPage, toughen } from './_journey.mjs';
import { poseOf } from './_dayone.mjs';
import { activateAnswer } from './_hookanswer.mjs';
import { jump, pair, seam, skipped } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverEnv = scriptClassesEnv;
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000; // expected: about 8 min (a guess)

export const ROOM = 'Nchuleftingth, Test of Pattern', LOWER = 'Nchuleftingth, Lower Levels';
export const CRANK = 'in_dwrv_crank_nchuleft_03', LOWER_ANCHOR = 'anes vendu';
/** On the floor on both sides of the wall (x -512), beside the crank, and where the door below puts one. */
export const AT = { near: { x: -776, y: 31, z: 200 }, far: { x: -379, y: 18, z: 200 }, crank: { x: -1690, y: 10, z: 200 }, below: { x: 192, y: 0, z: -96 }, lower: { x: 3360, y: 640, z: -32 } };
export const IN_X = -450, OUT_X = -590; // past the wall with the whole body, that way and this
export const TURN_MS = 9_000; // the crank works for six seconds
export const CLAIMS = {
  27611: 'the wall goes for whoever turned the crank and stands for the stranger beside them',
  27612: 'after the page was loaded anew the way is open from both sides for whoever opened it',
  27613: 'who comes from the rooms behind the wall is not shut in',
};

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const v = verdicts(ctx, CLAIMS);
  const to = async (c, p) => { await c.cmd(`snapto:${p.x},${p.y},${p.z}`); await ctx.sleep(2_000); };
  /** Walks at the wall from `from` towards `at`. True: they are past it. */
  const through = async (c, from, at) => {
    await to(c, from);
    await c.cmd(`face:${at.x},${at.y},${at.z + 100}`);
    const past = (p) => (at.x > from.x ? p?.x > IN_X : p?.x < OUT_X);
    let p = await poseOf(c);
    for (let i = 0; i < 9 && !past(p); i++) {
      await c.cmd('walk:0,1,1000');
      await ctx.sleep(1_600);
      p = await poseOf(c);
    }
    ctx.log(`${c.name} walked at the wall (x -512) from x ${from.x} and stands at x ${Math.round(p?.x ?? NaN)}`);
    return past(p);
  };
  const anew = async (c) => {
    await ctx.sleep(4_000); // the server has where they stand
    await reloadPage(c);
    await c.waitFor('String(window.omw.state.restoreHold||"") !== "1"', 30_000, 'the hold on the logged-out spot is over');
    await ctx.sleep(4_000);
  };
  let a = null, b = null;
  const lua = () => [a, b].flatMap((c) => c?.luaErrors() ?? []);
  await v.play(async () => {
    ({ a, b } = await v.need('two strangers in the room', () => pair(ctx, 'nw', ROOM)));
    await v.need('they stand before the wall, and it stops them', async () => {
      for (const c of [a, b]) { await waitClasses(c); await toughen(ctx, c, 4); }
      for (const c of [a, b]) assert.equal(await through(c, AT.near, AT.far), false, `${c.name} walked through the shut wall: a walk tells nothing here`);
    });
    await v.beat([27611], 'A in, B not', async () => {
      await to(a, AT.crank);
      seam(ctx, a, `${CRANK} by the activate: hook`);
      const got = await activateAnswer(ctx, a, CRANK);
      assert.ok(!got.missed, 'no crank near A');
      await ctx.sleep(TURN_MS);
      assert.ok(await through(a, AT.near, AT.far), 'A turned the crank and the wall still stops them');
      assert.equal(await through(b, AT.near, AT.far), false, "B turned nothing and walked through A's opening");
    });
    await v.beat([27612], 'A after two new pages', async () => {
      await to(a, AT.far);
      await anew(a);
      assert.ok(await through(a, AT.far, AT.near), 'loaded anew beyond the wall, A cannot get out');
      await anew(a);
      assert.ok(await through(a, AT.near, AT.far), 'loaded anew before the wall, A cannot get in again');
    });
    await v.beat([27613], 'B from below', async () => {
      await jump(ctx, b, CRANK, LOWER, AT.lower, 'they followed a friend');
      await jump(ctx, b, LOWER_ANCHOR, ROOM, AT.below, 'by the only door there');
      assert.ok(await through(b, AT.far, AT.near), 'B is shut in behind the wall');
    });
  });
  assert.deepEqual(lua(), [], 'Lua errors');
}
