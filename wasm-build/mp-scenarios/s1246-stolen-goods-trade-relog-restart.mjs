// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1246: STOLEN GOODS KEEP THEIR OWNER ACROSS A PLAYER TRADE, A RELOG AND A SERVER RESTART
// (OT3-1038, OT3-505's doc.stolen in two-player play; s125 and s654 are one-player).
//
// A steals an owned item in Arrille's Tradehouse (takeowned: the nearest owned carriable, s654),
// trades it to B through the real trade wire (_journey.mjs trade()), and then:
//   1. THE TRADE MOVES THE MARK: A's stored record names the item and its owner after the theft
//      (PlayerStolen); after the trade B's record names the same item and owner (core/trade.ts
//      moveStolen) and A's no longer does; B's pack holds the item, A's does not.
//   2. THE OWNER WON'T BUY IT BACK: B opens the Barter window with the owner (when the owner is a
//      trader standing in the shop: Arrille's own goods; else logged and skipped) and offers the
//      item: B keeps it and B's gold does not move.
//   3. RELOG: B's tab closes and the account comes back: the stored mark is still B's and still
//      names the owner (the join record hands it back, identity.applyStolen); A's is still empty.
//   4. SERVER RESTART (SIGTERM, s178/s242): the same, read from players.db after both rejoin.
//   5. ARREST: B (given a bounty, bounty:) walks out of the shop and takes the sentence from a
//      guard (s654): the item leaves B's pack, the server logs world.confiscated for B and that
//      item, and no world.confiscated_refused: the mark B got by trade is what let it be taken.
//   6. No Lua error; no refusal naming either player other than the expected ones.
// A and B both stand in the shop (a trade needs one cell) and are kept alive through the shop's
// answer to the theft (OT3-908: sethp back to the maximum).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the nearest owned item at the shop door is carriable
// and not in a locked container; the barter refusal is the engine's (a stolen item sold back to
// its owner), and only the not-bought outcome is asserted, not the message.
// RETAIL DATA + managed peer + TEST_HOOKS (takeowned, bounty:, jail, door:enter, dlg, bot:).
// Scenario only: no rebake expected. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, STEP, relog, rowOf, srvEvents, walkedOut } from './_phase.mjs';
import { countOf, trade } from './_journey.mjs';
import { keepAliveHp, keptAliveNote } from './_qmrun.mjs';
import { goldOf, goodbye, offer, openService, sell, talkTo } from './_dialogue.mjs';
import { markAs, nameOf, noiseFor, recordUntil, restartAndRejoin } from './_systems.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';

const SHOP = "Seyda Neen, Arrille's Tradehouse";
const GUARD = 'imperial guard';
const MA = 1246, MB = 1247;
const lc = (s) => String(s).toLowerCase();
const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));

/** The stored marks of a record for `item`: [{item, owner, count}]. */
const marksOf = (doc, item) => (doc?.stolen ?? []).filter((e) => lc(e.item) === lc(item));
const markTotal = (doc, item) => marksOf(doc, item).reduce((s, e) => s + Number(e.count || 0), 0);

/** OT3-908: refill `c`'s health every second; returns the stop function (resolves to the note). */
function keepAlive(ctx, c) {
  let on = true;
  const seen = { refills: 0, low: Infinity, max: 0 };
  const run = (async () => {
    while (on) {
      try {
        const stats = String(await c.eval('window.omw.state.selfStats||""'));
        const hp = keepAliveHp(stats);
        if (hp) {
          seen.refills++;
          seen.low = Math.min(seen.low, Number(stats.split('/')[0]));
          seen.max = hp;
          await c.cmd(`sethp:${hp}`);
        }
      } catch { /* a reload or a page hiccup: try again next tick */ }
      await ctx.sleep(1_000);
    }
  })();
  return async () => { on = false; await run; return keptAliveNote(seen); };
}

/** The stored record's mark on `item` is `want` copies (polled: the write-behind lags). */
async function markIs(ctx, marker, item, owner, want, what) {
  const doc = await recordUntil(ctx, marker, (d) => (want > 0 ? markTotal(d, item) >= want : markTotal(d, item) === 0), 40_000);
  if (want > 0) {
    const hit = marksOf(doc, item).find((e) => lc(e.owner) === lc(owner));
    assert.ok(hit && hit.count >= want, `${what}: the stored record has no mark of ${item} stolen from ${owner} (stolen: ${JSON.stringify(doc.stolen ?? []).slice(0, 400)})`);
  } else {
    assert.equal(markTotal(doc, item), 0, `${what}: the stored record still marks ${item} stolen (${JSON.stringify(marksOf(doc, item))})`);
  }
  return doc;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: SHOP };
  let a = await ctx.launchClient('sg-a', '', boot);
  let b = await ctx.launchClient('sg-b', '', boot);
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppets the shop (the managed peer anchors it)`);
  const names = [nameOf(ctx, 'sg-a'), nameOf(ctx, 'sg-b')];
  for (const [c, m] of [[a, MA], [b, MB]]) await markAs(c, m);
  const deaths = () => srvEvents(ctx, 'player.death').filter((e) => names.includes(e.name));
  let stops = [keepAlive(ctx, a), keepAlive(ctx, b)];
  const stopAll = async () => { for (const s of stops) { const n = await s(); if (n) ctx.log(n); } stops = []; };
  try {
    // --- 1. A steals, trades it to B: the mark moves.
    await a.cmd('takeowned');
    await a.waitFor('String(window.omw.state.takeOwned||"") !== ""', STEP, 'A picked something to steal');
    const what = String(await a.eval('window.omw.state.takeOwned'));
    assert.ok(!what.startsWith('none'), `nothing owned in this shop: ${what}`);
    const [item, rest] = what.split(' of ');
    const owner = String(rest).replace(/ at \d+$/, '');
    ctx.log(`A steals ${item} from ${owner}`);
    await a.waitFor('Number(window.omw.state.bounty||"0") > 0', 60_000, 'A is wanted for the theft');
    assert.ok(await countOf(a, item) >= 1, `A does not hold the stolen ${item}`);
    await ctx.sleep(10_000); // the registry reaches the server at the progression cadence
    await markIs(ctx, MA, item, owner, 1, 'after the theft, A');
    const heldB0 = await countOf(b, item);

    await trade(ctx, a, b, names[0], names[1], [{ id: item, n: 1 }], []);
    await ctx.sleep(6_000);
    assert.equal(await countOf(a, item), 0, 'A still holds the traded item');
    assert.equal(await countOf(b, item), heldB0 + 1, 'B did not receive the traded item');
    await markIs(ctx, MB, item, owner, 1, 'after the trade, B');
    await markIs(ctx, MA, item, owner, 0, 'after the trade, A');
    ctx.log(`ok: the stolen mark of ${item} (${owner}) moved from A's record to B's with the item`);

    // --- 2. the owner does not buy it back.
    const goldB = await goldOf(b);
    const opened = await talkTo(ctx, b, owner, { side: 0 }).then(() => openService(b, 'Barter', { allowFail: true }), (e) => ({ ok: false, result: e.message }));
    if (opened?.ok) {
      const put = await sell(b, item, 1, { allowFail: true });
      if (put.ok) await offer(b, { allowFail: true });
      await ctx.sleep(8_000);
      assert.equal(await countOf(b, item), 1, `${owner} bought the stolen ${item} back from B (the item left B's pack)`);
      assert.equal(await goldOf(b), goldB, `B was paid for the stolen ${item} by the one it was stolen from`);
      ctx.log(`ok: ${owner} did not buy the stolen ${item} back (put: ${put.ok ? 'in the offer' : put.result})`);
      await goodbye(b).catch(() => {});
    } else {
      ctx.log(`(${owner} offers no barter here: ${opened?.result}; the refusal step is skipped, the rest still runs)`);
    }

    // --- 3. B relogs.
    await stopAll();
    b = await relog(ctx, b, 'sg-b');
    await ctx.sleep(8_000);
    await markIs(ctx, MB, item, owner, 1, 'after B relogged, B');
    await markIs(ctx, MA, item, owner, 0, 'after B relogged, A');
    ctx.log('ok: the mark survived B\'s relog, on B only');

    // --- 4. the server restarts.
    await restartAndRejoin(ctx, [a, b]);
    await markIs(ctx, MB, item, owner, 1, 'after the restart, B');
    await markIs(ctx, MA, item, owner, 0, 'after the restart, A');
    ctx.log('ok: the mark survived the server restart, on B only');

    // --- 5. B is arrested: the traded item is taken as stolen goods.
    stops = [keepAlive(ctx, b)];
    await ctx.sleep(2_000);
    await b.cmd('bounty:60');
    await b.waitFor('Number(window.omw.state.bounty||"0") > 0', STEP, 'B is wanted');
    const held = await countOf(b, item);
    assert.ok(held >= 1, `B does not hold ${item} after the restart (${held})`);
    await sentence(ctx, b);
    const mine = (ev) => ev.filter((e) => e.player === names[1] && lc(e.itemId || '') === lc(item));
    let filed = [];
    for (const until = Date.now() + STEP; Date.now() < until && !filed.length;) {
      filed = mine(srvEvents(ctx, 'world.confiscated'));
      if (!filed.length) await ctx.sleep(1_000);
    }
    assert.equal(mine(srvEvents(ctx, 'world.confiscated_refused')).length, 0, 'the server refused the confiscation of the traded item');
    assert.ok(filed.length, `no world.confiscated for ${names[1]} / ${item}: the traded stolen item was not recognised as stolen`);
    assert.ok(await countOf(b, item) < held, `B still holds the stolen ${item} after the arrest`);
    ctx.log(`ok: the arrest took ${item} from B: ${filed.map((e) => `x${e.n} in ${e.cellKey}`).join(', ')}`);
  } finally {
    await stopAll();
    if (deaths().length) ctx.log(`(a player died ${deaths().length}x along the way)`);
  }

  // --- 6. quiet.
  const noise = noiseFor(ctx, names).filter((e) => !/barter|trade/i.test(e.event));
  assert.deepEqual(noise.map((e) => e.event), [], `the server objected: ${JSON.stringify(noise).slice(0, 800)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: a stolen item kept its owner through a trade, a relog and a restart, and its new holder was arrested for it');
}

/** Out of the shop (an exterior cell for 5 s straight, door retried) and into a guard's sentence (s654). */
async function sentence(ctx, c) {
  const shop = SHOP.toLowerCase();
  let out = false;
  for (let tries = 1; tries <= 3 && !out; tries++) {
    if (lc(await cellOf(c)) === shop) await c.cmd('door:enter');
    const samples = [];
    for (const until = Date.now() + STEP; Date.now() < until;) {
      samples.push({ t: Date.now(), cell: await cellOf(c) });
      if ((out = walkedOut(samples, shop))) break;
      await ctx.sleep(500);
    }
    if (!out) ctx.log(`door:enter try ${tries}: ${c.name} is in ${JSON.stringify(samples.at(-1)?.cell)}`);
  }
  assert.ok(out, `${c.name} did not walk out of ${shop} and stay out (now in ${JSON.stringify(await cellOf(c))})`);
  const inTalk = async () => /Dialogue/.test(String(await c.eval('window.omw.state.uiMode||""')));
  for (const until = Date.now() + 60_000; Date.now() < until && !(await inTalk());) await ctx.sleep(1_000);
  if (!(await inTalk())) {
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(GUARD)}]`, 120_000, `a ${GUARD} is near`);
    const g = await rowOf(c, GUARD);
    await c.cmd(`snapto:${Math.round(g.x + 120)},${Math.round(g.y)},${Math.round(g.z + 8)}`);
    await ctx.sleep(3_000);
    await c.cmd(`dlg:${GUARD}`);
  }
  await c.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, 'the server granted a conversation with a guard');
  await c.cmd('jail');
  await c.waitFor('window.omw.state.bounty === "0"', 150_000, `${c.name} served the sentence (bounty forfeited)`);
}
