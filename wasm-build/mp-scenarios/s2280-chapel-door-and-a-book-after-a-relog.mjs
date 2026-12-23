// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2280: THE DOOR TO ALMALEXIA AND A BOOK LEFT LYING STILL ANSWER AFTER A RELOG (OT3-3341, OT3-1063 finding 2280). chapeldoorScript
// and yellowBookScript do their part at the first click, remember it in a local and leave every later click to the engine. After a
// new login the script had asked for the click before that local was back, and then asked no more: the click went nowhere.
//   1. A opens the yearbook in Hlaalu's council manor in Balmora and leaves it lying.
//   2. In the temple's Reception Area the chapel's door refuses A while TR_MazedBand is 0, and lets A in at 90.
//   3. A relogs INSIDE the chapel (a room of the relog itself has its memory before its scripts run: it would prove nothing).
//   4. The same door, then the same book, once more: the chapel, and the open book.
// THE HOOKS: quest: (TR_MazedBand 90), jump (PositionCell between the rooms), activate: (the engine's own activation by the player).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the spots beside the door and the book are clear, somebody stands in the manor to run the
// first PositionCell on. RED on 65b8c54f at step 4. RETAIL DATA (Tribunal) + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, STEP, SCRIPT_CLASSES_RULES, realTables, relog } from './_phase.mjs';
import { closeWindows, uiModeOf } from './_dayone.mjs';
import { activateAnswer } from './_hookanswer.mjs';
import { goTo, room } from './_mq.mjs';
import { jumpFrom, skipped, stageByHook } from './_trib.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
/** The placed door and book (Tribunal.esm, Morrowind.esm), and a spot beside each. */
export const DOOR = { rec: 'ex_mh_temple_door_01_ch', script: 'chapeldoorscript', cell: 'Mournhold Temple: Reception Area', at: { x: -2, y: 728, z: -413 }, to: 'Mournhold Temple: High Chapel' };
export const BOOK = { rec: 'bk_yellowbook426', script: 'yellowbookscript', cell: 'Balmora, Hlaalu Council Manor', at: { x: 114, y: -236, z: 583 } };
const before = (o, dy) => ({ x: o.at.x, y: o.at.y + dy, z: o.at.z + 10 });
const cellIs = (cell) => `String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(cell.toLowerCase())}`;

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const opts = { ...BOOT, startCell: BOOK.cell };
  let a = await ctx.launchClient('cd-a', '', opts);
  await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A: journal synced');
  await a.waitFor(cellIs(BOOK.cell), 180_000, `A starts in "${BOOK.cell}"`);
  /** One click. True: the thing did what it does within 20 s. */
  const click = async (o, done, ms = 20_000) => {
    const got = await activateAnswer(ctx, a, o.rec);
    assert.ok(!got.missed, `A: no ${o.rec} in reach (the scenario stands wrong, this is no verdict)`);
    return a.waitFor(done, ms, `${o.rec} answered`).then(() => true, () => false);
  };
  const reads = async (when) => {
    assert.ok(await click(BOOK, 'window.omw.state.uiMode === "Book"'), `A: ${BOOK.rec} does not open ${when} (uiMode ${await uiModeOf(a)})`);
    await closeWindows(ctx, a); // closed, not taken
    await ctx.sleep(3_000); // the script's local is filed once a second
  };
  const enters = async (when) => {
    await ctx.sleep(4_000); // the room's record is here, as it is for somebody who walks up to the door
    assert.ok(await click(DOOR, cellIs(DOOR.to)), `A: the door to the High Chapel does not open ${when} (cell ${await a.eval('window.omw.state.cell||""')})`);
    await ctx.sleep(3_000);
  };

  await goTo(ctx, a, room(BOOK.cell, before(BOOK, -60)), 'the book');
  await reads('the first time');
  await goTo(ctx, a, room(DOOR.cell, before(DOOR, -90)), 'the temple');
  await ctx.sleep(4_000);
  assert.equal(await click(DOOR, cellIs(DOOR.to), 6_000), false, 'A: the chapel is open to somebody who was never called');
  await closeWindows(ctx, a);
  await stageByHook(ctx, a, 'tr_mazedband', 90, 'Gavas Drin sends A to the goddess');
  await enters('the first time');

  a = await relog(ctx, a, 'cd-a', opts, { puppets: false });
  await a.waitFor(cellIs(DOOR.to), 180_000, 'A wakes in the High Chapel');
  await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A: journal synced again');
  await jumpFrom(ctx, a, DOOR.cell, before(DOOR, -90), 'back out');
  const failed = [];
  await enters('after a relog').catch((e) => failed.push(e.message));
  await jumpFrom(ctx, a, BOOK.cell, before(BOOK, -60), 'the book again');
  await ctx.sleep(4_000);
  await reads('after a relog').catch((e) => failed.push(e.message));
  assert.deepEqual(failed, []);
  assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  ctx.log('PASS: the chapel\'s door and the yearbook answer before and after the relog');
}
