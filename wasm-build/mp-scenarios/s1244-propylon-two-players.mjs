// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1244: THE PROPYLON CHAMBERS MOVE THE PLAYER WHO HOLDS THE INDEX, AND ONLY THAT PLAYER (OT3-1030,
// travel: propylons). No scenario had used one. A propylon is an activator with a local script
// (Morrowind.esm Warp_Beran on active_port_beran: `if ( OnActivate == 1 ) if ( Player->GetItemCount,
// "Index_Beran" > 0 ) ... Player->PositionCell, 540, 1024, -608, 270, "Berandas, Propylon Chamber"
// else MessageBox "You do not have the Index for this Propylon."`). Online "Player" must be the one
// who activated it: if the script ran where another player (or the sim peer's own player) is
// "Player", the wrong body would be counted for the index and the wrong body moved.
//
//   1. A and B in Andasreth, Propylon Chamber. A holds index_beran, B holds none.
//   2. B activates the Berandas propylon (activate:, the hand's own activateBy) three times: the
//      script refuses with a plain MessageBox (a transient message, not readable by bot:msgbox), so
//      B stays in Andasreth with no index and no box left open; A is not moved either.
//   3. A activates it: A lands in Berandas, Propylon Chamber within 600 u of (540, 1024); B stays in
//      Andasreth. The index is not used up (A still holds one).
//   4. B is given its own index and activates: B lands in Berandas too; B draws A there.
//   5. A RELOGS: back in Berandas, index still held. A SERVER RESTART (SIGTERM; both rejoin by
//      themselves): both still in Berandas; each stored record holds its index.
//   6. No refusal, rubber-band, kick or implausible line naming either player; no Lua errors.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - a ?start= into the chamber puts both players within reach of the activator (activate: takes
//     the nearest ref of the record in the loaded cells, at any distance);
//   - the chamber holds no actor, so neither the restart nor the relog waits for puppets.
// RETAIL DATA + managed peer + TEST_HOOKS (activate:, give:, gvar:, bot:msgbox). Unrun at commit
// time. Scenario only: no client Lua or engine change, no rebake.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { STEP, cellOf, countOf, dist, give, inCellExpr, poseOf, relogFresh, waitInCell } from './_journey.mjs';
import { bot } from './_dialogue.mjs';
import { invCount, markAs, nameOf, noiseFor, recordUntil, restartAndRejoin } from './_systems.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

export const FROM = 'Andasreth, Propylon Chamber', TO = 'Berandas, Propylon Chamber';
export const PORT = 'active_port_beran', INDEX = 'index_beran';
export const LANDING = { x: 540, y: 1024, z: -608 }; // Warp_Beran's PositionCell
export const NO_INDEX = /do not have the index/i;
export const MA = 1247, MB = 1248;

/** The script box on screen: { msgbox, msgboxText, msgboxButtons } (bot:msgbox, s450). */
const boxOf = (c) => bot(c, 'msgbox', { what: 'the message box on screen' });

/** Activate the propylon and give its script a moment (callers retry: a busy lane may not have
 *  loaded the ref yet). */
async function usePort(ctx, c) {
  await c.cmd(`activate:${PORT}`);
  await ctx.sleep(4_000);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: FROM };
  let a = await ctx.launchClient('pr-a', '', boot);
  const b = await ctx.launchClient('pr-b', '', boot);
  const names = [nameOf(ctx, 'pr-a'), nameOf(ctx, 'pr-b')];

  // --- 1. in the Andasreth chamber; only A holds the index.
  for (const [c, m] of [[a, MA], [b, MB]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await waitInCell(c, FROM, STEP, `${c.name} starts in ${FROM}`);
    await markAs(c, m);
  }
  await give(ctx, a, INDEX, 1);
  assert.equal(await countOf(b, INDEX), 0, 'B starts with the index');
  await a.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, 'the server acknowledged A\'s index');
  const startA = await poseOf(a);

  // --- 2. B, without the index, is refused and stays. Warp_Beran's refusal is a MessageBox with no
  // buttons: the engine shows it as a transient message at the bottom (InterpreterContext::messageBox
  // -> WindowManager::messageBox), never an InteractiveMessageBox, so bot:msgbox cannot read it
  // (OT3-1470, as OT3-1462 for the shrines). The refusal is proven by what it does: B activates three
  // times and stays, holds no index, and no interactive box is left open; step 4 proves the same
  // activate: on B does cross once B holds an index.
  for (let i = 0; i < 3; i++) {
    await usePort(ctx, b);
    assert.ok(await b.eval(inCellExpr(FROM)), `B without the index left ${FROM} on activation ${i + 1} (cell "${await cellOf(b)}")`);
  }
  assert.equal(await countOf(b, INDEX), 0, 'B gained an index by activating the propylon');
  const box = await boxOf(b);
  assert.ok(!box?.msgbox, `B's refusal left an interactive box open: ${JSON.stringify(box?.msgboxText)}`);
  assert.ok(await b.eval(inCellExpr(FROM)), `B without the index left ${FROM} (cell "${await cellOf(b)}")`);
  assert.ok(await a.eval(inCellExpr(FROM)) && dist(await poseOf(a), startA) < 400, `B's activation moved A (cell "${await cellOf(a)}")`);
  ctx.log('ok: B, without the index, was refused and stayed; A did not move');

  // --- 3. A, with the index, goes; B stays.
  for (let i = 0; i < 3 && !(await a.eval(inCellExpr(TO))); i++) await usePort(ctx, a);
  await waitInCell(a, TO, STEP, `A arrives in ${TO}`);
  await ctx.sleep(3_000);
  const landedA = await poseOf(a);
  assert.ok(Math.hypot(landedA.x - LANDING.x, landedA.y - LANDING.y) < 600, `A landed ${Math.round(Math.hypot(landedA.x - LANDING.x, landedA.y - LANDING.y))} u from the propylon's landing`);
  assert.ok(await b.eval(inCellExpr(FROM)), `A's propylon moved B (cell "${await cellOf(b)}")`);
  assert.equal(await countOf(a, INDEX), 1, 'the propylon used up A\'s index');
  ctx.log(`ok: A crossed to ${TO}; B stayed in ${FROM}`);

  // --- 4. B with its own index.
  await give(ctx, b, INDEX, 1);
  for (let i = 0; i < 3 && !(await b.eval(inCellExpr(TO))); i++) await usePort(ctx, b);
  await waitInCell(b, TO, STEP, `B arrives in ${TO}`);
  const idA = String(await a.eval('window.omw.state.playerId'));
  const row = `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(idA)}]||{})`;
  await b.waitFor(`${row}.x !== undefined`, 120_000, `B draws A in ${TO}`);
  assert.ok(await a.eval(inCellExpr(TO)), 'B\'s crossing moved A');

  // --- 5. a relog of A, then a server restart.
  a = await relogFresh(ctx, a, 'pr-a', BOOT);
  await waitInCell(a, TO, STEP, `A comes back in ${TO} after the relog`);
  assert.equal(await countOf(a, INDEX), 1, 'A\'s index after the relog');
  await restartAndRejoin(ctx, [a, b], { puppets: false });
  for (const [c, m, who] of [[a, MA, 'A'], [b, MB, 'B']]) {
    await waitInCell(c, TO, STEP, `${c.name} is still in ${TO} after the restart`);
    assert.equal(await countOf(c, INDEX), 1, `${c.name}'s index after the restart`);
    const d = await recordUntil(ctx, m, (x) => invCount(x, INDEX) === 1);
    assert.equal(invCount(d, INDEX), 1, `${who}'s stored record holds ${invCount(d, INDEX)} ${INDEX}`);
  }
  ctx.log('ok: the crossing and the indices held through a relog and a restart');

  // --- 6. quiet.
  const noise = noiseFor(ctx, names);
  assert.deepEqual(noise.map((e) => e.event), [], `the server objected to a propylon crossing: ${JSON.stringify(noise).slice(0, 800)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: a propylon moved only the player who holds its index, and the crossing held through a relog and a restart');
}
