// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s320: A CONTAINER NOBODY OPENED YET CAN BE LOOTED AND BOUGHT FROM IN A PEER-HELD CELL (OT3-278).
// Since OT3-130 only the cell's holder (the sim peer) may make a container's first contents
// canonical, and nothing on the peer opened a chest or a merchant by itself: a player's first open
// got no state, every take was answered `nostate` and undone ("still opening"), and a purchase was
// removed again. Now the server asks the holder (ContainerSeedAsk) and serves everyone from its seed.
//   1. A and B each loot the same fresh barrel (BARREL, nearest of that record): both keep the item
//      (per-character loot), the server commits each take (the looter's own state of the barrel
//      loses it), and no take was refused.
//   2. A and B each buy one ware from the same merchant (Arrille, through the nearest door from
//      the start pose): both hold it after the window closes.
//   3. A sells a bound item (Azura's Star, OT3-178): the server refuses the put ('bound') and the
//      item comes BACK into A's pack instead of vanishing.
//
// OT3-621: the default used to be `barrel_01`, and Morrowind.esm places NO barrel_01 in Seyda
// Neen's exterior cell (-2,-9) or any of its eight neighbours: the loot: hook answered
// "no-corpse" and the scenario SKIPped in every sweep, so step 1 never ran. The only non-flora
// containers there are the chargen ones; this now loots the census courtyard barrel, `chargen
// barrel fatigue` at (-10781,-71863,185) (ring_keley and two random_pos rolls; the barrel of
// s429/s433/s443), with a snap beside it first (the server reach-checks container ops) and a
// snap back to where the character stood, so step 2 starts from the same place as before. A
// missing barrel is now a FAILURE, not a skip (S320_BARREL / S320_BARREL_AT name another one).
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
const BARREL = process.env.S320_BARREL || 'chargen barrel fatigue';
const BARREL_AT = (process.env.S320_BARREL_AT || '-10700,-71800,200').split(',').map(Number); // beside it (s433's spot), in -2,-9
const poseOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.pose||"null"')));
const nearExpr = (x, y, r) => `(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${x}),p.y-(${y}))<${r};})()`;
/** The keys of this client's container states (objects.lua containerItems mirror). */
const stateKeys = async (c) => Object.keys(JSON.parse(String(await c.eval('window.omw.state.containerItems||"{}"'))));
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
    const start = await poseOf(c);
    assert.ok(start, `${c.name}: no pose mirror to come back to`);
    const [bx, by, bz] = BARREL_AT;
    await c.cmd(`snapto:${bx},${by},${bz}`);
    await c.waitFor(nearExpr(bx, by, 150), STEP, `${c.name}: did not arrive beside ${BARREL} (snapto:${BARREL_AT.join(',')})`);
    const known = await stateKeys(c);
    // 'no-corpse' is retried while the cell's objects load (s443: a lane can run at 0.3 fps).
    let res = '';
    for (let tries = 0; tries < 6; tries++) {
      await c.eval('window.omw.state.lootTest = ""; window.omw.state.lootItem = ""; 1');
      await c.cmd(`loot:${BARREL}:*`);
      await c.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, `${c.name}: the loot command ran`);
      res = String(await c.eval('window.omw.state.lootTest'));
      if (res !== 'no-corpse') break;
      await ctx.sleep(8_000);
    }
    assert.notEqual(res, 'no-corpse', `${c.name}: there is no ${BARREL} in "${await c.eval('String(window.omw.state.cell||"")')}" (set S320_BARREL and S320_BARREL_AT)`);
    const item = String(await c.eval('window.omw.state.lootItem||""')).toLowerCase();
    if (!item) {
      // The census barrel holds Fargoth's ring for every character: empty is a failure there.
      assert.ok(process.env.S320_BARREL, `${c.name}: the fresh ${BARREL} gave nothing (loot: answered "${res}")`);
      ctx.log(`${c.name}: the canonical ${BARREL} was empty`);
      continue;
    }
    // The seed round trip and the take's answer, read off this client's own state of the barrel
    // (the one state it did not have before): the server's ContainerUpdate for the committed
    // take lowers the item to 0 there; a refusal is logged and the item comes back.
    const committed = `(function(){var all=JSON.parse(window.omw.state.containerItems||"{}"),known=${JSON.stringify(known)};`
      + `for(var k in all){if(known.indexOf(k)<0&&all[k]&&(all[k][${JSON.stringify(item)}]||0)===0)return true;}return false;})()`;
    for (const until = Date.now() + 2 * STEP; Date.now() < until && refused(c).length === 0;) {
      if (await c.eval(committed)) break;
      await ctx.sleep(500);
    }
    assert.deepEqual(refused(c), [], `${c.name}: a take from the fresh ${BARREL} was refused: ${refused(c).slice(-2).join(' | ')}`);
    assert.ok(await c.eval(committed), `${c.name}: the server never answered the take of ${item} from the fresh ${BARREL} (still opening? states: ${await c.eval('String(window.omw.state.containerItems||"")')})`);
    assert.ok(await count(c, item) >= 1, `${c.name} lost the ${item} looted from a fresh ${BARREL} (still opening?)`);
    await c.eval('window.omw.state.lootTest = ""; window.omw.state.lootItem = ""');
    // back to where it stood: step 2 picks its NPC from there, as before
    await c.cmd(`snapto:${Math.round(start.x)},${Math.round(start.y)},${Math.round(start.z) + 20}`);
    await c.waitFor(nearExpr(start.x, start.y, 150), STEP, `${c.name}: did not get back to the start pose`);
  }

  // 2. The fresh merchant. It used to be "the first NPC both clients see" in the cell, which in
  // Seyda Neen's exterior is a chargen guard with no barter service: the 2026-11-17 sweep
  // SKIPped with '"chargen boat guard 1" has nothing to sell' and steps 2-3 never ran. Now both
  // walk through the nearest load door from the start pose, which s442 asserts is Arrille's
  // Tradehouse, and barter with Arrille (a trader with a stock and a purse). S320_MERCHANT and
  // S320_SHOP name another one.
  const npc = process.env.S320_MERCHANT || 'arrille';
  const shop = (process.env.S320_SHOP || "seyda neen, arrille's tradehouse").toLowerCase();
  const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""')).toLowerCase();
  for (const c of [a, b]) {
    const outside = await cellOf(c);
    if (outside !== shop) {
      await c.cmd('door:enter');
      await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() !== ${JSON.stringify(outside)}`, STEP, `${c.name} went through the nearest door`);
    }
    assert.equal(await cellOf(c), shop, `${c.name}: the nearest door from the start pose did not lead into ${shop}`);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(npc)}]`, 120_000, `${c.name} sees ${npc}`);
  }
  await ctx.sleep(4_000); // the shop's cell state lands before the baselines below
  // The merchant's stock is the container that APPEARS when the barter window opens: step 1 left
  // the barrel's state in containerItems too, and "the first container with items" picked the
  // barrel's shirt ("barter:buy: common_shirt_05 is not in the stock", bake-9 sweep).
  const keysOf = async (c) => Object.keys(JSON.parse(await c.eval('window.omw.state.containerItems||"{}"')));
  // Both baselines BEFORE either barters: A's trade relays the merchant's row to B, so a baseline
  // taken at B's own turn already holds it and nothing "appears" for B (bake-9 rerun).
  const hadBy = new Map([[a, await keysOf(a)], [b, await keysOf(b)]]);
  for (const c of [a, b]) {
    const had = hadBy.get(c);
    await c.cmd(`barter:open:${npc}`);
    await c.waitFor('(window.omw.state.barterGold||"") !== ""', STEP, `${c.name} opened a barter window`);
    // OT3-754: a new key with a ware ON IT. The key alone was not enough: A's purchase is
    // relayed to B as a ContainerUpdate (objects.lua MP_ContainerUpdate), which creates B's row
    // for the merchant holding only that delta ({"sc_heartwise":0}, A's one bought scroll at
    // max(0, 0 - 1)) before B's own ContainerState (the whole stock) lands. B read that stub
    // and failed '"arrille" has nothing to sell' on ee5bc661, both tries. The full state
    // replaces the stub (trackContainerData), so wait for a ware in stock.
    const wareIn = `(function(){var all=JSON.parse(window.omw.state.containerItems||"{}"),had=${JSON.stringify(had)};`
      + `for(var k in all){if(had.indexOf(k)>=0)continue;for(var id in all[k]){if(id.indexOf('gold_')!==0&&all[k][id]>0)return true;}}return false;})()`;
    try {
      await c.waitFor(wareIn, STEP, `${c.name}: the merchant's stock never got a state with a ware in it (the holder's seed)`);
    } catch (e) {
      const all = JSON.parse(await c.eval('window.omw.state.containerItems||"{}"'));
      const fresh = Object.fromEntries(Object.entries(all).filter(([k]) => !had.includes(k)));
      throw new Error(`${e.message}; new rows: ${JSON.stringify(fresh).slice(0, 400)}`);
    }
    const all = JSON.parse(await c.eval('window.omw.state.containerItems||"{}"'));
    const stockKey = Object.keys(all).find((k) => !had.includes(k) && Object.keys(all[k]).some((id) => !id.startsWith('gold_') && all[k][id] > 0));
    const stock = stockKey && all[stockKey];
    const ware = stock && Object.keys(stock).find((id) => !id.startsWith('gold_') && stock[id] > 0);
    assert.ok(ware, `${c.name}: "${npc}" has nothing to sell (stock ${JSON.stringify(stock)})`);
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
