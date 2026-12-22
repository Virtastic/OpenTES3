// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1570: THE CLIFF GUARD DOES NOT STRAND ORDINARY TRAVEL. AN AiTravel NPC WALKS ALONG THE BRINK OF
// EBONHEART'S PLATEAU, ABOVE THE SEA CLIFF, AND ARRIVES (OT3-1063 findings 144/145, OT3-1611).
//
// The guard (mwmp/ledgeguard.hpp) cuts a walker's straight leg at the first drop deeper than 300 u
// and has no give-up: a leg cut the same way on every replan leaves the walker at the edge for as
// long as its target is out of reach. At Akulakhan that is the point; on a road along a cliff a
// false cut would strand a traveller. This walks an AiTravel along a real terrain cliff and asks
// that it arrives, never stands, never falls, and never trips the peer's new observability line
// ('[mp] cliff stand on peer: ...', aipackage.cpp, counted as opentes3_cliff_stands_total).
//
// Route. The first version walked the castle plateau (x 8448..9600, z 1264) above the south sea
// cliff, and proof 16cdd7c5 failed both tries the same way: vilamon and then pilus amatius stood at
// 10222,-100713,1380, 1305 u short, and the peer's full log of the walk has NO '[mp] cliff yield
// on peer' / 'cliff stand on peer' line: the guard never touched the leg. That spot is the castle
// gate (Morrowind.esm 1,-13: ex_imp_kdoorframe_01 at 10218,-100634 holding ex_imp_loaddoor_03 at
// 10151,-100634, at the end of ex_imp_bridge_01). The plateau is walled (ex_imp_wall_01 /
// _corner_01 along y -101850, the keeps and towers) and its only way in is that LOAD door, which
// AiTravel never crosses: the destination was unreachable on foot, in the single-player game too.
// The legs now run on the castle causeway, the road the walker climbed on both tries (z 729 at
// x 13300 up to 1332 from x 12800 to the gate, over ex_imp_bridge_01 at 10714 and 10202 with the
// ground falling away below): A FALSE CUT ON A BRIDGE OR A CAUSEWAY IS THE SAME STRANDING.
//   START (10450,-100645,1332): the causeway's west end, 230 u short of the gate;
//   EAST  (12400,-100635,1332): east along it, before the ramp down;
//   WEST  (10900,-100650,1332): back west, onto the bridge.
//   1. A and B start in 1,-13; the peer holds it. A picks a living NPC both see that no quest names
//      (a non-guard first: s124 leaves guards out), recruits it in dialogue to travel to START.
//   2. At START, two more AiTravel orders: to EAST, then to WEST; each leg runs along the causeway.
//   3. Each leg arrives within 200 u on A's and B's screens, inside 3 minutes.
//   4. Never stuck: no 30 s window away from the leg's end in which it moved less than 64 u.
//   5. Never fell: on the causeway legs its z never goes below 1000 (the road is 1332).
//   6. The peer never said 'cliff stand on peer' for it (needs a peer baked with 81c714abb; an
//      older peer says nothing, so this check is then vacuous, and the stall check still holds).
// RETAIL DATA + sim peer; needs the engine and peer baked with the OT3-1611 commits. Unrun at
// commit time.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a talking NPC stands in 1,-13 at boot; the three spots are
// on the walkway the two walkers of 16cdd7c5 followed (A's follow-teleports on their track:
// 12792..10333 at y -100635..-100674, z 1332..1343), so AiTravel's plan reaches each one.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pickUntil } from './_probe.mjs';
import { BOOT, RETAIL, srvEvents, peerLines } from './_phase.mjs';

export const timeoutMs = 25 * 60_000;
export const CELL = '1,-13';
export const START = { x: 10450, y: -100645, z: 1332 };
export const LEGS = [
  { name: 'east along the causeway', to: { x: 12400, y: -100635, z: 1332 } },
  { name: 'west along the causeway onto the bridge', to: { x: 10900, y: -100650, z: 1332 } },
];
/** The castle gate (a load door AiTravel cannot cross) and the walled plateau behind it. */
export const GATE_X = 10151;
export const STUCK_MS = 30_000, STUCK_U = 64, ARRIVED_U = 200, LEG_MS = 3 * 60_000, FLOOR_Z = 1000;
const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const STAND = (rec) => new RegExp(`cliff stand on peer: "?${esc(rec)}"? `, 'i');

/** The first window of STUCK_MS in which the walker moved less than STUCK_U while still more than
 *  ARRIVED_U from `dest`, or null. `track` is [{ t, x, y, z }] in time order. */
export function stall(track, dest) {
  for (let i = 0; i < track.length; i++) {
    if (dist2(track[i], dest) <= ARRIVED_U) return null;
    for (let j = i + 1; j < track.length; j++) {
      if (Math.hypot(track[j].x - track[i].x, track[j].y - track[i].y, track[j].z - track[i].z) >= STUCK_U) break;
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

/** Order `rec` to AiTravel to `to` through a conversation (s124's path: the lock admits the claim). */
async function orderTravel(ctx, a, rec, to) {
  await a.cmd(`dlg:${rec}`);
  await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 15_000, `the dialogue lock on "${rec}" was granted`)
    .catch(async (e) => { ctx.log(`dialogueLock mirror: ${await a.eval('window.omw.state.dialogueLock')}`); throw e; });
  await a.waitFor('window.omw.state.uiMode === "Dialogue"', 15_000, `"${rec}" opened a Dialogue window`);
  await ctx.sleep(500);
  await a.cmd(`travel:${rec}:${to.x},${to.y},${to.z}`);
  await a.cmd('dlg:release');
  await ctx.sleep(3_000);
}

/** Watch `rec` walk to `to` on both screens; A follows a step behind (on the walker's own track,
 *  so never off the brink). Returns { dA, dB, track, minZ }. */
async function watchLeg(ctx, a, b, rec, to, leg) {
  const track = [];
  let dA = Infinity, dB = Infinity, minZ = Infinity;
  let stood = null;
  const deadline = Date.now() + LEG_MS;
  while (Date.now() < deadline) {
    const [qa, qb] = await Promise.all([probeOf(a), probeOf(b)]);
    const g = qa[rec];
    if (g) {
      track.push({ t: Date.now(), x: g.x, y: g.y, z: g.z });
      dA = dist2(g, to);
      if (leg.brink) minZ = Math.min(minZ, g.z);
      const prev = track.length > 1 ? track[track.length - 2] : null;
      if (prev && (!stood || Math.hypot(g.x - stood.x, g.y - stood.y) >= 600)) {
        stood = { x: prev.x, y: prev.y, z: prev.z + 8 };
        await a.cmd(`snapto:${Math.round(stood.x)},${Math.round(stood.y)},${Math.round(stood.z)}`);
      }
      const st = stall(track, to);
      assert.ok(!st, `${leg.name}: "${rec}" stood still ${STUCK_MS / 1000} s at ${Math.round(st?.x)},${Math.round(st?.y)},${Math.round(st?.z)}, ${Math.round(dist2(st ?? g, to))} u from the leg's end (a leg the cliff guard cut and never gave up on?)`);
    }
    if (qb[rec]) dB = dist2(qb[rec], to);
    if (dA < ARRIVED_U && dB < ARRIVED_U) break;
    await ctx.sleep(2_000);
  }
  return { dA, dB, track, minZ };
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(CELL)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: CELL };
  const [a, b] = await Promise.all([ctx.launchClient('eb-a', '', boot), ctx.launchClient('eb-b', '', boot)]);
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors`);

  const forks = phaseRecords(ctx);
  const ok = (pa, pb, r, guards) => r !== 'player' && pb[r] && !pa[r].dead && (guards || !pa[r].guard)
    && !forks.has(r.toLowerCase()) && !/rat|scrib|cliff|kwama|mudcrab|slaughterfish/.test(r);
  const { found: rec, probes: [pa] } = await pickUntil(ctx, () => Promise.all([probeOf(a), probeOf(b)]),
    (pa, pb) => Object.keys(pa).find((r) => ok(pa, pb, r, false)) ?? Object.keys(pa).find((r) => ok(pa, pb, r, true)));
  assert.ok(rec, `need a living NPC both see in Ebonheart (${CELL}) that no quest names (${forks.size} phase-relevant records left out)`);
  const start = pa[rec];
  await a.cmd(`snapto:${Math.round(start.x + 80)},${Math.round(start.y)},${Math.round(start.z + 8)}`);
  await ctx.sleep(4_000);
  const peerBefore = peerLines(ctx).length;

  const legs = [{ name: 'to the causeway', to: START, brink: false }, ...LEGS.map((l) => ({ ...l, brink: true }))];
  for (const leg of legs) {
    // A stands beside the walker for each conversation.
    const g = (await probeOf(a))[rec] ?? start;
    await a.cmd(`snapto:${Math.round(g.x + 80)},${Math.round(g.y)},${Math.round(g.z + 8)}`);
    await ctx.sleep(2_000);
    await orderTravel(ctx, a, rec, leg.to);
    const forked = srvEvents(ctx, 'actor.follow_claim', 1e9).find((e) => e.from === a.name && e.by === 'fork');
    assert.ok(!forked, `the travel of "${rec}" forked for A (${JSON.stringify(forked)}): the pick must leave phase-relevant NPCs out`);
    ctx.log(`A sent "${rec}" ${leg.name} to ${leg.to.x},${leg.to.y},${leg.to.z}`);
    const r = await watchLeg(ctx, a, b, rec, leg.to, leg);
    const last = r.track[r.track.length - 1];
    ctx.log(`${leg.name}: on A ${Math.round(r.dA)} u from the end, on B ${Math.round(r.dB)} u; last ${last ? `${Math.round(last.x)},${Math.round(last.y)},${Math.round(last.z)}` : '-'}; lowest z ${Math.round(r.minZ)}`);
    const said = peerLines(ctx).slice(peerBefore).find((l) => STAND(rec).test(l));
    assert.ok(!said, `${leg.name}: the peer stood "${rec}" at a cut leg: ${said}`);
    assert.ok(r.dA < ARRIVED_U, `${leg.name}: "${rec}" never arrived on A's screen (${Math.round(r.dA)} u away)`);
    assert.ok(r.dB < ARRIVED_U, `${leg.name}: B never saw "${rec}" arrive (${Math.round(r.dB)} u away)`);
    if (leg.brink) assert.ok(r.minZ > FLOOR_Z, `${leg.name}: "${rec}" went down to z ${Math.round(r.minZ)}: off the brink`);
  }
  const anyStand = peerLines(ctx).slice(peerBefore).filter((l) => /cliff stand on peer/.test(l));
  if (anyStand.length) ctx.log(`note: other walkers stood at a cut leg meanwhile: ${anyStand.slice(0, 3).join(' | ')}`);
  ctx.log(`ok: "${rec}" walked Ebonheart's causeway both ways and arrived each time, seen by both; no cliff stand`);
}
