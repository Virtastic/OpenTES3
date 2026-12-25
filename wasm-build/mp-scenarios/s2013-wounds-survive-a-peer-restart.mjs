// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2013: WHAT WAS DONE TO A CREATURE SURVIVES THE SIMULATOR (OT3-1063, finding 862). The server grants a
// restarted peer its cells, with the last health, place and mood of everyone in them, in the same
// frame as it names the places to load. On an engine that has never had those cells no actor resolves yet,
// so all of it was dropped: whoever stood wounded was whole again, on the spot the game files give.
// Only a real engine shows the load order; the Lua runner has the rule ("finding 862").
//
// The play: A wounds Seyda Neen's placed mudcrab for more than half of its health, and waits for a snapshot. (A
// mudcrab, because it stays the shared one: a blow at a townsperson makes a private copy, s2014.) The peer is
// killed like a crash and comes back. Then ONE blow that is less than its full health but more than what was
// left must kill it: that is judged by the peer's own copy, not by the bar a client kept.
//
// Needs the peer image with finding 862 (peer Lua) and the engine bake (TEST_HOOKS: hitn). Written, not yet run.
import assert from 'node:assert/strict';
import { toughen } from './_journey.mjs';
import { holderOf, restartPeer, until } from './_peerdown.mjs';
import { BOOT, SHARED_MARK, pickShared, rowOf, srvEvents } from './_phase.mjs';

export const managedPeer = true;
export const timeoutMs = 20 * 60_000;

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('wd-a', '', BOOT);
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A puppeted the cell actors');
  await until(ctx, 300_000, 'the server never brought its peer up', async () => (await holderOf(a)) !== 'none');

  await toughen(ctx, a, 1); // the crab is after A for two minutes; a level-1 body has about 40 health

  // 1. The wound: 60% of its health.
  const rec = await pickShared(ctx, [a], [SHARED_MARK], 120_000);
  const full = await until(ctx, 60_000, `the health of "${rec}" never showed`, async () => { const r = await rowOf(a, rec); return r && r.hp > 5 ? r.hp : null; });
  await a.cmd(`hitn:${rec}:${Math.round(full * 0.6)}`);
  const left = await until(ctx, 30_000, `the blow on "${rec}" (${full} hp) never landed`, async () => { const r = await rowOf(a, rec); return r && r.hp > 0 && r.hp < full * 0.7 ? r.hp : null; });
  assert.equal(srvEvents(ctx, 'phase.fork').length, 0, `the blow made a private copy of "${rec}": this scenario is about the shared one`);
  ctx.log(`"${rec}": ${full} hp, ${left} left after the blow`);
  await ctx.sleep(12_000); // two snapshots (5 s each)
  const before = await rowOf(a, rec);
  assert.ok(before && before.dead !== true && before.hp < full * 0.7, `"${rec}" should stand wounded before the restart: ${JSON.stringify(before)}`);

  // 2. The peer dies like a crash and comes back.
  const { lines } = await restartPeer(ctx, a);
  const waited = lines.filter((l) => /stand as the server had them/.test(l));
  ctx.log(`peer: ${waited.length ? waited.map((l) => l.trim()).join(' / ') : 'no actor had to wait for its cell'}`);
  const after = await rowOf(a, rec);
  assert.ok(after && after.dead !== true, `"${rec}" is gone or dead after the restart: ${JSON.stringify(after)}`);
  assert.ok(after.hp < full * 0.7, `"${rec}" was healed by the restart: ${before.hp} hp before, ${after.hp} after (full ${full})`);

  // 3. The peer's own copy: one blow of 80% of its full health kills what had about 40% left.
  await a.cmd(`hitn:${rec}:${Math.round(full * 0.8)}`);
  await until(ctx, 30_000, `one blow of ${Math.round(full * 0.8)} should kill "${rec}" (${before.hp} hp before the restart): the peer has it healed`,
    async () => (await rowOf(a, rec))?.dead === true);
  ctx.log(`ok: "${rec}" kept its wounds across the peer restart`);
}
