// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s442: TWO PLAYERS TRADE WITH ONE MERCHANT THROUGH THE REAL TRADE WINDOW (OT3-404). s161 trades
// with the barter:sell: hook, which moves one item and its value by itself: the price the
// merchant offers, the Offer button, the haggle, the window closing on the trade and the
// BarterDone that follows had never run in a harness. A and B walk into Arrille's Tradehouse,
// open the Barter row from a conversation and click items into an offer (the quest bot,
// _dialogue.mjs / QUESTBOT.md).
//
// Asserted, in order:
//   1. A sells one item for the price the window shows: A's gold rises by exactly that, and
//      A's view of the merchant's purse falls.
//   2. B's view of the purse is untouched by A's sale ([economy] merchantPurse = "character":
//      each character has its own purse view; the stock is shared).
//   3. A and B each buy one of the SAME stocked item type: both pay their own price, both hold
//      one afterwards (five in stock: no race).
//   4. THE RACE: the one item A sold is the only one of its kind in the shop. A and B both put
//      it in an offer and both press Offer. Exactly one ends up with it; the other's gold is
//      back where it was before the race (the lost purchase is refunded: objects.lua
//      settleBarter after the server's "gone"), and the winner paid.
// Starting gold and the item sold are handed out with give: (not the path under test).
//
// RETAIL DATA REQUIRED (Arrille is Morrowind.esm's). Needs an engine baked with TEST_HOOKS=1
// that has mp.testDialogue (OT3-404).
import assert from 'node:assert/strict';
import { BOOT, RETAIL, STEP } from './_phase.mjs';
import { buy, countOf, goldOf, goodbye, offer, openService, purseOf, sell, talkTo } from './_dialogue.mjs';

export const bootTimeoutMs = 420_000;
const MERCHANT = 'arrille';
const SHOP = "seyda neen, arrille's tradehouse";
// Not in Arrille's pack, in no container or shelf of his shop and on none of their leveled lists
// (checked against Morrowind.esm; an iron cuirass, s161's item, is in his crate): the one A sells
// is the only one there is.
const UNIQUE = 'misc_dwrv_coin00';
const STOCKED = 'ingred_scrib_jerky_01'; // five in his own pack (restocking), none elsewhere in the shop
const PURSE = 'gold_100'; // a pile of 100: becomes 100 gold in the pack
const SETTLE_MS = 20_000; // objects.lua BARTER_SETTLE_S (10 s) plus the round trips

const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('shop-a', '', BOOT), ctx.launchClient('shop-b', '', BOOT)]);
  const outside = await cellOf(a);
  for (const c of [a, b]) {
    await c.cmd('door:enter');
    await c.waitFor(`String(window.omw.state.cell||"") !== ${JSON.stringify(outside)}`, STEP, `${c.name} went through the door`);
    assert.equal(await cellOf(c), SHOP, `${c.name}: the nearest door did not lead into Arrille's Tradehouse`);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(MERCHANT)}]`, 120_000, `${c.name} sees Arrille`);
    await c.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 120_000, `${c.name}: the shop has a holder`)
      .catch(() => ctx.log(`  (${c.name}: the shop has no holder yet: the first open seeds the stock from this client's roll)`));
    await c.cmd(`give:${PURSE}`);
    await c.cmd(`give:${PURSE}`); // 200: the race item costs more to buy than it sold for
  }
  await a.cmd(`give:${UNIQUE}`);
  // THE SERVER MUST KNOW THE PACKS before anything is sold out of them (OT3-522): a give: grant
  // has no server-seen source; only the client's acquisition report (identity.lua
  // PlayerItemAcquired, through the outbox) credits it, and [economy] refuseUnownedPuts (on by
  // default) refuses a put into the merchant's shared stock of an item the server never saw
  // arrive. A fixed 4 s let the sale outrun that report on a loaded lane; wait for the acks.
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `the server acknowledged ${c.name}'s granted gold and items`);
  }
  const goldA0 = await goldOf(a);
  const goldB0 = await goldOf(b);
  assert.ok(goldA0 >= 200 && goldB0 >= 200, `the starting gold did not arrive (A ${goldA0}, B ${goldB0})`);
  assert.equal(await countOf(a, UNIQUE), 1, 'A carries the item to sell');

  // --- 1. A sells at the shown price.
  await talkTo(ctx, a, MERCHANT, { side: 0 });
  const openA = await openService(a, 'Barter');
  const purseA0 = openA.purse;
  const put = await sell(a, UNIQUE, 1);
  assert.ok(put.price > 0, `the window offered nothing for the ${UNIQUE} (${put.price})`);
  const sold = await offer(a);
  assert.equal(sold.offered, put.price, 'the Offer button settled another figure than the window showed');
  assert.equal(sold.goldDelta, put.price, `A was paid ${sold.goldDelta}, the window showed ${put.price}`);
  assert.equal(await countOf(a, UNIQUE), 0, 'the sold item is still in A\'s pack');
  await ctx.sleep(SETTLE_MS);
  assert.equal(await goldOf(a), goldA0 + put.price, 'A\'s payment did not hold once the trade settled (the sale was refused and clawed back)');
  const purseA1 = await purseOf(a, MERCHANT);
  ctx.log(`A sold the ${UNIQUE} for ${put.price}: Arrille's purse on A ${purseA0} -> ${purseA1}`);
  assert.equal(purseA1, purseA0 - put.price, "A's view of the purse did not fall by what A was paid");

  // --- 2. B's purse view is B's own.
  await talkTo(ctx, b, MERCHANT, { side: Math.PI / 2 });
  await openService(b, 'Barter');
  await ctx.sleep(5_000); // the server's figure for B (ContainerState) has arrived
  const purseB = await purseOf(b, MERCHANT);
  ctx.log(`Arrille's purse on B: ${purseB}`);
  assert.equal(purseB, purseA0, `B sees a purse of ${purseB}: A's sale lowered it for B too (per-character purse expected ${purseA0})`);

  // --- 3. both buy one of the same stocked item.
  await openService(a, 'Barter'); // A's window closed on the sale; the conversation is still open
  const [inA, inB] = [await buy(a, STOCKED, 1), await buy(b, STOCKED, 1)];
  assert.ok(inA.price < 0 && inB.price < 0, `the ${STOCKED} cost nothing (A ${inA.price}, B ${inB.price})`);
  const [goldA1, goldB1] = [await goldOf(a), await goldOf(b)];
  const [paidA, paidB] = await Promise.all([offer(a), offer(b)]);
  assert.equal(paidA.goldDelta, inA.price, 'A paid another price than shown');
  assert.equal(paidB.goldDelta, inB.price, 'B paid another price than shown');
  await ctx.sleep(SETTLE_MS);
  assert.deepEqual([await countOf(a, STOCKED), await countOf(b, STOCKED)], [1, 1], 'both bought one of the stocked item (five in stock)');
  assert.deepEqual([await goldOf(a), await goldOf(b)], [goldA1 + inA.price, goldB1 + inB.price], 'a purchase with stock to spare was refunded or charged twice');
  ctx.log(`both bought a ${STOCKED}: A paid ${-inA.price}, B paid ${-inB.price}`);

  // --- 4. the race for the only one.
  await openService(a, 'Barter');
  await openService(b, 'Barter');
  const raceA = await buy(a, UNIQUE, 1, { allowFail: true });
  const raceB = await buy(b, UNIQUE, 1, { allowFail: true });
  assert.ok(raceA.ok, `A's trade window does not list the ${UNIQUE} A sold (${raceA.result})`);
  assert.ok(raceB.ok, `B's trade window does not list the ${UNIQUE} A sold: the sale never reached the shared stock on B (${raceB.result})`);
  const [goldA2, goldB2] = [await goldOf(a), await goldOf(b)];
  assert.ok(goldA2 >= -raceA.price && goldB2 >= -raceB.price, `not enough gold for the race (A ${goldA2}/${-raceA.price}, B ${goldB2}/${-raceB.price})`);
  await Promise.all([offer(a), offer(b)]);
  await ctx.sleep(SETTLE_MS + 5_000);
  const [hasA, hasB] = [await countOf(a, UNIQUE), await countOf(b, UNIQUE)];
  const [goldA3, goldB3] = [await goldOf(a), await goldOf(b)];
  ctx.log(`after the race: A holds ${hasA} (gold ${goldA2} -> ${goldA3}), B holds ${hasB} (gold ${goldB2} -> ${goldB3})`);
  assert.equal(hasA + hasB, 1, `the only ${UNIQUE} in the shop ended up ${hasA + hasB} times in the two packs`);
  const [winGold, winBefore, winPrice, loseGold, loseBefore] = hasA === 1
    ? [goldA3, goldA2, raceA.price, goldB3, goldB2] : [goldB3, goldB2, raceB.price, goldA3, goldA2];
  assert.equal(winGold, winBefore + winPrice, 'the winner did not pay the price shown');
  assert.equal(loseGold, loseBefore, 'the player who lost the race was not refunded');

  await goodbye(a);
  await goodbye(b);
  const errs = [a, b].flatMap((c) => c.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: two players traded with one merchant through the trade window; purses per character, the lost race refunded');
}
