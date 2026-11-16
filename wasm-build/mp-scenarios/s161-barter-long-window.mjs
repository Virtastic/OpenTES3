// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s161: A TRADE IS SHARED FOR AS LONG AS THE WINDOW IS OPEN, AND THE CONVERSATION SURVIVES IT.
//   160: the merchant's live container watch shared the chest's 15 s expiry, so a sale made
//        after that went unreported (the item stayed in the seller's pack for everyone else,
//        the purse delta never travelled). A opens a barter window, waits 16 s, sells and buys;
//        B then opens the same merchant and sees the item in the (shared) stock.
//   THE PURSE IS PER CHARACTER ([economy] merchantPurse = "character", the default and the
//        2026-11-12 decision; s442 proves it through the real window). A's long trade moves
//        A's view of the purse only: the server must ACCEPT A's purse op (no
//        world.merchant_gold_refused for A; merchantGoldCheck = "enforce" refuses a purse rise
//        the player did not pay for), and A reopening the merchant is served that figure. B's
//        view is the merchant's own starting purse, untouched by A, and B can still trade.
//        The buys use barter:buypaid: (the price leaves the pack): the plain barter:buy: hook
//        moves the purse without charging the player, and its purse op is refused exceeds_paid
//        (the 2026-11-16 failure: "B's purse never matched A's post-trade 2" -- A's delta WAS
//        sent, refused for being unpaid, and B's view was never meant to show it anyway).
//   162: the dialogue lock was released on the Dialogue -> Barter edge. Since OT3-155 a
//        conversation is not a lock (s61 retired, s202): B's dlg: mid-trade is GRANTED, and
//        A's conversation is still held through the trade window (B joining does not end it).
// THE MERCHANT MUST BE ONE WHO TALKS. The first shared record in the sorted cell list at the
// Seyda Neen start is "chargen boat guard 1", whose CharGenBoatNPC reads OnActivate and returns:
// as in single player he never opens a dialogue window, so the client lets the granted lock go
// ("no window opened within 3 s and 5+ frames of the grant", why=noopen) and B read granted=false -- a stale
// target, not a refusal (the server granted every request: quests.dialogue_hold hold=true).
// A therefore tries the shared NPCs in order and keeps the first whose Dialogue window opens.
// Trades go through the barter:sell: / barter:buypaid: hooks (player.lua -> global.lua
// mpTestBarter): one item across, the purse by its value, and for a buy the price out of the
// pack, what the trade window does on a client that can click it.
//
// RETAIL DATA REQUIRED: the clean Example Suite ships no NPCs to trade with.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const ITEM = 'iron_cuirass';
const LONGER_THAN_A_CHEST_WATCH = 16_000; // CONTAINER_WATCH_SECONDS is 15
const PURSE = 'gold_100'; // give: a pile of 100 -> 100 gold in the pack, to pay for the buys
const SETTLE_MS = 5_000; // BarterDone + the purse op at the close, and their answers

const goldOf = async (c) => {
  const raw = await c.eval('window.omw.state.barterGold||""');
  return raw === '' || raw === 'no-npc' ? null : Number(raw);
};
const lockOf = async (c) => {
  const raw = await c.eval('window.omw.state.dialogueLock');
  return raw ? JSON.parse(raw) : null;
};
const packGold = async (c) => {
  await c.eval('window.omw.state.countOf = ""; 1');
  await c.cmd('countof:gold_001');
  await c.waitFor('String(window.omw.state.countOf||"").indexOf("gold_001=") === 0', STEP, `${c.name} counted gold_001`);
  return Number(String(await c.eval('window.omw.state.countOf')).slice('gold_001='.length));
};
// The server's merchant purse refusals naming this client (world.merchant_gold_refused).
const purseRefusals = (ctx, c) => String(ctx.serverLogTail(400_000)).split('\n')
  .filter((l) => l.includes('"world.merchant_gold_refused"') && l.includes(`"by":${JSON.stringify(c.name)}`));
const npcsOf = async (c) => JSON.parse(await c.eval('window.omw.state.cellNpcs||"[]"'));
// The merchant's refKey is per client (a content NPC is 'o:<local id>'), so look for the
// stock entry that carries the item rather than for a key.
const stockWith = (item) =>
  `Object.values(JSON.parse(window.omw.state.containerItems||"{}")).some(function(s){ return (s[${JSON.stringify(item)}]||0) > 0; })`;

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required for a merchant)');
    return;
  }
  const [a, b] = await Promise.all([ctx.launchClient('bot-a', '', BOOT), ctx.launchClient('bot-b', '', BOOT)]);

  await a.waitFor('JSON.parse(window.omw.state.cellNpcs||"[]").length > 0', STEP, 'A sees cell NPCs');
  await b.waitFor('JSON.parse(window.omw.state.cellNpcs||"[]").length > 0', STEP, 'B sees cell NPCs');
  const [na, nb] = await Promise.all([npcsOf(a), npcsOf(b)]);
  const shared = na.filter((r) => nb.includes(r));
  assert.ok(shared.length > 0, 'no NPC record is present in both clients\' cells');

  await a.cmd(`give:${ITEM}`);
  for (const c of [a, b]) { await c.cmd(`give:${PURSE}`); await c.cmd(`give:${PURSE}`); } // 200 each
  await ctx.sleep(4_000); // the packs reach the server before anything is sold or paid out of them

  // A talks, then opens the trade window from the conversation. Only an NPC whose Dialogue
  // window really opens will do (see the header: a script reading OnActivate takes the click).
  let npc = null;
  for (const cand of shared.slice(0, 6)) {
    await a.cmd(`dlg:${cand}`);
    try {
      await a.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, `A holds the dialogue lock on "${cand}"`);
      await a.waitFor('window.omw.state.uiMode === "Dialogue"', 10_000, `"${cand}" opened a Dialogue window`);
      npc = cand;
      break;
    } catch (e) {
      ctx.log(`"${cand}" does not talk (${String(e.message).split('\n')[0]}): next`);
      await a.cmd('dlg:release');
      await ctx.sleep(1000);
    }
  }
  assert.ok(npc, `none of the shared NPCs opened a conversation: ${JSON.stringify(shared.slice(0, 6))}`);
  ctx.log(`trading with "${npc}"`);
  await a.cmd(`barter:open:${npc}`);
  await a.waitFor('(window.omw.state.barterGold||"") !== ""', STEP, 'A opened a barter window');
  const goldBefore = await goldOf(a);
  assert.notEqual(goldBefore, null, `barter:open found no living "${npc}" nearby`);
  ctx.log(`A opened the trade: purse ${goldBefore}`);

  // 162 under OT3-155: B may talk to the merchant too while A trades, and A's conversation
  // (which the trade window is part of) is not ended by it.
  await b.cmd(`dlg:${npc}`);
  await b.waitFor('(window.omw.state.dialogueLock||"") !== ""', STEP, 'B got a lock result');
  const joined = await lockOf(b);
  ctx.log(`B while A trades: ${JSON.stringify(joined)}`);
  assert.equal(joined.granted, true, 'B was refused a conversation while A traded (OT3-155: a conversation is not a lock)');
  assert.equal((await lockOf(a)).granted, true, "A's conversation ended when the trade window opened or when B joined");
  await b.cmd('dlg:release');
  await ctx.sleep(1000);

  // 160: longer than a chest watch lives, then the sale. THE PURSE: the only NPCs outside at
  // Seyda Neen are guards and villagers with a barter gold of 0 (Arrille is indoors), so a
  // sale cannot LOWER the purse (#105: 'purse 0', 30 s waiting for it to drop). The stock
  // watch proves the sale; the purse delta is proven the other way round -- A BUYS one item
  // of the merchant's own stock, and the purse rises by its value.
  ctx.log(`waiting ${LONGER_THAN_A_CHEST_WATCH / 1000} s with the window open`);
  await ctx.sleep(LONGER_THAN_A_CHEST_WATCH);
  await a.cmd(`barter:sell:${ITEM}`);
  await a.waitFor(stockWith(ITEM), STEP, `A's stock mirror never listed the ${ITEM} A sold (the live watch died with the 15 s chest expiry, or the server refused the put: world.unowned_put / "container op rejected" in the logs)`);
  const stock = Object.values(JSON.parse(await a.eval('window.omw.state.containerItems||"{}"'))).find((s) => (s[ITEM] || 0) > 0);
  const wares = Object.keys(stock).filter((id) => id !== ITEM && !id.startsWith('gold_') && stock[id] > 0);
  assert.ok(wares.length > 0, `"${npc}" carries nothing but the ${ITEM} to buy back (${JSON.stringify(stock)})`);
  // The sale paid A nothing (an empty purse cannot), so the close's purse op is +price, paired
  // with A's BarterDone of -price. A merchant with gold would make the sale lower the purse
  // without paying A (the sell hook does not pay), and that op is refused, rightly.
  assert.equal(goldBefore, 0, `"${npc}" has a purse (${goldBefore}): the sell hook would lower it without paying A`);
  const paidFrom = await packGold(a);
  await a.cmd(`barter:buypaid:${wares[0]}`);
  await a.waitFor(`Number(window.omw.state.barterGold||"0") > ${goldBefore}`, STEP, 'the purchase raised the purse on A');
  const goldAfter = await goldOf(a);
  const price = goldAfter - goldBefore;
  ctx.log(`A sold the ${ITEM} and bought ${wares[0]}: purse ${goldBefore} -> ${goldAfter}`);
  assert.ok(price > 0, 'the buy hook did not move the purse');
  assert.equal(await packGold(a), paidFrom - price, `A did not pay the ${price} the purse rose by (barter:buypaid:)`);

  // Close the trade (Barter -> Dialogue keeps the lock), then leave the conversation. The close
  // sends A's BarterDone (gold -price) and the purse op (+price), which the server pairs.
  await a.cmd('barter:close');
  await ctx.sleep(1000);
  await a.cmd('dlg:release');
  await ctx.sleep(SETTLE_MS);
  assert.deepEqual(purseRefusals(ctx, a), [], "the server refused the purse op of A's long trade");

  // A's own view of the purse is the server's now: reopening is served it (a refused op would
  // be corrected back to the starting purse by this ContainerState).
  await a.cmd(`dlg:${npc}`);
  await a.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, 'A talks to the merchant again');
  await a.cmd(`barter:open:${npc}`);
  await a.waitFor('(window.omw.state.barterGold||"") !== ""', STEP, 'A reopened a barter window');
  await ctx.sleep(SETTLE_MS);
  assert.equal(await goldOf(a), goldAfter, `A's purse view after reopening is not the ${goldAfter} A's trade left (the server did not keep A's purse op)`);
  await a.cmd('barter:close');
  await ctx.sleep(1000);
  await a.cmd('dlg:release');

  // B opens the same merchant: the stock carries A's cuirass (shared), the purse is B's own
  // view, the merchant's starting purse, untouched by A's trade.
  await b.cmd(`dlg:${npc}`);
  await b.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, 'B talks to the merchant again');
  await b.cmd(`barter:open:${npc}`);
  await b.waitFor('(window.omw.state.barterGold||"") !== ""', STEP, 'B opened a barter window');
  await b.waitFor(stockWith(ITEM), STEP,
    `B's stock mirror never listed the ${ITEM} A sold (the sale after 15 s went unreported)`);
  await ctx.sleep(SETTLE_MS); // the server's ContainerState (B's purse view) has landed
  const goldB = await goldOf(b);
  assert.equal(goldB, goldBefore, `B sees a purse of ${goldB}: A's trade moved it for B too (per-character purse expected ${goldBefore})`);
  ctx.log(`B sees the ${ITEM} in stock and its own purse at ${goldB}`);

  // B can still trade with the merchant A traded with: B's purse rises by B's own payment.
  // From B's own stock mirror: A may have bought the last ${wares[0]}.
  const stockB = Object.values(JSON.parse(await b.eval('window.omw.state.containerItems||"{}"'))).find((s) => (s[ITEM] || 0) > 0);
  const wareB = Object.keys(stockB).find((id) => id !== ITEM && !id.startsWith('gold_') && stockB[id] > 0);
  assert.ok(wareB, `B's stock of "${npc}" holds nothing but the ${ITEM} to buy (${JSON.stringify(stockB)})`);
  await b.cmd(`barter:buypaid:${wareB}`);
  await b.waitFor(`Number(window.omw.state.barterGold||"0") > ${goldB}`, STEP, "B's purchase raised B's purse");
  const goldB1 = await goldOf(b);
  await b.cmd('barter:close');
  await ctx.sleep(1000);
  await b.cmd('dlg:release');
  await ctx.sleep(SETTLE_MS);
  assert.deepEqual(purseRefusals(ctx, b), [], "the server refused the purse op of B's trade");
  ctx.log(`B bought ${wareB}: B's purse ${goldB} -> ${goldB1}`);
  ctx.log('PASS: a trade longer than 15 s still syncs (stock shared, purse per character, both purse ops accepted), and the trade window keeps the conversation lock');
}
