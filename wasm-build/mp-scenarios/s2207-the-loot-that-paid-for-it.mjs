// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2207: SELLING AND BUYING IN ONE TRADE, AND A FRIEND WAS FASTER (finding 1693, OT3-2821). A sells loot and buys the only piece of X in the shop
// in one trade; B, at the same merchant, has pressed Offer a moment earlier. A's purchase is refused, the loot stays sold, and A must end up
// with what the loot was worth on the trade window: before the fix A got back only what was paid on top, and the loot was gone for nothing.
//   VERDICT 16931  A pays on top (X costs more than the loot brings).
//   VERDICT 16932  A is paid on top (the loot brings more than X costs).
// Each round asks: the loot is gone, X is B's alone, A's gold is up by the loot's shown price (2 % and 3 gold), B paid B's own price, A's view of
// the merchant's purse moved no further than the trade said and reads the same when the window opens again, and the server refused no purse change.
// NOT JUDGED (red): in four races A's purchase was never refused inside the mixed trade; nothing was tested. A round lost to A puts X back into
// the shop and runs again, B's lead a little longer; a round where X left A's window before the Offer runs again with less.
// SEAMS (logged): the starting gold and the goods by give:. The trades are clicks in the trade window, at the price shown: no haggling, or the
// total alone would no longer say both prices.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: two offers 60 ms apart reach the server in that order and A's window still holds X (s442's races, both
// at once, went about half to each). About 6 minutes, 10 with lost races, estimated.
// RETAIL DATA (Arrille) + managed peer + TEST_HOOKS, and an engine with 3cd2589a2 (the exact prices). Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, STEP, srvEvents } from './_phase.mjs';
import { buy, closeAll, countOf, goldOf, goodbye, offer, openService, purseOf, sell, talkTo } from './_dialogue.mjs';
import { verdicts } from './_verdicts.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 18 * 60_000;
export const MERCHANT = 'arrille', SHOP = "seyda neen, arrille's tradehouse";
/** What only A brings, so it is the only one there is: neither on Arrille, nor in his shop. No quest items (artifact10, 30): nobody can sell those (OT3-178). */
export const LOOT = 'misc_dwrv_coin00';
export const ROUNDS = [
  { id: 16931, x: 'misc_dwrv_artifact50', loot: 1, onTop: -1 }, // -1: A pays on top
  { id: 16932, x: 'misc_dwrv_bowl00', loot: 2, onTop: 1 },
];
export const TRIES = 4;
const GOLD = { a: 6, b: 8 }, PILE = 'gold_100', LOOTS = 12; // four races with one, four with two
const SETTLE_MS = 20_000; // objects.lua BARTER_SETTLE_S (10 s) plus the round trips
const LEAD_MS = 60, LONGER = 40, SHORTER = 25;

/**
 * One round, all in gold as the windows showed it: r = { loot, x: the price of each side for A (both positive), gold: what A's gold changed by, purse:
 * what A's view of the purse changed by, again: the same when the window was opened again, lootGone, wantGone, xA, xB, goldB, xForB, refusals }.
 * Throws the first thing that is wrong.
 */
export function judgeRound(r) {
  const near = 3 + 0.02 * (r.loot + r.x);
  assert.equal(r.lootGone, r.wantGone, `${r.lootGone} of ${r.wantGone} pieces of loot are sold`);
  assert.deepEqual([r.xA, r.xB], [0, 1], `the only piece is ${r.xA} times with A and ${r.xB} times with B`);
  assert.ok(Math.abs(r.gold - r.loot) <= near, `the loot was shown at ${r.loot} and A has ${r.gold} more (at most ${near.toFixed(0)} off)`);
  const said = r.x - r.loot; // the merchant's gain in the whole trade
  const lo = Math.min(said, 0) - 1, hi = Math.max(said, 0) + 1;
  assert.ok(r.purse >= lo && r.purse <= hi, `the purse moved by ${r.purse}, the trade said ${said}`);
  assert.equal(r.again, r.purse, `the purse moved by ${r.purse}, and by ${r.again} when the window was opened again`);
  assert.equal(r.goldB, -r.xForB, `B paid ${-r.goldB} for a piece shown at ${r.xForB}`);
  assert.equal(r.refusals, 0, `the server refused ${r.refusals} purse change(s) of A`);
}
/** Who had it: 'met' = A's purchase was refused inside the mixed trade; 'a won'; 'gone early' = A's trade went through without X. */
export const raceOf = ({ xA, xB, settled }) => (xA === 1 && xB === 0 ? 'a won' : xA === 0 && xB === 1 ? (settled ? 'met' : 'gone early') : `odd: ${xA} and ${xB}`);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const v = verdicts(ctx, {
    16931: 'sold and bought in one trade, paying on top; the purchase was refused and the loot is paid for (finding 1693)',
    16932: 'sold and bought in one trade, being paid; the purchase was refused and the loot is paid for (finding 1693)',
  });
  await v.play(async () => {
    const [a, b] = await Promise.all([ctx.launchClient('trade-a', '', BOOT), ctx.launchClient('trade-b', '', BOOT)]);
    const nameA = String(await a.eval('window.__omwSelfName || ""'));
    const settle = async () => {
      for (const c of [a, b]) await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `the server has all of ${c.name}'s reports`);
    };
    /** The trade window, in the talk that is still open; a window an offer left open is closed and the talk begun again. */
    const open = async (c) => {
      const r = await openService(c, 'Barter', { allowFail: true });
      if (r.ok) return;
      ctx.log(`  ${c.name}: the trade window did not open (${r.result}), the talk is begun again`);
      await closeAll(c);
      await talkTo(ctx, c, MERCHANT, { side: c === a ? 0 : Math.PI / 2 });
      await openService(c, 'Barter');
    };
    /** One trade at the price shown, and what it did once the server had answered. */
    const alone = async (c, items, why) => {
      await open(c);
      for (const [item, n] of items) await sell(c, item, n);
      await offer(c);
      await ctx.sleep(SETTLE_MS);
      for (const [item] of items) assert.equal(await countOf(c, item), 0, `${why}: ${item} is still in the pack of ${c.name}`);
    };
    await v.need('both in the shop, with gold and goods', async () => {
      for (const c of [a, b]) {
        await c.cmd('door:enter');
        await c.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(SHOP)}`, STEP, `${c.name} is in the shop`);
        await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(MERCHANT)}]`, 120_000, `${c.name} sees Arrille`);
        for (let i = 0; i < (c === a ? GOLD.a : GOLD.b); i++) await c.cmd(`give:${PILE}`);
      }
      for (const { x } of ROUNDS) await a.cmd(`give:${x}`);
      for (let i = 0; i < LOOTS; i++) await a.cmd(`give:${LOOT}`);
      ctx.log(`SEAM: ${GOLD.a * 100} and ${GOLD.b * 100} gold, ${ROUNDS.length} single pieces and ${LOOTS} of ${LOOT} by give:`);
      await ctx.sleep(2_000);
      await settle(); // s442: a sale before the server has the goods is refused
      assert.equal(await countOf(a, LOOT), LOOTS, 'A has the loot');
      await talkTo(ctx, a, MERCHANT, { side: 0 });
      await alone(a, ROUNDS.map(({ x }) => [x, 1]), 'the pieces for the shop');
      await talkTo(ctx, b, MERCHANT, { side: Math.PI / 2 });
    });

    let lead = LEAD_MS;
    for (const { id, x, loot, onTop } of ROUNDS) {
      let met = false;
      const seen = [];
      for (let n = 1; n <= TRIES && !met; n++) {
        await open(a);
        await open(b);
        await ctx.sleep(3_000); // the server's figures for the purse are in
        const was = { gold: await goldOf(a), goldB: await goldOf(b), purse: await purseOf(a, MERCHANT), loot: await countOf(a, LOOT) };
        const refused = () => srvEvents(ctx, 'world.merchant_gold_refused', 1e9).filter((e) => e.by === nameA).length;
        const refused0 = refused(), lines0 = a.logMatches(/\[mp\] barter settled: purse/).length;
        const sold = await sell(a, LOOT, loot), bought = await buy(a, x, 1), forB = await buy(b, x, 1);
        const total = sold.price + bought.price;
        assert.ok(sold.price > 0 && bought.price < 0 && Math.sign(total) === onTop, `the loot at ${sold.price} and ${x} at ${-bought.price}: not the trade this round is for`);
        assert.ok(was.gold >= -total && was.goldB >= -forB.price, `not enough gold (A ${was.gold}, B ${was.goldB})`);
        const first = offer(b, { allowFail: true });
        await ctx.sleep(lead);
        const [forA] = [await offer(a, { allowFail: true }), await first];
        await ctx.sleep(SETTLE_MS + 5_000);
        const settled = a.logMatches(/\[mp\] barter settled: purse/).slice(lines0);
        const r = { loot: sold.price, x: -bought.price, xForB: -forB.price, xA: await countOf(a, x), xB: await countOf(b, x) };
        const how = raceOf({ ...r, settled: settled.length > 0 });
        seen.push(how);
        ctx.log(`${x}, try ${n}, B ${lead} ms ahead: ${how}; the loot ${sold.price}, the piece ${-bought.price}, A's offer: ${forA.result} ${forA.goldDelta}${settled.length ? `; ${settled.at(-1).slice(-90)}` : ''}`);
        if (how !== 'met') {
          assert.ok(!how.startsWith('odd'), `the only ${x}: ${how}`);
          lead = Math.max(0, how === 'a won' ? lead + LONGER : lead - SHORTER);
          if (n < TRIES) await alone(r.xA === 1 ? a : b, [[x, 1]], 'back into the shop');
          continue;
        }
        met = true;
        await v.beat([id], onTop < 0 ? 'A paid on top' : 'A was paid', async () => {
          r.gold = await goldOf(a) - was.gold;
          r.goldB = await goldOf(b) - was.goldB;
          r.lootGone = was.loot - await countOf(a, LOOT);
          r.wantGone = loot;
          r.purse = await purseOf(a, MERCHANT) - was.purse;
          await open(a);
          await ctx.sleep(3_000);
          r.again = await purseOf(a, MERCHANT) - was.purse;
          r.refusals = refused() - refused0;
          ctx.log(`  ${JSON.stringify(r)}`);
          judgeRound(r);
        });
      }
      if (!met) v.skip(id, `A's purchase was never refused inside the trade: ${seen.join(', ')}`);
    }
    await goodbye(a).catch(() => {});
    await goodbye(b).catch(() => {});
    const errs = [a, b].flatMap((c) => c.luaErrors());
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  });
  ctx.log('PASS: the loot of a mixed trade is paid for when somebody else was faster');
}
