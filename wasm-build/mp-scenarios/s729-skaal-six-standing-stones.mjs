// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s729: THE RITUAL OF THE GIFTS, ALL SIX STANDING STONES, PER CHARACTER. Ticket OT3-646 (Bloodmoon
// beat "the Skaal tests and the standing stones"; s721 plays the Test of Loyalty's talks and the
// Water Stone alone, and named the other five stones as a gap). Bloodmoon.esm, read for this file:
// the six stones are activators whose local scripts (stoneWaterScript, stoneEarthScript,
// stoneTreesScript, stoneBeastsScript, stoneSunScript, stoneWindScript; script-classes.json: run
// "client", the story global `stones`) all have the same shape:
//   - nothing below BM_Stones 30;
//   - the first OnActivate with the stone's own quest below 10 and the LOCAL doOnce 0: a
//     button-less MessageBox (a fading notification in OpenMW), doOnce 1, Journal <quest> 10;
//   - a later OnActivate with the quest at its errand's end (Water 70 + the Waters of Life, Earth
//     50, Trees 40, Beasts 50, Sun 40, Wind 50) AND doOnce 1: doOnce 2, Journal <quest> 100,
//     Journal BM_Stones 60/62/64/66/68/70, `stones` + 1, <parts>->Enable (the glow);
//   - every frame: `stones == 6` -> Journal BM_Stones 80 and `stones` -1 (the ritual complete).
// Two shared-world traps, both on objects every character uses: doOnce is a LOCAL of a shared
// ref (one character's first activation must not use it up for another, and it must come back
// for its owner after a relog, or the stone can never be completed: vanilla keeps it in the
// save), and `stones` is a global that six refs count on (one character's stones must not count
// for another).
//
// What it proves (A and B start in the Greathall, both at BM_Stones 50: SEAM, s721 plays it):
//   1. At the Beast Stone (-20,24) A's first activation writes BM_Beasts 10 and the server files
//      A's doOnce 1 for that stone on A's record (players.db memberVars); B, beside A, gets no
//      journal and no filed doOnce from it. B then activates the same stone: B's own BM_Beasts 10
//      (A did not spend the stone's doOnce for B). B goes back into the Greathall.
//   2. A tours the other five stones: each first activation writes that quest's 10 and files A's
//      doOnce. A goes back into the Greathall and RELOGS: a fresh tab, nothing of the old engine.
//   3. A goes to each stone again: A's engine reads doOnce 1 on it (lscript:, replayed by the
//      server), and with the errand's end (SEAM) the activation completes it: 100, BM_Stones the
//      stone's gift, `stones` 1..5; at the sixth BM_Stones 80 and `stones` -1. The server holds
//      A's `enabled` fact on all six stones' parts and B holds none; B's journal and `stones`
//      did not move (BM_Stones 50, BM_Beasts 10, stones 0).
//   4. B plays the same ritual to the same end: the five first activations, the six completions,
//      BM_Stones 80; A's journal is unchanged by it.
//   5. The stored records agree (both 80, all six quests 100, stones -1); B relogs and keeps them.
// THE HOOKS, plainly: quest: for BM_Stones 50 and each ritual's errand (the Swimmer, the Cave of
// the Hidden Music, the seeds, the Good Beast, the Halls of Penumbra, Glenschul's Tomb: SEAMS, one
// logged line each), give: for the Waters of Life (SEAM), mwscript: Position / PositionCell between
// the hall and the stones (scriptMove), activate: for the hand's Activate on a stone (s211, s721),
// lscript: to read a stone's doOnce on one engine (OT3-619), toughen / sethp: against the wildlife.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - each standing spot (stone + 150 u, z 80 above the highest LAND vertex within 128 u, from
//     Bloodmoon.esm VHGT; the Water Stone's is s721's) is open ground beside its stone;
//   - a stone's doOnce travels as the activation watch's MemberVarUpdate (quests.lua onActivate,
//     the 6 s window; the own-cell watch for client-class scripts) and is filed under the wire
//     key c:<FRMR>:3 (Bloodmoon.esm is content file 3); a key mismatch with a doOnce filed under
//     another ref of the cell is logged as a WARN, a doOnce filed nowhere fails the run;
//   - the wildlife near the six stones does not kill a character toughened two steps and
//     refilled at every stone (any death fails the run by name, from the server's player.death).
// SKIPS without Bloodmoon.esm. RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, ownerToken, srvEvents } from './_phase.mjs';
import { LONG, STEP, barsOf, give, pick, relogFresh, toughen } from './_journey.mjs';
import { stageOf } from './_dialogue.mjs';
import { localsOf } from './_mwread.mjs';
import {
  factSet, globalsOf, goInto, goOut, noLuaErrors, pairIn, refsOf, seam, seamStage, skipWithoutBloodmoon,
  stageIs, storedOf, storedStage, storedUntil, tablesEnv,
} from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 55 * 60_000;
const HALL = 'Skaal Village, The Greathall', HALL_VIA = 'furn_chieftains_chair';
const IN_HALL = { x: -27, y: -20, z: -230 }; // beside Tharsten (s721)
const STONES = 'bm_stones', COUNTER = 'stones';
const MARKS = [729, 730];
// In completion order: BM_Stones rises 60 -> 70 (a lower Journal index is never written).
const SIX = [
  { name: 'Water', stone: 'act_bm_stone_water_01', cell: '-26,23', key: 'c:10899:3', at: { x: -207890, y: 192528, z: 1900 }, quest: 'bm_water', ready: 70, gift: 60, parts: 'act_bm_water_parts', item: 'bm_waterlife_unique1', errand: 'the Swimmer and the underwater cave' },
  { name: 'Earth', stone: 'act_bm_stone_earth_01', cell: '-26,20', key: 'c:10916:3', at: { x: -207513, y: 166932, z: 1600 }, quest: 'bm_earth', ready: 50, gift: 62, parts: 'act_bm_earth_parts', errand: 'the Song of the Earth in the Cave of the Hidden Music' },
  { name: 'Tree', stone: 'act_bm_stone_tree_01', cell: '-22,21', key: 'c:10512:3', at: { x: -178232, y: 173915, z: 1440 }, quest: 'bm_trees', ready: 40, gift: 64, parts: 'act_bm_tree_parts', errand: 'the stolen seeds and the planting' },
  { name: 'Beast', stone: 'act_bm_stone_beast_01', cell: '-20,24', key: 'c:10509:3', at: { x: -159254, y: 200821, z: 1500 }, quest: 'bm_beasts', ready: 50, gift: 66, parts: 'act_bm_beast_parts', errand: 'the Good Beast' },
  { name: 'Sun', stone: 'act_bm_stone_sun_01', cell: '-20,19', key: 'c:10510:3', at: { x: -161600, y: 159524, z: 1830 }, quest: 'bm_sun', ready: 40, gift: 68, parts: 'act_bm_sun_parts', errand: 'the Halls of Penumbra' },
  { name: 'Wind', stone: 'act_bm_stone_wind_01', cell: '-22,25', key: 'c:10511:3', at: { x: -178242, y: 205390, z: 340 }, quest: 'bm_wind', ready: 50, gift: 70, parts: 'act_bm_wind_parts', errand: "Glenschul's Tomb and the Greedy Man's bag" },
];
const BEAST = SIX.find((s) => s.name === 'Beast');
const BESIDE_BEAST = { x: -159254, y: 200621, z: 1480 }; // B, 200 u from A at the Beast Stone
const TOUR = ['Beast', 'Wind', 'Water', 'Earth', 'Tree', 'Sun'].map((n) => SIX.find((s) => s.name === n));

const where = new Map(); // client -> the record a scriptMove runs on where it stands (a ref of its cell)
const maxHp = new Map();

function noDeath(ctx, c, when) {
  const d = srvEvents(ctx, 'player.death').filter((e) => e.name === c.name);
  if (d.length) assert.fail(`${c.name} died ${when} (${d.length}x, last ${JSON.stringify(d.slice(-1)[0])}): the wildlife by the stones, not the ritual`);
}
/** To a stone's standing spot (Player->Position from wherever the client stands), refilled. */
async function toStone(ctx, c, s, at = s.at) {
  await goOut(ctx, c, where.get(c), at, s.cell);
  where.set(c, s.stone);
  if (maxHp.get(c)) await c.cmd(`sethp:${maxHp.get(c)}`);
  noDeath(ctx, c, `on the way to the ${s.name} Stone`);
}
async function toHall(ctx, c, side = 0) {
  await goInto(ctx, c, where.get(c), HALL, { ...IN_HALL, x: IN_HALL.x + side * 60 });
  where.set(c, HALL_VIA);
}
/** The doOnce the server filed on this character for stone `s` (players.db memberVars). */
function filedDoOnce(d, s) {
  const refs = Object.entries(d?.memberVars ?? {}).find(([k]) => k.toLowerCase() === s.cell)?.[1] ?? {};
  const own = refs[s.key];
  if (own) return { v: pick(own, 'doonce'), key: s.key };
  const other = Object.entries(refs).find(([, vars]) => pick(vars, 'doonce') !== undefined);
  return other ? { v: pick(other[1], 'doonce'), key: other[0], refs } : { v: undefined, refs };
}
async function waitFiled(ctx, c, mark, s, want) {
  const d = await storedUntil(ctx, mark, (doc) => filedDoOnce(doc, s).v === want, 30_000);
  const f = filedDoOnce(d, s);
  assert.equal(f.v, want, `${c.name}: the server's record holds doOnce ${f.v} for the ${s.name} Stone, not ${want} (memberVars of ${s.cell}: ${JSON.stringify(f.refs ?? {}).slice(0, 400)})`);
  if (f.key !== s.key) ctx.log(`WARN: ${c.name}'s ${s.name} Stone doOnce is filed under ${f.key}, not ${s.key}`);
}

/** The first activation: the stone's errand opens (10) and the stone's doOnce is the activator's. */
async function first(ctx, c, mark, s) {
  await c.cmd(`activate:${s.stone}`);
  await stageIs(c, s.quest, 10, `the first activation of the ${s.name} Stone (console: ${c.logMatches(/mpTestActivate/).slice(-2).join(' | ')})`, 30_000);
  await waitFiled(ctx, c, mark, s, 1);
  noDeath(ctx, c, `at the ${s.name} Stone`);
}
/** The second activation, the errand done (SEAM): 100, the gift, the counter. */
async function complete(ctx, c, s, n) {
  // The stone remembers c's first visit on c's own engine (after a relog: the server's replay).
  let l = null;
  for (const until = Date.now() + 30_000; Date.now() < until; await ctx.sleep(2_000)) {
    l = await localsOf(c, s.stone);
    if (l.vars?.doonce === 1) break;
  }
  assert.equal(l?.vars?.doonce, 1, `GAME BUG: ${c.name}'s engine reads doOnce ${l?.vars?.doonce} on the ${s.name} Stone, not the 1 of ${c.name}'s first activation (lscript: ${JSON.stringify(l)}): the stone cannot be completed`);
  await seamStage(ctx, c, s.quest, s.ready, `${s.errand} not played`);
  if (s.item) { seam(ctx, c, `${s.item} given with give: (the errand's prize)`); await give(ctx, c, s.item, 1); }
  await ctx.sleep(2_000); // the stone's play flag went back to 0: the next OnActivate is a new one
  await c.cmd(`activate:${s.stone}`);
  await stageIs(c, s.quest, 100, `the ${s.name} Stone with its errand done`, LONG);
  if (n < 6) {
    await stageIs(c, STONES, s.gift, `the gift of the ${s.name} Stone`);
    await c.waitFor(`(function(){var g=JSON.parse(window.omw.state.globalVars||"{}");for(var k in g)if(k.toLowerCase()==="${COUNTER}")return Number(g[k])===${n};return false;})()`,
      STEP, `${c.name}: ${COUNTER} = ${n} after the ${s.name} Stone (globals: ${JSON.stringify(await globalsOf(c, [COUNTER]))})`);
  } else {
    await stageIs(c, STONES, 80, 'the ritual complete: the sixth stone sets stones 6 and every stone script writes 80', LONG);
    await c.waitFor(`(function(){var g=JSON.parse(window.omw.state.globalVars||"{}");for(var k in g)if(k.toLowerCase()==="${COUNTER}")return Number(g[k])===-1;return false;})()`,
      STEP, `${c.name}: ${COUNTER} = -1 after the ritual (globals: ${JSON.stringify(await globalsOf(c, [COUNTER]))})`);
  }
  noDeath(ctx, c, `at the ${s.name} Stone`);
}
async function journalOf(c) {
  const out = { [STONES]: await stageOf(c, STONES) };
  for (const s of SIX) out[s.quest] = await stageOf(c, s.quest);
  return out;
}

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!ctx.startSimPeer(BEAST.cell)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let [a, b] = await pairIn(ctx, HALL, 'st', MARKS);
  const token = await ownerToken(ctx);
  for (const c of [a, b]) {
    where.set(c, HALL_VIA);
    assert.equal(await stageOf(c, STONES), undefined, `${c.name} already has ${STONES}`);
    await seamStage(ctx, c, STONES, 50, "Tharsten's and Korst's talks, the skull and the books (s721 plays them)");
  }
  const [hpA, hpB] = await Promise.all([toughen(ctx, a, 2), toughen(ctx, b, 2)]);
  maxHp.set(a, hpA); maxHp.set(b, hpB);

  // --- 1. the Beast Stone, both there.
  await toStone(ctx, a, BEAST);
  await toStone(ctx, b, BEAST, BESIDE_BEAST);
  const gB0 = await globalsOf(b, [COUNTER]);
  await first(ctx, a, MARKS[0], BEAST);
  await ctx.sleep(4_000);
  assert.equal(await stageOf(b, BEAST.quest), undefined, `A's activation of the Beast Stone wrote B's ${BEAST.quest}`);
  assert.equal(filedDoOnce(await storedOf(ctx, MARKS[1]), BEAST).v, undefined, "A's first activation of the Beast Stone was filed on B's record");
  await first(ctx, b, MARKS[1], BEAST);
  ctx.log("ok: the Beast Stone's first activation is each character's own (journal and filed doOnce)");
  await toHall(ctx, b, 1);

  // --- 2. A's tour of the other five, then a relog.
  for (const s of TOUR.slice(1)) {
    await toStone(ctx, a, s);
    await first(ctx, a, MARKS[0], s);
  }
  assert.deepEqual(await globalsOf(b, [COUNTER]), gB0, `A's tour moved B's ${COUNTER}`);
  await toHall(ctx, a, 0);
  for (const s of SIX) assert.equal(await stageOf(a, s.quest), 10, `A's ${s.quest} before the relog`);
  a = await relogFresh(ctx, a, 'st-a', { ...BOOT, startCell: HALL });
  where.set(a, HALL_VIA);
  await stageIs(a, STONES, 50, 'after the relog');
  ctx.log('ok: A opened all six rituals and relogged');

  // --- 3. A completes all six.
  for (const [i, s] of SIX.entries()) {
    await toStone(ctx, a, s);
    await complete(ctx, a, s, i + 1);
    ctx.log(`  A: the ${s.name} Stone complete (${s.quest} 100, ${STONES} ${i < 5 ? s.gift : 80})`);
  }
  for (const s of SIX) {
    const keys = refsOf(s.cell, s.parts);
    if (!keys.length) { ctx.log(`WARN: phase-refs.json lists no ${s.parts} ref in ${s.cell}: its enabled-fact check is skipped`); continue; }
    let ea = new Set();
    for (const until = Date.now() + 60_000; Date.now() < until; await ctx.sleep(2_000)) {
      ea = await factSet(ctx, token, 'st-a', s.cell, 'enabled');
      if (keys.every((k) => ea.has(k))) break;
    }
    assert.ok(keys.every((k) => ea.has(k)), `A holds no enabled fact on the ${s.name} Stone's parts ${JSON.stringify(keys)} (A's enabled in ${s.cell}: ${JSON.stringify([...ea].slice(0, 8))})`);
    const eb = await factSet(ctx, token, 'st-b', s.cell, 'enabled');
    assert.ok(!keys.some((k) => eb.has(k)), `the ${s.name} Stone's parts were enabled for B too`);
  }
  const jB = await journalOf(b);
  assert.deepEqual(jB, { [STONES]: 50, ...Object.fromEntries(SIX.map((s) => [s.quest, s === BEAST ? 10 : undefined])) }, `A's ritual moved B's journal: ${JSON.stringify(jB)}`);
  assert.deepEqual(await globalsOf(b, [COUNTER]), gB0, `A's six stones counted on B's ${COUNTER}`);
  ctx.log("PASS step 3: A's ritual of the gifts is complete (80, stones -1, the six glows A's facts) and B's is where B left it");

  // --- 4. B's turn.
  const jA = await journalOf(a);
  for (const s of TOUR.slice(1)) { // B's Beast Stone was opened in step 1
    await toStone(ctx, b, s);
    await first(ctx, b, MARKS[1], s);
  }
  for (const [i, s] of SIX.entries()) {
    if (where.get(b) !== s.stone) await toStone(ctx, b, s);
    await complete(ctx, b, s, i + 1);
    ctx.log(`  B: the ${s.name} Stone complete`);
  }
  assert.deepEqual(await journalOf(a), jA, "B's ritual moved A's journal");

  // --- 5. the records and B's relog.
  await ctx.sleep(6_000);
  for (const [mark, who] of [[MARKS[0], 'A'], [MARKS[1], 'B']]) {
    const d = await storedOf(ctx, mark);
    assert.equal(storedStage(d, STONES), 80, `${who}'s stored ${STONES}`);
    for (const s of SIX) assert.equal(storedStage(d, s.quest), 100, `${who}'s stored ${s.quest}`);
    assert.equal(pick(d.globals ?? {}, COUNTER), -1, `${who}'s stored ${COUNTER}`);
  }
  await toHall(ctx, b, 1);
  b = await relogFresh(ctx, b, 'st-b', { ...BOOT, startCell: HALL });
  await stageIs(b, STONES, 80, 'after the relog');
  for (const s of SIX) await stageIs(b, s.quest, 100, 'after the relog');
  noDeath(ctx, a, 'during the run'); noDeath(ctx, b, 'during the run');
  const bars = [await barsOf(a), await barsOf(b)];
  ctx.log(`  bars at the end: A ${JSON.stringify(bars[0])}, B ${JSON.stringify(bars[1])}`);
  noLuaErrors(a, b);
  ctx.log("PASS: the six standing stones were each character's own: the first activation's doOnce survived a relog on the server, the counter and BM_Stones 80 were the completer's, and B completed the same ritual after A");
}
