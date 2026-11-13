// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s454: A BOUND DAGGER, CONJURED, SEEN, AND GONE WHEN IT EXPIRES. Ticket OT3-439 ("Bound
// Dagger"). Conjure Bound Dagger (retail spell "bound dagger", 60 s) makes an item that the
// engine puts in the right hand and removes again when the effect ends. That touches three
// systems that each have a rule about items: the inventory diff the server records (an item
// that appears with no source), the puppet's equipment a friend sees, and the removal. s115
// covers a summoned creature; no scenario covers a summoned ITEM.
//
// What it proves:
//   1. A casts the spell for real (use key, spell stance; prepareCast): a bound_dagger is in the
//      pack and equipped on A's engine (equippedIds).
//   2. B's puppet of A holds it (the puppet row's eq list), so a friend sees the blade.
//   3. The server did not treat the conjured item as a grant: no state.implausible_gain,
//      state.stat_refused or gain-refusal line for A, and the item is not left in A's stored
//      inventory once it has gone.
//   4. When the 60 s run out, the dagger is gone from A's pack and from B's view of A's hands,
//      and A's own pack holds no bound_dagger (a re-login would otherwise keep a permanent
//      free weapon).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the item's record id is bound_dagger (the engine's own "Conjure Bound Dagger" creates it)
//     and the effect is equipped automatically; equippedIds lists record ids.
//   - the expiry is done by the engine inside ~75 s of game-clock-independent real time (the
//     effect duration is real-time seconds on the avatar's and the client's clock alike).
// RETAIL DATA + the sim peer. Unrun at commit time.
import assert from 'node:assert/strict';
import { prepareCast } from './_spell.mjs';
import { RETAIL, SEYDA } from './_phase.mjs';
import { STEP, countOf, srvMatching, storedDocs } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const DAGGER = 'bound_dagger', SPELL = 'bound dagger';

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('bound-a', '', BOOT), ctx.launchClient('bound-b', '', BOOT)]);
  for (const c of [a, b]) await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, `${c.name} settled`);
  const idA = String(await a.eval('window.omw.state.playerId'));
  const rowOf = `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(idA)}]||{})`;
  await b.waitFor(`${rowOf}.x !== undefined`, 120_000, 'B draws A');
  const noise0 = srvMatching(ctx, /implausible_gain|stat_refused|gain_refused|inventory_refused/i).length;
  assert.equal(await countOf(a, DAGGER), 0, 'A starts with a bound dagger');

  // --- 1. the cast.
  await prepareCast(a, ctx, SPELL, 'conjuration');
  const equipped = `String(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(DAGGER)}) >= 0`;
  let t0 = 0;
  for (let i = 0; i < 5 && !t0; i++) {
    await a.cmd('setmp:' + a.mpPool);
    await a.cmd('press:500');
    await ctx.sleep(2_500);
    if (await countOf(a, DAGGER) >= 1) t0 = Date.now();
    else ctx.log(`cast ${i + 1}: no ${DAGGER} yet; pressing again`);
  }
  assert.ok(t0, `the cast never conjured a ${DAGGER}: magicka ${await a.eval('window.omw.state.selfMagicka')}`);
  await a.waitFor(equipped, STEP, 'the conjured dagger is equipped on A');

  // --- 2. a friend sees it.
  await b.waitFor(`(${rowOf}.eq||[]).indexOf(${JSON.stringify(DAGGER)}) >= 0`, 90_000, "B's puppet of A holds the bound dagger")
    .catch(async (e) => { ctx.log(`B's row of A: ${await b.eval(`JSON.stringify(${rowOf})`)}; A equippedIds=${await a.eval('window.omw.state.equippedIds')}`); throw e; });
  ctx.log('ok: conjured, equipped, and held on the friend\'s screen');

  // --- 3. nothing flagged while it lives.
  await ctx.sleep(6_000);
  const noise = srvMatching(ctx, /implausible_gain|stat_refused|gain_refused|inventory_refused/i).slice(noise0);
  assert.deepEqual(noise.map((e) => e.event), [], `the server flagged the conjured item: ${JSON.stringify(noise).slice(0, 600)}`);

  // --- 4. it expires, everywhere.
  const left = Math.max(1_000, t0 + 60_000 - Date.now());
  await ctx.sleep(left + 8_000);
  let n = await countOf(a, DAGGER);
  for (const until = Date.now() + 30_000; n > 0 && Date.now() < until; await ctx.sleep(2_000)) n = await countOf(a, DAGGER);
  assert.equal(n, 0, `the dagger is still in A's pack ${Math.round((Date.now() - t0) / 1000)} s after the cast (a 60 s spell)`);
  await b.waitFor(`(${rowOf}.eq||[]).indexOf(${JSON.stringify(DAGGER)}) < 0`, 60_000, "B's puppet of A still holds the expired dagger");
  await ctx.sleep(6_000); // the inventory declaration lags the pack by up to 2 s
  const held = (await storedDocs(ctx)).filter((d) => JSON.stringify(d.inventory ?? d.items ?? {}).toLowerCase().includes(DAGGER));
  assert.equal(held.length, 0, 'the expired dagger is still in a stored inventory (a re-login would keep a free weapon)');
  assert.equal(a.luaErrors().length + b.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().concat(b.luaErrors()).join('\n'));
  ctx.log('PASS: Conjure Bound Dagger put a blade in the hand, the friend saw it, the server did not flag it, and it was gone everywhere at expiry');
}
