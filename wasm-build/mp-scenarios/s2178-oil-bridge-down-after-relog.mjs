// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2178: THE OIL BRIDGE STAYS DOWN AFTER A RELOG (OT3-2703, OT3-1063 finding 1450). The lever of "Sotha Sil, Dome of
// Udok" works once: it plays Death1 on act_sotha_oilbridge and keeps state 1. The state came back at login, the
// bridge did not, and the lever answered "locked": the Tribunal main quest ended there.
//   1. A (Strength 100) finds a spot over the bridge's line that ends in the oil, pulls the lever, stands there.
//   2. A relogs into the dome: the page logs the hold, and the same spot carries A.
//   3. B, who never pulled it, gets no hold line and falls through at that spot.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: as in s1951 (the start cell, the bridge's line), and that a group held at its
// end moves the collision with it. RETAIL DATA (Tribunal) + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, STEP, SCRIPT_CLASSES_RULES, relog } from './_phase.mjs';
import { toughen } from './_journey.mjs';
import { snapTo } from './_dayone.mjs';
import { setStat } from './_contract.mjs';
import { clearFoes } from './_daedric.mjs';
import { skipped } from './_trib.mjs';
import { START, LEVER, LEVER_AT, PROBE_Y, BRIDGE_Z } from './s1951-oil-bridge-and-own-hazards.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
const HELD = /\[mp\] stageanim held act_sotha_oilbridge death1 completion=(?:1|0\.9\d*)/i;

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const opts = { ...BOOT, startCell: START };
  const held = async (c, what) => { await c.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 180_000, `${what}: the dome has a holder`); await ctx.sleep(2_000); };
  /** Does the bridge's line carry a body put over it at `y`? */
  const carries = async (c, max, y) => {
    await c.cmd(`sethp:${max}`);
    await snapTo(ctx, c, { x: 3968, y, z: 12_330 }, { cell: START, within: 120, what: `over the bridge at y ${y}` });
    await ctx.sleep(1_500);
    return JSON.parse(await c.eval('window.omw.state.pose||"null"'))?.z > BRIDGE_Z;
  };
  let a = await ctx.launchClient('ob-a', '', opts);
  await held(a, 'A');
  await clearFoes(ctx, a);
  const max = await toughen(ctx, a, 4);
  await setStat(ctx, a, 'attribute', 'strength', 100, 'the lever asks for it');
  const open = [];
  for (const y of PROBE_Y) if (!await carries(a, max, y)) open.push(y);
  await snapTo(ctx, a, LEVER_AT, { cell: START, within: 250, what: 'the bridge lever' });
  await a.cmd(`activate:${LEVER}`);
  await ctx.sleep(14_000); // 12.3 s of bridge, and the lever's state filed
  let spot = null;
  for (const y of open) if (await carries(a, max, y)) { spot = y; break; }
  assert.ok(spot !== null, `the bridge never came down (open before the lever: ${open.join(', ') || 'none'})`);
  await snapTo(ctx, a, LEVER_AT, { cell: START, within: 250, what: 'solid ground before the relog' });

  a = await relog(ctx, a, 'ob-a', opts, { puppets: false });
  await held(a, 'A again');
  for (const until = Date.now() + STEP; Date.now() < until && !a.logMatches(HELD).length;) await ctx.sleep(1_000);
  assert.ok(a.logMatches(HELD).length > 0, 'A: the bridge is not held down after the relog');
  await clearFoes(ctx, a);
  assert.ok(await carries(a, max, spot), `A: nothing to stand on at y ${spot} after the relog`);

  // A leaves the spot: B is put down exactly there, and a player's body holds another one up.
  await snapTo(ctx, a, LEVER_AT, { cell: START, within: 250, what: 'off the bridge, before B comes' });
  const b = await ctx.launchClient('ob-b', '', opts);
  await held(b, 'B');
  const maxB = await toughen(ctx, b, 4);
  assert.equal(await carries(b, maxB, spot), false, 'B, who pulled nothing, stands on a bridge');
  assert.equal(b.logMatches(/stageanim hold act_sotha_oilbridge/i).length, 0, 'B got A\'s bridge');
  for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, 'Lua errors:\n' + c.luaErrors().join('\n'));
  ctx.log(`PASS: at y ${spot} the bridge carries A before and after the relog, and not B`);
}
