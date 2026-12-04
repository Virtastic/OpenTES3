// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1561: EACH FRIEND'S COPY OF A PLANT IS ROLLED FOR THEM, AND REGROWS WITH A FRESH ROLL
// (OT3-1063 finding 137, OT3-1607). flora_bc_mushroom_03 (Morrowind.esm) holds one entry, the
// levelled list random_russula (chance-none 10, one ingred_russula_01), and stands once in
// Seyda Neen's cell -2,-9 (c:266721:0). Before 137 the shared row was seeded once from the
// holder's roll and every character saw that row, at every regrowth.
//   0. The world clock is frozen ([time] scale = 0). A and B boot in Seyda Neen and are placed
//      beside the plant (snapto:).
//   1. A opens it (chest:adopt + chest:open): the server logs container.organic_roll for A, and
//      A's view of the plant is exactly that roll. A takes what it holds (the whole stack).
//   2. B opens it: a second container.organic_roll for B's character, on the same ref; B's view
//      is B's own roll, not A's (each a roll: an item, or an empty roll), and A's take left B's
//      copy whole. The shared row (the peer's roll) is the same in both events.
//   3. A rests 30 days on A's own clock (rest:361 twice, each under the server's 30-day cap per
//      request; the jump detector files them as A's personal offset, time.personal).
//   4. A opens the plant again: A's 30-day-old copy regrew, so a third container.organic_roll
//      for A, and A's view is that new roll. B opens again: no new roll for B (the world clock
//      did not move, B's copy is not 30 days old), and B's view is as B left it.
//      The shared row is still the one from step 1.
// The randomness is the point: which item each roll holds is not asserted, only that each
// character's view is that character's own logged roll. RETAIL DATA + managed peer + the
// scanner's tables (organic-loot.json, ref-positions.json's organic mark; HARNESS_PHASE_TABLES
// on, the default) + TEST_HOOKS (snapto:, chest:adopt, chest:open, chesttake:, rest:).
// Needs the peer image rebuilt with 2f23e0417 (tables) and this commit's server log line; no
// engine rebake. Unrun at commit time (node --check and s1561plan.test.ts only).
import assert from 'node:assert/strict';
import { RETAIL, BOOT, STEP, srvEvents, tablesNote } from './_phase.mjs';
import { seam } from './_mq.mjs';

export const managedPeer = true;
export const serverRules = '[time]\nscale = 0\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 6 * 60_000;

export const CELL = '-2,-9';
export const PLANT = 'flora_bc_mushroom_03';
export const PLANT_REF = 'c:266721:0';
export const LIST = 'random_russula';
const PLANT_AT = { x: -9395.9, y: -67624.3, z: 213.7 };
const SPOTS = [{ x: -9395, y: -67680, z: 320 }, { x: -9440, y: -67660, z: 320 }];
export const REST_PARTS = [361, 361]; // 722 h >= ORGANIC_REFILL_HOURS (720), each part under the 720 h cap

const nearExpr = (x, y, r) => `(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${x}),p.y-(${y}))<${r};})()`;
const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));
const viewOf = async (c, key) => JSON.parse(String(await c.eval('window.omw.state.containerItems||"{}"')))[key] ?? null;
// The tables name the ref by the scanner's content index (c:266721:0); the server re-keys them to
// the world's load order at boot (content_table.phase_rekeyed), so the live refKey is c:266721:1.
// Match on the ref number, whatever content index the world gives it (hotfix 10 proof: 0 rolls).
export const isPlantRef = (key) => String(key ?? '').split(':').slice(0, 2).join(':') === PLANT_REF.split(':').slice(0, 2).join(':');
const rolls = (ctx) => srvEvents(ctx, 'container.organic_roll').filter((e) => isPlantRef(e.refKey));
const asMap = (pairs) => Object.fromEntries((pairs ?? []).filter(([, n]) => n > 0).map(([id, n]) => [String(id).toLowerCase(), n]));
const nonZero = (v) => Object.fromEntries(Object.entries(v ?? {}).filter(([, n]) => n > 0).map(([id, n]) => [id.toLowerCase(), n]));

async function snap(ctx, c, at) {
  for (let i = 0; i < 3; i++) {
    await c.cmd(`snapto:${at.x},${at.y},${at.z}`);
    const ok = await c.waitFor(nearExpr(at.x, at.y, 60), STEP, `${c.name} snapped`).then(() => true, () => false);
    await ctx.sleep(3_000);
    if (ok && (await cellOf(c)) === CELL) return;
  }
  assert.fail(`${c.name}: not in ${CELL} beside the plant after snapto: (cell "${await cellOf(c)}")`);
}

/** Opens the adopted plant and waits for a container.organic_roll beyond `before` (or, with
 *  `expectRoll` false, for the state and no new roll). Returns { key, view, roll }. */
async function openPlant(ctx, c, keys, before, expectRoll, what) {
  if (!keys.has(c)) {
    await c.eval('window.omw.state.chestAdopted = ""; 1');
    await c.cmd(`chest:adopt:${PLANT}`);
    await c.waitFor('String(window.omw.state.chestAdopted||"") !== ""', STEP, `${c.name}: chest:adopt ran`);
    const key = String(await c.eval('window.omw.state.chestAdopted'));
    assert.notEqual(key, 'none', `${c.name}: no ${PLANT} near the spot in ${CELL}`);
    keys.set(c, key);
  }
  const key = keys.get(c);
  await c.cmd('chest:open');
  await c.waitFor(`Object.prototype.hasOwnProperty.call(JSON.parse(window.omw.state.containerItems||"{}"), ${JSON.stringify(key)})`,
    STEP, `${c.name}: the plant's state never arrived (ContainerOpen not answered)`);
  let fresh = [];
  for (const until = Date.now() + (expectRoll ? STEP : 8_000); Date.now() < until; await ctx.sleep(1_000)) {
    fresh = rolls(ctx).slice(before);
    if (expectRoll && fresh.length) break;
  }
  if (expectRoll) {
    assert.equal(fresh.length, 1, `${what}: ${fresh.length} container.organic_roll for ${PLANT_REF} (want 1): is organic-loot.json in the tables? ${tablesNote(ctx)}`);
  } else {
    assert.equal(fresh.length, 0, `${what}: the plant was rolled again (${JSON.stringify(fresh)})`);
  }
  await ctx.sleep(2_000); // the ContainerState after the roll
  return { key, view: nonZero(await viewOf(c, key)), roll: fresh[0] };
}

async function takeAll(ctx, c, key, view) {
  for (const id of Object.keys(view)) {
    await c.eval('window.omw.state.chestTakeAll = ""; 1');
    await c.cmd(`chesttake::${id}*`);
    await c.waitFor('String(window.omw.state.chestTakeAll||"") !== ""', STEP, `${c.name}: the take of ${id} ran`);
  }
  await c.waitFor(`Object.values(JSON.parse(window.omw.state.containerItems||"{}")[${JSON.stringify(key)}]||{}).every(function(n){return n<=0;})`,
    STEP, `${c.name}: the server never committed the harvest`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(CELL)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('plant-a', '', BOOT);
  const b = await ctx.launchClient('plant-b', '', BOOT);
  const keys = new Map();

  // --- 0. beside the plant.
  for (const [c, i] of [[a, 0], [b, 1]]) {
    await c.waitFor('window.omw.state.state === "Joined"', 300_000, `${c.name} joined`);
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, `${c.name} is settled`);
    seam(ctx, c, `placed beside ${PLANT} (${PLANT_AT.x},${PLANT_AT.y}) by snapto: (the walk is not played)`);
    await snap(ctx, c, SPOTS[i]);
  }
  await ctx.sleep(4_000); // the cell's objects load before the plant is looked for

  // --- 1. A opens and harvests.
  const a1 = await openPlant(ctx, a, keys, rolls(ctx).length, true, "A's first open");
  assert.deepEqual(a1.view, asMap(a1.roll.roll), `A's view is not A's roll (view ${JSON.stringify(a1.view)}, roll ${JSON.stringify(a1.roll)})`);
  const shared0 = JSON.stringify(a1.roll.shared);
  ctx.log(`ok 1: A's roll ${JSON.stringify(a1.roll.roll)} (shared row ${shared0}, seq ${a1.roll.sharedSeq})`);
  await takeAll(ctx, a, a1.key, a1.view);

  // --- 2. B opens: B's own roll, A's harvest did not touch it.
  const b1 = await openPlant(ctx, b, keys, rolls(ctx).length, true, "B's first open");
  assert.notEqual(b1.roll.charId, a1.roll.charId, "B's open was rolled for A's character");
  assert.equal(b1.roll.cellKey.toLowerCase(), CELL, `B's roll is in ${b1.roll.cellKey}`);
  assert.deepEqual(b1.view, asMap(b1.roll.roll), `B's view is not B's own roll (view ${JSON.stringify(b1.view)}, B's roll ${JSON.stringify(b1.roll.roll)}, A's ${JSON.stringify(a1.roll.roll)})`);
  assert.equal(JSON.stringify(b1.roll.shared), shared0, `the shared row moved between A's and B's opens (${JSON.stringify(b1.roll.shared)})`);
  ctx.log(`ok 2: B's roll ${JSON.stringify(b1.roll.roll)}, its own; the shared row is unchanged`);

  // --- 3. A rests 30 days.
  const rests0 = srvEvents(ctx, 'time.personal').length;
  for (const h of REST_PARTS) {
    seam(ctx, a, `rests ${h} h (rest:, the clock-only personal rest)`);
    await a.cmd(`rest:${h}`);
    await ctx.sleep(6_000);
  }
  let total = 0;
  for (const until = Date.now() + STEP; Date.now() < until && total < 720; await ctx.sleep(1_000)) {
    total = Math.max(0, ...srvEvents(ctx, 'time.personal').slice(rests0).map((e) => Number(e.total) || 0));
  }
  assert.ok(total >= 720, `A's rests were not filed as a 30-day personal offset (time.personal total ${total})`);
  ctx.log(`ok 3: A's personal clock is ${total} h ahead`);

  // --- 4. A's copy regrew with a fresh roll; B's did not.
  const a2 = await openPlant(ctx, a, keys, rolls(ctx).length, true, "A's open after 30 days");
  assert.equal(a2.roll.charId, a1.roll.charId, "the regrowth roll is not A's character's");
  assert.deepEqual(a2.view, asMap(a2.roll.roll), `A's regrown view is not A's new roll (view ${JSON.stringify(a2.view)}, roll ${JSON.stringify(a2.roll.roll)})`);
  assert.equal(JSON.stringify(a2.roll.shared), shared0, `the shared row moved (${JSON.stringify(a2.roll.shared)})`);
  const b2 = await openPlant(ctx, b, keys, rolls(ctx).length, false, "B's open after A's rest");
  assert.deepEqual(b2.view, b1.view, `B's copy changed on A's rest (${JSON.stringify(b1.view)} -> ${JSON.stringify(b2.view)})`);
  ctx.log(`ok 4: A's plant regrew with ${JSON.stringify(a2.roll.roll)}; B's is as B left it`);

  for (const c of [a, b]) assert.deepEqual(c.logMatches(/\[mp\] container op rejected/), [], `${c.name}: a container op on the plant was refused`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log("PASS: each friend's plant was rolled for them; A's regrew with a fresh roll on A's own clock, B's did not; the shared row never moved");
}
