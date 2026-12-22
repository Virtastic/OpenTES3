// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1560: A RELOG KEEPS A USED POWER USED AND THE REAL ITEM UNDER A BOUND ONE (OT3-1599; findings
// 132/OT3-1596 and 133/OT3-1597, docs/sp-with-friends). A save game kept both: Spells::mUsedPowers
// and Player::mPreviousItems. The browser restores from the server record, which had neither, so
// a relog recharged every greater power and left the weapon a bound blade had replaced unequipped.
//
// What it proves (one client, one relog, so it stays cheap):
//   1. A uses the greater power Woad (the real use key): the stored doc's powers.woad is set.
//   2. A wears an iron dagger and casts Bound Dagger over it (60 s): the bound blade is in the hand.
//   3. A relogs inside the 60 s. The record still has powers.woad at the same time, and a
//      second Woad press after the relog is refused by the engine (the stored time does not
//      move: a recharged power would be used again and stamped later).
//   4. When the bound effect ends, the iron dagger is back in A's hand (not just in the pack).
// OT3-1631: the power is Woad (Morrowind.esm SPEL type 5, a Power: Shield on self). It was
// Wombburn, which is the Atronach's ABILITY (type 1): an ability cannot be selected, so
// learnspell left nothing selected, the engine never raised the spell stance, and proof run
// 4af9ae17 failed both tries at "the spell stance is up" (41 s). s1560plan.test.ts reads the type.
// Finding 134 (Corprus worsenings, OT3-1598) is not driven here: a worsening needs a game day,
// and Corprus is a quest disease; its proof is corprusworsen.test.ts and the Lua runner.
// ASSUMPTION ONLY A RUN CAN CONFIRM: the relog (no puppet wait) finishes inside the bound spell's
// 60 s; if the retail rejoin is slower, the blade ends before the restore and step 4 proves less.
// RETAIL DATA + managed peer + TEST_HOOKS (learnspell, setskill, setmp, setmpbase, press, stance,
// equip:, count:). Needs the engine rebake with findings 132/133. Unrun at commit time.
import assert from 'node:assert/strict';
import { prepareCast } from './_spell.mjs';
import { RETAIL, SEYDA, relog } from './_phase.mjs';
import { STEP, countOf, storedDocs } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const POWER = 'woad', BOUND = 'bound dagger', BLADE = 'bound_dagger', REAL = 'iron dagger';
const CARRIED_RIGHT = 16;

async function powerAt(ctx) {
  for (const d of await storedDocs(ctx)) if (d.powers && typeof d.powers[POWER] === 'number') return d.powers[POWER];
  return undefined;
}
const wearing = (id) => `String(window.omw.state.equippedIds||"").toLowerCase().split(",").map(function(s){return s.trim();}).indexOf(${JSON.stringify(id)}) >= 0`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let a = await ctx.launchClient('pw-a', '', BOOT);
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, 'A settled');

  // --- 1. the power, used for real.
  await prepareCast(a, ctx, POWER, 'destruction');
  let at0;
  for (let i = 0; i < 5 && at0 === undefined; i++) {
    await a.cmd('press:500');
    await ctx.sleep(4_000); // the 1 s progression tick, then the doc
    at0 = await powerAt(ctx);
  }
  assert.ok(at0 !== undefined, 'the used power never reached the record (PlayerPowers)');
  ctx.log(`ok: ${POWER} used at game hour ${at0}`);

  // --- 2. a real dagger, then a bound one over it.
  await a.cmd(`equip:${REAL}:${CARRIED_RIGHT}`);
  await a.waitFor(wearing(REAL), STEP, 'A wears the iron dagger');
  await prepareCast(a, ctx, BOUND, 'conjuration');
  let t0 = 0;
  for (let i = 0; i < 5 && !t0; i++) {
    await a.cmd('setmp:' + a.mpPool);
    await a.cmd('press:500');
    await ctx.sleep(2_500);
    if (await countOf(a, BLADE) >= 1) t0 = Date.now();
  }
  assert.ok(t0, 'the Bound Dagger cast never conjured a blade');
  await a.waitFor(wearing(BLADE), STEP, 'the bound blade is in the hand');
  await ctx.sleep(4_000); // the equipment declaration reaches the server

  // --- 3. relog inside the 60 s.
  a = await relog(ctx, a, 'pw-a', BOOT, { puppets: false });
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, 'A settled again');
  assert.equal(await powerAt(ctx), at0, 'the relog changed or cleared the used power in the record');
  await prepareCast(a, ctx, POWER, 'destruction');
  for (let i = 0; i < 2; i++) { await a.cmd('press:500'); await ctx.sleep(4_000); }
  assert.equal(await powerAt(ctx), at0, 'the power was used again after the relog: it had been recharged (finding 132)');
  ctx.log('ok: the power stayed used over the relog');

  // --- 4. the bound effect ends; the real dagger comes back in hand.
  await ctx.sleep(Math.max(1_000, t0 + 60_000 - Date.now()) + 8_000);
  let n = await countOf(a, BLADE);
  for (const until = Date.now() + 30_000; n > 0 && Date.now() < until; await ctx.sleep(2_000)) n = await countOf(a, BLADE);
  assert.equal(n, 0, 'the bound blade outlived its 60 s');
  await a.waitFor(wearing(REAL), 30_000, 'the iron dagger did not come back in hand after the bound blade ended (finding 133)')
    .catch(async (e) => { ctx.log(`equippedIds=${await a.eval('window.omw.state.equippedIds')} iron daggers in pack=${await countOf(a, REAL)}`); throw e; });
  assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  ctx.log('PASS: a relog kept the used greater power used and gave back the dagger the bound blade had replaced');
}
