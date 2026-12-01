// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1335: TWO PLAYERS AT THE SPELLMAKER AND THE ENCHANTER, AT ONCE AND IN TURN (OT3-1063, the
// single-player game with friends: pass 10 read the code of these two services for two players,
// this plays it). In Morrowind one player has Estirdalin (Spellmaking) and Galbedir (Enchanting)
// in Balmora's Guild of Mages to themselves. With a friend, each must get the real window while
// the other is in a window of the same NPC or the other one, and closing a window without buying
// must cost neither of them anything nor move a purse.
//
//   1. A and B in Balmora, Guild of Mages, 500 gold each (the server has seen it).
//   2. AT ONCE, TWO NPCS: A opens Estirdalin's SpellCreation window while B opens Galbedir's
//      Enchanting window; both open (the bot's service:); both close.
//   3. IN TURN, SWAPPED: A at Galbedir (Enchanting), B at Estirdalin (SpellCreation).
//   4. AT ONCE, ONE NPC: A and B both open Estirdalin's SpellCreation window at the same moment
//      (s1240 does this with a trainer): both open.
//   5. Nothing bought: each player's gold and each player's view of both purses are what they
//      were; the stored gold matches the engines.
//   6. No refusal (a dialogue lock held against the friend), anomaly, rubber-band or kick naming
//      either player; no Lua errors.
// NOT COVERED, A HARNESS GAP: the quest bot has no verb that fills and buys a SpellCreation or
// Enchanting window (effects, the soul gem, the Buy button: MWGui::SpellCreationDialog and
// EnchantingDialog only take GUI input). The fee path is the generic one (player.lua
// GOLD_SERVICE_MODES -> the purse watch -> worldstate.ts merchantGold, a purse RISE), which s1240
// (Training) and s1243 (Travel) play; the records a purchase makes cross to the friend and to the
// peer's avatar as s71's mkspell:/mkench: records do. A `svc:buy:` hook in the engine (TEST_HOOKS)
// would close it.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - a ?start= into the Balmora hall puts both within reach of Estirdalin and Galbedir;
//   - both serve a non-member (vanilla: they do), so service: is not 'refused';
//   - the dialogue lock lets two characters talk to one NPC at once (s1240's trainer did).
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, give:). Unrun at commit time.
// Scenario only: no client Lua or engine change, no rebake.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { STEP, GOLD } from './_journey.mjs';
import { closeAll, goldOf, goodbye, openService, purseOf, talkTo } from './_dialogue.mjs';
import { invCount, markAs, nameOf, noiseFor, recordUntil } from './_systems.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

export const HALL = 'Balmora, Guild of Mages';
export const SPELLMAKER = 'estirdalin', ENCHANTER = 'galbedir';
export const MA = 1338, MB = 1339;

/** Talk to `npc` and open its `mode` window; then close it without buying. */
async function visit(ctx, c, npc, mode, side) {
  await talkTo(ctx, c, npc, { side });
  const r = await openService(c, mode);
  await ctx.sleep(2_000); // the window stays up a moment, as a player's would
  await goodbye(c).catch(() => {});
  await closeAll(c);
  return r;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: HALL };
  const a = await ctx.launchClient('se-a', '', boot);
  const b = await ctx.launchClient('se-b', '', boot);
  const names = [nameOf(ctx, 'se-a'), nameOf(ctx, 'se-b')];

  // --- 1. in the hall, with gold.
  for (const [c, m] of [[a, MA], [b, MB]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await markAs(c, m);
    for (let i = 0; i < 5; i++) await c.cmd('give:gold_100');
  }
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `the server acknowledged ${c.name}'s gold`);
  }
  const g0 = { a: await goldOf(a), b: await goldOf(b) };
  assert.ok(g0.a >= 500 && g0.b >= 500, `the gold did not arrive (A ${g0.a}, B ${g0.b})`);
  const purses0 = {};
  for (const [k, c] of [['a', a], ['b', b]]) {
    purses0[k] = { s: await purseOf(c, SPELLMAKER), e: await purseOf(c, ENCHANTER) };
  }

  // --- 2. at once, two NPCs.
  await Promise.all([visit(ctx, a, SPELLMAKER, 'SpellCreation', 0), visit(ctx, b, ENCHANTER, 'Enchanting', Math.PI)]);
  ctx.log('ok: A at the spellmaker and B at the enchanter at once');
  // --- 3. in turn, swapped.
  await visit(ctx, a, ENCHANTER, 'Enchanting', 0);
  await visit(ctx, b, SPELLMAKER, 'SpellCreation', Math.PI);
  ctx.log('ok: swapped, in turn');
  // --- 4. at once, one NPC.
  await Promise.all([visit(ctx, a, SPELLMAKER, 'SpellCreation', 0), visit(ctx, b, SPELLMAKER, 'SpellCreation', Math.PI)]);
  ctx.log('ok: both at the spellmaker at once');

  // --- 5. nothing bought, nothing paid.
  await ctx.sleep(8_000);
  for (const [k, c] of [['a', a], ['b', b]]) {
    assert.equal(await goldOf(c), g0[k], `${c.name} paid for a window it closed`);
    assert.equal(await purseOf(c, SPELLMAKER), purses0[k].s, `${c.name}'s view of Estirdalin's purse moved`);
    assert.equal(await purseOf(c, ENCHANTER), purses0[k].e, `${c.name}'s view of Galbedir's purse moved`);
  }
  for (const [m, g, who] of [[MA, g0.a, 'A'], [MB, g0.b, 'B']]) {
    const d = await recordUntil(ctx, m, (x) => invCount(x, GOLD) === g);
    assert.equal(invCount(d, GOLD), g, `${who}'s stored gold is ${invCount(d, GOLD)}, the engine ${g}`);
  }

  // --- 6. quiet.
  const noise = noiseFor(ctx, names);
  assert.deepEqual(noise.map((e) => e.event), [], `the server objected to a service window: ${JSON.stringify(noise).slice(0, 800)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: two players used the spellmaker and the enchanter at once and in turn, and closing cost nothing');
}
