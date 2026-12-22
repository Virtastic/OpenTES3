// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s123: AN ESCORT LEADS THE WAY, ON EVERY SCREEN. An escort quest ("AIEscort player 0 x y z"
// from a dialogue result) is the NPC WALKING TO A DESTINATION with the player in tow -- the
// pilgrim, the prisoner, the scared merchant. It runs on the talking player's client, whose
// copy has its AI off, so companion.lua reports Escort with its destination, the claim
// carries the destination, the holder starts Escort on ITS NPC, and the poses reach the
// other player. s114 proved Follow; this is the other package the same chain carries.
//
// OT3-856: THE SHARED ESCORT NEEDS AN NPC NO QUEST NAMES. A phase-relevant NPC (phase-refs.json:
// in Seyda Neen, vodunius nuccius and fargoth) does not take the shared claim: the escort FORKS
// for the recruiter (OT3-271, s722, worldstate.ts claimFollow), the copy walks in A's phase and
// the original stays at its post for B -- correct, and s340 proves it. The pick took the first
// probe key that passed the filter, so whenever the probe listed vodunius first (sweep of
// 349d6da7, s123 try 1: phase.escort + actor.follow_claim by:"fork", the peer's copy arrived 118 u
// from the spawn and A read 59 u, B read 1258 u) the scenario asserted the shared behaviour on a
// forked NPC. Phase-relevant records are now left out of the pick (the tables the server loaded),
// and a claim that still forks fails at once, by name, instead of after the 150 s walk.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pickUntil } from './_probe.mjs';
import { srvEvents } from './_phase.mjs';

const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const DEST = { x: -12288, y: -69632, z: 87 }; // the spawn point: known dry land
// Every record id the server's phase tables list (any cell): an escort of one of them forks.
// Empty without tables: then nothing is phase-relevant and every escort is the shared claim.
function phaseRecords(ctx) {
  const ids = new Set();
  const dir = ctx.phaseTablesEnv?.OMW_PHASE_TABLES;
  if (!dir) return ids;
  const all = JSON.parse(readFileSync(join(dir, 'phase-refs.json'), 'utf8'));
  for (const cell of Object.values(all)) for (const row of Object.values(cell ?? {})) if (row?.id) ids.add(String(row.id).toLowerCase());
  return ids;
}

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('bot-a', '', BOOT), ctx.launchClient('bot-b', '', BOOT)]);
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors`);

  // Somebody standing well away from the destination, so the walk is measurable, and no quest's
  // NPC: B must see the SHARED escort, which a phase-relevant NPC never gives (it forks, OT3-856).
  const forks = phaseRecords(ctx);
  let pa, pb, rec;
  ({ found: rec, probes: [pa, pb] } = await pickUntil(ctx, () => Promise.all([probeOf(a), probeOf(b)]), (pa, pb) => Object.keys(pa).find((r) => r !== 'player' && pb[r] && !pa[r].dead && !pa[r].guard
    && !forks.has(r.toLowerCase()) && !/mudcrab|scrib|rat|slaughterfish|kwama|cliff/.test(r) && dist2(pa[r], DEST) > 800)));
  assert.ok(rec, `need a living NPC visible to both, standing away from the spawn, that no quest names (${forks.size} phase-relevant records left out)`);
  const start = pa[rec];
  await a.cmd(`snapto:${Math.round(start.x + 80)},${Math.round(start.y)},${Math.round(start.z + 8)}`);
  await ctx.sleep(4_000);
  // The escort is a dialogue result: the lock is what admits the claim (#363, s124's idiom).
  await a.cmd(`dlg:${rec}`);
  // The lock is the whole point (#363): wait for the server's grant rather than a guessed
  // 1.5 s, and say what the mirror holds if it never comes (quests.lua mirrorLock).
  await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 15_000, `the dialogue lock on "${rec}" was granted`)
    .catch(async (e) => { ctx.log(`dialogueLock mirror: ${await a.eval('window.omw.state.dialogueLock')}`); throw e; });
  await ctx.sleep(500);
  await a.cmd(`escort:${rec}:${DEST.x},${DEST.y},${DEST.z}`);
  // The claim rides companion.lua's 1 s poll, three frame hops after the command; at the
  // harness's ~1 fps that can outlast the 5 s "just held" grace a release leaves behind.
  // Say goodbye once the claim has gone out, as a player closing the window would.
  await a.waitFor('/^sent:/.test(window.omw.state.followClaim||"")', 30_000, 'the escort claim went out while the lock was held');
  await a.cmd('dlg:release');
  await ctx.sleep(3_000);
  ctx.log(`A asked "${rec}" to escort them to the spawn (claim=${await a.eval('window.omw.state.followClaim')}, report=${await a.eval('window.omw.state.companionReport')}); ${Math.round(dist2(start, DEST))} units to go`);
  // The claim must be the shared one: a fork walks a copy only A's phase sees (s340's case).
  const forked = srvEvents(ctx, 'actor.follow_claim', 1e9).find((e) => e.from === a.name && e.by === 'fork');
  assert.ok(!forked, `the escort of "${rec}" forked for A (${JSON.stringify(forked)}): a phase-relevant NPC, B keeps seeing the original at its post by design -- the pick must leave it out`);

  // A tags along: an escort walks only while its charge is within ~450 units (aiescort.cpp),
  // and the avatar follows the client only on a JUMP of 512+ units (the pose stream is the
  // peer's while it simulates) -- so A catches up in strides, like a player who lets the
  // guide get ahead and then jogs after them. B watches from the spawn.
  const deadline = Date.now() + 150_000;
  let dB = Infinity, dA = Infinity;
  let stood = { x: start.x + 80, y: start.y, z: start.z + 8 };
  while (Date.now() < deadline) {
    const qa = await probeOf(a);
    if (qa[rec]) {
      dA = dist2(qa[rec], DEST);
      // The guide has walked its ~450 and is waiting: stride after it, landing just short of it.
      // IN 3D, as aiescort.cpp measures: downhill the guide stopped 529 u away in 3D while the
      // flat gap read ~455, under the stride threshold, and it waited for good (#172, a guide
      // starting on a hill). A stride stays over 512 so the avatar always follows the jump.
      const gap = Math.hypot(qa[rec].x - stood.x, qa[rec].y - stood.y, qa[rec].z - stood.z);
      // OT3-1449: LAND BESIDE THE GUIDE, NEVER ON ITS ROAD. The old stride went max(540, gap-40)
      // along A->guide, so a gap of 460-580 overshot the guide by up to 80 u and dropped A's
      // avatar on the guide's line to DEST: the peer's stall lines (OT3-894) read "ahead:
      // Generated:0x10 at 36-75 u (avatar)", move forward, for the whole 150 s, on 2cdbf4ea and
      // bada13b8 alike. Now A lands 200 u to one side of the guide's line to DEST, as far back as
      // the stride allows (still a 520+ u jump, and within the ~316 u a waiting guide asks).
      if (gap >= 460) {
        const g = qa[rec];
        const toD = Math.hypot(DEST.x - g.x, DEST.y - g.y) || 1;
        const ux = (DEST.x - g.x) / toD, uy = (DEST.y - g.y) / toD;
        let land;
        for (let f = -60; f <= 200; f += 20) {
          land = { x: g.x + f * ux - 200 * uy, y: g.y + f * uy + 200 * ux, z: g.z + 8 };
          if (Math.hypot(land.x - stood.x, land.y - stood.y) >= 520) break;
        }
        stood = land;
        await a.cmd(`snapto:${Math.round(stood.x)},${Math.round(stood.y)},${Math.round(stood.z)}`);
      }
    }
    const qb = await probeOf(b);
    if (qb[rec]) dB = dist2(qb[rec], DEST);
    if (dB < 400 && dA < 400) break;
    await ctx.sleep(2_000);
  }
  ctx.log(`escort distance to the destination: on A ${Math.round(dA)}, on B ${Math.round(dB)}`);
  assert.ok(dB < 400, `B never saw "${rec}" walk to the destination (${Math.round(dB)} units away): the escort claim did not start the package on the holder`);
  ctx.log(`ok: "${rec}" escorted A to the spawn, and B saw it walk there`);
}
