// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2590: A BARGAIN POTION HEALS WHAT IT SAYS (finding 2930, OT3-3835). One point a second for five seconds: too little to be said
// at each look, so nothing was said, the bottle was gone and the bar went 15, 16, 17 and back to 15. A drinks, B stands by.
//   1. over-encumbered, the inventory window open: one bottle fewer, 5 points more, on A's page, on the bars the sim peer reports
//      and on B's page; none of the three falls back on the way.
//   2. the same with the window closed.   3. the server's record holds it.   4. A signs in again: the health is still there, and
//      the next bottle heals too.
// SEAMS (logged): the bottles and the weight by give:, the wound by a script's loss of health. use: is the engine's own UseItem.
// Not by sethpbase: (27 December): the server takes a maximum nobody earned back at the login, 95 to 30, and the healing with it.
// RETAIL DATA + managed peer + TEST_HOOKS. Needs an engine and a server with the finding. Played 27 December (jan-rc6):
// 1 to 3 pass, 35 to 40 and 40 to 45 on all three; 4 failed by that maximum.
import assert from 'node:assert/strict';
import { RETAIL, STEP, relog, seydaPair } from './_phase.mjs';
import { invCount, markAs, recordUntil } from './_systems.mjs';
import { loseHealth } from './_orders.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000; // about 8 expected: three boots and four drinks of 12 s

const POTION = 'p_restore_health_b', POINTS = 5, HEAVY = 'iron_cuirass', LOADS = 12, MARK = 2930, WOUNDED = 12;

const peerBar = async (c) => Number(String(await c.eval('window.omw.state.selfStats')).split('/')[0]);
const pageBar = async (c) => Number(await c.eval('window.omw.state.hp'));
async function countOf(c, id) {
  await c.eval("window.omw.state.count = null; 'cleared'");
  await c.cmd(`count:${id}`);
  await c.waitFor("typeof window.omw.state.count === 'string'", 10_000, `count of ${id} answered`);
  return Number(await c.eval('window.omw.state.count'));
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, { 2930: 'a potion of one point a second heals its five points, and they stay' });
  await v.play(async () => {
    let [a, b] = await v.need('both in Seyda Neen', () => seydaPair(ctx, ['drink-a', 'drink-b']));
    const onB = `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(String(await a.eval('window.omw.state.playerId')))}]||{}).hp`;
    let friend = onB;
    await v.need('A over-encumbered, with room to heal', async () => {
      await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'A is settled');
      await a.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 120_000, 'the sim peer reports the bars');
      await markAs(a, MARK);
      const max = Number(String(await a.eval('window.omw.state.selfStats')).split('/')[1]);
      assert.ok(max >= WOUNDED + 3 * POINTS, `a maximum of ${max} has no room for three bottles`);
      assert.ok(await loseHealth(ctx, a, 'fargoth', WOUNDED), 'A is wounded, for the simulator too');
      ctx.log(`SEAM: ${LOADS} ${HEAVY} and 4 ${POTION} by give:`);
      for (let i = 0; i < LOADS; i++) { await a.cmd(`give:${HEAVY}`); await ctx.sleep(150); }
      for (let i = 0; i < 4; i++) { await a.cmd(`give:${POTION}`); await ctx.sleep(150); }
      for (const end = Date.now() + STEP; Date.now() < end && (await countOf(a, HEAVY) < LOADS || await countOf(a, POTION) < 4);) await ctx.sleep(1_000);
      assert.equal(await countOf(a, HEAVY), LOADS, 'the weight is in the pack');
      assert.equal(await countOf(a, POTION), 4, 'four bottles');
      await b.waitFor(`Number(${friend}) > 0`, 60_000, 'B is told of A\'s health');
      await ctx.sleep(4_000);
    });

    const drink = async (how) => {
      const bars = { page: () => pageBar(a), peer: () => peerBar(a), friend: async () => Number(await b.eval(friend)) };
      const had = await countOf(a, POTION), from = {}, top = {}, seen = {}, below = {};
      for (const k of Object.keys(bars)) { from[k] = top[k] = await bars[k](); seen[k] = [from[k]]; below[k] = 0; }
      await a.cmd(`use:${POTION}`);
      const back = [];
      for (const end = Date.now() + 12_000; Date.now() < end; await ctx.sleep(250)) {
        for (const k of Object.keys(bars)) {
          const n = await bars[k]();
          if (Math.round(n) !== Math.round(seen[k].at(-1))) seen[k].push(n);
          // A page's bar is rounded to a point: a tenth to and fro can look like one, for one look.
          below[k] = n < top[k] - 0.6 ? below[k] + 1 : 0;
          if (below[k] >= 2 || n < top[k] - 1.6) back.push(`${k} ${top[k]} -> ${n}`);
          top[k] = Math.max(top[k], n);
        }
      }
      for (const k of Object.keys(bars)) ctx.log(`  ${how}, ${k}: ${seen[k].map((n) => Math.round(n * 10) / 10).join(' ')}`);
      assert.equal(await countOf(a, POTION), had - 1, 'one bottle fewer');
      assert.deepEqual(back.slice(0, 3), [], 'no bar fell back');
      for (const k of Object.keys(bars)) {
        const got = await bars[k]() - from[k];
        assert.ok(Math.abs(got - POINTS) <= 1.1, `${k}: the potion gave ${got.toFixed(1)} of ${POINTS}`);
      }
    };

    await v.beat([2930], 'over-encumbered, the inventory open', async () => {
      await a.cmd('ui:Interface');
      await a.waitFor('String(window.omw.state.uiMode||"") === "Interface"', STEP, 'the inventory is open');
      await ctx.sleep(2_000);
      await drink('window open');
    }, { ms: 90_000 });
    await a.cmd('bot:close');
    await v.need('the inventory closed', () => a.waitFor('String(window.omw.state.uiMode||"none") === "none"', STEP, 'the inventory is closed'));
    await v.beat([2930], 'over-encumbered, no window', () => drink('window closed'), { ms: 90_000 });

    let kept = 0;
    await v.beat([2930], 'the record holds the healing and two bottles', async () => {
      kept = await peerBar(a);
      const doc = await recordUntil(ctx, MARK, (d) => Math.abs(Number(d?.stats?.dynamic?.hp?.c) - kept) <= 1 && invCount(d, POTION) === 2);
      assert.ok(Math.abs(Number(doc?.stats?.dynamic?.hp?.c) - kept) <= 1, `health ${doc?.stats?.dynamic?.hp?.c} in the record, ${kept} on the bar`);
      assert.equal(invCount(doc, POTION), 2, 'two bottles in the record');
    }, { ms: 60_000 });

    await v.need('A signs in again', async () => {
      a = await relog(ctx, a, 'drink-a');
      friend = `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(String(await a.eval('window.omw.state.playerId')))}]||{}).hp`;
      await a.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 120_000, 'the sim peer reports the bars');
      await b.waitFor(`Number(${friend}) > 0`, 60_000, 'B is told of A\'s health');
      await ctx.sleep(5_000);
    });
    await v.beat([2930], 'after a login the healing is there, and the next bottle heals', async () => {
      const now = await peerBar(a);
      assert.ok(kept > 0 && Math.abs(now - kept) <= 1.1, `health ${now} after the login, ${kept} before`);
      await drink('after a login');
    }, { ms: 90_000 });
    assert.deepEqual([...a.luaErrors(), ...b.luaErrors()], [], 'no Lua error');
  });
}
