// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1562: AN ESCORT ATTACKED ON THE ROAD KEEPS ESCORTING AFTER THE FIGHT, ON BOTH SCREENS
// (OT3-1063 finding 142, OT3-1613; finding 143, OT3-1614 for the forked copy).
//
// A fight stacks AiCombat on top of the Escort (aisequence.cpp stack) and keeps the escort under
// it. companion.lua read the escort's destination off the ACTIVE package, so the peer reported the
// guide as following nobody for the length of the fight ("companion report on peer: <rec> -> nil
// active=Combat"), B's puppet dropped its Escort, and A's client then dismissed the escort on the
// server and the peer for good: after the fight the guide stood still.
//
// The setup is s123's: a living NPC in Seyda Neen that no quest names (a shared escort, not a
// fork), recruited by A in dialogue to escort A to the spawn. Then the placed shore mudcrab
// (Morrowind.esm 341046, s1310's crab) is struck by A from beside the guide: it comes for A, and
// the guide, escorting A, sides with its charge (AiEscort sideWithTarget) and fights it. The fight
// is proved by the peer's own hit lines (the guide hits the crab or the crab hits the guide). A
// kills the crab, then leads the guide to the spawn in strides as s123 does; B watches it arrive.
//
// Fails by name on: the peer reporting the guide as following nobody while it was not at the
// destination (the 142 signature); A's client sending a dismissal (actor.follow_claim
// follow:null from A); B never seeing the guide reach the spawn.
// RETAIL DATA + sim peer; needs the engine and peer baked with 3d8a0a6e9. Unrun at commit time.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pickUntil } from './_probe.mjs';
import { srvEvents, peerLines } from './_phase.mjs';
import { toughen } from './_journey.mjs';

export const timeoutMs = 20 * 60_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
const dist2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const DEST = { x: -12288, y: -69632, z: 87 }; // the spawn point (s123)
export const CRAB = 'mudcrab';
export const CRAB_AT = { x: -15218, y: -67712, z: 200 }; // its home (s401, s622, s651, s1310)
const FIGHT_MS = 90_000;
// OT3-1632: the guide is named, not searched for. Proof run 4af9ae17 failed both tries on the
// search "within 3000 u of the shore crab": Morrowind.esm places no Seyda Neen NPC that close
// (the nearest, dreamer_talker05, is 3125 u off and disabled by the cell state; the rest are
// 3646 to 3921 u). These three are exterior Seyda Neen commoners no quest names (no phase-refs
// row), all within CRAB_RADIUS of the crab and over 800 u from the spawn; s1562plan.test.ts reads
// their placements from the ESM.
export const GUIDES = ['teleri helvi', 'eldafire', 'erene llenim'];
export const CRAB_RADIUS = 4_500;

function phaseRecords(ctx) {
  const ids = new Set();
  const dir = ctx.phaseTablesEnv?.OMW_PHASE_TABLES;
  if (!dir) return ids;
  const all = JSON.parse(readFileSync(join(dir, 'phase-refs.json'), 'utf8'));
  for (const cell of Object.values(all)) for (const row of Object.values(cell ?? {})) if (row?.id) ids.add(String(row.id).toLowerCase());
  return ids;
}
/** The 142 signature: the peer said the guide follows nobody (any line since `from`). */
export const DROPPED = (rec) => new RegExp(`companion report on peer: ${rec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} -> nil`, 'i');

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('esc-a', '', BOOT), ctx.launchClient('esc-b', '', BOOT)]);
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors`);
  // A survives a mudcrab's nips for the whole fight.
  await toughen(ctx, a);

  const forks = phaseRecords(ctx);
  const { found: rec, probes: [pa] } = await pickUntil(ctx, () => Promise.all([probeOf(a), probeOf(b)]), (pa, pb) => GUIDES.find((r) => pa[r] && pb[r] && !pa[r].dead
    && !forks.has(r) && dist2(pa[r], DEST) > 800 && dist2(pa[r], CRAB_AT) < CRAB_RADIUS));
  assert.ok(rec, `need one of ${GUIDES.join(', ')} living, seen by both, away from the spawn, within ${CRAB_RADIUS} u of the shore crab, that no quest names (${forks.size} phase-relevant records left out)`);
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
  ctx.log(`A asked "${rec}" to escort them to the spawn`);
  const peerBefore = peerLines(ctx).length;

  // THE FIGHT. A strikes the shore crab from beside the guide; the guide sides with its charge.
  const rx = rec.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const fought = new RegExp(`hit on peer: (mudcrab by ${rx}|${rx} by mudcrab)`, 'i');
  const fightEnd = Date.now() + FIGHT_MS;
  let fight = null;
  while (!fight && Date.now() < fightEnd) {
    await a.cmd(`hitn:${CRAB}:1`);
    await ctx.sleep(3_000);
    fight = peerLines(ctx).slice(peerBefore).find((l) => fought.test(l));
  }
  assert.ok(fight, `"${rec}" never fought the crab that attacked its charge in ${FIGHT_MS / 1000} s (no "hit on peer" line between them): setup, not the finding`);
  ctx.log(`the guide is in the fight: ${fight.trim()}`);
  await ctx.sleep(6_000); // several companion polls with AiCombat on top of the Escort
  for (let i = 0; i < 20; i++) {
    const crab = Object.entries(await probeOf(a)).find(([r]) => r === CRAB);
    if (!crab || crab[1].dead) break;
    await a.cmd(`hitn:${CRAB}:100`);
    await ctx.sleep(2_000);
  }
  const dropped = peerLines(ctx).slice(peerBefore).find((l) => DROPPED(rec).test(l));
  assert.ok(!dropped, `finding 142: the peer reported "${rec}" as following nobody in the fight: ${dropped}`);
  const dismissed = srvEvents(ctx, 'actor.follow_claim', 1e9).find((e) => e.from === a.name && e.follow === null);
  assert.ok(!dismissed, `finding 142: A's client dismissed the escort during the fight (${JSON.stringify(dismissed)})`);

  // AFTER THE FIGHT the guide walks on: s123's stride loop, B watching.
  const deadline = Date.now() + 180_000;
  let dB = Infinity, dA = Infinity;
  let stood = (await probeOf(a)).player ?? { x: start.x + 80, y: start.y, z: start.z + 8 };
  while (Date.now() < deadline) {
    const qa = await probeOf(a);
    if (qa[rec]) {
      dA = dist2(qa[rec], DEST);
      const gap = Math.hypot(qa[rec].x - stood.x, qa[rec].y - stood.y, qa[rec].z - stood.z);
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
  const late = peerLines(ctx).slice(peerBefore).find((l) => DROPPED(rec).test(l));
  ctx.log(`after the fight: on A ${Math.round(dA)} u from the spawn, on B ${Math.round(dB)} u`);
  assert.ok(dB < 400, `B never saw "${rec}" walk on to the spawn after the fight (${Math.round(dB)} u away)${late ? `; the peer said: ${late}` : ''}`);
  ctx.log(`ok: "${rec}" fought the crab and escorted A to the spawn, and B saw it arrive`);
}
