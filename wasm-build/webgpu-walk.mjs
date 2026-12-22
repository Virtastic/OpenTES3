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

/** The yaw (degrees, the engine's convention: 0 = north (+y), 90 = east) from `from` to `to`. */
export function yawTo(from, to) {
  const r = (Math.atan2(to.x - from.x, to.y - from.y) * 180) / Math.PI;
  return Math.round(r * 100) / 100;
}

/**
 * Where the shots are taken from (OT3-966, s990's way since 86efbfbb): absolute world positions,
 * the same on both renderer passes. Exteriors: snapto: (onGround, z only a start height above the
 * surface: the trace lands on whatever stands there). The interior arrival is Caius Cosades'
 * door destination (Morrowind.esm, the Balmora door's DODT: 163,-228,192, rotation 0 = facing
 * north into the house).
 */
export const SPOTS = {
  spawn: { x: -12288, y: -69632, z: 120 }, // ?start=Seyda Neen (s990 SPOTS.spawn)
  // 350 u ahead of the spawn along the street view: the watcher stands in the walker's frame.
  street: { x: -11945, y: -69563, z: 120 },
  // The region line: the watcher in -2,-7 east of the line, the walker past it (the 833e1eaf run
  // reached -12622,-56919 after its second burst), both in Ascadian Isles.
  regionWatch: { x: -11800, y: -56300, z: 1000 },
  regionWalker: { x: -12550, y: -56900, z: 900 },
  // The Balmora strider port (Darvame Hleran's DODT 0), the watcher 170 u behind the walker, and
  // the spot the walker reached walking 257 u on into Balmora (833e1eaf).
  port: { x: -21319, y: -18232, z: 1300 },
  portBehind: { x: -21380, y: -18400, z: 1300 },
  intoBalmora: { x: -21229, y: -17991, z: 1300 },
  // Inside Caius Cosades' house (the door's destination) and outside its door (the interior's
  // own exit destination, s444).
  houseArrival: { x: 163, y: -228, z: 192 },
  houseOutside: { x: -15263, y: -12790, z: 541 },
};

const pose = (spot, yaw, pitch) => ({ ...SPOTS[spot], spot, yaw, pitch });

/**
 * The fixed views, in the order the walk reaches them: one absolute camera pose each, applied in
 * first person with the idle vanity orbit off and READ BACK from the pose mirror until it matches
 * (look-ab.mjs poseCheck), so a WebGL2/WebGPU pair is the same camera. `who`: whose screen (a =
 * the walker, b = the watcher); `shooter`: that client's pose ({ x, y, z, yaw, pitch }, degrees,
 * pitch > 0 looks down); `subject`: where the OTHER client is snapped first (null: it stays where
 * the walk left it). `interior`: the shooter is not snapped (the door put it at the spot), only
 * checked and turned. `night`: shot at NIGHT_HOUR outdoors (a darker frame is allowed).
 */
export const VIEWS = [
  { name: 'seyda-street', who: 'a', night: true, shooter: pose('spawn', 78.7, 3.7), subject: SPOTS.street,
    what: 'Seyda Neen at night from the spawn, east down the street (lanterns, windows, the watcher in frame)' },
  { name: 'region-watch', who: 'b', night: true, shooter: pose('regionWatch', yawTo(SPOTS.regionWatch, SPOTS.regionWalker), 4), subject: SPOTS.regionWalker,
    what: 'the watcher in -2,-7 (Ascadian Isles) looks at the walker who crossed from -2,-8 (Bitter Coast) on foot' },
  { name: 'region-south', who: 'a', night: true, shooter: pose('regionWalker', 180, 2.7), subject: null,
    what: 'from past the region line, south over Seyda Neen and the Bitter Coast at night (distant land, water)' },
  { name: 'balmora-port', who: 'a', night: true, shooter: pose('port', 20.4, 1.3), subject: SPOTS.portBehind,
    what: 'off the silt strider at the Balmora port (-3,-3), north into Balmora at night' },
  { name: 'balmora-watch', who: 'b', night: true, shooter: pose('port', yawTo(SPOTS.port, SPOTS.intoBalmora), 3), subject: SPOTS.intoBalmora,
    what: 'the watcher, who followed the strider, looks at the walker on the way into Balmora at night' },
  { name: 'interior', who: 'a', night: false, interior: true, shooter: pose('houseArrival', 0, 5), subject: null,
    what: "inside Caius Cosades' house from its door, alone: interior lights, ambient and fog" },
  { name: 'interior-watch', who: 'b', night: false, interior: true, shooter: pose('houseArrival', 0, 5), subject: null,
    what: 'the watcher came through the same door and looks into the house at the walker' },
  { name: 'balmora-street', who: 'a', night: true, shooter: pose('houseOutside', -116.57, 2.56), subject: null,
    what: "back out of Caius Cosades' door, down the Balmora street at night" },
];

export const viewNamed = (name) => VIEWS.find((v) => v.name === name) ?? null;

/** The PNG of a view on a renderer: <renderer>-<view>.png (in harness-out/webgpu-walk/). */
export const shotFile = (renderer, view) => `${renderer}-${view}.png`;

/**
 * OT3-1006: THE WATCHER ON THE MOVER'S SPOT. A party follow lands the member on the leader's very
 * spot (server social.ts partyFollow, as a vanilla companion lands on the player's), and both
 * clients boot on the same ?start spot. The watcher's copy of the mover cannot stand inside the
 * watcher's own body: on 0ed264dd's s992 it was held 57-72 u off at the Balmora port for the whole
 * 30 s ("did not converge (72.1 u, eps 64)"; best 69.7), while the stream was right. Then the
 * convergence says nothing about the stream, so the MOVER steps off first (as a player would) and
 * the copy is judged on a spot it can take. `onOwnSpot`: the two poses closer than `r` flat, on one
 * level. A body is ~58 u across, so a copy held a body's width off the watcher and judged against
 * the 64 u eps needs the mover more than ~96 u from the watcher to have a fair spot.
 */
export const OWN_SPOT = 96;
export function onOwnSpot(p, q, r = OWN_SPOT) {
  if (!p || !q) return false;
  return Math.hypot(p.x - q.x, p.y - q.y) < r && Math.abs((p.z ?? 0) - (q.z ?? 0)) < 128;
}

/**
 * Where the mover turns to step off the watcher's spot: sideways to the line from its copy (held
 * beside the watcher) to the watcher, so the new spot is clear of both bodies; the `k`th retry
 * turns another 90 degrees (a rail, a wall). No copy, or one on the spot: east, then round. The
 * point is `far` u out, to face.
 */
export function stepOffPoint(watcher, mover, puppet, k = 0, far = 600) {
  let ax = 1, ay = 0;
  if (puppet && watcher) {
    const dx = watcher.x - puppet.x, dy = watcher.y - puppet.y, d = Math.hypot(dx, dy);
    if (d > 8) { ax = -dy / d; ay = dx / d; }
  }
  const t = (k % 4) * (Math.PI / 2);
  const [ux, uy] = [ax * Math.cos(t) - ay * Math.sin(t), ax * Math.sin(t) + ay * Math.cos(t)];
  const o = mover ?? watcher;
  return { x: Math.round(o.x + ux * far), y: Math.round(o.y + uy * far) };
}

/**
 * A rendered scene (image-diff.mjs sceneStats), not a black, white or one-colour frame. A night
 * exterior is allowed a darker mean (4 instead of 8: Morrowind's night sky over unlit land), and
 * is judged one colour by `fineDominant` (5 bits a channel), not the 4-bit `dominant` (OT3-966):
 * at hour 23 every view puts 40-54% of its pixels in the one 4-bit bucket of channels < 16 and
 * 204-333 colours (s992 on 79e64d78 failed a real Balmora street on WebGL2, 54%, and a real
 * region-line view on WebGPU, 54%, on that coin toss), while at 5 bits the same views top out at
 * 20-34% and a void or a fog fill behind the HUD stays above 90%. The 4-bit colour count carries
 * nothing at night (a black frame with the HUD drawn has 190-206), so NIGHT_MIN_COLOURS only
 * keeps out a frame with almost nothing drawn.
 */
export const NIGHT_MIN_COLOURS = 150;
export const MAX_ONE_COLOUR = 0.5;
/**
 * OT3-1295: a SPARSE view is mostly water and sky (s1068's seyda-shore, seyda-coast, balmora-street):
 * real frames with 182-197 colours at 4 bits, 8-21% in one colour. The colour floor drops to 150 and
 * one colour may hold a quarter of the frame at most; a black, white or one-colour frame still fails.
 */
export const SPARSE_MIN_COLOURS = 150;
export const SPARSE_MAX_ONE_COLOUR = 0.25;
export function isScene(stats, { night = false, sparse = false } = {}) {
  if (!stats) return false;
  if (!(stats.meanLum < 245)) return false;
  if (!night) {
    // The sparse rule is enough for any day view too: s1002's hill-ground was a correct frame at 199 colours and 24%.
    const isSparse = stats.colours > SPARSE_MIN_COLOURS && stats.dominant < SPARSE_MAX_ONE_COLOUR && stats.meanLum > 8;
    if (sparse || isSparse) return isSparse;
  }
  if (night) {
    const oneColour = stats.fineDominant ?? stats.dominant;
    return stats.colours > NIGHT_MIN_COLOURS && oneColour < MAX_ONE_COLOUR && stats.meanLum > 4;
  }
  return stats.colours > 200 && stats.dominant < MAX_ONE_COLOUR && stats.meanLum > 8;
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

/**
 * OT3-966: WHAT MAKES A PAIR THE SAME PICTURE, AND WHAT FAILS IT. webgpu-b7c6786's s992 shot the
 * WebGL2 pass in rain and the WebGPU pass under a clear sky: the WebGL2 client joined while the
 * Bitter Coast was turning to Rain ("weather applied: bitter coast region current=0.0 next=4.0"),
 * and the forced Clear queued behind that transition (WeatherManager::addWeatherTransition), so a
 * fixed 60 s wait proved nothing; and each pass ran at the view distance its own frame time earned
 * (OT3-1008: WebGPU at the floor, fogged a few cells out). Rain against stars, or two fog
 * distances, is not a renderer difference. A view records the sky the engine drew at the shot
 * (`sky`: the skyWeather mirror, { current, next, transition }; null indoors or on an engine
 * without the mirror) and the view distance (`viewDist`); `magenta` is image-diff.mjs
 * warningMagenta. `gl` and `gpu` are the two passes' view records.
 * Returns { comparable, ok, reasons }: comparable false when the skies or view distances differ
 * (the pair says nothing about the renderers); ok false when it is not comparable, or when WebGPU
 * draws more missing-texture magenta than WebGL2 by more than `maxExtraMagenta` of the frame.
 */
export const MAX_EXTRA_MAGENTA = 0.001;
const skyKey = (s) => (s && Number.isFinite(s.current) ? `${s.current}${Number.isFinite(s.next) && s.next !== s.current ? `->${s.next}` : ''}` : null);
export function pairVerdict(gl, gpu, { maxExtraMagenta = MAX_EXTRA_MAGENTA } = {}) {
  const reasons = [];
  let comparable = true;
  const [ka, kb] = [skyKey(gl?.sky), skyKey(gpu?.sky)];
  if (ka !== null && kb !== null && ka !== kb) {
    comparable = false;
    reasons.push(`different skies (webgl2 drew weather ${ka}, webgpu ${kb}): not the same picture`);
  }
  const [va, vb] = [gl?.viewDist, gpu?.viewDist];
  if (Number.isFinite(va) && Number.isFinite(vb) && va !== vb) {
    comparable = false;
    reasons.push(`different view distances (webgl2 ${va}, webgpu ${vb}): not the same picture`);
  }
  const [ma, mb] = [gl?.magenta?.share, gpu?.magenta?.share];
  if (Number.isFinite(ma) && Number.isFinite(mb) && mb - ma > maxExtraMagenta) {
    reasons.push(`WebGPU draws missing-texture magenta on ${Math.round(mb * 10000) / 100}% of the frame, WebGL2 on ${Math.round(ma * 10000) / 100}%`);
  }
  return { comparable, ok: reasons.length === 0, reasons };
}

/**
 * The page's own top-centre notes are HTML over the canvas, not either renderer's output: the
 * pointer-lock hint ("Mouse released...", play/index.html #omw-lock-hint) showed on every WebGPU
 * view after the strider's Travel-window click on webgpu-b7c6786. Hidden for the shots (visibility,
 * which the page's 0.5 s tick never touches; it toggles display), so a pair compares the scene.
 */
export const HIDE_PAGE_NOTES = "(function(){if(!document.getElementById('omw-s992-notes')){var s=document.createElement('style');s.id='omw-s992-notes';"
  + "s.textContent='#omw-lock-hint,#omw-pad-note{visibility:hidden !important}';document.head.appendChild(s);}"
  + "var h=document.getElementById('omw-lock-hint');return h&&h.style.display!=='none'?'lock hint hidden':'no note';})()";

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pct = (x) => (Number.isFinite(x) ? `${Math.round(x * 1000) / 10}%` : '-');
const ms = (x) => (Number.isFinite(x) ? `${x} ms` : '-');

/**
 * The contact sheet for the coordinator to judge by eye: one row per view, WebGL2 | WebGPU | the
 * heat map, with the ssim, the share of differing pixels and each side's frame time. NOT a
 * verdict: the thresholds s989 uses (ssim >= 0.80, <= 10 % differ) are printed beside each row
 * for orientation only (S992_PARITY_GATE=1 makes them one). `reasons` (pairVerdict: different skies or
 * view distances, missing-texture magenta) are printed in bold: those ARE failures of the pass.
 * rows: [{ view, webgl2, webgpu, diff, ssim, diffShare, gl: {p50,p95}, gpu: {p50,p95}, reasons, error }].
 */
export function contactSheet(rows, { engine = '', when = '' } = {}) {
  const what = (name) => viewNamed(name)?.what ?? '';
  const body = rows.map((r) => `<tr><th>${esc(r.view)}<div class="w">${esc(what(r.view))}</div>`
    + `<div class="n">${r.error ? esc(r.error) : `ssim ${r.ssim} · ${pct(r.diffShare)} differ${r.ssim >= 0.8 && r.diffShare <= 0.1 ? '' : ' · <b>outside s989\'s provisional thresholds</b>'}`}</div>`
    + `${r.reasons?.length ? `<div class="n"><b>${r.reasons.map(esc).join('; ')}</b></div>` : ''}`
    + `<div class="n">WebGL2 p50 ${ms(r.gl?.p50)} p95 ${ms(r.gl?.p95)} · WebGPU p50 ${ms(r.gpu?.p50)} p95 ${ms(r.gpu?.p95)}</div></th>`
    + `<td><img src="${esc(r.webgl2)}" alt="webgl2 ${esc(r.view)}"></td><td><img src="${esc(r.webgpu)}" alt="webgpu ${esc(r.view)}"></td>`
    + `<td>${r.diff ? `<img src="${esc(r.diff)}" alt="diff ${esc(r.view)}">` : '-'}</td></tr>`).join('\n');
  return `<!doctype html><meta charset="utf-8"><title>WebGPU walk</title>
<style>:root{color-scheme:light dark}body{font:14px system-ui,sans-serif;margin:16px;background:Canvas;color:CanvasText}
table{border-collapse:collapse}th,td{border:1px solid #8884;padding:6px;vertical-align:top}th{text-align:left;width:18em}
img{width:420px;max-width:30vw;height:auto;display:block}.w{font-weight:normal;opacity:.8;margin:4px 0}.n{font-weight:normal;font-size:12px}</style>
<h1>s992 WebGPU walk: WebGL2 | WebGPU | difference</h1>
<p>OT3-966, WG6 acceptance. Engine ${esc(engine)}${when ? `, ${esc(when)}` : ''}. Judge by eye: fog, lights at night, the puppet. The ssim and differing share are orientation, not a verdict (unless S992_PARITY_GATE=1); a reason line under them (different skies or view distances, missing-texture magenta) failed the pass.</p>
<table><tr><th>view</th><th>WebGL2</th><th>WebGPU</th><th>difference (heat map)</th></tr>
${body}
</table>
`;
}
