// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s880 (OT3-744): PARTY MEMBERS ON THE MAP. player.lua turns each PartyUpdate (2 s) into map
// markers (partymap.lua -> mp.setPartyMarkers); the engine draws them on the HUD minimap and the
// map window's local map (same interior, or any exterior) and on the world map (exteriors), and
// notes what each view drew. player.lua mirrors that once a second as omw.state.partymapDrawn:
// { minimap|map|global: { cellPx, markers: [{name, dx, dy}] } }, dx/dy = the marker's centre
// minus the player arrow's, in pixels. Exterior local maps are 8192 u per cellPx pixels, y down.
// The world map has no cell scale (cellPx 0): only its markers' presence is judged.
//   1. A, B and C form a party; B stands 700 u east of A: A's minimap marks B there (+-4 px).
//   2. B walks 1500 u north: within one PartyUpdate (plus the 1 s mirror) the marker follows.
//   3. A opens the map window (uimode:map, a test hook): its local map marks B at the same
//      offset in its own scale, and the world map marks B too.
//   4. C leaves the party: C's minimap marker goes, B's stays; reopened, the map window and the
//      world map have dropped C too (a closed window draws nothing, so its mirror waits for it).
//   5. B logs out (the browser closes): B's marker goes; A's names list is empty.
// RETAIL DATA + an engine baked with TEST_HOOKS=1 (snapto:, uimode:map). WRITTEN WITHOUT A HARNESS RUN.
// Not covered here: a member in the same interior (partyMarkerInCell; the Lua runner checks the wiring).
import assert from 'node:assert/strict';
import { partyUp } from './_phase.mjs';
import { poseOf, partySizeExpr } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
export const serverRules = `
[content]
enforce = "off"
`;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const STEP = 30_000;
const UPDATE = 8_000; // one PartyUpdate (2 s) + the 1 s mirror + the 4 Hz map pass, with margin
const TOL_PX = 4;

const drawnOf = async (c) => JSON.parse(String(await c.eval("window.omw.state.partymapDrawn||'{}'")));
const namesOf = async (c) => JSON.parse(String(await c.eval("window.omw.state.partymapMarkers||'[]'")));
const markerIn = (drawn, view, who) => ((drawn[view] && drawn[view].markers) || []).find((m) => String(m.name).toLowerCase().startsWith(who));

/** Wait until `pred(drawn)` holds on A's mirror; the last mirror goes in the error. */
async function untilDrawn(ctx, c, pred, what, timeoutMs = UPDATE) {
  const until = Date.now() + timeoutMs;
  let last = {};
  while (Date.now() < until) {
    last = await drawnOf(c);
    if (pred(last)) return last;
    await ctx.sleep(250);
  }
  throw new Error(`timeout (${timeoutMs} ms): ${what}; partymapDrawn ${JSON.stringify(last)}`);
}
/** The marker sits where the world offset (wx, wy) puts it at this view's scale. */
const at = (drawn, view, who, wx, wy) => {
  const m = markerIn(drawn, view, who);
  const px = drawn[view] && drawn[view].cellPx;
  if (!m || !(px > 0)) return false;
  return Math.abs(m.dx - (wx * px) / 8192) <= TOL_PX && Math.abs(m.dy + (wy * px) / 8192) <= TOL_PX;
};

export default async function run(ctx) {
  const [a, b, c] = await Promise.all([ctx.launchClient('s880a', '', BOOT), ctx.launchClient('s880b', '', BOOT),
    ctx.launchClient('s880c', '', BOOT)]);
  for (const x of [a, b, c]) await x.waitFor('window.omw.state.state === "Joined"', 300_000, `${x.name} joined`);
  await partyUp(ctx, a, [[b, 's880b'], [c, 's880c']]);

  // 1. B 700 u east of A, C 400 u west: the minimap marks both, B at its offset.
  const pa = await poseOf(a);
  await b.cmd(`snapto:${Math.round(pa.x + 700)},${Math.round(pa.y)},${Math.round(pa.z + 8)}`);
  await c.cmd(`snapto:${Math.round(pa.x - 400)},${Math.round(pa.y)},${Math.round(pa.z + 8)}`);
  let d = await untilDrawn(ctx, a, (x) => at(x, 'minimap', 's880b', 700, 0) && markerIn(x, 'minimap', 's880c'),
    "A's minimap marks B 700 u east and marks C", STEP);
  ctx.log(`minimap, B east: ${JSON.stringify(d.minimap)}`);
  assert.deepEqual((await namesOf(a)).map((n) => String(n).toLowerCase().slice(0, 5)).sort(), ['s880b', 's880c']);

  // 2. B walks north: the marker follows within one PartyUpdate.
  await b.cmd(`snapto:${Math.round(pa.x + 700)},${Math.round(pa.y + 1500)},${Math.round(pa.z + 8)}`);
  const t0 = Date.now();
  d = await untilDrawn(ctx, a, (x) => at(x, 'minimap', 's880b', 700, 1500), "B's minimap marker moved 1500 u north");
  ctx.log(`minimap, B north-east after ${Date.now() - t0} ms: ${JSON.stringify(d.minimap)}`);

  // 3. The map window: its local map at its own scale, and the world map.
  await a.cmd('uimode:map');
  d = await untilDrawn(ctx, a, (x) => at(x, 'map', 's880b', 700, 1500) && markerIn(x, 'global', 's880b'),
    "the map window's local map marks B at its offset and the world map marks B", STEP);
  ctx.log(`map window: ${JSON.stringify({ map: d.map, global: d.global })}`);
  await a.screenshot('/tmp/omw-s880-map.png').then((p) => ctx.log(`screenshot: ${p}`), () => null);
  await a.cmd('uimode:off');

  // 4. C leaves the party: C goes from every view that draws, B stays.
  await c.cmd('social:PartyLeave:');
  await c.waitFor(partySizeExpr(0), STEP, 'C is still in the party after PartyLeave');
  // The minimap is drawn every frame. The map window is CLOSED here (uimode:off above), and a
  // closed window runs no frame, so its last mirror is stale by design (the 468af73c run read it as
  // "C still marked"); it redraws on opening (MapWindow::onOpen), which is what a player sees.
  d = await untilDrawn(ctx, a, (x) => !markerIn(x, 'minimap', 's880c') && markerIn(x, 'minimap', 's880b'),
    "C's minimap marker went and B's stayed");
  assert.deepEqual((await namesOf(a)).map((n) => String(n).toLowerCase().slice(0, 5)), ['s880b']);
  await a.cmd('uimode:map');
  d = await untilDrawn(ctx, a, (x) => !markerIn(x, 'map', 's880c') && !markerIn(x, 'global', 's880c')
    && markerIn(x, 'map', 's880b') && markerIn(x, 'global', 's880b'), 'the reopened map window and world map dropped C and kept B');
  await a.cmd('uimode:off');

  // 5. B logs out: B's marker goes.
  b.close();
  d = await untilDrawn(ctx, a, (x) => !markerIn(x, 'minimap', 's880b'), "B's marker went when B logged out", STEP);
  assert.deepEqual(await namesOf(a), [], 'A still hands the engine a marker for a member who logged out');
  ctx.log('PASS: party members are marked on the minimap, the map window and the world map at their position, follow a move within one PartyUpdate, and go on leaving the party or logging out');
  c.close();
  a.close();
}
