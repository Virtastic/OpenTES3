// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1609: THE CENSUS OFFICE'S LOOT IS TAKEN ONCE. OT3-1063 finding 268 (OT3-1735, 31cb59c62). The two
// chargen rooms are local-only, and every session is a fresh engine: a finished character found the
// lock-practice chest (31 gold), the apprentice pick, the dagger and the silverware back at every
// login. chargenseal.stripRoom now empties a chargen room's content-file loot on a session that did
// not run this character's creation; the evidence chest (stolen_goods, server-filed) is kept, and a
// session that runs creation keeps the room as the game made it.
//
// What it proves:
//   1. A, a finished character, enters the office (PositionCell to the captain's side, s996): the
//      engine prints the strip line, the lock-practice chest holds no gold, the apprentice pick is
//      gone, the evidence chest is still there and can be adopted (opened by the chest hooks).
//   2. A relogs (a fresh engine) and enters again: still looted, stripped again on the new engine.
//   3. C, a brand-new character in the same session (newGame), creates, leaves the ship and walks in
//      by the customs door: the full stock is there for C (no strip line, the chest's gold, the pick).
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1 and 31cb59c62. Not run at
// commit time.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { RETAIL, BOOT, STEP } from './_phase.mjs';
import { cellOf, chargenNameOwn, chargenPicks, escapeWindows, leaveShip } from './_dayone.mjs';
import { relogFresh } from './_journey.mjs';

export const managedPeer = true;
export const windowSize = '1280,720';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

const OFFICE = 'Seyda Neen, Census and Excise Office';
const IN_OFFICE = `String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(OFFICE.toLowerCase())}`;
const CAPTAIN_SIDE = '1173 -391 272'; // where "chargen door captain" lands a player (s996)
const CUSTOMS_DOOR = 'chargen customs door', CUSTOMS_IN = '-48 -135 270'; // s590
const LOCKPRAC = 'chest_small_02_lockprac', EVIDENCE = 'stolen_goods', GOLD = 'gold_001', PICK = 'pick_apprentice_01';
const STRIPPED = /chargenseal: .*loot objects taken away/;

async function objPose(c, id) {
  await c.eval("if (window.omw.state) window.omw.state.objPose = null; 'cleared';");
  await c.cmd(`objpose:${id}`);
  await c.waitFor("typeof window.omw.state.objPose === 'string'", 15_000, `${c.name}: objpose answered for ${id}`);
  return String(await c.eval('window.omw.state.objPose'));
}
async function adopt(c, id) {
  await c.eval("if (window.omw.state) window.omw.state.chestAdopted = null; 'cleared';");
  await c.cmd(`chest:adopt:${id}`);
  await c.waitFor("typeof window.omw.state.chestAdopted === 'string'", 15_000, `${c.name}: chest:adopt answered for ${id}`);
  return String(await c.eval('window.omw.state.chestAdopted'));
}
async function chestHolds(c, id) {
  const head = `chest|${id}=`;
  await c.eval("if (window.omw.state) window.omw.state.contStates = null; 'cleared';");
  await c.cmd(`contstates:chest:${id}`);
  await c.waitFor(`String(window.omw.state.contStates||"").indexOf(${JSON.stringify(head)}) === 0`, 10_000, `${c.name}: contstates answered for ${id}`);
  return String(await c.eval('window.omw.state.contStates')).slice(head.length);
}

async function intoOfficeFinished(ctx, c) {
  if (!(await c.eval(IN_OFFICE))) {
    await c.cmd(`mwscript:fargoth:Player->PositionCell ${CAPTAIN_SIDE} 0 "${OFFICE}"`);
    await c.waitFor(IN_OFFICE, STEP, `${c.name} is in the census office`);
  }
  await ctx.sleep(4_000); // chargenseal's 10 s window rescans every 0.5 s; the room streams in
}

async function lootedFor(ctx, c, leg) {
  const deadline = Date.now() + 15_000;
  while (c.logMatches(STRIPPED).length === 0 && Date.now() < deadline) await ctx.sleep(500);
  assert.ok(c.logMatches(STRIPPED).length > 0, `${leg}: ${c.name}'s engine never stripped the office (no "loot objects taken away" line): the room restocked`);
  assert.notEqual(await adopt(c, LOCKPRAC), 'none', `${leg}: the lock-practice chest itself is gone (only its stock should be)`);
  assert.equal(await chestHolds(c, GOLD), 'none', `${leg}: the lock-practice chest holds its 31 gold again for ${c.name} (finding 268)`);
  assert.equal(await objPose(c, PICK), 'none', `${leg}: the apprentice pick lies on the shelf again for ${c.name} (finding 268)`);
  assert.notEqual(await adopt(c, EVIDENCE), 'none', `${leg}: the evidence chest (stolen_goods, server-filed) was stripped with the loot`);
  await c.cmd('chest:open');
  await ctx.sleep(3_000);
  assert.equal(c.luaErrors().length, 0, `${leg}: ${c.name}: Lua errors:\n` + c.luaErrors().join('\n'));
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }

  // --- 1. a finished character walks into the office.
  let a = await ctx.launchClient('cl-a', '', BOOT);
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'A settled');
  await intoOfficeFinished(ctx, a);
  await lootedFor(ctx, a, '1');
  ctx.log('ok: 1. a finished character finds the office looted; the evidence chest is kept');

  // --- 2. relog: a fresh engine, still looted.
  a = await relogFresh(ctx, a, 'cl-a2', BOOT);
  await intoOfficeFinished(ctx, a);
  await lootedFor(ctx, a, '2');
  ctx.log('ok: 2. after a relog the office is still looted');

  // --- 3. a brand-new character in the same session gets the full stock.
  const c = await ctx.launchClient('cl-new', '', { retail: true, newGame: true, joinTimeoutMs: 420_000, charId: 'c' + randomBytes(12).toString('hex') });
  await c.dismissTour(15_000).catch(() => {});
  await escapeWindows(ctx, c);
  await chargenNameOwn(ctx, c, 'Liria');
  await chargenPicks(ctx, c, 0);
  await leaveShip(ctx, c);
  for (let i = 0; i < 3 && !(await c.eval(IN_OFFICE)); i++) {
    await escapeWindows(ctx, c);
    await c.cmd(`activate:${CUSTOMS_DOOR}`);
    await c.waitFor(IN_OFFICE, 30_000, 'in the office').catch(() => {});
  }
  if (!(await c.eval(IN_OFFICE))) {
    ctx.log(`SEAM: the customs door did not take (cell=${await cellOf(c)}); PositionCell to its destination`);
    await c.cmd(`mwscript:${CUSTOMS_DOOR}:Player->PositionCell ${CUSTOMS_IN} 0 "${OFFICE}"`);
    await c.waitFor(IN_OFFICE, STEP, 'C is in the census office');
  }
  await ctx.sleep(12_000); // past chargenseal's whole window: a strip would have happened by now
  assert.equal(c.logMatches(STRIPPED).length, 0, 'a brand-new character\'s office was stripped (the session runs creation: the room must stay as the game made it)');
  assert.notEqual(await adopt(c, LOCKPRAC), 'none', 'C: no lock-practice chest');
  assert.notEqual(await chestHolds(c, GOLD), 'none', 'C: the lock-practice chest is empty for a brand-new character');
  assert.notEqual(await objPose(c, PICK), 'none', 'C: the apprentice pick is missing for a brand-new character');
  for (const x of [a, c]) assert.equal(x.luaErrors().length, 0, `${x.name}: Lua errors:\n` + x.luaErrors().join('\n'));
  ctx.log('PASS: the census office is looted for a returning character (twice, across a relog), the evidence chest kept, and full for a new one');
}
