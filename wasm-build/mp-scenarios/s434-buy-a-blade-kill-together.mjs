// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s434: BUY A WEAPON, EQUIP IT, KILL SOMETHING TOGETHER. The first hour of two friends: each
// buys a blade indoors, puts it in their hand, they walk out and kill a wild creature side by
// side with real swings, each is counted for the kill and each loots their own share.
// Ticket OT3-158 (audit player-journey-and-test-coverage.md, missing scenario #6).
// s320 buys outdoors and never uses the ware; s109/s198 fight with a sword the equip: hook
// conjures. Nothing joined the two: a BOUGHT item, equipped the way the inventory click does
// (use:), must be the weapon the peer's avatar swings.
//
// What it proves:
//   1. THE SHOP. Both walk into Arrille's Tradehouse (an interior the server's peer holds as a
//      room anchor). Each opens a trade window on an NPC who carries a weapon and buys it
//      (barter:buy hook: the item moves out of the NPC's stock, the purse moves). Each holds
//      the weapon after the window closes and 6 s later; nothing was refused.
//   2. THE HAND. Each uses the weapon from the pack (use: -> the engine's UseItem, what a click
//      on it in the inventory does): it is equipped (equippedIds), and drawn.
//   3. THE FIGHT. Both go out to open country, wait for a creature the peer named, and both
//      swing for real (W, mouse button; _realfight.mjs). It dies once, for both; no client
//      forwarded a hit of its own.
//   4. THE COUNT. Each character's own kill tally for that creature rose by one. They are NOT
//      in a party: both fought, so both are counted.
//   5. THE LOOT. Each takes from their own copy of the body (loot: hook, the game window's
//      path): when the roll is not empty both end up holding something from it, and A's take
//      did not empty B's body.
//
// WHY THESE TWO SELLERS. No merchant near the start carries a weapon in their OWN inventory:
// Arrille's blades lie in his shop's containers, which the engine's trade window offers and
// the barter hook (the NPC's inventory only) cannot reach. Two patrons of the Tradehouse carry
// one (read from Morrowind.esm): hrisskar flat-foot an `imperial broadsword` (long blade) and
// tandram andalen a `chitin dagger` (short blade). The hook does not check that the NPC offers
// barter; the server's side of the purchase (a fresh stock seeded by the holder, a take, the
// purse) is the same. A REAL barter-window purchase from Arrille needs the dialogue/barter
// driver (OT3-404) and should replace step 1 when it exists.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - door:enter from the Tradehouse's doorstep reaches the interior, and again from just
//     inside reaches the street (the front door is the nearest load door at both ends).
//   - use: on a weapon equips it into the right hand.
//   - skill 100 in the weapon's skill (setskill: hook) so that swings land; the fight itself is
//     s109's and is not what this scenario adds.
//   - with [sharing] killEffectCheck at its default ("observe") a co-fighter outside a party is
//     counted even if none of their swings landed; under "enforce" B needs a landed blow.
// SERVER CONFIG: the harness default plus the server's own sim peer (managedPeer).
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { focus, swingUntil, probeOf as probeRec } from './_realfight.mjs';
import { STEP, LONG, cellOf, countOf, countUntil, enterDoor } from './_journey.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const SHOP = { cell: "Seyda Neen, Arrille's Tradehouse", outsideCell: '-2,-9', outside: { x: -12415, y: -70046, z: 427 } };
const SPOT = '-12500,-53100,512'; // open country in -2,-7 where the peer names wild creatures (s109, s198)
const BUYS = [{ seller: 'hrisskar flat-foot', weapon: 'imperial broadsword', skill: 'longblade' }, { seller: 'tandram andalen', weapon: 'chitin dagger', skill: 'shortblade' }];
const refused = (c) => c.logMatches(/\[mp\] container op rejected/);
const tallyOf = async (c, rec) => {
  const m = String(await c.eval('window.omw.state.killCountOf||""')).match(/^(.*)=(\d+)$/);
  return m && m[1].toLowerCase() === rec.toLowerCase() ? Number(m[2]) : 0;
};

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('blade-a', '', BOOT);
  const b = await ctx.launchClient('blade-b', '', BOOT);
  const who = [[a, 'A', BUYS[0]], [b, 'B', BUYS[1]]];
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: Seyda Neen is peer-held (puppetedActors)`);

  // --- 1. the shop.
  for (const [c, label, buy] of who) {
    await enterDoor(ctx, c, SHOP);
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${label}: the Tradehouse is simulated (the managed peer holds the room)`);
    await c.waitFor(`JSON.parse(window.omw.state.cellNpcs||"[]").indexOf(${JSON.stringify(buy.seller)}) >= 0`, LONG, `${label}: ${buy.seller} is not in the Tradehouse (cellNpcs)`);
    const had = await countOf(c, buy.weapon);
    const refusedBefore = refused(c).length;
    await c.eval('window.omw.state.barterGold = ""; 1');
    await c.cmd(`barter:open:${buy.seller}`);
    await c.waitFor('(window.omw.state.barterGold||"") !== ""', STEP, `${label}: no trade window opened on ${buy.seller}`);
    assert.notEqual(await c.eval('window.omw.state.barterGold'), 'no-npc', `${label}: barter:open found no living ${buy.seller}`);
    await c.waitFor(`Object.values(JSON.parse(window.omw.state.containerItems||"{}")).some(function(s){ return (s[${JSON.stringify(buy.weapon)}]||0) > 0; })`, STEP,
      `${label}: ${buy.seller}'s stock never listed the ${buy.weapon} (no state from the holder's seed, or the NPC does not carry it): ${await c.eval('String(window.omw.state.containerItems||"")').then((s) => s.slice(0, 400))}`);
    await c.cmd(`barter:buy:${buy.weapon}`);
    await ctx.sleep(1_500);
    await c.cmd('barter:close');
    assert.equal(await countUntil(ctx, c, buy.weapon, (n) => n === had + 1, 10_000), had + 1, `${label}: the ${buy.weapon} is not in the pack after buying it`);
    await ctx.sleep(6_000); // the take's answer and any undo
    assert.equal(await countOf(c, buy.weapon), had + 1, `${label}: paid for the ${buy.weapon} and it was taken back`);
    assert.equal(refused(c).length, refusedBefore, `${label}: the purchase was refused: ${refused(c).slice(-2).join(' | ')}`);
    ctx.log(`ok: ${label} bought the ${buy.weapon} from ${buy.seller}`);
  }

  // --- 2. the hand: equipped the way a click in the inventory does.
  for (const [c, label, buy] of who) {
    await c.cmd(`use:${buy.weapon}`);
    await c.waitFor(`(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(buy.weapon)}) >= 0`, 15_000, `${label}: using the bought ${buy.weapon} did not equip it (equippedIds: ${await c.eval('String(window.omw.state.equippedIds||"")')})`);
    await c.cmd(`setskill:${buy.skill}:100`);
  }

  // --- 3. out, and the fight.
  for (const [c, label] of who) {
    await c.eval('window.omw.state.doorEnter = ""; 1');
    await c.cmd('door:enter');
    await c.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(SHOP.outsideCell)}`, LONG, `${label}: did not walk back out of the Tradehouse (cell "${await cellOf(c)}", doorEnter "${await c.eval('String(window.omw.state.doorEnter||"")')}")`);
    await c.cmd('snapto:' + SPOT);
  }
  for (const [c, label] of who) await c.waitFor('Object.keys(JSON.parse(window.omw.state.netObjects||"{}")).length > 0', 180_000, `${label} built no named creature at the spot`);
  const oa = JSON.parse(await a.eval('window.omw.state.netObjects||"{}"')), ob = JSON.parse(await b.eval('window.omw.state.netObjects||"{}"'));
  const netId = Object.keys(oa).find((id) => ob[id] === oa[id]);
  assert.ok(netId, `no creature both clients agree on: A=${JSON.stringify(oa)} B=${JSON.stringify(ob)}`);
  const victim = oa[netId];
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', LONG, `${c.name} puppeted the cell actors at the spot`);
  const before = { a: await tallyOf(a, victim), b: await tallyOf(b, victim) };
  const deadExpr = `((JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(victim)}]||{}).dead === true)`;
  const fwd0 = await Promise.all([a, b].map((c) => c.eval('String(window.omw.state.hitFwdCount||0)')));
  for (const [c, label, buy] of who) {
    await focus(c);
    await c.cmd('stance:weapon');
    await c.waitFor('window.omw.state.stance === "weapon"', 10_000, `${label}: the bought ${buy.weapon} was not drawn`);
    assert.ok(String(await c.eval('window.omw.state.equippedIds||""')).includes(buy.weapon), `${label}: the ${buy.weapon} is no longer equipped at the fight`);
  }
  const dead = async () => (await a.eval(deadExpr)) === true || (await b.eval(deadExpr)) === true;
  const [ra, rb] = await Promise.all([a, b].map((c, i) => swingUntil(ctx, c, () => probeRec(c, victim), dead, { budgetMs: 240_000, side: i * Math.PI })));
  ctx.log(`the ${victim}: A swung ${ra.swings}, B swung ${rb.swings}`);
  assert.ok(await dead(), `the ${victim} never died from ${ra.swings + rb.swings} real swings with the bought weapons (s109 covers the fight with a conjured sword: if that passes, the bought weapon did not reach the avatar)`);
  for (const [c, label] of who) await c.waitFor(deadExpr, STEP, `${label} does not see the ${victim} dead`);
  assert.deepEqual(await Promise.all([a, b].map((c) => c.eval('String(window.omw.state.hitFwdCount||0)'))), fwd0, 'a real swing was forwarded by a client: the blow would land twice');

  // --- 4. the count.
  for (const [c, label, , k] of [[a, 'A', null, 'a'], [b, 'B', null, 'b']]) {
    await c.waitFor(`(function(){var m=String(window.omw.state.killCountOf||"").match(/^(.*)=(\\d+)$/);return !!m&&m[1].toLowerCase()===${JSON.stringify(victim.toLowerCase())}&&Number(m[2])===${before[k] + 1};})()`, STEP,
      `${label}'s own kill tally for ${victim} did not go to ${before[k] + 1} (killCountOf "${await c.eval('String(window.omw.state.killCountOf||"")')}")`);
  }
  ctx.log('ok: both fighters were counted for the kill');

  // --- 5. the loot: each from their own copy.
  const took = {};
  for (const [c, label] of who) {
    await c.eval('window.omw.state.lootTest = ""; window.omw.state.lootItem = ""; 1');
    await c.cmd(`loot:${victim}:*`);
    await c.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, `${label}: the loot: hook never answered for the ${victim}`);
    const res = String(await c.eval('window.omw.state.lootTest')), item = String(await c.eval('window.omw.state.lootItem||""'));
    assert.notEqual(res, 'no-corpse', `${label}: no dead ${victim} to loot`);
    took[label] = { res, item, n: item ? await countOf(c, item) : 0 };
  }
  ctx.log(`loot: ${JSON.stringify(took)}`);
  if (!took.A.item) ctx.log(`note: the ${victim}'s roll was empty on A; the both-loot-their-own branch was not exercised`);
  else {
    assert.ok(took.B.item, `A took ${took.A.item} from the body and B's copy of the body was empty (${took.B.res}): loot is not per character`);
    await ctx.sleep(8_000);
    for (const [c, label] of who) assert.ok(await countOf(c, took[label].item) >= took[label].n && took[label].n > 0, `${label}: the ${took[label].item} looted from the ${victim} did not stay in the pack`);
    ctx.log('ok: each looted their own copy of the kill and kept it');
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: two players bought a weapon each, equipped it, killed a creature together with it, were both counted and both looted');
}
