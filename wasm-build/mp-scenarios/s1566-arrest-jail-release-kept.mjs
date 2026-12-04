// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1566: CAUGHT BY A GUARD, SENT TO JAIL, RELEASED AT THE MARKER, AND LEFT THERE (finding 153).
// s182 serves the sentence in a HELD conversation (its close stamps lastDialogueAt) and s126 stops
// at the arrest greeting, so the path every caught player takes -- the pursuing guard's arrest
// window (no DialogueLock: only its opening is stamped, PlayerArrest), read for a few seconds,
// then "Go to Jail." -- had never been run. The jail screen releases the prisoner at Seyda Neen's
// PrisonMarker, outdoors in -2,-9 itself, so the landing is a same-cell jump the server must
// explain (#361). Before d0a0a5116 nothing did: the prisoner was snapped back to the scene of the
// crime under enforce and counted under observe.
//   * a sim peer holds -2,-9; A, wanted for 2000 (pursuit, under the 5000 death warrant), stands
//     at least 1200 u from the marker, and a guard reaches them (s126's arrest chain);
//   * A reads the arrest greeting for 8 s (longer than the 5 s the arrest's own stamp explains),
//     then answers "Go to Jail." (choice 2): the jail screen runs and the bounty goes to zero;
//   * sameCellJump = "enforce" with HARNESS_REAL_CHECKS: no conn.cell_change_refused and no new
//     omwmp_refused_total{check="same_cell_jump"} sample, and A stands on the marker 8 s later.
// RETAIL DATA + sim peer + TEST_HOOKS. Unrun at commit time (node --check only).
import assert from 'node:assert/strict';
import { choose, bot } from './_dialogue.mjs';
import { METRICS_RULES, metric, RETAIL } from './_phase.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 12 * 60_000;
export const serverRules = `${METRICS_RULES}
[content]
enforce = "off"
[limits]
sameCellJump = "enforce"
`;
export const serverEnv = () => ({ HARNESS_REAL_CHECKS: '1' });
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const BOUNTY = 2_000; // >= iCrimeThreshold (the guard pursues), < 5000 (no death warrant)
export const JAIL = 2; // "Go to Jail." in every retail arrest greeting's Choice
export const SAME_CELL_JUMP = 1024; // server/src/net/connection.ts #361
export const READ_MS = 8_000; // longer than the 5 s PlayerArrest's lastDialogueAt stamp explains
// Seyda Neen's PrisonMarker (Morrowind.esm, exterior -2,-9), as s182.
export const MARKER = { cell: '-2,-9', x: -10204, y: -71510, z: 328 };
export const MARKER_SLOP = 64;
export const FAR = 1200; // where A waits: far enough from the marker that the release is checked
const CELL = { x0: -16384, x1: -8192, y0: -73728, y1: -65536 };

const flat = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
const poseOf = async (c) => JSON.parse(await c.eval('window.omw.state.pose||"null"'));
const refusedLines = (ctx) => String(ctx.serverLogTail(1e9)).split('\n').filter((l) => l.includes('conn.cell_change_refused'));

/** A spot in -2,-9 at least FAR from the marker, on the line from the marker through `g`. */
export function waitSpot(g) {
  const d = flat(g, MARKER);
  const u = d > 1 ? { x: (g.x - MARKER.x) / d, y: (g.y - MARKER.y) / d } : { x: -1, y: 1 / Math.SQRT2 };
  const r = Math.max(FAR, d + 120);
  const x = Math.min(CELL.x1 - 200, Math.max(CELL.x0 + 200, MARKER.x + r * u.x));
  const y = Math.min(CELL.y1 - 200, Math.max(CELL.y0 + 200, MARKER.y + r * u.y));
  return { x: Math.round(x), y: Math.round(y) };
}

/** The verdict: null when the release stood, else why it did not (finding 153). */
export function releaseKept({ scene, cell, pose, refusedBefore, refusedAfter, jumpsBefore, jumpsAfter }) {
  if (flat(scene, MARKER) <= SAME_CELL_JUMP) return `the scene of the arrest was ${Math.round(flat(scene, MARKER))} u from the marker: the release is not a checked jump, nothing proven`;
  if (refusedAfter > refusedBefore) return `the jail release was refused as a teleport (conn.cell_change_refused ${refusedBefore} -> ${refusedAfter}): finding 153`;
  if ((jumpsAfter ?? 0) > (jumpsBefore ?? 0)) return `the jail release was counted as a same-cell jump (${jumpsBefore} -> ${jumpsAfter}): finding 153`;
  if (cell !== MARKER.cell || !pose || flat(pose, MARKER) > MARKER_SLOP) {
    return `the prisoner is not on the marker (cell ${cell}, ${pose ? Math.round(flat(pose, MARKER)) : '?'} u from it; ${pose ? Math.round(flat(pose, scene)) : '?'} u from the scene)`;
  }
  return null;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const peer = ctx.startSimPeer('-2,-9');
  if (!peer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset)'); return; }
  const a = await ctx.launchClient('caughtone', '', BOOT);
  await a.dismissTour();
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'the peer holds the cell');
  const probe = JSON.parse(await a.eval('window.omw.state.actorProbe||"{}"'));
  const guards = Object.keys(probe).filter((r) => probe[r].guard && !probe[r].dead);
  assert.ok(guards.length, 'no living guard in -2,-9');
  // The guard farthest from the marker; A waits beyond it, so the guard walks a short way.
  const rid = guards.sort((x, y) => flat(probe[y], MARKER) - flat(probe[x], MARKER))[0];
  const g = probe[rid];
  const spot = waitSpot(g);
  await a.cmd(`snapto:${spot.x},${spot.y},${Math.round(g.z + 64)}`);
  await ctx.sleep(4_000);
  await a.cmd(`bounty:${BOUNTY}`);
  await a.waitFor(`window.omw.state.bounty === "${BOUNTY}"`, 30_000, 'the bounty is on record');

  await a.waitFor('String(window.omw.state.uiMode||"") === "Dialogue"', 240_000,
    `the arrest window opened (${rid} pursued and reached the player: PlayerArrest -> MP_OpenDialogue)`);
  const scene = await poseOf(a);
  ctx.log(`arrested by ${rid} at ${JSON.stringify(scene)}, ${Math.round(flat(scene, MARKER))} u from the prison marker`);
  const r = await bot(a, 'topics', { what: 'the arrest window' });
  assert.ok(Array.isArray(r.choices) && r.choices.includes(JAIL), `no "Go to Jail." in the arrest greeting (choices ${JSON.stringify(r.choices)})`);
  await ctx.sleep(READ_MS); // the player reads the guard's line

  const refusedBefore = refusedLines(ctx).length;
  const jumpsBefore = await metric(ctx, 'omwmp_refused_total', /check="same_cell_jump"/);
  await choose(a, JAIL);
  await a.waitFor(`String(window.omw.state.uiMode||'') === 'Jail'`, 30_000, 'the jail screen opened');
  await a.waitFor(`String(window.omw.state.uiMode||'') !== 'Jail'`, 180_000, 'the sentence was served');
  await a.waitFor('window.omw.state.bounty === "0"', 30_000, 'the bounty was forfeited');
  await ctx.sleep(8_000);
  const cell = String(await a.eval('window.omw.state.cell||""'));
  const pose = await poseOf(a);
  const refusedAfter = refusedLines(ctx).length;
  const jumpsAfter = await metric(ctx, 'omwmp_refused_total', /check="same_cell_jump"/);
  ctx.log(`after: cell=${cell} pose=${JSON.stringify(pose)} refused ${refusedBefore}->${refusedAfter} same_cell_jump ${jumpsBefore}->${jumpsAfter}`);
  const why = releaseKept({ scene, cell, pose, refusedBefore, refusedAfter, jumpsBefore, jumpsAfter });
  assert.equal(why, null, why ?? '');
  assert.deepEqual(a.luaErrors(), [], 'no Lua error along the way');
  ctx.log('ok: arrested by a pursuing guard, jailed, released on the marker and left there');
}
