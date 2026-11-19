// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s720: THE ATTACK ON FORT FROSTMOTH, PER CHARACTER. Ticket OT3-646 (Bloodmoon beat 1). In
// Bloodmoon.esm the fort's ruined state is not a cell swap: in exterior -22,17 the intact walls,
// arches, platforms and well (records running fortDisableScript) hide themselves once the
// player's BM_Smugglers reaches 93, and the ruined set and the rubble (fortEnableScript) show
// themselves; below 93 it is the other way round. Coming back to the fort then runs
// cariusgoneScript (on every active_frostattack_unique marker): within 1028 u it writes
// BM_Smugglers 100, disables Falx Carius and enables the comrade the player did NOT pick (Saenus
// Lusius when artoriachosen > 0). Saenus's "find the captain" (INFO 46301907810277546) then opens
// BM_CariusGone 10 and his "nord village" (INFO 31861149012312711138) writes 25 and hands over
// misc_skull_skaal. In one shared world all of it must be the returning character's alone.
//
// What it proves (A and B start in the fort's General Quarters):
//   1. A is at BM_Smugglers 93 with artoriachosen 1 (SEAMS: the smugglers' cave and the choice of
//      comrade are not played); B has no Bloodmoon quest.
//   2. Both are placed outside in -22,17 by the walls: A's engine fires cariusgoneScript (A's
//      journal BM_Smugglers 100); B's journal does not move.
//   3. THE FORT IS TWO FORTS (server facts, s462's reading): every intact-wall ref is disabled for
//      A and not for B; every ruin/rubble ref is hidden for B and not for A. Since OT3-794 the
//      peer's fortEnableScript Disable is the ruins' BASE row (world.base_self_disable), so B
//      holds no fact on them and A holds `enabled`. Hidden for B is therefore B's own `disabled`
//      fact, or no fact of B's over a base that is off. capture.ts nextFact writes an `enabled`
//      fact only over a disabled base, so A's `enabled` proves the base is off (OT3-821).
//   4. Back in the General Quarters A sees Saenus Lusius standing, B sees him disabled (his
//      enable is A's fact). A asks him "find the captain" and "nord village" by real clicks:
//      BM_CariusGone 10, then 25 and one misc_skull_skaal. B: no journal, no skull.
//   5. The server's stored records agree; A relogs and still has 25, the skull and Saenus.
//   6. B plays the same beat to the same result; A's journal is unchanged by it.
// THE HOOKS, plainly: quest:/gvar: for the earlier beats (logged SEAM lines), mwscript: PositionCell
// / Position to move between the fort and its quarters (scriptMove, s484/s486), topic: when Saenus
// does not offer a topic (converse, s480-s488).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - ?start="Fort Frostmoth, General Quarters" lands inside with the room's refs loaded (the via
//     ref for the move out is its one furn_com_r_bookshelf_01);
//   - Player->Position -174877 144676 1050 0 from the interior lands in -22,17 inside 1028 u of the
//     active_frostattack_unique marker at (-174977,144776,972);
//   - the fort's activator scripts run on the client of the character whose journal they read
//     (script classes off), and their Disable/Enable is captured as that character's fact.
// SKIPS without Bloodmoon.esm or phase tables. RETAIL DATA + managed peer + TEST_HOOKS. Unrun at
// commit time.
import assert from 'node:assert/strict';
import { BOOT, disabledExpr, ownerToken, realTables, standingExpr } from './_phase.mjs';
import { STEP, LONG, countOf, relogFresh } from './_journey.mjs';
import { stageOf } from './_dialogue.mjs';
import { converse } from './_contract.mjs';
import {
  acct, factSet, goInto, goOut, noLuaErrors, pairIn, refsRunning, seamGlobal, seamStage, skipWithoutBloodmoon,
  stageIs, storedOf, storedStage, tablesEnv,
} from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;
const QUARTERS = 'Fort Frostmoth, General Quarters', FORT = '-22,17';
const SAENUS = 'saenus lusius', SAENUS_AT = { x: -1300, y: 37, z: -100 };
const QUARTERS_VIA = 'furn_com_r_bookshelf_01', FORT_VIA = 'active_frostattack_unique';
const BY_THE_WALLS = { x: -174877, y: 144676, z: 1050 };
const SMUG = 'bm_smugglers', GONE = 'bm_cariusgone', SKULL = 'misc_skull_skaal';
const FIND = '46301907810277546', NORD = '31861149012312711138';
const MARKS = [720, 721];

/** A's (or B's) whole beat: the seams, the return to the fort, Saenus. */
async function playBeat(ctx, c, dx) {
  await seamStage(ctx, c, SMUG, 93, 'the Gandrung Caverns and Spurius are not played');
  await seamGlobal(ctx, c, 'artoriachosen', 1, 'the comrade chosen at Carius\'s "bit of help"');
  await goOut(ctx, c, QUARTERS_VIA, { ...BY_THE_WALLS, x: BY_THE_WALLS.x + dx }, FORT);
  await stageIs(c, SMUG, 100, 'back at the fort, cariusgoneScript did not write BM_Smugglers 100', LONG);
}
async function askSaenus(ctx, c, side) {
  await c.waitFor(standingExpr(SAENUS), LONG, `${c.name} does not see ${SAENUS} (cariusgoneScript's enable, the character's own fact)`);
  const skulls = await countOf(c, SKULL);
  await converse(ctx, c, SAENUS, [{ topic: 'find the captain', expectInfo: FIND }], { side });
  await stageIs(c, GONE, 10, '"find the captain"');
  await converse(ctx, c, SAENUS, [{ topic: 'nord village', expectInfo: NORD }], { side });
  await stageIs(c, GONE, 25, '"nord village"');
  assert.equal(await countOf(c, SKULL), skulls + 1, `${c.name}: Saenus's skull did not arrive`);
}

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: no phase tables (the scanner needs retail data)'); return; }
  if (!ctx.startSimPeer(FORT)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const intact = refsRunning(FORT, ['fortdisablescript']), ruins = refsRunning(FORT, ['fortenablescript']);
  assert.ok(intact.length > 0 && ruins.length > 0, `the phase tables list no fort wall refs in ${FORT} (intact ${intact.length}, ruins ${ruins.length})`);
  let [a, b] = await pairIn(ctx, QUARTERS, 'fm', MARKS);
  const token = await ownerToken(ctx);
  for (const c of [a, b]) assert.equal(await stageOf(c, SMUG), undefined, `${c.name} already has ${SMUG}`);

  // --- 1-2. A comes back to the fort; B stands outside beside A.
  await playBeat(ctx, a, 0);
  await goOut(ctx, b, QUARTERS_VIA, { ...BY_THE_WALLS, x: BY_THE_WALLS.x + 200 }, FORT);
  await ctx.sleep(8_000); // B's engine runs the same marker scripts against B's journal
  assert.equal(await stageOf(b, SMUG), undefined, `A's return wrote B's journal (${SMUG} ${await stageOf(b, SMUG)})`);
  ctx.log('ok: A came back to an attacked fort (BM_Smugglers 100); B did not');

  // --- 3. two forts.
  let fa, fb, faOn, fbOn;
  // OT3-821: B's view of a ruin is B's `disabled` fact, or no fact of B's over a base that is off,
  // shown by A's `enabled` fact (written only over a disabled base: capture.ts nextFact).
  const hiddenForB = (k) => fb.has(k) || (!fbOn.has(k) && faOn.has(k));
  for (const until = Date.now() + 90_000; Date.now() < until; await ctx.sleep(2_000)) {
    [fa, fb] = [await factSet(ctx, token, 'fm-a', FORT, 'disabled'), await factSet(ctx, token, 'fm-b', FORT, 'disabled')];
    [faOn, fbOn] = [await factSet(ctx, token, 'fm-a', FORT, 'enabled'), await factSet(ctx, token, 'fm-b', FORT, 'enabled')];
    if (intact.every((k) => fa.has(k)) && ruins.every(hiddenForB)) break;
  }
  const missA = intact.filter((k) => !fa.has(k)), leakB = intact.filter((k) => fb.has(k));
  const missB = ruins.filter((k) => !hiddenForB(k)), leakA = ruins.filter((k) => fa.has(k));
  const onB = ruins.filter((k) => fbOn.has(k));
  ctx.log(`fort facts: A disabled ${fa.size} enabled ${faOn.size}, B disabled ${fb.size} enabled ${fbOn.size}; intact ${intact.length}, ruins ${ruins.length}`);
  assert.deepEqual(onB, [], `A's ruined fort reached B: ruin refs enabled for B ${JSON.stringify(onB.slice(0, 8))}`);
  assert.deepEqual(missA, [], `intact-wall refs still standing for A (BM_Smugglers >= 93): ${JSON.stringify(missA.slice(0, 8))}`);
  assert.deepEqual(leakB, [], `A's ruined fort reached B: intact walls disabled for B ${JSON.stringify(leakB.slice(0, 8))}`);
  assert.deepEqual(missB, [], `ruin refs shown to B (no quest): ${JSON.stringify(missB.slice(0, 8))}`);
  assert.deepEqual(leakA, [], `ruin refs hidden for A after the attack: ${JSON.stringify(leakA.slice(0, 8))}`);

  // --- 4. Saenus is A's.
  for (const [c, dx] of [[a, 0], [b, 200]]) await goInto(ctx, c, FORT_VIA, QUARTERS, { ...SAENUS_AT, x: SAENUS_AT.x + dx });
  await b.waitFor(disabledExpr(SAENUS), LONG, `B sees ${SAENUS}, whom A's return enabled`);
  const skullsB = await countOf(b, 'misc_skull_skaal');
  await askSaenus(ctx, a, 0);
  await ctx.sleep(5_000);
  assert.equal(await stageOf(b, GONE), undefined, `A's talk with Saenus wrote B's ${GONE}`);
  assert.equal(await countOf(b, SKULL), skullsB, 'B received A\'s skull');
  assert.ok(await b.eval(disabledExpr(SAENUS)), `${SAENUS} became visible to B`);

  // --- 5. the server's records, and a relog.
  await ctx.sleep(6_000);
  const [da, db] = [await storedOf(ctx, MARKS[0]), await storedOf(ctx, MARKS[1])];
  assert.deepEqual([storedStage(da, SMUG), storedStage(da, GONE)], [100, 25], "A's stored record is not the attacked fort and the skull errand");
  assert.deepEqual([storedStage(db, SMUG), storedStage(db, GONE)], [undefined, undefined], "B's stored record holds A's Bloodmoon progress");
  a = await relogFresh(ctx, a, 'fm-a', { ...BOOT, startCell: QUARTERS });
  await stageIs(a, GONE, 25, 'after the relog');
  assert.equal(await countOf(a, SKULL), 1, 'A lost the skull across the relog');
  await a.waitFor(standingExpr(SAENUS), LONG, `A no longer sees ${SAENUS} after the relog (the enabled fact was not restored)`);

  // --- 6. B's turn: the same beat, the same result.
  await playBeat(ctx, b, 200);
  await goInto(ctx, b, FORT_VIA, QUARTERS, { ...SAENUS_AT, x: SAENUS_AT.x + 200 });
  await askSaenus(ctx, b, Math.PI);
  let fb2 = new Set(), fb2On = new Set();
  // OT3-821: a ruin is shown for B when B holds no `disabled` fact and, over a base that is off
  // (A's `enabled`), B holds `enabled` too.
  const shownForB = (k) => !fb2.has(k) && (fb2On.has(k) || !faOn.has(k));
  for (const until = Date.now() + 60_000; Date.now() < until; await ctx.sleep(2_000)) {
    fb2 = await factSet(ctx, token, 'fm-b', FORT, 'disabled');
    fb2On = await factSet(ctx, token, 'fm-b', FORT, 'enabled');
    if (intact.every((k) => fb2.has(k)) && ruins.every(shownForB)) break;
  }
  assert.ok(intact.every((k) => fb2.has(k)) && ruins.every(shownForB),
    `B's fort did not turn into the ruined one after B's return (ruins still hidden for B: ${JSON.stringify(ruins.filter((k) => !shownForB(k)).slice(0, 8))})`);
  assert.equal(await stageOf(a, GONE), 25, "B's beat moved A's journal");
  noLuaErrors(a, b);
  ctx.log(`PASS: the attack on Fort Frostmoth was ${acct(ctx, 'fm-a')}'s ruined fort and Saenus alone, then the same for B`);
}
