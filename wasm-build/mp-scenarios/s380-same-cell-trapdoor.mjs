// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s380: A SAME-CELL TRAPDOOR WORKS (OT3-278, false-positives F1). Vivec, Justice Offices has two
// load doors whose destination is in the same cell, ~3,900 u apart. A load door sent no event, so
// the server took the jump for a declared teleport: the player snapped back to the top every time
// and collected a cell_jump anomaly. The client now sends DoorUsed and the server matches the
// landing against the retail same-cell door table (server/src/core/same-cell-doors.json).
// Production checks ON (HARNESS_REAL_CHECKS): under [limits] harness the jump rule is skipped.
//
// Getting there: PositionCell through the test-build mwscript hook on the nearest NPC (s209's
// path). UNVERIFIED until a harness run: if the hook cannot move the player there, this SKIPs.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const serverEnv = { HARNESS_REAL_CHECKS: '1' };
export const bootTimeoutMs = 420_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const CELL = 'Vivec, Justice Offices';
// The client mirrors the engine's cell key, which is lowercase ("vivec, justice offices"): every
// cell comparison here is case-insensitive (the sweep of 2026-11-17 skipped on the case alone).
const CELL_KEY = CELL.toLowerCase();
// The two same-cell destinations (DODT) in the retail data.
// OT3-755: start at (-450,-791,-30), beside in_v_s_trapdoor_01 (a floor hatch at -512,-768,-130,
// 120 u away; every other load door is 400+ u off), and ride it to the second. Started at the second
// (the old way), the player falls to z -207 under in_v_s_trapdoor_02 (a ceiling hatch at z 48), where
// the Secret Library door (3206,-2137,-208) is 263 u away and the hatch 264: door:enter took the
// library door and both s380 and s431 step 6 skipped (sweep of ee5bc661).
const DESTS = [[3282, -1885, -112], [-450, -791, -30]];
const STEP = 30_000;
const poseOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.pose||"null"')));
const near = (p, d, r) => p && Math.hypot(p.x - d[0], p.y - d[1], p.z - d[2]) <= r;

export default async function run(ctx) {
  if (!existsSync(join(ctx.root ?? process.cwd(), 'play', 'mwdata', 'Morrowind.esm')) && !existsSync('play/mwdata/Morrowind.esm')) {
    ctx.log('SKIP: retail data required'); return;
  }
  const a = await ctx.launchClient('trapdoor', '', BOOT);
  await a.waitFor('window.omw.state.state === "Joined"', 300_000, 'joined');
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'settled');
  await a.cmd(`mwscript:fargoth:Player->PositionCell ${DESTS[1][0]} ${DESTS[1][1]} ${DESTS[1][2] + 20} 0 ${JSON.stringify(CELL)}`);
  const arrived = await a.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(CELL_KEY)}`, STEP, 'in the Justice Offices')
    .then(() => true, () => false);
  if (!arrived) { ctx.log(`SKIP: could not reach ${CELL} through the mwscript hook (cell=${await a.eval('window.omw.state.cell')})`); return; }
  // Stand still well past the 5 s "moving" grace, so only the door can explain the jump.
  await ctx.sleep(8_000);
  await a.cmd('door:enter');
  await a.waitFor('String(window.omw.state.doorEnter||"") !== ""', STEP, 'a load door was used');
  const used = String(await a.eval('window.omw.state.doorEnter'));
  ctx.log(`door: ${used}`);
  if (!used.toLowerCase().endsWith(`-> ${CELL_KEY}`)) { ctx.log('SKIP: the nearest load door is not a same-cell one'); return; }
  // Landed on the other destination, and STAYS there (no snap back) for 10 s.
  await a.waitFor(`(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p && Math.hypot(p.x-(${DESTS[0][0]}),p.y-(${DESTS[0][1]}),p.z-(${DESTS[0][2]}))<512;})()`,
    STEP, 'landed at the trapdoor destination');
  const until = Date.now() + 10_000;
  while (Date.now() < until) {
    const p = await poseOf(a);
    assert.ok(near(p, DESTS[0], 1024), `snapped back from the trapdoor destination: ${JSON.stringify(p)}`);
    assert.equal(String(await a.eval('window.omw.state.cell||""')).toLowerCase(), CELL_KEY, 'left the cell');
    await ctx.sleep(500);
  }
  ctx.log('PASS: the same-cell trapdoor landed and stuck');
}
