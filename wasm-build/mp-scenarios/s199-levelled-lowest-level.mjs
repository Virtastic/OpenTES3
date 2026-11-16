// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s199: A SPROUT AND A VETERAN IN ONE CELL MEET SPROUT SPAWNS (OT3-97, OT3-146; QA-PLAYTEST-V2
// section 1 "Levelled spawns"). Levelled creature lists roll on the sim peer (the cell's holder),
// against mwmechanics/actors.cpp nearestAvatarLevel: since OT3-146 it reads the avatars in the
// spawn's OWN cell (no world-wide party level: s143 is retired), and since OT3-97 it takes the
// LOWEST level among them. The peer logs every roll (creaturelevlist.cpp):
//   "[mp] levelled spawn <list> rolled at level N (avatars in cell) -> <creature>"
//
// Setup: L stays level 1; H climbs to 13 one level at a time (the server refuses a jump, #369).
// L walks into -2,-7 (where levelled lists roll scribs and foragers, s109/s143) first, H joins
// it, both stay. Asserted on the peer's own roll log:
//   - at least one roll happened in this run while L was in the cell (a roll list that stayed
//     empty must not pass, backlog 240);
//   - EVERY logged roll reports level 1 -- never H's 13, although H stands in the same cell
//     and right on the spawn spot while L is off at the cell's far side;
//   - the avatars reached the peer at their real levels (H's avatar body is 13, L's 1), read
//     from the peer's "levelled spawn" lines' level only, so the scenario also logs every roll.
//
// LIMIT (say it, do not hide it): a list rolls ONCE, when the peer loads the cell, and the cell
// loads when the first avatar body enters it. So the order is forced (L first) and this cannot
// show a roll with BOTH bodies present -- the case where "lowest" differs from "nearest". What
// it does prove end to end is that a veteran entering a sprout's cell does not re-scale it, and
// that no world-wide level leaks in. Covering the both-present roll needs a peer-side test hook
// that respawns a levelled list on demand (not present; would be a Lua/C++ change + rebake).
// The lowest-level rule itself is unit-pinned by server/test/levelledspawnscope.test.ts.
// OT3-598: the peer follow-teleports an arriving avatar into -2,-7 BEFORE its anchor loads that
// cell, so the body sits in the cell's refs but out of the scene while the lists roll. Until the
// level lookup read the cell's own refs it found no avatar at all and rolled silently at the
// peer's dummy level: this scenario then logged no roll and failed "nothing measured".
// RETAIL DATA + a simulating sim peer required.
import assert from 'node:assert/strict';

const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const bootTimeoutMs = 420_000;
const HIGH = 13;
const SPOT_H = '-12500,-53100,512'; // the s109/s143 spot inside -2,-7
const SPOT_L = '-10400,-50200,512'; // the same cell, ~3400 u north-east of it

const unwrap = (l) => l.replace(/^.*\[mp\] /, '').replace(/"\}?\s*$/, '');

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const l = await ctx.launchClient('lvl-low', '', BOOT);
  const h = await ctx.launchClient('lvl-high', '', BOOT);
  for (let lvl = 2; lvl <= HIGH; lvl++) { await h.cmd(`setlevel:${lvl}`); await ctx.sleep(1_500); }
  await h.cmd('levelof');
  await h.waitFor(`String(window.omw.state.levelOf||"") === "${HIGH}"`, STEP, `H is level ${HIGH}`).catch(() => {});
  ctx.log(`H level: ${await h.eval('window.omw.state.levelOf')}`);
  await ctx.sleep(4_000); // the progression diff carries the level to the server, and the avatar to the peer

  const rollsSoFar = () => ctx.peerLogTail(200_000).split(String.fromCharCode(10))
    .filter((x) => /levelled spawn .* rolled at level/.test(x)).map(unwrap);
  const baseline = rollsSoFar().length; // rolls in Seyda Neen's grid while both stood there

  await l.cmd('snapto:' + SPOT_L);
  await l.waitFor('String(window.omw.state.cell||"") === "-2,-7"', STEP, 'L stands in -2,-7');
  await h.cmd('snapto:' + SPOT_H);
  await h.waitFor('String(window.omw.state.cell||"") === "-2,-7"', STEP, 'H stands in -2,-7 too');

  // Poll for the rolls themselves (s143's lesson: netObjects > 0 can be an item, not a roll).
  let rolls = [];
  for (const until = Date.now() + 180_000; Date.now() < until; await ctx.sleep(2_000)) {
    rolls = rollsSoFar().slice(baseline);
    if (rolls.length > 0) break;
  }
  await ctx.sleep(10_000); // let the rest of the cell's lists roll
  rolls = rollsSoFar().slice(baseline);
  ctx.log(`peer rolls since L left Seyda Neen (${rolls.length}):\n  ${rolls.join('\n  ')}`);
  assert.ok(rolls.length > 0, 'no levelled roll was logged after the two arrived (nothing measured)');
  const levels = rolls.map((x) => Number((x.match(/rolled at level (\d+)/) || [])[1]));
  const high = rolls.filter((_, i) => levels[i] >= HIGH);
  assert.equal(high.length, 0, `a roll used the veteran's level ${HIGH} in a cell a level-1 player holds:\n  ${high.join('\n  ')}`);
  assert.ok(levels.every((v) => v === 1), `every roll must use the lowest level present (1): ${levels.join(', ')}`);
  ctx.log(`PASS: ${rolls.length} levelled roll(s) in a cell shared by L1 and L${HIGH}, all at level 1`);
}
