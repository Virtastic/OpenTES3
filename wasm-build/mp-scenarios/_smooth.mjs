// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Shared by s2093-s2095 (findings 826-829): what the player sees between two moments, frame by frame. Library,
// not a scenario. The frame times and their causes are _hitch.mjs's; beside them, for every WebGPU frame, whether it
// left a draw out because its pipeline still compiles (Module._omw_wgpu_picture_waiting, finding 829). The pure
// functions are checked by server/test/webgpu-smoothscenarios.test.ts.
import { RECORDER, TAKE, analyse, markExpr } from './_hitch.mjs';

/** window.__omwHoles: [time, 1 = something was left out] per WebGPU frame, from the first engine frame on. */
export const HOLES = `(function(){ var H = window.__omwHoles = [], last = -1;
  function tick(ts){
    requestAnimationFrame(tick);
    var M = window.Module;
    if (!M || M.__omwRunning === undefined || typeof M._omw_wgpu_picture_waiting !== 'function') return;
    var n = M._omw_webgpu_frames();
    if (n === last) return;
    last = n; H.push(ts, M._omw_wgpu_picture_waiting());
  }
  requestAnimationFrame(tick); })()`;
/** launchClient's newDocScript: both recorders run before the page's own scripts. */
export const RECORD = `${RECORDER};${HOLES};`;

export const mark = (c, kind, what = '') => c.eval(markExpr(kind, what));
/** Everything since the last take: { a: _hitch analyse(), h: holesOf(), n: WebGPU frames }. */
export async function take(c) {
  const seg = JSON.parse(String(await c.eval(TAKE)));
  const holes = JSON.parse(String(await c.eval('(function(){ var h = window.__omwHoles || []; var s = JSON.stringify(h); h.length = 0; return s; })()')));
  return { a: analyse(seg), h: holesOf(holes), when: holeTimes(holes) };
}

/** When the picture had holes: ['from-to' in ms since the stretch began]. */
export function holeTimes(list) {
  const out = [], t0 = list[0] ?? 0;
  let from = null, last = 0;
  for (let i = 0; i + 1 < list.length; i += 2) {
    const t = Math.round(list[i] - t0);
    if (list[i + 1]) { from ??= t; last = t; } else if (from !== null) { out.push(`${from}-${last}`); from = null; }
  }
  if (from !== null) out.push(`${from}-${last}`);
  return out;
}

/** Frames with a hole, the longest stretch of them (ms), and how long the picture has been whole at the end (ms). */
export function holesOf(list) {
  let frames = 0, holed = 0, from = null, longest = 0, lastHole = null, first = null, end = null;
  for (let i = 0; i + 1 < list.length; i += 2) {
    const [t, hole] = [list[i], list[i + 1]];
    frames++; first ??= t; end = t;
    if (hole) { holed++; from ??= t; lastHole = t; continue; }
    if (from !== null) { longest = Math.max(longest, t - from); from = null; }
  }
  if (from !== null) longest = Math.max(longest, end - from);
  return { frames, holed, longestMs: Math.round(longest), wholeMs: Math.round(end === null ? 0 : end - (lastHole ?? first)) };
}

/** The gaps the renderer answers for: not under the loading screen, and not a file still on its way (findings 920-923). */
export const ownGaps = (a) => a.hitches.filter((h) => !h.causes.includes('loading-screen') && !h.causes.includes('asset-fetch'));

/** What is wrong with a stretch of play; [] when it was smooth. */
export function smoothProblems(what, { a, h }, { worstMs = 1000, over100 = 10, wholeAtEndMs = 0 } = {}) {
  const own = ownGaps(a), out = [];
  if (!(a.play.frames > 30) || !(h.frames > 30)) out.push(`${what}: ${a.play.frames} frames, ${h.frames} of them WebGPU's: nothing to judge`);
  if (own.length && own[0].ms > worstMs) out.push(`${what}: a frame of ${own[0].ms} ms (${own[0].causes.join(', ')}), limit ${worstMs}`);
  if (own.length > over100) out.push(`${what}: ${own.length} frames over 100 ms, limit ${over100}`);
  if (h.wholeMs < wholeAtEndMs) out.push(`${what}: standing still, the picture still had a hole ${h.wholeMs} ms before the end`);
  return out;
}

export const line = (what, { a, h }) => `${what}: ${a.play.frames} frames, p50 ${a.play.p50} p95 ${a.play.p95} max ${a.play.max} ms, over 100 ms ${a.play.over100}`
  + ` (${ownGaps(a).length} the renderer's own: ${ownGaps(a).slice(0, 5).map((x) => `${x.ms} ${x.causes.join('+')}`).join(', ') || 'none'}); with a hole ${h.holed} of ${h.frames}, longest ${h.longestMs} ms`;
