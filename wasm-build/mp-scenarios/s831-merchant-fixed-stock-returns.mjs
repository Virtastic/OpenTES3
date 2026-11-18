// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s831: A MERCHANT'S ONE-OF STOCK COMES BACK FOR THE NEXT CHARACTER, AND ONLY ONCE (OT3-640).
// In one shared world, a merchant's fixed (non-restocking) entries were sold once for everyone:
// only the record's restocking entries ever came back (OT3-126). The rule that shipped (84b14df5,
// DECISIONS-V2 "OT3-640") is NOT a per-character stock view. The merchant's first-seen fixed stock
// stays shared, and each item that went short comes back [economy] fixedStockRestockHours game
// hours after the sale (world clock), never past the first-seen count.
//
// WHY NOT ARRILLE (the ticket's example): his own pack holds only restocking entries. His
// weapons and armour are in crates and on shelves he owns, which are per-character container
// views already (OT3-82). Dorisa Darvel, the Balmora bookseller, carries six one-of books in her
// own pack (Morrowind.esm NPCO count 1, value 3 each: bk_great_houses and five bk_guide_to_*),
// plus one restocking book (bk_ChroniclesNchuleft, -1). Her clothes are worn and not for sale.
//
// SERVER CONFIG: fixedStockRestockHours = 2 at the shipped clock (scale 30: 2 game hours = 240 s
// real), so the return happens inside one run; the rule is the same at the default 72.
//
// Asserted, in order (A and B in her shop, each with 200 gold handed out by give:):
//   1. A buys all six one-of books through the real trade window (the quest bot, s442): one each
//      in A's pack, paid at the window's price.
//   2. A logs out. A's stored record (players.db) holds exactly what A's pack held: one of each
//      book, the same gold. Nothing is duplicated.
//   3. B, a new character, opens the same barter window before the timer. The books A bought are
//      not on offer: the sale was real for the shared stock, and nothing came back early.
//   4. Once the 2 game hours have passed, B opens the window again and buys every one of the six
//      books. That is the same starting stock A found.
//   5. A's stored record still holds one of each (the return minted into the merchant's stock,
//      not into A's pack), and B holds one of each.
// HOOKS: give: (the gold), gvar: (the record marker), the quest bot's talk:/service:/barter:
// rows (_dialogue.mjs, s442). ?start= puts both in the shop.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - ?start="Balmora, Dorisa Darvel: Bookseller" lands in her shop, and the managed peer holds it;
//   - the quest bot's barter:buy row lists every book of her own pack (s442 bought from Arrille's
//     pack the same way);
//   - the return lands at the next open after the timer (restockFixedStock runs on the open).
// RETAIL DATA + managed peer + an engine baked with TEST_HOOKS=1 (mp.testDialogue). Unrun at
// commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, STEP } from './_phase.mjs';
import { buy, closeAll, countOf, goldOf, goodbye, offer, openService, talkTo } from './_dialogue.mjs';
import { countUntil, docByGlobal, hasExpr, pick } from './_journey.mjs';
import { MARK } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const RESTOCK_H = 2, SCALE = 30;
export const serverRules = `[economy]\nfixedStockRestockHours = ${RESTOCK_H}\n[time]\nscale = ${SCALE}`;

const SHOP = 'Balmora, Dorisa Darvel: Bookseller';
const MERCHANT = 'dorisa darvel';
const BOOKS = ['bk_great_houses', 'bk_guide_to_ald_ruhn', 'bk_guide_to_balmora', 'bk_guide_to_sadrithmora',
  'bk_guide_to_vivec', 'bk_guide_to_vvardenfell'];
const PURSE = 'gold_100';
const MARKS = [831, 832];
const SETTLE_MS = 20_000; // objects.lua BARTER_SETTLE_S (10 s) plus the round trips
const RESTOCK_MS = (RESTOCK_H * 3600 / SCALE) * 1000;

const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));
const storedCount = (d, id) => (d?.inventory ?? []).filter((i) => String(i.id).toLowerCase() === id).reduce((n, i) => n + Number(i.n || 0), 0);

async function enter(ctx, label, mark) {
  const c = await ctx.launchClient(label, '', { ...BOOT, startCell: SHOP });
  assert.equal((await cellOf(c)).toLowerCase(), SHOP.toLowerCase(), `${c.name} did not start in "${SHOP}"`);
  await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
  await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: the shop is simulated by the peer (puppetedActors)`);
  await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(MERCHANT)}]`, 120_000, `${c.name} sees ${MERCHANT}`);
  await c.cmd(`gvar:${MARK}:${mark}`);
  await c.waitFor(hasExpr('globalVars', MARK, mark), STEP, `${c.name}: marker global set`);
  await c.cmd(`give:${PURSE}`);
  await c.cmd(`give:${PURSE}`);
  // OT3-640: give: is asynchronous (player.lua sends mpGrantItem; the gold lands frames later),
  // so wait for the PACK first: on d28601ee try 2 the outbox read 0 before the acquisition was even
  // queued and the count ran before the gold (the server logged it 2 s later). Then the acks.
  await countUntil(ctx, c, 'gold_001', (n) => n >= 200, 20_000);
  // The server must have seen the gold arrive before it pays for anything (OT3-522, s442).
  await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `the server acknowledged ${c.name}'s granted gold`);
  assert.ok((await goldOf(c)) >= 200, `${c.name}: the starting gold did not arrive`);
  return c;
}

/** Puts every book of `ids` the window lists into one offer and presses Offer. Returns the ids
 *  that were on offer, the ids that were not, and the gold paid. */
async function buyAll(ctx, c, ids) {
  await talkTo(ctx, c, MERCHANT);
  await openService(c, 'Barter');
  await ctx.sleep(5_000); // the server's stock (ContainerState) has arrived on this window
  const listed = [], missing = [];
  let price = 0;
  for (const id of ids) {
    const r = await buy(c, id, 1, { allowFail: true });
    if (r.ok) { listed.push(id); price += r.price; } else missing.push(`${id} (${r.result})`);
  }
  // Nothing on offer: the Barter window is still up, and goodbye needs the Dialogue window
  // (questbot steps.bye: no-dialogue, d28601ee try 1). Close every window instead.
  if (listed.length === 0) { await closeAll(c); return { listed, missing, paid: 0 }; }
  const g0 = await goldOf(c);
  const done = await offer(c);
  assert.equal(done.goldDelta, price, `${c.name} paid ${done.goldDelta}, the window showed ${price}`);
  await ctx.sleep(SETTLE_MS);
  assert.equal(await goldOf(c), g0 + price, `${c.name}'s purchase did not hold once the trade settled (refused and clawed back)`);
  await goodbye(c);
  return { listed, missing, paid: -price };
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }

  // --- 1. A buys the whole one-of stock.
  const a = await enter(ctx, 'fs-a', MARKS[0]);
  const boughtA = await buyAll(ctx, a, BOOKS);
  assert.deepEqual(boughtA.missing, [], `${MERCHANT}'s first window did not offer all her one-of books`);
  const soldAt = Date.now();
  const packA = {};
  for (const id of [...BOOKS, 'gold_001']) packA[id] = await countOf(a, id);
  for (const id of BOOKS) assert.equal(packA[id], 1, `A holds ${packA[id]} ${id} after buying one`);
  ctx.log(`ok: A bought all six books for ${boughtA.paid} gold`);

  // --- 2. A logs out; the stored record is A's pack, nothing more.
  a.close();
  await ctx.sleep(5_000);
  const docA = await docByGlobal(ctx, MARK, MARKS[0]);
  assert.ok(docA, `A's stored record (${MARK} = ${MARKS[0]}) was not found`);
  for (const id of [...BOOKS, 'gold_001']) {
    assert.equal(storedCount(docA, id), packA[id], `A's stored ${id} is ${storedCount(docA, id)}, A's pack held ${packA[id]}`);
  }

  // --- 3. B, before the timer: the sale held for the shared stock.
  const b = await enter(ctx, 'fs-b', MARKS[1]);
  const early = Date.now() - soldAt;
  if (early < RESTOCK_MS - 30_000) {
    const before = await buyAll(ctx, b, [BOOKS[0]]);
    assert.deepEqual(before.listed, [], `${BOOKS[0]} was on offer to B ${Math.round(early / 1000)} s after A bought the only one (the return is due after ${RESTOCK_MS / 1000} s): stock came back early or the sale never left the shared stock`);
    ctx.log(`ok: ${Math.round(early / 1000)} s after A's purchase B finds no ${BOOKS[0]}`);
  } else ctx.log(`WARN: B was in the shop ${Math.round(early / 1000)} s after the sale, too close to the return to check its absence`);

  // --- 4. After the timer: the same starting stock, for B.
  const wait = soldAt + RESTOCK_MS + 20_000 - Date.now();
  if (wait > 0) { ctx.log(`waiting ${Math.round(wait / 1000)} s for ${RESTOCK_H} game hours at scale ${SCALE}`); await ctx.sleep(wait); }
  // The return is minted at the first open past the timer; the clock is the server's, so allow
  // two more opens a minute apart. Only what is still unbought is asked for each time.
  let left = [...BOOKS], paidB = 0, last = [];
  for (let i = 0; i < 3 && left.length; i++) {
    if (i > 0) await ctx.sleep(60_000);
    const r = await buyAll(ctx, b, left);
    paidB += r.paid;
    left = left.filter((id) => !r.listed.includes(id));
    last = r.missing;
    if (left.length) ctx.log(`  (open ${i + 1}: not on offer yet: ${last.join(', ')})`);
  }
  assert.deepEqual(left, [], `the one-of books did not come back for B after ${RESTOCK_H} game hours (last window: ${last.join(', ')})`);
  for (const id of BOOKS) {
    const n = await countOf(b, id);
    assert.equal(n, 1, `B holds ${n} ${id} after buying the returned one`);
  }
  ctx.log(`ok: B bought the same six books for ${paidB} gold`);

  // --- 5. The return went to the merchant, not to A.
  await ctx.sleep(5_000);
  const docA2 = await docByGlobal(ctx, MARK, MARKS[0]);
  for (const id of BOOKS) assert.equal(storedCount(docA2, id), 1, `A's stored ${id} moved to ${storedCount(docA2, id)} while A was offline`);
  assert.equal(pick(docA2.globals ?? {}, MARK), MARKS[0]);
  const errs = b.luaErrors();
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: a merchant\'s one-of stock was sold once, came back after the timer for the next character, and was never duplicated');
}
