// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1595: THE SHISHI PLATFORM LOWERS AGAIN AFTER A RELOG (OT3-1671, OT3-1063 finding 187).
// Shishi_door (misc_skull00_shishi, "Shishi", c:84600:0): OnActivate with doOnce 0 sets doOnce 1;
// for 5 s "in_velothi_platform_Shishi" (c:478965:0) moves Z -50 a second, then doOnce 2 and the
// script returns for good. The move is relative and kept nowhere a browser reloads, while doOnce 2
// was replayed after a relog: the platform stood back up and the skull was dead. Since 187
// (scan-quests poseLocals) doOnce 1/2 are menu-wait values in menu-locals.json, never filed.
// Steps (one client, retail data, with whatever scriptClasses the run has):
//   1. start in "Shishi"; read the platform's Z; activate the skull; 7 s later it is >= SINK_MIN lower.
//   2. relog in Shishi. Script classes on: the platform is still down (one slab for everybody, finding 817), and that is
//      the end. Off: it is back up (within UP_SLOP of the first Z: the content pose), and step 3 follows. The fault of 187
//      is the platform up with a dead skull; r-s1595c on 28 December 2026 failed only for asking "back up" with classes on.
//   3. activate the skull: the platform lowers again (FAIL before 187: doOnce 2 replayed, no move).
// THE HOOKS: activate:<record>, objpose:<record> (nearest ref's pose).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a startCell boot lands in Shishi with both refs loaded;
// activate: on a scripted misc item runs its OnActivate (the skull is not picked up). Needs a peer
// built with the phase tables (menu-locals.json of 187). RETAIL DATA + managed peer + TEST_HOOKS.
// Played 28 December 2026 with script classes on: PASS (still down after the relog).
import assert from 'node:assert/strict';
import { BOOT, RETAIL, relog } from './_phase.mjs';
import { toughen } from './_journey.mjs';
import { keepFull, maxHp } from './_bm2.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
export const START = 'Shishi';
export const SKULL = 'misc_skull00_shishi';
export const PLATFORM = 'in_velothi_platform_shishi';
/** The knot of the room's own path grid beside the skull (retail: 1481 3274 -825). From the door it is 3,500 u away, and the server lets nobody click that far (r-s2106, 28 December). */
export const AT_SKULL = { x: 1438, y: 3159, z: -885 };
export async function toSkull(ctx, c) {
  if (!maxHp[c.name]) { // two of the cave's people stand there and strike: 35 health lasted 4 s (r-s2106c)
    ctx.log(`SEAM (${c.name}): more health, kept full`);
    maxHp[c.name] = await toughen(ctx, c, 4);
  }
  const stop = keepFull(ctx, c);
  ctx.log(`SEAM (${c.name}): to the skull by snapto: (the way up is not played)`);
  await c.cmd(`snapto:${AT_SKULL.x},${AT_SKULL.y},${AT_SKULL.z}`);
  await ctx.sleep(3_000); // the server knows it, and the simulator's copy of the player is there too
  return stop;
}
export const SINK_MIN = 100; // vanilla: about 250 (Move Z -50 for 5 s)
export const UP_SLOP = 5;
const boot = { ...BOOT, startCell: START };

/** "<record>|rx|ry|rz|x|y|z" -> z, or null for none/error. */
export function poseZ(s) {
  const p = String(s ?? '').split('|');
  if (p.length !== 7) return null;
  const z = Number(p[6]);
  return Number.isFinite(z) ? z : null;
}
/** The verdict of one activation: null when the platform lowered, else why not. */
export function lowered(before, after) {
  if (before == null || after == null) return `no pose (before ${before}, after ${after})`;
  return before - after >= SINK_MIN ? null : `the platform did not lower (z ${before} -> ${after})`;
}
export function backUp(first, now) {
  if (first == null || now == null) return `no pose (first ${first}, now ${now})`;
  return Math.abs(first - now) <= UP_SLOP ? null : `the platform is not at its content pose after the relog (z ${first} vs ${now})`;
}

async function zOf(c) {
  await c.eval("window.omw.state.objPose = null; 'cleared'");
  await c.cmd(`objpose:${PLATFORM}`);
  await c.waitFor('typeof window.omw.state.objPose === "string"', 10_000, `${c.name}: objpose answered`);
  return poseZ(await c.eval('window.omw.state.objPose'));
}
const settled = (c) => c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, `${c.name}: the character is settled`);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(START)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let c = await ctx.launchClient('shishi', '', boot);
  await settled(c);
  assert.match(String(await c.eval('window.omw.state.cell||""')), /^shishi$/i, 'not in Shishi');
  await ctx.sleep(2_000);

  // --- 1. the skull lowers the platform.
  const z0 = await zOf(c);
  const stop1 = await toSkull(ctx, c);
  await c.cmd(`activate:${SKULL}`);
  await ctx.sleep(7_000);
  const z1 = await zOf(c);
  await stop1();
  assert.equal(lowered(z0, z1), null, lowered(z0, z1) ?? '');
  await ctx.sleep(3_000); // doOnce 2 would go out on the next poll
  ctx.log(`ok: the platform lowered ${z0} -> ${z1}`);

  // --- 2-3. relog: back up, and the skull lowers it again.
  c = await relog(ctx, c, 'shishi', boot, { puppets: false });
  await settled(c);
  await ctx.sleep(3_000); // past the replay
  const z2 = await zOf(c);
  if (lowered(z0, z2) === null) { // script classes on (as live and as shipped): one slab for everybody, and it stays down (finding 817)
    assert.equal(c.luaErrors().length, 0, 'Lua errors:\n' + c.luaErrors().join('\n'));
    ctx.log(`PASS: the Shishi platform is still down after a relog (${z1} -> ${z2}): the way is open, there is nothing to lower again`);
    return;
  }
  assert.equal(backUp(z0, z2), null, backUp(z0, z2) ?? '');
  const stop2 = await toSkull(ctx, c);
  await c.cmd(`activate:${SKULL}`);
  await ctx.sleep(7_000);
  const z3 = await zOf(c);
  await stop2();
  assert.equal(lowered(z2, z3), null, `after a relog: ${lowered(z2, z3)} (finding 187: doOnce 2 replayed, the skull is dead)`);
  assert.equal(c.luaErrors().length, 0, 'Lua errors:\n' + c.luaErrors().join('\n'));
  ctx.log(`PASS: the Shishi platform lowers again after a relog (${z2} -> ${z3})`);
}
