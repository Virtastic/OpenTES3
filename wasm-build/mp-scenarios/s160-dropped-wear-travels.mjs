// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s160: A DROPPED ITEM IS THE ITEM, NOT ITS RECORD. A placement carried the record and the
// count, so a friend picked up a pristine copy of what was dropped: a worn cuirass came back
// new, a half-charged ring dropped and picked up was a free recharge. The item's own state
// (wear, charge, soul) rides the drop and the cell record. A drops a cuirass worn to 100;
// B picks it up and holds a cuirass at 100, not at full.
import assert from 'node:assert/strict';

const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 }; // iron_cuirass is retail; the example suite has no armour by that name
const ITEM = 'iron_cuirass';
const WORN = 100;
async function stateOf(c, id) {
  await c.eval("if (window.omw.state) window.omw.state.itemState = null; 'cleared';");
  await c.cmd(`itemstate:${id}`);
  await c.waitFor("typeof window.omw.state.itemState === 'string'", 10_000, `${id} state answered`);
  return String(await c.eval('window.omw.state.itemState'));
}
const netObjs = async (c) => JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'));
// The state string is Lua tostring() of the engine's numbers, so a condition of 100 reads
// "100.0/nil/nil": `startsWith('100/')` was false for the very value it asked for (#106 both
// here and in s163, with the itemData fix already in). Compare the NUMBER.
const condOf = (s) => Number(String(s).split('/')[0]);

export default async function run(ctx) {
  const [a, b] = await Promise.all([ctx.launchClient('bot-a', '', BOOT), ctx.launchClient('bot-b', '', BOOT)]);
  await a.cmd(`give:${ITEM}`);
  await ctx.sleep(500);
  await a.cmd(`setcond:${ITEM}:${WORN}`);
  const worn = await stateOf(a, ITEM);
  ctx.log(`A's cuirass before the drop: ${worn}`);
  assert.equal(condOf(worn), WORN, `the wear did not take on A (${worn})`);

  // THE SERVER MUST KNOW A HOLDS IT before the drop (OT3-522: [economy] refuseUnownedDrops, on by
  // default, refuses a drop of what the server never saw arrive -- object.unowned_drop_refused --
  // and B is then never sent it). give: is a test grant with no server-seen source; only the
  // client's own PlayerItemAcquired one-shot credits it, so wait for the outbox to drain (the
  // server applied and acked the credit), as s127/s134 do. The acquisition pass runs every 0.25 s
  // of game frames (identity.lua): give it a frame past the state read above to queue the credit.
  await ctx.sleep(1_500);
  await a.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, "the server acknowledged A's cuirass");
  const before = Object.keys(await netObjs(a));
  await a.cmd(`drop:${ITEM}`);
  await a.waitFor(`Object.keys(JSON.parse(window.omw.state.netObjects||"{}")).length > ${before.length}`, STEP, 'the drop is netted on A');
  const netId = Object.keys(await netObjs(a)).find((id) => !before.includes(id));
  await b.waitFor(`!!JSON.parse(window.omw.state.netObjects||"{}")[${JSON.stringify(netId)}]`, STEP, 'the drop is placed on B');

  await b.cmd(`takenet:${netId}`);
  await b.waitFor(`!JSON.parse(window.omw.state.netObjects||"{}")[${JSON.stringify(netId)}]`, STEP, 'B picked it up');
  await ctx.sleep(500);
  const got = await stateOf(b, ITEM);
  ctx.log(`B's cuirass after the pickup: ${got}`);
  assert.equal(condOf(got), WORN, `B holds a pristine copy (${got}): the drop carried the record, not the item`);
  ctx.log('PASS: a worn item dropped for a friend is still worn in their hands');
}
