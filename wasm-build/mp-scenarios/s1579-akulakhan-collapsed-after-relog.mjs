// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1579: AKULAKHAN STAYS COLLAPSED AFTER A RELOG (OT3-1063 finding 186). EndGame (started by
// DagothDoorDetector once HeartDestroyed is 1) writes C3_DestroyDagoth 20 and plays Death1 once on
// "in_akulakhan00" and "in_dagoth_bridge00", then stops itself. Vanilla keeps the played group in the
// save; a browser client never loads one, so after a relog the wreck stood whole again. Now the
// client's global script (scripts/mp/stageanims.lua) holds each listed group at its end whenever its
// object becomes active and this character's journal is at or past the stage.
//   1. A prepares (_heart.mjs), walks into the chamber, destroys the Heart and walks to a door
//      detector: EndGame writes 20 (and plays the collapse on A's engine).
//   2. A relogs into the chamber: the client logs `[mp] stageanim hold in_akulakhan00 death1` and the
//      attached script `[mp] stageanim held in_akulakhan00 death1 completion=1` (same for the bridge).
//   3. B, a fresh character in the same chamber, gets no hold line: B's Akulakhan stands (per character).
// RETAIL DATA + managed sim peer + an engine baked with TEST_HOOKS=1. WRITTEN WITHOUT A RUN: its
// first sweep is its proof. Only a run can confirm: the activator's Death1 held at completion 1
// really draws the wreck.
import assert from 'node:assert/strict';
import { BOOT, STEP, RETAIL, relog } from './_phase.mjs';
import { stageOf } from './_journey.mjs';
import { closeWindows } from './_dayone.mjs';
import { CELL, PREP_CELL, QUEST, destroyHeart, enterChamber, toughened } from './_heart.mjs';

export const managedPeer = true;
export const serverRules = '[rules]\nrespawnCellKey = ""\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

const HOLD = (id) => new RegExp(`\\[mp\\] stageanim hold ${id} death1`);
const HELD = (id) => new RegExp(`\\[mp\\] stageanim held ${id} death1 completion=(?:1|0\\.9\\d*)`);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  let a = await ctx.launchClient('sa-a', '', { ...BOOT, startCell: PREP_CELL });
  await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A: journal synced');
  await closeWindows(ctx, a).catch(() => {});
  await toughened(ctx, a, 'A');
  await enterChamber(ctx, a, 'A');
  assert.equal(a.logMatches(HOLD('in_akulakhan00')).length, 0, 'A: Akulakhan held collapsed before the Heart fell');

  // --- 1. the ending, played.
  await destroyHeart(ctx, a, 'A', 0);
  assert.equal(await stageOf(a, QUEST), 20, `A's ${QUEST} is not 20 after the Heart`);

  // --- 2. A relogs, in the chamber.
  a = await relog(ctx, a, 'sa-a', { ...BOOT, startCell: CELL }, { puppets: false });
  const deadline = Date.now() + 120_000;
  while (Date.now() < deadline && !(a.logMatches(HELD('in_akulakhan00')).length && a.logMatches(HELD('in_dagoth_bridge00')).length)) await ctx.sleep(1_000);
  ctx.log(`A after relog: ${[...a.logMatches(/\[mp\] stageanim/)].join(' | ')}`);
  assert.ok(a.logMatches(HOLD('in_akulakhan00')).length > 0, 'A: Akulakhan was not put back collapsed after the relog');
  assert.ok(a.logMatches(HELD('in_akulakhan00')).length > 0, 'A: Akulakhan\'s Death1 is not held at its end');
  assert.ok(a.logMatches(HELD('in_dagoth_bridge00')).length > 0, 'A: the bridge\'s Death1 is not held at its end');

  // --- 3. B, who never destroyed the Heart, sees Akulakhan whole.
  const b = await ctx.launchClient('sa-b', '', { ...BOOT, startCell: CELL });
  await b.waitFor('window.omw.state.journalSynced === "true"', STEP, 'B: journal synced');
  await ctx.sleep(10_000);
  assert.equal(b.logMatches(/\[mp\] stageanim hold/).length, 0, 'B (no C3 stage) got A\'s collapse');
  ctx.log('PASS: Akulakhan and the bridge stay collapsed across A\'s relog; B\'s stand');
}
