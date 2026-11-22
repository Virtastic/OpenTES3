// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s722: THE SKAAL TEST OF WISDOM, PER CHARACTER. Ticket OT3-646 (Bloodmoon beat 2b). Bloodmoon.esm,
// quest BM_Trial: Tharsten's "prove your wisdom" (INFO 4227200423022818518: 10) and "investigate a
// crime" (INFO 903296881154523484: 20); Korst's "engar ice-mane" (INFO 205974650243422228: 40); the
// letter bk_bmtrial_unique in Ice-Mane's hut runs rignoteScript: it DISABLES itself below BM_Trial
// 20 and enables at 20, and its activation writes 50 -- so the evidence exists only in the world of
// a character on the case. Risi's "rigmor halfhand" with the letter (INFO 294588451987332653: 55);
// Rigmor's "investigate a crime" with the letter (INFO 27611331103032161: 60 and AiFollow Player:
// a shared NPC follows one character, OT3-351's class); Tharsten's "investigate a crime" (INFO
// 180135733115265070: 70), "verdict is yours" (INFO 1787327048204436044: 80 and a choice), choice 1
// = exile (INFO 843615193150388469: 100 and the helmet "bm wolf helmet_heartfang").
//
// What it proves:
//   1. A (BM_CariusGone 100 and BM_Stones 100: SEAMS for s720/s721) opens the case by real clicks
//      (10, 20) and asks Korst (40).
//   2. In Ice-Mane's hut, with B beside A and not on the case: A's activate: on the letter opens it
//      (BM_Trial 50) and A takes it (bot:take); B's activate: finds no enabled letter (B's engine
//      hid it: "mpTestActivate: no ref"), and B's pack has none.
//   3. A shows the letter to Risi (55) and to Rigmor (60), hears the verdict (70, 80) and chooses
//      exile (100): A gets the helmet; B's journal, pack and the BM globals do not move.
//   4. The stored records agree; A relogs with 100 and the helmet.
//   5. B plays the same case to the same verdict and reward, with its own letter.
// THE HOOKS, plainly: quest: for the earlier tests (logged SEAM lines), mwscript: PositionCell between
// the huts (scriptMove), activate: + bot:take (s211, s590) for the letter, topic: when a topic is not
// offered (converse).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - Tharsten's greeting at BM_Stones 100 / BM_Trial 0 keeps the window open (INFO 986332360286620934);
//   - the letter's script Activate opens it in the Book or Scroll window, so bot:take takes it;
//   - Rigmor's follow of A does not keep B from talking to him in B's turn (A chose exile: his
//     result sets AiWander 0 for A).
// SKIPS without Bloodmoon.esm. RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT } from './_phase.mjs';
import { LONG, countOf, relogFresh } from './_journey.mjs';
import { bot, stageOf } from './_dialogue.mjs';
import { converse } from './_contract.mjs';
import { activateAnswer } from './_hookanswer.mjs';
import {
  globalsOf, goInto, noLuaErrors, pairIn, seamStage, skipWithoutBloodmoon, stageIs, storedOf, storedStage, tablesEnv,
} from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;
const HALL = 'Skaal Village, The Greathall', HUT = "Skaal Village, Shaman's Hut";
const ICEMANE = "Skaal Village, Ice-Mane's Hut", RIGMORS = "Skaal Village, Rigmor's Hut";
const AT = { [HALL]: { x: -27, y: -20, z: -230 }, [HUT]: { x: 0, y: 60, z: -200 }, [ICEMANE]: { x: 200, y: 150, z: -200 }, [RIGMORS]: { x: -76, y: 120, z: -200 } };
const VIA = { [HALL]: 'furn_chieftains_chair', [HUT]: 'furn_com_cauldron_02', [ICEMANE]: 'furn_de_p_bookshelf_01', [RIGMORS]: 'com_chest_11_clothing' };
const THARSTEN = 'tharsten heart-fang', KORST = 'korst wind-eye', RISI = 'risi ice-mane', RIGMOR = 'rigmor halfhand';
const TRIAL = 'bm_trial', NOTE = 'bk_bmtrial_unique', HELM = 'bm wolf helmet_heartfang';
const WATCHED = ['skaalattack', 'pcwerewolf', 'caenlorndead'];
const MARKS = [724, 725];
const cellNow = async (c) => String(await c.eval('window.omw.state.cell||""')).toLowerCase();
async function moveTo(ctx, c, cell, dx = 0) {
  const cur = await cellNow(c);
  const via = Object.entries(VIA).find(([k]) => k.toLowerCase() === cur)?.[1];
  assert.ok(via, `${c.name}: no via ref known for "${cur}"`);
  await goInto(ctx, c, via, cell, { ...AT[cell], x: AT[cell].x + dx });
}

/** The whole case for one character; `dx`/`side` keep the two players apart. */
async function playCase(ctx, c, other, dx, side) {
  await seamStage(ctx, c, 'bm_cariusgone', 100, 'the fort and the Skaal village, s720/s721');
  await seamStage(ctx, c, 'bm_stones', 100, 'the Test of Loyalty, s721');
  await converse(ctx, c, THARSTEN, [
    { topic: 'prove your wisdom', expectInfo: '4227200423022818518' },
    { topic: 'investigate a crime', expectInfo: '903296881154523484' },
  ], { side });
  await stageIs(c, TRIAL, 20, "Tharsten's case");
  await moveTo(ctx, c, HUT, dx);
  await converse(ctx, c, KORST, [{ topic: 'engar ice-mane', expectInfo: '205974650243422228' }], { side });
  await stageIs(c, TRIAL, 40, "Korst's word on Engar");
  await moveTo(ctx, c, ICEMANE, dx);
  if (other) { // the bystander stands in the hut too, before the letter is touched
    if ((await cellNow(other)) !== ICEMANE.toLowerCase()) await moveTo(ctx, other, ICEMANE, -dx || 120);
    // OT3-885: the hook's own answer, not a 3 s sleep (it says the miss only after its 3 s retry).
    const seen = await activateAnswer(ctx, other, NOTE);
    assert.ok(seen.missed,
      `${other.name} (not on the case) found an enabled ${NOTE}: rignoteScript's hide is not per character (console: ${seen.ran})`);
    await bot(other, 'close', { allowFail: true });
    assert.equal(await countOf(other, NOTE), 0, `${other.name} picked up the letter`);
  }
  await c.cmd(`activate:${NOTE}`);
  await stageIs(c, TRIAL, 50, 'the letter in Ice-Mane\'s hut', LONG);
  await c.waitFor('/^(Book|Scroll)$/.test(String(window.omw.state.uiMode||""))', LONG, `${c.name}: the letter did not open (uiMode ${await c.eval('String(window.omw.state.uiMode||"")')})`);
  await bot(c, 'take', { what: 'take the letter' });
  assert.equal(await countOf(c, NOTE), 1, `${c.name}: the letter is not in the pack after Take`);
  await converse(ctx, c, RISI, [{ topic: 'rigmor halfhand', expectInfo: '294588451987332653' }], { side });
  await stageIs(c, TRIAL, 55, "Risi's confession");
  await moveTo(ctx, c, RIGMORS, dx);
  await converse(ctx, c, RIGMOR, [{ topic: 'investigate a crime', expectInfo: '27611331103032161' }], { side });
  await stageIs(c, TRIAL, 60, "Rigmor's admission");
  await moveTo(ctx, c, HALL, dx);
  const helms = await countOf(c, HELM);
  await converse(ctx, c, THARSTEN, [
    { topic: 'investigate a crime', expectInfo: '180135733115265070' },
    { topic: 'verdict is yours', expectInfo: '1787327048204436044' },
    { choice: 1, expectInfo: '843615193150388469' },
  ], { side });
  await stageIs(c, TRIAL, 100, 'the verdict of exile');
  assert.equal(await countOf(c, HELM), helms + 1, `${c.name}: Tharsten's helmet did not arrive`);
}

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!ctx.startSimPeer('-20,25')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let [a, b] = await pairIn(ctx, HALL, 'tw', MARKS);
  for (const c of [a, b]) assert.equal(await stageOf(c, TRIAL), undefined, `${c.name} already has ${TRIAL}`);
  const gB0 = await globalsOf(b, WATCHED);

  // --- 1-3. A's case, B in the hut with the letter.
  await playCase(ctx, a, b, 0, 0);
  await ctx.sleep(5_000);
  assert.equal(await stageOf(b, TRIAL), undefined, `A's case wrote B's ${TRIAL}`);
  for (const it of [NOTE, HELM]) assert.equal(await countOf(b, it), 0, `B received A's ${it}`);
  assert.deepEqual(await globalsOf(b, WATCHED), gB0, "A's verdict moved B's story globals");
  ctx.log('ok: A solved the case and chose exile (BM_Trial 100, the helmet); B saw no letter and holds nothing');

  // --- 4. records and a relog.
  await ctx.sleep(5_000);
  assert.equal(storedStage(await storedOf(ctx, MARKS[0]), TRIAL), 100, "A's stored BM_Trial is not 100");
  assert.equal(storedStage(await storedOf(ctx, MARKS[1]), TRIAL), undefined, "B's stored record holds A's case");
  a = await relogFresh(ctx, a, 'tw-a', { ...BOOT, startCell: HALL });
  await stageIs(a, TRIAL, 100, 'after the relog');
  assert.equal(await countOf(a, HELM), 1, 'A lost the helmet across the relog');

  // --- 5. B's case.
  if ((await cellNow(b)) !== HALL.toLowerCase()) await moveTo(ctx, b, HALL, 120);
  await playCase(ctx, b, null, 120, Math.PI);
  assert.equal(await stageOf(a, TRIAL), 100, "B's case moved A's journal");
  noLuaErrors(a, b);
  ctx.log('PASS: the Test of Wisdom was each character\'s own case, letter and verdict');
}
