// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1108: AZURA'S ENDING, PER CHARACTER (C3_DestroyDagoth 50, A1_SleepersAwake 50, the Ring of
// Azura). Ticket OT3-1030 (the main quest end to end for two players): s963 plays Red Mountain to
// EndGame's C3 20 and says "AzuraEnd in the Facility Cavern then writes 50: not played here"; no
// scenario played the last stage of the main quest.
// What Morrowind.esm does (SCPT AzuraEnd on the activator "azura spirit", Dagoth Ur, Facility
// Cavern, at (4037,5302,14208); "ring of azura" placed beside it at (4039,5282,14279)):
//   - while C3_DestroyDagoth < 20 the spirit disables itself; at exactly 20 it enables itself;
//   - within 800 u of the player it fades in; within 250 u it takes the controls, plays
//     mw_end.bik, then enables "ring of azura", writes C3_DestroyDagoth 50 and A1_SleepersAwake
//     50 and gives the controls back.
// In one shared world the spirit's state machine, the ring's Enable and both journal writes must
// be the character's own whose C3 is 20.
// THE RUN:
//   0. Both start in Seyda Neen, Arrille's Tradehouse (s963's start), marked for players.db; A at
//      C3_DestroyDagoth 20 (SEAM: quest:; s446/s963 play the Heart and EndGame), B with no C3.
//      Both are placed in the Facility Cavern at the chamber door's landing (4415,3900,14233),
//      about 1450 u from the spirit (SEAM: PositionCell; the citadel is not played).
//   1. Both snap within 250 u of the spirit (snapto:). A's ending plays: C3 50 and
//      A1_SleepersAwake 50 (the movie is waited for, then Escape if the page still shows it,
//      s492's way). B, beside A, gets neither stage.
//   2. A takes the ring (takeref:, the hand's activation; OT3-165): A holds one. B's takeref: of the
//      same ring finds it disabled or takes nothing: B holds none.
//   3. B, who has been in the cavern, goes out, gets C3 20 (SEAM) and signs in again before coming back
//      (finding 1410: the server had her shown by then, and AzuraEnd only begins on a hidden spirit): B's own ending writes B's C3 50 and
//      A1_SleepersAwake 50, and B takes the ring for B; A still holds exactly one.
//   4. THE SERVER'S RECORDS and FRESH LOGINS: both at C3 50 and A1_SleepersAwake 50 with one ring
//      each.
// A product answer that is wrong but lets the run go on is a FINDING; the run fails at the end
// with all of them.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the activator's script runs for each player against
// that player's journal (script classes off: the client's copy); "Dagoth Ur, Facility Cavern" is
// held by the managed peer and dagoth_ur_1 (Fight 40, not killed here) stays peaceful; PlayBink
// either ends by itself or gives way to Escape; takeref: on a disabled ref takes nothing.
// RETAIL DATA + managed peer + TEST_HOOKS (mwscript:, quest:, snapto:, takeref:). Unrun at commit
// time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { STEP, countOf, countUntil, hasExpr, relogFresh } from './_journey.mjs';
import { stageExpr, stageOf } from './_dialogue.mjs';
import { MARK } from './_contract.mjs';
import { escapeWindows } from './_dayone.mjs';
import { goTo, room, seam, stageByHook, storedOf, storedStage } from './_mq.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;

const C3 = 'c3_destroydagoth', AWAKE = 'a1_sleepersawake';
const RING = 'ring of azura';
const START = room("Seyda Neen, Arrille's Tradehouse", { x: -512, y: -512, z: 384 }); // the start cell; B comes back to it, upstairs (its path grid)
const FACILITY = room('Dagoth Ur, Facility Cavern', { x: 4415, y: 3900, z: 14233 }); // the chamber door's landing
const SPIRIT = { x: 4037, y: 5302, z: 14208 };
const MARKS = [1180, 1181];
/** No INFO is clicked: the ending is a script's. Pinned instead (server/test/mqplans.test.ts):
 *  AzuraEnd's writes and gates, and where the spirit and the ring stand. */
export const INFO = {};
export const AZURA = { script: 'azuraend', activator: 'azura spirit', cell: FACILITY.cell, spirit: SPIRIT, ring: RING };

/** Within 250 u of the spirit (each player on its own side), then the ending, Escape if needed. */
async function approach(ctx, c, side) {
  const spot = { x: Math.round(SPIRIT.x + 170 * Math.cos(side)), y: Math.round(SPIRIT.y - 120), z: SPIRIT.z + 10 };
  seam(ctx, c, `snapped within 250 u of the spirit at (${spot.x},${spot.y},${spot.z}) (the walk across the cavern is not played)`);
  await c.cmd(`snapto:${spot.x},${spot.y},${spot.z}`);
  await ctx.sleep(1_000);
}
async function ending(ctx, c, what) {
  let done = await c.waitFor(stageExpr(C3, 50), 45_000, `${c.name}: ${what}`).then(() => true, () => false);
  if (!done) {
    ctx.log(`  (${c.name}: no ${C3} 50 after 45 s, uiMode "${await c.eval('String(window.omw.state.uiMode||"")')}": Escape for mw_end.bik)`);
    await escapeWindows(ctx, c);
    done = await c.waitFor(stageExpr(C3, 50), STEP, `${c.name}: ${what}`).then(() => true, () => false);
  }
  return done;
}
async function takeRing(ctx, c, idArg = RING) {
  await c.eval("window.omw.state.takeRef = ''; 1");
  await c.cmd(`takeref:${idArg}`);
  await c.waitFor('(window.omw.state.takeRef||"") !== ""', STEP, `${c.name} looked for ${RING} (takeref:)`);
  return JSON.parse(await c.eval('window.omw.state.takeRef'));
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('2,8')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const found = new Set();
  const finding = (what) => { found.add(what); ctx.log(`FINDING: ${what}`); };
  const boot = { ...BOOT, startCell: START.cell };
  let a = await ctx.launchClient('az-a', '', boot);
  let b = await ctx.launchClient('az-b', '', boot);

  // --- 0. marks, A's C3 20, into the Facility Cavern.
  for (const [c, mark] of [[a, MARKS[0]], [b, MARKS[1]]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.cmd(`gvar:${MARK}:${mark}`);
    await c.waitFor(hasExpr('globalVars', MARK, mark), STEP, `${c.name}: marker global set`);
  }
  await stageByHook(ctx, a, C3, 20, "the Heart and EndGame: s446/s963 play them");
  for (const [c, i] of [[a, 0], [b, 1]]) await goTo(ctx, c, FACILITY, 'the citadel and the Heart are not played', { i });

  // --- 1. A's ending; B beside A.
  await approach(ctx, a, 0);
  await approach(ctx, b, Math.PI);
  assert.ok(await ending(ctx, a, `Azura's ending did not write ${C3} 50`), `A: no ${C3} 50 within 75 s of standing by the spirit (reads ${await stageOf(a, C3)})`);
  await a.waitFor(stageExpr(AWAKE, 50), STEP, `A: AzuraEnd did not write ${AWAKE} 50`).catch((e) => finding(e.message.split('\n')[0]));
  await ctx.sleep(8_000);
  for (const q of [C3, AWAKE]) assert.equal((await stageOf(b, q)) ?? null, null, `A's ending wrote B's ${q}`);
  ctx.log("ok 1: Azura's ending played for A (C3 50, A1_SleepersAwake 50); B, beside A, has neither");

  // --- 2. the ring.
  const pickA = await takeRing(ctx, a);
  assert.ok(pickA.id && !pickA.none, `no ${RING} for A to take after the ending: ${JSON.stringify(pickA)}`);
  assert.equal(await countUntil(ctx, a, RING, (n) => n >= 1, STEP), 1, `A does not hold exactly one ${RING}`);
  const pickB = await takeRing(ctx, b, `#${pickA.id}`);
  await ctx.sleep(8_000);
  if (await countOf(b, RING)) finding(`B took ${RING} before B's own ending (takeref ${JSON.stringify(pickB)}): the ring's Enable was not A's alone`);
  ctx.log(`ok 2: A holds the ring; B's reach for it (${JSON.stringify(pickB)}) took nothing`);

  // --- 3. B's own ending.
  await goTo(ctx, b, START, 'the way out of the citadel is not played');
  await stageByHook(ctx, b, C3, 20, "B's Heart and EndGame are not played");
  await ctx.sleep(3_000); // the server has the stage, and what it shows for it
  b = await relogFresh(ctx, b, 'az-b', boot);
  assert.equal(await stageOf(b, C3), 20, `B came back without ${C3} 20`);
  await goTo(ctx, b, FACILITY, 'the way back is not played', { i: 1 });
  await approach(ctx, b, Math.PI);
  const bDone = await ending(ctx, b, `Azura's ending did not write ${C3} 50 for B`);
  if (!bDone) finding(`B's own ending never wrote ${C3} 50 (reads ${await stageOf(b, C3)}): a page that starts after stage 20 finds Azura shown and never begins it (finding 1410), or A's ending used up the spirit`);
  else {
    await b.waitFor(stageExpr(AWAKE, 50), STEP, `B: AzuraEnd did not write ${AWAKE} 50`).catch((e) => finding(e.message.split('\n')[0]));
    const pickB2 = await takeRing(ctx, b, `#${pickA.id}`);
    if (pickB2.id !== pickA.id) finding(`the ring A took is gone from B's world (${JSON.stringify(pickB2)}): one quest item for two characters`);
    const nb = await countUntil(ctx, b, RING, (n) => n >= 1, STEP);
    if (nb !== 1) finding(`B holds ${nb} ${RING} after B's own ending, not one`);
  }
  await ctx.sleep(3_000);
  assert.equal(await countOf(a, RING), 1, `A holds ${await countOf(a, RING)} ${RING} after B's take, not one`);
  ctx.log("ok 3: B's own ending and ring; A still holds exactly one ring");

  // --- 4. records and fresh logins.
  const want = { a: [50, 50], b: [(await stageOf(b, C3)) ?? null, (await stageOf(b, AWAKE)) ?? null] };
  for (const [who, mark] of [['a', MARKS[0]], ['b', MARKS[1]]]) {
    const d = await storedOf(ctx, mark);
    assert.equal(storedStage(d, C3) ?? null, want[who][0], `${who.toUpperCase()}'s stored ${C3}`);
    assert.equal(storedStage(d, AWAKE) ?? null, want[who][1], `${who.toUpperCase()}'s stored ${AWAKE}`);
  }
  a = await relogFresh(ctx, a, 'az-a', boot);
  b = await relogFresh(ctx, b, 'az-b', boot);
  assert.equal(await stageOf(a, C3), 50, `A came back without ${C3} 50`);
  assert.equal(await countUntil(ctx, a, RING, (n) => n >= 1, STEP), 1, `A came back without the ${RING}`);
  assert.equal((await stageOf(b, C3)) ?? null, want.b[0], `B came back with another ${C3} than its own`);
  ctx.log('ok 4: the records and the relogs keep each ending');

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  assert.equal(found.size, 0, `FINDINGS (${found.size}):\n - ${[...found].join('\n - ')}`);
  ctx.log("PASS: Azura's ending played for each character on their own C3 20: the stages, the movie and the ring were each one's own");
}
