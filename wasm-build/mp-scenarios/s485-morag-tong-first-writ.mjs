// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s485: TWO PLAYERS JOIN THE MORAG TONG AND EACH CARRIES OUT THE FIRST WRIT (MT_WritOran) on
// their own. Ticket OT3-511 (audit Phase 1 exit). Skeleton: _contract.mjs. The ids, read from
// Morrowind.esm:
//   join = take (Vivec, Arena Hidden Area): Eno Hlaalu, "join the morag tong": the menu INFO
//         (RankRequirement 3) offers choice 1 = INFO 205646955323927419: Journal MT_WritOran 10,
//         "Feruren Oran"->Enable, writ_oran, PCJoinFaction "Morag Tong".
//   work: placed in Vivec, Elven Nations Cornerclub (mwscript: PositionCell; the walk is not
//         played) beside feruren oran (enabled by the join, per character: OT3-278 facts); killed
//         with hitn: blows (s430/s460's relay hook); placed back.
//   hand: "join the morag tong" (Feruren Oran dead >= 1, journal >= 10) = INFO
//         1709420591376330367: Journal MT_WritOran 100.
// What the second half shows (step 6 of _contract.mjs): B's own Oran, enabled by B's own join,
// is B's to kill after A killed A's. Whether B sees him standing is LOGGED, not asserted (a dead
// fact is per character for a writ target per s430, but this one is a scripted Enable): the
// hand-in's Dead count decides.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the rank-0 requirements (WITHOUT them the faction:
// fallback joins but writes no writ, and the take step fails naming MT_WritOran); the managed
// peer holds the cornerclub once the player is placed there; hitn: kills a level-9 NPC within
// the budget with the toughened player alive.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, mwscript:, hitn:, sethpbase:). Unrun at commit time.
import assert from 'node:assert/strict';
import { deadOrGoneExpr, hitUntil, standingExpr } from './_phase.mjs';
import { toughen } from './_journey.mjs';
import { run as contract, scriptMove } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;
const ENO = 'eno hlaalu', ORAN = 'feruren oran';

async function writ(ctx, c) {
  await toughen(ctx, c, 2);
  await scriptMove(ctx, c, ENO, 'Player->PositionCell -374 -160 -506 0 "Vivec, Elven Nations Cornerclub"', /^vivec, elven nations cornerclub$/i, 'placed in the Elven Nations Cornerclub');
  const seen = await c.waitFor(standingExpr(ORAN), 120_000, 'oran').then(() => true, () => false);
  ctx.log(`${c.name}: ${ORAN} ${seen ? 'stands' : 'is NOT standing'} on ${c.name}'s screen`);
  const n = await hitUntil(ctx, c, ORAN, deadOrGoneExpr(ORAN), { dmg: 40, budgetMs: 180_000 });
  assert.ok(n >= 0, `${ORAN} never died on ${c.name}'s screen from ${c.name}'s blows (hitn:)`);
  await ctx.sleep(3_000);
  await scriptMove(ctx, c, ORAN, 'Player->PositionCell 540 298 25 0 "Vivec, Arena Hidden Area"', /^vivec, arena hidden area$/i, 'placed back in the Arena Hidden Area');
}

export default (ctx) => contract(ctx, {
  tag: 'mt', cell: 'Vivec, Arena Hidden Area', mark: [91, 92], faction: 'morag tong',
  join: { npc: ENO, steps: [{ topic: 'join the morag tong' }, { choice: 1 }] },
  take: { npc: null, quest: 'mt_writoran', stage: 10, gets: [['writ_oran', 1]] },
  work: writ,
  hand: { npc: ENO, steps: [{ topic: 'join the morag tong', expectInfo: '1709420591376330367' }], stage: 100 },
});
