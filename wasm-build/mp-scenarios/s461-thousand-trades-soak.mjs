// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s461: A THOUSAND TRADES BETWEEN TWO PLAYERS, NOTHING DUPLICATED, NOTHING LOST. Ticket OT3-439
// ("1,000 trades soak"; audit economy #18). The trade card moves items between two live
// packs through a server-side swap (core/trade.ts): one TradeConfirm pair, a TradeApplied from
// each engine, a stored-inventory write. s426 trades twice around a deploy; the unit tests
// (trade.test.ts, trade-states.test.ts) cover the state machine. Nothing repeated the swap
// long enough for a rare double-apply, a lost TradeApplied or an inventory-declaration race to
// show up as a changed total.
//
// How it works. Two retail clients in Seyda Neen hold a stock of five items (gold, two
// non-stackable weapons, a stackable of arrows, one ingredient). A seeded PRNG
// (OT3_SOAK_SEED, default 455, so a failing run replays) picks, for each trade, who asks
// (alternating, so the 10 s per-sender ask cooldown never bites) and a random offer from each
// side out of what the ledger says that side holds. The ledger moves by exactly what was
// offered when the trade ends ok.
//   - every 10 trades, and at the end, both packs are counted (after the 2 s declaration lag) and
//     must equal the ledger exactly; per item the two sides' sum must equal the stock that was
//     given at the start (no item created, none destroyed);
//   - a trade that THROWS (refused busy/cooldown, a dropped message) must have left both packs as
//     they were or fully swapped: any other split is a duplicate or a loss and fails at once;
//     such aborts are tallied and may not exceed 2 % of the trades;
//   - at the end the server's stored inventories (players.db) must agree with the packs, and no
//     Lua error, no fatal modal and no server refusal named duplicate/implausible appeared.
// OT3_SOAK_TRADES (default 1000) shortens a smoke run. At about 6-10 s per trade the full run is
// 2-3 hours; the timeout is five.
// NOT COVERED: a random drop/put between the lock and the accept (needs a seam inside the helper
// trade(); the server's own refusal of a changed offer is unit-tested) and items with a
// condition/enchantment state (the swap carries ids and counts only here).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - 'iron dagger', 'iron longsword', 'iron arrow', 'ingred_moon_sugar_01' and gold are
//     tradeable and give: lands them (s426, s222).
//   - countOf reports a stack's quantity for iron arrow / gold.
//   - a trade is never refused for longer than the helper's own four tries.
// RETAIL DATA + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, acctName } from './_phase.mjs';
import { GOLD, STEP, countOf, storedDocs, srvMatching, trade } from './_journey.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 5 * 60 * 60_000;
const N = Number(process.env.OT3_SOAK_TRADES ?? 1000);
const SEED = Number(process.env.OT3_SOAK_SEED ?? 455);
const STOCK = { [GOLD]: 400, 'iron dagger': 4, 'iron longsword': 4, 'iron arrow': 60, ingred_moon_sugar_01: 8 };
const ITEMS = Object.keys(STOCK);

function mulberry32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

async function bulkGive(c, id, n) {
  await c.evalAsync(`Promise.all(Array.from({ length: ${n} }, () => window.omw.send('give:${id}'))).then(() => 'sent')`);
}
// One count at a time: countOf clears and reads the page's single window.omw.state.count, so
// parallel calls all read whichever report landed first (sweep 4: every item 'was' 8).
const readPack = async (c) => { const out = {}; for (const id of ITEMS) out[id] = await countOf(c, id); return out; };
const sameMap = (x, y) => ITEMS.every((id) => x[id] === y[id]);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const a = await ctx.launchClient('soak-a', '', BOOT);
  const b = await ctx.launchClient('soak-b', '', BOOT);
  const name = new Map([[a, acctName(ctx, 'soak-a')], [b, acctName(ctx, 'soak-b')]]);
  for (const c of [a, b]) { await c.dismissTour().catch(() => {}); await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: JournalSync consumed`); }
  const [dispA, dispB] = [name.get(a), name.get(b)];

  // --- the stock, counted from what the packs held before.
  const base = { a: await readPack(a), b: await readPack(b) };
  for (const c of [a, b]) for (const id of ITEMS) await bulkGive(c, id, STOCK[id]);
  const want = { a: {}, b: {} };
  for (const id of ITEMS) { want.a[id] = base.a[id] + STOCK[id]; want.b[id] = base.b[id] + STOCK[id]; }
  const settle = async (c, w) => { for (const until = Date.now() + 60_000; Date.now() < until;) { if (sameMap(await readPack(c), w)) return; await ctx.sleep(1_000); } };
  await settle(a, want.a); await settle(b, want.b);
  assert.ok(sameMap(await readPack(a), want.a) && sameMap(await readPack(b), want.b), `the stock did not land: A ${JSON.stringify(await readPack(a))} B ${JSON.stringify(await readPack(b))}`);
  // The stock is on the SERVER's copy of each pack before the first offer (OT3-522): give: grants
  // are credited only by the client's acquisition report through the outbox, and a trade swaps
  // what the server holds (core/trade.ts). A fixed 4 s after ~476 grants each could leave the
  // first offers naming items the server had not yet credited.
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', 60_000, `the server acknowledged ${c.name}'s granted stock`);
  }
  await ctx.sleep(2_000); // the inventory declaration lag
  const total = Object.fromEntries(ITEMS.map((id) => [id, want.a[id] + want.b[id]]));
  const noise0 = srvMatching(ctx, /duplicat|implausible_gain|inventory_refused|trade_refused/i).length;

  const rnd = mulberry32(SEED);
  const ledger = { a: { ...want.a }, b: { ...want.b } };
  const offerOf = (held, lastResort) => {
    const out = [];
    for (const id of ITEMS) {
      const has = held[id];
      if (has > 0 && rnd() < 0.4) out.push({ id, n: id === GOLD || id === 'iron arrow' ? 1 + Math.floor(rnd() * Math.min(has, 25)) : 1 + Math.floor(rnd() * Math.min(has, 2)) });
    }
    if (!out.length && lastResort) { const id = ITEMS.find((i) => held[i] > 0); if (id) out.push({ id, n: 1 }); }
    return out;
  };
  const apply = (from, to, offer) => { for (const { id, n } of offer) { from[id] -= n; to[id] += n; } };
  const check = async (why) => {
    for (let pass = 0; pass < 3; pass++) {
      const [pa, pb] = [await readPack(a), await readPack(b)];
      if (sameMap(pa, ledger.a) && sameMap(pb, ledger.b)) return true;
      if (pass < 2) await ctx.sleep(2_500);
      else assert.fail(`${why}: the packs left the ledger. A ${JSON.stringify(pa)} vs ${JSON.stringify(ledger.a)}; B ${JSON.stringify(pb)} vs ${JSON.stringify(ledger.b)}; per-item totals ${JSON.stringify(ITEMS.map((id) => [id, pa[id] + pb[id], total[id]]))}`);
    }
  };

  let done = 0, aborted = 0;
  const t0 = Date.now();
  for (let i = 0; i < N; i++) {
    const aAsks = i % 2 === 0;
    const [x, y, kx, ky, nx, ny] = aAsks ? [a, b, 'a', 'b', dispA, dispB] : [b, a, 'b', 'a', dispB, dispA];
    const gx = offerOf(ledger[kx], false), gy = offerOf(ledger[ky], false);
    if (!gx.length && !gy.length) gx.push(...offerOf(ledger[kx], true));
    const before = { a: { ...ledger.a }, b: { ...ledger.b } };
    const after = { a: { ...ledger.a }, b: { ...ledger.b } };
    apply(after[kx], after[ky], gx); apply(after[ky], after[kx], gy);
    try {
      await trade(ctx, x, y, nx, ny, gx, gy);
      ledger.a = after.a; ledger.b = after.b; done++;
    } catch (e) {
      aborted++;
      await ctx.sleep(3_000);
      const [pa, pb] = [await readPack(a), await readPack(b)];
      const stayed = sameMap(pa, before.a) && sameMap(pb, before.b), swapped = sameMap(pa, after.a) && sameMap(pb, after.b);
      assert.ok(stayed || swapped, `trade ${i + 1} threw (${String(e.message).slice(0, 200)}) and left a split state: A ${JSON.stringify(pa)}, B ${JSON.stringify(pb)}; before ${JSON.stringify(before)}, after ${JSON.stringify(after)}`);
      if (swapped) { ledger.a = after.a; ledger.b = after.b; done++; aborted--; }
      ctx.log(`trade ${i + 1} aborted (${stayed ? 'nothing moved' : 'but it did swap'}): ${String(e.message).slice(0, 160)}`);
      await ctx.sleep(11_000);
    }
    if ((i + 1) % 10 === 0) {
      await ctx.sleep(2_500);
      await check(`after ${i + 1} trades`);
      ctx.log(`${i + 1}/${N} trades, ${aborted} aborted, ${Math.round((Date.now() - t0) / 1000)} s; totals ${JSON.stringify(ITEMS.map((id) => ledger.a[id] + ledger.b[id]))}`);
    }
  }
  assert.ok(aborted <= Math.ceil(N * 0.02), `${aborted} of ${N} trades aborted (limit 2 %)`);

  // --- the end: packs, per-item totals, the server's record.
  await ctx.sleep(6_000);
  await check('at the end');
  for (const id of ITEMS) assert.equal(ledger.a[id] + ledger.b[id], total[id], `${id}: ${ledger.a[id] + ledger.b[id]} in the two packs, ${total[id]} given`);
  const docs = (await storedDocs(ctx)).filter((d) => d?.inventory);
  const sum = (id) => docs.reduce((s, d) => s + (d.inventory ?? []).filter((it) => String(it.id).toLowerCase() === id).reduce((q, it) => q + Number(it.n || 0), 0), 0);
  for (const id of ITEMS) assert.equal(sum(id), total[id], `${id}: the server's stored inventories hold ${sum(id)}, the packs ${total[id]}`);
  const noise = srvMatching(ctx, /duplicat|implausible_gain|inventory_refused|trade_refused/i).slice(noise0);
  assert.deepEqual(noise.map((e) => e.event), [], `the server flagged the trades: ${JSON.stringify(noise).slice(0, 500)}`);
  for (const c of [a, b]) assert.equal(await c.eval(`!!document.getElementById('mp-error-modal')`), false, `${c.name}: the fatal modal was shown`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: ${done} trades (${aborted} aborted cleanly) between two players; every item total is unchanged in the packs and in the server's record`);
}
