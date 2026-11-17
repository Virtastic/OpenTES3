// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s620: A SKILL BOOK TEACHES ONCE, EVEN ACROSS A RELOG. Ticket OT3-16 (P5, e93fa24f).
// Vanilla marks a read skill book in NpcStats' used-book set (actionread.cpp) so a second read
// teaches nothing -- but every boot is a fresh game, so before OT3-16 a relog emptied the set and
// the same book raised the skill again, without end. Now identity.lua sends each newly read id as
// PlayerBooksRead (mp.usedIds, its 1 s tick), the server keeps the union in the character doc
// (usedBooks), and the restore flags them again (mp.markUsed) before the player can read.
//
// One character: read BookSkill_Athletics1 (BKDT skill 8 = Athletics, checked against the retail
// Morrowind.esm), +1 Athletics; the server's record lists the book; a FRESH login (the tab closed,
// a new browser); the skill is still +1, and reading the same book again opens it but teaches
// nothing.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - use: (the inventory click, Lua UseItem) on a book runs ActionRead, which raises the skill
//     when the book opens, and the page's Escape closes the Book window.
//   - the bot's Athletics base is below 100 (a fresh character's is).
// RETAIL DATA + a simulating sim peer + an engine baked with TEST_HOOKS=1. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SEYDA } from './_phase.mjs';
import { STEP, give, relogFresh, storedDocs } from './_journey.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
const BOOK = 'bookskill_athletics1';
const SKILL = 'athletics';

async function skillOf(c) {
  await c.eval("if (window.omw.state) window.omw.state.skillOf = null; 'cleared';");
  await c.cmd(`skillof:${SKILL}`);
  await c.waitFor("typeof window.omw.state.skillOf === 'string'", 15_000, `${c.name}: the skill read answered (skillof:${SKILL})`);
  return Number(await c.eval('window.omw.state.skillOf'));
}
const uiMode = async (c) => String(await c.eval("String(window.omw.state.uiMode||'none')"));
/** Read the book the way the inventory click does, and wait for its window. */
async function read(c) {
  await c.cmd(`use:${BOOK}`);
  await c.waitFor("String(window.omw.state.uiMode||'none') === 'Book'", 15_000, `${c.name}: use:${BOOK} opened no Book window (uiMode ${await uiMode(c)})`);
}
async function closeBook(ctx, c) {
  for (let i = 0; i < 3 && (await uiMode(c)) !== 'none'; i++) {
    await c.eval(`document.getElementById('canvas').focus()`);
    await c.key({ key: 'Escape', code: 'Escape', keyCode: 27, text: '' });
    await ctx.sleep(1_000);
  }
  assert.equal(await uiMode(c), 'none', `${c.name}: the Book window would not close`);
}
async function docsWithBook(ctx) {
  try { return (await storedDocs(ctx)).filter((d) => (d.usedBooks ?? []).some((id) => String(id).toLowerCase() === BOOK)); }
  catch { return []; }
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let a = await ctx.launchClient('book-a', '', BOOT);
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A puppets Seyda Neen (the peer holds it)');
  await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A consumed JournalSync');
  assert.equal((await docsWithBook(ctx)).length, 0, `a stored character already lists ${BOOK} before anyone read it`);

  // --- the first read teaches.
  await give(ctx, a, BOOK);
  const skill0 = await skillOf(a);
  assert.ok(skill0 > 0 && skill0 < 100, `A's ${SKILL} base is ${skill0}: the book can only be judged below 100`);
  await read(a);
  let skill1 = await skillOf(a);
  for (const until = Date.now() + 10_000; skill1 === skill0 && Date.now() < until;) { await ctx.sleep(500); skill1 = await skillOf(a); }
  assert.equal(skill1, skill0 + 1, `the first read of ${BOOK} did not raise ${SKILL} by one (${skill0} -> ${skill1})`);
  await closeBook(ctx, a);

  // --- the server holds the read book (PlayerBooksRead on the 1 s tick, then the doc write).
  let held = [];
  for (const until = Date.now() + STEP; held.length === 0 && Date.now() < until;) { await ctx.sleep(2_000); held = await docsWithBook(ctx); }
  assert.equal(held.length, 1, `the server's record never listed ${BOOK} in usedBooks (${held.length} stored characters do): PlayerBooksRead did not land`);
  await ctx.sleep(4_000); // the skill diff and the doc write settle before the tab closes

  // --- the relog: the tab closed, a fresh browser, a fresh engine with an empty used-book set.
  a = await relogFresh(ctx, a, 'book-a', BOOT);
  await a.waitFor('String(window.omw.state.restoreGate||"").startsWith("open:")', STEP, 'the restore gate never opened after the relog');
  const skill2 = await skillOf(a);
  assert.equal(skill2, skill0 + 1, `${SKILL} came back as ${skill2} after the relog, expected ${skill0 + 1}`);

  // --- the second read opens the book and teaches nothing.
  await read(a);
  await ctx.sleep(3_000);
  const skill3 = await skillOf(a);
  await closeBook(ctx, a);
  assert.equal(skill3, skill0 + 1, `reading ${BOOK} again after the relog raised ${SKILL} a second time (${skill2} -> ${skill3}): the used-book set was not restored`);
  assert.deepEqual(a.luaErrors(), [], 'Lua errors on the relogged client');
  ctx.log(`PASS: ${BOOK} raised ${SKILL} ${skill0} -> ${skill0 + 1} once; after a fresh login the second read taught nothing`);
}
