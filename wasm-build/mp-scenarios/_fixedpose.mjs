// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-966: a camera at a fixed absolute pose, read back -- s990's way since 86efbfbb (OT3-955),
// for scenarios that shoot the same view on two boots or two renderers (s992). The pure half is
// wasm-build/look-ab.mjs (poseCheck, faceCommand, snapCommand, POSE_TOL), pinned by
// server/test/lookab.test.ts; this is the browser half: first person with the idle vanity orbit
// off (the orbit turned "the same" view by up to 180 degrees between boots), snapto: + face:,
// and the pose mirror polled until it says the pose was reached.
import { POSE_TOL, SETTLE_SAMPLE, faceCommand, hourCheck, poseCheck, restHoursTo, settleVerdict, snapCommand } from '../look-ab.mjs';
import { runLine } from './_trib.mjs';
import { pinLanded, viewDistOf } from '../renderer-ab.mjs';

export const POSE_TRIES = 4;

/** The pose mirror (player.lua: x, y, z, yaw/pitch in radians, cam { mode, yaw, pitch }). */
export const poseNow = async (c) => JSON.parse(String(await c.eval('window.omw.state.pose||"null"').catch(() => 'null')) || 'null');

/**
 * First person, the vanity orbit off, nothing in the hands; read back (FirstPerson). `rec`: the
 * record the mwscript: hook runs the lines on (its nearest enabled content ref within the 3x3
 * cells around the player): Fargoth in Seyda Neen, something standing there elsewhere (s989).
 */
export async function setupCamera(ctx, c, rec = 'fargoth') {
  await c.cmd('stance:none').catch(() => {});
  await runLine(ctx, c, rec, 'DisableVanityMode');
  await runLine(ctx, c, rec, 'PCForce1stPerson');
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

/** OT3-1008: the dynamic view distance's mirror (viewdist.lua), renderer-ab.mjs viewDistOf. */
export async function viewDistNow(c) {
  const [vd, why] = await Promise.all([c.eval('window.omw.state.viewDistance||""').catch(() => ''),
    c.eval('window.omw.state.viewDistanceWhy||""').catch(() => '')]);
  return viewDistOf(vd, why);
}

/**
 * OT3-1008: holds the dynamic view distance at `to` ('max' = the tier's ceiling, or units) with the
 * 'vdpin:' test hook and polls the mirror until it says so. A renderer A/B shoots both renderers at
 * one distance this way, not each at the one its own frame time earned. Returns { ok, free (the
 * controller's own distance just before), pinned, problem }.
 */
export async function pinViewDistance(ctx, c, { to = 'max', timeoutMs = 10_000 } = {}) {
  const free = await viewDistNow(c);
  await c.cmd(`vdpin:${to}`).catch(() => {});
  const until = Date.now() + timeoutMs;
  let v = free;
  while (Date.now() < until) {
    v = await viewDistNow(c);
    if (pinLanded(v, to)) return { ok: true, free, pinned: v, problem: null };
    await ctx.sleep(250);
  }
  return { ok: false, free, pinned: v,
    problem: `the view distance did not pin (vdpin:${to}): the mirror says ${v.raw} (an engine baked before OT3-1008: rebake)` };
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
export async function reachPose(ctx, c, want, { snap = true, tries = POSE_TRIES, rec = 'fargoth' } = {}) {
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
    if (chk.camera && chk.measured?.cam && chk.measured.cam.mode !== 'FirstPerson') await setupCamera(ctx, c, rec).catch(() => {});
  }
  throw new Error(`pose not reached after ${tries} tries: wanted ${JSON.stringify({ x: want.x, y: want.y, yaw: want.yaw, pitch: want.pitch })}, `
    + `measured ${JSON.stringify(chk?.measured)}: ${chk?.off.join('; ')}`);
}

/** The player `npc.distance` units in front of an NPC, looking at it along `yaw` (a SetPos run in the NPC's own context: the peer owns NPCs). Returns [before, after]. */
export async function standBeforeNpc(ctx, c, { npc, yaw }) {
  const p = await poseNow(c), a = (yaw * Math.PI) / 180;
  await runLine(ctx, c, npc.rec, `Player->SetPos X, ( GetPos X + ${-Math.round(npc.distance * Math.sin(a))} )`);
  await runLine(ctx, c, npc.rec, `Player->SetPos Y, ( GetPos Y + ${-Math.round(npc.distance * Math.cos(a))} )`);
  await runLine(ctx, c, npc.rec, 'Player->SetPos Z, ( GetPos Z )');
  await ctx.sleep(3000);
  return [p, await poseNow(c)];
}

const errMsg = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 400);
const hourOf = async (c) => Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"').catch(() => '{}')) || '{}').gameHour);

/**
 * The character's clock to `hour` on a frozen world clock (s990's rest, OT3-979; the scenario's
 * serverRules must be look-ab.mjs SERVER_RULES so the rest is kept whole): rest: the hours to it,
 * wait for its WorldTimeRequest, then for the clock to stop moving (a handed-back rest slews over
 * ~6 s), then read it. Returns { h0, rest, hour, requests, refused, problem } (problem: null, or
 * hourCheck's line plus the request counters).
 */
export async function pinHour(ctx, c, hour) {
  const h0 = await hourOf(c);
  const rest = restHoursTo(h0, hour);
  const out = { h0, rest, hour: h0, requests: null, refused: null, problem: null };
  const why = [];
  if (rest > 0) {
    const reqs0 = Number(await c.eval('window.omw.state.timeRequests||0').catch(() => 0));
    await c.cmd(`rest:${rest}`).catch((e) => why.push(`rest:${rest}: ${errMsg(e)}`));
    const sent = await c.waitFor(`Number(window.omw.state.timeRequests||0) > ${reqs0}`, 15_000, `rest:${rest} sent its WorldTimeRequest`).then(() => true, () => false);
    if (!sent) why.push(`rest:${rest} sent no WorldTimeRequest (timeRequests stayed ${reqs0})`);
    let h = await hourOf(c);
    for (const end = Date.now() + 30_000; Date.now() < end;) {
      await ctx.sleep(2000);
      const prev = h;
      h = await hourOf(c);
      if (Math.abs(h - prev) < 0.02) break;
    }
    out.requests = Number(await c.eval('window.omw.state.timeRequests||0').catch(() => NaN));
    out.refused = Number(await c.eval('window.omw.state.timeRefused||0').catch(() => NaN));
  }
  out.hour = await hourOf(c);
  const miss = hourCheck({ h0, rest, hour: out.hour, want: hour });
  if (miss) why.push(`${miss}; timeRequests ${out.requests ?? '-'}, timeRefused ${out.refused ?? '-'}`);
  out.problem = why.length ? why.join('; ') : null;
  return out;
}

/** The clock's verdict later on (after the last shot): null, or hourCheck's line. */
export async function hourStill(c, { h0, rest }, hour, when = 'after the last shot') {
  return hourCheck({ h0, rest, hour: await hourOf(c), want: hour, when });
}

/**
 * Forces weather index `weather` (look-ab.mjs WEATHER) in each of `regions` the way a quest would
 * (`ChangeWeather "<region>" <n>` on `rec`, the mwscript: hook: this character's own sky, OT3-278)
 * and waits until the page has filed each override. Returns the regions filed; logs the others.
 */
export async function forceWeather(ctx, c, regions, weather, rec = 'fargoth') {
  const filed = [];
  for (const region of regions) {
    try {
      await runLine(ctx, c, rec, `ChangeWeather "${region}" ${weather}`);
      const mark = `w:${region.toLowerCase()}=${weather}`;
      await c.waitFor(`String(window.omw.state.weatherOverrides||"").split(",").indexOf(${JSON.stringify(mark)}) >= 0`, 30_000, `${c.name}: ${mark} filed`);
      filed.push(region);
    } catch (e) {
      ctx.log(`  ${c.name}: weather ${weather} in ${region} not filed: ${errMsg(e)}`);
    }
  }
  return filed;
}

/**
 * Polls the page counters (look-ab.mjs SETTLE_SAMPLE: StreamFS reads, object paging, the frame
 * mean) every 500 ms until settleVerdict says done: at least minS, quietS without a change, at
 * most capS (then unsettled, reported). Returns { verdict, first, last }.
 */
export async function settleScene(ctx, c, { minS = 6, quietS = 4, capS = 90 } = {}) {
  const t0 = Date.now();
  const samples = [];
  let first = null, last = null, v = null;
  for (;;) {
    const s = JSON.parse(String(await c.eval(SETTLE_SAMPLE).catch(() => 'null')) || 'null');
    if (s) {
      last = { ...s, t: Date.now() - t0 };
      first ??= last;
      samples.push(last);
    }
    v = settleVerdict(samples, { minMs: minS * 1000, quietMs: quietS * 1000, capMs: capS * 1000 });
    if (v.done || Date.now() - t0 > (capS + 30) * 1000) break;
    await ctx.sleep(500);
  }
  return { verdict: v, first, last };
}
