// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s821 (OT3-742): A FINISHED CHARACTER CAN ALWAYS LEAVE THE CENSUS AND EXCISE OFFICE. Every
// session is a fresh engine, so the office's tutorial doors are as a new game leaves them: the
// hall door locked 100 until the door guard (CharGenDoorGuardTalker) sees the papers, and the
// captain's exit to the town (CharGen Exit Door, CharGenDoorExitCaptain) answering "Make sure you
// ask Sellus Gravius about your duties" to anyone without Caius's package. A ?start= character
// is a finished one (chargenstate -1) that carries neither, which is exactly the player who
// walks back in from the dock, or relogs there, after handing the package to Caius.
// Asserted: chargenseal.lua put the office in its finished state (chargenSealed counts the hall
// door's unlock and the guard's done; the guard's script reads done 1 by lscript:), and the exit
// door activated through the engine's own activation (activate:, activateBy -> I.Activation)
// takes the character out to Seyda Neen without the package.
// RETAIL DATA + an engine baked with TEST_HOOKS=1 (activate:, snapto:, lscript:, countof).
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { countOf } from './_dialogue.mjs';

export const bootTimeoutMs = 420_000;
const STEP = 30_000;
const OFFICE = 'Seyda Neen, Census and Excise Office';
const BOOT = { retail: true, joinTimeoutMs: 420_000, startCell: OFFICE };
const EXIT_DOOR = 'chargen exit door'; // "CharGen Exit Door", script CharGenDoorExitCaptain
const EXIT_INSIDE = { x: 1175, y: -611, z: 272 }; // where its exterior twin (chargendoorjournal) puts a player (s590)
const PACKAGE = 'bk_a1_1_caiuspackage';
const inOffice = `String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(OFFICE.toLowerCase())}`;

async function lscript(c, rec) {
  const nonce = randomBytes(4).toString('hex');
  await c.cmd(`lscript:${rec}:${nonce}`);
  await c.waitFor(`(function(){try{return JSON.parse(window.omw.state.localScript||"{}").nonce===${JSON.stringify(nonce)};}catch(e){return false;}})()`, 10_000, `the lscript: hook answered for ${rec}`);
  return JSON.parse(await c.eval('window.omw.state.localScript'));
}

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('bot-a', '', BOOT);
  await a.waitFor('String(window.omw.state.simReady||"") === "1"', 120_000, 'the world peer is up');
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', STEP, 'settled');
  assert.match(String(await a.eval('window.omw.state.cell||""')).toLowerCase(), /census/, 'A must start in the Census office');
  assert.equal(String(await a.eval('window.omw.state.chargenDone||""')), '1', 'a ?start= character is a finished one');

  // The office in its finished state on this engine.
  await a.waitFor('Number(window.omw.state.chargenSealed||0) >= 2', STEP, 'chargenseal finished the office (hall door unlocked, guard done)')
    .catch(async (e) => { throw new Error(`${e.message}: chargenSealed=${await a.eval('window.omw.state.chargenSealed')}`); });
  const guardScript = await lscript(a, 'chargen door guard').catch(() => null);
  ctx.log(`door guard script: ${JSON.stringify(guardScript)}`);
  if (guardScript && guardScript.scripted) assert.equal(guardScript.vars.done, 1, 'the hall guard still asks a finished character for the papers');

  // Out through the captain's exit, without the package.
  assert.equal(await countOf(a, PACKAGE), 0, 'A carries the package: this run proves nothing');
  await a.cmd(`snapto:${EXIT_INSIDE.x},${EXIT_INSIDE.y},${EXIT_INSIDE.z}`);
  await a.waitFor(`(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${EXIT_INSIDE.x}),p.y-(${EXIT_INSIDE.y}))<150;})()`, STEP, 'A stands at the exit door');
  let out = false;
  for (let i = 0; i < 3 && !out; i++) {
    await a.cmd(`activate:${EXIT_DOOR}`);
    out = await a.waitFor(`!(${inOffice})`, 15_000, 'A left the office').then(() => true, () => false);
    if (!out) ctx.log(`  try ${i}: still in the office, uiMode=${await a.eval('window.omw.state.uiMode')}`);
  }
  const cell = String(await a.eval('window.omw.state.cell||""'));
  assert.ok(out, `the exit door kept a finished character without Caius's package in the office (cell "${cell}"); the client log should show "chargenseal: ... let a finished character through"`);
  assert.match(cell, /^-?\d+,-?\d+$/, `A left the office for "${cell}", not Seyda Neen outdoors`);
  assert.deepEqual(a.luaErrors(), [], 'no Lua error along the way');
  ctx.log(`ok: a finished character without the package left the census office for ${cell}`);
}
