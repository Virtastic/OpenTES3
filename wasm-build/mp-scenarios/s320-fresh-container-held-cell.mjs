// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s320: A CONTAINER NOBODY OPENED YET CAN BE LOOTED AND BOUGHT FROM IN A PEER-HELD CELL (OT3-278).
// Since OT3-130 only the cell's holder (the sim peer) may make a container's first contents
// canonical, and nothing on the peer opened a chest or a merchant by itself: a player's first open
// got no state, every take was answered `nostate` and undone ("still opening"), and a purchase was
// removed again. Now the server asks the holder (ContainerSeedAsk) and serves everyone from its seed.
//   1. A and B each loot the same fresh barrel (BARREL, nearest of that record): both keep the item
//      (per-character loot), and no take was refused.
//   2. A and B each buy one ware from the same merchant: both hold it after the window closes.
//   3. A sells a bound item (Azura's Star, OT3-178): the server refuses the put ('bound') and the
//      item comes BACK into A's pack instead of vanishing.
// RETAIL DATA + the managed sim peer. Written without a run (no harness in the authoring session).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const BARREL = process.env.S320_BARREL || 'barrel_01';
const BOUND = 'misc_soulgem_azura';

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  const [a, b] = await Promise.all([ctx.launchClient('s320-a', '', BOOT), ctx.launchClient('s320-b', '', BOOT)]);
  for (const c of [a, b]) {
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: the cell is peer-held`);
  }
  const count = async (c, id) => {
    await c.cmd(`count:${id}`);
    await ctx.sleep(400);
    return Number(await c.eval('window.omw.state.count||"-1"'));
  };
  const refused = (c) => c.logMatches(/\[mp\] container op rejected/);

  // 1. The fresh barrel.
  for (const c of [a, b]) {
    await c.cmd(`loot:${BARREL}:*`);
    await c.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, `${c.name}: the loot command ran`);
    const res = String(await c.eval('window.omw.state.lootTest'));
    if (res === 'no-corpse') { ctx.log(`SKIP: no ${BARREL} near ${c.name} (set S320_BARREL)`); return; }
    const item = String(await c.eval('window.omw.state.lootItem||""'));
    if (!item) { ctx.log(`${c.name}: the canonical ${BARREL} was empty`); continue; }
    await ctx.sleep(6_000); // the seed round trip, the take's answer and any undo
    assert.ok(await count(c, item) >= 1, `${c.name} lost the ${item} looted from a fresh ${BARREL} (still opening?)`);
    assert.deepEqual(refused(c), [], `${c.name}: a take from the fresh ${BARREL} was refused`);
    await c.eval('window.omw.state.lootTest = ""; window.omw.state.lootItem = ""');
  }

  // 2. The fresh merchant: a shared NPC both can reach.
  const npcsOf = async (c) => JSON.parse(await c.eval('window.omw.state.cellNpcs||"[]"'));
  const [na, nb] = await Promise.all([npcsOf(a), npcsOf(b)]);
  const npc = na.find((r) => nb.includes(r));
  assert.ok(npc, 'no NPC both clients see');
  const stockOf = async (c) => Object.values(JSON.parse(await c.eval('window.omw.state.containerItems||"{}"')))
    .find((s) => Object.keys(s).some((id) => !id.startsWith('gold_') && s[id] > 0));
  for (const c of [a, b]) {
    await c.cmd(`barter:open:${npc}`);
    await c.waitFor('(window.omw.state.barterGold||"") !== ""', STEP, `${c.name} opened a barter window`);
    await c.waitFor('Object.keys(JSON.parse(window.omw.state.containerItems||"{}")).length > 0', STEP,
      `${c.name}: the merchant's stock never got a state (the holder's seed)`);
    const stock = await stockOf(c);
    const ware = stock && Object.keys(stock).find((id) => !id.startsWith('gold_') && stock[id] > 0);
    if (!ware) { ctx.log(`SKIP: "${npc}" has nothing to sell`); return; }
    const before = await count(c, ware);
    await c.cmd(`barter:buy:${ware}`);
    await ctx.sleep(1_500);
    await c.cmd('barter:close');
    await ctx.sleep(6_000);
    assert.ok(await count(c, ware) > before, `${c.name} paid for a ${ware} and does not hold it`);
  }

  // 3. A refused sale comes back.
  await a.cmd(`give:${BOUND}`);
  await ctx.sleep(1_000);
  assert.equal(await count(a, BOUND), 1, 'give: did not hand A the bound item');
  await a.cmd(`barter:open:${npc}`);
  await a.waitFor('(window.omw.state.barterGold||"") !== ""', STEP, 'A reopened the barter window');
  await a.cmd(`barter:sell:${BOUND}`);
  await ctx.sleep(4_000);
  await a.cmd('barter:close');
  await ctx.sleep(4_000);
  assert.ok(a.logMatches(/container op rejected: bound/).length > 0, 'the server never refused the bound sale');
  assert.equal(await count(a, BOUND), 1, 'the refused sale destroyed the item instead of giving it back');
}
