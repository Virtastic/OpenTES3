// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2117: TARHIEL'S SECOND FALL IS SEEN TOO (OT3-1063 finding 1230, OT3-2422; needs finding 529's peer).
//
// A walks up to his journal: he falls and dies (the script's own fall). Both leave, and wait past the respawn (one
// game hour here, s1567's pacing). B comes to 4,000 units from the spot: he must stand up there and stay for
// STAND_MS. Then B walks up: he must fall and die on B's screen.
// RETAIL DATA + the managed sim peer + TEST_HOOKS. Unrun at commit time.
// ASSUMPTIONS ONLY A RUN CAN CONFIRM: his death is paced like a cave's bandit's; he is in B's actorProbe from 4,000
// units; the platform the server puts back carries him on the peer (that is what this scenario is for).
import assert from 'node:assert/strict';
import { METRICS_RULES, RETAIL, deadExpr, seydaPair, srvEvents, standingExpr } from './_phase.mjs';
import { raisePool, snapTo, withEvidence } from './_dayone.mjs';

export const serverRules = METRICS_RULES + '\n[rules]\nrespawnCellKey = ""\n\n[respawn]\nbusyHours = 1\nbusyVisitors = 2\nkillerHoldHours = 0\n';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
const HIM = 'agronian guy';
export const JOURNAL = { x: -16752, y: -58557, z: 668 }, SKY_Z = 2_800;
const NEAR = { x: -16300, y: -58557, z: 900 }, OFF = { x: -19800, y: -61200, z: 1500 }, AWAY = { x: -9500, y: -72500, z: 300 }; // Seyda Neen
const BUSY_DELAY_MS = 120_000, STAND_MS = 10_000;
const zOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'))[HIM]?.z;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await seydaPair(ctx, ['fall-a', 'fall-b']);
  for (const c of [a, b]) await raisePool(c);

  for (const c of [a, b]) await snapTo(ctx, c, NEAR, { what: "Tarhiel's journal", within: 900 });
  await a.waitFor(deadExpr(HIM), 120_000, 'he fell and died on A\'s screen (the script\'s own fall)');
  const at = Date.now();
  for (const c of [a, b]) await snapTo(ctx, c, AWAY, { what: 'Seyda Neen', within: 900 });
  await ctx.sleep(Math.max(0, at + BUSY_DELAY_MS + 20_000 - Date.now()));

  await snapTo(ctx, b, OFF, { what: '4,000 units from the spot', within: 900 });
  await withEvidence(ctx, [a, b], /world\.revive_forgotten|world\.enabled_by_server|comes back at its own place/, async () => {
    await b.waitFor(standingExpr(HIM), 120_000, 'he is alive again');
    assert.ok(srvEvents(ctx, 'world.enabled_by_server').some((e) => e.enabled === true), 'the server did not put his platform back');
    await ctx.sleep(5_000); // up from the foot (finding 529)
    for (const until = Date.now() + STAND_MS; Date.now() < until; await ctx.sleep(1_000)) {
      const z = await zOf(b);
      assert.ok(z === undefined || z > SKY_Z, `he fell with nobody near (z ${Math.round(z)})`);
    }
    await snapTo(ctx, b, NEAR, { what: "Tarhiel's journal", within: 900 });
    await b.waitFor(deadExpr(HIM), 60_000, 'he falls and dies while B stands there');
  });
  const z = await zOf(b);
  assert.ok(z < SKY_Z, `his body is at z ${Math.round(z)}`);
  ctx.log('PASS: the second fall was seen from the ground');
}
