// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-966 (WG6 acceptance walk): the pure half of s992-webgpu-walk. The places the walk stands,
// the fixed views it shoots, what counts as a WebGPU fault in a client's console, the dropped-frame
// verdict, and the WebGL2/WebGPU contact sheet. Kept out of the scenario so server/test can pin it
// (and pin the log patterns to the lines the C++ prints) without a browser.

/** The night the walk is shot at (game hour, the character's own clock: rest:, [time] scale = 0). */
export const NIGHT_HOUR = 23;

/** The weather forced in every region the walk crosses (ChangeWeather on Fargoth, s990's way),
 *  so the two renderer passes see the same sky. Clear = 0 (core.weather.records order). */
export const WALK_REGIONS = ['Bitter Coast Region', 'Ascadian Isles Region', 'West Gash Region'];
export const CLEAR = 0;

/** Where the walk stands (world units, read from Morrowind.esm: CELL RGNN, LAND VHGT, NPC_ DODT,
 *  and the door destination s444 uses). */
export const PLACES = {
  // The region line on foot: -2,-8 is Bitter Coast, -2,-7 is Ascadian Isles (the cell edge is
  // y = -57344). Along x = -12500 the land climbs gently, 224 u at the start to 608 u at -56600
  // (about 15 degrees): no water, no cliff. The watcher stands in -2,-7, east of the line A walks,
  // and looks back at A coming up the slope.
  foot: { start: { x: -12500, y: -58100, z: 600 }, startCell: '-2,-8', toCell: '-2,-7',
    watch: { x: -11800, y: -56300, z: 1000 }, north: { x: -12500, y: -40000 } },
  // Darvame Hleran's first destination (DODT 0: -21319,-18232,1178): the Balmora strider port,
  // cell -3,-3 (West Gash). The Travel window lists it first (s407's server log: -2,-9 -> -3,-3).
  strider: { npc: 'darvame hleran', toCell: '-3,-3', to: { x: -21319, y: -18232, z: 1178 } },
  // Caius Cosades' house, Balmora: the interior's own exit destination is the spot outside its
  // door (s444), so door:enter there walks through that door.
  house: { cell: "Balmora, Caius Cosades' House", outsideCell: '-2,-2', outside: { x: -15263, y: -12790, z: 541 } },
};

/**
 * The fixed views, in the order the walk reaches them. `who`: whose screen (a = the walker,
 * b = the watcher). `aim`: how the camera is turned (face:) from the shooter's pose:
 *   { dx, dy, dz }   offsets from the shooter's pose;
 *   { x, y, dz }     an absolute target, dz relative to the shooter's height;
 *   { ahead, dz }    `ahead` units along the shooter's own yaw (an interior has no fixed compass);
 *   { at: 'a' }      the walker's own pose (the watcher looking at the walker's puppet).
 * `night`: shot at NIGHT_HOUR outdoors, so the rendered-scene test allows a darker frame.
 */
export const VIEWS = [
  { name: 'seyda-street', who: 'a', night: true, aim: { dx: 3000, dy: 600, dz: -100 }, what: 'Seyda Neen at night from the spawn, east down the street (lanterns, windows, NPCs)' },
  { name: 'region-watch', who: 'b', night: true, aim: { at: 'a' }, what: 'the watcher in -2,-7 (Ascadian Isles) looks at the walker who just crossed from -2,-8 (Bitter Coast) on foot' },
  { name: 'region-south', who: 'a', night: true, aim: { x: -12500, y: -72000, dz: -700 }, what: 'from the region line, south over Seyda Neen and the Bitter Coast at night (distant land, water)' },
  { name: 'balmora-port', who: 'a', night: true, aim: { x: -19000, y: -12000, dz: -150 }, what: 'off the silt strider at the Balmora port (-3,-3), north into Balmora at night; the walker then walks on while the puppet on the watcher follows' },
  { name: 'balmora-watch', who: 'b', night: true, aim: { at: 'a' }, what: 'the watcher, who followed the strider, looks at the walker in Balmora at night' },
  { name: 'interior', who: 'a', night: false, aim: { ahead: 1200, dz: -120 }, what: "inside Caius Cosades' house through its door: interior lights, ambient and fog" },
  { name: 'interior-watch', who: 'b', night: false, aim: { at: 'a' }, what: 'the watcher followed through the door and looks at the walker indoors' },
  { name: 'balmora-street', who: 'a', night: true, aim: { dx: -3000, dy: -1500, dz: -150 }, what: "back out of Caius Cosades' door, down the Balmora street at night" },
];

export const viewNamed = (name) => VIEWS.find((v) => v.name === name) ?? null;

/** The face: target of a view's aim from the shooter's pose (and the walker's, for at: 'a'). */
export function aimTarget(aim, pose, walkerPose = null) {
  if (!pose) throw new Error('aimTarget: no pose');
  const r = (n) => Math.round(n);
  if (aim.at === 'a') {
    if (!walkerPose) throw new Error('aimTarget: the walker has no pose');
    return { x: r(walkerPose.x), y: r(walkerPose.y), z: r(walkerPose.z + 60) }; // the chest, not the feet
  }
  if (Number.isFinite(aim.ahead)) {
    const yaw = Number.isFinite(pose.yaw) ? pose.yaw : 0; // OpenMW yaw: 0 = +y, +pi/2 = +x (player.lua face:)
    return { x: r(pose.x + aim.ahead * Math.sin(yaw)), y: r(pose.y + aim.ahead * Math.cos(yaw)), z: r(pose.z + (aim.dz ?? 0)) };
  }
  if (Number.isFinite(aim.x) && Number.isFinite(aim.y)) return { x: r(aim.x), y: r(aim.y), z: r(pose.z + (aim.dz ?? 0)) };
  return { x: r(pose.x + (aim.dx ?? 0)), y: r(pose.y + (aim.dy ?? 0)), z: r(pose.z + (aim.dz ?? 0)) };
}

/** The PNG of a view on a renderer: <renderer>-<view>.png (in harness-out/webgpu-walk/). */
export const shotFile = (renderer, view) => `${renderer}-${view}.png`;

/**
 * A rendered scene (image-diff.mjs sceneStats), not a black, white or one-colour frame. A night
 * exterior is allowed a darker mean (4 instead of 8: Morrowind's night sky over unlit land).
 */
export function isScene(stats, { night = false } = {}) {
  if (!stats) return false;
  return stats.colours > 200 && stats.dominant < 0.5 && stats.meanLum > (night ? 4 : 8) && stats.meanLum < 245;
}

// What a WebGPU client's console may not say (the engine's own printf lines):
//   omw_webgpu.cpp onUncapturedError  "[gpu] error type=%d: %s"  (a validation error: the frame's
//     command buffer, or a whole pass, is thrown away);
//   osg_wgpu_bridge.cpp               "[gpu] not recorded: <class>", "[gpu] texture class not
//     recorded: <class>", "[gpu] particle ... not recorded", "[gpu] terrain composite map
//     without a render target texture: not recorded", "[gpu] post: ...: not recorded" (something
//     WebGL2 draws that WebGPU silently does not);
//   omw_webgpu.cpp onDeviceLost       "[gpu] device lost reason=%d: %s" (every later frame lost).
export const GPU_ERROR_RE = /\[gpu\] error type=/;
export const GPU_NOT_RECORDED_RE = /\[gpu\][^\r\n]*not recorded/;
export const GPU_LOST_RE = /\[gpu\] device lost reason=/;
/** Logged, not judged: the steady-state counters wgpu_scene.cpp prints. */
export const GPU_COUNTERS_RE = /\[gpu\] frame \d+: draws=\d+ skipped=\d+/;

/** The distinct offending lines of a console (an array of lines), by kind. */
export function gpuFaults(lines) {
  const uniq = (re) => [...new Set((lines ?? []).filter((l) => re.test(l)).map((l) => String(l).trim()))];
  return { errors: uniq(GPU_ERROR_RE), notRecorded: uniq(GPU_NOT_RECORDED_RE), lost: uniq(GPU_LOST_RE) };
}

/**
 * Frames dropped over a sample window on a WebGPU client: `ticks` requestAnimationFrame callbacks
 * the page saw (the engine's pump rides the same rAF, one engine frame a tick), `presented` the
 * surface textures the engine acquired over the same window (Module._omw_webgpu_frames delta),
 * `state` the device state at the end (omw_webgpu_state: 2 running, 3 failed, 4 lost).
 * Dropped when the device is not running, or when fewer than (1 - maxShare) of the ticks
 * presented a frame. { ok, share, reason }.
 */
export function dropVerdict({ ticks, presented, state }, maxShare = 0.1) {
  if (state !== undefined && state !== null && Number(state) !== 2) {
    return { ok: false, share: 1, reason: `the WebGPU device is not running (state ${state}: 3 failed, 4 lost)` };
  }
  if (!Number.isFinite(presented) || presented < 0) return { ok: false, share: 1, reason: 'the engine reported no WebGPU frame count (Module._omw_webgpu_frames missing)' };
  if (!Number.isFinite(ticks) || ticks <= 0) return { ok: false, share: 1, reason: 'no animation frame in the window (the page did not draw)' };
  const share = Math.max(0, Math.round((1 - presented / ticks) * 1000) / 1000);
  return share > maxShare
    ? { ok: false, share, reason: `${ticks - presented} of ${ticks} frames presented nothing (${Math.round(share * 1000) / 10}% > ${Math.round(maxShare * 1000) / 10}%)` }
    : { ok: true, share, reason: null };
}

/**
 * The views both renderer passes shot on the same engine, ready to diff: the two manifests
 * (<renderer>.json: { renderer, engine, views: [{ name, file }] }) are paired only when both
 * exist and name the same engine stamp, so a stale set from an older bake is never compared.
 * Returns { pairs: [{ view, webgl2, webgpu }], reason }.
 */
export function pairManifests(gl, gpu) {
  if (!gl || !gpu) return { pairs: [], reason: `no ${!gl ? 'webgl2' : 'webgpu'} pass on record yet` };
  if (gl.renderer !== 'webgl2' || gpu.renderer !== 'webgpu') return { pairs: [], reason: `the manifests name ${gl.renderer} and ${gpu.renderer}` };
  if (!gl.engine || gl.engine !== gpu.engine) return { pairs: [], reason: `different engines (webgl2 ${gl.engine}, webgpu ${gpu.engine}): run both passes on one bake (HARNESS_RENDERER=both)` };
  const pairs = [];
  for (const v of VIEWS) {
    const a = (gl.views ?? []).find((x) => x.name === v.name && x.file);
    const b = (gpu.views ?? []).find((x) => x.name === v.name && x.file);
    if (a && b) pairs.push({ view: v.name, webgl2: a.file, webgpu: b.file });
  }
  return { pairs, reason: pairs.length ? null : 'no view was shot on both renderers' };
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = (x) => (Number.isFinite(x) ? `${Math.round(x * 1000) / 10}%` : '-');
const ms = (x) => (Number.isFinite(x) ? `${x} ms` : '-');

/**
 * The contact sheet for the coordinator to judge by eye: one row per view, WebGL2 | WebGPU | the
 * heat map, with the ssim, the share of differing pixels and each side's frame time. NOT a
 * verdict: the thresholds s989 uses (ssim >= 0.80, <= 10 % differ) are printed beside each row
 * for orientation only. rows: [{ view, webgl2, webgpu, diff, ssim, diffShare, gl: {p50,p95}, gpu: {p50,p95}, error }].
 */
export function contactSheet(rows, { engine = '', when = '' } = {}) {
  const what = (name) => viewNamed(name)?.what ?? '';
  const body = rows.map((r) => `<tr><th>${esc(r.view)}<div class="w">${esc(what(r.view))}</div>`
    + `<div class="n">${r.error ? esc(r.error) : `ssim ${r.ssim} · ${pct(r.diffShare)} differ${r.ssim >= 0.8 && r.diffShare <= 0.1 ? '' : ' · <b>outside s989\'s provisional thresholds</b>'}`}</div>`
    + `<div class="n">WebGL2 p50 ${ms(r.gl?.p50)} p95 ${ms(r.gl?.p95)} · WebGPU p50 ${ms(r.gpu?.p50)} p95 ${ms(r.gpu?.p95)}</div></th>`
    + `<td><img src="${esc(r.webgl2)}" alt="webgl2 ${esc(r.view)}"></td><td><img src="${esc(r.webgpu)}" alt="webgpu ${esc(r.view)}"></td>`
    + `<td>${r.diff ? `<img src="${esc(r.diff)}" alt="diff ${esc(r.view)}">` : '-'}</td></tr>`).join('\n');
  return `<!doctype html><meta charset="utf-8"><title>WebGPU walk</title>
<style>:root{color-scheme:light dark}body{font:14px system-ui,sans-serif;margin:16px;background:Canvas;color:CanvasText}
table{border-collapse:collapse}th,td{border:1px solid #8884;padding:6px;vertical-align:top}th{text-align:left;width:18em}
img{width:420px;max-width:30vw;height:auto;display:block}.w{font-weight:normal;opacity:.8;margin:4px 0}.n{font-weight:normal;font-size:12px}</style>
<h1>s992 WebGPU walk: WebGL2 | WebGPU | difference</h1>
<p>OT3-966, WG6 acceptance. Engine ${esc(engine)}${when ? `, ${esc(when)}` : ''}. Judge by eye: missing or purple textures, fog, lights at night, the puppet. The numbers are orientation, not a verdict.</p>
<table><tr><th>view</th><th>WebGL2</th><th>WebGPU</th><th>difference (heat map)</th></tr>
${body}
</table>
`;
}
