// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1800: A TRADE NEVER LIFTS A PACK PAST THE DECLARABLE CAP (OT3-1748, finding 390). A and B
// each hold 60,000,000 gold (a 100,000,000 cap per declared gold entry, playerstate.ts MAX_GOLD):
//   1. A offers B 50,000,000 gold; both lock and accept. The trade ends ok=false why
//      'too_much:gold_001'; neither pack moved (client counts and the stored records).
//   2. A offers B 40,000,000 (B reaches exactly the cap): the trade goes through.
//   3. A relog of B keeps 100,000,000 (no inventory_shape refusal for B in the server log).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: mwscript:<ref>:player->AddItem runs the explicit-
// reference line on the nearest Arrille ref and the server takes the gain (observe mode); the
// trade mirror reports why on a refused end. RETAIL DATA + managed peer + TEST_HOOKS.
// Server-only fix: no engine rebake. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, relog } from './_phase.mjs';
import { countOf, countUntil, mirror, trade, GOLD } from './_journey.mjs';
import { keepAliveHp } from './_qmrun.mjs';
import { markAs, nameOf, recordUntil, invCount } from './_systems.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';

const SHOP = "Seyda Neen, Arrille's Tradehouse";
const MA = 1800, MB = 1801;
const START = 60_000_000, CAP = 100_000_000;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: SHOP };
  const a = await ctx.launchClient('cap-a', '', boot);
  let b = await ctx.launchClient('cap-b', '', boot);
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppets the shop`);
  const names = [nameOf(ctx, 'cap-a'), nameOf(ctx, 'cap-b')];
  for (const [c, m] of [[a, MA], [b, MB]]) await markAs(c, m);
  let on = true;
  const alive = (async () => { while (on) { for (const c of [a, b]) { try { const hp = keepAliveHp(String(await c.eval('window.omw.state.selfStats||""'))); if (hp) await c.cmd(`sethp:${hp}`); } catch { /* reload */ } } await ctx.sleep(1_000); } })();
  try {
    for (const c of [a, b]) {
      const have = await countOf(c, GOLD);
      await c.cmd(`mwscript:arrille:player->AddItem gold_001 ${START - have}`);
      assert.equal(await countUntil(ctx, c, GOLD, (n) => n === START), START, `${c.name} holds ${START} gold`);
    }
    for (const m of [MA, MB]) await recordUntil(ctx, m, (d) => invCount(d, GOLD) === START, 40_000);

    // 1. Over the cap: refused, nothing moved.
    const err = await trade(ctx, a, b, names[0], names[1], [{ id: GOLD, n: 50_000_000 }], []).then(() => null, (e) => e);
    assert.ok(err, 'a trade that lifts B to 110,000,000 gold went through');
    for (const c of [a, b]) {
      await c.waitFor(`JSON.parse(window.omw.state.trade||'{}').phase === 'end'`, 15_000, `${c.name}: the refused trade ended`);
      const t = await mirror(c, 'trade');
      assert.equal(String(t.why), `too_much:${GOLD}`, `${c.name}: the refused trade's reason: ${JSON.stringify(t)}`);
    }
    await ctx.sleep(5_000);
    for (const c of [a, b]) assert.equal(await countOf(c, GOLD), START, `${c.name}'s gold moved on a refused trade`);
    for (const m of [MA, MB]) {
      const d = await recordUntil(ctx, m, (x) => invCount(x, GOLD) === START, 20_000);
      assert.equal(invCount(d, GOLD), START, `stored gold of ${m} moved on a refused trade`);
    }
    ctx.log('ok: the trade over the cap ended too_much and moved nothing');

    // 2. Exactly the cap goes through.
    await ctx.sleep(11_000); // the ask cooldown
    await trade(ctx, a, b, names[0], names[1], [{ id: GOLD, n: CAP - START }], []);
    assert.equal(await countUntil(ctx, b, GOLD, (n) => n === CAP), CAP, 'B holds exactly the cap');
    await recordUntil(ctx, MB, (d) => invCount(d, GOLD) === CAP, 40_000);

    // 3. The cap survives a relog with no malformed declaration.
    b = await relog(ctx, b, 'cap-b', boot);
    assert.equal(await countUntil(ctx, b, GOLD, (n) => n === CAP), CAP, 'B\'s gold after the relog');
    const shape = String(ctx.serverLogTail(400_000)).split('\n').filter((l) => l.includes('inventory_shape') && l.includes(names[1]));
    assert.equal(shape.length, 0, `B's declarations were refused as malformed: ${JSON.stringify(shape).slice(0, 600)}`);
  } finally { on = false; await alive; }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: a trade cannot carry a pack past the declarable cap; exactly the cap holds through a relog');
}
