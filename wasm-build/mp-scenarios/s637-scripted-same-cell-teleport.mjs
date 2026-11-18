// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s637: A SCRIPT THAT MOVES THE PLAYER INSIDE ONE CELL IS NOT A CHEAT. Ticket OT3-349. The server
// refuses a same-cell jump over 1024 u that nothing it saw explains (a cast, a door, a
// conversation, a respawn, the join, chargen): it snaps the player back and counts a cell_jump
// anomaly on the account (connection.ts, #361). A quest script's Player->Position / PositionCell
// from a timer or a trigger (GnisisWarpDoor, the Tel Fyr amulet, the maze gates) explained
// nothing, so an honest player was snapped back and flagged. Now (c71d1f86) the engine keeps the
// latest script move of the local player (mp.takeSelfScriptMove), player.lua names that script on
// the PlayerCellChange of the jump it made, and the server explains the jump by it
// (scriptJumpExplains: a script the content tables list as moving refs, any name with no table,
// at most 6 a minute; counted as omwmp_refused_total{check="same_cell_jump_script"}).
//
// What it proves, with the production checks ON (HARNESS_REAL_CHECKS: [limits] harness = false,
// sameCellJump = enforce, the default):
//   1. CONTROL: a bare 1500 u hop inside Seyda Neen (snapto:, no script) IS refused
//      (conn.cell_change_refused): the check is live in this run.
//   2. The same hop made by an MWScript line, Player->Position, run with Fargoth as its implicit
//      ref (the mwscript: hook, a dialogue result's scope), is NOT refused: no new
//      conn.cell_change_refused, the script counter moves, and A stays where the script put them.
// THE TABLE: this server gets an empty phase-tables dir (no script-classes.json), so moveScripts is
// "any script name" and the hook's scope ("@dialogue:fargoth") explains the jump. What this run
// proves is the chain engine -> player.lua -> PlayerCellChange.script -> server; the list
// membership (an unlisted script is not an explanation, the 6-a-minute cap) is
// server/test/redteam-client.test.ts.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the target 1500 u from A, toward the cell's middle,
// is in -2,-9 and somewhere a body can stand or fall to; Fargoth stands within A's 3x3.
// RETAIL DATA + sim peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, FARGOTH, METRICS_RULES, RETAIL, SEYDA, metric, tinyTables } from './_phase.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
export const serverRules = METRICS_RULES;
export const serverEnv = () => ({
  HARNESS_REAL_CHECKS: '1',
  OMW_PHASE_TABLES: tinyTables({ 'phase-load-order.json': ['Morrowind.esm'], 'phase-refs.json': {} }),
});
const CELL_MID = { x: -12288, y: -69632 }; // the middle of -2,-9
const HOP = 1500;

const refusedLines = (ctx) => String(ctx.serverLogTail(1e9)).split('\n').filter((l) => l.includes('conn.cell_change_refused'));
const cellChangeLines = (ctx) => String(ctx.serverLogTail(1e9)).split('\n').filter((l) => l.includes('"event":"player.cell_change"') && l.includes('"cellKey":"-2,-9"'));
const poseOf = async (c) => JSON.parse(await c.eval('window.omw.state.pose||"null"'));
const dist2 = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
/** A point HOP u from p that stays in -2,-9: toward the middle when p is farther than HOP from it,
 *  else +y (OT3-768: `start=Seyda Neen` puts A EXACTLY on the middle, and the old "away from
 *  the middle" hop was then p itself, a 0 u snap that declared nothing: both 58613fc9 and
 *  d28601ee failed on that, opentes3-work/diag/s637.md). The cell spans y -73728..-65536, so
 *  the middle + 1500 is inside it, on the town's land north of the docks. */
function hopFrom(p) {
  const dx = CELL_MID.x - p.x, dy = CELL_MID.y - p.y, d = Math.hypot(dx, dy);
  const t = d > HOP ? { x: p.x + dx * HOP / d, y: p.y + dy * HOP / d } : { x: p.x, y: p.y + HOP };
  return { x: Math.round(t.x), y: Math.round(t.y), z: Math.round(p.z + 200) };
}
/** Never a degenerate hop: what is judged must be a real jump of about HOP. */
function assertHop(p, t, what) {
  assert.ok(dist2(p, t) > 1400, `${what}: the scenario asked for a ${Math.round(dist2(p, t))} u hop from ${JSON.stringify(p)} to ${JSON.stringify(t)} (want > 1400): nothing would be judged`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('jump-a', '', BOOT);
  await a.waitFor('window.omw.state.state === "Joined"', 300_000, 'joined');
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'settled');
  await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(FARGOTH.id)}]`, 120_000, `${FARGOTH.id} is near`);
  await ctx.sleep(20_000); // past the join's 15 s explanation window, and standing (nothing declared)

  // --- 1. control: a bare hop is refused.
  const p0 = await poseOf(a);
  assert.ok(p0, 'A has no pose');
  assert.equal(String(await a.eval('window.omw.state.cell||""')), SEYDA, 'A is not in Seyda Neen');
  const r0 = refusedLines(ctx).length;
  const t1 = hopFrom(p0);
  assertHop(p0, t1, 'the control hop');
  const changes0 = cellChangeLines(ctx).length;
  await a.eval('window.omw.state.selfSnapAsked = ""; 1');
  await a.cmd(`snapto:${t1.x},${t1.y},${t1.z}`);
  // OT3-768: the sweep of 58613fc9 failed here twice with NO trace of the hop on the server (no
  // player.cell_change, no refusal): say which link broke before blaming the check. (1) the
  // engine took the snap, (2) A's engine stood within reach of the target at some poll, (3)
  // the server heard a declaration (accepted = player.cell_change, refused = the line we want).
  await a.waitFor('String(window.omw.state.selfSnapAsked||"") !== ""', 10_000, 'the snapto: hook never reached the global script');
  const asked = String(await a.eval('window.omw.state.selfSnapAsked'));
  assert.ok(/ ok$/.test(asked), `the engine refused the control snap (${asked}): no hop happened, so nothing was judged`);
  let landed = null;
  for (const until = Date.now() + 15_000; Date.now() < until && refusedLines(ctx).length === r0;) {
    const p = await poseOf(a);
    if (p && dist2(p, t1) < 400) landed = landed ?? p;
    await ctx.sleep(250);
  }
  const control = refusedLines(ctx).slice(r0);
  const heard = cellChangeLines(ctx).slice(changes0);
  ctx.log(`control: snap ${asked}; A's engine ${landed ? `reached (${Math.round(landed.x)},${Math.round(landed.y)})` : 'never stood near the target'}; server: ${control.length} refusal(s), ${heard.length} accepted cell change(s)`);
  assert.ok(control.length > 0 || heard.length > 0 || landed, `the control hop never left A's engine (snap ${asked}, pose ${JSON.stringify(await poseOf(a))}): no jump was declared, so nothing was judged (not the server's check)`);
  assert.ok(control.length > 0 || heard.length > 0, `A's engine made the ${HOP} u hop but declared no PlayerCellChange: the server never judged it (player.lua's jump detector)`);
  assert.ok(control.length > 0, `a bare ${HOP} u hop inside ${SEYDA} was declared and ACCEPTED (${heard[0]?.slice(0, 200)}): the same-cell check explained it or is off in this run, so step 2 would prove nothing`);
  ctx.log(`control: the bare hop was refused (${control[0].slice(0, 200)})`);
  await ctx.sleep(8_000); // the snap back lands; then standing again

  // --- 2. the same hop by a script line.
  const p1 = await poseOf(a);
  const t2 = hopFrom(p1);
  assertHop(p1, t2, 'the scripted hop');
  // Position has no onGround: when the target is where the control snap stood A, start from the
  // ground it found there (+50) rather than A's own height +200 (under the terrain if it rises).
  if (landed && dist2(landed, t2) < 100) t2.z = Math.round(landed.z + 50);
  const r1 = refusedLines(ctx).length;
  const s0 = (await metric(ctx, 'omwmp_refused_total', /check="same_cell_jump_script"/)) ?? 0;
  await a.cmd(`mwscript:${FARGOTH.id}:Player->Position ${t2.x}, ${t2.y}, ${t2.z}, 0`);
  await a.waitFor(`(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${t2.x}),p.y-(${t2.y}))<400;})()`, 15_000,
    `the script line moved A (console: ${a.logMatches(/mpTestRunScript/).slice(-2).join(' | ')})`);
  await ctx.sleep(8_000);
  const fresh = refusedLines(ctx).slice(r1);
  for (const l of fresh) ctx.log('  ' + l.slice(0, 240));
  assert.deepEqual(fresh, [], 'the scripted same-cell move was refused as a cheat');
  const s1 = (await metric(ctx, 'omwmp_refused_total', /check="same_cell_jump_script"/)) ?? 0;
  assert.ok(s1 > s0, `the server never explained the jump by its script (same_cell_jump_script ${s0} -> ${s1}): PlayerCellChange carried no script name, or the engine noted no self move`);
  const p2 = await poseOf(a);
  assert.ok(p2 && dist2(p2, t2) < 400, `A did not stay where the script put them (${JSON.stringify(p2)} vs ${JSON.stringify(t2)}): snapped back`);
  assert.deepEqual(a.luaErrors().slice(0, 5), [], 'no Lua error along the way');
  ctx.log('PASS: a bare hop is refused, the same hop by a script is explained by the script and kept');
}
