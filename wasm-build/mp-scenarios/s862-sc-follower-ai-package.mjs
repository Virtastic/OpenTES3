// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s862: WITH SCRIPT CLASSES ON, A CLIENT'S GetCurrentAIPackage ON A PEER-HELD FOLLOWER ANSWERS
// THE HOLDER'S PACKAGE (OT3-356). Escort and follow scripts are client-class (64 of them poll
// GetCurrentAIPackage; GidarScript, the colony escort, sets Gidarfollow from
// `GetCurrentAiPackage == 3`), and on a client the NPC is a puppet with its AI off: the opcode read
// the puppet's own last-run package (-1), so "wait until arrived/following" never passed. 57cff435
// streams the holder's package type and combat target on the ActorDisposition beat (ap), and
// aiextensions.cpp answers a puppet's GetCurrentAIPackage / GetTarget from it.
// THE TARGET: S'Vandra, "Hlormaren, Dome" (s213's setup). slaveScript (run=client) is the game's
// own bought-slave follower: slaveStatus 2 -> AIFollow Player, through the mvar: hook as the "buy"
// result does it. The read is the opcode itself, on each client's engine: the mwscript: hook runs
// `Set FreedSlavesCounter to GetCurrentAIPackage` with S'Vandra as the implicit ref (_mwread.mjs).
//   1. before: both clients read her package (logged; the holder's wander, not asserted);
//   2. A recruits her (slaveScript's AIFollow -> ScriptOrder -> the peer's follow claim);
//   3. B -- who stacked no AI on its copy and whose puppet runs none -- reads 3 (Follow), and so
//      does A: the holder's package, mirrored.
// SERVER CONFIG: [sharing] scriptClasses = true with the scanner's real tables (_phase.mjs).
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1 (mwscript:, gvar:, mvar:).
// WRITTEN WITHOUT A RUN.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, scriptClassesEnv, srvEvents, waitClasses } from './_phase.mjs';
import { mwRead, mwReadUntil } from './_mwread.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;
const CELL = 'Hlormaren, Dome';
const NPC = "s'vandra";
const FOLLOW = 3; // AiPackageTypeId::Follow (Wander 0, Travel 1, Escort 2, Follow 3)

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: CELL };
  const a = await ctx.launchClient('sap-a', '', boot);
  const b = await ctx.launchClient('sap-b', '', boot);
  for (const c of [a, b]) {
    ctx.log(`${c.name}: ${await waitClasses(c)}`);
    await c.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 300_000, `${c.name}: the dome has a holder`);
    await c.waitFor(`(JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}]||{}).puppet === true`, 120_000, `${c.name} sees ${NPC} as a puppet`);
  }

  // --- 1. before the recruit.
  for (const c of [a, b]) ctx.log(`${c.name}: ${NPC} GetCurrentAIPackage before = ${await mwRead(ctx, c, NPC, 'GetCurrentAIPackage')}`);

  // --- 2. A's script recruits her.
  const idA = Number(await a.eval('window.omw.state.playerId'));
  await a.cmd(`mvar:${NPC}:slavestatus:2`);
  let claim = [];
  for (const until = Date.now() + 60_000; Date.now() < until && !claim.length; await ctx.sleep(1_000)) {
    claim = srvEvents(ctx, 'actor.follow_claim').filter((e) => Number(e.follow) === idA);
  }
  assert.ok(claim.length > 0, `no follow claim for ${NPC} by A on the server (actor.follow_claim): the recruit never reached the holder, so this run says nothing about the mirror`);

  // --- 3. both engines read the holder's Follow.
  for (const c of [b, a]) {
    const r = await mwReadUntil(ctx, c, NPC, 'GetCurrentAIPackage', (v) => v === FOLLOW, 60_000);
    ctx.log(`${c.name}: ${NPC} GetCurrentAIPackage after the recruit: ${r.reads.join(' ')}`);
    assert.ok(r.ok, `${c.name}'s engine reads GetCurrentAIPackage ${r.value} on ${NPC}'s puppet, not ${FOLLOW} (Follow), 60 s after the holder took the follow: the holder's package is not mirrored onto the puppet (OT3-356)`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log("PASS: a client-class follower script's GetCurrentAIPackage reads the holder's Follow on every client");
}
