// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2013: WHAT WAS DONE TO AN NPC SURVIVES THE SIMULATOR (OT3-1063, finding 862). The server grants a
// restarted peer its cells, with the last health, place and mood of everyone in them, in the same
// frame as it names the places to load. On an engine that has never had those cells no NPC resolves yet,
// so all of it was dropped: whoever stood wounded was whole again, on the spot the game files give.
// Only a real engine shows the load order; the Lua runner has the rule ("finding 862").
//
// The play: A wounds one townsperson for more than half of its health, and waits for a snapshot. The peer is
// killed like a crash (s119) and comes back. Then ONE blow that is less than its full health but more than
// what was left must kill it: that is judged by the peer's own copy, not by the bar a client kept.
//
// Needs the peer image with finding 862 (peer Lua) and the engine bake (TEST_HOOKS: hitn). Written, not yet run.
import assert from 'node:assert/strict';
import { execSync } from 'node:child_process';
import { BOOT, PEACEFUL, peerLines, pickShared } from './_phase.mjs';

export const managedPeer = true; // the server owns the peer, so it restarts it
export const timeoutMs = 20 * 60_000;
const rowOf = async (c, rec) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'))[rec] || null;
const holderOf = async (c) => String(await c.eval('window.omw.state.authorityHolder||"none"'));

async function until(ctx, ms, what, probe) {
  let last;
  for (const by = Date.now() + ms; Date.now() < by;) {
    last = await probe();
    if (last) return last;
    await ctx.sleep(500);
  }
  throw new Error(`${what} (last: ${JSON.stringify(last)})`);
}

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('wd-a', '', BOOT);
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A puppeted the cell actors');
  await until(ctx, 300_000, 'the server never brought its peer up', async () => (await holderOf(a)) !== 'none');

  // 1. The wound: 60% of its health.
  const rec = await pickShared(ctx, [a], PEACEFUL);
  const full = await until(ctx, 60_000, `the health of "${rec}" never showed`, async () => { const r = await rowOf(a, rec); return r && r.hp > 5 ? r.hp : null; });
  await a.cmd(`hitn:${rec}:${Math.round(full * 0.6)}`);
  const left = await until(ctx, 30_000, `the blow on "${rec}" (${full} hp) never landed`, async () => { const r = await rowOf(a, rec); return r && r.hp > 0 && r.hp < full * 0.7 ? r.hp : null; });
  ctx.log(`"${rec}": ${full} hp, ${left} left after the blow`);
  await ctx.sleep(12_000); // two snapshots (5 s each)
  const before = await rowOf(a, rec);
  assert.ok(before && before.dead !== true && before.hp < full * 0.7, `"${rec}" should stand wounded before the restart: ${JSON.stringify(before)}`);

  // 2. The peer dies like a crash and comes back.
  const said = peerLines(ctx).length;
  let killed = '';
  try { killed = execSync('pgrep -x openmw | xargs -r kill -9; pgrep -x openmw | wc -l', { encoding: 'utf8' }).trim(); } catch (e) { killed = 'kill failed: ' + e.message; }
  const downAt = Date.now();
  ctx.log(`peer killed (openmw processes left: ${killed})`);
  await until(ctx, 120_000, 'the server never noticed its peer die', async () => (await holderOf(a)) === 'none');
  await until(ctx, 300_000, 'the server never restarted its peer', async () => (await holderOf(a)) !== 'none');
  ctx.log(`the world stood still for ${((Date.now() - downAt) / 1000).toFixed(1)} s`);
  await ctx.sleep(20_000); // the cell loads, the record is answered, bars and poses go out
  const lines = peerLines(ctx).slice(said).filter((l) => /stand as the server had them/.test(l));
  ctx.log(`peer: ${lines.length ? lines.map((l) => l.trim()).join(' / ') : 'no actor had to wait for its cell'}`);
  const after = await rowOf(a, rec);
  assert.ok(after && after.dead !== true, `"${rec}" is gone or dead after the restart: ${JSON.stringify(after)}`);
  assert.ok(after.hp < full * 0.7, `"${rec}" was healed by the restart: ${before.hp} hp before, ${after.hp} after (full ${full})`);
  ctx.log(`"${rec}" moved ${Math.round(Math.hypot(after.x - before.x, after.y - before.y))} u across the restart`);

  // 3. The peer's own copy: one blow of 80% of its full health kills what had about 40% left.
  await a.cmd(`hitn:${rec}:${Math.round(full * 0.8)}`);
  await until(ctx, 30_000, `one blow of ${Math.round(full * 0.8)} should kill "${rec}" (${before.hp} hp before the restart): the peer has it healed`,
    async () => (await rowOf(a, rec))?.dead === true);
  ctx.log(`ok: "${rec}" kept its wounds across the peer restart`);
}
