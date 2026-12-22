// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1713 (OT3-1791 / OT3-1063 findings 400 and 402, hotfix 15 proof plan section 3): A RETURNING
// CHARACTER'S JOIN IS QUIET. A returning character boots with no ?start (exteriors cannot be booted
// into by name), so the engine stands them at the default start, exterior cell 0,0, until the
// server's record teleports them home. That spot has hostiles; this engine ran their AI and every
// join opened with a burst of combat noise under the loading screen. bootquiet.lua now holds every
// actor at 0,0 still (companion.lua MP_BootQuiet) until the player leaves 0,0 or the record applies,
// and the join-time cell announce waits for the placement (finding 402, global.lua placeDone).
// s178 (server restart rejoin) does not boot without ?start, so it never reaches this path: hence
// this scenario (the spec's "only if s178 lacks the log").
//
// One retail client: boots at Seyda Neen (the harness's ?start), walks off the spawn so the saved
// spot is not the default, waits for the pose to reach the server; then the SAME tab reloads with
// ?start REMOVED (what the launcher gives a returning character; the parked ticket resumes, s80).
// Asserted on the second boot:
//   - the engine did load the default start: 'Loading cell ... (0, 0)' (else nothing was tested);
//   - '[mp] placement done (...)' (finding 402: the cell announce waited), and the server was never told
//     of cell 0,0: every 'player.cell_change' after the resume names another cell, and there is one;
//   - no combat line ([combat], a hit, a death, CombatSpellHit) between the reload and the placement;
//   - when '[mp] default start released (<why>): held N actor(s), ...' is printed, the restore is why;
//   - the client ends back near its saved spot (the restore teleport landed), not at cell 0,0.
// THE RELEASE LINE IS NOT WAITED FOR: it is printed only when somebody was held, and in the retail data
// nobody is. The nine cells around 0,0 hold levelled creature spots alone (no NPC_, no CREA:
// s1711plan.test.ts reads the ESMs), and an online client does not roll those (mwmp/puppets.cpp
// localSummons, off from the first frame). A content file that puts somebody there prints it.
//   HARNESS_LANES=1 SCENARIOS=s1713 ... bash ci/jenkins/run-harness.sh   (either renderer)
// Since OT3-2220 (finding 924) a returning character waits in an empty room; ?bootroom=0 brings the default start
// back, which a data set without that room (a translated game) still uses. s2026 is the start as it ships.
// 2026-12-22 on 0bc4bf81: failed for the release line only; s1831 measured no sound under the same loading screen.
import assert from 'node:assert/strict';
import { RETAIL, lines, reloadJoined } from './_wgproof.mjs';

export const bootTimeoutMs = 420_000;
export const RELEASED = /\[mp\] default start released \(([^)]*)\): held (\d+) actor/;
export const PLACED = /\[mp\] placement done \(/;
export const COMBAT = /\[combat\]|CombatSpellHit|\[mp\] hit\b|\bwas killed\b|\bdied\b/i;
/** The engine's own line for the default start (scene.cpp, ESM::Cell::getDescription: "<region> (x, y)"). */
export const DEFAULT_START = /Loading cell .*\(0, 0\)/;
const POS_EPS = 256;
/** The cells the server was told of after its last player.resume. Pure. */
export function cellsAfterResume(log) {
  const all = log.split('\n'), from = all.findLastIndex((l) => l.includes('"event":"player.resume"'));
  return from < 0 ? [] : all.slice(from).map((l) => /"event":"player\.cell_change".*?"cellKey":"([^"]*)"/.exec(l)?.[1]).filter(Boolean);
}
const poseOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.pose||"null"')) || 'null');

export default async function run(ctx) {
  const c = await ctx.launchClient('quiet', '', RETAIL);
  await c.dismissTour?.();
  await c.eval(`window.omw.send('walk:0,1,1500')`);
  await ctx.sleep(4_000);
  const saved = await poseOf(c);
  assert.ok(saved && Number.isFinite(saved.x), 'no pose mirror before the reload');
  await ctx.sleep(3_000); // the pose diff reaches the server
  ctx.log(`saved spot ${JSON.stringify(saved)}`);

  const before = lines(c).length;
  const ms = await reloadJoined(ctx, c, { search: { start: null, bootroom: '0' }, what: 'rejoined after a reload without ?start' });
  ctx.log(`rejoined in ${ms} ms without ?start`);
  await c.waitFor('(window.omw.state.pose||"") !== ""', 60_000, 'pose mirror live again');
  const since = () => lines(c).slice(before);
  for (const until = Date.now() + 45_000; Date.now() < until && !since().some((l) => PLACED.test(l)); await ctx.sleep(1_000)); // DEADLINE_S 30 + the teleport
  const after = since(), placed = after.findIndex((l) => PLACED.test(l));
  assert.ok(after.some((l) => DEFAULT_START.test(l)), 'the second boot never loaded cell 0,0: this run proves nothing about the default start');
  assert.ok(placed >= 0, 'no "[mp] placement done" line within 45 s of the second boot: the join-time cell announce did not wait (finding 402)');
  ctx.log(`placement: ${after[placed].trim()}`);
  const noisy = after.slice(0, placed).filter((l) => COMBAT.test(l));
  for (const l of noisy.slice(0, 8)) ctx.log(`  combat before the placement: ${l.slice(0, 200)}`);
  assert.equal(noisy.length, 0, `${noisy.length} combat line(s) between the boot and the placement`);

  await ctx.sleep(5_000);
  const back = await poseOf(c);
  const d = Math.hypot(back.x - saved.x, back.y - saved.y);
  assert.ok(d <= POS_EPS, `the restore did not land: ${Math.round(d)} u from the saved spot (${JSON.stringify(back)})`);
  const told = cellsAfterResume(String(ctx.serverLogTail(4000)));
  assert.ok(told.length > 0, 'the server was told of no cell after the resume: the announce never went out');
  assert.ok(!told.includes('0,0'), `the server was told the character stands at the default start: ${told.join(' ')}`);
  const m = since().map((l) => RELEASED.exec(l)).find(Boolean); // after the placement: a frame later
  if (m) assert.ok(/^(left the default start|record applied in place)$/.test(m[1]), `released for "${m[1]}", not by the restore`);
  ctx.log(m ? `release: held ${m[2]} actor(s), "${m[1]}"` : 'NOTE: nobody stood at the default start, so nobody was held');
  ctx.log(`PASS: OT3-1791 (quiet join: no combat line before the placement, the server heard of ${[...new Set(told)].join(' ')} only, back ${Math.round(d)} u from the saved spot)`);
  c.close();
}
