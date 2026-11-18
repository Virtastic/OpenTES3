// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s933 (OT3-765): A TALKING CREATURE IS A CONVERSATION. Vivec (vivec_god) is a CREA record with
// Greeting infos written for him; the dialogue lock's activation handler used to be NPC-only, so
// a talk to him took no lock: the server never parked him, never knew who talked to him, and his
// conversation's results had no talker behind them. quests.lua now locks a creature exactly when
// a Greeting names it (onCreatureActivate) and releases on the window's close like an NPC.
//   1. A and B, both in the Palace of Vivec, talk to Vivec (dlg:, the click's activation path):
//      each gets a Dialogue window AND a granted lock on vivec_god (omw.state.dialogueLock), and
//      the server parked him (quests.dialogue_hold hold=true) -- two talkers at once (OT3-155).
//   2. Both close the window: each lock reads released (windowclosed), the server lets him go
//      (quests.dialogue_hold hold=false) after the last talker.
// RETAIL DATA + the managed sim peer (s660's boot).
import assert from 'node:assert/strict';
import { closeAll } from './_dialogue.mjs';
import { BOOT, RETAIL, STEP, srvEvents, standingExpr, waitSrv } from './_phase.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 12 * 60_000;
const CELL = 'Vivec, Palace of Vivec';
const NPC = 'vivec_god';

const lockOf = async (c) => { const raw = await c.eval('window.omw.state.dialogueLock||""'); return raw ? JSON.parse(raw) : null; };
const grantedOn = `(function(){var l=JSON.parse(window.omw.state.dialogueLock||"{}");return l.granted===true&&String(l.ref).toLowerCase()===${JSON.stringify(NPC)};})()`;
const holdsOf = (ctx, hold) => srvEvents(ctx, 'quests.dialogue_hold').filter((e) => e.hold === hold);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('3,-12')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: CELL };
  const a = await ctx.launchClient('ct-a', '', boot);
  const b = await ctx.launchClient('ct-b', '', boot);
  for (const c of [a, b]) {
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppets the Palace of Vivec`);
    await c.waitFor(standingExpr(NPC), 120_000, `${c.name} sees Vivec standing`);
  }

  // --- 1. both talk to him: windows, grants, a park.
  const holdsBefore = holdsOf(ctx, true).length;
  for (const c of [a, b]) {
    await c.cmd(`dlg:${NPC}`);
    await c.waitFor(grantedOn, STEP, `${c.name} holds the dialogue lock on Vivec (a creature)`)
      .catch(async (e) => { throw new Error(`${e.message}\n  ${c.name}'s dialogueLock ${JSON.stringify(await lockOf(c))}; uiMode ${await c.eval('String(window.omw.state.uiMode||"")')}`); });
    await c.waitFor('String(window.omw.state.uiMode||"") === "Dialogue"', STEP, `${c.name}'s Dialogue window opened on Vivec`);
  }
  await waitSrv(ctx, 'quests.dialogue_hold', (ev) => ev.filter((e) => e.hold === true).length > holdsBefore, STEP, 'the server parked Vivec for the conversation');
  ctx.log(`parks: ${JSON.stringify(holdsOf(ctx, true).slice(holdsBefore))}`);

  // --- 2. both close: released, the park ends.
  const releasesBefore = holdsOf(ctx, false).length;
  for (const c of [a, b]) {
    await closeAll(c);
    await c.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === false', STEP, `${c.name}'s lock on Vivec is released when the window closes`);
    const l = await lockOf(c);
    assert.equal(l.why, 'windowclosed', `${c.name} released for "${l.why}", not the window's close`);
  }
  await waitSrv(ctx, 'quests.dialogue_hold', (ev) => ev.filter((e) => e.hold === false).length > releasesBefore, STEP, 'the server let Vivec go after the last talker');
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: two players talked to a creature under the dialogue lock; both released on close');
}
