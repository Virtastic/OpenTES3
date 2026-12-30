// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1942: FINDING 697 (OT3-1063, OT3-2050): A LOST ARENA DUEL CAN BE FOUGHT AGAIN.
// vivecArenaScript (on the pit's hidden ring) brings Varus Vatinius in at IL_Grandmaster 10, makes him hostile and
// holds the character's DuelActive at 1; at 1 it does nothing. A challenger who falls respawns outside the pit: the
// server ends the duel for them there, and on their return the script sets it up again.
//   1. A (Legion rank 9, IL_Grandmaster 10) enters the pit: Varus is there, DuelActive reads 1.
//   2. a level-1 A stands still and dies; the respawn is outside the pit: DuelActive reads 0.
//   3. A, toughened, goes back in and stands still: Varus is there, DuelActive reads 1 and A loses health without
//      having struck him (FINDING otherwise: he stands calm, which is what 697 was).
//   4. A kills him: IL_Grandmaster 100.
// B waits in the Council Chambers: Varus still stands there for B throughout.
// SEAMS (logged): faction:, quest:, PositionCell trips, toughen before the second try.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: Varus kills an idle level-1 character within 3 minutes.
// Needs a server with finding 3855: before it A, who came to the pit by no door, stood up in the pit beside him.
// RETAIL DATA + managed peer + TEST_HOOKS. Needs a peer rebuild. Unrun.
import assert from 'node:assert/strict';
import { barsOf, toughen } from './_journey.mjs';
import { scriptMove } from './_contract.mjs';
import { globalNow } from './_house.mjs';
import { RETAIL, killUntil, realTables, standingExpr } from './_phase.mjs';
import { findings, pair, reaches, seam, stageByHook } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const VARUS = 'varus vatinius', QUEST = 'il_grandmaster';
const COUNCIL = 'Ebonheart, Grand Council Chambers', PIT = 'Vivec, Arena Pit', PIT_AT = '15 640 -315';
const inPit = `String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(PIT.toLowerCase())}`;
const hp = async (c) => (await barsOf(c))?.c ?? 0; // the peer's report (selfStats)

async function intoPit(ctx, c, via) {
  seam(ctx, c, 'into the Arena Pit by PositionCell (the walk is not played)');
  await scriptMove(ctx, c, via, `Player->PositionCell ${PIT_AT} 0 "${PIT}"`, /^vivec, arena pit$/i, 'placed in the pit');
  await c.waitFor(standingExpr(VARUS), 60_000, `${VARUS} is brought into the pit`);
}
async function duelReads(ctx, c, want, ms, what) {
  let v = null;
  for (const until = Date.now() + ms; Date.now() < until; await ctx.sleep(1_000)) { v = Number((await globalNow(c, 'duelactive')) ?? 0); if (v === want) return; }
  throw new Error(`${what}: DuelActive reads ${v}, not ${want}`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('2,-11')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  const { a, b } = await pair(ctx, 'ad', COUNCIL);
  for (const c of [a, b]) await c.waitFor(standingExpr(VARUS), 180_000, `${c.name} sees ${VARUS} in the Council Chambers`);
  seam(ctx, a, 'Imperial Legion rank 9 by the faction: hook');
  await a.cmd('faction:imperial legion:9');
  await stageByHook(ctx, a, QUEST, 10, "Varus's challenge, taken");

  // --- 1 and 2. The first try, lost.
  await intoPit(ctx, a, 'in_impsmall_loaddoor_01');
  await duelReads(ctx, a, 1, 30_000, 'the first duel');
  await a.waitFor(`!(${inPit})`, 180_000, 'A falls to Varus and respawns outside the pit');
  await duelReads(ctx, a, 0, 20_000, 'after the lost duel');
  ctx.log('ok: A fell, respawned outside the pit, and the duel is over for them');

  // --- 3. The second try: he fights without being struck first.
  await a.waitFor('Number(String(window.omw.state.selfStats||"0").split("/")[0]) > 0', 60_000, 'A is up again');
  await toughen(ctx, a, 5);
  // Back in the last town (finding 3855): the Council Chambers they came from; outdoors in Seyda Neen if there was none.
  const outdoors = /^-?\d+,-?\d+$/.test(String(await a.eval('window.omw.state.cell||""')));
  await intoPit(ctx, a, outdoors ? 'ex_nord_door_01' : 'in_impsmall_loaddoor_01');
  await duelReads(ctx, a, 1, 30_000, 'the second duel');
  const hp0 = await hp(a);
  let hurt = false;
  for (const until = Date.now() + 90_000; Date.now() < until && !hurt; await ctx.sleep(1_000)) hurt = (await hp(a)) < hp0 - 1;
  if (!hurt) f.add(`${VARUS} stood in the pit for 90 s without attacking A (health ${hp0} -> ${await hp(a)}): the duel was not started again (finding 697)`);

  // --- 4. won.
  const k = await killUntil(ctx, a, VARUS, { dmg: 400, every: 1_500, budgetMs: 300_000 });
  assert.ok(k.n >= 0, `A never killed ${VARUS} (${k.how})`);
  await reaches(a, QUEST, 100, `${VARUS}'s death in the arena`, 60_000);
  if (!(await b.eval(standingExpr(VARUS)))) f.add(`${VARUS} is gone from the Council Chambers for B, who never challenged him`);
  const errs = a.luaErrors().concat(b.luaErrors());
  if (errs.length) f.add('Lua errors:\n' + errs.join('\n'));
  f.check('s1942');
  ctx.log('PASS: A lost the arena duel, came back, was attacked by Varus again and won it');
}
