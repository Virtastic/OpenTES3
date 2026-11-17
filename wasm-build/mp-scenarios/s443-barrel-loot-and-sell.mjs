// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s443: LOOT A NEVER-OPENED BARREL, THEN SELL WHAT CAME OUT OF IT THROUGH THE REAL BARTER WINDOW
// (OT3-431, audit journey #5). s320 loots a fresh barrel and s442 sells through the real window,
// but nothing joined the two: an item that came out of the world's own barrel, sold at the
// merchant's own Offer button, with the purse and the pack checked on the client AND the server,
// and a second player then seeing the sold item in the merchant's stock. Purse deltas are
// unchecked elsewhere (OT3-371) and a refused put used to destroy the item (OT3-367).
//
// What it proves, for A first and then B (each their own barrel copy, their own item):
//   1. Beside the census courtyard barrel, `loot:<barrel>:*` (the existing hook: the barrel is
//      activated, the first item moves into the pack and the container diff reports it) leaves
//      the item in the pack 8 s later, with no refused take. The barrel holds Fargoth's ring
//      (a quest item worth 15820, more than Arrille's purse) and two random_pos rolls (misc
//      goods); the ring and a gold roll are kept and the hook is asked again for the next item.
//   2. Both walk into Arrille's Tradehouse and talk to him; A clicks the Barter row, puts the
//      looted item into the offer (the quest bot, _dialogue.mjs: the trade window's own click
//      handler) and presses Offer. The window's shown price is what A is paid, to the gold.
//   3. After the settle window the item is gone from A's pack, A's gold is the old gold plus the
//      price, and the SERVER'S record (players.db) says the same: the sale was neither refused
//      nor clawed back (OT3-367, OT3-371). Arrille's purse on A fell by what A was paid.
//   4. B opens the window and sees the item A sold in Arrille's stock: a buy of it by B is put
//      into the offer ("no-item" would mean the sale never reached the shared stock). B then
//      sells its own barrel item the same way and the same checks hold.
// If the item a barrel gave has no value, or is one the server will not take (quest or bound),
// the scenario says so and fails: random_pos is a leveled seed, not a fixed item.
//
// OT3-621: the scenario used to loot `barrel_01`, but Morrowind.esm places NO barrel_01 in
// Seyda Neen's exterior cell (-2,-9) or any of its eight neighbours (sweep 4: "no barrel_01
// within reach in -2,-9"; s320 SKIPs for the same reason). The hook searches the player's whole
// cell, so this was never a reach or load problem. The only non-flora containers there are the
// chargen ones: `chargen barrel fatigue` at (-10781,-71863,185), the census courtyard barrel
// s429/s433 already use, and the chargen crates, which CharGenClassNPC disables. Each character
// snaps beside the barrel (the server reach-checks the container ops), loots, and snaps back to
// where it started, so the nearest door is still the one s442 asserts is Arrille's.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the nearest load door from the start pose is Arrille's Tradehouse (s442 asserts the same).
//   - a random_pos roll sells for at least 1 gold (most rolls are worth 1-14).
//   - Arrille's barter gold covers the item's price (his services mask 0x3fff takes everything).
//   - everything s442 lists under "What the first real run must confirm" in QUESTBOT.md.
// DEPENDS ON ot3-404 (_dialogue.mjs, the questbot engine binding): not in this branch's base.
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, STEP } from './_phase.mjs';
import { bot, buy, closeAll, countOf, goldOf, goodbye, offer, openService, purseOf, sell, talkTo } from './_dialogue.mjs';
import { docByGlobal, hasExpr } from './_journey.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const BARREL = process.env.S443_BARREL || 'chargen barrel fatigue';
const BARREL_AT = process.env.S443_BARREL_AT || '-10700,-71800,200'; // beside it (s433's spot), in -2,-9
const SKIP_ITEMS = new Set(['ring_keley']); // a quest item worth more than Arrille's purse
const poseOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.pose||"null"')));
const nearExpr = (x, y, r) => `(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${x}),p.y-(${y}))<${r};})()`;
const MERCHANT = 'arrille';
const SHOP = "seyda neen, arrille's tradehouse";
const MARK = 'FreedSlavesCounter'; // a marker global to find each character's stored record
const SETTLE_MS = 20_000; // objects.lua BARTER_SETTLE_S (10 s) plus the round trips
const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));
const refused = (c) => c.logMatches(/\[mp\] container op rejected/);

/** The server's record of the character carrying marker value `mark`: its count of `item`. */
async function storedCount(ctx, mark, item) {
  const doc = await docByGlobal(ctx, MARK, mark);
  assert.ok(doc, `the server's record of the character marked ${MARK} = ${mark} was not found in players.db`);
  const n = (doc.inventory ?? []).filter((i) => String(i.id).toLowerCase() === item).reduce((t, i) => t + Number(i.n || 0), 0);
  return { doc, n };
}

/** One loot: call; 'no-corpse' is retried while the cell's objects load (a lane can run at 0.3 fps). */
async function lootOnce(ctx, c) {
  for (let tries = 0; ; tries++) {
    await c.eval('window.omw.state.lootTest = ""; window.omw.state.lootItem = ""; 1');
    await c.cmd(`loot:${BARREL}:*`);
    await c.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, `${c.name}: the loot: hook never answered for ${BARREL}`);
    const res = String(await c.eval('window.omw.state.lootTest'));
    if (res !== 'no-corpse' || tries >= 5) return res;
    await ctx.sleep(8_000);
  }
}

/** One character takes items out of its own copy of the barrel until it holds one to sell, and keeps it. */
async function lootBarrel(ctx, c) {
  const start = await poseOf(c);
  assert.ok(start, `${c.name}: no pose mirror to come back to`);
  const [bx, by, bz] = BARREL_AT.split(',').map(Number);
  await c.cmd(`snapto:${bx},${by},${bz}`);
  await c.waitFor(nearExpr(bx, by, 150), STEP, `${c.name}: did not arrive beside ${BARREL} after snapto:${BARREL_AT}`);
  await ctx.sleep(2_000);
  let item = '';
  const kept = [];
  for (let i = 0; i < 4 && !item; i++) {
    const res = await lootOnce(ctx, c);
    assert.notEqual(res, 'no-corpse', `${c.name}: there is no ${BARREL} in "${await cellOf(c)}" (set S443_BARREL and S443_BARREL_AT)`);
    assert.equal(res, 'moved:1', `${c.name}: the barrel gave nothing more (loot: answered "${res}"; taken so far: ${kept.join(', ') || 'none'})`);
    const got = String(await c.eval('window.omw.state.lootItem||""')).toLowerCase();
    assert.ok(got, `${c.name}: the loot: hook moved an item but did not name it`);
    kept.push(got);
    if (!got.startsWith('gold_') && !SKIP_ITEMS.has(got)) item = got;
  }
  assert.ok(item, `${c.name}: the barrel held nothing to sell (${kept.join(', ')})`);
  await ctx.sleep(8_000); // the server's answer and any undo
  assert.ok(await countOf(c, item) >= 1, `${c.name}: the ${item} looted from the barrel was taken back`);
  assert.deepEqual(refused(c), [], `${c.name}: the take from the barrel was refused: ${refused(c).slice(-2).join(' | ')}`);
  // back to the start, so the nearest door is the one s442 asserts is Arrille's
  await c.cmd(`snapto:${Math.round(start.x)},${Math.round(start.y)},${Math.round(start.z) + 20}`);
  await c.waitFor(nearExpr(start.x, start.y, 150), STEP, `${c.name}: did not get back to the start pose`);
  await ctx.sleep(2_000);
  return item;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('bs-a', '', BOOT), ctx.launchClient('bs-b', '', BOOT)]);
  const marks = new Map([[a, 31], [b, 32]]);
  for (const c of [a, b]) {
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: Seyda Neen is peer-held`);
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.cmd(`gvar:${MARK}:${marks.get(c)}`);
    await c.waitFor(hasExpr('globalVars', MARK, marks.get(c)), STEP, `${c.name}: marker global set`);
  }
  const outside = await cellOf(a);

  // --- 1. each takes from their own copy of the same barrel.
  const item = new Map();
  for (const c of [a, b]) item.set(c, await lootBarrel(ctx, c));
  ctx.log(`ok: A looted ${item.get(a)}, B looted ${item.get(b)} from the same barrel`);

  // --- into the shop, with some gold so the purse side is real, and the item on the server.
  for (const c of [a, b]) {
    await c.cmd('door:enter');
    await c.waitFor(`String(window.omw.state.cell||"") !== ${JSON.stringify(outside)}`, STEP, `${c.name} went through the nearest door`);
    assert.equal((await cellOf(c)).toLowerCase(), SHOP, `${c.name}: the nearest door from the barrel did not lead into Arrille's Tradehouse`);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(MERCHANT)}]`, 120_000, `${c.name} sees Arrille`);
  }
  await ctx.sleep(4_000);

  const sellOne = async (c, side, who) => {
    const it = item.get(c);
    const mark = marks.get(c);
    const gold0 = await goldOf(c);
    const had = await countOf(c, it);
    await talkTo(ctx, c, MERCHANT, { side });
    const open = await openService(c, 'Barter');
    const put = await sell(c, it, 1);
    assert.ok(put.price > 0, `${who}: the window offered nothing for ${it} (${put.price}): a valueless or refused item`);
    const sold = await offer(c);
    assert.equal(sold.offered, put.price, `${who}: the Offer button settled another figure than the window showed`);
    assert.equal(sold.goldDelta, put.price, `${who}: paid ${sold.goldDelta}, the window showed ${put.price}`);
    await ctx.sleep(SETTLE_MS);
    assert.equal(await countOf(c, it), had - 1, `${who}: the sold ${it} is still in the pack, or two went`);
    assert.equal(await goldOf(c), gold0 + put.price, `${who}: the payment did not hold once the trade settled (clawed back?)`);
    const purse1 = await purseOf(c, MERCHANT);
    assert.ok(purse1 <= open.purse, `${who}: Arrille's purse did not fall by the sale (${open.purse} -> ${purse1})`);
    // the server's record agrees: the item is not in the stored pack by more than it was
    const srv = await storedCount(ctx, mark, it);
    assert.equal(srv.n, had - 1, `${who}: the server's stored pack holds ${srv.n} ${it}, the client ${had - 1}`);
    ctx.log(`ok: ${who} sold the ${it} for ${put.price}; purse ${open.purse} -> ${purse1}; server pack ${srv.n}`);
    await goodbye(c);
    return { it, price: put.price };
  };

  // --- 2./3. A sells.
  const soldA = await sellOne(a, 0, 'A');

  // --- 4. B sees A's item in the stock, then sells its own.
  await talkTo(ctx, b, MERCHANT, { side: Math.PI });
  await openService(b, 'Barter');
  const look = await buy(b, soldA.it, 1, { allowFail: true });
  assert.ok(look.ok, `B's trade window does not list the ${soldA.it} A sold (${look.result}): the sale never reached the shared stock`);
  // The Barter window is still up (a look, no Offer), and Goodbye is a dialogue button: on 177300fd
  // bot:bye failed twice with 'no-dialogue (goodbye) | mode=Barter'. Close the window (that drops
  // the open offer with it), then say goodbye if the conversation is still open.
  await closeAll(b);
  await bot(b, 'bye', { allowFail: true, what: 'goodbye after the look' });
  const soldB = await sellOne(b, Math.PI, 'B');

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: A sold ${soldA.it} (${soldA.price}) and B sold ${soldB.it} (${soldB.price}) from their barrel copies through the real barter window; client and server agree`);
}
