// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s653: A CRIME AGAINST A PRIVATE COPY IS NOT SEEN BY THE SHARED GUARDS (OT3-476).
//
// A player's blow on a peaceful content NPC forks the fight into that player's own copy (a
// runtime ref tagged into the player's phase). Other players never see the copy or the fight.
// The shared guards, untagged, stood in the same cell on the peer and reported the assault, so
// the town's guards chased a player for a crime nobody else could see. Now a phased victim is
// witnessed only by actors tagged into one of its phases (mechanicsmanagerimp.cpp, crime-law F6).
//   1. A and B in Seyda Neen; A stands beside Darvame Hleran (peaceful, Fight 30: a blow forks;
//      Alarm 0: she does not report her own assault, s560) with an imperial guard (Alarm 100) in
//      sight of her;
//   2. A strikes her once: the server forks the fight (phase.fork);
//   3. for 20 s: A's bounty stays 0, no guard on the peer remembers a crime of A's avatar and no
//      guard reaches A; B is not wanted either.
// RETAIL DATA + the managed sim peer required.
// FIRST SWEEP (1d545cd5): (a) the one "imperial guard" row the probe keeps (first wins by
// record; Seyda Neen has three) wandered 2893 u off in the 120 s allowed: now 300 s. (b) the
// one witness note was the VICTIM'S OWN COPY ("fork assault: avatar 153 struck @0xa1 first",
// then "witness 161 remembers": 161 = 0xa1), which is tagged into A's phase and may remember its
// attacker (crime-law F6); A's bounty stayed 0. Notes by the struck copies are left out.
import assert from 'node:assert/strict';
import { RETAIL, STEP, peerLines, rowOf, probeAll, seydaPair, srvEvents, waitSrv } from './_phase.mjs';
import { dist } from './_journey.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
const VICTIM = 'darvame hleran';
const GUARD = 'imperial guard';
const SIGHT = 2_000; // within a guard's reach of the scene (fAlarmRadius-sized)

const bountyOf = async (c) => Number(await c.eval('window.omw.state.bounty||"0"') || 0);
const REMEMBERS = /\[mp\] witness (\d+) remembers a crime of avatar (\d+)/;
const REACHED = /\[mp\] guard (\d+) reached wanted avatar (\d+)/;
const ASSAULT = /\[mp\] fork assault: avatar (\d+) struck @0x([0-9a-f]+) first/i;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const [a, b] = await seydaPair(ctx, ['fw-a', 'fw-b']);
  for (const c of [a, b]) {
    await c.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(VICTIM)}];return !!(r&&!r.dead);})()`,
      90_000, `${c.name} sees ${VICTIM} standing`);
    assert.equal(await bountyOf(c), 0, `${c.name} starts clean`);
  }
  // 1. The victim, and a guard in sight of her (guards wander; wait for one to come near).
  const victim = await rowOf(a, VICTIM);
  let guardDist = Infinity;
  for (const until = Date.now() + 300_000; Date.now() < until;) {
    const p = await probeAll(a);
    const g = p[GUARD];
    const v = p[VICTIM];
    if (g && v && !g.dead) guardDist = dist(g, v);
    if (guardDist < SIGHT) break;
    await ctx.sleep(2_000);
  }
  assert.ok(guardDist < SIGHT, `no ${GUARD} came within ${SIGHT} u of ${VICTIM} (nearest ${Math.round(guardDist)} u): the scene has no shared witness to test`);
  ctx.log(`${VICTIM} at ${Math.round(victim.x)},${Math.round(victim.y)}; nearest guard ${Math.round(guardDist)} u from her`);
  const v = await rowOf(a, VICTIM);
  await a.cmd(`snapto:${Math.round(v.x + 90)},${Math.round(v.y)},${Math.round(v.z + 8)}`);
  await ctx.sleep(3_000);

  // 2. One blow: the fight forks into A's copy.
  const remembered0 = peerLines(ctx).filter((l) => REMEMBERS.test(l)).length;
  await a.cmd(`hitn:${VICTIM}:2`);
  await waitSrv(ctx, 'phase.fork', (ev) => ev.find((e) => e.refId === VICTIM), STEP, `A's blow forked ${VICTIM}`)
    .catch((e) => {
      const capped = srvEvents(ctx, 'phase.fork_capped').map((x) => JSON.stringify(x)).join(' | ') || 'none';
      throw new Error(`${e.message}\n  capped: ${capped}`);
    });

  // 3. Nobody outside the copy's phase saw it.
  await ctx.sleep(20_000);
  // The copy A struck is in A's phase: it remembering its own attacker is the design, not a leak.
  const copies = new Set(peerLines(ctx).map((l) => ASSAULT.exec(l)).filter(Boolean).map((m) => String(parseInt(m[2], 16))));
  const newNotes = peerLines(ctx).filter((l) => REMEMBERS.test(l)).slice(remembered0)
    .filter((l) => !copies.has(REMEMBERS.exec(l)[1]));
  ctx.log(`the struck copies (left out of the witness notes): ${[...copies].join(',') || 'none logged'}`);
  const reached = peerLines(ctx).filter((l) => REACHED.test(l));
  ctx.log(`after 20 s: A bounty ${await bountyOf(a)}, B bounty ${await bountyOf(b)}; witness notes ${newNotes.length}; guards reached ${reached.length}`);
  assert.equal(await bountyOf(a), 0, `A is wanted for a blow on a private copy (bounty ${await bountyOf(a)}): a shared witness reported it`);
  assert.equal(newNotes.length, 0, `a witness outside the copy's phase noted A's crime:\n    ${newNotes.join('\n    ')}`);
  assert.equal(reached.length, 0, `a guard pursued A for a crime nobody shared:\n    ${reached.join('\n    ')}`);
  assert.equal(await bountyOf(b), 0, 'B, who struck nobody, is wanted');
  for (const c of [a, b]) assert.deepEqual(c.luaErrors(), [], `${c.name}: no Lua error along the way`);
  ctx.log(`PASS: a blow on A's private copy of ${VICTIM} went unreported by the shared guards`);
}
