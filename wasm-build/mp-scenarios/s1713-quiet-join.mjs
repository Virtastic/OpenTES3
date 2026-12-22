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
// Asserted on the second boot, from the client's console in order:
//   - '[mp] default start released (<why>): held N actor(s), AI back on M', why 'left the default start' or
//     'record applied in place', N >= 1 (the hold really held someone);
//   - '[mp] placement done (...)' (finding 402: the cell announce waited);
//   - no combat line ([combat], a hit, a death, CombatSpellHit) between the reload and the release;
//   - the client ends back near its saved spot (the restore teleport landed), not at cell 0,0.
// The release must never come from the peer ('sim peer' why): it is not a client line, so it is
// only reported when the server log tail carries it.
// No fight is staged before the logout (the spec's "mid-fight at the Seyda Neen bandits"): the
// noise came from 0,0's own actors, which a fight elsewhere does not change.
//   HARNESS_LANES=1 SCENARIOS=s1713 ... bash ci/jenkins/run-harness.sh   (either renderer)
// 2026-12-22 on 0bc4bf81: failed for the release line only (it counted the actors still loaded after the
// move home: none); s1831 measured no sound under the same loading screen. Needs a bake with the `held` line.
import assert from 'node:assert/strict';
import { RETAIL, lines, reloadJoined } from './_wgproof.mjs';

export const bootTimeoutMs = 420_000;
export const RELEASED = /\[mp\] default start released \(([^)]*)\): held (\d+) actor/;
export const PLACED = /\[mp\] placement done \(/;
export const COMBAT = /\[combat\]|CombatSpellHit|\[mp\] hit\b|\bwas killed\b|\bdied\b/i;
const POS_EPS = 256;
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
  const ms = await reloadJoined(ctx, c, { search: { start: null }, what: 'rejoined after a reload without ?start' });
  ctx.log(`rejoined in ${ms} ms without ?start`);
  await c.waitFor('(window.omw.state.pose||"") !== ""', 60_000, 'pose mirror live again');
  const until = Date.now() + 45_000; // DEADLINE_S 30 + the teleport
  let rel = -1;
  while (Date.now() < until) {
    const all = lines(c).slice(before);
    rel = all.findIndex((l) => RELEASED.test(l));
    if (rel >= 0) break;
    await ctx.sleep(1_000);
  }
  const after = lines(c).slice(before);
  assert.ok(rel >= 0, 'no "[mp] default start released" line within 45 s of the second boot: the boot did not reach 0,0, nobody stood there, or a client Lua without bootquiet (rebake)');
  const m = RELEASED.exec(after[rel]);
  ctx.log(`release: ${after[rel].trim()}`);
  assert.ok(/^(left the default start|record applied in place)$/.test(m[1]), `released for "${m[1]}", not by the restore`);
  assert.ok(Number(m[2]) >= 1, `the hold released ${m[2]} actors`);
  const noisy = after.slice(0, rel).filter((l) => COMBAT.test(l));
  for (const l of noisy.slice(0, 8)) ctx.log(`  combat before the release: ${l.slice(0, 200)}`);
  assert.equal(noisy.length, 0, `${noisy.length} combat line(s) between the boot and the release`);
  assert.ok(after.some((l) => PLACED.test(l)), 'no "[mp] placement done" line: the join-time cell announce did not wait (finding 402)');

  await ctx.sleep(5_000);
  const back = await poseOf(c);
  const d = Math.hypot(back.x - saved.x, back.y - saved.y);
  assert.ok(d <= POS_EPS, `the restore did not land: ${Math.round(d)} u from the saved spot (${JSON.stringify(back)})`);
  const srv = typeof ctx.serverLogTail === 'function' ? String(ctx.serverLogTail(4000)) : '';
  ctx.log(`peer release line ${/default start released \(sim peer\)/.test(srv) ? 'present in the server log (expected: the peer releases at once)' : 'not in the server log tail (reported, not asserted)'}`);
  ctx.log(`PASS: OT3-1791 (quiet join: ${m[2]} actor(s) held at 0,0 until "${m[1]}", no combat line, back ${Math.round(d)} u from the saved spot)`);
  c.close();
}
