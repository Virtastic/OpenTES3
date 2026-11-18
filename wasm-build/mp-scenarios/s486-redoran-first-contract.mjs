// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s486: TWO PLAYERS JOIN HOUSE REDORAN AND EACH CLEARS DRULENE FALEN'S MUDCRAB NEST
// (HR_MudcrabNest, Neminda's first duty) on their own. Ticket OT3-511 (audit Phase 1 exit).
// Skeleton: _contract.mjs. The ids, read from Morrowind.esm:
//   join (Ald-ruhn, Redoran Council Entrance): Neminda, "join house redoran": the menu INFO
//         571631012022329261 offers 2/1/3 (a character below the rank requirement gets INFO
//         254380901708629639 and no menu); choice 2 = INFO 11940141231877526804 PCJoinFaction "Redoran".
//   take: "duties" (teaches the topic), "hostile mudcrabs": INFO 13375185002423811333 (PC
//         faction Redoran) Journal HR_MudcrabNest 10.
//   work: "drulene falen" at Neminda = INFO 107193086989225800 Journal 20; placed outside in
//         -7,6 beside Drulene Falen (mwscript: Position; the walk is not played); her "hostile
//         mudcrabs" = INFO 12139205032757013447 Journal 30; the two mudcrab_hrmudcrabnest refs
//         in -8,4 (c:76987:0 at -58880,40496 and c:76988:0 at -58976,39568) killed with hitn:
//         blows (counted on the kill tally, s198); back to Drulene: "hostile mudcrabs" (both
//         dead: menu 1/2), choice 1 = INFO 154832607376713391 Journal 40 + ingred_hackle-lo_leaf_01 2;
//         placed back in the council entrance.
//   hand: Neminda "hostile mudcrabs" (mudcrab_hrmudcrabnest dead > 1) = INFO
//         2892831394170643924 Journal HR_MudcrabNest 100.
// B finishes after A. OT3-511: the crabs are a quest's kill target (story-kills.json), so A's
// kill is A's own `dead` and the shared bodies stand again for B after 2 game hours (B waits for
// that before going out); before the fix they were open-world mobs and stayed dead for 72 h, so
// hitn: found no live crab and step 6 failed naming the empty tally.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the rank requirements (else faction: hook, WARN);
// Position from an interior moves the player to the exterior cell at the coordinates (engine
// OpPosition, player only); hitn: reaches the second crab after the first died (the player is
// snapped beside each); the engine's Dead count for mudcrab_hrmudcrabnest reads 2 on the
// killer's client.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, mwscript:, hitn:, snapto:). Unrun at commit time.
import assert from 'node:assert/strict';
import { hitUntil, rowOf, scriptClassesEnv } from './_phase.mjs';
import { STEP, countOf, toughen } from './_journey.mjs';
import { settledTallyOf, tallyAtLeastExpr, tallyExpr, tallyOf } from './_dayone.mjs';
import { stageExpr } from './_dialogue.mjs';
import { converse, run as contract, scriptMove } from './_contract.mjs';

export const managedPeer = true;
// OT3-634: the server reads the real tables, or nothing says the nest crabs are a quest's kill
// target (story-kills.json): sweeps then set no HARNESS_PHASE_TABLES (on by default since OT3-535 decision 12) and the test peer image bakes
// none, so sweep 4's crabs took the open-world rule (a 72 h shared corpse) and B, 2 h later,
// found them dead. (scriptClassesEnv = { OMW_PHASE_TABLES: realTables() }; the switch stays off.)
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;
const QUEST = 'hr_mudcrabnest', NEMINDA = 'neminda', DRULENE = 'drulene falen', CRAB = 'mudcrab_hrmudcrabnest';
const CRABS = [{ x: -58880, y: 40496, z: 304 }, { x: -58976, y: 39568, z: 336 }];

// OT3-511: the nest crabs are no script's ref, but the hand-in needs them dead (story-kills.json),
// so A's kill is A's `dead` fact and the shared bodies stand again for everyone else 2 game hours
// later (worldstate.ts UNIQUE_RESET_HOURS; about 4 real minutes at scale 30). The server says who
// is dead when a cell is entered, so B leaves the council entrance only once that has passed.
const RESET_HOURS = 2;
const gameHours = async (c) => { try { return Number(JSON.parse(await c.eval('window.omw.state.gameTime||"{}"')).abs); } catch { return NaN; } };
let nestClearedAtH = NaN;

async function nest(ctx, c, h) {
  if (h?.who === 'b' && Number.isFinite(nestClearedAtH)) {
    const due = nestClearedAtH + RESET_HOURS + 0.25;
    for (const until = Date.now() + 10 * 60_000; Date.now() < until;) {
      const now = await gameHours(c);
      if (Number.isFinite(now) && now >= due) break;
      await ctx.sleep(5_000);
    }
    ctx.log(`  ${c.name}: game hour ${await gameHours(c)} (A cleared the nest at ${nestClearedAtH}; the shared crabs reset after ${RESET_HOURS} h)`);
  }
  await converse(ctx, c, NEMINDA, [{ topic: 'drulene falen', expectInfo: '107193086989225800' }]);
  await c.waitFor(stageExpr(QUEST, 20), STEP, `${c.name}: ${QUEST} 20`);
  await toughen(ctx, c, 2);
  await scriptMove(ctx, c, NEMINDA, 'Player->Position -51800 51150 1500 0', /^-7,6$/, 'placed outside beside Drulene Falen (-7,6)');
  await converse(ctx, c, DRULENE, [{ topic: 'hostile mudcrabs', expectInfo: '12139205032757013447' }]);
  await c.waitFor(stageExpr(QUEST, 30), STEP, `${c.name}: ${QUEST} 30`);
  for (const [i, p] of CRABS.entries()) {
    // hitn: strikes the nearest live mudcrab with no reach limit, so the blow after crab 1 dies can
    // kill crab 2 before the tally (refreshed every 0.5 s) shows 1: wait for AT LEAST i+1, and skip
    // a crab that is already counted (a8e57a07, diag/s486.md).
    { const t = await settledTallyOf(c, CRAB); if (t >= i + 1) { ctx.log(`${c.name}: mudcrab ${i + 1} already counted (settled tally ${t})`); continue; } }
    await c.cmd(`snapto:${p.x + 150},${p.y},${p.z + 50}`);
    await c.waitFor('String(window.omw.state.cell||"") === "-8,4"', 60_000, `${c.name} beside mudcrab ${i + 1} in -8,4`);
    await ctx.sleep(3_000);
    let n = await hitUntil(ctx, c, CRAB, tallyAtLeastExpr(CRAB, i + 1), { dmg: 40, budgetMs: 120_000 });
    // A one-tick overcount can satisfy the wait before this crab is really counted: hit again until
    // the SETTLED tally reaches it (846a5381, diag/s486.md).
    for (let k = 0; k < 3 && n >= 0 && await settledTallyOf(c, CRAB) < i + 1; k++)
      n = await hitUntil(ctx, c, CRAB, tallyAtLeastExpr(CRAB, i + 1), { dmg: 40, budgetMs: 60_000 });
    ctx.log(`${c.name}: settled tally after mudcrab ${i + 1}: ${await settledTallyOf(c, CRAB)}`);
    assert.ok(n >= 0, `${c.name}: mudcrab ${i + 1} of the nest never counted on ${c.name}'s kill tally (killCountOf "${await c.eval('String(window.omw.state.killCountOf||"")')}"; `
      + `probe ${JSON.stringify(await rowOf(c, CRAB))}: none standing = still the other player's dead body, see OT3-511)`);
  }
  // The engine's live dead count can run one above the server's for 0.5 s (A's own copy of the
  // last crab dying after the server's count landed; the mirror writes it back): wait for exactly
  // the nest's two rather than reading once (31b30b2e, diag/s486.md).
  assert.equal(await settledTallyOf(c, CRAB), CRABS.length, `${c.name}: the settled nest tally is not exactly ${CRABS.length}`);
  if (h?.who === 'a') nestClearedAtH = await gameHours(c);
  const leaves = await countOf(c, 'ingred_hackle-lo_leaf_01');
  await scriptMove(ctx, c, CRAB, 'Player->Position -51800 51150 1500 0', /^-7,6$/, 'back beside Drulene Falen');
  await converse(ctx, c, DRULENE, [{ topic: 'hostile mudcrabs' }, { choice: 1, expectInfo: '154832607376713391' }]);
  await c.waitFor(stageExpr(QUEST, 40), STEP, `${c.name}: ${QUEST} 40`);
  assert.equal(await countOf(c, 'ingred_hackle-lo_leaf_01'), leaves + 2, `${c.name}: Drulene's two hackle-lo leaves did not arrive`);
  await scriptMove(ctx, c, DRULENE, 'Player->PositionCell 780 900 -87 0 "Ald-ruhn, Redoran Council Entrance"', /^ald-ruhn, redoran council entrance$/i, 'placed back in the council entrance');
}

export default (ctx) => contract(ctx, {
  tag: 'hr', cell: 'Ald-ruhn, Redoran Council Entrance', mark: [93, 94], faction: 'redoran',
  join: { npc: NEMINDA, steps: [{ topic: 'join house redoran' }, { choice: 2 }] },
  take: { npc: NEMINDA, steps: [{ topic: 'duties' }, { topic: 'hostile mudcrabs' }], quest: QUEST, stage: 10 },
  work: nest,
  hand: { npc: NEMINDA, steps: [{ topic: 'hostile mudcrabs', expectInfo: '2892831394170643924' }], stage: 100 },
});
