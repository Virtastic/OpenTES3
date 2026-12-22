// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1932: A PARTY FRIEND WHO STANDS IN THE WAY DOES NOT SHUT IT (OT3-2231; OT3-1063 finding 688).
//
// Players do not block players ([rules] playerCollision off). A stranger's copy was phase-tagged for
// that; a party friend's was left solid on our screen, so a friend in a doorway shut the doorway for
// exactly the people who play with them. No doorway is needed to see it: a body that blocks can be
// slid past, but never walked through.
//   Leg 1, no party (the control): B stands still, A walks straight at B and on. A's path passes
//     within THROUGH_U of B's middle and ends beyond B.
//   Leg 2, the two are a party: the same.
//   Leg 3: B has not moved, on their own screen (nobody is pushed).
// Two solid bodies keep their middles at least 56 u apart (half extents 29 and 28).
// RETAIL DATA + managed peer + TEST_HOOKS (snapto:, face:, walk:, social:). Unrun at commit time.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: SPOT is level and free of townsfolk for 400 u to the east.
import assert from 'node:assert/strict';
import { partyUp, seydaPair } from './_phase.mjs';
import { skipped } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
export const SPOT = { x: -15000, y: -67712, z: 200 }; // the shore west of Seyda Neen (s1339, s1607)
export const START_U = 160, THROUGH_U = 40, BEYOND_U = 60, PUSH_U = 24;

const posOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.pose||"null"')) || 'null');
const flat = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

/** Of a walk east past `at`: how near its straight pieces came to the middle, and how far beyond it ended. */
export function passed(track, at) {
  let near = Infinity;
  for (let i = 1; i < track.length; i++) {
    const p = track[i - 1], q = track[i], dx = q.x - p.x, dy = q.y - p.y, l2 = dx * dx + dy * dy;
    const t = l2 > 0 ? Math.min(1, Math.max(0, ((at.x - p.x) * dx + (at.y - p.y) * dy) / l2)) : 0;
    near = Math.min(near, flat({ x: p.x + t * dx, y: p.y + t * dy }, at));
  }
  return { near, beyond: track.length ? track.at(-1).x - at.x : -Infinity };
}

async function walkThrough(ctx, a, at, what) {
  await a.cmd(`snapto:${Math.round(at.x - START_U)},${Math.round(at.y)},${Math.round(at.z + 8)}`);
  await ctx.sleep(3_000);
  await a.cmd(`face:${Math.round(at.x + 3000)},${Math.round(at.y)},${Math.round(at.z + 100)}`);
  await ctx.sleep(500);
  const track = [await posOf(a)];
  await a.cmd('walk:0,1,4000');
  for (const end = Date.now() + 6_000; Date.now() < end;) { await ctx.sleep(100); const p = await posOf(a); if (p) track.push(p); }
  const r = passed(track, at);
  ctx.log(`${what}: nearest ${Math.round(r.near)} u to B's middle, ended ${Math.round(r.beyond)} u beyond (${track.length} poses)`);
  assert.ok(r.beyond > BEYOND_U && r.near < THROUGH_U, `${what}: B stood in A's way (nearest ${Math.round(r.near)} u, ended ${Math.round(r.beyond)} u beyond)`);
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const [a, b] = await seydaPair(ctx, ['fw-a', 'fw-b']);
  await b.cmd(`snapto:${SPOT.x},${SPOT.y},${SPOT.z}`);
  await ctx.sleep(4_000);
  const at = await posOf(b);
  assert.ok(at && flat(at, SPOT) < 300, `B stands at the spot (${JSON.stringify(at)})`);
  await walkThrough(ctx, a, at, 'no party');
  await partyUp(ctx, a, [[b, 'fw-b']]);
  await ctx.sleep(2_000); // the bodies' tags are set twice a second (ghosts.lua syncBodies)
  await walkThrough(ctx, a, at, 'party');
  const now = await posOf(b);
  assert.ok(flat(now, at) < PUSH_U, `B was pushed ${Math.round(flat(now, at))} u`);
  ctx.log('ok: nobody is shut out by a friend who stands in the way, and nobody is pushed');
}
