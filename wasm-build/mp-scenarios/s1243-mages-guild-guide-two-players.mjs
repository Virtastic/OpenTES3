// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1243: TWO PLAYERS TAKE THE MAGES GUILD GUIDE, EACH ON THEIR OWN FARE, AND ARE STILL THERE AFTER
// A RELOG AND A SERVER RESTART (OT3-1030, travel: the Mages Guild guide). s181/s407/s435 cover the
// silt strider, s456/s465 the boat; both leave from and land OUTDOORS. The guild guide is the
// game's one interior-to-interior Travel service (Morrowind.esm: Masalinie Merian, class Guild
// Guide, in Balmora, Guild of Mages, lists Ald-ruhn, Vivec, Sadrith Mora (Wolverine Hall) and
// Caldera guild halls by DODT/DNAM), so the trip changes interiors in one step with no door and no
// exterior in between, and the destination hall must come back from the record as an interior.
//
//   1. A and B in Balmora, Guild of Mages with 300 gold each (the server has seen it).
//   2. A takes Masalinie's Travel row to "Caldera, Guild of Mages": A lands in that hall, pays the
//      fare the window showed (the row's price); B did not move and paid nothing.
//   3. B takes the same row: lands in the same hall, pays its own fare; A's gold does not move.
//   4. B draws A in the Caldera hall (B's puppet of A within 2000 u of B), both still there 10 s on.
//   5. A RELOGS: A comes back in the Caldera hall, gold as it was.
//   6. A SERVER RESTART (SIGTERM; both rejoin by themselves): both still in the Caldera hall,
//      gold as it was, on the engines and in the stored records.
//   7. A takes Emelia Duronia (Caldera's guide) back to Balmora's hall and pays a second fare; B
//      stays in Caldera.
//   8. No refusal, anomaly (an unpaid fare: merchant_gold_anomaly), rubber-band or kick naming
//      either player; no Lua errors.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - a ?start= into the Balmora hall puts the character within reach of Masalinie (talkTo snaps);
//   - the Travel window names each hall by its cell name (the bot's travel:<name> matches the
//     button's Destination string); a non-member is served (vanilla: a guide serves anyone);
//   - the managed peer holds the Caldera hall once a player is in it (the guide is the peer's).
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, give:, gvar:). Unrun at commit time.
// Scenario only: no client Lua or engine change, no rebake.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { STEP, GOLD, cellOf, dist, inCellExpr, poseOf, relogFresh, waitInCell } from './_journey.mjs';
import { closeAll, dialogueOf, goldOf, goodbye, openService, talkTo, travelTo } from './_dialogue.mjs';
import { invCount, markAs, nameOf, noiseFor, recordUntil, restartAndRejoin } from './_systems.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;

export const HALL = 'Balmora, Guild of Mages', GUIDE = 'masalinie merian';
export const DEST = 'Caldera, Guild of Mages', DEST_GUIDE = 'emelia duronia';
export const MA = 1245, MB = 1246;
const SETTLE_MS = 12_000; // the fare's purse op and the 2 s inventory beat

/** The row's price as the Travel window shows it ("<price>:<cell name>", the bot's mirror). */
export function fareOf(destinations, name) {
  const row = (destinations ?? []).find((d) => String(d.name).toLowerCase() === String(name).toLowerCase());
  return row ? Number(row.price) : NaN;
}

/** Talk to `guide`, open Travel, take the row named `dest`; resolves with the fare shown. */
async function ride(ctx, c, guide, dest, side = 0) {
  await talkTo(ctx, c, guide, { side });
  await openService(c, 'Travel');
  const rows = (await dialogueOf(c))?.destinations ?? [];
  const fare = fareOf(rows, dest);
  assert.ok(fare > 0, `${c.name}: ${guide}'s Travel window has no priced row "${dest}": ${JSON.stringify(rows)}`);
  await travelTo(c, dest);
  await goodbye(c).catch(() => {});
  await closeAll(c);
  return fare;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: HALL };
  let a = await ctx.launchClient('gg-a', '', boot);
  const b = await ctx.launchClient('gg-b', '', boot);
  const names = [nameOf(ctx, 'gg-a'), nameOf(ctx, 'gg-b')];

  // --- 1. in the Balmora hall, with gold the server has seen.
  for (const [c, m] of [[a, MA], [b, MB]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await markAs(c, m);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(GUIDE)}]`, 180_000, `${c.name} sees ${GUIDE} (cell "${await cellOf(c)}")`);
    for (let i = 0; i < 3; i++) await c.cmd('give:gold_100');
  }
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `the server acknowledged ${c.name}'s gold`);
  }
  const g0 = { a: await goldOf(a), b: await goldOf(b) };
  assert.ok(g0.a >= 300 && g0.b >= 300, `the gold did not arrive (A ${g0.a}, B ${g0.b})`);
  const startB = await poseOf(b);

  // --- 2. A rides.
  const fareA = await ride(ctx, a, GUIDE, DEST, 0);
  await waitInCell(a, DEST, STEP, `A arrives in ${DEST}`);
  await ctx.sleep(SETTLE_MS);
  assert.equal(await goldOf(a), g0.a - fareA, `A paid ${g0.a - await goldOf(a)}, the window showed ${fareA}`);
  assert.equal(await goldOf(b), g0.b, 'B paid for A\'s trip');
  assert.ok(await b.eval(inCellExpr(HALL)) && dist(await poseOf(b), startB) < 600, `A's trip moved B (cell "${await cellOf(b)}")`);
  ctx.log(`ok: A took the guide to ${DEST} for ${fareA}`);

  // --- 3. B rides.
  const goldA1 = await goldOf(a);
  const fareB = await ride(ctx, b, GUIDE, DEST, Math.PI);
  await waitInCell(b, DEST, STEP, `B arrives in ${DEST}`);
  await ctx.sleep(SETTLE_MS);
  assert.equal(await goldOf(b), g0.b - fareB, `B paid ${g0.b - await goldOf(b)}, the window showed ${fareB}`);
  assert.equal(await goldOf(a), goldA1, 'B\'s trip changed A\'s gold');

  // --- 4. together in Caldera.
  const idA = String(await a.eval('window.omw.state.playerId'));
  const row = `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(idA)}]||{})`;
  await b.waitFor(`${row}.x !== undefined`, 120_000, 'B draws A in the Caldera hall');
  const seen = JSON.parse(await b.eval(`JSON.stringify(${row})`));
  assert.ok(dist(seen, await poseOf(b)) < 2000, `B's puppet of A is ${Math.round(dist(seen, await poseOf(b)))} u from B`);
  await ctx.sleep(10_000);
  for (const c of [a, b]) assert.ok(await c.eval(inCellExpr(DEST)), `${c.name} was pulled out of ${DEST} (cell "${await cellOf(c)}")`);
  const want = { a: await goldOf(a), b: await goldOf(b) };
  for (const [m, g, who] of [[MA, want.a, 'A'], [MB, want.b, 'B']]) {
    const d = await recordUntil(ctx, m, (x) => invCount(x, GOLD) === g);
    assert.equal(invCount(d, GOLD), g, `${who}'s stored gold is ${invCount(d, GOLD)}, the engine ${g}`);
  }
  ctx.log(`ok: both in ${DEST}, B draws A; fares ${fareA} and ${fareB}`);

  // --- 5. A relogs (no start cell: where the record says).
  a = await relogFresh(ctx, a, 'gg-a', BOOT);
  await waitInCell(a, DEST, STEP, `A comes back in ${DEST} after the relog`);
  assert.equal(await goldOf(a), want.a, 'A\'s gold after the relog');

  // --- 6. the server restarts.
  await restartAndRejoin(ctx, [a, b]);
  for (const [c, g] of [[a, want.a], [b, want.b]]) {
    await waitInCell(c, DEST, STEP, `${c.name} is still in ${DEST} after the restart`);
    assert.equal(await goldOf(c), g, `${c.name}'s gold after the restart`);
  }
  ctx.log('ok: the trip and the fares held through a relog and a restart');

  // --- 7. A rides home; B stays.
  const goldA2 = await goldOf(a);
  const fareHome = await ride(ctx, a, DEST_GUIDE, HALL, 0);
  await waitInCell(a, HALL, STEP, `A arrives back in ${HALL}`);
  await ctx.sleep(SETTLE_MS);
  assert.equal(await goldOf(a), goldA2 - fareHome, `the way home cost ${goldA2 - await goldOf(a)}, the window showed ${fareHome}`);
  assert.ok(await b.eval(inCellExpr(DEST)), `A's trip home moved B (cell "${await cellOf(b)}")`);

  // --- 8. quiet.
  const noise = noiseFor(ctx, names);
  assert.deepEqual(noise.map((e) => e.event), [], `the server objected to a guild guide trip: ${JSON.stringify(noise).slice(0, 800)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: two players took the Mages Guild guide on their own fares, met in the far hall, kept it through a relog and a restart, and one rode home');
}
