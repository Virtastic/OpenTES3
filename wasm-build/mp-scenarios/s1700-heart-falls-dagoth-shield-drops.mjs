// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1700: FINDING 297 (OT3-1063): A DESTROYS THE HEART WITH KEENING; DAGOTH UR LOSES HIS FIRE SHIELD.
// DagothUrCreature2 (on dagoth_ur_2, shared and run by the sim peer) picks his elemental shield
// from "heart_akulakhan".countHits: 0 = dagoth_ur_shield_01 (Fire Shield), 1..3 the next ones, 4
// none. Once HeartDestroyed is 1 the script returns before the shield code, so whatever shield he
// holds then he keeps for the final fight. A's blows count on A's fork of the Heart (LorkhanHeart
// runs on the peer's copy), but the member read went through a plain id search
// (InterpreterContext::getMemberLocals, no phaseView) and the shared Dagoth Ur's causer-less script
// read the untouched original Heart: countHits 0 throughout, Fire Shield 50 kept after the Heart fell.
// Fix (engine): member reads resolve through phaseView, and a shared actor's causer-less read
// follows the avatar it fights.
//   1. A toughens, enters Akulakhan's Chamber, destroys the Heart (Sunder, then Keening) and stays.
//   2. Dagoth Ur, as A sees him (actorProbe row of dagoth_ur_2, effects relayed from the peer), has
//      no Fire Shield within 20 s.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the peer's ability effects on dagoth_ur_2 reach A's puppet of him (actorProbe fshield, a new
//     test-hook field); if the field stays absent (undefined) the scenario says so instead of passing.
//   - Dagoth Ur is in A's cell and targets A's avatar during the blows (LorkhanHeart's StartCombat).
// SERVER CONFIG: the harness default (script classes off), real phase tables, the managed sim peer.
// RETAIL DATA + an engine baked with TEST_HOOKS=1 (client Lua probe and engine change both need it)
// and a rebuilt peer. Unrun.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, realTables } from './_phase.mjs';
import { probeOf as probeRec } from './_realfight.mjs';
import { STEP } from './_journey.mjs';
import { PREP_CELL, destroyHeart, enterChamber, toughened } from './_heart.mjs';
import { closeWindows } from './_dayone.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
const DAGOTH = 'dagoth_ur_2';

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const a = await ctx.launchClient('hs-a', '', { ...BOOT, startCell: PREP_CELL });
  await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A: journal synced');
  await closeWindows(ctx, a).catch(() => {});
  await toughened(ctx, a, 'A');
  await enterChamber(ctx, a, 'A');
  // Control: with countHits 0 he holds Fire Shield, and A's puppet must show it, or its absence later proves nothing.
  let before = null;
  for (const until = Date.now() + 60_000; Date.now() < until && !(before?.fshield > 0); await ctx.sleep(1_000)) before = await probeRec(a, DAGOTH);
  assert.ok(before?.fshield > 0, `A never saw Dagoth Ur's Fire Shield before the Heart was struck: the probe cannot judge finding 297 (${JSON.stringify(before)})`);
  await destroyHeart(ctx, a, 'A', 0, {
    stay: true,
    afterWeapon: async (weapon) => { if (weapon === 'sunder') ctx.log(`  Dagoth Ur after Sunder: ${JSON.stringify(await probeRec(a, DAGOTH))}`); },
  });
  ctx.log(`  Dagoth Ur before the Heart was struck: ${JSON.stringify(before)}`);
  let row = null;
  const t0 = Date.now();
  while (Date.now() - t0 < 20_000) {
    row = await probeRec(a, DAGOTH);
    if (row && row.fshield === 0) break;
    await ctx.sleep(1_000);
  }
  assert.ok(row, 'dagoth_ur_2 is not in A\'s actor probe after the Heart fell (not in the chamber?)');
  assert.notEqual(row.fshield, undefined, `no fshield field in the probe row (engine without TEST_HOOKS or stale bake): ${JSON.stringify(row)}`);
  assert.equal(row.fshield, 0,
    `Dagoth Ur still holds Fire Shield ${row.fshield} after A destroyed the Heart: his script read the shared Heart's countHits (0), not A's fork (finding 297)`);
  const errs = a.luaErrors();
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: A destroyed the Heart with Keening and Dagoth Ur has no Fire Shield');
}
