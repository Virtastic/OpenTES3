// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1680: A WALKER ON THE PEER GOES ROUND AN ACTOR STANDING IN ITS ROAD (OT3-1063 findings 292/293,
// OT3-1740, OT3-1741).
//
// Proof 13b, s1570 try 1: vilamon, on AiTravel along Ebonheart's causeway, stood 50 s 63 u from the
// Imperial Templar who stands on that causeway (Morrowind.esm 1,-13, "imperial templar_ebon" at
// 11662,-100693,1349), pressed between the guard and the parapet. The peer ran with
// `NPCs avoid collisions = false`. It now runs with avoidance and give-way on, and never steers an
// avatar or a puppet (292), and only round actors of the walker's own phase and room (293).
//   Leg 1, the templar: A sends a quest-free NPC from the causeway's east end (EAST) to its west end
//     (WEST) with an AiTravel order (s1570's verb; the escort verb waits on the player and would time
//     the bots, not the walker). The route passes the templar. It must arrive on A's and B's screens
//     within ROUTE_MS, and never stand STUCK_MS within NEAR_U of the templar.
//   Leg 2, a friend's AFK avatar: B parks on ex_imp_bridge_01 (BRIDGE, the narrowest point of the
//     road, a doorway in all but name) and stays idle. The same NPC follows A (follow verb); A steps
//     west past B to BEYOND. The follower must reach A (within FOLLOW_U) within FOLLOW_MS and never
//     stand STUCK_MS within NEAR_U of B. B's avatar must not move (292: an avatar is never steered).
// RETAIL DATA + sim peer, peer built with 67d71d1b2 and OT3-1741. Unrun at commit time.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the templar stands at its ESM spot when the peer holds
// 1,-13; the bridge is the walkway s1570's walkers used (10714 at z ~1332); an idle avatar is an
// actor that blocks a walker on the peer (it is: physics, phasefilter.hpp, blocks NPC vs avatar).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pickUntil } from './_probe.mjs';
import { BOOT, RETAIL, srvEvents } from './_phase.mjs';

export const timeoutMs = 20 * 60_000;
export const CELL = '1,-13';
export const TEMPLAR = { id: 'imperial templar_ebon', x: 11662, y: -100693, z: 1349 };
export const EAST = { x: 12400, y: -100635, z: 1332 };
export const WEST = { x: 10450, y: -100645, z: 1332 };
export const BRIDGE = { x: 10714, y: -100650, z: 1332 };
export const BEYOND = { x: 10450, y: -100645, z: 1332 };
export const ROUTE_MS = 90_000, FOLLOW_MS = 60_000, STUCK_MS = 15_000, STUCK_U = 48;
export const NEAR_U = 300, ARRIVED_U = 200, FOLLOW_U = 230, AVATAR_DRIFT_U = 48;
const WALKER = 'maline masolaude'; // walked this causeway end to end in s1570's passing run
const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
const posOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.pose||"null"')) || 'null');
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const snap = (c, p) => c.cmd(`snapto:${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z + 8)}`);

/** The first STUCK_MS window, within NEAR_U of `blocker` and away from `dest`, in which the walker
 *  moved less than STUCK_U; or null. */
export function wedged(track, blocker, dest, arrived = ARRIVED_U) {
  for (let i = 0; i < track.length; i++) {
    if (dist2(track[i], dest) <= arrived || dist2(track[i], blocker) > NEAR_U) continue;
    for (let j = i + 1; j < track.length; j++) {
      if (Math.hypot(track[j].x - track[i].x, track[j].y - track[i].y) >= STUCK_U) break;
      if (track[j].t - track[i].t >= STUCK_MS) return track[j];
    }
  }
  return null;
}

function phaseRecords(ctx) {
  const ids = new Set();
  const dir = ctx.phaseTablesEnv?.OMW_PHASE_TABLES;
  if (!dir) return ids;
  const all = JSON.parse(readFileSync(join(dir, 'phase-refs.json'), 'utf8'));
  for (const cell of Object.values(all)) for (const row of Object.values(cell ?? {})) if (row?.id) ids.add(String(row.id).toLowerCase());
  return ids;
}

async function talk(ctx, a, rec, verb) {
  await a.cmd(`dlg:${rec}`);
  await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 15_000, `the dialogue lock on "${rec}" was granted`);
  await a.waitFor('window.omw.state.uiMode === "Dialogue"', 15_000, `"${rec}" opened a Dialogue window`);
  await ctx.sleep(500);
  await a.cmd(verb);
  await a.cmd('dlg:release');
  await ctx.sleep(2_000);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(CELL)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: CELL };
  const [a, b] = await Promise.all([ctx.launchClient('wk-a', '', boot), ctx.launchClient('wk-b', '', boot)]);
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors`);

  const forks = phaseRecords(ctx);
  const ok = (pa, pb, r) => r !== 'player' && pb[r] && !pa[r].dead && !pa[r].guard
    && !forks.has(r.toLowerCase()) && !/rat|scrib|cliff|kwama|mudcrab|slaughterfish/.test(r);
  const { found: rec, probes: [pa] } = await pickUntil(ctx, () => Promise.all([probeOf(a), probeOf(b)]),
    (pa, pb) => (pa[WALKER] && ok(pa, pb, WALKER) ? WALKER : Object.keys(pa).find((r) => ok(pa, pb, r))));
  assert.ok(rec, `need a living non-guard NPC both see in ${CELL} that no quest names`);
  const templar = Object.entries(pa).find(([r]) => r.toLowerCase() === TEMPLAR.id)?.[1] ?? TEMPLAR;
  ctx.log(`walker "${rec}"; templar at ${Math.round(templar.x)},${Math.round(templar.y)},${Math.round(templar.z)}`);

  // Put the walker at the east end first (a travel order, unchecked), then the timed leg west.
  await snap(a, { ...pa[rec], x: pa[rec].x + 80 });
  await talk(ctx, a, rec, `travel:${rec}:${EAST.x},${EAST.y},${EAST.z}`);
  await a.waitFor(`(()=>{const g=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}];return g&&Math.hypot(g.x-(${EAST.x}),g.y-(${EAST.y}))<${ARRIVED_U};})()`, 4 * 60_000, `"${rec}" reached the causeway's east end`);
  const forked = srvEvents(ctx, 'actor.follow_claim', 1e9).find((e) => e.from === a.name && e.by === 'fork');
  assert.ok(!forked, `"${rec}" forked for A: the pick must leave phase-relevant NPCs out`);

  // Leg 1: past the templar.
  await snap(a, { ...EAST, x: EAST.x + 80 });
  await talk(ctx, a, rec, `travel:${rec}:${WEST.x},${WEST.y},${WEST.z}`);
  const t0 = Date.now(), track = [];
  let dA = Infinity, dB = Infinity;
  while (Date.now() - t0 < ROUTE_MS) {
    const [qa, qb] = await Promise.all([probeOf(a), probeOf(b)]);
    if (qa[rec]) { track.push({ t: Date.now(), ...qa[rec] }); dA = dist2(qa[rec], WEST); }
    if (qb[rec]) dB = dist2(qb[rec], WEST);
    const w = wedged(track, templar, WEST);
    assert.ok(!w, `leg 1: "${rec}" stood ${STUCK_MS / 1000} s at ${Math.round(w?.x)},${Math.round(w?.y)}, ${Math.round(dist2(w ?? templar, templar))} u from the templar (finding 292 back?)`);
    if (dA < ARRIVED_U && dB < ARRIVED_U) break;
    await ctx.sleep(1_000);
  }
  ctx.log(`leg 1: ${Math.round((Date.now() - t0) / 1000)} s; ${Math.round(dA)} u on A, ${Math.round(dB)} u on B`);
  assert.ok(dA < ARRIVED_U && dB < ARRIVED_U, `leg 1: "${rec}" did not pass the templar to the west end within ${ROUTE_MS / 1000} s (A ${Math.round(dA)} u, B ${Math.round(dB)} u)`);

  // Leg 2: a friend's idle avatar on the bridge; the walker follows A past it.
  await snap(b, BRIDGE);
  await ctx.sleep(3_000);
  const bAt = await posOf(b);
  // Within 800 u of BEYOND: past that the peer carries a follower to its leader and nobody walks past B.
  const start = { x: 11200, y: -100650, z: 1332 };
  await snap(a, start);
  await talk(ctx, a, rec, `travel:${rec}:${start.x},${start.y},${start.z}`);
  // It must stand EAST of B before it follows, or leg 2 is over before it has passed anybody. On its way there it
  // passes B once too.
  let dS = Infinity;
  for (const until = Date.now() + 90_000; dS >= ARRIVED_U && Date.now() < until; await ctx.sleep(1_000)) {
    const q = (await probeOf(a))[rec];
    if (q) dS = dist2(q, start);
  }
  assert.ok(dS < ARRIVED_U, `leg 2: "${rec}" never got past B's idle avatar to the spot it follows from within 90 s (${Math.round(dS)} u off)`);
  await talk(ctx, a, rec, `follow:${rec}`);
  await snap(a, BEYOND);
  const t1 = Date.now(), track2 = [];
  let dF = Infinity;
  while (Date.now() - t1 < FOLLOW_MS) {
    const qa = await probeOf(a);
    if (qa[rec]) { track2.push({ t: Date.now(), ...qa[rec] }); dF = dist2(qa[rec], BEYOND); }
    const w = wedged(track2, bAt, BEYOND, FOLLOW_U);
    assert.ok(!w, `leg 2: the follower "${rec}" stood ${STUCK_MS / 1000} s at ${Math.round(w?.x)},${Math.round(w?.y)} behind B's idle avatar`);
    if (dF < FOLLOW_U) break;
    await ctx.sleep(1_000);
  }
  ctx.log(`leg 2: ${Math.round((Date.now() - t1) / 1000)} s; follower ${Math.round(dF)} u from A`);
  assert.ok(dF < FOLLOW_U, `leg 2: "${rec}" never got past B's idle avatar to A within ${FOLLOW_MS / 1000} s (${Math.round(dF)} u)`);
  const bNow = await posOf(b);
  assert.ok(dist2(bNow, bAt) < AVATAR_DRIFT_U, `B's idle avatar moved ${Math.round(dist2(bNow, bAt))} u: the peer steered an avatar (292 says never)`);
  ctx.log(`ok: "${rec}" passed the causeway templar and B's idle avatar`);
}
