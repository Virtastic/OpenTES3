// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1242: EACH PLAYER'S MARK IS THEIR OWN, IN A PARTY, AND IT SURVIVES A SERVER RESTART AND A RELOG
// (OT3-1030, travel: Mark/Recall). s452 casts Mark and Recall for real with one player in one
// session. A save game kept the Mark; online it is doc.mark (backlog 155: identity.lua sends
// PlayerMark from mp.getMark, the join record gives it back to mp.setMark), and nothing had run a
// Recall after a restart or a relog, nor two players' marks side by side.
//
//   1. A and B in Seyda Neen form a party. A casts Mark (the real use key, s452's cast) where A
//      stands in -2,-9; B is moved two cells north (-2,-7, s452's far spot) and casts its own Mark
//      there. The stored records hold each player's own spot, in different cells.
//   2. A SERVER RESTART (SIGTERM; both rejoin by themselves), then A RELOGS (a fresh engine: its
//      Mark can only come from the record the restarted server read back). Both stored marks are
//      unchanged.
//   3. A is moved beside B, onto B's Mark, and casts Recall: A lands within 400 u of A's OWN mark in
//      -2,-9 (not B's, under A's feet), and stays 15 s; B, A's party member, is not moved.
//   4. B is moved beside A in -2,-9 and draws A there (B's view of A's Recall), then casts Recall:
//      B lands on B's own mark in -2,-7; A stays put.
//   5. No refusal, rubber-band, kick or implausible line naming either player; no Lua errors.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the restore puts the Mark on the fresh engine before the Recall is cast (identity.lua
//     applyPhase2's mp.setMark);
//   - a party leader's Recall offers no follow (if it does, B does not take it and is not moved).
// RETAIL DATA + managed peer + TEST_HOOKS (learnspell, setskill, setmp, setmpbase, press, stance,
// snapto, social:). Unrun at commit time. Scenario only: no client Lua or engine change, no rebake.
import assert from 'node:assert/strict';
import { RETAIL, STEP, SEYDA, partyUp, relog, seydaPair } from './_phase.mjs';
import { cellOf, dist, poseOf } from './_journey.mjs';
import { prepareCast } from './_spell.mjs';
import { markAs, nameOf, noiseFor, recordUntil, restartAndRejoin } from './_systems.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;

export const FAR = { x: -12500, y: -53100, z: 512 }, FAR_CELL = '-2,-7'; // s452's
export const MA = 1243, MB = 1244;
export const NEAR_MARK = 400;

/** OT3-627 (s452): the refill must land on the peer before the press, or the cast reads unpaid. */
async function refill(ctx, c) {
  const pool = c.mpPool || 100;
  await c.cmd('setmp:' + pool);
  await c.waitFor(`Number(String(window.omw.state.selfMagicka||"").split("/")[0]) >= ${pool - 1}`, 30_000, 'the magicka top-up reached the peer')
    .catch(async () => ctx.log(`refill: the peer still reports ${await c.eval('window.omw.state.selfMagicka')} (pool ${pool}); pressing anyway`));
}
async function pressUntil(ctx, c, ok, what, tries = 6) {
  for (let i = 0; i < tries; i++) {
    await refill(ctx, c);
    await c.cmd('press:500');
    await ctx.sleep(2_500);
    if (await ok()) return;
  }
  throw new Error(`${c.name}: ${what} did not happen after ${tries} presses`);
}
/** Mark where `c` stands; resolves with that pose (the only engine-side sign is the spent pool). */
async function castMark(ctx, c) {
  await prepareCast(c, ctx, 'mark', 'mysticism');
  const at = await poseOf(c);
  await pressUntil(ctx, c, async () => Number(String(await c.eval('window.omw.state.selfMagicka||""')).split('/')[0]) < (c.mpPool || 100) - 5,
    'the Mark cast (magicka was never spent)');
  return { ...at, cell: await cellOf(c) };
}
/** Recall; resolves once `c` stands within NEAR_MARK of `mark` in its cell. */
async function castRecall(ctx, c, mark) {
  await prepareCast(c, ctx, 'recall', 'mysticism');
  const near = `(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&String(window.omw.state.cell||"")===${JSON.stringify(mark.cell)}&&Math.hypot(p.x-(${Math.round(mark.x)}),p.y-(${Math.round(mark.y)}))<${NEAR_MARK};})()`;
  await pressUntil(ctx, c, async () => !!(await c.eval(near)), `the Recall to its own mark (${mark.cell} ${Math.round(mark.x)},${Math.round(mark.y)})`);
  return poseOf(c);
}
const markNear = (d, spot) => !!d?.mark && Math.hypot(Number(d.mark.x) - spot.x, Number(d.mark.y) - spot.y) < 64;
async function snapStand(ctx, c, spot, cell) {
  await c.cmd(`snapto:${Math.round(spot.x)},${Math.round(spot.y)},${Math.round(spot.z)}`);
  await c.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(cell)}`, 60_000, `${c.name} stands in ${cell}`);
  await ctx.sleep(3_000);
}
async function stays(ctx, c, spot, ms, what) {
  for (const until = Date.now() + ms; Date.now() < until;) {
    const p = await poseOf(c);
    assert.ok(p && dist(p, spot) < NEAR_MARK, `${what}: ${c.name} moved ${p ? Math.round(dist(p, spot)) : '?'} u (cell "${await cellOf(c)}")`);
    await ctx.sleep(1_000);
  }
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let [a, b] = await seydaPair(ctx, ['mk-a', 'mk-b']);
  const names = [nameOf(ctx, 'mk-a'), nameOf(ctx, 'mk-b')];
  for (const [c, m] of [[a, MA], [b, MB]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 120_000, `${c.name}: the peer reports the bars`);
    await markAs(c, m);
  }
  assert.equal(await cellOf(a), SEYDA, `A did not start in ${SEYDA}`);
  await partyUp(ctx, a, [[b, 'mk-b']]);

  // --- 1. two marks, two cells.
  const markA = await castMark(ctx, a);
  await snapStand(ctx, b, FAR, FAR_CELL);
  const markB = await castMark(ctx, b);
  assert.notEqual(markA.cell, markB.cell, 'the two marks are in one cell');
  for (const [m, spot, who] of [[MA, markA, 'A'], [MB, markB, 'B']]) {
    const d = await recordUntil(ctx, m, (x) => markNear(x, spot));
    assert.ok(markNear(d, spot), `${who}'s stored mark is ${JSON.stringify(d?.mark)}, cast at ${Math.round(spot.x)},${Math.round(spot.y)}`);
  }
  ctx.log(`ok: A marked ${markA.cell} ${Math.round(markA.x)},${Math.round(markA.y)}; B marked ${markB.cell} ${Math.round(markB.x)},${Math.round(markB.y)}`);

  // --- 2. a restart, then A on a fresh engine.
  await restartAndRejoin(ctx, [a, b]);
  a = await relog(ctx, a, 'mk-a');
  for (const [m, spot, who] of [[MA, markA, 'A'], [MB, markB, 'B']]) {
    const d = await recordUntil(ctx, m, (x) => markNear(x, spot), 10_000);
    assert.ok(markNear(d, spot), `${who}'s stored mark after the restart and A's relog is ${JSON.stringify(d?.mark)}`);
  }
  const noise0 = noiseFor(ctx, names).length;

  // --- 3. A recalls from B's mark: to A's own.
  await snapStand(ctx, a, { x: FAR.x + 120, y: FAR.y, z: FAR.z }, FAR_CELL);
  const bAt = await poseOf(b);
  const landedA = await castRecall(ctx, a, markA);
  ctx.log(`A recalled to ${Math.round(landedA.x)},${Math.round(landedA.y)} (${Math.round(dist(landedA, markA))} u from A's mark)`);
  await stays(ctx, a, landedA, 15_000, 'A\'s Recall was undone');
  assert.ok(dist(await poseOf(b), bAt) < NEAR_MARK && (await cellOf(b)) === FAR_CELL, `A's Recall moved B, A's party member (now in "${await cellOf(b)}")`);

  // --- 4. B, beside A, sees A there; then recalls to B's own mark.
  await snapStand(ctx, b, { x: landedA.x + 150, y: landedA.y, z: landedA.z + 16 }, markA.cell);
  const idA = String(await a.eval('window.omw.state.playerId'));
  const row = `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(idA)}]||{})`;
  await b.waitFor(`${row}.x !== undefined && Math.hypot(${row}.x-(${Math.round(landedA.x)}),${row}.y-(${Math.round(landedA.y)}))<600`, 60_000, 'B draws A where A\'s Recall put A');
  const landedB = await castRecall(ctx, b, markB);
  ctx.log(`B recalled to ${Math.round(landedB.x)},${Math.round(landedB.y)} (${Math.round(dist(landedB, markB))} u from B's mark)`);
  await stays(ctx, b, landedB, 10_000, 'B\'s Recall was undone');
  assert.ok(dist(await poseOf(a), landedA) < NEAR_MARK, 'B\'s Recall moved A');

  // --- 5. quiet.
  const noise = noiseFor(ctx, names).slice(noise0);
  assert.deepEqual(noise.map((e) => e.event), [], `the server objected to a Recall: ${JSON.stringify(noise).slice(0, 800)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: two players\' Marks stayed their own through a restart and a relog, and each Recall went to its caster\'s mark only');
}
