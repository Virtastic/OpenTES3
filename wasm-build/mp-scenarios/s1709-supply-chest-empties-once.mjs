// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1709: THE MAGES GUILD SUPPLY CHEST GIVES ITS SUPPLIES ONCE (OT3-1063 finding 417, OT3-1861).
// com_chest_02_mg_supply (Balmora, Guild of Mages, c:460130:0) is a respawning chest the server
// rolls per character: scrolls, 10 p_restore_magicka_s, 5 p_fortify_willpower_s, two rolls of
// random_book_wizard_all and 3 `Misc_SoulGem_Lesser`. The roll kept the content file's spelling, so
// the client's rewrite of the chest dropped the gems and, when it lacked the rolled book, created
// and shed it on every frame: the chest refilled itself and no take was reported.
//   1. A opens the chest: one container.organic_roll, every id in lower case, and A's view is it.
//   2. Take All: the engine's own chest held exactly the roll (units and stacks).
//   3. Six seconds later a second Take All finds nothing: the chest did not refill.
//   4. The server committed every take (the view is empty), the pack holds the potions and the gems,
//      no op was refused, no change went unmatched, and no item.unexplained_increase was logged.
//   5. A opens it again: no new roll, still empty.
// A run on a build without the fix fails at 1 (spelling); with that assert off, at 2 or 3.
// RETAIL DATA + managed peer + the scanner's tables (organic-loot.json; HARNESS_PHASE_TABLES on,
// the default) + TEST_HOOKS (chest:adopt, chest:open, chesttake:). Needs the peer image rebuilt with
// OT3-1861; no engine rebake for the symptom.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: ?start="Balmora, Guild of Mages" lands in the guild with
// the chest loaded, and the opener is served although the chest stands across the room.
// Unrun at commit time (node --check only).
import assert from 'node:assert/strict';
import { RETAIL, BOOT, STEP, srvEvents, tablesNote } from './_phase.mjs';
import { countOf } from './_dialogue.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 8 * 60_000;

const CELL = 'Balmora, Guild of Mages';
const CHEST = 'com_chest_02_mg_supply';
const CHEST_NUM = 'c:460130:'; // the content index depends on the world's load order (s1561)
const FIXED = { p_restore_magicka_s: 10, p_fortify_willpower_s: 5, misc_soulgem_lesser: 3 }; // never levelled

const rolls = (ctx) => srvEvents(ctx, 'container.organic_roll').filter((e) => String(e.refKey ?? '').startsWith(CHEST_NUM));
const viewOf = async (c, key) => Object.fromEntries(Object.entries(JSON.parse(String(await c.eval('window.omw.state.containerItems||"{}"')))[key] ?? {}).filter(([, n]) => n > 0));

async function open(ctx, c, key) {
  await c.cmd('chest:open');
  await c.waitFor(`Object.prototype.hasOwnProperty.call(JSON.parse(window.omw.state.containerItems||"{}"), ${JSON.stringify(key)})`,
    STEP, `${c.name}: the chest's state never arrived (ContainerOpen not answered)`);
  await ctx.sleep(4_000); // the ContainerState after the roll, and the rewrite of the chest
}

async function takeAll(c, what) {
  await c.eval('window.omw.state.chestTakeAll = ""; 1');
  await c.cmd('chesttake::**');
  await c.waitFor('String(window.omw.state.chestTakeAll||"") !== ""', STEP, `${c.name}: ${what} ran`);
  return String(await c.eval('window.omw.state.chestTakeAll'));
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('supply-a', '', { ...BOOT, startCell: CELL });
  await a.waitFor('window.omw.state.state === "Joined"', 300_000, 'A joined');
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'A is settled');
  assert.equal(String(await a.eval('window.omw.state.cell||""')).toLowerCase(), CELL.toLowerCase(), `A is not in "${CELL}"`);
  await ctx.sleep(4_000); // the cell's objects load before the chest is looked for
  const had = {};
  for (const id of Object.keys(FIXED)) had[id] = await countOf(a, id);

  // --- 1. the first open.
  await a.cmd(`chest:adopt:${CHEST}`);
  await a.waitFor('String(window.omw.state.chestAdopted||"") !== ""', STEP, 'chest:adopt ran');
  const key = String(await a.eval('window.omw.state.chestAdopted'));
  assert.notEqual(key, 'none', `no ${CHEST} in ${CELL}`); // 'o:<object id>', containerItems' key
  await open(ctx, a, key);
  const first = rolls(ctx);
  assert.equal(first.length, 1, `${first.length} rolls of the chest (want 1): is organic-loot.json in the tables? ${tablesNote(ctx)}`);
  const roll = Object.fromEntries(first[0].roll);
  assert.deepEqual(Object.keys(roll).filter((id) => id !== id.toLowerCase()), [], 'the roll keeps the content file\'s spelling');
  for (const [id, n] of Object.entries(FIXED)) assert.equal(roll[id], n, `the roll holds ${roll[id]} ${id}, want ${n}`);
  assert.deepEqual(await viewOf(a, key), roll, "A's view is not A's roll");
  ctx.log(`ok 1: the chest was rolled for A: ${JSON.stringify(roll)}`);

  // --- 2. the engine's chest holds the roll, all of it.
  const units = Object.values(roll).reduce((n, v) => n + v, 0), stacks = Object.keys(roll).length;
  assert.equal(await takeAll(a, 'the first Take All'), `*=${units}/${stacks}`, 'the chest on screen did not hold the roll');
  ctx.log(`ok 2: ${units} items in ${stacks} stacks taken`);

  // --- 3. and it stays empty.
  await ctx.sleep(6_000);
  assert.equal(await takeAll(a, 'the second Take All'), '*=0/0', 'the chest refilled itself');
  ctx.log('ok 3: nothing came back');

  // --- 4. everybody agrees on it.
  await a.waitFor(`Object.values(JSON.parse(window.omw.state.containerItems||"{}")[${JSON.stringify(key)}]||{}).every(function(n){return n<=0;})`,
    STEP, 'the server never committed the takes');
  for (const [id, n] of Object.entries(FIXED)) assert.equal(await countOf(a, id), had[id] + n, `A's pack holds the wrong number of ${id}`);
  assert.deepEqual(a.logMatches(/\[mp\] container op rejected/), [], 'a take was refused');
  assert.deepEqual(a.logMatches(/mg_supply .* changed with no matching change/), [], 'the chest changed by itself');
  await ctx.sleep(5_000); // past an inventory declaration (2 s)
  const odd = srvEvents(ctx, 'item.unexplained_increase').filter((e) => String(e.item).toLowerCase() in roll);
  assert.deepEqual(odd, [], 'the server saw loot with no take behind it');
  ctx.log('ok 4: the server committed every take, and the pack holds it');

  // --- 5. a second look.
  await open(ctx, a, key);
  assert.equal(rolls(ctx).length, 1, 'the chest was rolled again before its 30 days');
  assert.deepEqual(await viewOf(a, key), {}, 'the chest is not empty on the second open');
  const errs = a.luaErrors();
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: the supply chest gave its supplies once, and the record holds them');
}
