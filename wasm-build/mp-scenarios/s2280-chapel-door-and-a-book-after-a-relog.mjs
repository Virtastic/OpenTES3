// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2280: THE DOOR TO ALMALEXIA AND A BOOK LEFT LYING STILL ANSWER AFTER A RELOG (OT3-3341, OT3-1063 finding 2280). chapeldoorScript
// and yellowBookScript do their part at the first click, remember it in a local and leave every later click to the engine. After a
// new login the script had asked for the click before that local was back, and then asked no more: the click went nowhere.
//   1. A opens the yearbook in Hlaalu's council manor in Balmora and leaves it lying.
//   2. In the temple's Reception Area the chapel's door refuses A while TR_MazedBand is 0, and lets A in at 90.
//   3. A relogs INSIDE the chapel (a room of the relog itself has its memory before its scripts run: it would prove nothing).
//   4. The same door, then the same book, once more, from the same spots: the chapel, and the open book.
//      The new page opens in no room of its own (startCell ''), as a returning player's does. With the manor as its start room the engine
//      ran the book's script there before the login, a case no real page has: the book was dead on 98b03052f, 2026-12-25, for that reason
//      by reading. A book that stays dead now is the game's fault.
// Two verdict lines, "VERDICT 2280 ... the door ..." and "... the book ...". FAIL only for a click after the relog that reached the thing
// and moved nothing. Whatever comes before the relog, and every fault of the scenario's own standing, is NOT JUDGED.
// THE HOOKS: quest: (TR_MazedBand 90), jump (PositionCell to a clear spot of the room), activate: (the engine's own activation by the player).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: nobody stands on the two spots. RED without 700a4d661 in the checkout (the harness builds the
// tables from it). RETAIL DATA (Tribunal) + managed peer + TEST_HOOKS. Played on 98b03052f: the door green, the book red as said above; the mended relog unrun.
import assert from 'node:assert/strict';
import { BOOT, STEP, SCRIPT_CLASSES_RULES, realTables, relog } from './_phase.mjs';
import { closeWindows, poseOf, uiModeOf } from './_dayone.mjs';
import { stageExpr } from './_dialogue.mjs';
import { activateAnswer } from './_hookanswer.mjs';
import { ANCHOR, jump, skipped, stageByHook } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
/** The placed door and book (Tribunal.esm, Morrowind.esm), and where one stands before each: by the masters' path points, on the floor
 *  (the door's own origin is 355 units up; the book lies on a table). */
export const DOOR = { rec: 'ex_mh_temple_door_01_ch', script: 'chapeldoorscript', cell: 'Mournhold Temple: Reception Area', at: { x: -2, y: 728, z: -413 }, stand: { x: 11, y: 560, z: -758 }, to: 'Mournhold Temple: High Chapel' };
export const BOOK = { rec: 'bk_yellowbook426', script: 'yellowbookscript', cell: 'Balmora, Hlaalu Council Manor', at: { x: 114, y: -236, z: 583 }, stand: { x: 240, y: -240, z: 527 } };
const VIA = { ...ANCHOR, [BOOK.cell.toLowerCase()]: 'in_hlaalu_hallt_end' };
const cellIs = (cell) => `String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(cell.toLowerCase())}`;

export default async function run(ctx) {
  if (!skipped(ctx)) await journey(ctx);
}

/** The run itself, apart from the check for the masters and the peer (s2280plan.test.ts plays it with a stand-in client). */
export async function journey(ctx) {
  const opts = { ...BOOT, startCell: BOOK.cell };
  let a = null, ended = null;
  const door = verdicts(ctx, { 2280: 'the door to the High Chapel opens again after a relog' });
  const book = verdicts(ctx, { 2280: 'the book left lying opens again after a relog' });
  /** Beside the thing, also when A is in its room already. Throws when A does not stand there. */
  const stand = async (o, why) => {
    const here = String(await a.eval('window.omw.state.cell||""')).toLowerCase();
    assert.ok(VIA[here], `no fixed piece known in "${here}" to move from`);
    await jump(ctx, a, VIA[here], o.cell, o.stand, why);
    const p = await poseOf(a), off = p ? Math.hypot(p.x - o.stand.x, p.y - o.stand.y) : Infinity;
    assert.ok(off < 60, `A stands ${Math.round(off)} units from the spot before ${o.rec}`);
    await ctx.sleep(4_000); // the room's record is here, as it is for somebody who walks up to the thing
  };
  /** One click. True: the thing did what it does. Throws when the click never reached the thing, or the client is gone. */
  const click = async (o, done, ms = 20_000) => {
    const got = await activateAnswer(ctx, a, o.rec), p = await poseOf(a);
    assert.ok(!got.missed, `no ${o.rec} near A`);
    ctx.log(`the click on ${o.rec}: A at ${p ? `${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z)}, ${Math.round(Math.hypot(p.x - o.at.x, p.y - o.at.y, p.z - o.at.z))} units from it` : 'no pose'}; the hook: ${String(got.ran).trim()}`);
    const did = await a.waitFor(done, ms, `${o.rec} answered`).then(() => true, () => false);
    if (!did) assert.equal(await a.eval('"here"'), 'here', 'the client is gone');
    return did;
  };
  const reads = async () => {
    const opened = await click(BOOK, 'window.omw.state.uiMode === "Book"');
    const mode = await uiModeOf(a);
    await closeWindows(ctx, a); // closed, not taken
    await ctx.sleep(3_000); // the script's local is filed once a second
    return { ok: opened, saw: `uiMode ${mode}` };
  };
  const enters = async (ms) => {
    const ok = await click(DOOR, cellIs(DOOR.to), ms);
    await ctx.sleep(3_000);
    return { ok, saw: `cell ${await a.eval('window.omw.state.cell||""')}` };
  };
  /** The same try as before the relog. */
  const again = async (v, o, what, act) => {
    let got;
    try { await stand(o, `${what} again`); got = await act(); } catch (e) { v.skip(2280, `${what}: ${String(e?.message ?? e).split('\n')[0]}`); return; }
    if (got.ok) v.ok(2280, what); else v.fail(2280, `${what} does not answer after a relog (${got.saw})`);
  };

  try {
    a = await ctx.launchClient('cd-a', '', opts);
    await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A: journal synced');
    await a.waitFor(cellIs(BOOK.cell), 180_000, `A starts in "${BOOK.cell}"`);
    await stand(BOOK, 'the book');
    let got = await reads();
    assert.ok(got.ok, `the book does not open the FIRST time (${got.saw})`);
    await stand(DOOR, 'the temple');
    got = await enters(6_000);
    assert.ok(!got.ok, 'the chapel is open to somebody who was never called');
    await closeWindows(ctx, a);
    await stageByHook(ctx, a, 'tr_mazedband', 90, 'Gavas Drin sends A to the goddess');
    got = await enters();
    assert.ok(got.ok, `the door does not open the FIRST time (${got.saw})`);

    a = await relog(ctx, a, 'cd-a', { ...opts, startCell: '' }, { puppets: false });
    await a.waitFor(cellIs(DOOR.to), 180_000, 'A wakes in the High Chapel');
    await a.waitFor(stageExpr('tr_mazedband', 90), STEP, 'A\'s journal is back');
    await a.waitFor('String(window.omw.state.restoreHold||"") !== "1"', 20_000, 'the hold on the logged-out spot is over'); // a jump inside it is undone
  } catch (e) { ended = e; }
  if (!ended) {
    await again(door, DOOR, 'the door', enters);
    await again(book, BOOK, 'the book', reads);
  }
  const bad = [];
  for (const [what, v] of [['the door', door], ['the book', book]]) {
    await v.play(async () => { if (ended) throw new Error(`${what}: before the relog was over: ${String(ended?.message ?? ended).split('\n')[0]}`); }).catch((e) => bad.push(e.message));
  }
  const lua = a ? a.luaErrors() : [];
  if (lua.length) bad.push('Lua errors:\n' + lua.join('\n'));
  if (bad.length) throw new Error(bad.join('\n'));
}
