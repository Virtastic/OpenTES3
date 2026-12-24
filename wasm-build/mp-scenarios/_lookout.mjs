// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// MS_Lookout, for the scenarios that watch Fargoth from Seyda Neen's lighthouse (s184, s2156): lookoutScript's own places,
// and the way up. Library, not a scenario.
import assert from 'node:assert/strict';

export const LOOKOUT = { x: -12090, y: -74375, z: 1152 }; // active_lookout_unique, the lighthouse top
// lookoutScript's AiTravel targets, in order.
export const LEGS = [
  ['tree', { x: -11468.6, y: -71511.5 }],
  ['wall', { x: -11410.6, y: -72057.2 }],
  ['shore', { x: -11809.1, y: -72958.9 }],
  ['tree again', { x: -11869.8, y: -71553.2 }],
  ['pond', { x: -12592.3, y: -71156.0 }],
  ['town', { x: -11296.1, y: -70331.4 }],
  ['his door', { x: -11683.0, y: -67847.4 }],
];
export const ARRIVED = 200; // AiTravel stops within ~64 u; a puppet trails its holder a little
const STEP = 30_000;
export const d2 = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
export const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
/** Where `c`'s own Fargoth stands, or null. For whoever is on the gallery: that is the next cell (-2,-10) and actorProbe lists the
 *  player's own cell only, so s184 never saw him there (12-23). objpose: looks through the nine cells around the player. */
export async function fargothFrom(c) {
  await c.eval("window.omw.state.objPose = null; ''");
  await c.cmd('objpose:fargoth');
  await c.waitFor('typeof window.omw.state.objPose === "string"', 10_000, `${c.name}: objpose answered`);
  const p = String(await c.eval('window.omw.state.objPose')).split('|').map(Number);
  return p.length === 7 && Number.isFinite(p[4]) ? { x: p[4], y: p[5] } : null;
}

/** Where the game puts him (Morrowind.esm): everybody's Fargoth stands there while a watcher's own copy walks. */
export const HOME = { x: -10511, y: -71218 };
/** Whoever walks from HOME to the tree, the wall or the shore crosses this ring; his way over the seven legs never does. */
export const RING = [500, 850];
/** Of readings of his place after a restart: the first that shows him on his way from HOME, or undefined. Readings AT home
 *  say nothing: that is everybody's Fargoth, on the screen until the watcher's own is back. */
export const cameFromHome = (seen) => seen.find((f) => d2(f, HOME) > RING[0] && d2(f, HOME) < RING[1]);
/** How many of the places he has been at, in order, when he had been at `been` before these readings. Whoever looks at his way for a while and
 *  only then waits for the next place waits for one he has passed (s2218 on 65b8c54f: the wall, while the readings were taken). */
export const passed = (seen, been) => seen.reduce((n, f) => (n < LEGS.length && d2(f, LEGS[n][1]) < ARRIVED ? n + 1 : n), been);
/** Reads his place twice a second until stop(), which returns the readings. */
export function keepWatching(ctx, c) {
  const seen = [];
  let on = true;
  const eye = (async () => {
    while (on) {
      const f = await fargothFrom(c).catch(() => null); // the page is between two connections
      if (f) seen.push(f);
      await ctx.sleep(500);
    }
  })();
  return { seen, stop: async () => { on = false; await eye; return seen; } };
}

/** Night on `a`, MS_Lookout at 20, and `a` on the gallery: from here lookoutScript walks Fargoth on its own.
 *  `errand` false: the caller gives MS_Lookout 20 itself, later. */
export async function climb(ctx, a, { errand = true } = {}) {
  // Night: the script waits for GameHour >= 22 (or <= 4). Rest on A to 23:00.
  const hourOf = async () => JSON.parse(await a.eval('window.omw.state.gameTime||"{}"')).gameHour;
  const h0 = await hourOf();
  if (!(h0 >= 22 || h0 <= 4)) await a.cmd(`rest:${(23 - h0 + 24) % 24}`);
  await a.waitFor('(function(h){ return h >= 22 || h <= 4; })(JSON.parse(window.omw.state.gameTime||"{}").gameHour)', 30_000, 'night on A');
  ctx.log(`hour ${h0} -> ${await hourOf()}`);

  // Hrisskar's errand taken (MS_Lookout 20), then stand on the lighthouse.
  if (errand) await a.cmd('quest:ms_lookout:20');
  // snapto's onGround lifts the target onto the LAND and traces down onto whatever stands there:
  // on the gallery itself that is the gallery (the peer followed A to z 1155 on 34ad269c), off
  // its edge it is the ground under the tower. A missed snap gets a tpz straight up and a drop.
  // NOTHING HERE IS TIMED (OT3-595). On 34ad269c every try read a pose from before its own
  // command: the client ran at a few fps in a 2-lane sweep, so 2.5 s after a snapto the mirror
  // still said the spawn (z 87), the tpz meant to lift A by 80 u from the gallery lifted it
  // 1145 u to z 2300, and 4 s later A was still falling (try (0,0): "landed z=2300"); each later
  // try read the last one's fall. Every step now waits for the pose to show it, then for A to
  // stop moving, and the tpz is sized from that settled pose.
  const poseNow = async () => JSON.parse(await a.eval('window.omw.state.pose||"null"'));
  const settled = async (what) => {
    // Still for 3 reads 1.5 s apart (a fall moves z every frame, even at 1 fps).
    let prev = await poseNow(), still = 0;
    const until = Date.now() + 45_000;
    while (still < 3) {
      if (Date.now() > until) throw new Error(`${a.name} never came to rest ${what}: pose ${JSON.stringify(prev)}`);
      await ctx.sleep(1_500);
      const p = await poseNow();
      still = (p && prev && Math.hypot(p.x - prev.x, p.y - prev.y, p.z - prev.z) < 4) ? still + 1 : 0;
      prev = p;
    }
    return prev;
  };
  const dist = (p) => Math.hypot(p.x - LOOKOUT.x, p.y - LOOKOUT.y, p.z - LOOKOUT.z);
  let pa = null, fromLookout = Infinity;
  // A MISSED GALLERY IS A ~1000 u FALL (about 50 health on a fresh character), and the peer's
  // avatar is the body that falls: client health does not protect it. One legal +60 base step
  // (the server's cap: playerstate.ts newBase), then a heal back to full before every try.
  // (OT3-595's rewrite dropped these lines, and the loop's first sethp threw ReferenceError.)
  await a.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', STEP, 'the peer reports the bars of A');
  const hb = String(await a.eval('window.omw.state.selfStats') || '0/0').split('/').map(Number);
  const maxHp = hb[1] + 60;
  await a.cmd(`sethpbase:${maxHp}`);
  await a.waitFor(`Number(String(window.omw.state.selfStats||"0/0").split("/")[1]) >= ${maxHp - 2}`, STEP, `${a.name}'s max rose by one legal step`);
  for (const [ox, oy] of [[0, 0], [0, -96], [96, 0], [-96, 0], [0, 96], [160, 0], [0, 160]]) {
    await a.cmd(`sethp:${maxHp}`);
    await a.waitFor(`Number(String(window.omw.state.selfStats||"0/0").split("/")[0]) >= ${maxHp - 10}`, STEP, `${a.name} at full health before the drop`);
    const tx = LOOKOUT.x + ox, ty = LOOKOUT.y + oy;
    await a.cmd(`snapto:${tx},${ty},${LOOKOUT.z}`);
    await a.waitFor(`(function(p){ return !!p && Math.hypot(p.x - (${tx}), p.y - (${ty})) < 48; })(JSON.parse(window.omw.state.pose||"null"))`,
      STEP, `${a.name}'s pose shows the snapto to (${tx},${ty})`);
    pa = await settled(`after the snapto to (${tx},${ty})`);
    fromLookout = dist(pa);
    ctx.log(`  try (${ox},${oy}): snapto stood A at z=${Math.round(pa.z)}, ${Math.round(fromLookout)} u from the lookout`);
    if (fromLookout < 400) break;
    const g = pa;
    await a.cmd(`tpz:${Math.round(LOOKOUT.z + 80 - g.z)}`);
    // The hop is ~1000 u; a body that missed the gallery is back on the ground within a few
    // frames, so a lift this poll never saw is a miss, not a stuck command.
    await a.waitFor(`(JSON.parse(window.omw.state.pose||"null")||{z:-1e9}).z > ${Math.round(g.z + 300)}`, STEP, `${a.name} lifted by tpz`)
      .catch((e) => ctx.log(`  try (${ox},${oy}): the lift was not seen (${e.message.split('\n')[0]})`));
    pa = await settled(`after the drop at (${tx},${ty})`);
    fromLookout = dist(pa);
    ctx.log(`  try (${ox},${oy}): dropped onto z=${Math.round(pa.z)}, ${Math.round(fromLookout)} u from the lookout`);
    if (fromLookout < 400) break;
  }
  ctx.log(`${a.name} at (${Math.round(pa.x)},${Math.round(pa.y)},${Math.round(pa.z)}), ${Math.round(fromLookout)} u from the lookout`);
  assert.ok(fromLookout < 512, `${a.name} must stand within 512 u of the lookout to start the walk (${Math.round(fromLookout)} u)`);
}
