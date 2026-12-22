// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1935: A FRIEND'S SUMMON DOES NOT WALL OFF THE TUNNEL (OT3-2538; OT3-1063 finding 1146). Players walk past each other (s1932),
// but whoever served another player was solid, and it walks behind its master: the third in a tunnel met it first.
//   1. ON THE SHORE. A's scamp stands still beside A. B walks straight at it: in one of six walks B's middle comes within
//      THROUGH_U of the scamp's and B ends BEYOND_U past the place where it stood.
//   2. IN ADDAMASARTUS, with Tanisie Verethi dead: A stands where she stood, B 150 u behind towards the entrance, each with a
//      summon. C walks from the entrance along that line and reaches A within 25 s.
//   3. No Lua error on any client.
// SEAMS (logged): hitn: kills Tanisie, snapto: sets everybody down. The summons are cast by the key.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a summon whose master stands still stands still too; the straight line from the entrance
// to her place is walkable (s1933 leans on it as well). Two solid bodies keep their middles about 50 u apart.
// Leg 2 cannot tell a wide tunnel from a fixed one; leg 1 is the proof of the finding.
// RETAIL DATA + managed peer + TEST_HOOKS, engine and peer with finding 1146. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, deadOrGoneExpr, hitUntil, partyUp, rowOf, seydaPair } from './_phase.mjs';
import { CAVE, enterCave, poseOf, toughen } from './_journey.mjs';
import { PETS, petOf, summoned } from './_sides.mjs';
import { SPOT } from './s1932-party-friend-does-not-block-the-way.mjs';
import { findings, seam, skipped } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const THROUGH_U = 25, BEYOND_U = 60;
const SHE = CAVE.slavers[0];

/** Samples {me, it} of a walk: how near the two middles came, and how far along the walk's line (from `from` to where it stood)
 *  the walker ended beyond that place. Pure. */
export function through(samples, from) {
  const s = samples.filter((x) => x.me && x.it);
  if (!s.length) return { near: Infinity, beyond: -Infinity };
  const near = Math.min(...s.map(({ me, it }) => Math.hypot(me.x - it.x, me.y - it.y)));
  const at = s[0].it, d = Math.hypot(at.x - from.x, at.y - from.y) || 1, me = s.at(-1).me;
  return { near, beyond: ((me.x - at.x) * (at.x - from.x) + (me.y - at.y) * (at.y - from.y)) / d };
}

async function walkAt(ctx, c, id, ms) {
  const it = await rowOf(c, id);
  if (!it) return null;
  const from = { x: it.x - 160, y: it.y };
  await c.cmd(`snapto:${Math.round(from.x)},${Math.round(from.y)},${Math.round(it.z + 8)}`);
  await ctx.sleep(2_000);
  const now = await rowOf(c, id), me = await poseOf(c);
  if (!now || !me) return null;
  await c.cmd(`face:${Math.round(now.x + (now.x - me.x) * 20)},${Math.round(now.y + (now.y - me.y) * 20)},${Math.round(now.z + 100)}`);
  await ctx.sleep(400);
  const samples = [{ me: await poseOf(c), it: await rowOf(c, id) }];
  await c.cmd(`walk:0,1,${ms}`);
  for (const end = Date.now() + ms + 1_000; Date.now() < end; await ctx.sleep(60)) samples.push({ me: await poseOf(c), it: await rowOf(c, id) });
  return through(samples, me);
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx);
  const [a, b] = await seydaPair(ctx, ['tu-a', 'tu-b']);
  const c = await ctx.launchClient('tu-c', '', BOOT);
  await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors`);
  const all = [a, b, c];
  for (const x of all) await toughen(ctx, x, 2);
  await partyUp(ctx, a, [[b, 'tu-b'], [c, 'tu-c']]);

  // --- 1. on the shore.
  for (const [i, x] of all.entries()) await x.cmd(`snapto:${SPOT.x + i * 300},${SPOT.y},${SPOT.z}`);
  await ctx.sleep(4_000);
  let best = { near: Infinity, beyond: -Infinity }, ok = false;
  for (let i = 0; i < 6 && !ok; i++) {
    const id = await summoned(ctx, a, PETS.a);
    await b.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(id)}]`, 20_000, 'B sees A\'s scamp');
    await ctx.sleep(3_000);
    const r = await walkAt(ctx, b, id, 3_500);
    if (!r) continue;
    ctx.log(`1: walk ${i + 1}: nearest ${Math.round(r.near)} u to the scamp's middle, ended ${Math.round(r.beyond)} u beyond`);
    if (r.near < best.near) best = r;
    ok = r.near < THROUGH_U && r.beyond > BEYOND_U;
  }
  if (!ok) f.add(`A's scamp stands in B's way: in six walks B came no nearer than ${Math.round(best.near)} u and ended ${Math.round(best.beyond)} u beyond`);

  // --- 2. in the cave.
  for (const x of all) await enterCave(ctx, x);
  const door = await poseOf(c);
  await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(SHE)}]`, 60_000, `A sees ${SHE}`);
  const her = await rowOf(a, SHE);
  seam(ctx, a, `kills ${SHE} by hitn:`);
  assert.ok(await hitUntil(ctx, a, SHE, deadOrGoneExpr(SHE), { budgetMs: 120_000 }) >= 0, `the setup: ${SHE} did not die`);
  const d = Math.hypot(her.x - door.x, her.y - door.y) || 1;
  const on = (u) => ({ x: her.x - (her.x - door.x) * u / d, y: her.y - (her.y - door.y) * u / d });
  for (const [x, u] of [[a, 0], [b, 150]]) { const p = on(u); await x.cmd(`snapto:${Math.round(p.x)},${Math.round(p.y)},${Math.round(her.z + 8)}`); }
  await ctx.sleep(1_500);
  await summoned(ctx, a, PETS.a);
  await summoned(ctx, b, PETS.b);
  await ctx.sleep(4_000);
  ctx.log(`2: A's ${await petOf(c, PETS.a)}, B's ${await petOf(c, PETS.b)}, ${Math.round(d)} u from the entrance`);
  const goal = await poseOf(a);
  let left = Infinity;
  for (const end = Date.now() + 25_000; Date.now() < end && left > 60;) {
    await c.cmd(`face:${Math.round(goal.x)},${Math.round(goal.y)},${Math.round(goal.z + 60)}`);
    await c.cmd('walk:0,1,700');
    await ctx.sleep(800);
    const p = await poseOf(c);
    left = Math.min(left, Math.hypot(p.x - goal.x, p.y - goal.y));
  }
  ctx.log(`2: C came within ${Math.round(left)} u of A`);
  if (left > 60) f.add(`C, last in the tunnel, came no nearer than ${Math.round(left)} u to A`);

  for (const x of all) { const errs = x.luaErrors(); if (errs.length) f.add(`${x.name}: Lua errors:\n${errs.join('\n')}`); }
  f.check('s1935 a friend\'s summon in the tunnel');
  ctx.log('PASS: nobody is shut out by a friend\'s summon');
}
