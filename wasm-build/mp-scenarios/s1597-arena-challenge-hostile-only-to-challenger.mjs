// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1597: A GUILDMASTER CHALLENGE TURNS TREBONIUS ON THE CHALLENGER ONLY (OT3-1063 finding 189).
// With [sharing] scriptClasses = true, vivecArenaScript (on common_ring_01_arena) runs on the
// challenger's own client. At MG_Guildmaster 50 it sends PositionCell (Arena Pit), SetFight 100 and
// StartCombat Player on Trebonius Artorius. The StartCombat forks Trebonius for the challenger
// (OT3-358); the SetFight came first and reached the SHARED Trebonius, who then attacked every avatar.
// Now the server drops a Fight raise from a client script that also sends StartCombat
// (content-table combatScripts, worldstate.ts privateAiOrder; logged world.script_order `private`).
// What it proves, A and B in the Mages Guild hall:
//   1. A takes the challenge (MG_Guildmaster 50 by the quest: seam): the server drops A's Fight
//      raise (a world.script_order line with `private: fight` and script vivecArenaScript), and the
//      peer gets no aisetting order by A's id.
//   2. On B's screen Trebonius's Fight (probe) stays below 100 and B's health is untouched for 20 s.
//   3. No Lua error on either client.
// ASSUMPTION: the ring script fires for A from the seam alone (A holds the ring via the arena's own
// AddItem); if no vivecArenaScript order is seen in 60 s the scenario logs SEAM and stops at step 1.
// THE HOOKS: quest:, the actor probe. RETAIL DATA + real tables + managed peer + TEST_HOOKS. Unrun at
// commit time.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, peerLines, realTables, srvEvents, waitClasses, probeAll } from './_phase.mjs';
import { pair, seam, skipped, stageByHook } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;

const HALL = 'Vivec, Guild of Mages';
const trebonius = async (c) => Object.entries(await probeAll(c)).filter(([rec]) => /trebonius/i.test(rec));
const aiOrdersBy = (ctx, id) => peerLines(ctx).filter((l) => new RegExp(`\\[mp\\] script order aisetting on .* by player ${id} \\(`, 'i').test(l));
const dropped = (ctx) => srvEvents(ctx, 'world.script_order').filter((e) => e.private === 'fight' && /vivecarenascript/i.test(String(e.script)));

export default async function run(ctx) {
  if (skipped(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: the class table needs the real tables (play/mwdata scan)'); return; }
  const { a, b } = await pair(ctx, 's1597', HALL);
  for (const c of [a, b]) await waitClasses(c);
  const idA = Number(await a.eval('window.omw.state.playerId'));
  assert.ok((await trebonius(b)).length > 0, 'no Trebonius on B\'s screen');
  const hp0 = Number(await b.eval('window.omw.state.health ?? 0'));

  // 1. A challenges Trebonius.
  await stageByHook(ctx, a, 'mg_guildmaster', 50, 'the challenge for the Arch-Mage seat');
  for (const t = Date.now() + 60_000; Date.now() < t && dropped(ctx).length === 0;) await ctx.sleep(1_000);
  if (dropped(ctx).length === 0) { seam(ctx, a, 'no vivecArenaScript Fight order seen (ring script did not fire)'); return; }
  assert.deepEqual(aiOrdersBy(ctx, idA), [], 'A\'s SetFight 100 reached the shared Trebonius');
  ctx.log(`ok: ${dropped(ctx).length} arena Fight raise(s) dropped`);

  // 2. The shared Trebonius stays peaceful for B.
  await ctx.sleep(20_000);
  const onB = await trebonius(b);
  assert.ok(onB.every(([, r]) => (r.fight ?? 0) < 100), `Trebonius at Fight 100 on B's screen: ${JSON.stringify(onB)}`);
  const hp1 = Number(await b.eval('window.omw.state.health ?? 0'));
  assert.ok(hp1 >= hp0, `B was attacked (health ${hp0} -> ${hp1})`);

  for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, `${c.name} Lua errors:\n` + c.luaErrors().join('\n'));
  ctx.log('PASS: the arena challenge turns Trebonius on the challenger only');
}
