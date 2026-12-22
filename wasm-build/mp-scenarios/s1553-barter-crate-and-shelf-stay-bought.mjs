// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1553: WHAT A MERCHANT SELLS FROM ITS CRATES AND SHELVES STAYS BOUGHT (OT3-1063 findings 113, 114).
// The Barter window sells the merchant's own pack AND every container and loose item the merchant
// owns in the loaded cells (tradewindow.cpp: getContainersOwnedBy, getItemsOwnedBy). Before
// bfada8972 none of those purchases reached the server: the bought item was back in the crate or on
// the shelf at the next load of the cell, for sale (or for theft) again.
//
// Arrille (Seyda Neen, Arrille's Tradehouse; Morrowind.esm): his own pack holds only restocking
// entries (scrolls, drinks, ingredients). He owns `crate_01_iron_weapons2`, whose fixed stock holds
// the only `iron tanto` in his shop (x1), and a loose `silver staff` on the floor of the shop (one
// ref, owner arrille). Neither is in his own pack.
//
// Asserted, in order (one character, 600 gold handed out by give:):
//   1. A opens Arrille's Barter window; the iron tanto and the silver staff are both on offer
//      (the window lists the crate and the floor); A buys both and pays the window's price; the
//      trade holds once settled (no refusal clawed it back).
//   2. The client said so: '[mp] barter: N crate and M shelf purchases from arrille reported', at
//      least one of each over all such lines.
//   3. A relogs in the shop (a fresh load of the cell). A still holds one of each and the gold
//      paid stays paid.
//   4. A opens Arrille's window again: neither item is on offer (the crate's stock and the shelf
//      are as A left them). On the old code both were offered again.
//   5. A's stored record holds one of each. No Lua error.
// HOOKS: give:, gvar:, the quest bot's talk:/service:/barter: rows (_dialogue.mjs, s442, s831).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - ?start="Seyda Neen, Arrille's Tradehouse" lands in the shop, and the managed peer holds it;
//   - the quest bot's barter:buy row finds items the window lists from owned crates and the floor
//     (it reads the window's model, which holds them), and ids with a space pass through the row;
//   - the global script's print reaches the page console (logMatches).
// RETAIL DATA + managed peer + an engine baked with TEST_HOOKS=1 and bfada8972 + finding 114's
// commit. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, STEP } from './_phase.mjs';
import { buy, closeAll, countOf, goldOf, goodbye, offer, openService, talkTo } from './_dialogue.mjs';
import { countUntil, docByGlobal, relogFresh } from './_journey.mjs';
import { MARK } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

const SHOP = "Seyda Neen, Arrille's Tradehouse";
const MERCHANT = 'arrille';
const CRATE_ITEM = 'iron tanto'; // crate_01_iron_weapons2, x1
const SHELF_ITEM = 'silver staff'; // a loose ref on the shop floor, owner arrille
const ITEMS = [CRATE_ITEM, SHELF_ITEM];
const PURSE = 'gold_100';
const MARK_A = 1553;
const LABEL = 'bcs-a';
const SETTLE_MS = 20_000; // objects.lua BARTER_SETTLE_S (10 s) plus the round trips

const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));
const storedCount = (d, id) => (d?.inventory ?? []).filter((i) => String(i.id).toLowerCase() === id).reduce((n, i) => n + Number(i.n || 0), 0);

async function inShop(ctx, c) {
  assert.equal((await cellOf(c)).toLowerCase(), SHOP.toLowerCase(), `${c.name} is not in "${SHOP}"`);
  await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
  await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: the shop is simulated by the peer (puppetedActors)`);
  await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(MERCHANT)}]`, 120_000, `${c.name} sees ${MERCHANT}`);
}

/** Opens the Barter window and asks for one of each id. Returns what was listed and what it cost. */
async function tryBuy(ctx, c, ids) {
  await talkTo(ctx, c, MERCHANT);
  await openService(c, 'Barter');
  await ctx.sleep(5_000); // the server's crate rows (ContainerState) have arrived
  const listed = [], missing = [];
  let price = 0;
  for (const id of ids) {
    const r = await buy(c, id, 1, { allowFail: true });
    if (r.ok) { listed.push(id); price += r.price; } else missing.push(`${id} (${r.result})`);
  }
  return { listed, missing, price };
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }

  let a = await ctx.launchClient(LABEL, '', { ...BOOT, startCell: SHOP });
  await inShop(ctx, a);
  await a.cmd(`gvar:${MARK}:${MARK_A}`);
  for (let i = 0; i < 6; i++) await a.cmd(`give:${PURSE}`);
  await countUntil(ctx, a, 'gold_001', (n) => n >= 600, 20_000);
  await a.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, 'the server acknowledged the granted gold');

  // --- 1. Both are on offer; A buys both.
  const first = await tryBuy(ctx, a, ITEMS);
  assert.deepEqual(first.missing, [], `${MERCHANT}'s window did not offer the crate's and the floor's items`);
  const g0 = await goldOf(a);
  const done = await offer(a);
  assert.equal(done.goldDelta, first.price, `A paid ${done.goldDelta}, the window showed ${first.price}`);
  await ctx.sleep(SETTLE_MS);
  assert.equal(await goldOf(a), g0 + first.price, 'the purchase did not hold once the trade settled (refused and refunded)');
  await goodbye(a);
  for (const id of ITEMS) assert.equal(await countOf(a, id), 1, `A holds ${id} after buying it`);
  const goldPaid = await goldOf(a);
  ctx.log(`ok: A bought ${ITEMS.join(' and ')} for ${-first.price} gold`);

  // --- 2. The client reported both (finding 113).
  // OT3-1574: summed over every report line. Proof run f694ab05 saw two ContainerOpen +
  // ContainerOpRequest pairs for the crate 47 ms apart at the close (two reports, or one and a
  // resend) and no line matching '1 crate and 1 shelf'; the client log was not kept, so a failure
  // now prints every report line and every Lua error the page logged.
  const said = a.logMatches(/\[mp\] barter: \d+ crate and \d+ shelf purchases from arrille reported/i);
  const sum = (re) => said.reduce((n, l) => n + Number((l.match(re) || [])[1] || 0), 0);
  const crates = sum(/barter: (\d+) crate/i), shelves = sum(/and (\d+) shelf/i);
  const why = () => `report lines ${JSON.stringify(said)}; barter/owned lines ${JSON.stringify(a.logMatches(/\[mp\] barter|ownedSources|barterClose/i).slice(-12))}; errors ${JSON.stringify(a.logMatches(/error|traceback/i).slice(-8))}`;
  assert.ok(crates >= 1, `the client never reported the crate purchase (${why()})`);
  assert.ok(shelves >= 1, `the client never reported the shelf purchase (${why()})`);
  ctx.log(`client reports: ${JSON.stringify(said)}`);

  // --- 3. A relog: a fresh load of the cell.
  a = await relogFresh(ctx, a, LABEL, { ...BOOT, startCell: SHOP });
  await inShop(ctx, a);
  for (const id of ITEMS) assert.equal(await countOf(a, id), 1, `after the relog A holds ${await countOf(a, id)} ${id}`);
  assert.equal(await goldOf(a), goldPaid, 'after the relog the gold paid came back or went again');

  // --- 4. Neither is for sale again.
  const again = await tryBuy(ctx, a, ITEMS);
  await closeAll(a);
  assert.deepEqual(again.listed, [], `after the relog ${MERCHANT} offered ${again.listed.join(', ')} again: the purchase never left the crate or the shelf (finding 113)`);
  ctx.log('ok: after the relog the crate and the shelf are as A left them');

  // --- 5. The stored record.
  await ctx.sleep(5_000);
  const doc = await docByGlobal(ctx, MARK, MARK_A);
  assert.ok(doc, `A's stored record (${MARK} = ${MARK_A}) was not found`);
  for (const id of ITEMS) assert.equal(storedCount(doc, id), 1, `A's stored ${id} is ${storedCount(doc, id)}`);
  const errs = a.luaErrors();
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: a purchase from a merchant\'s crate and shelf stayed bought across a relog');
}
