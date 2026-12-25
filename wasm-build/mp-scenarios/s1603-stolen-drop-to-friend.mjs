// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1603: A STOLEN ITEM DROPPED FOR A FRIEND STAYS STOLEN (OT3-1689, finding 195; s1246 is the
// trade path). A steals an owned item in Arrille's Tradehouse (takeowned), drops it (Player->Drop), and
// B picks it up (takenet:):
//   1. B's stored record names the item and its owner; A's no longer does (worldstate takeMarks).
//   2. B drops it back and A picks it up: A's record marks it again, B's is clean.
//   3. A drops it and picks it up again: A's mark is unchanged (your own drop moves nothing).
//   4. No Lua error; nothing from the server naming either player.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the nearest owned item is carriable and a single copy
// (one is dropped; by the files it is Elone's misc_com_bottle_14, 189 u from the door).
// RETAIL DATA + managed peer + TEST_HOOKS (takeowned, mwscript:, takenet:). Server-only fix: no
// rebake expected. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, STEP } from './_phase.mjs';
import { countOf } from './_journey.mjs';
import { keepAliveHp } from './_qmrun.mjs';
import { markAs, nameOf, noiseFor, recordUntil } from './_systems.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';

const SHOP = "Seyda Neen, Arrille's Tradehouse";
const MA = 1603, MB = 1604;
const lc = (s) => String(s).toLowerCase();
/** Expression: the net ids of `item` lying in the world on this screen (netObjects: {netId: record}). */
const netsOf = (item) => `Object.entries(JSON.parse(window.omw.state.netObjects||"{}")).filter(([,r])=>String(r).toLowerCase()===${JSON.stringify(lc(item))}).map(([k])=>k)`;
const markTotal = (doc, item) => (doc?.stolen ?? []).filter((e) => lc(e.item) === lc(item)).reduce((s, e) => s + Number(e.count || 0), 0);

async function markIs(ctx, marker, item, want, what) {
  const doc = await recordUntil(ctx, marker, (d) => markTotal(d, item) === want, 40_000);
  assert.equal(markTotal(doc, item), want, `${what}: stored marks of ${item} (${JSON.stringify(doc?.stolen ?? []).slice(0, 400)})`);
}

async function hand(ctx, giver, taker, item, what) {
  await giver.cmd(`mwscript:arrille:Player->Drop "${item}" 1`); // not drop:, which keeps the shelf's number: nobody is told (finding 1530)
  await taker.waitFor(`${netsOf(item)}.length === 1`, STEP, `${taker.name} sees ${what} on the ground`);
  const netId = await taker.eval(`${netsOf(item)}[0]`);
  await taker.cmd(`takenet:${netId}`);
  await taker.waitFor(`${netsOf(item)}.length === 0`, STEP, `${what} left the world on ${taker.name}`);
  await ctx.sleep(6_000);
  assert.ok(await countOf(taker, item) >= 1, `${taker.name} does not hold ${what}`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: SHOP };
  const a = await ctx.launchClient('sd-a', '', boot);
  const b = await ctx.launchClient('sd-b', '', boot);
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppets the shop`);
  const names = [nameOf(ctx, 'sd-a'), nameOf(ctx, 'sd-b')];
  for (const [c, m] of [[a, MA], [b, MB]]) await markAs(c, m);
  let on = true;
  const alive = (async () => { while (on) { for (const c of [a, b]) { try { const hp = keepAliveHp(String(await c.eval('window.omw.state.selfStats||""'))); if (hp) await c.cmd(`sethp:${hp}`); } catch { /* reload */ } } await ctx.sleep(1_000); } })();
  try {
    await a.cmd('takeowned');
    await a.waitFor('String(window.omw.state.takeOwned||"") !== ""', STEP, 'A picked something to steal');
    const what = String(await a.eval('window.omw.state.takeOwned'));
    assert.ok(!what.startsWith('none'), `nothing owned in this shop: ${what}`);
    const item = what.split(' of ')[0];
    await ctx.sleep(10_000);
    await markIs(ctx, MA, item, 1, 'after the theft, A');

    await hand(ctx, a, b, item, item);
    await markIs(ctx, MB, item, 1, 'after B picked up A\'s drop, B');
    await markIs(ctx, MA, item, 0, 'after B picked up A\'s drop, A');
    ctx.log(`ok: the mark of ${item} moved to B with the dropped item`);

    await hand(ctx, b, a, item, item);
    await markIs(ctx, MA, item, 1, 'after A picked it back, A');
    await markIs(ctx, MB, item, 0, 'after A picked it back, B');

    await hand(ctx, a, a, item, item);
    await markIs(ctx, MA, item, 1, 'after A re-took their own drop, A');
    ctx.log('ok: the mark came back to A, and A\'s own drop moved nothing');
  } finally { on = false; await alive; }

  const noise = noiseFor(ctx, names);
  assert.deepEqual(noise.map((e) => e.event), [], `the server objected: ${JSON.stringify(noise).slice(0, 800)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: a stolen item handed over on the floor kept its mark');
}
