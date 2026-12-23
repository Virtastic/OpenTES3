// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1420: THE PUZZLE CANAL'S DROWNING PUZZLE FOR TWO PLAYERS. Ticket OT3-1052 (hand-written gap 1:
// "the puzzlecanal script on the stairs Disables/Enables the two bridges, the glow and the force
// field (shared world objects) when ONE player drowns there, so one character's solution may open
// or close the way for another"; s1160 seams the room and walks on). The ids, read from
// Morrowind.esm (pinned by server/test/s1420plan.test.ts), cell "Vivec, Puzzle Canal, Center":
//   script puzzlecanal, on the object "puzzle canal stairs" (a local script, state a short):
//     state 0:  "puzzle canal bridge A"/"bridge B"->Disable; state 10.
//     state 10: Player->GetHealth <= 10: FadeOut, state 20.
//     state 20: after a second: Player->ModCurrentHealth 1000, bridges A and B Enable, "puzzle
//               canal glow" and "Puzzle Canal Force Field" Disable, state 100, the stairs Disable
//               themselves.
//   The keeper's quest TT_PuzzleCanal and the shrine are s1160's.
// The script's `Player` is whoever's engine runs it. In the single-player game that is the one
// player. Here two characters stand in the same room, so what the script does must be each
// character's own: A drowning opens the bridges for A and for nobody else (and B, who has not
// drowned, still has the force field and no bridges); then B drowns and gets its own.
// Steps (every read is an MWScript GetDisabled on that character's engine, _mwread.mjs mwRead,
// on the shrine, a static that is never disabled):
//   1. both start in a house and are set down by the shrine, on dry ground: whoever starts in the room is under water, and on
//      60271e3a (2026-12-23) A really drowned there while B's page was loading, and had the way open too soon. Bridge A and B disabled, the glow and the force field enabled.
//   2. A drowns (health set to 5 by sethp:, the "drowning" itself is a SEAM: s149 plays the real
//      breath clock in the sea). A's engine opens the bridges and closes the glow and the force
//      field; A's health is raised again by the script.
//   3. B, who never drowned: still the closed room (FINDING otherwise: A's solution opened the way
//      for B, a shared world object).
//   4. B drowns: B's bridges open; A's stay open (FINDING if B's drowning closed them for A).
//   5. both relog with fresh browsers: each still has the bridges open (the facts are the
//      character's own); the server's facts are logged for each.
//   6. both leave the room, relog and come back in on the new page (finding 886, second half): the
//      stairs' script begins again there, at state 0, before the server has said anything, and hides
//      the bridges; they must stand all the same. Step 5 cannot show it: who logs in inside the room
//      has the script's state back before it runs.
// THE HOOKS: sethp:, mwscript: (_mwread.mjs), TEST_HOOKS; [sharing] scriptClasses with the real
// class table (the harness reads with the class table on, s862/s863).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: sethp:5 lowers the character's health the way a
// drowning would (the script reads Player->GetHealth on the engine); the stairs script runs on
// each player's client (client class) and not on the peer; the script's ModCurrentHealth 1000 is
// not refused by the server's stat checks (the log lines are printed if it is).
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, SCRIPT_CLASSES_RULES, factsOf, ownerToken, scriptClassesEnv, srvEvents, waitClasses } from './_phase.mjs';
import { barsOf } from './_journey.mjs';
import { MARKS, findings, jump, pair, relogBoth, seam, stored } from './_trib.mjs';
import { mwRead, mwReadUntil } from './_mwread.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;
export const serverRules = SCRIPT_CLASSES_RULES + '\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = scriptClassesEnv;
export const CELL = 'Vivec, Puzzle Canal, Center';
export const READER = 'ac_shrine_puzzlecanal'; // a static of the room that is never disabled
export const OBJECTS = { bridgeA: 'puzzle canal bridge A', bridgeB: 'puzzle canal bridge B', glow: 'puzzle canal glow', field: 'Puzzle Canal Force Field' };
export const REFKEYS = ['c:270744:1', 'c:270743:1', 'c:477493:1', 'c:477492:1']; // file 1, as the server counts: bridge A, bridge B, glow, force field
// Where both begin and step 6 waits outside, a static or person there to jump back from, and a place in the room.
export const HOUSE = { cell: "Balmora, Caius Cosades' House", at: { x: 163, y: -228, z: 192 }, rec: 'caius cosades' };
const SHRINE_AT = { x: 5470, y: 7650, z: 848 };

const disabled = (ctx, c, rec) => mwRead(ctx, c, READER, `"${rec}"->GetDisabled`);

/** The room as `c`'s engine draws it: 1 = the object is disabled. */
async function room(ctx, c) {
  return { bridgeA: await disabled(ctx, c, OBJECTS.bridgeA), bridgeB: await disabled(ctx, c, OBJECTS.bridgeB), glow: await disabled(ctx, c, OBJECTS.glow), field: await disabled(ctx, c, OBJECTS.field) };
}
const closed = (r) => r.bridgeA === 1 && r.bridgeB === 1 && r.glow === 0 && r.field === 0;
const open = (r) => r.bridgeA === 0 && r.bridgeB === 0 && r.glow === 1 && r.field === 1;
const show = (r) => `bridgeA ${r.bridgeA}, bridgeB ${r.bridgeB}, glow ${r.glow}, field ${r.field} (1 = disabled)`;

/** The drowning, as the script sees it: health at 5 (<= 10). Then waits for the script's own
 *  answer: the bridges enabled on this engine (its state 20 -> 100 takes a second of game time). */
async function drown(ctx, c, why) {
  seam(ctx, c, `${why}: health set to 5 by sethp: (the breath clock is s149's)`);
  await c.cmd('sethp:5');
  const r = await mwReadUntil(ctx, c, READER, `"${OBJECTS.bridgeA}"->GetDisabled`, (v) => v === 0, 120_000);
  ctx.log(`  ${c.name}: bridge A GetDisabled reads ${r.reads.join(' ')} after the drowning`);
  return r.ok;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('3,-12')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'pcd', HOUSE.cell);
  for (const c of [a, b]) {
    ctx.log(`${c.name}: ${await waitClasses(c)}`);
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, `${c.name}: the character is settled`);
    await jump(ctx, c, HOUSE.rec, CELL, SHRINE_AT, 'the swim through the canal is not played');
  }
  const token = await ownerToken(ctx);

  // --- 1. the room before anyone drowns.
  for (const c of [a, b]) {
    let r = await room(ctx, c);
    for (const until = Date.now() + 60_000; Date.now() < until && !closed(r);) { await ctx.sleep(3_000); r = await room(ctx, c); } // the stairs' state 0 runs on the first frames
    ctx.log(`${c.name}'s room at the start: ${show(r)}`);
    assert.ok(closed(r), `${c.name}: the Puzzle Canal does not start closed (${show(r)}): the stairs' state 0 never disabled the bridges, or a world fact was already there`);
  }

  // --- 2. A drowns.
  const health0 = (await barsOf(b))?.c;
  assert.ok(await drown(ctx, a, 'A drowns in the puzzle room'), `A drowned and A's engine still reads bridge A disabled: the stairs' script never reached state 20 (health ${JSON.stringify(await barsOf(a))})`);
  const ra = await room(ctx, a);
  ctx.log(`A's room after A's drowning: ${show(ra)}`);
  assert.ok(open(ra), `A's drowning did not open A's room: ${show(ra)}`);
  const raised = await a.waitFor('Number(String(window.omw.state.selfStats||"0/0").split("/")[0]) > 10', 60_000, "A's health").then(() => true, () => false);
  if (!raised) f.add(`A's health stayed at ${await a.eval('window.omw.state.selfStats')} after the puzzle: the script's ModCurrentHealth 1000 did not reach A (server stat check?)`);

  // --- 3. B, who never drowned.
  await ctx.sleep(6_000);
  const rb = await room(ctx, b);
  ctx.log(`B's room after A's drowning: ${show(rb)}`);
  if (!closed(rb)) f.add(`A drowned and B, who did not, reads ${show(rb)}: A's solution of the puzzle opened (or changed) the way for B (shared world objects)`);
  const hpB = (await barsOf(b))?.c;
  if (health0 !== undefined && hpB !== undefined && hpB < health0) f.add(`B's health fell from ${health0} to ${hpB} when A drowned`);

  // --- 4. B drowns.
  if (await drown(ctx, b, 'B drowns in the puzzle room')) {
    const rb2 = await room(ctx, b);
    ctx.log(`B's room after B's own drowning: ${show(rb2)}`);
    if (!open(rb2)) f.add(`B drowned and B's room reads ${show(rb2)}, not open`);
  } else f.add("B drowned and B's engine still reads bridge A disabled: the puzzle is solved once for the whole room (the stairs disabled themselves for A?)");
  const ra2 = await room(ctx, a);
  if (!open(ra2)) f.add(`B's drowning closed A's room again: ${show(ra2)}`);

  // --- 5. the facts, then fresh logins.
  const [fa, fb] = [await factsOf(ctx, token, `pcd-a-${ctx.runId}`), await factsOf(ctx, token, `pcd-b-${ctx.runId}`)];
  for (const [n, fx] of [['A', fa], ['B', fb]]) ctx.log(`the server's facts for ${n}: ${REFKEYS.map((k) => `${k} ${JSON.stringify(fx).includes(k) ? 'held' : 'none'}`).join(', ')}`);
  ctx.log(`the server's puzzle-related capture lines: ${JSON.stringify(srvEvents(ctx, 'phase.capture').filter((e) => REFKEYS.some((k) => JSON.stringify(e).includes(k))).slice(0, 6))}`);
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'pcd', boot);
  await stored(ctx, MARKS.a); await stored(ctx, MARKS.b); // both records exist under their own marks
  for (const c of [a, b]) {
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, `${c.name}: settled after the relog`);
    const r = await room(ctx, c);
    ctx.log(`${c.name}'s room after the relog: ${show(r)}`);
    if (!open(r)) f.add(`${c.name} solved the puzzle and after a fresh login the room reads ${show(r)}: the solution was not kept`);
  }
  // --- 6. out, a new page, and back in.
  for (const c of [a, b]) await jump(ctx, c, READER, HOUSE.cell, HOUSE.at, 'the way out of the canal is not played');
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'pcd', boot);
  for (const c of [a, b]) {
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, `${c.name}: settled after the second relog`);
    await jump(ctx, c, HOUSE.rec, CELL, SHRINE_AT, 'the way back is not played');
    let r = await room(ctx, c);
    for (const until = Date.now() + 20_000; Date.now() < until && !open(r);) { await ctx.sleep(2_000); r = await room(ctx, c); }
    ctx.log(`${c.name}'s room on coming back on a new page: ${show(r)}`);
    if (!open(r)) f.add(`${c.name} solved the puzzle, logged in elsewhere and came back: the room reads ${show(r)} (finding 886)`);
  }
  ctx.log(`the server kept or restored the way: ${JSON.stringify([...srvEvents(ctx, 'phase.way_kept'), ...srvEvents(ctx, 'phase.way_restored')].slice(0, 6))}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the Puzzle Canal drowning puzzle for two players');
  ctx.log("PASS: each character's drowning opened its own Puzzle Canal; the other's room stayed as it was, and a relog kept both");
}
