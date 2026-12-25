// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1934: AN ASH VAMPIRE FOR THREE FRIENDS (OT3-1063; the bosses' ledger is server/test/bossparty.test.ts).
// Dagoth Gilvoth (Dagoth Ur, Lower Facility, Morrowind.esm ref 471813) and a party of A, B and C, who all strike him.
//   1. C falls to him and wakes up in Seyda Neen ([rules] respawnCellKey). B reloads the page in the middle of the fight.
//   2. A finishes him. A and B hold the kill and each takes the Blood Ring from a body of their own. C holds no
//      kill (the maintainer's rule, finding 693).
//   3. A and B leave (beside the leader C would see the leader's world, where he is dead: finding 693, by design) and C
//      goes back alone. Within 8 minutes he stands for C (a story's enemy is back after two game hours), C kills him,
//      holds the kill and takes a Blood Ring too. A and B still have one ring each.
//   4. No Lua error on any client.
//   5. Last, a verdict of its own (finding 1720): A, who took only the ring, reloads and comes back after he stood again for C.
//      His body still lies there for A, with the amulet nobody took. A opened that body in step 2: one nobody has looked into is
//      proven by server/test/bossbody1720.test.ts only. NOT JUDGED when the fight was a private one (that is finding 1140).
// SEAMS (logged): the trips by PositionCell, toughen, blows by hitn:, A and B kept alive by sethp:, C's health set to 1 beside him.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: s964's for the place; he strikes C within 3 minutes of standing beside C;
// Fargoth is loaded where C wakes up. RETAIL DATA + managed peer + phase tables + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, acctName, deadExpr, factsOf, killUntil, ownerToken, partyUp, realTables, resolveRef, rowOf, srvEvents, standingExpr } from './_phase.mjs';
import { STEP, barsOf, countOf, countUntil, poseOf, reloadPage, toughen } from './_journey.mjs';
import { closeWindows, snapTo } from './_dayone.mjs';
import { PREP_CELL } from './_heart.mjs';
import { findings, jump, seam, skipped } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = "-2,-9"\nrespawnX = -12288.0\nrespawnY = -69632.0\nrespawnZ = 87.0\n';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;

export const FACILITY = 'Dagoth Ur, Lower Facility', BOSS = 'dagoth gilvoth', RING = 'blood ring', LEFT = 'amulet of 6th house';
const PREP_ANCHOR = 'in_c_door_arched', SEYDA_ANCHOR = 'fargoth', FACILITY_ANCHOR = 'in_dwrv_corr2_04', SOUTH = { x: 131, y: -2620, z: 230 }; // s964
const lower = (s) => String(s ?? '').toLowerCase();

/** What a character's facts say of one ref: 'dead', 'enabled', ... or null. Pure. */
export function factOn(facts, cellKey, refKey) {
  for (const c of facts?.cells ?? []) if (lower(c.cellKey) === lower(cellKey)) for (const f of c.facts ?? []) if (f.refKey === refKey) return f.fact?.t ?? null;
  return null;
}
/** What is wrong with who holds what: rows {who, fact, rings}, `won` those who should have the kill. Pure. */
export function wrongShares(rows, won) {
  return rows.flatMap(({ who, fact, rings }) => won.includes(who)
    ? [...(fact === 'dead' ? [] : [`${who} fought to the end and does not hold the kill (${fact})`]), ...(rings === 1 ? [] : [`${who} has ${rings} rings, not 1`])]
    : [...(fact === 'dead' ? [`${who} fell and woke up elsewhere, and holds the kill`] : []), ...(rings === 0 ? [] : [`${who} has ${rings} rings without the kill`])]);
}
function keptAlive(ctx, c, max) {
  seam(ctx, c, `KEPT ALIVE: sethp:${max} every 2 s`);
  let on = true;
  const loop = (async () => { while (on) { const b = await barsOf(c).catch(() => null); if (b && b.c < max) await c.cmd(`sethp:${max}`).catch(() => {}); await ctx.sleep(2_000); } })();
  return async () => { on = false; await loop; };
}
async function takeRing(ctx, c, item = RING) {
  const at = await rowOf(c, BOSS);
  if (at) await c.cmd(`snapto:${Math.round(at.x)},${Math.round(at.y - 70)},${Math.round(at.z + 8)}`);
  await ctx.sleep(1_500);
  await c.eval('window.omw.state.lootTest = ""; 1');
  await c.cmd(`loot:${BOSS}:${item}`);
  await c.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, `${c.name}: the loot: hook never answered`);
  await ctx.sleep(4_000); // a take the server refuses is put back
  await closeWindows(ctx, c).catch(() => {});
  return `${await c.eval('window.omw.state.lootTest')}`;
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const ref = resolveRef(BOSS, FACILITY);
  assert.ok(ref, `${BOSS} is in no phase table for ${FACILITY}`);
  const v = verdicts(ctx, { 1720: 'who left a thing on the body finds it there after he stood again for the next' });
  const f = findings(ctx), token = await ownerToken(ctx);
  const names = ['bo-a', 'bo-b', 'bo-c'], all = [];
  for (const n of names) all.push(await ctx.launchClient(n, '', { ...BOOT, startCell: PREP_CELL }));
  const [a, b, c] = all;
  for (const x of all) { await x.waitFor('window.omw.state.journalSynced === "true"', STEP, `${x.name}: journal synced`); await closeWindows(ctx, x).catch(() => {}); }
  const home = await poseOf(a);
  await Promise.all(all.map((x) => toughen(ctx, x, 6)));
  await partyUp(ctx, a, [[b, names[1]], [c, names[2]]]);
  const shares = async () => { await ctx.sleep(5_000); return Promise.all(all.map(async (x, i) => ({ who: 'ABC'[i], fact: factOn(await factsOf(ctx, token, acctName(ctx, names[i])), FACILITY, ref.key), rings: await countOf(x, RING) }))); };

  // --- 1. everybody strikes; C falls; B reloads.
  const stop = [];
  for (const x of all) {
    await jump(ctx, x, PREP_ANCHOR, FACILITY, SOUTH, `${x.name} below ${BOSS}; the citadel is not played`);
    await closeWindows(ctx, x).catch(() => {});
    if (x !== c) stop.push(keptAlive(ctx, x, (await barsOf(x))?.b ?? 395));
  }
  try {
    for (const x of all) { await x.waitFor(standingExpr(BOSS), 300_000, `${x.name} sees ${BOSS}`); await x.cmd(`hitn:${BOSS}:5`); await ctx.sleep(1_500); }
    seam(ctx, c, `health 1 beside ${BOSS} until he strikes`);
    const fell = () => srvEvents(ctx, 'player.death').some((e) => e.name === c.name);
    for (const end = Date.now() + 180_000; !fell();) {
      assert.ok(Date.now() < end, `the setup: ${BOSS} never killed C in 3 minutes`);
      const at = await rowOf(c, BOSS);
      if (at) await c.cmd(`snapto:${Math.round(at.x)},${Math.round(at.y - 90)},${Math.round(at.z + 8)}`);
      await c.cmd('sethp:1');
      await c.cmd(`hitn:${BOSS}:2`);
      await ctx.sleep(3_000);
    }
    await c.waitFor('String(window.omw.state.cell||"") === "-2,-9"', 90_000, 'C woke up in Seyda Neen');
    await reloadPage(b);
    await b.waitFor(standingExpr(BOSS), 120_000, `B sees ${BOSS} after the reload`);
    await closeWindows(ctx, b).catch(() => {});
    if (lower(await b.eval('window.omw.state.cell||""')) !== lower(FACILITY)) f.add('B is not back in the room after the reload');

    // --- 2. A finishes him.
    const k = await killUntil(ctx, a, BOSS, { dmg: 400, budgetMs: 180_000 });
    assert.ok(k.n >= 0, `${BOSS} never died from A's blows (${k.why ?? k.how})`);
    await ctx.sleep(3_000);
    for (const x of [a, b]) ctx.log(`  ${x.name} at the body: ${await takeRing(ctx, x)}`);
    const rows = await shares();
    ctx.log(`2: ${JSON.stringify(rows)}`);
    for (const w of wrongShares(rows, ['A', 'B'])) f.add(w);

    // --- 3. C again, alone: the other two would show C their world.
    for (const x of [a, b]) await jump(ctx, x, FACILITY_ANCHOR, PREP_CELL, home, `${x.name} leaves`);
    await jump(ctx, c, SEYDA_ANCHOR, FACILITY, SOUTH, 'C goes back');
    await closeWindows(ctx, c).catch(() => {});
    stop.push(keptAlive(ctx, c, (await barsOf(c))?.b ?? 395));
    await c.waitFor(standingExpr(BOSS), 480_000, `${BOSS} stands for C again, who may fight him once more`);
    await snapTo(ctx, c, SOUTH, { cell: FACILITY, what: `the corridor below ${BOSS}` });
    const k2 = await killUntil(ctx, c, BOSS, { dmg: 400, budgetMs: 180_000 });
    assert.ok(k2.n >= 0, `${BOSS} never died from C's blows (${k2.why ?? k2.how})`);
    await ctx.sleep(3_000);
    ctx.log(`  ${c.name} at the body: ${await takeRing(ctx, c)}`);
    const end = await shares();
    ctx.log(`3: ${JSON.stringify(end)}`);
    for (const w of wrongShares(end, ['A', 'B', 'C'])) f.add(w);

    // --- 5. A again, for what A left on him. Its own verdict: it changes nothing the steps before have judged.
    const own = srvEvents(ctx, 'phase.fork').filter((e) => lower(e.refId) === BOSS);
    if (own.length) v.skip(1720, `he was fought in a private fight (${own.length} phase.fork), not in the shared world`);
    else await v.beat([1720], 'A comes back for the amulet', async () => {
      assert.equal(await countOf(a, LEFT), 0, `SETUP, not a verdict: A has the ${LEFT} already`);
      await reloadPage(a);
      await closeWindows(ctx, a).catch(() => {});
      await jump(ctx, a, PREP_ANCHOR, FACILITY, SOUTH, 'A comes back to the body');
      await a.waitFor(deadExpr(BOSS), 90_000, `A sees ${BOSS} lying there`);
      const said = await takeRing(ctx, a, LEFT);
      const n = await countUntil(ctx, a, LEFT, (x) => x === 1, 10_000);
      ctx.log(`5: A at the body: ${said}, ${n} ${LEFT}`);
      assert.equal(n, 1, `the ${LEFT} A had left on ${BOSS} is not there for A (loot: ${said}, ${n} in the pack)`);
      assert.equal(await countOf(a, RING), 1, 'A has the ring once');
    }, { ms: 7 * 60_000 });
  } finally { for (const s of stop) await s(); for (const l of v.lines()) ctx.log(l); }
  for (const x of all) { const errs = x.luaErrors(); if (errs.length) f.add(`${x.name}: Lua errors:\n${errs.join('\n')}`); }
  f.check('s1934 a boss for three friends');
  ctx.log('PASS: who fought to the end has the kill and a ring of their own, and who fell got both the second time');
  const bad = v.lines().filter((l) => /^VERDICT \d+ FAIL/.test(l));
  assert.equal(bad.length, 0, `steps 1 to 4 passed; ${bad.join(' | ')}`);
}
