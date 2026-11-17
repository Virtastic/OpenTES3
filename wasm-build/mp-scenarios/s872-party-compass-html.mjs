// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s872 (OT3-120): THE PARTY COMPASS RENDERS FOR A PARTY, IN A BROWSER. The page's #omw-compass
// strip (index.html renderParty, OT3-114/120) draws each party member in our cell at its bearing
// relative to where we face, with the distance in metres, from the server's 2 s PartyUpdate and
// our own pose mirror. partycompass.test.ts runs the extracted math; nothing showed it drawn.
//   1. A and B form a party. A's strip is on and on screen (not the visually hidden copy the
//      engine-GUI compass of OT3-296 leaves for screen readers: that setting is off here).
//   2. B stands 700 u east of A and A faces north: B's marker is right of centre (pct > 60),
//      labelled with B's name and ~10 m.
//   3. A faces B: the marker moves to the centre (|pct - 50| < 10).
//   4. A faces south: B, due east, is now 90 degrees to A's left: the marker at the left end.
//   5. B goes to another exterior cell (-2,-7): the marker goes (another cell is frame-only), the strip stays.
// A screenshot of A's view after step 2 goes to /tmp/omw-s872-compass.png for the human look.
// RETAIL DATA + an engine baked with TEST_HOOKS=1 (snapto:, face:). WRITTEN WITHOUT A HARNESS RUN.
import assert from 'node:assert/strict';
import { partyUp } from './_phase.mjs';
import { poseOf } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
export const serverRules = `
[content]
enforce = "off"
`;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const STEP = 30_000;
const AWAY = { cell: '-2,-7', x: -12500, y: -53100, z: 512 }; // s198's spot north of Seyda Neen

/** A's markers: [{text, pct}] read off the strip's DOM. */
const marks = async (c) => JSON.parse(String(await c.eval(`JSON.stringify(Array.prototype.map.call(
  document.querySelectorAll('#omw-compass .mk'), function(e){ return { text: e.textContent, pct: parseFloat(e.style.left) }; }))`)));
async function markOf(ctx, c, prefix, pred, what, timeoutMs = 20_000) {
  const until = Date.now() + timeoutMs;
  let last = [];
  while (Date.now() < until) {
    last = await marks(c);
    const m = last.find((x) => x.text.replace(/^[◀▶]/, '').toLowerCase().startsWith(prefix));
    if (m && pred(m)) return m;
    await ctx.sleep(500);
  }
  throw new Error(`timeout: ${what}; markers ${JSON.stringify(last)}`);
}

export default async function run(ctx) {
  const [a, b] = await Promise.all([ctx.launchClient('s872a', '', BOOT), ctx.launchClient('s872b', '', BOOT)]);
  for (const c of [a, b]) await c.waitFor('window.omw.state.state === "Joined"', 300_000, `${c.name} joined`);
  await partyUp(ctx, a, [[b, 's872b']]);

  // 1. The strip is on and visible.
  await a.waitFor("document.getElementById('omw-compass').classList.contains('on')", STEP, "A's compass strip is on");
  const box = JSON.parse(String(await a.eval(`(function(){ var r = document.getElementById('omw-compass').getBoundingClientRect();
    return JSON.stringify({ w: r.width, h: r.height, hud: document.body.classList.contains('omw-hud-compass') }); })()`)));
  assert.ok(box.w > 100 && box.h > 10 && !box.hud, `the compass strip is not on screen: ${JSON.stringify(box)}`);

  // 2. B east, A facing north.
  const pa = await poseOf(a);
  await b.cmd(`snapto:${Math.round(pa.x + 700)},${Math.round(pa.y)},${Math.round(pa.z + 8)}`);
  await a.cmd(`face:${Math.round(pa.x)},${Math.round(pa.y + 2000)},${Math.round(pa.z + 100)}`);
  const east = await markOf(ctx, a, 's872b'.slice(0, 5), (m) => m.pct > 60, "B's marker right of centre with A facing north");
  ctx.log(`B east of A, A north: ${JSON.stringify(east)}`);
  const metres = Number((/(\d+)m$/.exec(east.text) || [])[1]);
  assert.ok(metres >= 7 && metres <= 13, `the marker should read about 10 m: ${east.text}`);
  await a.screenshot('/tmp/omw-s872-compass.png').then((p) => ctx.log(`screenshot: ${p}`), () => null);

  // 3. A faces B: the marker centres.
  const pb = await poseOf(b);
  await a.cmd(`face:${Math.round(pb.x)},${Math.round(pb.y)},${Math.round(pb.z + 100)}`);
  const ahead = await markOf(ctx, a, 's872b'.slice(0, 5), (m) => Math.abs(m.pct - 50) < 10, "B's marker centred with A facing B");
  ctx.log(`A facing B: ${JSON.stringify(ahead)}`);

  // 4. A faces south: B behind-right, pinned to the right edge with the arrow.
  await a.cmd(`face:${Math.round(pa.x)},${Math.round(pa.y - 2000)},${Math.round(pa.z + 100)}`);
  // Facing south (yaw PI), east (+x) is to A's LEFT: bearing atan2(700, 0) - PI = -PI/2 exactly,
  // so the marker sits at the left end (pct 4) on the edge of "behind".
  const south = await markOf(ctx, a, 's872b'.slice(0, 5), (m) => m.pct < 10, "B's marker at the left end with A facing south");
  ctx.log(`A facing south: ${JSON.stringify(south)}`);

  // 5. B leaves the cell: no marker (other cell = frame only); the strip stays on.
  await b.cmd(`snapto:${AWAY.x},${AWAY.y},${AWAY.z}`); // snapto crosses exterior cells (s198)
  await b.waitFor(`String(window.omw.state.cell||'') === ${JSON.stringify(AWAY.cell)}`, 60_000, `B is in ${AWAY.cell}`);
  const until = Date.now() + 20_000;
  let left = await marks(a);
  while (left.length > 0 && Date.now() < until) { await ctx.sleep(500); left = await marks(a); }
  assert.deepEqual(left, [], `a member in another cell still has a compass marker: ${JSON.stringify(left)}`);
  assert.equal(await a.eval("document.getElementById('omw-compass').classList.contains('on')"), true, 'the strip went off while the party lasts');
  ctx.log('PASS: the party compass draws a member at its bearing and distance, follows A\'s facing, and drops a member who left the cell');
}
