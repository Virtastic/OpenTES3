// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s860: WITH SCRIPT CLASSES ON, THE HEART OF LORKHAN CAN BE DESTROYED (OT3-339). LorkhanHeart
// (on heart_akulakhan) is CLIENT-class in the scanner's table: with [sharing] scriptClasses on it
// runs on the player's own engine only, where the Heart is a puppet of the peer's creature. Its
// whole mechanism is `Set sunderHit to HitOnMe Sunder` / `Set keeningHit to HitOnMe Keening`, and
// HitOnMe reads the last-hit object that onHit sets where the blow resolves, which is the peer.
// Before 5cca3264 nothing set it on the client: the Heart ignored Sunder and Keening, EndGame
// never started, C3_DestroyDagoth 20 was out of reach. puppet.lua's hit intercept now calls
// mp.notePcHit, which sets OnPCHitMe and the last-hit object on this engine for a client-class
// script (s861 covers the spell half). This is s446's step 1 (one player, real swings of equipped
// Sunder and Keening, Wraithguard worn, the walk back to a door detector) with the switch ON:
//   1. LorkhanHeart runs on A's engine (lscript: scripted, sunderHit 0) before any swing;
//   2. after the Sunder swings A's copy of the script holds sunderHit = 1 (HitOnMe Sunder was
//      true on the client: the relay, since the client-class script runs nowhere else);
//   3. Keening until HeartDestroyed = 1 on A's screen, then C3_DestroyDagoth 20 (EndGame, also
//      client-class, started by the client-class DagothDoorDetector).
// SERVER CONFIG: [sharing] scriptClasses = true with the scanner's real tables (_phase.mjs), and
// [rules] respawnCellKey = "" as s446. RETAIL DATA + the managed sim peer + an engine baked with
// TEST_HOOKS=1 (lscript:, equip:, give:). WRITTEN WITHOUT A RUN: its first sweep is its proof.
// Things only a run can confirm: everything s446 lists (the chamber as a ?start= cell, Dagoth Ur
// not killing a toughened level-1 character), plus that the client-class LorkhanHeart's
// `"dagoth_ur_2"->PositionCell` / StartCombat reach the peer as script orders (if Dagoth Ur never
// comes the fight is easier, not wrong; logged, not asserted).
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, STEP, scriptClassesEnv, waitClasses } from './_phase.mjs';
import { hasExpr, stageOf } from './_journey.mjs';
import { closeWindows } from './_dayone.mjs';
import { probeOf } from './_realfight.mjs';
import { CELL, FLAG, HEART, PREP_CELL, QUEST, destroyHeart, enterChamber, toughened } from './_heart.mjs';
import { localsOf } from './_mwread.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES + '\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  // OT3-620: A prepares in a peaceful interior and walks into the chamber ready (_heart.mjs).
  const a = await ctx.launchClient('sch-a', '', { ...BOOT, startCell: PREP_CELL });
  ctx.log(`A: ${await waitClasses(a)}`);
  await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A: journal synced');
  await closeWindows(ctx, a).catch(() => {});
  await toughened(ctx, a, 'A');
  await enterChamber(ctx, a, 'A');
  const row = await probeOf(a, HEART);
  assert.ok(row && row.puppet === true, `the Heart is not a puppet on A's screen (${JSON.stringify(row)}): the peer does not hold the chamber, so this run would not test the relay`);
  await closeWindows(ctx, a).catch(() => {});

  // --- 1. the client runs LorkhanHeart, untouched.
  const l0 = await localsOf(a, HEART);
  ctx.log(`LorkhanHeart on A before any swing: ${JSON.stringify(l0)}`);
  assert.ok(l0.present && l0.scripted, `A's engine holds no LorkhanHeart on the Heart (${JSON.stringify(l0)})`);
  assert.equal(l0.vars?.sunderhit ?? 0, 0, 'sunderHit is already 1 before any swing');
  assert.notEqual(await a.eval(hasExpr('globalVars', FLAG, 1)), true, `${FLAG} is 1 before any swing`);

  // --- 2 + 3. the swings, with the Sunder read between the weapons.
  let sunderSeen = null;
  await destroyHeart(ctx, a, 'A', 0, {
    afterWeapon: async (weapon, r) => {
      if (weapon !== 'sunder') return;
      const l = await localsOf(a, HEART);
      sunderSeen = l.vars?.sunderhit;
      ctx.log(`LorkhanHeart on A after Sunder (${JSON.stringify(r)}): ${JSON.stringify(l.vars)}`);
      assert.equal(sunderSeen, 1, `A's LorkhanHeart never saw HitOnMe Sunder after ${JSON.stringify(r)} (sunderHit ${sunderSeen}): the client-class script did not get the player's blow (mp.notePcHit)`);
    },
  });
  assert.equal(sunderSeen, 1, 'the Sunder read never ran');
  assert.equal(await stageOf(a, QUEST), 20, `A's ${QUEST} is not 20 after the Heart`);
  const dagoth = await probeOf(a, 'dagoth_ur_2');
  ctx.log(`dagoth_ur_2 on A at the end: ${JSON.stringify(dagoth)}`);
  const errs = a.luaErrors();
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: with script classes on, the client-class LorkhanHeart saw Sunder and Keening; the Heart fell and C3_DestroyDagoth reached 20');
}
