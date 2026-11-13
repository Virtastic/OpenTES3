// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s390: THE HONEST EDGE OF THE SERVER'S CHECKS (OT3-498). Harness mode ([limits] harness) skips the
// stat budget, the level rate and the cure checks, which is how whole-map refusals (OT3-330,
// OT3-453) shipped with every scenario green. This one runs with the production checks ON
// (HARNESS_REAL_CHECKS, testhost.ts: harness=false, only the test login allowed) and plays the
// honest near-limit cases the budget was sized for:
//   1. trainer-paced skill points: +1 every 2 s, four times (a trainer sells ~1 per click);
//   2. the same skill declared again with no change (a re-send is not a raise);
//   3. one level step after the 10 s level window, as a level-up dialog does.
// Asserted: no `state.implausible_gain` / `state.stat_refused` / `Refused` line for this player and
// no quarantine in the server log; the observe-mode counters (omwmp_progress_check_total, OT3-384)
// may count the harness's setlevel (it has no ten skill increases behind it) and that is only
// REPORTED, never asserted: observe mode must not refuse. UNVERIFIED until a harness run.
import assert from 'node:assert/strict';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const serverEnv = { HARNESS_REAL_CHECKS: '1' };
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const SKILL = 'longblade';

const refusalLines = (ctx) => String(ctx.serverLogTail(1e9)).split('\n')
  .filter((l) => /state\.implausible_gain|state\.stat_refused|state\.level_refused|peer\.quarantine|session_quarantine/.test(l));

export default async function run(ctx) {
  const a = await ctx.launchClient('honest-edge', '', BOOT);
  await a.waitFor('window.omw.state.state === "Joined"', 300_000, 'joined');
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'settled');
  const read = async (cmd, key) => {
    await a.eval(`window.omw.state.${key} = null; 'cleared';`);
    await a.cmd(cmd);
    await a.waitFor(`typeof window.omw.state.${key} === 'string'`, 10_000, `${cmd} answered`);
    return Number(await a.eval(`window.omw.state.${key}`));
  };
  const before = refusalLines(ctx).length;
  const skill0 = await read(`skillof:${SKILL}`, 'skillOf');
  const level0 = await read('levelof', 'levelOf');
  ctx.log(`start: ${SKILL} ${skill0}, level ${level0}`);
  for (let i = 1; i <= 4; i++) {
    await a.cmd(`setskill:${SKILL}:${skill0 + i}`);
    await ctx.sleep(2_000);
  }
  await a.cmd(`setskill:${SKILL}:${skill0 + 4}`); // a re-send of the same value
  await ctx.sleep(11_000); // past the 10 s level window
  await a.cmd(`setlevel:${level0 + 1}`);
  await ctx.sleep(4_000);
  const skill1 = await read(`skillof:${SKILL}`, 'skillOf');
  const level1 = await read('levelof', 'levelOf');
  ctx.log(`end: ${SKILL} ${skill1}, level ${level1}`);
  const fresh = refusalLines(ctx).slice(before);
  for (const l of fresh) ctx.log('  ' + l.slice(0, 240));
  assert.deepEqual(fresh, [], 'an honest trainer-paced raise or a single level step was refused or flagged');
  assert.equal(skill1, skill0 + 4, 'the trained points did not stick');
  assert.equal(level1, level0 + 1, 'the level step did not stick');
  for (const l of String(ctx.serverLogTail(1e9)).split('\n').filter((x) => /state\.progress_implausible/.test(x))) ctx.log('observed (not asserted): ' + l.slice(0, 240));
  assert.deepEqual(a.luaErrors(), [], 'no Lua error');
}
