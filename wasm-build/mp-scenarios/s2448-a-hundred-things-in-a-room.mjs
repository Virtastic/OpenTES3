// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2448: A HOUSE IN TOWN IS A STORE (finding 2676, OT3-3676; changes OT3-167 indoors). One player, in Arrille's Tradehouse.
//   1. A lays down an iron dagger and 99 bottles, one at a time. All hundred lie there.
//   2. A lays down one more bottle. The server refuses it (world.room_full_for), the page shows a hundred things, and the bottle is in the pack.
//      Before the mend one bottle on the floor vanished instead (world.litter_expired) and the pack was empty.
//      The same for five bottles at once (a pile: all five come back), and for a steel dagger A holds in the hand.
//   3. The page is loaded anew: a hundred things lie there, and the bottle is in the pack and in the server's record.
//   4. A picks up one bottle and lays one down: that is taken again.
// SEAMS (logged): give: and equip: for the things, Player->Drop (World::dropObjectOnGround, without the window) for each drop, takenet: (the hand's own
// activation) for picking up. A sudden break of the line at each step is server/test/roomthings2676.test.ts's.
// RETAIL DATA + managed peer + TEST_HOOKS. About five minutes after the boot: the server takes 120 drops a minute. NOT RUN YET.
import assert from 'node:assert/strict';
import { countOf, countUntil, give, reloadPage } from './_journey.mjs';
import { BOOT, RETAIL, SEYDA, STEP, srvEvents } from './_phase.mjs';
import { invCount, markAs, recordOf } from './_systems.mjs';
import { seam } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 14 * 60_000;
const SHOP = "Seyda Neen, Arrille's Tradehouse", BOTTLE = 'misc_com_bottle_01', DAGGER = 'iron dagger', FULL = 100;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const c = await ctx.launchClient('storekeeper', '', { ...BOOT, startCell: SHOP });
  await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'settled');
  await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'the shop has its people');

  const lying = async (id) => Object.entries(JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'))).filter(([, r]) => String(r).toLowerCase() === id).map(([net]) => net);
  const heard = () => c.waitFor('window.omw.state.outboxDepth === "0"', STEP, 'the server has heard it all');
  const events = (e) => srvEvents(ctx, e, 1e9).length;
  const drop = async (id) => { await c.cmd(`mwscript:arrille:Player->Drop "${id}" 1`); await ctx.sleep(650); };
  /** What lies there after it has stood still for three looks. */
  const settled = async (id, want) => { let n = -1; for (let i = 0; i < 30; i++) { n = (await lying(id)).length; if (n === want) break; await ctx.sleep(1_000); } await ctx.sleep(3_000); return (await lying(id)).length; };

  // --- 1. A hundred things.
  const before = { bottles: (await lying(BOTTLE)).length, daggers: (await lying(DAGGER)).length };
  assert.deepEqual(before, { bottles: 0, daggers: 0 }, 'SETUP, not a verdict: something lies there already');
  const had = { bottle: await countOf(c, BOTTLE), dagger: await countOf(c, DAGGER) };
  seam(ctx, c, 'a dagger and a hundred bottles by give:, laid down by Player->Drop');
  await give(ctx, c, DAGGER, 1);
  await give(ctx, c, BOTTLE, FULL);
  await heard();
  await drop(DAGGER);
  for (let i = 0; i < FULL - 1; i++) await drop(BOTTLE);
  await heard();
  const there = [await settled(BOTTLE, FULL - 1), await settled(DAGGER, 1)];
  assert.deepEqual(there, [FULL - 1, 1], `SETUP, not a verdict: ${FULL} things lie there`);
  assert.equal(await countOf(c, BOTTLE), had.bottle + 1, 'SETUP, not a verdict: one bottle is left in the pack');
  assert.equal(events('world.room_full_for'), 0, 'the first hundred are taken');

  // --- 2. One more.
  const gone = events('world.litter_expired');
  await ctx.sleep(5_000);
  await drop(BOTTLE);
  await ctx.sleep(5_000);
  await heard();
  assert.equal(events('world.litter_expired') - gone, 0, 'a thing that lay there was thrown out');
  assert.equal(events('world.room_full_for'), 1, 'the server refused the hundred-and-first');
  assert.deepEqual([await settled(BOTTLE, FULL - 1), await settled(DAGGER, 1)], [FULL - 1, 1], 'what lay there lies there');
  assert.equal(await countUntil(ctx, c, BOTTLE, (n) => n === had.bottle + 1, 20_000), had.bottle + 1, 'the bottle is back in the pack');
  await c.screenshot(new URL('../harness-out/s2448-full.png', import.meta.url).pathname).catch(() => {}); // by eye: the line that says why

  // ...five at once, and what is worn.
  const HELD = 'steel dagger', heldBefore = await countOf(c, HELD);
  await give(ctx, c, BOTTLE, 4);
  await c.cmd(`equip:${HELD}:16`);
  assert.equal(await countUntil(ctx, c, HELD, (n) => n === heldBefore + 1, 20_000), heldBefore + 1, 'SETUP, not a verdict: the dagger is in the hand');
  await ctx.sleep(2_000);
  await heard();
  await c.cmd(`mwscript:arrille:Player->Drop "${BOTTLE}" 5`);
  await ctx.sleep(5_000);
  await c.cmd(`mwscript:arrille:Player->Drop "${HELD}" 1`);
  await ctx.sleep(5_000);
  await heard();
  assert.equal(events('world.room_full_for'), 3, 'the pile was refused, and what was in the hand');
  assert.equal(events('world.litter_expired') - gone, 0, 'a thing that lay there was thrown out');
  assert.deepEqual([await settled(BOTTLE, FULL - 1), await settled(HELD, 0)], [FULL - 1, 0], 'neither lies there');
  assert.equal(await countUntil(ctx, c, BOTTLE, (n) => n === had.bottle + 5, 20_000), had.bottle + 5, 'all five are back in the pack');
  assert.equal(await countUntil(ctx, c, HELD, (n) => n === heldBefore + 1, 20_000), heldBefore + 1, 'and the dagger, once');

  // --- 3. The page is loaded anew.
  await reloadPage(c);
  assert.deepEqual([await settled(BOTTLE, FULL - 1), await settled(DAGGER, 1)], [FULL - 1, 1], 'and after the page was loaded anew');
  assert.equal(await countUntil(ctx, c, BOTTLE, (n) => n === had.bottle + 5, 20_000), had.bottle + 5, 'the bottles are in the pack of the new page');
  assert.equal(await countOf(c, HELD), heldBefore + 1, 'and the dagger');
  await markAs(c, 101);
  assert.equal(invCount(await recordOf(ctx, 101), BOTTLE), had.bottle + 5, 'and in the record');

  // --- 4. One up, one down.
  seam(ctx, c, 'takenet: one bottle');
  await c.cmd(`takenet:${(await lying(BOTTLE))[0]}`);
  assert.equal(await countUntil(ctx, c, BOTTLE, (n) => n === had.bottle + 6, 20_000), had.bottle + 6, 'SETUP, not a verdict: one bottle picked up');
  await heard();
  await drop(BOTTLE);
  await heard();
  assert.equal(await settled(BOTTLE, FULL - 1), FULL - 1, 'there is room for one again');
  assert.equal(events('world.room_full_for'), 3, 'and it was not refused');

  const errs = c.luaErrors();
  assert.equal(errs.length, 0, `Lua errors:\n${errs.join('\n')}`);
  ctx.log('PASS: a room keeps the hundred things that lie there and refuses the next');
}
