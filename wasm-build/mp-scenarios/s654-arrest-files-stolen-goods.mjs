// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s654: STOLEN GOODS TAKEN AT AN ARREST GO TO THE EVIDENCE CHEST, NOT INTO THIN AIR (OT3-475).
//
// Going to jail (or paying the fine) runs World::confiscateStolenItems: the stolen stacks move
// into the prison's stolen_goods chest. That chest is far away and nobody had it open, so no
// container diff reported it, and the goods were simply gone after the session. Now the engine
// notes each confiscated stack (ScriptNote kind 'confiscate', objects.lua) and the server files
// it under this character's own view of that chest (worldstate confiscated(): only a content
// stolen_goods chest, only an item the character's stolen registry names, OT3-574).
//   1. A starts in Arrille's Tradehouse with Arrille in the room and steals the nearest owned
//      item (takeowned, s125): A is wanted and holds the item;
//   2. A walks out (door:enter) and takes the sentence in a held conversation with an imperial
//      guard (an arrest the guard opens, or dlg: + the `jail` hook as s182 does);
//   3. the item has left A's pack, and the server logged world.confiscated for A and that item
//      (filed in A's view of the evidence chest), with no world.confiscated_refused for it.
// RETAIL DATA + the managed sim peer required. Unrun at commit time (needs an engine bake).
import assert from 'node:assert/strict';
import { BOOT, RETAIL, STEP, rowOf, srvEvents } from './_phase.mjs';
import { countOf } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 12 * 60_000;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
const SHOP = "Seyda Neen, Arrille's Tradehouse";
const GUARD = 'imperial guard';
const bountyOf = async (c) => Number(await c.eval('window.omw.state.bounty||"0"') || 0);
const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const a = await ctx.launchClient('ev-a', '', { ...BOOT, startCell: SHOP });
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A puppets the shop (the managed peer anchors it)');
  const aName = String(await a.eval('window.__omwSelfName || ""'));
  assert.equal(await bountyOf(a), 0, 'A starts clean');
  await ctx.sleep(3_000);

  // 1. The theft.
  await a.cmd('takeowned');
  await a.waitFor('String(window.omw.state.takeOwned||"") !== ""', STEP, 'A picked something to steal');
  const what = String(await a.eval('window.omw.state.takeOwned'));
  assert.ok(!what.startsWith('none'), `nothing owned in this shop: ${what}`);
  const item = what.split(' of ')[0];
  ctx.log(`A steals: ${what}`);
  await a.waitFor('Number(window.omw.state.bounty||"0") > 0', 60_000, 'A is wanted for the theft');
  const held = await countOf(a, item);
  assert.ok(held >= 1, `A does not hold the stolen ${item} (${held})`);
  await ctx.sleep(10_000); // the stolen registry reaches the server at the progression cadence

  // 2. Out to the guards and into the sentence.
  const shop = await cellOf(a);
  await a.cmd('door:enter');
  await a.waitFor(`String(window.omw.state.cell||"") !== ${JSON.stringify(shop)}`, STEP, 'A walked out of the shop');
  const inTalk = async () => /Dialogue/.test(String(await a.eval('window.omw.state.uiMode||""')));
  for (const until = Date.now() + 60_000; Date.now() < until && !(await inTalk());) await ctx.sleep(1_000);
  if (!(await inTalk())) {
    await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(GUARD)}]`, 120_000, `a ${GUARD} is near`);
    const g = await rowOf(a, GUARD);
    await a.cmd(`snapto:${Math.round(g.x + 120)},${Math.round(g.y)},${Math.round(g.z + 8)}`);
    await ctx.sleep(3_000);
    await a.cmd(`dlg:${GUARD}`);
  }
  await a.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, 'the server granted a conversation with a guard');
  await a.cmd('jail');
  await a.waitFor('window.omw.state.bounty === "0"', 150_000, 'A served the sentence (bounty forfeited)');

  // 3. The goods went into A's view of the evidence chest.
  const mine = (ev) => ev.filter((e) => e.player === aName && String(e.itemId || '').toLowerCase() === item.toLowerCase());
  let filed = [];
  for (const until = Date.now() + STEP; Date.now() < until && !filed.length;) {
    filed = mine(srvEvents(ctx, 'world.confiscated'));
    if (!filed.length) await ctx.sleep(1_000);
  }
  const refused = mine(srvEvents(ctx, 'world.confiscated_refused'));
  assert.equal(refused.length, 0, `the server refused the confiscation: ${refused.map((e) => JSON.stringify(e)).join(' | ')}`);
  assert.ok(filed.length, `no world.confiscated for ${aName} / ${item}: the stolen goods vanished instead of reaching the evidence chest`);
  ctx.log(`filed: ${filed.map((e) => `${e.itemId} x${e.n} in ${e.cellKey} (${e.key})`).join(', ')}`);
  const left = await countOf(a, item);
  assert.ok(left < held, `A still holds every stolen ${item} after the arrest (${held} -> ${left})`);
  assert.deepEqual(a.luaErrors(), [], 'no Lua error along the way');
  ctx.log(`PASS: the arrest moved A's stolen ${item} into A's view of the evidence chest`);
}
