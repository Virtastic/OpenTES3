// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s943: A WATER CRANK'S LEVEL IS THE PULLER'S, AND THE PEER'S BODY READS IT (OT3-943).
// Tribunal's changeWater_-550_400 (act_h20crank_-550_400, two in Old Mournhold: Forgotten Sewer,
// content water at 0) moves the cell's water with SetWaterLevel: one turn raises it to 400, the
// next lowers it to -550 (50 u/s). On the sim peer the command moved the peer player's cell, not
// the crank's, and with the class table off only the puller's client ran it at all: the peer's
// body of a player standing on the floor the crank drained stayed under the content's water and
// drowned the player (the peer's hp is the player's). DECISIONS-V2 OT3-943: the level is the
// puller's character's; their client declares it (ownwater.lua CellWater), the server hands it to
// the peer for that avatar alone (AvatarWater), and the engine reads it for that body's water.
// What it proves:
//   1. A turns the crank twice (activate:, the hand's own activation): A's client water goes to 400,
//      then to -550 (the ownWater mirror, what A's engine shows). B's stays at 0 throughout.
//   2. The peer says A's avatar's own water is -550 ("[mp] avatar #A own water: -550"), and never
//      gives B's avatar anything but the content's 0.
//   3. A stands on the east door landing (7490,3443,-431): dry for A at -550, 431 u under the
//      content's water. For HOLD_S A's avatar is never submerged on the peer (no "submerged"
//      probe line for it), A's peer health does not fall and A does not die.
//   4. B (who turned nothing) stands on the same landing for B_WET_S: B's own client has it under
//      water, and the peer's body of B is submerged there too (a "submerged" line for B's avatar):
//      B's water was never A's.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - "Old Mournhold: Forgotten Sewer" is a valid ?start= cell and the managed peer holds it;
//   - (-354,181,805) and (7490,3443,-431) are floors (door landings, cell-water.json arrivals),
//     reachable by snapto in the cell; activate: finds the crank nearest the first (362,4452,572);
//   - each turn completes while A stands 4300 u away (the script keys on OnActivate and frames,
//     not distance).
// RETAIL DATA (Morrowind + Tribunal) + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { srvEvents } from './_phase.mjs';
import { barsOf, toughen } from './_journey.mjs';
import { snapTo } from './_dayone.mjs';
import { skipped, pair } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

const START = 'Old Mournhold: Forgotten Sewer';
const KEY = START.toLowerCase();
const CRANK = 'act_h20crank_-550_400';
const HIGH_DRY = { x: -354, y: 181, z: 805 }; // a door landing above every level the crank sets
const EAST = { x: 7490, y: 3443, z: -431 }; // a door landing: dry at -550, under 0
const CONTENT = 0; // Tribunal.esm CELL "Old Mournhold: Forgotten Sewer" water
const HOLD_S = 60; // three of the peer's 20 s breaths
const B_WET_S = 14; // under the 20 s breath: B does not drown, and the 10 s probe sees it once

const ownWater = async (c) => {
  const m = /^(.*)\|(-?\d+)$/.exec(String(await c.eval('window.omw.state.ownWater||""')));
  return m ? { key: m[1], level: Number(m[2]) } : null;
};
const ownWaterIs = (level) => `(function(){var m=/\\|(-?\\d+)$/.exec(String(window.omw.state.ownWater||""));return !!m&&Number(m[1])===${level};})()`;
const text = (e) => String(e.text ?? '');

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const { a, b } = await pair(ctx, 'wat', START);
  // The ?start= spot of the Forgotten Sewer is under its content water: out of it FIRST. The first
  // run (sweep c2ab0bde) waited for the holder and toughened before the snap, and both avatars
  // drowned on the peer (breath 0, then hp) inside 25 s, respawning outside the cell.
  for (const c of [a, b]) await snapTo(ctx, c, HIGH_DRY, { cell: START, within: 200, what: 'the high door landing (dry at every level)' });
  for (const c of [a, b]) {
    await c.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 180_000, `${c.name}: "${START}" has a holder (the managed peer)`);
    const max = await toughen(ctx, c, 3);
    if (max > 0) await c.cmd(`sethp:${max}`);
    await snapTo(ctx, c, HIGH_DRY, { cell: START, within: 200, what: 'the high door landing, after the toughen' });
  }
  const idA = String(await a.eval('window.omw.state.playerId'));
  const idB = String(await b.eval('window.omw.state.playerId'));
  for (const c of [a, b]) await c.waitFor(ownWaterIs(CONTENT), 30_000, `${c.name}'s client says the sewer's content water (${CONTENT}) on entry`);
  const since = new Date().toISOString();

  // 1. A turns the crank: up to 400, then down to -550.
  await a.cmd(`activate:${CRANK}`);
  await a.waitFor(ownWaterIs(400), 90_000, 'A\'s water rose to 400 after the first turn');
  assert.deepEqual(await ownWater(b), { key: KEY, level: CONTENT }, 'B\'s water moved with A\'s crank');
  await ctx.sleep(2_000);
  await a.cmd(`activate:${CRANK}`);
  await a.waitFor(ownWaterIs(-550), 120_000, 'A\'s water fell to -550 after the second turn');
  assert.deepEqual(await ownWater(b), { key: KEY, level: CONTENT }, 'B\'s water moved with A\'s crank');
  ctx.log(`A's client water -550, B's ${CONTENT}`);

  // 2. The peer gives A's avatar A's water, and B's only B's.
  await ctx.sleep(3_000);
  const peer = () => srvEvents(ctx, 'simpeer.output').filter((e) => String(e.ts ?? '') >= since);
  const ownLines = (id) => peer().filter((e) => text(e).includes(`avatar #${id} own water:`));
  const lastA = ownLines(idA).at(-1);
  assert.ok(lastA && /own water: -550 /.test(text(lastA)), `the peer never set A's avatar's water to A's -550 (last: ${lastA ? text(lastA) : 'none'})`);
  for (const e of ownLines(idB)) {
    assert.ok(new RegExp(`own water: (${CONTENT}|cleared) `).test(text(e)), `the peer gave B's avatar a water B never had: ${text(e)}`);
  }

  // 3. A on the drained floor: dry on A's client, never submerged on the peer.
  const startA = await barsOf(a);
  const heldSince = new Date().toISOString();
  await snapTo(ctx, a, EAST, { cell: START, within: 300, what: 'the east door landing (dry at -550, under the content\'s 0)' });
  let low = Infinity, curA = startA;
  const t0 = Date.now();
  while (Date.now() - t0 < HOLD_S * 1000) {
    await ctx.sleep(5_000);
    curA = (await barsOf(a)) || curA;
    const p = JSON.parse(await a.eval('window.omw.state.pose||"null"'));
    if (p) low = Math.min(low, p.z);
    ctx.log(`t+${Math.round((Date.now() - t0) / 1000)}s A peer ${curA?.c}/${curA?.b} at z ${p ? p.z.toFixed(0) : '?'}`);
  }
  assert.ok(low > -550, `A's own client went under its own water (z ${low.toFixed(0)} below -550): not what this measures`);
  const subA = peer().filter((e) => String(e.ts ?? '') >= heldSince && text(e).includes(`avatar #${idA} submerged:`));
  assert.equal(subA.length, 0, `A's avatar was submerged on the peer while A stood dry on its own lowered water: ${subA.map(text).slice(-3).join(' || ')}`);
  assert.ok(startA && curA && startA.c - curA.c <= 2, `A lost ${startA && curA ? startA.c - curA.c : '?'} health on the peer standing dry (${JSON.stringify(startA)} -> ${JSON.stringify(curA)})`);
  const deaths = srvEvents(ctx, 'player.death').filter((e) => e.name === a.name && String(e.ts ?? '') >= since);
  assert.equal(deaths.length, 0, `A died standing dry: ${JSON.stringify(deaths.at(-1))}`);

  // 4. B on the same landing: under B's own (content) water, and so is B's body on the peer.
  const wetSince = new Date().toISOString();
  await snapTo(ctx, b, EAST, { cell: START, within: 300, what: 'the east door landing (under B\'s water)' });
  await ctx.sleep(B_WET_S * 1000);
  const pB = JSON.parse(await b.eval('window.omw.state.pose||"null"'));
  const subB = peer().filter((e) => String(e.ts ?? '') >= wetSince && text(e).includes(`avatar #${idB} submerged:`));
  await snapTo(ctx, b, HIGH_DRY, { cell: START, within: 200, what: 'back on the high landing' });
  assert.ok(pB && pB.z < CONTENT, `B's client did not stand under its water at the east landing (z ${pB ? pB.z.toFixed(0) : '?'})`);
  assert.ok(subB.length > 0, 'B\'s avatar was not submerged on the peer where B\'s own client stood under the content\'s water: B got A\'s lowered water');
  ctx.log(`PASS: A's crank moved A's water only (-550; B ${CONTENT}); A's avatar stood dry ${HOLD_S} s at z ${EAST.z} (peer ${curA.c}/${curA.b}); B's was submerged there (${subB.length} probe line(s))`);
}
