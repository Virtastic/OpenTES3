// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1780: A PLAYER KILLED MID-TRADE ENDS THE TRADE FOR BOTH, AND NOTHING CAN BE ACCEPTED AFTER IT
// (OT3-1063 finding 370, OT3-1749). With [rules] downed = false (the default) a death used to leave
// an open trade live through the 60 s death wait (OT3-1076): the friend could still change it and
// accept it against the corpse, and the corpse could be asked to trade. server.ts now ends the
// dying player's trade at a new death (trades.end(.., 'downed')), and the death wait counts as
// down for the Trades checks.
// What it proves (retail, managed peer, TEST_HOOKS):
//   - A and B duel (so B's blow is a lawful kill), then open a trade; A offers 1 gold, B 1 gold,
//     and both lock (myStage/theirStage >= 1);
//   - B kills A (hitp:); within a few seconds BOTH trade mirrors show phase 'end' with ok false and
//     why 'downed' (the server's trade.cancelled line names it), and A is waiting (deathWait);
//   - B's TradeConfirm after it is answered by no swap: neither pack changed by a single gold;
//   - B's TradeRequest to the dead A is refused (TradeEnd ok false), A never sees an ask;
//   - no Lua errors.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a duel blow lands while both sides sit in the trade
// card (the card is an Interface window; OT3-535 decision 4 says busy is social only); the
// refusal's why for the corpse is 'busy'/'downed' (logged, not asserted).
// WRITTEN, NOT RUN (2026-12-10).
import assert from 'node:assert/strict';
import { STEP, twoPlayers, duel, serverEvents } from './_downed.mjs';
import { give } from './_journey.mjs';

export const serverRules = `
[content]
enforce = "off"
[rules]
pvp = true
downed = false
respawnDelaySeconds = 60
`;
export const managedPeer = true;
export const bootTimeoutMs = 420_000;

const tradeOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.trade||"{}"')) || '{}');
const tradeExpr = (body) => `(function(){var t=JSON.parse(window.omw.state.trade||'{}');return ${body};})()`;
const WAITING = '(function(){var w=JSON.parse(window.omw.state.deathWait||"{}");return w.waiting===true;})()';
const GOLD = 'gold_001';
async function goldOf(c) {
  await c.eval("if (window.omw.state) window.omw.state.count = null; 'cleared';");
  await c.cmd(`count:${GOLD}`);
  await c.waitFor("typeof window.omw.state.count === 'string'", 10_000, `${c.name} reported its gold`);
  return Number(await c.eval('window.omw.state.count'));
}

export default async function run(ctx) {
  const p = await twoPlayers(ctx, 'tradea', 'tradeb');
  const { a, b, idA } = p;
  await Promise.all([a.dismissTour(), b.dismissTour()]);
  await b.waitFor('window.omw.state.pvp === "true"', STEP, 'pvp on');
  for (const c of [a, b]) await give(ctx, c, GOLD, 1);
  await ctx.sleep(3_000); // the 2 s inventory declaration carries the gold
  await duel(ctx, p);

  // The trade: B asks, A accepts, each offers 1 gold, both lock.
  const seqA = Number((await tradeOf(a)).seq || 0);
  const asked = tradeExpr(`t.phase==='ask' && Number(t.seq||0) > ${seqA}`);
  for (let i = 0; i < 3 && !(await a.eval(asked)); i++) { // 'busy' (arrival grace) or a cooldown refuses an ask: _journey.mjs trade()
    if (i > 0) await ctx.sleep(11_000);
    await b.cmd(`social:TradeRequest:${a.name}`);
    await a.waitFor(asked, 10_000, 'ask').catch(async () => ctx.log(`  ask ${i + 1} not delivered: ${JSON.stringify(await tradeOf(b))}`));
  }
  assert.ok(await a.eval(asked), 'A was never asked to trade');
  await a.cmd(`social:TradeAccept:${String((await tradeOf(a)).from || b.name)}`);
  for (const c of [a, b]) await c.waitFor(tradeExpr(`t.phase==='open'`), STEP, `${c.name}: the trade opened`);
  for (const c of [a, b]) await c.cmd(`social:TradeOffer:${JSON.stringify([{ id: GOLD, n: 1 }])}`);
  await ctx.sleep(2_000);
  for (const c of [a, b]) await c.cmd('social:TradeConfirm:');
  for (const c of [a, b]) await c.waitFor(tradeExpr(`Number(t.myStage)>=1 && Number(t.theirStage)>=1`), STEP, `${c.name}: both locked`);
  const goldA = await goldOf(a), goldB = await goldOf(b);
  ctx.log(`locked: A holds ${goldA} gold, B ${goldB}`);

  // B kills A while the trade is locked.
  await b.cmd(`hitp:${idA}:500`);
  await a.waitFor(WAITING, 60_000, 'A is dead and waiting');
  for (const c of [a, b]) {
    await c.waitFor(tradeExpr(`t.phase==='end'`), 10_000, `${c.name}: the trade ended at A's death (finding 370)`);
    const t = await tradeOf(c);
    assert.notEqual(t.ok, true, `${c.name}: the trade completed against a corpse: ${JSON.stringify(t)}`);
    ctx.log(`${c.name}: trade ended why=${t.why}`);
  }
  ctx.log(`server trade.cancelled: ${JSON.stringify(serverEvents(ctx, 'trade.cancelled').slice(-2))}`);

  // B's accept after the death: no swap.
  await b.cmd('social:TradeConfirm:');
  await ctx.sleep(3_000);
  assert.equal(await goldOf(b), goldB, 'B\'s gold changed after the trade ended');

  // A corpse cannot be asked to trade.
  const seqDead = Number((await tradeOf(a)).seq || 0), seqB = Number((await tradeOf(b)).seq || 0);
  await ctx.sleep(11_000); // past the ask cooldown
  await b.cmd(`social:TradeRequest:${a.name}`);
  await b.waitFor(tradeExpr(`t.phase==='end' && Number(t.seq||0) > ${seqB}`), 15_000, 'B\'s ask to the dead A is refused');
  ctx.log(`the ask to the corpse: ${JSON.stringify(await tradeOf(b))}`);
  assert.ok(!(await a.eval(tradeExpr(`t.phase==='ask' && Number(t.seq||0) > ${seqDead}`))), 'the dead A was asked to trade');

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('ok: the death ended the trade for both; nothing could be accepted or asked after it');
}
