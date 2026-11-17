// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s770: A GUILD MEMBER STASH IS ITS MEMBERS' (OT3-716). The scanner lists every faction-owned,
// empty, unlocked, non-refilling interior container no script names as a member stash of that
// faction at the ref's rank (stash-chests.json {id, faction, rank}, tools/scan-quests.mjs
// guildStashes). The Ald-ruhn Fighters' barracks has three: de_p_chest_02_empty c:28816-28818
// (Morrowind.esm), owned by the Fighters Guild at rank 0, each at the foot of a member's bed.
//   1. A and B are moved into the barracks (PositionCell through the mwscript: hook on Fargoth,
//      s690's route). A joins the Fighters Guild (the faction: hook, what PCJoinFaction does).
//   2. Each adopts the middle chest (c:28817, chest:adopt:) and opens it: the server's state
//      says stash and the engine forgets the guild as the chest's owner (stashOwned mirror).
//   3. A (a member) puts a moon sugar: it is in A's view. B (not a member) puts a scrib jerky: the
//      server refuses it (ContainerOpResult reason "members", world.stash_not_member), B's client
//      says why and the jerky is back in B's pack; B's view stays empty.
// The server side (members only, expelled is not one, each member sees their own) is
// server/test/stashchests.test.ts. RETAIL DATA, the phase tables (stash-chests.json;
// HARNESS_PHASE_TABLES on, the default), TEST_HOOKS (mwscript, faction, chest:adopt, chest:open,
// chest:put, give, count). Written without a run (no harness in the authoring session).
import assert from 'node:assert/strict';
import { RETAIL, BOOT, STEP, srvEvents, tablesNote } from './_phase.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
const CELL = 'Ald-ruhn, Guild of Fighters';
const CHEST = 'de_p_chest_02_empty';
const FACTION = 'fighters guild';
// In front of the middle chest (-572,-365,-496), away from its bed (-572,-500,-444); the other two
// chests stand 204 and 410 units to the west, so this one is the nearest.
const SPOT = [-572, -290, -460];
const ITEMS = { a: 'ingred_moon_sugar_01', b: 'ingred_scrib_jerky_01' };

const cellOf = async (c) => String(await c.eval('String(window.omw.state.cell||"")'));
const viewOf = async (c, key) => JSON.parse(String(await c.eval('window.omw.state.containerItems||"{}"')))[key] ?? null;
const rankOf = async (c) => {
  const f = JSON.parse(String(await c.eval('window.omw.state.factions||"{}"')));
  const hit = Object.entries(f).find(([k]) => k.toLowerCase() === FACTION)?.[1];
  return hit === undefined ? 0 : Number(String(hit).split('|')[0]);
};

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('s770-a', '', BOOT), ctx.launchClient('s770-b', '', BOOT)]);
  const keys = new Map();
  const count = async (c, id) => {
    await c.eval('window.omw.state.count = null; 1');
    await c.cmd(`count:${id}`);
    await c.waitFor("typeof window.omw.state.count === 'string'", STEP, `${c.name} reported its count of ${id}`);
    return Number(await c.eval('window.omw.state.count'));
  };

  // 1. Into the barracks; A joins the guild.
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.state === "Joined"', 300_000, `${c.name} joined`);
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, `${c.name} is settled`);
    await c.cmd(`mwscript:fargoth:Player->PositionCell ${SPOT[0]} ${SPOT[1]} ${SPOT[2]} 0 ${JSON.stringify(CELL)}`);
    await c.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(CELL)}`, 60_000,
      `${c.name}: the mwscript: hook did not move it into ${CELL} (cell "${await cellOf(c)}")`);
  }
  await a.cmd(`faction:${FACTION}:1`);
  for (const until = Date.now() + STEP; Date.now() < until && (await rankOf(a)) < 1;) await ctx.sleep(500);
  assert.equal(await rankOf(a), 1, `A: the faction: hook did not make A a ${FACTION} member`);
  assert.equal(await rankOf(b), 0, `B is a ${FACTION} member before the test made it one`);
  await ctx.sleep(4_000); // the FactionUpdate reaches the server; the cell's objects load

  // 2. Adopt and open: the state says stash, the guild is no longer the chest's owner.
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
      `${c.name}: the server's state of the chest did not say stash: is the guild row in stash-chests.json? ${tablesNote(ctx)}`);
    assert.equal(String(await c.eval('window.omw.state.stashOwned')), `${CHEST}|unowned`, `${c.name}: the stash kept the guild as its owner`);
    assert.deepEqual(Object.entries(await viewOf(c, key) ?? {}).filter(([, n]) => n > 0), [], `${c.name}: a fresh stash is empty`);
  }
  assert.equal(keys.get(a), keys.get(b), 'A and B adopted different chests');
  ctx.log('ok: both see the barracks chest as an empty stash with no owner');

  // 3. The member stores; the outsider is refused and keeps the item.
  for (const c of [a, b]) {
    const item = c === a ? ITEMS.a : ITEMS.b;
    await c.cmd(`give:${item}`);
    for (const until = Date.now() + STEP; Date.now() < until && (await count(c, item)) < 1;) await ctx.sleep(500);
    assert.ok(await count(c, item) >= 1, `${c.name}: give: did not hand it a ${item}`);
  }
  const bHeld = await count(b, ITEMS.b);
  await a.cmd('chest:open');
  await ctx.sleep(1_000);
  await a.cmd(`chest:put:${ITEMS.a}`);
  await a.waitFor(`((JSON.parse(window.omw.state.containerItems||"{}")[${JSON.stringify(keys.get(a))}]||{})[${JSON.stringify(ITEMS.a)}]||0) === 1`,
    STEP, `A: its ${ITEMS.a} never showed in its view of the guild stash`);
  assert.deepEqual(a.logMatches(/\[mp\] container op rejected/), [], 'A (a member): a put into the guild stash was refused');
  ctx.log('ok: the member stored a moon sugar');

  await b.cmd('chest:open');
  await ctx.sleep(1_000);
  await b.cmd(`chest:put:${ITEMS.b}`);
  for (const until = Date.now() + STEP; Date.now() < until && b.logMatches(/\[mp\] container op rejected: members/).length === 0;) await ctx.sleep(500);
  assert.ok(b.logMatches(/\[mp\] container op rejected: members/).length > 0,
    `B (not a member): the put was not refused with "members" (rejections: ${JSON.stringify(b.logMatches(/\[mp\] container op rejected/))})`);
  await ctx.sleep(2_000);
  assert.equal(await count(b, ITEMS.b), bHeld, 'B: the refused scrib jerky is not back in the pack');
  await b.cmd('chest:open');
  await ctx.sleep(3_000);
  const bView = await viewOf(b, keys.get(b)) ?? {};
  assert.equal(bView[ITEMS.b] ?? 0, 0, `B: the refused jerky is in B's view of the stash (${JSON.stringify(bView)})`);
  assert.equal(bView[ITEMS.a] ?? 0, 0, `B sees A's moon sugar (${JSON.stringify(bView)})`);
  const refused = srvEvents(ctx, 'world.stash_not_member').length;
  assert.ok(refused >= 1, 'the server log has no world.stash_not_member');
  ctx.log(`ok: the outsider was refused and kept the item (server: ${refused} world.stash_not_member)`);
}
