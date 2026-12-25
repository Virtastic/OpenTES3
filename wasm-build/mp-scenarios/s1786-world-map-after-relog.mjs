// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1786: THE WORLD MAP KEEPS THE GROUND YOU WALKED (finding 723). A save game keeps the painted part of the
// world map; online it was blank again at every login, with only the town names on it.
//   1. A stands in Seyda Neen, goes one cell west and comes back: both cells are painted, their pictures sent.
//   2. A logs out and in again: the page asks for its map and gets the pictures back.
//   3. The cell to the west, which A has not entered since the login, has the same picture as before.
//   4. B, a new character, has no picture of it.
//   5. A screenshot of A's map window after the login, for the eye (press World: the ground is painted).
// Needs an engine with the pictures' binding (mp.getWorldMapTile) and, on WebGPU, OT3-2081 (the overlay was
// never painted there): without it step 1 times out, on WebGL2 it does not.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the spot in cell -3,-9 is reachable by snapto; the overlay's copy
// lands within 30 s on the harness.
// RETAIL DATA + TEST_HOOKS (snapto:, maptile:, uimode:map). Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, relog } from './_phase.mjs';
import { STEP, LONG, poseOf } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const HOME = '-2,-9', WEST = '-3,-9';
const WEST_SPOT = '-20000,-69000,400';

/** The world map's picture of a cell on this client, '' while it is not painted. */
async function tileOf(ctx, c, cell) {
  await c.cmd(`maptile:${cell}`);
  await c.waitFor(`String(window.omw.state.mapTile||"").startsWith(${JSON.stringify(cell + '=')})`, STEP, `${c.name} answers maptile:${cell}`);
  return String(await c.eval('window.omw.state.mapTile')).slice(cell.length + 1);
}
const inCell = (cell) => `String(window.omw.state.cell||"") === ${JSON.stringify(cell)}`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  let a = await ctx.launchClient('map-a', '', BOOT);
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', LONG, 'A settled');
  await a.waitFor(inCell(HOME), LONG, 'A is in Seyda Neen');

  // --- 1. there and back.
  const home = await poseOf(a);
  await a.cmd(`snapto:${WEST_SPOT}`);
  await a.waitFor(inCell(WEST), LONG, `A is in ${WEST}`);
  await a.waitFor('Number(window.omw.state.mapTilesOut||"0") >= 1', 90_000, 'the picture of a painted cell went to the server');
  const before = await tileOf(ctx, a, WEST);
  assert.ok(before.length > 0, `cell ${WEST} is not painted on A's world map`);
  await a.cmd(`snapto:${Math.round(home.x)},${Math.round(home.y)},${Math.round(home.z + 20)}`);
  await a.waitFor(inCell(HOME), LONG, 'A is back in Seyda Neen');
  await ctx.sleep(15_000); // the last flush, and the place to log in at

  // --- 2, 3. the login.
  a = await relog(ctx, a, 'map-a', BOOT, { puppets: false });
  await a.waitFor('Number(window.omw.state.mapTilesIn||"0") >= 1', LONG, 'A got the pictures of its map back');
  await a.waitFor(inCell(HOME), STEP, 'A logged in in Seyda Neen');
  assert.equal(await tileOf(ctx, a, WEST), before, `cell ${WEST} is not on the world map as A left it`);

  // --- 4. nobody else's.
  const b = await ctx.launchClient('map-b', '', BOOT);
  await b.waitFor('String(window.omw.state.baselineReady||"") === "1"', LONG, 'B settled');
  assert.equal(await tileOf(ctx, b, WEST), '', "A's ground is on B's map");

  // --- 5. for the eye.
  await a.cmd('uimode:map');
  await ctx.sleep(3_000);
  await a.screenshot('/tmp/omw-s1786-map.png').then((p) => ctx.log(`screenshot: ${p}`), () => null);
  await a.cmd('uimode:off');
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: the ground A had walked was on the world map after a login, and on nobody else\'s');
}
