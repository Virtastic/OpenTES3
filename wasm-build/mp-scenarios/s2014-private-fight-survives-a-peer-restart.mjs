// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2014: A PRIVATE FIGHT GOES ON AFTER THE SIMULATOR RESTARTS (OT3-1063, finding 864). A blow at a
// townsperson makes a copy of them for the attacker alone. A restarted peer stood that copy up at the
// ORIGINAL's place, against whoever struck first, and only if that player's body was already there.
//
// The play:
//   1. A and B stand in Seyda Neen. A strikes a quest-free townsperson once: the fight forks into A's world.
//   2. A is off to another spot of the town, 700 u or more away, and the copy comes after A. B still sees the
//      original at its own place, unhurt.
//   3. The peer is killed like a crash and comes back.
//   4. On A's screen there is one of them, wounded as before, nearer to where it was than to the original's
//      place, and still fighting A. On B's screen the original is alive and unhurt.
//   5. A kills it. It is dead for A and alive for B.
//
// Needs the peer image with finding 864 (peer Lua, server) and the engine bake (TEST_HOOKS). Written, not yet run.
import assert from 'node:assert/strict';
import { toughen } from './_journey.mjs';
import { holderOf, restartPeer, until } from './_peerdown.mjs';
import { PEACEFUL, RETAIL, deadOrGoneExpr, hitUntil, pickShared, rowOf, seydaPair, srvEvents } from './_phase.mjs';

export const managedPeer = true;
export const timeoutMs = 25 * 60_000;
const flat = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
// Dry, open ground in the town (Morrowind.esm): the harness's respawn point and where three townspeople are placed.
const SPOTS = [[-12288, -69632, 87], [-13221, -70763, 85], [-12181, -71530, 98], [-14712, -71601, 110]].map(([x, y, z]) => ({ x, y, z }));
// Not Darvame Hleran, the first of PEACEFUL: she stands up on the silt strider's platform.
const TOWNSFOLK = PEACEFUL.filter((r) => r !== 'darvame hleran');

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const [a, b] = await seydaPair(ctx, ['pf-a', 'pf-b']);
  await until(ctx, 300_000, 'the server never brought its peer up', async () => (await holderOf(a)) !== 'none');

  await toughen(ctx, a, 3); // the fight goes on for three minutes; a fallen A ends it

  // 1. The blow that makes the fight private.
  const rec = await pickShared(ctx, [a, b], TOWNSFOLK);
  const home = await rowOf(b, rec);
  await a.cmd(`snapto:${Math.round(home.x + 90)},${Math.round(home.y)},${Math.round(home.z + 8)}`);
  await ctx.sleep(4_000);
  await a.cmd(`hitn:${rec}:${Math.max(3, Math.round(home.hp * 0.4))}`);
  await until(ctx, 30_000, `A's blow on "${rec}" never made a private fight`, async () => srvEvents(ctx, 'phase.fork').some((e) => e.refId === rec));
  await until(ctx, 30_000, `"${rec}" never showed A its wound`, async () => { const r = await rowOf(a, rec); return r && r.hp > 0 && r.hp < home.hp; });

  // 2. Away from the original's place, with the copy behind.
  const spot = SPOTS.filter((s) => flat(s, home) >= 700).sort((p, q) => flat(p, home) - flat(q, home))[0];
  await a.cmd(`snapto:${spot.x},${spot.y},${spot.z}`);
  const came = await until(ctx, 60_000, `"${rec}" never came after A`, async () => { const r = await rowOf(a, rec); return r && flat(r, home) > 450 ? r : null; });
  ctx.log(`"${rec}" is ${Math.round(flat(came, home))} u from the original's place with ${came.hp}/${home.hp} hp`);
  await ctx.sleep(7_000); // a snapshot (5 s)
  const before = await rowOf(a, rec);

  // 3. The peer dies and comes back.
  const { lines } = await restartPeer(ctx, a);
  const stood = lines.filter((l) => /\[mp\] variant .* (standing up|ready)/.test(l));
  ctx.log(`peer: ${stood.map((l) => l.trim()).join(' / ')}`);
  assert.ok(stood.length > 0, 'the new peer never stood the private copy up');

  // 4. The same fight for A, nothing of it for B.
  const after = await rowOf(a, rec);
  assert.ok(after && after.dead !== true, `"${rec}" is gone or dead for A: ${JSON.stringify(after)}`);
  assert.equal(after.n, 1, `A sees ${after.n} of "${rec}"`);
  assert.ok(after.hp <= before.hp + 1, `"${rec}" was healed by the restart: ${before.hp} -> ${after.hp}`);
  assert.ok(flat(after, home) > flat(after, before), `"${rec}" stands at the original's place again: ${Math.round(flat(after, before))} u from where it was, ${Math.round(flat(after, home))} u from the original's`);
  assert.equal(srvEvents(ctx, 'phase.fork').filter((e) => e.refId === rec).length, 1, 'the restart must not start a second private fight');
  const orig = await rowOf(b, rec);
  assert.ok(orig && orig.dead !== true && orig.hp >= home.hp - 1, `B's "${rec}" should be alive and unhurt: ${JSON.stringify(orig)}`);

  // 5. It ends for A alone.
  const swings = await hitUntil(ctx, a, rec, deadOrGoneExpr(rec), { dmg: Math.ceil(home.hp / 2) });
  assert.ok(swings >= 0, `A could not finish "${rec}" after the restart`);
  await ctx.sleep(3_000);
  assert.ok((await rowOf(b, rec))?.dead !== true, `"${rec}" died for B too`);
  ctx.log(`ok: the private fight with "${rec}" went on after the restart and ended for A alone`);
}
