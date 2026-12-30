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
//   2. Every change of Dagoth Ur's shield was ordered of the sim peer, up to the last one off, within 20 s.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - Dagoth Ur is in A's cell and targets A's avatar during the blows (LorkhanHeart's StartCombat).
// SERVER CONFIG: the harness default (script classes on: A's page runs his script, the peer is told), real phase tables, the managed sim peer.
// RETAIL DATA + an engine baked with TEST_HOOKS=1 (client Lua probe and engine change both need it)
// and a rebuilt peer. Played 28 December 2026: PASS.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, realTables, srvEvents } from './_phase.mjs';
import { probeOf as probeRec } from './_realfight.mjs';
import { STEP } from './_journey.mjs';
import { PREP_CELL, destroyHeart, enterChamber, toughened } from './_heart.mjs';
import { closeWindows } from './_dayone.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES + '\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
const DAGOTH = 'dagoth_ur_2';
export const SHIELD_ORDERS = 8;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const a = await ctx.launchClient('hs-a', '', { ...BOOT, startCell: PREP_CELL });
  await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A: journal synced');
  await closeWindows(ctx, a).catch(() => {});
  await toughened(ctx, a, 'A');
  await enterChamber(ctx, a, 'A');
  // His shield is an ability a script gives him. The simulator's Dagoth Ur has it, and the page is not told: `fshield` stays 0 on
  // A's screen (r-s1700, 28 December 2026). What can be read is each order for his shield as it goes to the simulator. In step
  // with A's own Heart: 01 on; 01 off, 02 on; 02 off, 03 on; 04 on; 03 off, 04 off = SHIELD_ORDERS.
  const orders = () => srvEvents(ctx, 'world.script_order', 1e9).filter((e) => e.kind === 'spell' && String(e.script).toLowerCase() === 'dagothurcreature2');
  for (const until = Date.now() + 60_000; Date.now() < until && orders().length === 0;) await ctx.sleep(1_000);
  assert.equal(orders().length, 1, 'before the first blow at the Heart his first shield is on, and nothing else was said');
  const before = await probeRec(a, DAGOTH);
  await destroyHeart(ctx, a, 'A', 0, {
    stay: true,
    afterWeapon: async (weapon) => { if (weapon === 'sunder') ctx.log(`  Dagoth Ur after Sunder: ${JSON.stringify(await probeRec(a, DAGOTH))}`); },
  });
  ctx.log(`  Dagoth Ur before the Heart was struck: ${JSON.stringify(before)}`);
  for (const until = Date.now() + 20_000; Date.now() < until && orders().length < SHIELD_ORDERS;) await ctx.sleep(1_000);
  const said = orders();
  ctx.log(`  orders for his shield: ${said.map((e) => String(e.ts).slice(11, 23)).join(' ')}; Dagoth Ur now: ${JSON.stringify(await probeRec(a, DAGOTH))}`);
  assert.ok(said.length >= SHIELD_ORDERS, `only ${said.length} of ${SHIELD_ORDERS} orders for his shield: he did not follow A's own Heart to the end and keeps one for the last fight (finding 297)`);
  const errs = a.luaErrors();
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: A destroyed the Heart with Keening and Dagoth Ur lost every shield');
}
