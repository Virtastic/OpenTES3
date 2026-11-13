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
//      boxes with Enter (Yes, then the first button).
//   2. The disease is gone from the server's record of the character (players.db spells) and
//      from the engine, the donation of 25 is taken (40 -> 15) and the server logged no
//      state.cure_refused for them: the activation was the cause the cure check looks for.
//   3. A second visit to the altar with no disease takes nothing ("You are not afflicted...").
// THE HOOKS, plainly: learnspell: (to catch the disease) and give: (the gold) and activate: (the
// click on the altar; the message boxes are MyGUI, not DOM, so Enter is the only way to answer).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the default key focus of the interactive box is its first button (Yes, then Cure Disease);
//     the presses are repeated every 2.5 s until the gold moves, extra Enters are harmless
//     (no box is open once the script ends).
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

async function answerBoxes(ctx, c, done) {
  for (let i = 0; i < 8; i++) {
    await c.eval(`document.getElementById('canvas').focus(); 1`);
    await c.key(ENTER);
    await ctx.sleep(2_500);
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
  await c.cmd(`activate:${ALTAR}`);
  const paid = () => countOf(c, GOLD).then((n) => n <= gold0 - DONATION);
  assert.ok(await answerBoxes(ctx, c, paid), `the donation was never taken (gold ${gold0} -> ${await countOf(c, GOLD)}): the boxes were not answered or the altar did not run (uiMode ${await c.eval('window.omw.state.uiMode||"?"')})`);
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
  await c.cmd(`activate:${ALTAR}`);
  await answerBoxes(ctx, c, async () => false).catch(() => false);
  assert.equal(await countOf(c, GOLD), gold1, 'the altar took a donation from a player with no disease');
  assert.equal(c.luaErrors().length, 0, 'Lua errors:\n' + c.luaErrors().join('\n'));
  ctx.log('PASS: the altar cured the disease for its donation, the server accepted the cure, and a healthy player paid nothing');
}
