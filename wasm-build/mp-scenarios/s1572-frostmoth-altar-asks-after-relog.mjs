// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1572: THE FORT FROSTMOTH ALTAR STILL ASKS AFTER A SLOW ANSWER AND A RELOG (OT3-1645, findings
// 171/172/173). The maintainer on live: "the shrine in Fort Frostmoth won't allow me to interact
// with it anymore". shrineImperial sets QuestionState 10 when it asks "donate?" and 0 on the
// answer; the 6 s activation watch filed the 10 and had expired before the answer, so every cell
// entry replayed 10 onto a fresh engine with no box: GetButtonPressed -1 for ever, the altar dead.
// Steps (one client, retail data):
//   0. a fresh character holds no gold: give:gold_100 (the altar asks only for its 25-gold donation).
//   1. start in "Fort Frostmoth, Imperial Cult Shrine"; activate the altar; the donation box is up.
//   2. wait 10 s on it (past the old 6 s window), then answer No: the box closes.
//   3. relog; activate again: the donation box appears (FAIL before 171/172: nothing happens).
//   4. activate, wait 10 s on the box, close the tab WITHOUT answering (172: nothing filed mid-box;
//      171: a 10 filed by an old client is dropped at replay); relog; activate: the box appears.
// THE HOOKS: activate:<record> (the hand's Activate), bot:msgbox (the box on screen and its
// buttons). Everything the altar does is Bloodmoon.esm's shrineImperial.
// CHECKED IN THE ESM (pass 113): Bloodmoon.esm's "Fort Frostmoth, Imperial Cult Shrine" places refnum
// 12421 as Furn_imp_altar_cure_01 (shrineImperial). menu-locals.json keys it c:12421:2 (the scan's
// file index); the live world rekeys it to c:12421:3 (content_table.phase_rekeyed), the row the live
// DB holds. Same ref. activate: goes by record id, so no index is used here.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: activate: picks the altar in this cell; a startCell boot lands inside the shrine within reach of it. Needs a peer built with the
// phase tables (menu-locals.json) and an engine baked with finding 172's quests.lua.
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, relog } from './_phase.mjs';
import { bot } from './_dialogue.mjs';
import { countOf, countUntil } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
const START = 'Fort Frostmoth, Imperial Cult Shrine';
const ALTAR = 'furn_imp_altar_cure_01';
const ASK = /donation of/i;
const boot = { ...BOOT, startCell: START };

const boxOf = (c) => bot(c, 'msgbox', { what: 'the message box on screen' });
async function waitBox(ctx, c, re, ms = 15_000) {
  let r = null;
  for (const until = Date.now() + ms; Date.now() < until;) {
    r = await boxOf(c);
    if (re ? r.msgbox && re.test(r.msgboxText) : !r.msgbox) return r;
    await ctx.sleep(500);
  }
  ctx.log(`  (waited for ${re ?? 'no box'}; on screen: ${r?.msgbox ? JSON.stringify(r.msgboxText) + ' ' + JSON.stringify(r.msgboxButtons) : 'no box'})`);
  return null;
}
/** shrineImperial asks only a player holding the donation (25 gold for a non-member): with less
 *  it shows "You do not have enough gold to make a donation." and returns (OT3-1645, hotfix 11
 *  proof: the fresh character held 0 gold, so the altar answered that box, not the question).
 *  give:gold_100 tops the pack up; No never spends it. */
async function ensureGold(ctx, c) {
  if (await countOf(c, 'gold_001') >= 25) return;
  ctx.log(`SEAM (${c.name}): 100 gold given with give:gold_100 (shrineImperial asks only a player holding its 25-gold donation)`);
  await c.cmd('give:gold_100');
  assert.ok((await countUntil(ctx, c, 'gold_001', (n) => n >= 25, 20_000)) >= 25, `${c.name}: still under 25 gold after give:gold_100`);
}
/** Activate the altar (up to 3 presses) until the donation box is up; false if it never asks. */
async function asks(ctx, c) {
  await ensureGold(ctx, c);
  for (let i = 0; i < 3; i++) {
    await c.cmd(`activate:${ALTAR}`);
    if (await waitBox(ctx, c, ASK)) return true;
  }
  return false;
}
async function pressButton(c, caption) {
  const r = await boxOf(c);
  const n = r.msgbox ? r.msgboxButtons.findIndex((b) => b.toLowerCase() === caption.toLowerCase()) : -1;
  assert.ok(n >= 0, `no "${caption}" button: on screen ${r.msgbox ? JSON.stringify(r.msgboxText) + ' ' + JSON.stringify(r.msgboxButtons) : 'no box'}`);
  await bot(c, `msgbox:${n}`, { what: `the "${caption}" button` });
}
const settled = (c) => c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, `${c.name}: the character is settled`);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-21,23')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let c = await ctx.launchClient('frost', '', boot);
  await settled(c);
  assert.match(String(await c.eval('window.omw.state.cell||""')), /^fort frostmoth, imperial cult shrine$/i, 'not in the Frostmoth shrine');

  // --- 1-2. a slow answer.
  assert.ok(await asks(ctx, c), 'the altar did not ask on the first visit');
  await ctx.sleep(10_000);
  await pressButton(c, 'No');
  assert.ok(await waitBox(ctx, c, null), 'the box stayed up after No');
  await ctx.sleep(3_000); // the answered state (QuestionState 0) goes out on the next poll
  ctx.log('ok: asked, answered No after 10 s');

  // --- 3. relog: the altar still asks.
  c = await relog(ctx, c, 'frost', boot, { puppets: false });
  await settled(c);
  assert.ok(await asks(ctx, c), 'after a slow answer and a relog the altar no longer asks (finding 171: QuestionState 10 replayed)');
  await pressButton(c, 'No');
  assert.ok(await waitBox(ctx, c, null), 'the box stayed up after No (second visit)');
  ctx.log('ok: the altar asks again after the relog');

  // --- 4. the tab closed with the box still up.
  await ctx.sleep(2_000);
  assert.ok(await asks(ctx, c), 'the altar did not ask on the third visit');
  await ctx.sleep(10_000);
  c = await relog(ctx, c, 'frost', boot, { puppets: false });
  await settled(c);
  assert.ok(await asks(ctx, c), 'after a relog over an unanswered box the altar no longer asks (finding 172: the mid-box 10 was filed)');
  await pressButton(c, 'No');
  assert.equal(c.luaErrors().length, 0, 'Lua errors:\n' + c.luaErrors().join('\n'));
  ctx.log('PASS: the Frostmoth altar asks after a slow answer + relog and after a relog over an open box');
}
