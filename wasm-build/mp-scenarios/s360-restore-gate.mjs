// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s360: A RETURNING CHARACTER'S MWSCRIPT WAITS FOR ITS RESTORE (OT3-278 state F9). The journal,
// the character's globals and its running global scripts reach the client only after
// SessionReady; before the gate, the arrival cell's local scripts ran meanwhile against an empty
// journal and default globals, so with [sharing] scriptClasses OFF a script gated on the journal
// could act again on every login. restoregate.lua now holds MWScript shut from the Welcome until
// the server's RestoreDone and the record pass have both landed.
//
//   1. A reaches ms_nuccius 100 in Seyda Neen; voduniusscript (or the setenabled: hook, as in
//      s206) disables Vodunius Nuccius on A's screen.
//   2. A relogs IN Seyda Neen, next to him. The gate must have closed and then opened because the
//      restore landed (`open:restored`), never on the safety timeout.
//   3. With MWScript back, his script runs against the RESTORED journal: he stays disabled, and
//      A's journal still reads ms_nuccius 100 (nothing in the arrival frames rolled it back).
// RETAIL DATA + a simulating sim peer required (s206's helpers).
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SEYDA, STEP, VODUNIUS, disabledExpr, goneExpr, relog, seydaPair, standingExpr, tinyTables } from './_phase.mjs';

export const serverEnv = () => ({ OMW_PHASE_TABLES: tinyTables({
  'phase-load-order.json': ['Morrowind.esm'],
  'phase-refs.json': { [SEYDA]: { [VODUNIUS.ref]: { id: VODUNIUS.id, ops: ['disable', 'removeitem'], stages: [`${VODUNIUS.quest}:${VODUNIUS.stage}`] } } },
}) });

const stageExpr = (q, n) => `Object.entries(JSON.parse(window.omw.state.journalEngine||"{}")).some(([k,v])=>k.toLowerCase()===${JSON.stringify(q)}&&v>=${JSON.stringify(n)})`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const peer = ctx.startSimPeer(SEYDA);
  if (!peer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let [a] = await seydaPair(ctx, ['rg-a', 'rg-b']);
  const V = VODUNIUS.id;
  await a.waitFor(standingExpr(V), 60_000, `A sees ${V}`);

  // --- 1. past the stage.
  await a.cmd(`quest:${VODUNIUS.quest}:${VODUNIUS.stage}`);
  await a.waitFor(stageExpr(VODUNIUS.quest, VODUNIUS.stage), STEP, `A at ${VODUNIUS.quest} ${VODUNIUS.stage}`);
  try { await a.waitFor(goneExpr(V), 15_000, 'voduniusscript disabled him on A'); }
  catch { await a.cmd(`setenabled:${V}:0`); await a.waitFor(goneExpr(V), STEP, `${V} is gone from A's screen`); }
  await ctx.sleep(3_000); // the journal diff and the fact reach the server

  // --- 2. relog beside him.
  a = await relog(ctx, a, 'rg-a', BOOT);
  await a.waitFor('String(window.omw.state.restoreGate||"").startsWith("open:")', 60_000, 'the restore gate opened');
  const gate = await a.eval('String(window.omw.state.restoreGate||"")');
  assert.equal(gate, 'open:restored', `the restore gate opened on "${gate}", not because the restore set landed`);

  // --- 3. the restored journal is what his script saw.
  await ctx.sleep(5_000);
  assert.equal(await a.eval(stageExpr(VODUNIUS.quest, VODUNIUS.stage)), true, `A's journal lost ${VODUNIUS.quest} ${VODUNIUS.stage} across the relog`);
  assert.equal(await a.eval(disabledExpr(V)), true, `${V} stands again on A's screen after the relog`);
  ctx.log('PASS: MWScript waited for the restore; the journal-gated NPC kept its state for a character past the stage');
}
