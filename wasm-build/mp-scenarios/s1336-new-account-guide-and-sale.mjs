// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1336: TWO NEW ACCOUNTS ON PROBATION, AS ON THE LIVE SERVER: ONE PAYS THE MAGES GUILD GUIDE, THE
// OTHER SELLS (OT3-1063: the live log of release 3c, findings 009, 023 and 030; OT3-1102). Every
// harness scenario runs with probationHours = 0 (mp-harness.mjs), so no scenario had ever played a
// new account's first day, the state every live player starts in: on 2026-12-01 a new player could
// not sell a single item (26 puts refused, finding 030). OT3-1102 (DECISIONS-V2, delegated
// 2026-12-01) lifted that blanket block: a new account sells and drops from its first minute, and
// its sales are watched instead (world.new_account_sale, observe only). Here [limits]
// probationHours = 24 is set back (last writer wins), so both characters are what a real first-day
// player is.
//
//   1. A and B in Balmora, Guild of Mages with 300 gold each; both on probation (chat only now).
//   2. A (new account) takes Masalinie Merian's Travel row to "Caldera, Guild of Mages": A lands there
//      and pays exactly the row's price; no merchant_gold_refused, contain.* or anomaly names A.
//   3. B (new account) sells three ingredients to Ajira through the REAL Barter window (the bot's
//      barter:sell + Offer). The sale LANDS: no contain.put_refused, the three ingredients leave B's
//      pack, B is paid exactly what the Offer settled, Ajira's purse as B sees it fell by as much,
//      no merchant_gold_refused names B, and the server logged world.new_account_sale for B (the
//      OT3-1102 watch) with no world.new_account_sales_high (far under the threshold).
//   4. B's pack and gold are the same in the stored record; A's gold too.
//   5. No refusal, no anomaly, no contain.*, no Lua errors.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - serverRules' probationHours = 24 reaches the direct testhost (mp-harness.mjs: "a scenario
//     that tests probation sets it back in its own [limits]");
//   - Ajira buys the ingredients given here (her AIDT: Ingredients) at a price above 0 each.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, give:, countof:). Unrun at commit time.
// Needs the peer (server) built with OT3-1102; no client Lua change.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { STEP, GOLD, cellOf, srvMatching, waitInCell } from './_journey.mjs';
import { closeAll, countOf, dialogueOf, goldOf, goodbye, offer, openService, purseOf, sell, talkTo, travelTo } from './_dialogue.mjs';
import { invCount, markAs, nameOf, noiseFor, recordUntil } from './_systems.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
// A real first day: the harness's own probationHours = 0 is set back (last writer wins).
export const serverRules = '\n[limits]\nprobationHours = 24\n';

export const HALL = 'Balmora, Guild of Mages', GUIDE = 'masalinie merian', DEST = 'Caldera, Guild of Mages';
export const BUYER = 'ajira';
export const WARES = ['ingred_marshmerrow_01', 'ingred_scales_01', 'ingred_kwama_cuttle_01'];
export const MA = 1336, MB = 1337;
const SETTLE_MS = 12_000;
const PURSE_MS = 5_000; // the server's purse for this character (ContainerState) has arrived (s442)

/** The row's price as the Travel window shows it. */
export function fareOf(destinations, name) {
  const row = (destinations ?? []).find((d) => String(d.name).toLowerCase() === String(name).toLowerCase());
  return row ? Number(row.price) : NaN;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: HALL };
  const a = await ctx.launchClient('na-a', '', boot);
  const b = await ctx.launchClient('na-b', '', boot);
  const names = [nameOf(ctx, 'na-a'), nameOf(ctx, 'na-b')];

  // --- 1. in the hall, gold and wares the server has seen.
  for (const [c, m] of [[a, MA], [b, MB]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await markAs(c, m);
    for (let i = 0; i < 3; i++) await c.cmd('give:gold_100');
  }
  for (const w of WARES) await b.cmd(`give:${w}`);
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `the server acknowledged ${c.name}'s grants`);
  }
  const g0 = { a: await goldOf(a), b: await goldOf(b) };
  assert.ok(g0.a >= 300 && g0.b >= 300, `the gold did not arrive (A ${g0.a}, B ${g0.b})`);

  // --- 2. A, a new account, pays the guide.
  await talkTo(ctx, a, GUIDE);
  await openService(a, 'Travel');
  const fare = fareOf((await dialogueOf(a))?.destinations, DEST);
  assert.ok(fare > 0, `Masalinie's Travel window has no priced row "${DEST}"`);
  await travelTo(a, DEST);
  await goodbye(a).catch(() => {});
  await closeAll(a);
  await waitInCell(a, DEST, STEP, `A (on probation) arrives in ${DEST}`);
  await ctx.sleep(SETTLE_MS);
  assert.equal(await goldOf(a), g0.a - fare, `A paid ${g0.a - await goldOf(a)}, the window showed ${fare}`);
  const aNoise = noiseFor(ctx, [names[0]], /refus|anomal|^contain\./i);
  assert.deepEqual(aNoise.map((e) => e.event), [], `a new account's guide fare was objected to: ${JSON.stringify(aNoise).slice(0, 600)}`);
  ctx.log(`ok: A, on probation, rode to ${DEST} for ${fare}`);

  // --- 3. B, a new account, sells: the sale lands (OT3-1102) and is watched.
  const before = {};
  for (const w of WARES) before[w] = await countOf(b, w);
  await talkTo(ctx, b, BUYER);
  await openService(b, 'Barter');
  await ctx.sleep(PURSE_MS);
  const purse0 = await purseOf(b, BUYER);
  assert.ok(Number.isFinite(purse0) && purse0 > 0, `Ajira's purse as B sees it is ${purse0}`);
  for (const w of WARES) await sell(b, w, 1);
  const r = await offer(b);
  const paid = Number(r.goldDelta);
  ctx.log(`  (B's offer: goldDelta ${r.goldDelta})`);
  assert.ok(paid > 0, `B was offered nothing for three ingredients (${r.goldDelta})`);
  await ctx.sleep(SETTLE_MS);
  const refused = srvMatching(ctx, /^contain\.put_refused$/).filter((e) => e.player === names[1]);
  assert.deepEqual(refused, [], `B's sale was contained (OT3-1102 lifted that): ${JSON.stringify(refused).slice(0, 400)}`);
  assert.equal(await goldOf(b), g0.b + paid, `B's gold after the sale is ${await goldOf(b)}, expected ${g0.b} + ${paid}`);
  for (const w of WARES) assert.equal(await countOf(b, w), before[w] - 1, `${w} is still in B's pack`);
  // The purse is read from Ajira's window, still open on the same conversation (bot:disp: reports
  // the purse of the NPC the bot is talking to); the figure is the server's for B (ContainerState,
  // merchantPurse = "character").
  await openService(b, 'Barter');
  await ctx.sleep(PURSE_MS);
  const purse1 = await purseOf(b, BUYER);
  ctx.log(`  (Ajira's purse on B: ${purse0} before, ${purse1} after)`);
  await goodbye(b).catch(() => {});
  await closeAll(b);
  assert.equal(purse1, purse0 - paid, 'Ajira\'s purse as B sees it did not fall by what B was paid');
  const gold = srvMatching(ctx, /^world\.merchant_gold_refused$/).filter((e) => e.by === names[1]);
  assert.deepEqual(gold, [], `the sale's purse op was refused against B: ${JSON.stringify(gold)}`);
  const watched = srvMatching(ctx, /^world\.new_account_sale$/).filter((e) => e.by === names[1]);
  assert.ok(watched.length >= 1, 'the OT3-1102 watch logged no world.new_account_sale for B');
  const high = srvMatching(ctx, /^world\.new_account_sales_high$/).filter((e) => e.by === names[1]);
  assert.deepEqual(high, [], 'three ingredients were noted as a high first-day sales total');
  ctx.log(`ok: B, on probation, sold to Ajira for ${paid} (watched: total ${watched.at(-1)?.total})`);

  // --- 4. the records.
  const da = await recordUntil(ctx, MA, (x) => invCount(x, GOLD) === g0.a - fare);
  assert.equal(invCount(da, GOLD), g0.a - fare, 'A\'s stored gold');
  const db = await recordUntil(ctx, MB, (x) => invCount(x, GOLD) === g0.b + paid && WARES.every((w) => invCount(x, w) === before[w] - 1));
  assert.equal(invCount(db, GOLD), g0.b + paid, 'B\'s stored gold');
  for (const w of WARES) assert.equal(invCount(db, w), before[w] - 1, `B's stored ${w}`);

  // --- 5. quiet.
  const noise = noiseFor(ctx, names, /refus|rubber|kick|anomal|implausible|^contain\.|sales_high/i);
  assert.deepEqual(noise.map((e) => e.event), [], `the server objected: ${JSON.stringify(noise).slice(0, 800)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: on probation, A paid the guide (${fare}) and B sold to Ajira for ${paid} (cell A "${await cellOf(a)}")`);
}
