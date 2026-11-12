// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s210: WITH SCRIPT CLASSES ON, TALKING TO AN NPC WHOSE SCRIPT IS WORLD-CLASS STILL OPENS THE
// CONVERSATION ON THE CLICKING CLIENT (OT3-282 classes, OT3-290 world OnActivate routing).
//
// THE SWITCH: this scenario's server runs `[sharing] scriptClasses = true` with the scanner's
// real tables (phase-tables/script-classes.json generated from play/mwdata, _phase.mjs).
// THE TARGET: Fargoth, Seyda Neen (no travel). His local script `localstate` is WORLD-class
// (scanner: run=world, why world-only) and does NOT read OnActivate, so OT3-290 activates him
// locally as in single player -- no ScriptActivate round trip, no dependence on the peer -- and
// the dialogue must open on A's screen only. (General Darius, Gnisis, is the same shape; Fargoth
// is chosen because the peer already holds his cell at start.)
//
//   1. Both clients applied a class table (their "[mp] script classes:" line).
//   2. A activates Fargoth (dlg: = obj:activateBy(player), the hand's own path): A's dialogue lock
//      is granted; B's is untouched.
//   3. B then talks to him too (OT3-155: no lock-out) -- also on B's screen only.
//   4. Nothing was dropped on the way (no quest.dropped ScriptActivate), and the harness's own
//      gate holds: no "[mp] UNCLASSIFIED SCRIPT" line from any engine during the scenario.
import assert from 'node:assert/strict';
import { FARGOTH, RETAIL, SCRIPT_CLASSES_RULES, SEYDA, STEP, scriptClassesEnv, seydaPair, srvEvents, standingExpr, waitClasses } from './_phase.mjs';

export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;
const lockOf = async (c) => String(await c.eval('window.omw.state.dialogueLock||""'));

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const peer = ctx.startSimPeer(SEYDA);
  if (!peer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await seydaPair(ctx, ['sc1-a', 'sc1-b']);
  for (const c of [a, b]) ctx.log(`${c.name}: ${await waitClasses(c)}`);
  for (const c of [a, b]) await c.waitFor(standingExpr(FARGOTH.id), 60_000, `${c.name} sees Fargoth`);

  await a.cmd(`dlg:${FARGOTH.id}`);
  await a.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, 'A is talking to Fargoth (world-class script, no OnActivate: local activation)');
  await a.waitFor('String(window.omw.state.uiMode||"") === "Dialogue"', STEP, "A's dialogue window is open");
  assert.notEqual(String(await b.eval('window.omw.state.uiMode||""')), 'Dialogue', 'a dialogue window opened on B, who clicked nothing');
  assert.equal(await lockOf(b), '', `B's dialogue state moved when A talked to Fargoth: ${await lockOf(b)}`);
  ctx.log('ok: A talks to Fargoth; nothing opened on B');

  await b.cmd(`dlg:${FARGOTH.id}`);
  await b.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, 'B talks to Fargoth too');
  await a.cmd('dlg:release'); await b.cmd('dlg:release');
  const dropped = srvEvents(ctx, 'quest.dropped').filter((e) => e.name === 'ScriptActivate');
  assert.equal(dropped.length, 0, `the server dropped a ScriptActivate: ${JSON.stringify(dropped)}`);
  ctx.log('PASS: with script classes on, a world-class NPC without OnActivate talks to whoever clicks him');
}
