// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1597: A GUILDMASTER CHALLENGE TURNS TREBONIUS ON THE CHALLENGER ONLY (OT3-1063 finding 189).
// With [sharing] scriptClasses = true, vivecArenaScript (on common_ring_01_arena) runs on the
// challenger's own client. At MG_Guildmaster 50 it sends PositionCell (Arena Pit), SetFight 100 and
// StartCombat Player on Trebonius Artorius. The StartCombat forks Trebonius for the challenger
// (OT3-358); the SetFight came first and reached the SHARED Trebonius, who then attacked every avatar.
// Now the server drops a Fight raise from a client script that also sends StartCombat
// (content-table combatScripts, worldstate.ts privateAiOrder; logged world.script_order `private`).
// The ring lies in "Vivec, Arena Pit" and its script runs there on CellChanged, so A has to go in.
// What it proves, A and B in the Mages Guild hall:
//   1. A takes the challenge (MG_Guildmaster 50 by the quest: seam) and enters the pit (PositionCell,
//      as s496): the ring brings Trebonius there for A, and he attacks A (A's health falls, or A dies).
//   2. In the hall the shared Trebonius still stands on B's screen, his Fight (probe) stays below 70
//      for 30 s and B's health is untouched. (Before the fix he went to Fight 100 and struck B.)
//   3. No Lua error on either client.
// How the raise was handled is logged: dropped (world.script_order `private: fight`), or carried by
// A's own copy when the PositionCell made one first.
// THE HOOKS: quest:, mwscript:, the actor probe. RETAIL DATA + real tables + managed peer + TEST_HOOKS.
// Unrun at commit time.
import assert from 'node:assert/strict';
import { scriptMove } from './_contract.mjs';
import { barsOf, toughen } from './_journey.mjs';
import { SCRIPT_CLASSES_RULES, realTables, rowOf, srvEvents, standingExpr, waitClasses } from './_phase.mjs';
import { pair, seam, skipped, stageByHook } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;

const HALL = 'Vivec, Guild of Mages';
const HALL_VIA = 'in_velothismall_ndoor_01'; // a door of the hall (s496)
const PIT = 'Vivec, Arena Pit';
const TREB = 'trebonius artorius';
const arenaOrders = (ctx) => srvEvents(ctx, 'world.script_order').filter((e) => /^vivecarenascript$/i.test(String(e.script)));

export default async function run(ctx) {
  if (skipped(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: the class table needs the real tables (play/mwdata scan)'); return; }
  const { a, b } = await pair(ctx, 's1597', HALL);
  for (const c of [a, b]) await waitClasses(c);
  for (const c of [a, b]) await c.waitFor(standingExpr(TREB), 120_000, `${c.name} sees Trebonius in the hall`);
  await toughen(ctx, a, 2);
  await b.waitFor('/^-?[0-9.]+\\/-?[0-9.]+$/.test(String(window.omw.state.selfStats||""))', 60_000, "B's health bar (selfStats)");
  const hp0 = (await barsOf(b)).c;

  // 1. A challenges Trebonius and goes into the pit.
  await stageByHook(ctx, a, 'mg_guildmaster', 50, 'the challenge for the Arch-Mage seat');
  seam(ctx, a, 'into the Arena Pit by PositionCell (the walk is not played)');
  await scriptMove(ctx, a, HALL_VIA, `Player->PositionCell 15 640 -315 0 "${PIT}"`, /^vivec, arena pit$/, 'placed in the Arena Pit');
  await a.waitFor(standingExpr(TREB), 90_000, 'vivecArenaScript never brought Trebonius into the pit for A');
  const died = () => srvEvents(ctx, 'player.death').some((e) => e.name === a.name);
  const hpA = (await barsOf(a))?.c ?? 0;
  let hurt = false;
  for (const t = Date.now() + 90_000; Date.now() < t && !hurt;) { await ctx.sleep(1_000); hurt = died() || ((await barsOf(a))?.c ?? hpA) < hpA; }
  assert.ok(hurt, `Trebonius stood in the pit for 90 s without hurting A (health ${hpA}): his StartCombat did not reach A's opponent (orders: ${JSON.stringify(arenaOrders(ctx).slice(-6))})`);
  ctx.log(`ok: Trebonius fights A in the pit; the ring's orders on the server: ${JSON.stringify(arenaOrders(ctx).map((e) => `${e.kind}${e.private ? ` private:${e.private}` : ''}`))}`);

  // 2. The shared Trebonius stays peaceful for B.
  for (const t = Date.now() + 30_000; Date.now() < t;) {
    const r = await rowOf(b, TREB);
    assert.ok(r && !r.dead, `Trebonius left B's hall with A's duel (${JSON.stringify(r)})`);
    assert.ok(typeof r.fight === 'number' && r.fight < 70, `Trebonius at Fight ${r.fight} on B's screen`);
    await ctx.sleep(2_000);
  }
  const hp1 = (await barsOf(b)).c;
  assert.ok(hp1 >= hp0, `B was attacked in the hall (health ${hp0} -> ${hp1})`);

  for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, `${c.name} Lua errors:\n` + c.luaErrors().join('\n'));
  ctx.log('PASS: the arena challenge turns Trebonius on the challenger only');
}
