// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2300: IS ARRILLE'S JERKY GONE FOR THE OTHERS ONCE SOMEBODY HAS BOUGHT IT? (finding 1960, OT3-3286). About 20 minutes, two players.
//
// Five scrib jerky are in his own pack and never run out in the original. By reading the code an ordinary purchase in the real Barter
// window takes nothing off the shelf here either, because the buyer's page reports a take only when the trader has less than before,
// and the engine leaves a stack that never runs out as it is. A stack the page has made anew from the server's list is an ordinary one, and
// there the purchase counts. Nobody has seen either in play. Two parts, one buyer (A), one onlooker (B), each with a verdict line:
//   FRESH: the shelf as the game made it; A buys two in the real window.
//   ANEW:  the shelf emptied by A (the barter:buy hook: the goods move and no trade is said), a day of the game waited for, filled again
//          by the server, A's page still the same one; A buys two in the real window. NOT JUDGED (red) when A's page reports no take: then its stack
//          was not a new one, and nothing was tried.
// Two minutes pass between A's purchase and the emptying: the server takes goods named by a window as bought for two minutes.
// Of each part: what A's page reported ("[mp] loot: take"), how many the server's row has, and whether B's window has five on offer.
// Wanted with [economy] restockingStays = true (the default of this scenario): five on the row and five for B, both times.
// S2300_STAYS=0 plays today's rule: FRESH as above; ANEW three on the row and no five for B until the next day of the game. Play that once as the
// control: without it a green run does not show that the switch did it.
//
// SERVER CONFIG: [time] scale = 300 (a day of the game: 4.8 minutes). HOOKS: give: (gold), barter:open/buy/close (the emptying only),
// the quest bot's talk:/service:/barter: rows (_dialogue.mjs, s442).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the quest bot's barter:buy row says not-enough:<how many> for a number the window does not have (luabindings.cpp);
//   - the day's restock lands at the first open after it (s831), and A's page makes the five anew from the row it is sent;
//   - the server writes the world's cells to disk within 45 s of a change (cellstore.ts SWEEP_MS; `rowOf` waits 50 s and says what it found).
// RETAIL DATA + managed peer + an engine baked with TEST_HOOKS=1. Unrun at commit time.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { BOOT, RETAIL, STEP } from './_phase.mjs';
import { buy, closeAll, countOf, goldOf, goodbye, offer, openService, talkTo } from './_dialogue.mjs';
import { countUntil } from './_journey.mjs';

const STAYS = process.env.S2300_STAYS !== '0';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const SCALE = 300, DAY_MS = (24 * 3600 / SCALE) * 1000;
export const serverRules = `[economy]\nrestockingStays = ${STAYS}\n[time]\nscale = ${SCALE}`;

const SHOP = "Seyda Neen, Arrille's Tradehouse", MERCHANT = 'arrille', JERKY = 'ingred_scrib_jerky_01', SHELF = 5, BUYS = 2;
const NAMED_MS = 125_000; // worldstate.ts BOUGHT_HEARD_MS and a little
const PURSE = 'gold_100', SETTLE_MS = 20_000; // objects.lua BARTER_SETTLE_S (10 s) plus the round trips
const takes = (c) => c.logMatches(/\[mp\] loot: take/).filter((l) => l.includes(JERKY));

async function enter(ctx, label, side) {
  const c = await ctx.launchClient(label, '', { ...BOOT, startCell: SHOP });
  await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${label}: journal synced`);
  await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${label}: the shop is simulated by the peer`);
  await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(MERCHANT)}]`, 120_000, `${label} sees ${MERCHANT}`);
  for (let i = 0; i < 3; i++) await c.cmd(`give:${PURSE}`);
  await countUntil(ctx, c, 'gold_001', (n) => n >= 300, 20_000);
  await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `the server acknowledged ${label}'s gold`);
  return Object.assign(c, { side });
}
async function window_(ctx, c) {
  await talkTo(ctx, c, MERCHANT, { side: c.side });
  await openService(c, 'Barter');
  await ctx.sleep(5_000); // the server's stock (ContainerState) has arrived
}
/** The jerky in the server's row of Arrille, from its own database, as soon as it says `want`, or as it is after 50 s. */
async function rowOf(ctx, want) {
  const { DatabaseSync } = await import('node:sqlite');
  let n;
  for (const until = Date.now() + 50_000; ; await ctx.sleep(1_000)) {
    const db = new DatabaseSync(join(ctx.serverDataDir, 'world', 'world.db'), { readOnly: true });
    try {
      const r = db.prepare('SELECT doc FROM cells WHERE lower(cellKey) = ?').get(SHOP.toLowerCase());
      const rows = Object.values((r ? JSON.parse(r.doc) : {}).containers ?? {}).filter((k) => k.gold !== undefined && (k.restock ?? []).some((i) => String(i.id).toLowerCase() === JERKY));
      assert.ok(rows.length <= 1, `SETUP, not a verdict: ${rows.length} traders with jerky in the shop`);
      n = rows.length ? rows[0].items.filter((i) => String(i.id).toLowerCase() === JERKY).reduce((k, i) => k + Number(i.n ?? 1), 0) : undefined;
    } finally { db.close(); }
    if (n === want || Date.now() > until) return n;
  }
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await enter(ctx, 'jerky-a', 0), b = await enter(ctx, 'jerky-b', Math.PI / 2);

  let boughtAt = 0;
  const part = async (name, left, anew = false) => {
    const mark = takes(a).length, had = await countOf(a, JERKY), gold = await goldOf(a);
    await window_(ctx, a);
    const put = await buy(a, JERKY, BUYS), paid = await offer(a);
    boughtAt = Date.now();
    assert.equal(paid.goldDelta, put.price, `SETUP, not a verdict (${name}): A paid ${paid.goldDelta}, the window showed ${put.price}`);
    await ctx.sleep(SETTLE_MS);
    await goodbye(a);
    assert.deepEqual([await countOf(a, JERKY), await goldOf(a)], [had + BUYS, gold + put.price], `${name}: the purchase did not hold`);
    const row = await rowOf(ctx, left);
    await window_(ctx, b);
    const five = await buy(b, JERKY, SHELF, { allowFail: true }), more = await buy(b, JERKY, 1, { allowFail: true });
    await closeAll(b); // looked at, not bought
    // Only "not that many" is a no; for one more after all five, "none left" as well. Anything else is the bot's trouble.
    assert.ok(five.ok || /^not-enough:/.test(five.result), `SETUP, not a verdict (${name}): five asked of B's window: ${five.result}`);
    assert.ok(!five.ok || more.ok || /^(?:not-enough:|no-item$)/.test(more.result), `SETUP, not a verdict (${name}): one more asked of B's window: ${more.result}`);
    const said = takes(a).slice(mark), judged = !anew || said.length > 0, good = row === left && five.ok === (left === SHELF) && !(five.ok && more.ok);
    ctx.log(`VERDICT ${name}: ${!judged ? 'NOT JUDGED' : good ? 'PASS' : 'FAIL'}: A bought ${BUYS} for ${-put.price}; its page reported ${said.length ? JSON.stringify(said) : 'no take'}; the server's row has ${row}, wanted ${left}; `
      + `B's window ${five.ok ? 'has five' : `has no five (${five.result})`}${five.ok && more.ok ? ', and one more' : ''}`);
    return judged && good;
  };

  const fresh = await part('FRESH', SHELF);

  // Emptied, and a day waited for with A's page as it is.
  await ctx.sleep(Math.max(0, boughtAt + NAMED_MS - Date.now()));
  await a.cmd(`barter:open:${MERCHANT}`);
  await ctx.sleep(5_000);
  for (let i = 0; i < SHELF; i++) { await a.cmd(`barter:buy:${JERKY}`); await ctx.sleep(1_000); }
  await a.cmd('barter:close');
  assert.equal(await rowOf(ctx, 0), 0, 'SETUP, not a verdict: the shelf is not empty, so the second part cannot be played');
  ctx.log(`the shelf is empty; waiting ${Math.round(DAY_MS / 1000) + 20} s for a day of the game`);
  await ctx.sleep(DAY_MS + 20_000);
  await window_(ctx, b); // the first open after it: filled again
  await closeAll(b);
  assert.equal(await rowOf(ctx, SHELF), SHELF, 'SETUP, not a verdict: the day\'s restock did not come');
  const anew = await part('ANEW', STAYS ? SHELF : SHELF - BUYS, true);

  const errs = [a, b].flatMap((c) => c.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  assert.ok(fresh && anew, 'see the VERDICT lines');
  ctx.log(`PASS: ${STAYS ? 'a trader keeps what he always has, whoever bought of it' : 'today\'s rule, as read'}`);
}
