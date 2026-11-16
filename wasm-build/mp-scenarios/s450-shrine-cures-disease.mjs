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
//      Activate on the nearest ref, the engine's own activation) and answers the two message
//      boxes from the keyboard: Enter (Yes), then Tab + Enter (Cure Disease).
//   2. The disease is gone from the server's record of the character (players.db spells) and
//      from the engine, the donation of 25 is taken (40 -> 15) and the server logged no
//      state.cure_refused for them: the activation was the cause the cure check looks for.
//   3. A second visit to the altar with no disease takes nothing ("You are not afflicted...").
// THE HOOKS, plainly: learnspell: (to catch the disease) and give: (the gold) and activate: (the
// click on the altar; the message boxes are MyGUI, not DOM, so Enter is the only way to answer).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - THE KEYBOARD, as the engine reads it (mwgui/messagebox.cpp getDefaultKeyFocus,
//     keyboardnavigation.cpp): an interactive box gets a default key focus only on a button
//     captioned OK or Yes. The first box ("Yes" "No") has it, so Enter answers Yes. The second
//     ("Cure Disease" "Cure Blight" ...) has NONE, so Enter alone does nothing -- the first run
//     sat on that box with the gold untouched (uiMode MessageBox). Tab with no focus selects the
//     modal's first button (Cure Disease; the message text is NeedKey=false), then Enter clicks
//     it. A try that went wrong (Tab on the first box moves Yes -> No, which only closes it) is
//     retried with a fresh activation.
//   - door:enter from the fort door's outside spot leads into Fort Pelagiad (s401's route).
//   - the disease declaration and its removal both land in the stored spellbook.
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, SEYDA } from './_phase.mjs';
import { GOLD, STEP, LONG, countOf, countUntil, docByGlobal, give, hasExpr, srvMatching } from './_journey.mjs';
import { heldByPeer, snapTo, throughDoor } from './_dayone.mjs';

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

const TAB = { key: 'Tab', code: 'Tab', keyCode: 9, text: '\t' };
const uiModeOf = async (c) => String(await c.eval('window.omw.state.uiMode||""'));
async function press(c, def) {
  await c.eval(`document.getElementById('canvas').focus(); 1`);
  await c.key(def);
}
/** Activate the altar and ask for "Cure Disease": Enter on the Yes/No box (Yes is its default
 *  key focus), then Tab + Enter on the blessing box (no default focus: Tab selects its first
 *  button). Retries with a fresh activation until done() (or `tries` run out); each try's
 *  window modes are logged so a failure says which box did not take the key. */
async function askCure(ctx, c, done, { tries = 3 } = {}) {
  for (let i = 0; i < tries; i++) {
    const seen = [];
    await c.cmd(`activate:${ALTAR}`);
    for (const until = Date.now() + 10_000; Date.now() < until && (await uiModeOf(c)) !== 'MessageBox';) await ctx.sleep(250);
    seen.push(`activate:${await uiModeOf(c)}`);
    await press(c, ENTER); // box 1: Yes
    await ctx.sleep(1_500);
    seen.push(`yes:${await uiModeOf(c)}`);
    if ((await uiModeOf(c)) === 'MessageBox') {
      await press(c, TAB); // box 2: focus its first button, Cure Disease
      await ctx.sleep(300);
      await press(c, ENTER);
      await ctx.sleep(2_000);
      seen.push(`cure:${await uiModeOf(c)}`);
    }
    // A reply box ("You are not afflicted...", OK = default focus) closes on Enter.
    if ((await uiModeOf(c)) === 'MessageBox') { await press(c, ENTER); await ctx.sleep(1_000); seen.push(`ok:${await uiModeOf(c)}`); }
    ctx.log(`  altar try ${i + 1}: ${seen.join(' ')}`);
    if (await done()) return true;
  }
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
  const paid = () => countOf(c, GOLD).then((n) => n <= gold0 - DONATION);
  assert.ok(await askCure(ctx, c, paid), `the donation was never taken (gold ${gold0} -> ${await countOf(c, GOLD)}): the boxes were not answered or the altar did not run (uiMode ${await uiModeOf(c)})`);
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
  await askCure(ctx, c, async () => false, { tries: 1 });
  assert.notEqual(await uiModeOf(c), 'MessageBox', 'a box of the altar was left open on the healthy visit');
  assert.equal(await countOf(c, GOLD), gold1, 'the altar took a donation from a player with no disease');
  assert.equal(c.luaErrors().length, 0, 'Lua errors:\n' + c.luaErrors().join('\n'));
  ctx.log('PASS: the altar cured the disease for its donation, the server accepted the cure, and a healthy player paid nothing');
}
