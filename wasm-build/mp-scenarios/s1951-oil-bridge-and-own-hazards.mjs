// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1951: A HAZARD HURTS A PLAYER WHERE THEIR OWN SCREEN SHOWS THEM IN IT (OT3-1942, OT3-1063 finding 701).
// "Sotha Sil, Dome of Udok" (Tribunal main quest): hot oil at z 12000 (SothaHotOil, HurtStandingActor 20 a
// second) under a bridge that act_sotha_lever_bridge lowers for a player with 100 Strength. The lever is client
// class, so the bridge comes down on the puller's client only. Before 701 the sim peer judged the oil: a player
// standing still on the bridge had their body drop about 290 units into it and burn.
//   1. A (Strength 100) pulls the lever; 14 s later A is put over the bridge's line and lands on it (or on the
//      planks beside it): the first probe that rests above BRIDGE_Z, away from the static centre.
//   2. A stands still HOLD_S: A's health on the peer does not fall.
//   3. A stands in the oil OIL_S: it falls, by about 20 a second and not twice that (the peer adds nothing).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the ?start= cell; the bridge's line (x 3968, between the doorway at
// y 3072 and the centre plank at y 4032); the fabricant in the room leaves A alone or is out of reach (its blows
// would show as a loss in step 2). RETAIL DATA (Tribunal) + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, SCRIPT_CLASSES_RULES } from './_phase.mjs';
import { barsOf, toughen } from './_journey.mjs';
import { snapTo } from './_dayone.mjs';
import { skipped } from './_trib.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
export const START = 'Sotha Sil, Dome of Udok';
export const LEVER = 'act_sotha_lever_bridge';
export const LEVER_AT = { x: 4700, y: 3984, z: 12300 };
export const PROBE_Y = [3700, 3600, 3500, 3400, 3300];
export const BRIDGE_Z = 12_150; // half way from the oil to the doorways
export const OIL_AT = { x: 3808, y: 3552, z: 12_010 };
export const HOLD_S = 12;
export const OIL_S = 4;

/** Step 2's verdict: null when nothing was lost standing still. */
export const unhurt = (before, after) => (before - after <= 2 ? null : `lost ${before - after} health standing still on the bridge`);
/** Step 3's verdict: about 20 a second, once. */
export function burned(before, after, s) {
  const lost = before - after;
  if (lost < 20 * s * 0.4) return `the oil took ${lost} in ${s} s: the player's own hazard was never claimed`;
  return lost > 20 * s * 1.7 ? `the oil took ${lost} in ${s} s: judged twice` : null;
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const a = await ctx.launchClient('oil', '', { ...BOOT, startCell: START });
  await a.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 180_000, `"${START}" has a holder`);
  await toughen(ctx, a, 3);
  await a.cmd('setattr:strength:100');
  await snapTo(ctx, a, LEVER_AT, { cell: START, within: 250, what: 'the bridge lever' });
  await a.cmd(`activate:${LEVER}`);
  await ctx.sleep(14_000); // the bridge animates 12.3 s

  let spot = null;
  for (const y of PROBE_Y) {
    await snapTo(ctx, a, { x: 3968, y, z: 12_330 }, { cell: START, within: 120, what: `over the bridge at y ${y}` });
    await ctx.sleep(1_500);
    const p = JSON.parse(await a.eval('window.omw.state.pose||"null"'));
    if (p && p.z > BRIDGE_Z) { spot = p; break; }
  }
  assert.ok(spot, 'the bridge never came down: nothing above the oil to stand on along its line');
  const b0 = await barsOf(a);
  await ctx.sleep(HOLD_S * 1000);
  const b1 = await barsOf(a);
  assert.equal(unhurt(b0.c, b1.c), null, unhurt(b0.c, b1.c) ?? '');
  ctx.log(`ok: ${HOLD_S} s still on the bridge at y ${Math.round(spot.y)}, health ${b0.c} -> ${b1.c}`);

  await snapTo(ctx, a, OIL_AT, { cell: START, within: 200, what: 'the oil' });
  const o0 = await barsOf(a);
  await ctx.sleep(OIL_S * 1000);
  const o1 = await barsOf(a);
  await snapTo(ctx, a, spot, { cell: START, within: 200, what: 'the bridge again' });
  assert.equal(burned(o0.c, o1.c, OIL_S), null, burned(o0.c, o1.c, OIL_S) ?? '');
  assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  ctx.log(`PASS: safe on the bridge, burned in the oil (${o0.c} -> ${o1.c} in ${OIL_S} s)`);
}
