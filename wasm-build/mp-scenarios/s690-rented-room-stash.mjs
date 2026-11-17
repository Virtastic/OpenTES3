// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s690: TWO PLAYERS USE ONE RENTED-ROOM STASH (OT3-179). The stash mechanism (2d6a026a) shipped
// with no chest listed; the scanner now lists each rented room's empty chest (stash-chests.json,
// tools/scan-quests.mjs stashChests). The Lucky Lockup's is de_p_chest_02_empty c:42147 (Morrowind
// .esm), 130 u from the rented bed, owned by Benunius Agrudilius.
//   1. A and B are moved into the room (PositionCell through the mwscript: hook on Fargoth, s380's
//      route; the rent door is not played: renting is vanilla dialogue, not what this proves).
//   2. Each adopts the chest (chest:adopt:) and opens it: the server's state says stash, and the
//      engine forgets the innkeeper as the chest's owner (stashOwned mirror), so taking back what
//      you stored is not theft.
//   3. A puts a moon sugar, B a scrib jerky: each sees only their own (per-character views).
//   4. A takes the moon sugar back (the whole-stack native move with the watch armed): it is back
//      in A's pack and no container op was refused.
// The server side (each sees only their own, a restart keeps it) is server/test/stash.test.ts and
// stashchests.test.ts. RETAIL DATA, the phase tables (stash-chests.json; HARNESS_PHASE_TABLES on,
// the default), TEST_HOOKS (mwscript, chest:adopt, chest:open, chest:put, chesttake, give, count).
// Written without a run (no harness in the authoring session).
import assert from 'node:assert/strict';
import { RETAIL, BOOT, STEP, srvEvents, tablesNote } from './_phase.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
const CELL = 'Balmora, Lucky Lockup';
const CHEST = 'de_p_chest_02_empty';
// Between the rented bed (-45,225,-218) and the chest (-174,225,-233), above the floor.
const SPOT = [-110, 225, -200];
const ITEMS = { a: 'ingred_moon_sugar_01', b: 'ingred_scrib_jerky_01' };

const cellOf = async (c) => String(await c.eval('String(window.omw.state.cell||"")'));
const viewOf = async (c, key) => JSON.parse(String(await c.eval('window.omw.state.containerItems||"{}"')))[key] ?? null;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('s690-a', '', BOOT), ctx.launchClient('s690-b', '', BOOT)]);
  const keys = new Map();
  const count = async (c, id) => {
    await c.eval('window.omw.state.count = null; 1');
    await c.cmd(`count:${id}`);
    await c.waitFor("typeof window.omw.state.count === 'string'", STEP, `${c.name} reported its count of ${id}`);
    return Number(await c.eval('window.omw.state.count'));
  };

  // 1. Into the room.
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.state === "Joined"', 300_000, `${c.name} joined`);
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, `${c.name} is settled`);
    await c.cmd(`mwscript:fargoth:Player->PositionCell ${SPOT[0]} ${SPOT[1]} ${SPOT[2]} 0 ${JSON.stringify(CELL)}`);
    await c.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(CELL)}`, 60_000,
      `${c.name}: the mwscript: hook did not move it into ${CELL} (cell "${await cellOf(c)}")`);
  }
  await ctx.sleep(4_000); // the cell's objects load before the chest is looked for

  // 2. Adopt and open: the state says stash, the owner is forgotten.
  for (const c of [a, b]) {
    await c.eval('window.omw.state.chestAdopted = ""; window.omw.state.stashOwned = ""; 1');
    await c.cmd(`chest:adopt:${CHEST}`);
    await c.waitFor('String(window.omw.state.chestAdopted||"") !== ""', STEP, `${c.name}: chest:adopt ran`);
    const key = String(await c.eval('window.omw.state.chestAdopted'));
    assert.notEqual(key, 'none', `${c.name}: no ${CHEST} near ${SPOT.join(',')} in ${CELL}`);
    keys.set(c, key);
    await c.cmd('chest:open');
    await c.waitFor(`Object.prototype.hasOwnProperty.call(JSON.parse(window.omw.state.containerItems||"{}"), ${JSON.stringify(key)})`,
      STEP, `${c.name}: the chest's state never arrived (ContainerOpen not answered)`);
    await c.waitFor('String(window.omw.state.stashOwned||"") !== ""', STEP,
      `${c.name}: the server's state of the chest did not say stash: is stash-chests.json in the tables? ${tablesNote(ctx)}`);
    assert.equal(String(await c.eval('window.omw.state.stashOwned')), `${CHEST}|unowned`, `${c.name}: the stash kept its owner (taking back would be theft)`);
    assert.deepEqual(Object.entries(await viewOf(c, key) ?? {}).filter(([, n]) => n > 0), [], `${c.name}: a fresh stash is empty`);
  }
  ctx.log('ok: both see the chest as an empty stash with no owner');

  // 3. Each puts their own; neither sees the other's.
  for (const c of [a, b]) {
    const item = c === a ? ITEMS.a : ITEMS.b;
    await c.cmd(`give:${item}`);
    for (const until = Date.now() + STEP; Date.now() < until && (await count(c, item)) < 1;) await ctx.sleep(500);
    assert.ok(await count(c, item) >= 1, `${c.name}: give: did not hand it a ${item}`);
    await c.cmd('chest:open');
    await ctx.sleep(1_000);
    await c.cmd(`chest:put:${item}`);
    await c.waitFor(`((JSON.parse(window.omw.state.containerItems||"{}")[${JSON.stringify(keys.get(c))}]||{})[${JSON.stringify(item)}]||0) === 1`,
      STEP, `${c.name}: its ${item} never showed in its view of the stash`);
  }
  for (const c of [a, b]) {
    await c.cmd('chest:open'); // a fresh state of its own view
    await ctx.sleep(3_000);
    const view = await viewOf(c, keys.get(c)) ?? {};
    const mine = c === a ? ITEMS.a : ITEMS.b, theirs = c === a ? ITEMS.b : ITEMS.a;
    assert.equal(view[mine] ?? 0, 1, `${c.name}: its own ${mine} is not in its view (${JSON.stringify(view)})`);
    assert.equal(view[theirs] ?? 0, 0, `${c.name} sees the other player's ${theirs} in the stash (${JSON.stringify(view)})`);
  }
  ctx.log('ok: each sees only their own item in the one chest');

  // 4. A takes it back.
  const before = await count(a, ITEMS.a);
  await a.eval('window.omw.state.chestTakeAll = ""; 1');
  await a.cmd(`chesttake::${ITEMS.a}*`);
  await a.waitFor('String(window.omw.state.chestTakeAll||"") !== ""', STEP, 'A: the take ran');
  assert.equal(String(await a.eval('window.omw.state.chestTakeAll')), `${ITEMS.a}=1`, 'A: the native take moved nothing');
  await a.waitFor(`((JSON.parse(window.omw.state.containerItems||"{}")[${JSON.stringify(keys.get(a))}]||{})[${JSON.stringify(ITEMS.a)}]||0) === 0`,
    STEP, "A: the server never committed the take from A's view");
  await ctx.sleep(2_000);
  assert.equal(await count(a, ITEMS.a), before + 1, 'A: the moon sugar is not back in the pack');
  for (const c of [a, b]) {
    assert.deepEqual(c.logMatches(/\[mp\] container op rejected/), [], `${c.name}: a container op on the stash was refused`);
  }
  const adopted = srvEvents(ctx, 'world.stash_adopted').length;
  ctx.log(`ok: A took its own item back (server: ${adopted} world.stash_adopted)`);
}
