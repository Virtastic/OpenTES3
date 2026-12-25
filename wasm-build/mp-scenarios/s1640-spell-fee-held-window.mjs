// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1640: A SERVICE FEE PAID AND THE WINDOW HELD OPEN 45 s IS NOT AN UNPAID FEE (OT3-1063 finding
// 220, OT3-1699). The purse op of a service window goes out only when the window closes; the pack's
// fall reaches the server on the 2 s beat and was kept as credit for FEE_PAIR_MS = 30 s. A player
// who paid and then read the list for longer got `world.merchant_gold_anomaly why:"fee_unpaid"`.
//
// Why the Spells window and not Training: TrainingWindow::onTrainingFinished closes the window
// (and the conversation) itself, so a training's purse op always leaves within ~2 s of the fall.
// The Spells window (SpellBuyingWindow::onSpellButtonClick) stays open after a purchase, which is
// the honest long-window case finding 220 is about. The new bot command spellbuy:<id> clicks the
// row (mwmp/luabindings.cpp testDialogueRun "spellbuy", questbot.lua steps.spellbuy).
//
// Balmora Guild of Mages, Marayn Dren (spell merchant). A buys the first offered of SPELLS whose
// price is above the merchant's purse as A's engine sees it (so the whole price is fee, not
// explained by the starting purse), keeps the window open HOLD_MS, closes it, waits WATCH_MS (past
// FEE_PAIR_MS again): no merchant_gold_anomaly, no ledger noise naming A, the gold held.
// B stands beside A the whole time, as the friend who waits: B's own purse view is untouched.
// RETAIL DATA + managed peer + TEST_HOOKS. Needs the engine rebake that carries spellbuy. Unrun.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { STEP, srv } from './_journey.mjs';
import { bot, goldOf, openService, purseOf, talkTo, closeAll } from './_dialogue.mjs';
import { heldByPeer } from './_dayone.mjs';
import { markAs, nameOf, noiseFor } from './_systems.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const retail = true;

export const SHOP = 'Balmora, Guild of Mages';
export const MERCHANT = 'marayn dren';
export const SPELLS = ['fireball', 'shockball', 'frostball', 'levitate', 'chameleon', 'fire bite', 'frostbite', 'shock'];
export const PURSE = 'gold_100', PILES = 30;
export const HOLD_MS = 45_000;        // > FEE_PAIR_MS (30 s): the case finding 220 broke
export const WATCH_MS = 40_000;       // > FEE_PAIR_MS after the close: unpaidFee would have fired
export const MA = 1640, MB = 1641;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: SHOP };
  const a = await ctx.launchClient('sf-a', '', boot);
  const b = await ctx.launchClient('sf-b', '', boot);
  const names = [nameOf(ctx, 'sf-a'), nameOf(ctx, 'sf-b')];
  for (const [c, m] of [[a, MA], [b, MB]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await markAs(c, m);
    await heldByPeer(c, SHOP);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(MERCHANT)}]`, 120_000, `${c.name} sees ${MERCHANT}`);
  }
  for (let i = 0; i < PILES; i++) await a.cmd(`give:${PURSE}`);
  await a.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, 'the server acknowledged A\'s gold');
  await ctx.sleep(4_000);
  const purse0 = await purseOf(a, MERCHANT), purseB0 = await purseOf(b, MERCHANT);

  // --- 1. buy a spell priced above the purse; the window stays open.
  await talkTo(ctx, a, MERCHANT, { side: 0 });
  await openService(a, 'SpellBuying');
  const g0 = await goldOf(a);
  let got = null; const tried = [];
  for (const id of SPELLS) {
    const r = await bot(a, `spellbuy:${id}`, { allowFail: true, what: `buy ${id}` });
    tried.push(`${id}: ${r.result}${r.ok ? ' ' + r.price : ''}`);
    if (r.ok) { got = r; break; }
  }
  assert.ok(got, `${MERCHANT} sold none of ${SPELLS.join(', ')}: ${tried.join('; ')}`);
  assert.equal(got.mode, 'SpellBuying', `the Spells window closed on the purchase (${got.mode}): the held-window case is not reached`);
  assert.ok(got.price > purse0, `${got.spell} cost ${got.price}, not above ${MERCHANT}'s purse ${purse0}: the fee would be excused by the purse, not the pack`);
  ctx.log(`bought ${got.spell} for ${got.price} (purse ${purse0}); holding the window ${HOLD_MS / 1000} s`);
  const anomalies0 = srv(ctx, 'world.merchant_gold_anomaly').length;

  // --- 2. read the list for 45 s, then close.
  await ctx.sleep(HOLD_MS);
  assert.equal(String(await a.eval('window.omw.state.uiMode||"none"')), 'SpellBuying', 'the Spells window did not stay open for the hold');
  await closeAll(a);
  await ctx.sleep(WATCH_MS);

  // --- 3. quiet: the fee was paid from the pack and nothing was noted.
  const late = srv(ctx, 'world.merchant_gold_anomaly').slice(anomalies0).filter((e) => e.by === names[0]);
  assert.deepEqual(late, [], `A's honest fee was noted after a ${HOLD_MS / 1000} s window (finding 220): ${JSON.stringify(late).slice(0, 600)}`);
  assert.equal(await goldOf(a), g0 - got.price, 'A\'s payment did not hold');
  assert.equal(await purseOf(a, MERCHANT), purse0 + got.price, `A's view of ${MERCHANT}'s purse did not rise by the fee`);
  assert.equal(await purseOf(b, MERCHANT), purseB0, 'A\'s fee reached B\'s view of the purse');
  const noise = noiseFor(ctx, names);
  assert.deepEqual(noise.map((e) => e.event), [], `honest spell buying taken for cheating: ${JSON.stringify(noise).slice(0, 800)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: a ${got.price} gold spell paid and the window held ${HOLD_MS / 1000} s; no fee_unpaid, no noise`);
}
