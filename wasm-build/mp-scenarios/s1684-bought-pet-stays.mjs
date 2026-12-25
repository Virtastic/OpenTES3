// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1684 (OT3-1063 findings 270 and 271): A PET BOUGHT FROM RERLAS MON IS THE BUYER'S, AND STAYS.
//
// Rerlas Mon (Mournhold, MS_BadPets "selling off") sells rat_pack_rerlas (100 gold), rat_rerlas and
// scrib_rerlas with a dialogue PlaceAtPC; each creature record carries a built-in AI_F of "player"
// (Tribunal.esm). With [sharing] privateScriptSpawns the peer places it as A's private spawn.
//   1. A's client reports its puppet's record follow and the server FILES the claim for A
//      (finding 271: it was refused, "follow claim without the conversation", because the
//      conversation was with Rerlas Mon, not the pet); the peer starts Follow on A's avatar.
//   2. B, beside A and not in A's party, never builds the pet.
//   3. Past the private-spawn TTL (OMW_PRIVATE_SPAWN_TTL_MS = 20 s here, 15 min live) the pet is
//      not swept (finding 270: world.private_spawn_removed why=timeout).
//   4. A relogs: the pet is not swept as owner_left, and A's new session builds it again.
// Not covered: storing an item in the pack rat (chest:adopt only adopts a Container, not a
// companion actor's share); that leg needs a test hook first.
// The PlaceAtPC is the scriptspawn: test hook (what the PlaceAtPC note sends, s345), in a
// peer-held exterior, so the scenario does not depend on reaching Mournhold.
import assert from 'node:assert/strict';
import { srvEvents } from './_phase.mjs';
import { relogFresh } from './_journey.mjs';

const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 12 * 60_000;
const TTL_MS = 20_000;
export const serverEnv = () => ({ OMW_PRIVATE_SPAWN_TTL_MS: String(TTL_MS) });
const SPOT = '-12288,-69632,87'; // Seyda Neen's dry spawn point (s123): nothing hostile within 3400 u for the three minutes A stands here
const RECORD = 'rat_pack_rerlas';
const count = async (c) => Object.values(JSON.parse(await c.eval('window.omw.state.netObjects||"{}"')))
  .filter((r) => String(r).toLowerCase() === RECORD).length;
const want = (n) => `Object.values(JSON.parse(window.omw.state.netObjects||"{}")).filter((r) => String(r).toLowerCase() === ${JSON.stringify(RECORD)}).length >= ${n}`;
const removed = (ctx) => srvEvents(ctx, 'world.private_spawn_removed', 1e9).filter((e) => String(e.recordId ?? '').toLowerCase() === RECORD);

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let [a, b] = await Promise.all([ctx.launchClient('pet-a', '', BOOT), ctx.launchClient('pet-b', '', BOOT)]);
  for (const c of [a, b]) await c.cmd('snapto:' + SPOT);
  await a.waitFor('Number(window.omw.state.actorCount||0) > 0', 120_000, 'A sees cell actors');
  const base = { a: await count(a), b: await count(b) };
  const removed0 = removed(ctx).length;

  // Beat 1: the pet is placed for A, and A's claim on it is filed.
  await a.cmd('scriptspawn:' + RECORD);
  await a.waitFor(want(base.a + 1), 60_000, 'A built her pack rat');
  await a.waitFor('/^sent:/.test(window.omw.state.followClaim||"")', 30_000, 'A: the pet\'s record follow went out as a claim');
  const claims = () => srvEvents(ctx, 'actor.follow_claim', 1e9).filter((e) => e.follow !== null && e.by === undefined);
  for (const until = Date.now() + 15_000; !claims().length && Date.now() < until;) await ctx.sleep(500);
  const dropped = srvEvents(ctx, 'actor.dropped', 1e9).filter((e) => e.why === 'follow claim without the conversation');
  assert.ok(claims().length, `the server filed no follow claim for A's pet (finding 271); dropped: ${JSON.stringify(dropped.slice(-2))}`);
  const petKey = claims()[claims().length - 1].key;
  ctx.log(`A's pet ${petKey} follows A (claim filed)`);

  // Beat 2: B, beside A and not in A's party, never sees it.
  await ctx.sleep(5_000);
  assert.equal((await count(b)) - base.b, 0, 'B (not in A\'s party) was shown A\'s pet');

  // Beat 3: past the TTL (plus the 2 s sweep), the pet is still A's.
  await ctx.sleep(TTL_MS + 10_000);
  const gone1 = removed(ctx).slice(removed0);
  assert.equal(gone1.length, 0, `A's pet was swept past the TTL (finding 270): ${JSON.stringify(gone1)}`);
  assert.equal((await count(a)) - base.a, 1, 'A no longer has her pack rat after the TTL');

  // Beat 4: A relogs; the pet is not swept as owner_left and comes back on A's new session.
  a = await relogFresh(ctx, a, 'pet-a', BOOT);
  await a.cmd('snapto:' + SPOT);
  await a.waitFor(want(1), 120_000, 'A\'s new session built her pack rat again');
  const gone2 = removed(ctx).slice(removed0);
  assert.equal(gone2.length, 0, `A's pet was swept at the relog (finding 270): ${JSON.stringify(gone2)}`);
  assert.equal((await count(b)) - base.b, 0, 'B was shown A\'s pet after the relog');
  ctx.log(`PASS: ${RECORD} placed for A, claim filed, B never saw it, kept past a ${TTL_MS / 1000} s TTL and A's relog`);
}
