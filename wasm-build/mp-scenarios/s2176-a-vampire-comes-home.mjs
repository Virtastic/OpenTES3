// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2176: A VAMPIRE COMES HOME, AND THE CLAN LETS THEM IN. For each of the three clans one new character:
//   1. is made a vampire of the clan far from the lair;
//   2. is put before the lair's door by a teleport (for Berne and Quarra that is already a hall full of the clan);
//   3. walks in through the door and stands there;
//   4. goes to the clan's leader and talks to them;
//   5. closes the page beside the leader, logs in again there, stands there, and talks to them once more.
// Nobody of the clan may start a fight with them on the simulator at any moment. The clan judges a player by a spell the
// simulator lays on their body; a fight that has begun does not end when the spell comes later, so a body that stood in the
// lair one second without it would be attacked for good. (Four plans of the quest matrix stopped like that on fa9f1157: its
// runner made the vampire beside the leader. That was the runner; this is the player's way.)
// The talks need findings 1433 and 1434 (the page's copies pick no fights): engine AND peer image with 45118c6b7.
// SEAMS (logged): the clan by StartScript Vampire_<Clan>_PC, the way by Position(Cell), the Observatory's two centurions by
// hitn: (they attack everybody), more health. The door, the talks and the login are played.
// RETAIL DATA + managed peer + TEST_HOOKS. Script classes off or on. One client at a time. About 12 minutes. Unrun at commit.
import assert from 'node:assert/strict';
import { converse, scriptMove } from './_contract.mjs';
import { clearOf } from './_guildline.mjs';
import { relogFresh, toughen } from './_journey.mjs';
import { BOOT, RETAIL, SEYDA, peerLines, standingExpr } from './_phase.mjs';
import { SHOP_CELL, turnInto } from './_vampclan.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

/** outside: before the lair's door, where the game's own door out lets you down. beside: near the leader. steps: more health,
 *  against the sun (Ashmelech's door is outdoors, by day: 5 points a second for a new vampire) or the centurions. */
export const HOMES = [
  { clan: 'aundae', leader: 'dhaunayne aundae', lair: 'Ashmelech', outside: { cell: '2,19', x: 18378, y: 157904, z: 986 }, beside: { x: 3590, y: 4611, z: 3200 }, steps: 2,
    clansmen: ['dhaunayne aundae', 'mororurg', 'moranarg', 'tarerane', 'lorurmend', 'mirkrand', 'gladroon', 'jeanciele macile', 'iroroon', 'tragrim'] },
  { clan: 'berne', leader: 'raxle berne', lair: 'Galom Daeus, Observatory', outside: { cell: 'Galom Daeus, Entry', x: 2044, y: 4337, z: 11926 }, beside: { x: 5640, y: 4534, z: 12811 },
    foes: 'centurion_steam', steps: 4,
    clansmen: ['raxle berne', 'clasomo', 'fammana', 'reberio', 'gergio', 'leone', 'germia', 'arenara', 'eloe', 'ildogesto'] },
  { clan: 'quarra', leader: 'volrina quarra', lair: 'Druscashti, Lower Level', outside: { cell: 'Druscashti, Upper Level', x: 452, y: 912, z: -1508 }, beside: { x: -30, y: -1556, z: -1776 },
    clansmen: ['volrina quarra', 'siri', 'areas', 'igna', 'kjeld', 'pelf', 'knurguri'] },
];
export const STAND_MS = 12_000;

/** The simulator's lines in which one of `clansmen` picks a fight or lands a blow. One client: whoever it is against is ours. */
export function fightsOf(clansmen, lines) {
  const names = clansmen.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const re = new RegExp(`\\[mp\\] (?:aggro target: (?:${names}) ref=|hit on peer: \\S+ by (?:${names}) ok=)`, 'i');
  return lines.filter((l) => re.test(l));
}

const isCell = (cell) => new RegExp(`^${cell.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
const lineTo = (at, cell) => (/^-?\d+,-?\d+$/.test(cell) ? `Player->Position ${at.x} ${at.y} ${at.z} 0` : `Player->PositionCell ${at.x} ${at.y} ${at.z} 0 "${cell}"`);

async function comesHome(ctx, home) {
  const label = `home-${home.clan}`, { leader, lair, outside, beside, clansmen } = home;
  const calm = (when) => {
    const said = fightsOf(clansmen, peerLines(ctx));
    assert.equal(said.length, 0, `${when}: the clan attacks its own: ${said.slice(0, 3).join(' | ')}`);
    ctx.log(`  ok (${home.clan}): ${when}, and nobody of the clan minds`);
  };
  const boot = { ...BOOT, startCell: SHOP_CELL.name };
  let c = await ctx.launchClient(label, '', boot);
  try {
    await c.waitFor('window.omw.state.journalSynced === "true"', 60_000, 'the journal is there');
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'the character is settled');
    if (home.steps) await toughen(ctx, c, home.steps);
    await turnInto(home.clan)(ctx, c);
    ctx.log(`SEAM (${c.name}): before the door in ${outside.cell} by Position`);
    await scriptMove(ctx, c, 'arrille', lineTo(outside, outside.cell), isCell(outside.cell), 'before the door');
    calm('put before the door');
    await c.cmd('door:enter');
    await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(lair.toLowerCase())}`, 90_000, `${c.name} walks into ${lair} (doorEnter "${await c.eval('String(window.omw.state.doorEnter||"")')}")`);
    if (home.foes) await clearOf(ctx, c, home.foes);
    await c.waitFor(standingExpr(leader), 120_000, `${leader} is there`);
    await ctx.sleep(STAND_MS);
    calm('in through the door');
    ctx.log(`SEAM (${c.name}): across the lair to ${leader} by PositionCell`);
    await scriptMove(ctx, c, leader, lineTo(beside, lair), isCell(lair), `beside ${leader}`);
    await ctx.sleep(STAND_MS);
    calm(`beside ${leader}`);
    await converse(ctx, c, leader, []);
    ctx.log(`  ok (${home.clan}): ${leader} talks`);

    c = await relogFresh(ctx, c, label, boot);
    assert.equal(String(await c.eval('window.omw.state.cell||""')).toLowerCase(), lair.toLowerCase(), 'the login is inside the lair');
    await c.waitFor(standingExpr(leader), 120_000, `${leader} is there after the login`);
    await ctx.sleep(STAND_MS);
    calm('logged in inside');
    await converse(ctx, c, leader, []);
    calm(`talked to ${leader} again`);
    const errs = c.luaErrors();
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.slice(0, 5).join('\n'));
  } finally { c.close(); }
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const bad = [];
  for (const home of HOMES) {
    try { await comesHome(ctx, home); ctx.log(`CLAN ${home.clan} PASS`); } catch (e) {
      const why = String(e?.message ?? e).split('\n')[0].slice(0, 500);
      bad.push(`${home.clan}: ${why}`);
      ctx.log(`CLAN ${home.clan} FAIL: ${why}`);
    }
    await ctx.sleep(3_000);
  }
  assert.equal(bad.length, 0, `a vampire is not let in at home:\n  ${bad.join('\n  ')}`);
  ctx.log('PASS: the three clans let their own in, on foot, by a teleport and by a login inside, and their leaders talk');
}
