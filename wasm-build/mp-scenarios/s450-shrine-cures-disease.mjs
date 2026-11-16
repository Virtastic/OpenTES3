// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s450: A SHRINE CURES A DISEASE, FOR A DONATION. Ticket OT3-439 ("shrine cure"); OT3-322
// (curecheck: a cure needs a cause the server saw, "activate" = a shrine or an altar whose script
// casts at the player). In Morrowind.esm the Imperial altar Furn_imp_altar_cure_01 (script
// shrineImperial) asks "Would you like to make a donation of 25 and receive a blessing?" then
// "What blessing do you ask for?" ("Cure Disease" is the first button), casts "Cure Common
// Disease Other" at the player when GetCommonDisease is 1, and takes the donation. The one in
// Fort Pelagiad (cell "Pelagiad, Fort Pelagiad") is the closest to the start.
//
// What it proves:
//   1. A player with a common disease (ataxia, learned into the book: spell type Disease) and
//      40 gold walks into Fort Pelagiad through its real door, activates the altar (the hand's
//      Activate on the nearest ref, the engine's own activation) and answers the script's two
//      message boxes: Yes, then Cure Disease.
//   2. The disease is gone from the server's record of the character (players.db spells) and
//      from the engine, the donation of 25 is taken (40 -> 15) and the server logged no
//      state.cure_refused for them: the activation was the cause the cure check looks for.
//   3. A second visit to the altar with no disease takes nothing ("You are not afflicted...").
//   4. THE KEYBOARD (OT3-626): Enter on the first box answers it (its Yes has the default key
//      focus: mwgui/messagebox.cpp getDefaultKeyFocus), so the script asks its second question.
//      Checked on both visits and asserted LAST, so a keyboard fault cannot hide 1-3.
// THE HOOKS, plainly: learnspell: (to catch the disease) and give: (the gold) and activate: (the
// click on the altar) and bot:msgbox[:<n>] (OT3-626, questbot.lua -> mp.testDialogue "msgbox":
// reads the box's text and buttons, and presses button n through the button's own click handler,
// the one a mouse click fires; the script reads it with GetButtonPressed as in play).
// WHY NOT KEYS ALONE (sweeps 3 and 4 on 34ad269c): the old run pressed Enter, Tab + Enter, Enter
// blind and read only uiMode, which says 'MessageBox' for ANY box: six reads, all 'MessageBox',
// gold untouched, and no way to tell which box was up or whether a key reached it. The box text
// now says it at every step.
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1 (and OT3-626's binding).
// Not run at commit time.
import assert from 'node:assert/strict';
import { RETAIL, SEYDA } from './_phase.mjs';
import { GOLD, STEP, LONG, countOf, countUntil, docByGlobal, give, hasExpr, srvMatching } from './_journey.mjs';
import { heldByPeer, snapTo, throughDoor } from './_dayone.mjs';
import { bot } from './_dialogue.mjs';

export const serverRules = 'respawnCellKey = ""';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const FORT_DOOR_OUTSIDE = { x: 6074, y: -56065, z: 1860 }; // s401: where the fort's door puts you, cell 0,-7
const FORT = /^pelagiad, fort pelagiad$/i;
const ALTAR = 'furn_imp_altar_cure_01', DISEASE = 'ataxia', DONATION = 25;
const MARK = 'FreedSlavesCounter', VALUE = 63;
const ENTER = { key: 'Enter', code: 'Enter', keyCode: 13, text: '\r' };

const ASK = /donation of 25/i, BLESSING = /what blessing/i, NOT_AFFLICTED = /not afflicted with a common disease/i;
const uiModeOf = async (c) => String(await c.eval('window.omw.state.uiMode||""'));
/** The script message box on screen: { msgbox, msgboxText, msgboxButtons } (bot:msgbox). */
const boxOf = (c) => bot(c, 'msgbox', { what: 'the message box on screen' });
/** Wait for a box whose text matches `re` (null: for no box at all); its report, or null. */
async function waitBox(ctx, c, re, ms = 20_000) {
  let r = null;
  for (const until = Date.now() + ms; Date.now() < until;) {
    r = await boxOf(c);
    if (re ? r.msgbox && re.test(r.msgboxText) : !r.msgbox) return r;
    await ctx.sleep(500);
  }
  ctx.log(`  (waited for ${re ?? 'no box'}; on screen: ${r?.msgbox ? JSON.stringify(r.msgboxText) + ' ' + JSON.stringify(r.msgboxButtons) : 'no box'})`);
  return null;
}
/** Press the button captioned `caption` of the box on screen (the button's click handler). */
async function pressButton(ctx, c, caption) {
  const r = await boxOf(c);
  const n = r.msgbox ? r.msgboxButtons.findIndex((b) => b.toLowerCase() === caption.toLowerCase()) : -1;
  assert.ok(n >= 0, `no "${caption}" button: on screen ${r.msgbox ? JSON.stringify(r.msgboxText) + ' ' + JSON.stringify(r.msgboxButtons) : 'no box'}`);
  await bot(c, `msgbox:${n}`, { what: `the "${caption}" button` });
}
/** Activate the altar until its first box ("...a donation of 25...") is up. */
async function openAltar(ctx, c) {
  const stale = await boxOf(c);
  assert.ok(!stale.msgbox, `a box is already up before the altar: ${JSON.stringify(stale.msgboxText)}`);
  for (let i = 0; i < 3; i++) {
    await c.cmd(`activate:${ALTAR}`);
    if (await waitBox(ctx, c, ASK, 15_000)) return;
  }
  assert.fail(`the altar never asked for its donation (uiMode ${await uiModeOf(c)})`);
}
/** Box 1: Enter (its Yes has the default key focus) -- the keyboard check; if the key did not
 *  answer it, Yes is pressed by its button so the rest still runs. Returns whether Enter worked. */
async function answerYes(ctx, c) {
  await c.eval(`document.getElementById('canvas').focus(); 1`);
  await c.key(ENTER);
  if (await waitBox(ctx, c, BLESSING, 15_000)) return true;
  const r = await boxOf(c);
  ctx.log(`  KEYBOARD: Enter did not answer the Yes/No box (on screen: ${r.msgbox ? JSON.stringify(r.msgboxText) : 'no box'}, uiMode ${await uiModeOf(c)}); pressing Yes by its button`);
  if (r.msgbox && ASK.test(r.msgboxText)) await pressButton(ctx, c, 'Yes');
  assert.ok(await waitBox(ctx, c, BLESSING), 'the altar did not ask "What blessing do you ask for?" after Yes');
  return false;
}
const spellsOf = async (ctx) => (await docByGlobal(ctx, MARK, VALUE))?.spells?.map((s) => String(s).toLowerCase()) ?? null;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const c = await ctx.launchClient('shrine', '', BOOT);
  await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, 'the character is settled');
  await c.waitFor('window.omw.state.journalSynced === "true"', LONG, 'journal synced');
  const refusedBefore = srvMatching(ctx, /^state\.cure_refused$/).length;

  // --- the character: a marker (to find the stored record), the disease, the donation.
  await c.cmd(`gvar:${MARK}:${VALUE}`);
  await c.waitFor(hasExpr('globalVars', MARK, VALUE), STEP, 'marker global set');
  await give(ctx, c, GOLD, 40);
  await c.cmd(`learnspell:${DISEASE}`);
  let held = null;
  for (const until = Date.now() + 40_000; Date.now() < until && !held?.includes(DISEASE);) { await ctx.sleep(2_000); held = await spellsOf(ctx); }
  assert.ok(held?.includes(DISEASE), `the disease never reached the stored spellbook (spells: ${JSON.stringify(held)})`);
  const gold0 = await countOf(c, GOLD);

  // --- into the fort by its door, to the altar.
  await snapTo(ctx, c, FORT_DOOR_OUTSIDE, { cell: '0,-7', what: 'the door of Fort Pelagiad' });
  await throughDoor(ctx, c, FORT, 'Fort Pelagiad');
  await heldByPeer(c, 'Fort Pelagiad');
  await openAltar(ctx, c);
  const keys1 = await answerYes(ctx, c);
  await pressButton(ctx, c, 'Cure Disease');
  assert.equal(await countUntil(ctx, c, GOLD, (n) => n === gold0 - DONATION, 10_000), gold0 - DONATION, 'the donation is not exactly 25');

  // --- the cure, in the engine and in the record.
  for (const until = Date.now() + 40_000; Date.now() < until && held?.includes(DISEASE);) { await ctx.sleep(2_000); held = await spellsOf(ctx); }
  assert.ok(held && !held.includes(DISEASE), `${DISEASE} is still in the stored spellbook after the altar's cure (spells: ${JSON.stringify(held)})`);
  const refused = srvMatching(ctx, /^state\.cure_refused$/).slice(refusedBefore);
  assert.deepEqual(refused, [], `the server refused the shrine's cure: ${JSON.stringify(refused)}`);
  ctx.log(`ok: ${DISEASE} cured, ${DONATION} gold taken, no refusal`);

  // --- healthy: the altar takes nothing.
  await give(ctx, c, GOLD, 30); // 15 left would be "not enough gold", which proves nothing
  const gold1 = await countOf(c, GOLD);
  await openAltar(ctx, c);
  const keys2 = await answerYes(ctx, c);
  await pressButton(ctx, c, 'Cure Disease');
  assert.ok(await waitBox(ctx, c, NOT_AFFLICTED), 'the healthy visit did not say "You are not afflicted with a common disease."');
  await pressButton(ctx, c, 'OK');
  assert.ok(await waitBox(ctx, c, null), 'a box of the altar was left open on the healthy visit');
  assert.equal(await countOf(c, GOLD), gold1, 'the altar took a donation from a player with no disease');
  assert.ok(keys1 && keys2, `Enter did not answer the altar's Yes/No box (visit 1: ${keys1}, visit 2: ${keys2}): a keyboard player cannot answer a script message box`);
  assert.equal(c.luaErrors().length, 0, 'Lua errors:\n' + c.luaErrors().join('\n'));
  ctx.log('PASS: the altar cured the disease for its donation, the server accepted the cure, a healthy player paid nothing, and Enter answered its Yes/No box');
}
