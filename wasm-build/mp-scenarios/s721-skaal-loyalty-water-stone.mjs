// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s721: THE SKAAL TEST OF LOYALTY AND THE WATER STONE, PER CHARACTER. Ticket OT3-646 (Bloodmoon
// beat 2a). Bloodmoon.esm: Tharsten Heart-Fang hears about the fort ("attack on the imperial fort",
// INFO 18291215111498823645: BM_CariusGone 100), takes the Skaal skull ("your business here", INFO
// 2053125750103547972: BM_Stones 10, the skull leaves the pack), "much to atone for" (INFO
// 4615203871510729869: 20) and "restore the power of the skaal" (INFO 39331493327414043: 30); Korst
// Wind-Eye answers the same topic (INFO 100445432127576055: 40) and "ritual of the gifts" (INFO
// 393426861271606581: 50, bk_bm_aevar + bk_bm_stonemap). The six Standing Stones are activators
// whose local script (stoneWaterScript on act_bm_stone_water_01, -26,23) reads the player's
// BM_Stones: the first activation shows a button-less MessageBox (in OpenMW a fading notification,
// not a dialog: interpretercontext.cpp messageBox with no buttons) and writes BM_Water 10; with BM_Water 70 and
// the Waters of Life in the pack, the next one writes BM_Water 100 and BM_Stones 60, takes
// bm_waterlife_unique1 and enables Act_BM_Water_parts (which BMStartUpScript disabled). The
// stone's doOnce is a LOCAL of a shared ref: if one character's activation reached another's copy,
// the second player could never start the ritual.
//
// What it proves:
//   1. A (BM_CariusGone 30 and the skull: SEAMS for s720) plays Tharsten's and Korst's topics by
//      real clicks: 100, then BM_Stones 10, 20, 30, 40, 50 with the skull taken and both books given.
//   2. At the Water Stone A's first activation writes BM_Water 10 (its message is a notification,
//      nothing to press); B, beside A without the quest, activates the same stone: B's BM_Water
//      stays unset (the activation did not run against A's journal) and no modal box is open.
//   3. A, at BM_Water 70 with the Waters of Life (SEAMS: the Swimmer and the underwater cave are not
//      played), activates again: BM_Water 100, BM_Stones 60, the Waters gone; the server holds A's
//      `enabled` fact on the stone's glowing parts and B holds none; B's journal and globals did not
//      move (the `stones` counter included).
//   4. The stored records agree; A relogs and keeps the stages.
//   5. B plays the whole beat to the same result (its own BM_Water 10: the stone's doOnce was not A's).
// THE HOOKS, plainly: quest:/give: for the seams above, mwscript: PositionCell/Position between the
// Greathall, the Shaman's Hut and the stone (scriptMove), activate: for the hand's Activate on the
// stone (s211), bot:msgbox (s450) to check no modal box is left open, topic: when a topic is not offered (converse).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - Tharsten's greeting at BM_CariusGone 30 leaves the conversation open (INFO 24638205231777111247);
//   - Player->Position -207890 192528 1900 0 lands beside the Water Stone in -26,23;
//   - activate: reaches the stone without a reach check (nearestContentRef). (The first run,
//     d28601ee, showed its box is a button-less notification: bot:msgbox never sees it.)
//   - Act_BM_Water_parts has a phase-relevant ref in -26,23 (phase-refs.json), else step 3's fact
//     check is logged and skipped.
// SKIPS without Bloodmoon.esm. RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, ownerToken } from './_phase.mjs';
import { LONG, countOf, give, relogFresh } from './_journey.mjs';
import { stageOf } from './_dialogue.mjs';
import { converse } from './_contract.mjs';
import {
  boxOf, factSet, globalsOf, goInto, goOut, noLuaErrors, pairIn, refsOf, seam, seamStage, skipWithoutBloodmoon,
  stageIs, storedOf, storedStage, tablesEnv,
} from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;
const HALL = 'Skaal Village, The Greathall', HUT = "Skaal Village, Shaman's Hut", STONE_CELL = '-26,23';
const THARSTEN = 'tharsten heart-fang', KORST = 'korst wind-eye';
const THARSTEN_AT = { x: -27, y: -20, z: -230 }, KORST_AT = { x: 0, y: 60, z: -200 };
const HALL_VIA = 'furn_chieftains_chair', HUT_VIA = 'furn_com_cauldron_02', STONE = 'act_bm_stone_water_01';
const BY_STONE = { x: -207890, y: 192528, z: 1900 };
const GONE = 'bm_cariusgone', STONES = 'bm_stones', WATER = 'bm_water';
const SKULL = 'misc_skull_skaal', WATERS = 'bm_waterlife_unique1', BOOKS = ['bk_bm_aevar', 'bk_bm_stonemap'];
const WATCHED = ['stones', 'skaalattack', 'pcwerewolf'];
const MARKS = [722, 723];

/** Tharsten and Korst: BM_CariusGone 30 -> 100, BM_Stones 0 -> 50. Ends in the Shaman's Hut. */
async function loyalty(ctx, c, side) {
  await seamStage(ctx, c, GONE, 30, 'the road to the Skaal village (s720 plays the fort)');
  seam(ctx, c, `${SKULL} given with give: (Saenus's gift, s720)`);
  await give(ctx, c, SKULL, 1);
  await converse(ctx, c, THARSTEN, [
    { topic: 'attack on the imperial fort', expectInfo: '18291215111498823645' },
    { topic: 'your business here', expectInfo: '2053125750103547972' },
    { topic: 'much to atone for', expectInfo: '4615203871510729869' },
    { topic: 'restore the power of the skaal', expectInfo: '39331493327414043' },
  ], { side });
  await stageIs(c, GONE, 100, 'Tharsten heard about the fort');
  await stageIs(c, STONES, 30, "Tharsten's three topics");
  assert.equal(await countOf(c, SKULL), 0, `${c.name}: Tharsten did not take the skull`);
  await goInto(ctx, c, HALL_VIA, HUT, { ...KORST_AT, x: KORST_AT.x + side * 40 });
  await converse(ctx, c, KORST, [
    { topic: 'restore the power of the skaal', expectInfo: '100445432127576055' },
    { topic: 'ritual of the gifts', expectInfo: '393426861271606581' },
  ], { side });
  await stageIs(c, STONES, 50, "Korst's two topics");
  for (const bk of BOOKS) assert.equal(await countOf(c, bk), 1, `${c.name}: Korst did not hand over ${bk}`);
}
/** At the stone: the first activation (BM_Water 10; its MessageBox has no buttons, a fading
 *  notification the bot cannot see), the seams, the second (100 / 60). */
async function waterStone(ctx, c) {
  await c.cmd(`activate:${STONE}`);
  await stageIs(c, WATER, 10, `the first activation of the Water Stone (console: ${c.logMatches(/mpTestActivate/).slice(-2).join(' | ')})`, 30_000);
  assert.ok(!(await boxOf(c)).msgbox, `${c.name}: a modal box is left open after the stone's notification`);
  await seamStage(ctx, c, WATER, 70, 'the Swimmer and the underwater cave are not played');
  seam(ctx, c, `${WATERS} given with give: (fetched from Stahlman's Gorge)`);
  await give(ctx, c, WATERS, 1);
  await ctx.sleep(2_000); // the stone's play flag went back to 0; the next OnActivate is a new one
  await c.cmd(`activate:${STONE}`);
  await stageIs(c, WATER, 100, 'the second activation with the Waters of Life', LONG);
  await stageIs(c, STONES, 60, 'the Gift of Water');
  assert.equal(await countOf(c, WATERS), 0, `${c.name}: the stone did not take the Waters of Life`);
}

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!ctx.startSimPeer(STONE_CELL)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let [a, b] = await pairIn(ctx, HALL, 'sk', MARKS);
  const token = await ownerToken(ctx);
  const parts = refsOf(STONE_CELL, 'act_bm_water_parts');
  for (const c of [a, b]) assert.equal(await stageOf(c, STONES), undefined, `${c.name} already has ${STONES}`);

  // --- 1. the Test of Loyalty's talking, A only.
  await loyalty(ctx, a, 0);
  assert.equal(await stageOf(b, STONES), undefined, `A's talks wrote B's ${STONES}`);
  ctx.log('ok: A passed Tharsten and Korst by real clicks (BM_Stones 50, both books)');

  // --- 2. both at the stone; A starts the ritual, B's activation does nothing.
  await goOut(ctx, a, HUT_VIA, BY_STONE, STONE_CELL);
  await goOut(ctx, b, HALL_VIA, { ...BY_STONE, y: BY_STONE.y - 200 }, STONE_CELL);
  const gB0 = await globalsOf(b, WATCHED);
  await waterStone(ctx, a);
  await b.cmd(`activate:${STONE}`);
  await ctx.sleep(4_000);
  assert.equal(await stageOf(b, WATER), undefined, `B (no quest) activated the stone and B's ${WATER} was written: the activation ran against A's journal`);
  assert.ok(!(await boxOf(b)).msgbox, `B has a modal box open after activating the stone`);

  // --- 3. the glowing parts are A's.
  if (parts.length) {
    let ea = new Set(), eb = new Set();
    for (const until = Date.now() + 60_000; Date.now() < until; await ctx.sleep(2_000)) {
      [ea, eb] = [await factSet(ctx, token, 'sk-a', STONE_CELL, 'enabled'), await factSet(ctx, token, 'sk-b', STONE_CELL, 'enabled')];
      if (parts.every((k) => ea.has(k))) break;
    }
    assert.ok(parts.every((k) => ea.has(k)), `A holds no enabled fact on the Water Stone's parts ${JSON.stringify(parts)} (A's enabled: ${JSON.stringify([...ea].slice(0, 8))})`);
    assert.ok(!parts.some((k) => eb.has(k)), "the Water Stone's parts were enabled for B too");
  } else ctx.log('WARN: phase-refs.json lists no act_bm_water_parts ref in -26,23: the enabled-fact check is skipped');
  assert.deepEqual(await globalsOf(b, WATCHED), gB0, "A's ritual moved B's story globals");

  // --- 4. the records and a relog.
  await ctx.sleep(6_000);
  const [da, db] = [await storedOf(ctx, MARKS[0]), await storedOf(ctx, MARKS[1])];
  assert.deepEqual([storedStage(da, STONES), storedStage(da, WATER)], [60, 100], "A's stored record is not the Gift of Water");
  assert.deepEqual([storedStage(db, STONES), storedStage(db, WATER)], [undefined, undefined], "B's stored record holds A's stones");
  a = await relogFresh(ctx, a, 'sk-a', { ...BOOT, startCell: HALL });
  await stageIs(a, STONES, 60, 'after the relog');

  // --- 5. B's turn.
  await goInto(ctx, b, STONE, HALL, { ...THARSTEN_AT, x: THARSTEN_AT.x + 60 });
  await loyalty(ctx, b, Math.PI);
  await goOut(ctx, b, HUT_VIA, BY_STONE, STONE_CELL);
  await waterStone(ctx, b);
  assert.equal(await stageOf(a, STONES), 60, "B's ritual moved A's journal");
  noLuaErrors(a, b);
  ctx.log('PASS: the Test of Loyalty and the Water Stone were each character\'s own');
}
