// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-966: a camera at a fixed absolute pose, read back -- s990's way since 86efbfbb (OT3-955),
// for scenarios that shoot the same view on two boots or two renderers (s992). The pure half is
// wasm-build/look-ab.mjs (poseCheck, faceCommand, snapCommand, POSE_TOL), pinned by
// server/test/lookab.test.ts; this is the browser half: first person with the idle vanity orbit
// off (the orbit turned "the same" view by up to 180 degrees between boots), snapto: + face:,
// and the pose mirror polled until it says the pose was reached.
import { POSE_TOL, faceCommand, poseCheck, snapCommand } from '../look-ab.mjs';
import { runLine } from './_trib.mjs';

export const POSE_TRIES = 4;

/** The pose mirror (player.lua: x, y, z, yaw/pitch in radians, cam { mode, yaw, pitch }). */
export const poseNow = async (c) => JSON.parse(String(await c.eval('window.omw.state.pose||"null"').catch(() => 'null')) || 'null');

/** First person, the vanity orbit off, nothing in the hands; read back (FirstPerson). */
export async function setupCamera(ctx, c) {
  await c.cmd('stance:none').catch(() => {});
  await runLine(ctx, c, 'fargoth', 'DisableVanityMode');
  await runLine(ctx, c, 'fargoth', 'PCForce1stPerson');
  const until = Date.now() + 20_000;
  let p = null;
  while (Date.now() < until) {
    p = await poseNow(c);
    if (p?.cam?.mode === 'FirstPerson') return p.cam.mode;
    await ctx.sleep(500);
  }
  throw new Error(p && !p.cam ? 'the pose mirror has no camera (an engine baked before the OT3-955 mirror: rebake)'
    : `the camera is ${p?.cam?.mode ?? '?'} after PCForce1stPerson, not FirstPerson`);
}

/** snapto: a spot ({ x, y, z }: onGround, z a start height) and wait until the mirror is there. */
export async function snapToSpot(ctx, c, spot, tol = POSE_TOL.xy) {
  await c.cmd(snapCommand(spot));
  const until = Date.now() + 30_000;
  let p = null;
  while (Date.now() < until) {
    p = await poseNow(c);
    if (p && Math.hypot(p.x - spot.x, p.y - spot.y) <= tol) break;
    await ctx.sleep(500);
  }
  await ctx.sleep(1000); // the onGround trace and a physics step
  return poseNow(c);
}

/**
 * Puts the body and the camera at `want` ({ x, y, z, yaw, pitch }, degrees) and reads it back
 * until poseCheck passes: a snap when the body is not at the spot (always first with `snap`),
 * face: from the measured position, the mirror (10 Hz) polled for up to 4 s. Returns the check
 * ({ ok, measured, off, tries, snaps }); throws with the measured pose after POSE_TRIES.
 */
export async function reachPose(ctx, c, want, { snap = true, tries = POSE_TRIES } = {}) {
  let chk = null, snaps = 0;
  for (let i = 1; i <= tries; i++) {
    if (snap || chk?.moved) {
      await snapToSpot(ctx, c, want);
      snaps++;
      snap = false;
    }
    const at = await poseNow(c);
    if (!at) throw new Error('no pose mirror');
    await c.cmd(faceCommand(at, want.yaw, want.pitch));
    for (const until = Date.now() + 4000; Date.now() < until;) {
      await ctx.sleep(300);
      chk = poseCheck(want, await poseNow(c));
      if (chk.ok) return { ...chk, tries: i, snaps };
    }
    if (chk.camera && chk.measured?.cam && chk.measured.cam.mode !== 'FirstPerson') await setupCamera(ctx, c).catch(() => {});
  }
  throw new Error(`pose not reached after ${tries} tries: wanted ${JSON.stringify({ x: want.x, y: want.y, yaw: want.yaw, pitch: want.pitch })}, `
    + `measured ${JSON.stringify(chk?.measured)}: ${chk?.off.join('; ')}`);
}
