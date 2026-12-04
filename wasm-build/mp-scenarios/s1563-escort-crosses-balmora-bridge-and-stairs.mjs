// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1563: AN ESCORT CROSSES BALMORA'S ODAI BRIDGE AND CLIMBS THE WEST BANK'S STAIRS TO ITS
// DESTINATION, AND IS NEVER LEFT STANDING AT AN EDGE (OT3-1063 findings 144/145, OT3-1611).
//
// Finding 144 put a cliff guard on a walker's straight legs (mwmp/ledgeguard.hpp); finding 145
// made reaching a cut leg's end NOT an arrival (mLegCut: the walker holds and replans), ran the
// guard once per plan, and lowered the probe to the walker's height so a floor overhead is never
// read as ground. The risk on the road is the reverse of Dagoth Ur's fall: a guard that cuts a
// leg where there is no cliff (a bridge's end, a flight of stairs, a river bank) would leave an
// escort standing at the brink forever, or (before 145) finish its AiEscort there.
//
// Route (Morrowind.esm, Balmora, -3,-2): the east bank's lower town (east of x -18700) -> the
// river bridge at y -12960 (ex_hlaalu_bridge_01/04, x -19680..-18912, z 19, over the Odai) -> the
// west bank -> ex_hlaalu_steps_03 (-20687,-12785) and the stairs up to the upper town -> DEST, the
// spot Shargam gro-Shagdulg stands on (-22143,-12591, z 526), about 300 u above the bridge.
//
//   1. A and B start in -3,-2; the peer holds Balmora. A picks a living NPC both see, on the east
//      bank, that no quest names (a shared escort, not a fork), as s1562 does.
//   2. A recruits it in dialogue to escort A to DEST (escort:<rec>:x,y,z), then strides ahead of it
//      (snapto onto the guide's own track one sample behind it, so it always has its charge in reach
//      and A never lands off a bridge's side; see the walk loop).
//   3. Proof of the route: the guide is seen west of the river (x < -19700) after being east of it,
//      and it climbs (z above 400 at the end).
//   4. It arrives: within 400 u of DEST on A's and B's screens.
//   5. Never stuck at an edge: no 30 s window, while still more than 400 u from DEST, in which it
//      moved less than 64 u (that is what a cut leg that never replans looks like). Reported with
//      its last position so a run can tell the bridge's end from the stairs.
//   6. The escort was never finished early: the peer never reports it as following nobody
//      ("companion report on peer: <rec> -> nil") while it was away from DEST, and A sent no
//      dismissal (actor.follow_claim follow:null).
// RETAIL DATA + sim peer; needs the engine and peer baked with the OT3-1611 commits (a5075a1f7,
// 1d715630b and the probe fix after them). Unrun at commit time.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a non-quest NPC stands on the east bank at boot; the
// AiEscort plan takes the bridge at y -12960 (the y -14896 one is also a bridge, which serves too).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pickUntil } from './_probe.mjs';
import { BOOT, RETAIL, srvEvents, peerLines } from './_phase.mjs';

export const timeoutMs = 25 * 60_000;
export const CELL = '-3,-2';
export const DEST = { x: -22143, y: -12591, z: 526 }; // Shargam gro-Shagdulg's spot, upper west Balmora
export const EAST_X = -18700; // east of the Odai
export const WEST_X = -19700; // west of the Odai (past the bridges' west ends)
export const STUCK_MS = 30_000, STUCK_U = 64, ARRIVED_U = 400;
const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const DROPPED = (rec) => new RegExp(`companion report on peer: ${esc(rec)} -> nil`, 'i');

/** A stall: the first window of STUCK_MS in which the guide moved less than STUCK_U while still away
 *  from DEST, or null. `track` is [{ t, x, y, z }] in time order. */
export function stall(track, dest = DEST) {
  for (let i = 0; i < track.length; i++) {
    if (dist2(track[i], dest) <= ARRIVED_U) return null;
    for (let j = i + 1; j < track.length; j++) {
      if (Math.hypot(track[j].x - track[i].x, track[j].y - track[i].y, track[j].z - track[i].z) >= STUCK_U) break;
      if (track[j].t - track[i].t >= STUCK_MS) return track[j];
    }
  }
  return null;
}

/** Where A stands next, or null to stay. The guide is AiEscort: it waits, as vanilla does, while its
 *  charge is out of reach (about 250 u). Two moves keep A in reach:
 *  - it walks on: A takes the spot the guide itself stood one sample ago (ground it walked, never a
 *    bridge's side or the river);
 *  - it holds while A is out of reach (OT3-1611, proof 16cdd7c5: A was snapped beside the guide's
 *    pre-dialogue spot, Dralosa Athren had wandered 510 u on by the time the escort began, and the
 *    peer showed "leader ... at 521" for 30 s while the old rule only moved A after a guide step):
 *    A rejoins it at REJOIN_U, on the last track point that near it, or beside it. */
export const REACH_U = 200, REJOIN_U = 96;
export function nextStand(track, stood) {
  const g = track[track.length - 1];
  if (!g) return null;
  const prev = track.length > 1 ? track[track.length - 2] : null;
  const gap = Math.hypot(g.x - stood.x, g.y - stood.y, g.z - stood.z);
  if (gap >= 260 && prev && Math.hypot(prev.x - g.x, prev.y - g.y) >= 48) return { x: prev.x, y: prev.y, z: prev.z + 8 };
  if (gap <= REACH_U) return null;
  for (let i = track.length - 2; i >= 0; i--) {
    const d = Math.hypot(track[i].x - g.x, track[i].y - g.y);
    if (d >= 48 && d <= REACH_U) return { x: track[i].x, y: track[i].y, z: track[i].z + 8 };
  }
  return { x: g.x + REJOIN_U, y: g.y, z: g.z + 8 };
}

// A named, non-quest NPC on the east bank, asked for first (proof 16cdd7c5: the generic pick found
// nobody in one run): Dralosa Athren (Morrowind.esm, -3,-2) wanders the east bank's lower town by
// the bridge. The generic pick stays as the fallback.
export const PREFER = ['dralosa athren'];
export function pickGuide(pa, pb, forks) {
  const ok = (r) => r !== 'player' && pa[r] && pb[r] && !pa[r].dead && !pa[r].guard && !forks.has(r.toLowerCase())
    && !/guard|rat|scrib|cliff|kwama|mudcrab/.test(r) && pa[r].x > EAST_X && dist2(pa[r], DEST) > 3_000;
  return PREFER.find(ok) ?? Object.keys(pa).find(ok);
}

function phaseRecords(ctx) {
  const ids = new Set();
  const dir = ctx.phaseTablesEnv?.OMW_PHASE_TABLES;
  if (!dir) return ids;
  const all = JSON.parse(readFileSync(join(dir, 'phase-refs.json'), 'utf8'));
  for (const cell of Object.values(all)) for (const row of Object.values(cell ?? {})) if (row?.id) ids.add(String(row.id).toLowerCase());
  return ids;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(CELL)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: CELL };
  const [a, b] = await Promise.all([ctx.launchClient('br-a', '', boot), ctx.launchClient('br-b', '', boot)]);
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors`);

  const forks = phaseRecords(ctx);
  const { found: rec, probes: [pa] } = await pickUntil(ctx, () => Promise.all([probeOf(a), probeOf(b)]), (pa, pb) => pickGuide(pa, pb, forks), 120_000);
  assert.ok(rec, `need a living NPC both see on Balmora's east bank (x > ${EAST_X}) that no quest names (${forks.size} phase-relevant records left out)`);
  const start = pa[rec];
  await a.cmd(`snapto:${Math.round(start.x + 80)},${Math.round(start.y)},${Math.round(start.z + 8)}`);
  await ctx.sleep(4_000);
  await a.cmd(`dlg:${rec}`);
  await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 15_000, `the dialogue lock on "${rec}" was granted`);
  await ctx.sleep(500);
  await a.cmd(`escort:${rec}:${DEST.x},${DEST.y},${DEST.z}`);
  await a.waitFor('/^sent:/.test(window.omw.state.followClaim||"")', 30_000, 'the escort claim went out while the lock was held');
  await a.cmd('dlg:release');
  await ctx.sleep(3_000);
  const forked = srvEvents(ctx, 'actor.follow_claim', 1e9).find((e) => e.from === a.name && e.by === 'fork');
  assert.ok(!forked, `the escort of "${rec}" forked for A (${JSON.stringify(forked)}): the pick must leave phase-relevant NPCs out`);
  ctx.log(`A asked "${rec}" (at ${Math.round(start.x)},${Math.round(start.y)},${Math.round(start.z)}) to escort them across the Odai to ${DEST.x},${DEST.y}`);
  const peerBefore = peerLines(ctx).length;

  // The walk: A strides ahead (s123/s1562), the guide's track is kept from A's screen.
  const track = [];
  let crossed = false, dA = Infinity, dB = Infinity, last = start;
  let stood = { x: start.x + 80, y: start.y, z: start.z + 8 };
  const deadline = Date.now() + 8 * 60_000;
  while (Date.now() < deadline) {
    const qa = await probeOf(a);
    const g = qa[rec];
    if (g) {
      last = g;
      track.push({ t: Date.now(), x: g.x, y: g.y, z: g.z });
      if (g.x < WEST_X) crossed = true;
      dA = dist2(g, DEST);
      // A keeps up by standing where the guide itself stood one sample ago (ground it walked, so
      // never off a bridge's side or a bank). On 4af9ae17 A was snapped 200 u to the side of the
      // guide's heading: at the Odai that was the river, A sank to the bed (peer: "avatar #2
      // submerged ... at (-19071,-13148,-150)"), 400-470 u below and beside the guide, outside
      // AiEscort's wait range (250 u + half extent once the charge has fallen behind), and the
      // guide waited on the deck for its charge, as vanilla does, while A waited for the guide.
      const next = nextStand(track, stood);
      if (next) {
        stood = next;
        await a.cmd(`snapto:${Math.round(stood.x)},${Math.round(stood.y)},${Math.round(stood.z)}`);
      }
      const st = stall(track);
      assert.ok(!st, `finding 145: "${rec}" stood still for ${STUCK_MS / 1000} s at ${Math.round(st?.x)},${Math.round(st?.y)},${Math.round(st?.z)}, ${Math.round(dist2(st ?? g, DEST))} u from its destination (a cut leg that never replanned?)`);
    }
    const qb = await probeOf(b);
    if (qb[rec]) dB = dist2(qb[rec], DEST);
    if (dA < ARRIVED_U && dB < ARRIVED_U) break;
    await ctx.sleep(2_000);
  }
  const dropped = peerLines(ctx).slice(peerBefore).find((l) => DROPPED(rec).test(l));
  const dismissed = srvEvents(ctx, 'actor.follow_claim', 1e9).find((e) => e.from === a.name && e.follow === null);
  ctx.log(`guide at the end: ${Math.round(last.x)},${Math.round(last.y)},${Math.round(last.z)}; on A ${Math.round(dA)} u from DEST, on B ${Math.round(dB)} u; crossed the Odai: ${crossed}`);
  assert.ok(crossed, `"${rec}" never crossed the Odai (never west of x ${WEST_X}): stuck at the bridge?`);
  assert.ok(dA < ARRIVED_U, `"${rec}" never reached its destination on A's screen (${Math.round(dA)} u away)${dropped ? `; the peer said: ${dropped}` : ''}`);
  assert.ok(dB < ARRIVED_U, `B never saw "${rec}" reach its destination (${Math.round(dB)} u away)`);
  assert.ok(last.z > 400, `"${rec}" is at the destination's x/y but at z ${Math.round(last.z)}: it never climbed the stairs`);
  assert.ok(!dropped || dist2(last, DEST) < ARRIVED_U, `the escort ended early: ${dropped}`);
  assert.ok(!dismissed, `A's client dismissed the escort on the way (${JSON.stringify(dismissed)})`);
  ctx.log(`ok: "${rec}" crossed Balmora's bridge, climbed the stairs and arrived, and B saw it arrive`);
}
