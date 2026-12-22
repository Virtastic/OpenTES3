// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2082: GIVING A FRIEND THE SPARE DAGGER, THROUGH THE TRADE CARD ITSELF (findings 1102, 1106, 1107, 393).
//   A holds three iron daggers, one of them in hand: two stacks of one item. Both players press Trade.
//   1. That opens the trade: no question is left standing, nobody is told "busy" (1107).
//   2. A's card has ONE dagger row, of 3 (before: two rows with one id).
//   3. A types 1 and does not press Set offer. B sets 5 gold: A's field still says 1 and has the cursor (before: 0).
//   4. A presses Set offer, then Lock: exactly 1 is offered and 1 is locked (before: 2, both rows' sum). Lock without Set offer
//      is tradelockoffer.test.ts and the Lua runner, not here.
//   5. Both accept: B has one dagger more, A two and the 5 gold, and the one in hand is still there.
//   6. The daggers have the wear they had, whoever holds them now: one of A's is worn to 100 (finding 393: the
//      spare arrived with the wear of the one in A's hand).
// The card is driven as a player does (fields and buttons of #omw-social), B by commands.
// RETAIL DATA + TEST_HOOKS. About 3 minutes. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SEYDA, acctName } from './_phase.mjs';
import { GOLD, STEP, countOf, countUntil, give } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
const DAGGER = 'iron dagger', RIGHT_HAND = 16;
const tradeIs = (body) => `(function(){var t=JSON.parse(window.omw.state.trade||'{}');return ${body};})()`;
/** The quantity fields of A's trade card that belong to the dagger. */
const FIELDS = `[...document.querySelectorAll('#omw-social input[data-f^="trade:"]')].filter(function(x){ return x.getAttribute('data-f').endsWith(':${DAGGER}'); })`;
/** The condition of every dagger a player holds, one figure per dagger. */
const wear = async (c) => {
  await c.eval("window.omw.state.itemStates = null; 'cleared';");
  await c.cmd(`itemstates:${DAGGER}`);
  await c.waitFor("typeof window.omw.state.itemStates === 'string'", 10_000, `${c.name}: itemstates answered`);
  const s = String(await c.eval('window.omw.state.itemStates'));
  return s === 'none' ? [] : s.split(';').flatMap((one) => Array(Number(one.split('x')[0])).fill(Math.round(Number(one.split('x')[1].split('/')[0]))));
};
const press = async (c, label) => assert.equal(await c.eval(`(function(){
  var b = [...document.querySelectorAll('#omw-social button')].find(function(x){ return x.textContent.trim() === ${JSON.stringify(label)}; });
  if (!b) return 'no such button'; b.click(); return 'pressed'; })()`), 'pressed', `${c.name}: "${label}"`);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('sp-a', '', BOOT);
  const b = await ctx.launchClient('sp-b', '', BOOT);
  const aName = acctName(ctx, 'sp-a'), bName = acctName(ctx, 'sp-b');
  for (const c of [a, b]) {
    await c.dismissTour().catch(() => {});
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: JournalSync consumed`);
  }
  const had = { a: await countOf(a, DAGGER), b: await countOf(b, DAGGER), gold: await countOf(a, GOLD) };
  await give(ctx, a, DAGGER, 1);
  await a.cmd(`givecond:${DAGGER}:100`);
  assert.equal(await countUntil(ctx, a, DAGGER, (n) => n === had.a + 2, 20_000), had.a + 2, 'a fresh dagger and a worn one');
  await a.cmd(`equip:${DAGGER}:${RIGHT_HAND}`); // grants the third and takes it in hand
  await give(ctx, b, GOLD, 5);
  const all = had.a + 3;
  assert.equal(await countUntil(ctx, a, DAGGER, (n) => n === all, 20_000), all, 'A holds the daggers');
  for (const c of [a, b]) await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', 60_000, `the server acknowledged ${c.name}'s stock`);
  await ctx.sleep(6_000);

  const wornBefore = [...await wear(a), ...await wear(b)].sort((x, y) => x - y);
  ctx.log(`the daggers' condition before: ${wornBefore.join(' ')}`);

  // --- 1. both press Trade.
  await a.cmd(`social:TradeRequest:${bName}`);
  await b.waitFor(tradeIs(`t.phase === 'ask'`), STEP, "A's question reached B");
  await b.cmd(`social:TradeRequest:${aName}`);
  for (const c of [a, b]) await c.waitFor(tradeIs(`t.phase === 'open'`), STEP, `1107: asking back opens the trade (${c.name})`);

  // --- 2. one row.
  await a.waitFor(`${FIELDS}.length > 0`, STEP, "A's card lists the dagger");
  assert.equal(Number(await a.eval(`${FIELDS}.length`)), 1, '1102: one row for one item');
  assert.equal(Number(await a.eval(`${FIELDS}[0].max`)), all, 'with every dagger in it');

  // --- 3. typing while the other side offers.
  await a.eval(`(function(){ var x = ${FIELDS}[0]; x.focus(); x.value = '1'; })()`);
  await b.cmd(`social:TradeOffer:${JSON.stringify([{ id: GOLD, n: 5 }])}`);
  await a.waitFor(tradeIs(`(t.theirs||[]).length === 1`), STEP, "B's offer reached A");
  await ctx.sleep(1_000); // the panel is built anew on the page's next look
  assert.equal(await a.eval(`${FIELDS}[0].value`), '1', "1106: what A typed is still there after B's offer");
  assert.equal(await a.eval(`document.activeElement === ${FIELDS}[0]`), true, '1106: and so is the cursor');

  // --- 4. Set offer, then Lock.
  const locked = tradeIs(`(t.mine||[]).reduce(function(n, i){ return n + (i.id === '${DAGGER}' ? i.n : 0); }, 0)`);
  await press(a, 'Set offer');
  await a.waitFor(tradeIs(`(t.mine||[]).length === 1`), STEP, 'the offer is on the table');
  await ctx.sleep(1_000);
  await press(a, 'Lock offer');
  await a.waitFor(tradeIs('Number(t.myStage) === 1'), STEP, 'A locked');
  assert.equal(Number(await a.eval(locked)), 1, '1102: Lock locks the one dagger that was offered');

  // --- 5. the swap.
  await b.cmd('social:TradeConfirm:');
  await a.waitFor(tradeIs('Number(t.theirStage) >= 1'), STEP, 'B locked');
  for (const c of [a, b]) await c.cmd('social:TradeConfirm:');
  await a.waitFor(tradeIs(`t.phase === 'end' && t.ok === true`), STEP, 'the trade went through');
  assert.equal(await countUntil(ctx, b, DAGGER, (n) => n === had.b + 1, 20_000), had.b + 1, 'B has one dagger more');
  assert.equal(await countUntil(ctx, a, DAGGER, (n) => n === all - 1, 20_000), all - 1, 'A gave one');
  assert.equal(await countUntil(ctx, a, GOLD, (n) => n === had.gold + 5, 20_000), had.gold + 5, 'and has the gold');

  // --- 6. the wear went with its dagger.
  let after = [];
  for (const until = Date.now() + 20_000; Date.now() < until && String(after) !== String(wornBefore);) {
    await ctx.sleep(1_000);
    after = [...await wear(a), ...await wear(b)].sort((x, y) => x - y);
  }
  assert.deepEqual(after, wornBefore, '393: no dagger was repaired or worn by changing hands');
  ctx.log('ok: one spare dagger for five gold, through the card, and nothing more');
}
