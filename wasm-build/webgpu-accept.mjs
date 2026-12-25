// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// The pure half of the WebGPU acceptance scenarios s1010-s1013: what each one shoots, on which
// renderer, what the pair of pictures and the WebGPU client's console must say. Kept out of the
// scenarios so server/test/webgpu-accept.test.ts can pin the plans, the verdicts and the log
// patterns (against the lines the C++ prints) without a browser. The browser half is
// mp-scenarios/_abrun.mjs.
//
// Every scenario here runs BOTH renderers on ONE engine in ONE harness run, one client after the
// other (s989's way, launchClient opts.renderer: a WebGL2 client on angle-gpu and a WebGPU client
// on webgpu-gpu, the same GPU), so it needs HARNESS_RENDERER=webgpu (the WEBGPU=1 harness image)
// and an engine baked with OMW_WEBGPU=1 TEST_HOOKS=1. A webgl2-only container skips them.

import { poseOf as lookPose } from './look-ab.mjs';
import { isScene } from './webgpu-walk.mjs';

/** The pair thresholds (s989's provisional ones: ssim >= 0.80, <= 10 % of pixels differ). */
export const PAIR = { minSsim: 0.8, maxDiffShare: 0.1 };

/** Seyda Neen at noon in Clear, as s989/s990 shoot it. */
export const HOUR = 12;
export const CLEAR = 0;
export const SEYDA_REGIONS = ['Bitter Coast Region'];

/**
 * The fixed exterior views (absolute poses: look-ab.mjs SPOTS/VIEWS, yaw 0 = north, pitch > 0
 * looks down), the same on both renderers.
 *   inland  the horizon: half sky, half land (bloomlinear's sky test, the debug depth view)
 *   street  east down the Seyda Neen street: buildings, NPCs, sky
 */
export const VIEWS = {
  inland: { ...lookPose('inland'), what: 'inland to the horizon from the Seyda Neen start: sky over distant land' },
  street: { ...lookPose('street'), what: 'east down the Seyda Neen street: buildings, their shadows, the sky' },
  // OT3-962/984: the chimney smoke of the house east of the street (Morrowind.esm, cell -2,-9:
  // active_chimney_smoke02 at -11000.8,-69713.2,728.2, a particle system) from 350 u down the
  // street (webgpu-walk.mjs SPOTS.street), looking up at it: the smoke where it leaves the stack
  // and crosses the roof is where soft particles fade into geometry.
  chimney: { spot: 'street', x: -11945, y: -69563, z: 120, yaw: 99.04, pitch: -26, what: 'up at the chimney smoke over the roof east of the Seyda Neen street (soft particles against geometry)' },
};

/** A view by name, or throws (the plans name only views that exist). */
export function viewOf(name) {
  const v = VIEWS[name];
  if (!v) throw new Error(`no view "${name}" (webgpu-accept.mjs VIEWS has ${Object.keys(VIEWS).join(', ')})`);
  return v;
}

// ---------------------------------------------------------------------------------------------
// OT3-252 (WG10): post-processing. s1010.

/**
 * The shipped omwfx techniques (fsroot/resources/vfs/shaders/*.omwfx). internal_distortion is
 * internal: always first in the chain, never in the user's chain (getChain hides it), so the
 * chain `none` is it alone.
 */
export const TECHNIQUES = ['adjustments', 'bloomlinear', 'debug', 'internal_distortion'];

/** The chains s1010 draws, live, one after the other (pptoggle.lua through `pp:`). */
export const CHAINS = {
  adjustments: ['adjustments'], // the page default (play/index.html [Post Processing] chain)
  bloom: ['bloomlinear', 'adjustments'],
  debug: ['debug'], // uDisplayDepth defaults on: linear depth / far, sky white
  none: [], // internal_distortion alone (an identity without a distortion bin)
};

/**
 * s1010's plan. Boot `live` with the chain adjustments and walks the chain through
 * TOGGLES at each view, no reload, back to where it started: `back` must be the picture `start`
 * was (the toggle undoes itself), every step must change the picture (the toggle drew), and each
 * chain's pair must match across the renderers. Boot `msaa`: ?aa=4 with bloom from the URL, MSAA
 * and post on together (WebGPU: `[gpu] post targets WxH samples=4`; WebGL2 keeps its rule:
 * single-sample under post, the dropdown drives SSAA).
 */
export const POST_PLAN = {
  views: ['inland', 'street'],
  bloomView: 'inland', // the horizon: the sky band bloomlinear must light (bloomSkyLift)
  // The page's default chain is ssao, godrays, bloomlinear, adjustments on high (2026-12-09/10): each is off here, so
  // the boot chain is adjustments. LDR: BLOOM and SAME were measured without the HDR scene, whose eye adaptation
  // also goes on between two shots.
  live: { name: 'live', query: '&ssao=0&godrays=0&bloom=0&hdr=0', start: 'adjustments',
    steps: [
      { shot: 'adjustments', chain: 'adjustments', what: 'the default chain (adjustments: gamma, contrast)' },
      { shot: 'bloom', chain: 'bloom', what: 'bloomlinear switched on in front of adjustments' },
      { shot: 'debug', chain: 'debug', depthView: true, what: 'debug alone: the depth view' },
      { shot: 'none', chain: 'none', what: 'every user technique off: internal_distortion alone' },
      { shot: 'back', chain: 'adjustments', what: 'adjustments switched on again: the first picture', same: 'adjustments' },
    ] },
  msaa: { name: 'msaa', query: '&hdr=0&aa=4&ppchain=bloomlinear,adjustments', start: 'bloom', samples: 4,
    steps: [{ shot: 'msaa-bloom', chain: 'bloom', what: 'MSAA 4x with bloomlinear and adjustments from the URL' }] },
};

/** The `pp:` commands that take the chain `from` to `to` (names), in order: every technique of
 *  `from` not in `to` off, then each of `to` on at its index (enableTechnique re-inserts one that
 *  is on already, so a reorder is the same commands). */
export function chainCommands(from, to) {
  const f = (from ?? []).map((x) => String(x).toLowerCase()), t = (to ?? []).map((x) => String(x).toLowerCase());
  for (const n of t) if (!TECHNIQUES.includes(n) || n === 'internal_distortion') throw new Error(`"${n}" is not a user technique (${TECHNIQUES.join(', ')})`);
  const same = f.length === t.length && f.every((x, i) => x === t[i]);
  if (same) return [];
  return [...f.filter((n) => !t.includes(n)).map((n) => `pp:off:${n}`), ...t.map((n, i) => `pp:on:${n}:${i}`)];
}

/** The ppChain mirror ("bloomlinear,adjustments") as a list; [] for empty or missing. */
export const chainOfMirror = (m) => String(m ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
/** The mirror says the chain is `want` (names, in order). */
export const chainIs = (m, want) => {
  const got = chainOfMirror(m);
  return got.length === want.length && got.every((x, i) => x === String(want[i]).toLowerCase());
};

/** A toggle drew: the picture after a chain change is not the picture before it. Static scene,
 *  frozen clock: a technique switched on or off that leaves ssim >= CHANGED.maxSsim and under
 *  CHANGED.minDiffShare of the pixels changed did not reach the frame. Provisional. */
export const CHANGED = { maxSsim: 0.995, minDiffShare: 0.002 };
/** The toggle undid itself: back on the first chain, the first picture. Judged on the picture's
 *  tone, not on ssim alone: the world goes on between the two shots (an NPC walks through, the
 *  clouds drift, the haze settles), which cost ssim 0.96 at the horizon on both renderers on
 *  webgpu-b7c6786 with 0.05-0.25 % of the pixels changed. What the toggle changes is the whole
 *  picture's tone: the median luminance shift (image-diff.mjs lumShift) of adjustments switched off
 *  or on again was 11.9-14.2 there, a correct return 0-2.4. So: <= 2 % of the pixels changed, the
 *  median shift within SAME.maxLumShift, and ssim >= SAME.minSsim against a gross failure. */
export const SAME = { minSsim: 0.9, maxDiffShare: 0.02, maxLumShift: 4 };

/** { changed, reason } for two shots of one view on one renderer before and after a toggle. */
export function toggleChanged(cmp) {
  if (!cmp || !Number.isFinite(cmp.ssim)) return { changed: false, reason: 'not compared' };
  const changed = cmp.ssim < CHANGED.maxSsim || cmp.diffShare >= CHANGED.minDiffShare;
  return { changed, reason: changed ? null : `ssim ${cmp.ssim}, ${pct(cmp.diffShare)} differ: the picture did not change` };
}

/** { same, reason } for the shot back on the first chain against the first shot. */
export function toggleSame(cmp) {
  if (!cmp || !Number.isFinite(cmp.ssim) || !Number.isFinite(cmp.lumShift)) return { same: false, reason: 'not compared' };
  const same = cmp.ssim >= SAME.minSsim && cmp.diffShare <= SAME.maxDiffShare && Math.abs(cmp.lumShift) <= SAME.maxLumShift;
  return { same, reason: same ? null : `ssim ${cmp.ssim}, ${pct(cmp.diffShare)} differ, the tone ${cmp.lumShift > 0 ? '+' : ''}${cmp.lumShift} from the first picture` };
}

// The WebGPU post lines (wasm-build/webgpu): wg_post.cpp createPostTargets
//   "[gpu] post targets %dx%d samples=%u normals=%d depthResolve=%d"
// and the copy fallback the bridge takes when an omwfx pass has no WGSL module (the frame is the
// plain scene, so a technique that "matches" there matched nothing):
//   osg_wgpu_bridge.cpp "[gpu] post: an omwfx pass has no WGSL module".
export const POST_TARGETS_RE = /\[gpu\] post targets (\d+)x(\d+) samples=(\d+) normals=(\d) depthResolve=(\d+)/;
export const POST_NO_MODULE_RE = /\[gpu\] post: an omwfx pass has no WGSL module/;
export const POST_SCENE_RE = /\[gpu\] post: the scene renders into the post targets/;

/** The sample count of the newest post-targets line ({ w, h, samples, depthResolve }), or null. */
export function postTargets(lines) {
  let last = null;
  for (const l of lines ?? []) { const m = POST_TARGETS_RE.exec(l); if (m) last = { w: +m[1], h: +m[2], samples: +m[3], normals: +m[4], depthResolve: +m[5] }; }
  return last;
}

/** What a WebGPU client's post lines must say for a boot asking `samples`: [] or the problems. */
export function postProblems(lines, { samples = 1 } = {}) {
  const out = [];
  const t = postTargets(lines);
  if (!(lines ?? []).some((l) => POST_SCENE_RE.test(l))) out.push('no "[gpu] post: the scene renders into the post targets" line: the chain was never recorded');
  if (!t) out.push('no "[gpu] post targets" line');
  else if (t.samples !== samples) out.push(`post targets ${t.w}x${t.h} samples=${t.samples}, wanted samples=${samples}`);
  const miss = (lines ?? []).filter((l) => POST_NO_MODULE_RE.test(l));
  if (miss.length) out.push(`${miss.length} "[gpu] post: an omwfx pass has no WGSL module" line(s): the chain fell back to a copy (bake the omwfx WGSL)`);
  return out;
}

// ---------------------------------------------------------------------------------------------
// OT3-253 (WG11): GUI and maps. s1011.

/** Where the GUI tour stands: an interior (no sky, no weather, no clock: the world behind the
 *  windows is the same on both renderers), its trader the NPC the dialogue and the spellmaking
 *  window open on (SpellCreation takes any NPC as its target: SpellCreationDialog::setPtr). */
export const GUI_CELL = "Seyda Neen, Arrille's Tradehouse";
export const GUI_NPC = 'arrille';
/** The tour's camera: in the shop's front room 200 u north of the counter, looking south at
 *  Arrille (Morrowind.esm: arrille at -257,-261,135; the exit door at -272,110), the same on both
 *  renderers; snapto lands on the floor. */
export const GUI_POSE = { x: -257, y: -60, z: 200, yaw: 180, pitch: 5 };

/**
 * The tour, in order. `open`: the command that opens it (ui:<Mode> = I.UI.addMode; uimode:map =
 * the map window alone; svc:open = a service window on GUI_NPC), `mode`: the uiMode mirror once it
 * is up, `close`: the command that closes it. `click`: opened by a real mouse click instead
 * (`world`: the map window's World button; the step before must leave the map window open).
 * `key`: opened by a real key (Escape: the main menu), closed by a real click on its first button
 * (`menu`: Return). `talk`: the dialogue window, through the quest bot's Activate (_dialogue.mjs
 * talkTo), closed with Goodbye.
 */
export const GUI_STEPS = [
  { name: 'inventory', open: 'ui:Interface', mode: 'Interface', close: 'svc:close:Interface', what: 'Interface mode: the inventory, map, magic and stats windows' },
  { name: 'journal', open: 'ui:Journal', mode: 'Journal', close: 'svc:close:Journal', what: 'the journal book' },
  { name: 'chargen-race', open: 'ui:ChargenRace', mode: 'ChargenRace', close: 'svc:close:ChargenRace', what: 'chargen: the race menu and its character preview (a render-to-texture camera)' },
  { name: 'chargen-class', open: 'ui:ChargenClassPick', mode: 'ChargenClassPick', close: 'svc:close:ChargenClassPick', what: 'chargen: the class list and its picture' },
  { name: 'chargen-birth', open: 'ui:ChargenBirth', mode: 'ChargenBirth', close: 'svc:close:ChargenBirth', what: 'chargen: the birthsign list and its picture' },
  { name: 'spellmaking', open: `svc:open:SpellCreation:${GUI_NPC}`, mode: 'SpellCreation', close: 'svc:close:SpellCreation', what: 'the spellmaking window' },
  { name: 'local-map', open: 'uimode:map', mode: 'Interface', keep: true, what: 'the map window alone: the local map and its fog of war' },
  { name: 'global-map', click: 'world', mode: 'Interface', close: 'uimode:off', what: "the map window's World button clicked (the mouse): the world map and its explored overlay" },
  { name: 'main-menu', key: 'Escape', mode: 'MainMenu', click: 'menu', what: 'the main menu (Escape); its first button (Return) clicked closes it (the mouse)' },
  // OT3-253: paired on the dialogue window alone (pairBox). The walk up to the NPC (talkTo) ends
  // wherever it ends and the NPC turns as it likes: webgpu-b7c6786's pair was the same window in
  // front of two framings of Arrille (ssim 0.77, 1.8 % differ, every changed pixel behind it).
  { name: 'dialogue', talk: GUI_NPC, mode: 'Dialogue', pairBox: 'dialogue', what: `the dialogue window with ${GUI_NPC}` },
];

/**
 * OT3-253: THE TOUR BOOTS WITH THE QA AUTO-CHARGEN OFF. A ?start= deep-link sets
 * OPENMW_QA_AUTOCHARGEN (index.html), and CharacterCreation::onFrame then answers every chargen
 * window the frame it opens with its defaults: on webgpu-b7c6786 ui:ChargenRace / ChargenClassPick /
 * ChargenBirth each came and went inside one frame on both renderers (uiMode never read the mode:
 * "the window never came up"), and the class and sign the defaults applied changed the character
 * between the two tours (the stats window: every attribute 30 -> 40, the sign's spells). The page
 * leaves the deep-link's auto-chargen out for &autochargen=0; the windows are closed by
 * svc:close:<mode>, which removes them unapplied on a finished character
 * (WindowManager::closeChargenWindowOf).
 */
export const GUI_BOOT_QUERY = '&autochargen=0';

/**
 * OT3-253: EVERY TOUR SHOT IS A DIM FRAME. Arrille's Tradehouse is a dark interior and the windows
 * are near-black panels over it: webgpu-b7c6786's first inventory shot (the stats, inventory and
 * spell windows and an unexplored, black local map) put 55 % of the frame in one 4-bit bucket at
 * lum 26 on both renderers, a real frame the day rule called "not a rendered scene" (40 % at 5
 * bits). The tour is judged by isScene's dim rule (OT3-249's: one colour at 5 bits, lum > 4): a
 * black, flat or white frame still fails. Returns the problem, or null.
 */
export function guiSceneProblem(name, stats) {
  if (!stats) return `${name}: no shot`;
  if (isScene(stats, { night: true })) return null;
  return `${name}: not a rendered scene (${stats.colours} colours, ${pct(stats.dominant)} one colour at 4 bits, ${pct(stats.fineDominant)} at 5, lum ${stats.meanLum})`;
}

/** The dialogue window ([Windows] dialogue defaults, fractions of the canvas): a pairBox. */
export const DIALOGUE_WINDOW = { x: 0.15, y: 0.5, w: 0.7, h: 0.45 };
/** A step's pairBox in pixels of a `w` x `h` shot, or null (the whole frame is paired). */
export function pairBoxPx(step, w, h) {
  const b = step?.pairBox === 'dialogue' ? DIALOGUE_WINDOW : null;
  return b ? { x: Math.round(b.x * w), y: Math.round(b.y * h), w: Math.round(b.w * w), h: Math.round(b.h * h) } : null;
}
/**
 * OT3-3074: IS THERE A FIGURE IN THE BOX. On WebGPU the player's figure was missing from the inventory window, and the pair of the
 * whole frames passed all the same: the box is under 2 % of it. So the box is judged alone: the share of its pixels brighter than
 * FIGURE_LUM (the empty panel stays under 13). Measured on webgpu-b7c6786's shots, both tours: WebGL2 0.21, WebGPU 0.00.
 * Fractions of a 1280 x 633 canvas at GUI scale 1, inside the frame: the inventory's read off those shots; the race window's from
 * its layout (640 x 433, centred), not yet seen in a shot. The WebGL2 shot is the ruler: no figure there and the box is wrong.
 */
export const FIGURE_BOXES = { inventory: { x: 39 / 1280, y: 412 / 633, w: 66 / 1280, h: 126 / 633 }, 'chargen-race': { x: 350 / 1280, y: 165 / 633, w: 200 / 1280, h: 185 / 633 } };
export const FIGURE_LUM = 24, FIGURE_MIN = 0.05;
export function figureShare(img, step) {
  const b = FIGURE_BOXES[step], c = cropImage(img, { x: b.x * img.width, y: b.y * img.height, w: b.w * img.width, h: b.h * img.height });
  let n = 0;
  for (let i = 0; i < c.data.length; i += 4) if (0.2126 * c.data[i] + 0.7152 * c.data[i + 1] + 0.0722 * c.data[i + 2] > FIGURE_LUM) n++;
  return n / (c.data.length / 4);
}
/** The shares on both renderers -> { pass: true | false | null (not judged), text }. */
export function figureVerdict(gl, gpu) {
  const pct1 = (v) => `${Math.round(v * 1000) / 10}%`, text = `the figure fills ${pct1(gl)} of its box on WebGL2, ${pct1(gpu)} on WebGPU`;
  if (!(gl >= FIGURE_MIN)) return { pass: null, text: `${text}: none on WebGL2, so the box is in the wrong place` };
  return { pass: gpu >= FIGURE_MIN && gpu >= gl / 2, text };
}
/** The file a step's pairBox crop is written to, beside its shot. */
export const boxFile = (file) => String(file).replace(/\.png$/, '-window.png');

/**
 * OT3-253: A REMEMBERED CLICK IS TRIED FIRST, NOT ALONE. The first tour's hit is the first point of
 * a scan that met the button, so it can sit on the button's edge: webgpu-b7c6786's WebGL2 client
 * closed the main menu at fy 0.4 in the first tour and missed at the same point in the second
 * (Return's caption spans about 0.41-0.45 of a 633-px canvas), and the remembered point was the
 * only one tried. Returns the remembered point, then every point of the scan but it.
 */
export function retryFirst(hit, points) {
  if (!hit) return [...points];
  return [hit, ...points.filter((p) => p.fx !== hit.fx || p.fy !== hit.fy)];
}

/** The map window (settings-default.cfg [Windows] map x/y/w/h: fractions of the GUI viewport,
 *  which is the canvas) and its World button (openmw_map_window.layout: 61x22 at 213,233 in the
 *  284x264 client of a 300x300 window, aligned Bottom Right, so its centre stays this many GUI
 *  units from the window's bottom-right corner; AutoSizedButton expands left for a longer label). */
export const MAP_WINDOW = { x: 0.63, y: 0.015, w: 0.36, h: 0.37 };
export const WORLD_BUTTON = { fromRight: 48.5, fromBottom: 28 };

/**
 * Where to click for the World button, as canvas fractions (mp-harness clickCanvas), nearest
 * first: its centre at `guiScale` (render px per GUI unit, the guiScale mirror) on a canvas of
 * `w` x `h` render px, then a few points around it (a label wider than the layout's, a scale off
 * by a little). Every point is inside the map window.
 */
export function worldButtonPoints({ w, h, guiScale }) {
  const s = Number(guiScale) > 0 ? Number(guiScale) : 1;
  const right = (MAP_WINDOW.x + MAP_WINDOW.w) * w, bottom = (MAP_WINDOW.y + MAP_WINDOW.h) * h;
  const out = [];
  for (const [dx, dy] of [[0, 0], [-12, 0], [12, 0], [0, -6], [0, 6], [-24, 0], [-12, -6], [-12, 6]]) {
    const x = right - (WORLD_BUTTON.fromRight - dx) * s, y = bottom - (WORLD_BUTTON.fromBottom - dy) * s;
    if (x > MAP_WINDOW.x * w && x < right && y > MAP_WINDOW.y * h && y < bottom) out.push({ fx: Math.round((x / w) * 10000) / 10000, fy: Math.round((y / h) * 10000) / 10000 });
  }
  return out;
}

/** The map window's box in pixels of a `w` x `h` screenshot (to compare the local and the world map). */
export const mapBox = (w, h) => ({ x: Math.round(MAP_WINDOW.x * w), y: Math.round(MAP_WINDOW.y * h), w: Math.round(MAP_WINDOW.w * w), h: Math.round(MAP_WINDOW.h * h) });

/** The main menu's buttons are one centred column; Return is the top one (mainmenu.cpp). A click
 *  down the column from above the menu meets Return first (MENU_SCAN, canvas fractions). */
export const MENU_SCAN = { fx: 0.5, from: 0.3, to: 0.8, step: 0.02 };
export function menuScanPoints(scan = MENU_SCAN) {
  const out = [];
  for (let y = scan.from; y <= scan.to + 1e-9; y += scan.step) out.push({ fx: scan.fx, fy: Math.round(y * 1000) / 1000 });
  return out;
}

/** A box of a decoded image ({ width, height, data } RGBA), clamped inside it. */
export function cropImage(img, box) {
  const x0 = Math.max(0, Math.min(img.width - 1, Math.round(box.x))), y0 = Math.max(0, Math.min(img.height - 1, Math.round(box.y)));
  const w = Math.max(1, Math.min(img.width - x0, Math.round(box.w))), h = Math.max(1, Math.min(img.height - y0, Math.round(box.h)));
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) data.set(img.data.subarray(((y0 + y) * img.width + x0) * 4, ((y0 + y) * img.width + x0 + w) * 4), y * w * 4);
  return { width: w, height: h, data };
}

/**
 * OT3-253: THE WORLD BUTTON IS CLICKED BACK. The map window keeps the world map once switched to it,
 * so webgpu-b7c6786's second tour shot the world map as "local-map", then switched it BACK to the
 * local map for "global-map" (and the second inventory showed the world map). After the World shot
 * the same button is clicked again, and the map window must match the local-map shot once more
 * (mapToggled false). Returns { back, reason }.
 */
export function mapBack(cmp) {
  const t = mapToggled(cmp);
  if (!cmp || !Number.isFinite(cmp.ssim)) return { back: false, reason: 'not compared' };
  return { back: !t.toggled, reason: t.toggled ? `the second click on the World button did not bring the local map back (map window ssim ${cmp.ssim}, ${pct(cmp.diffShare)} differ against the local-map shot)` : null };
}

/** The World button switched the map: the map window's box changed between the two shots. */
export const MAP_TOGGLED = { maxSsim: 0.9, minDiffShare: 0.05 };
export function mapToggled(cmp) {
  if (!cmp || !Number.isFinite(cmp.ssim)) return { toggled: false, reason: 'not compared' };
  const toggled = cmp.ssim < MAP_TOGGLED.maxSsim || cmp.diffShare >= MAP_TOGGLED.minDiffShare;
  return { toggled, reason: toggled ? null : `the map window did not change (ssim ${cmp.ssim}, ${pct(cmp.diffShare)} differ): the click did not reach the World button` };
}

// What the WebGPU recording prints about buffers and pipelines (wasm-build/webgpu):
//   wgpu_scene.cpp beginRingFrame "[gpu] %s ring grown to %llu bytes (one buffer)%s" (a frame
//     outgrew the ring: it is replaced by one bigger buffer; " after warm-up" once warm), syncRing
//     "[gpu] %s ring full: chained buffer %llu (...)%s" (a buffer created mid-frame);
//   wg_api.hpp "[gpu] gui ring buffer grown after warm-up to %llu bytes (late creations: %llu)";
//   scene_logic.cpp "[gpu] pipelines created after warm-up: N (total ...)";
//   osg_wgpu_bridge.cpp "[gpu] MyGUI batches recorded through the scene" (once: the GUI draws).
export const RING_GROWN_RE = /\[gpu\] (\S+) ring grown to (\d+) bytes/;
export const RING_CHAINED_RE = /\[gpu\] (\S+) ring full: chained buffer/;
export const GUI_RING_LATE_RE = /\[gpu\] gui ring buffer grown after warm-up/;
export const PIPELINES_LATE_RE = /\[gpu\] pipelines created after warm-up: (\d+)/;
export const MYGUI_RE = /\[gpu\] MyGUI batches recorded through the scene/;

/**
 * The acceptance "no per-frame buffer creation from the GUI after warm-up": `lines` are the [gpu]
 * lines printed while the tour ran a SECOND time (every window already opened once, so every
 * batch size and pipeline it needs was met): no vertex ring grown or chained, no late GUI ring,
 * no pipeline created. The first tour's lines are reported, not judged (a first window may grow
 * the ring once). Returns the problems ([]).
 */
export function guiBufferProblems(lines) {
  const out = [];
  const pick = (re, f = () => true) => [...new Set((lines ?? []).filter((l) => re.test(l) && f(l)).map((l) => String(l).trim()))];
  const vertex = (l) => /\[gpu\] vertex ring/.test(l);
  const grown = pick(RING_GROWN_RE, vertex), chained = pick(RING_CHAINED_RE, vertex);
  if (grown.length) out.push(`the vertex ring grew during the second tour (${grown.length} line(s)), first: ${grown[0].slice(0, 160)}`);
  if (chained.length) out.push(`the vertex ring chained a buffer mid-frame during the second tour, first: ${chained[0].slice(0, 160)}`);
  const gui = pick(GUI_RING_LATE_RE);
  if (gui.length) out.push(`the GUI ring grew after warm-up during the second tour: ${gui[0].slice(0, 160)}`);
  const pipes = pick(PIPELINES_LATE_RE);
  if (pipes.length) out.push(`pipelines were created during the second tour (${pipes.length} line(s)), first: ${pipes[0].slice(0, 160)}`);
  return out;
}

// ---------------------------------------------------------------------------------------------
// OT3-962: the opaque depth on WebGL2 (bloomlinear's sky test, the debug depth view, soft
// particles). s1012.

/**
 * s1012's plan: one boot per renderer on the default page, the chain toggled live (pp:). At the
 * horizon: `depth` (debug alone: omw_GetLinearDepth / far, the very function bloomlinear's is_sky
 * reads, sky white), `bloom` (bloomlinear, adjustments) and `base` (adjustments). At the chimney:
 * `soft` (adjustments; soft particles are on by default, play/index.html) and `soft-depth`
 * (debug: the roof against the sky in the depth the particles fade by).
 */
export const DEPTH_PLAN = {
  query: '&hdr=0', // as POST_PLAN: BLOOM is an LDR number
  shots: [
    { view: 'inland', shot: 'depth', chain: 'debug', depthView: true, what: 'the debug depth view at the horizon: the depth bloomlinear\'s sky test reads' },
    { view: 'inland', shot: 'bloom', chain: 'bloom', what: 'bloomlinear at the horizon: the sky blooms at uSkyFactor, the land only above the threshold' },
    { view: 'inland', shot: 'base', chain: 'adjustments', what: 'the default chain at the horizon (bloom\'s baseline)' },
    { view: 'chimney', shot: 'soft', chain: 'adjustments', what: 'chimney smoke against the roof: soft particles fading into geometry' },
    { view: 'chimney', shot: 'soft-depth', chain: 'debug', depthView: true, what: 'the depth view at the chimney: the roof against the sky' },
  ],
};

/** Mean luminance of rows [y0, y1) of a decoded image. */
export function bandLum(img, y0, y1) {
  let sum = 0, n = 0;
  for (let y = Math.max(0, y0); y < Math.min(img.height, y1); y++) {
    for (let x = 0; x < img.width; x++) {
      const o = (y * img.width + x) * 4;
      sum += 0.2126 * img.data[o] + 0.7152 * img.data[o + 1] + 0.0722 * img.data[o + 2];
      n++;
    }
  }
  return n ? Math.round((sum / n) * 10) / 10 : NaN;
}

/** A depth-view shot (debug.omwfx uDisplayDepth: grey = linear depth / far, white = far):
 *  { farShare: share of pixels at far (all channels >= FAR_MIN), topLum, bottomLum (the top and
 *  bottom fifth of the frame) }. The HUD sits in the bottom corners; the band is the whole width. */
export const FAR_MIN = 250;
export function depthViewStats(img) {
  let far = 0;
  const n = img.width * img.height;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    if (img.data[o] >= FAR_MIN && img.data[o + 1] >= FAR_MIN && img.data[o + 2] >= FAR_MIN) far++;
  }
  const fifth = Math.max(1, Math.round(img.height / 5));
  return { farShare: Math.round((far / n) * 10000) / 10000, topLum: bandLum(img, 0, fifth), bottomLum: bandLum(img, img.height - fifth, img.height) };
}

/**
 * Does the depth view separate sky from geometry? Before OT3-962 WebGL2 bound a never-written,
 * LINEAR-filtered (so incomplete) depth texture: 0 everywhere, the far plane under reverse-Z, so
 * every pixel read far (all white) and bloomlinear bloomed the land as sky. Fails when no pixel
 * is far (no sky in the view: a wrong pose), when nearly every pixel is (that old picture), or
 * when the ground near the camera reads far. Returns the problems ([]).
 */
export const DEPTH_LIMITS = { minFar: 0.02, maxFar: 0.95, maxBottomLum: 200 };
export function depthViewProblems(st, lim = DEPTH_LIMITS) {
  const out = [];
  if (!st || !Number.isFinite(st.farShare)) return ['no depth-view statistics'];
  if (st.farShare < lim.minFar) out.push(`only ${pct(st.farShare)} of the depth view reads far: no sky in view, or the sky has a depth`);
  if (st.farShare > lim.maxFar) out.push(`${pct(st.farShare)} of the depth view reads far: the depth input is not the scene's (every pixel "sky", the pre-OT3-962 WebGL2 picture)`);
  if (st.bottomLum >= lim.maxBottomLum) out.push(`the bottom of the depth view (the ground near the camera) reads ${st.bottomLum} (far is 255): the land is taken for sky`);
  return out;
}

/** The median per-pixel luminance change from `a` to `b` over rows [y0, y1) (decoded images of
 *  one size). A drifting cloud or a walking NPC moves a few pixels and leaves the median where it
 *  was; a pass that brightens the whole band moves it. */
export function bandShift(a, b, y0, y1) {
  if (!a || !b || a.width !== b.width || a.height !== b.height) return NaN;
  const d = [];
  for (let y = Math.max(0, y0); y < Math.min(a.height, y1); y++) {
    for (let x = 0; x < a.width; x++) {
      const o = (y * a.width + x) * 4;
      d.push(0.2126 * (b.data[o] - a.data[o]) + 0.7152 * (b.data[o + 1] - a.data[o + 1]) + 0.0722 * (b.data[o + 2] - a.data[o + 2]));
    }
  }
  if (!d.length) return NaN;
  d.sort((p, q) => p - q);
  const m = d.length % 2 ? d[(d.length - 1) / 2] : (d[d.length / 2 - 1] + d[d.length / 2]) / 2;
  return Math.round(m * 100) / 100;
}

/**
 * bloomlinear lights the sky: its nomipmap pass keeps the sky at uSkyFactor (0.5) and the final
 * pass adds the blurred light back, so the top of the horizon view (the sky band) is brighter with
 * bloomlinear than without. On webgpu-b7c6786 the sky band's median rose 6.65 on WebGL2 and 0 on
 * WebGPU, whose passes drew into a clone of the render targets the next passes sample (OT3-252,
 * the bridge's recordPostPass): a chain that ran and added nothing. Each renderer must lift the
 * band's median by BLOOM.minSkyLift; the clouds drifting between the two shots moved it by at most
 * 1.4 there. `base`, `bloom`: the decoded base and bloom shots of one view on one renderer.
 */
export const BLOOM = { minSkyLift: 1.5 };
export function bloomSkyLift(base, bloom) {
  const fifth = base ? Math.max(1, Math.round(base.height / 5)) : 0;
  const lift = bandShift(base, bloom, 0, fifth);
  if (!Number.isFinite(lift)) return { lift, ok: false, reason: 'not compared: a shot is missing or the sizes differ' };
  const ok = lift >= BLOOM.minSkyLift;
  return { lift, ok, reason: ok ? null : `bloomlinear lifted the sky band by ${lift} (median luminance), wanted >= ${BLOOM.minSkyLift}: the bloom adds no light` };
}

/**
 * s1010, since OT3-2522 (6e1aae74f, 22 December): a plain sky must NOT glow. The sky shines only where it is brighter than its own colour
 * (the sun, the moons), because all of it glowing laid a grey veil over trunks and leaves by day; so the noon sky band stays as it was.
 * BLOOM.maxSkyMove lies between what clouds move it by themselves (1.4) and what the old glow gave it (6.65).
 * That a chain runs and adds NOTHING (webgpu-b7c6786) is caught on the ground instead: with every lit surface let through and at full strength
 * (BLOOM.strong) the pass adds up to half of the light again, about a fifth of the value on the screen; the two lowest fifths of the picture must
 * rise by BLOOM.minGroundLift. `off`, `bloom`, `strong`: the shots of one view on one renderer without bloom, with it as shipped, with it strong.
 */
Object.assign(BLOOM, { maxSkyMove: 3, minGroundLift: 4, strong: { uThreshold: 0, uStrength: 1 }, shipped: { uThreshold: 0.35, uStrength: 0.25 } });
export function bloomVerdict(off, bloom, strong) {
  const h = off?.height ?? 0, sky = bandShift(off, bloom, 0, Math.max(1, Math.round(h / 5))), ground = bandShift(off, strong, Math.round(h * 3 / 5), h), reasons = [];
  if (!Number.isFinite(sky) || !Number.isFinite(ground)) reasons.push('not compared: a shot is missing or the sizes differ');
  else {
    if (Math.abs(sky) > BLOOM.maxSkyMove) reasons.push(`bloom moved the plain noon sky by ${sky} (median luminance), wanted at most ${BLOOM.maxSkyMove}: the grey veil of OT3-2522`);
    if (ground < BLOOM.minGroundLift) reasons.push(`strong bloom lifted the ground by ${ground} (median luminance), wanted >= ${BLOOM.minGroundLift}: the bloom adds no light`);
  }
  return { sky, ground, ok: reasons.length === 0, reason: reasons.join('; ') || null };
}

/** The two renderers' depth views agree on how much of the frame is sky (within `tol`). */
export function skyAgree(a, b, tol = 0.05) {
  if (!a || !b) return { agree: false, reason: 'a depth view is missing' };
  const d = Math.abs(a.farShare - b.farShare);
  return { agree: d <= tol, reason: d <= tol ? null : `the sky is ${pct(a.farShare)} of the WebGL2 depth view and ${pct(b.farShare)} of the WebGPU one (> ${pct(tol)} apart)` };
}

// WebGL2's opaque depth copy (transparentpass.cpp, OT3-962), logged once per session at Info:
//   "Opaque depth copy: WebGL2 depth blit WxH ok", or the latched failure
//   "Opaque depth copy: WebGL2 depth blit raised 0x...; soft particles and the distortion mask read no depth".
export const GL_DEPTH_OK_RE = /Opaque depth copy: WebGL2 depth blit (\d+)x(\d+) ok/;
export const GL_DEPTH_FAIL_RE = /Opaque depth copy: WebGL2 depth blit raised 0x/;
/** What a WebGL2 client's console says about its opaque depth copy: [] or the problems. */
export function glDepthProblems(lines) {
  const fail = (lines ?? []).find((l) => GL_DEPTH_FAIL_RE.test(l));
  if (fail) return [`the WebGL2 opaque depth copy failed: ${String(fail).trim().slice(0, 200)}`];
  if (!(lines ?? []).some((l) => GL_DEPTH_OK_RE.test(l))) return ['no "Opaque depth copy: WebGL2 depth blit WxH ok" line: the copy never ran (an engine before OT3-962?)'];
  return [];
}

// ---------------------------------------------------------------------------------------------
// OT3-984: WebGPU's own opaque depth (Tex_OpaqueDepth), smoke and fire against geometry. s1013.

/** The interior fire (Morrowind.esm, "Seyda Neen, Eldafire's House": light_fire_nosmoke at
 *  -348.4,-60.1,-134.3 in the in_nord_fireplace_01 hearth at -371,-51.6; the floor near z -128):
 *  from 290 u east of it on the open floor, looking west and down at the flames in the hearth. */
export const FIRE_CELL = "Seyda Neen, Eldafire's House";
export const FIRE_REC = 'furn_com_cauldron_02'; // a content ref in that room for the mwscript: hook
export const FIRE_VIEW = { x: -60, y: -60, z: -60, yaw: -90, pitch: 15, what: "the hearth fire in Eldafire's House: flames against the fireplace (soft particles indoors)" };

/**
 * s1013's boots, each one client per renderer. `samples`: the opaque-depth write WebGPU must log
 * (1: a copyTextureToTexture of the scene depth, "copy"; 4: the nearest-sample resolve pass,
 * "msaa resolve"). The smoke boots stand at VIEWS.chimney in Seyda Neen at noon in Clear.
 */
export const SOFT_PLAN = [
  { name: 'smoke', query: '', view: 'chimney', samples: 1, what: 'chimney smoke against the roof, single-sample' },
  { name: 'smoke-msaa', query: '&aa=4', view: 'chimney', samples: 4, what: 'chimney smoke against the roof, MSAA 4x (the resolve path)' },
  { name: 'fire', query: '', cell: FIRE_CELL, rec: FIRE_REC, view: 'fireplace', samples: 1, what: FIRE_VIEW.what },
];

/** The view of a soft boot: VIEWS by name, or the interior FIRE_VIEW. */
export const softView = (boot) => (boot.view === 'fireplace' ? FIRE_VIEW : viewOf(boot.view));

// The WebGPU opaque depth (OT3-984): wg_post.cpp "[gpu] opaque depth %dx%d (%s)" ("copy" or
// "msaa resolve") when the texture is first created, the bridge's once-only "[gpu] opaque depth
// written before the transparent bin (soft particles, distortion)", and the two refusals in
// wgpu_scene.cpp ("... wanted outside the scene pass on the post targets: not written", "... could
// not be written (no scene depth or texture)"). globalThis.__omwWgpuPerf.opaqueDepth: copies per
// frame over the engine's last 5 s window (wg_perf.hpp).
export const OPAQUE_MADE_RE = /\[gpu\] opaque depth (\d+)x(\d+) \((copy|msaa resolve)\)/;
export const OPAQUE_WRITTEN_RE = /\[gpu\] opaque depth written before the transparent bin/;
export const OPAQUE_REFUSED_RE = /\[gpu\] opaque depth (wanted outside the scene pass|could not be written)/;

/** What a WebGPU client's [gpu] lines and perf say about its opaque depth: [] or the problems.
 *  `perf`: __omwWgpuPerf read at the view (its opaqueDepth must be > 0: soft particles in view). */
export function opaqueDepthProblems(lines, { samples = 1, perf = null } = {}) {
  const out = [];
  const L = lines ?? [];
  const made = L.map((l) => OPAQUE_MADE_RE.exec(l)).filter(Boolean);
  const want = samples > 1 ? 'msaa resolve' : 'copy';
  if (!made.length) out.push('no "[gpu] opaque depth WxH (...)" line: the opaque depth texture was never made');
  else if (!made.some((m) => m[3] === want)) out.push(`the opaque depth was made by ${made.map((m) => m[3]).join(', ')}, wanted ${want} at samples=${samples}`);
  if (!L.some((l) => OPAQUE_WRITTEN_RE.test(l))) out.push('no "[gpu] opaque depth written before the transparent bin" line: no draw sampled it');
  const refused = L.filter((l) => OPAQUE_REFUSED_RE.test(l));
  if (refused.length) out.push(`the opaque depth was refused: ${String(refused[0]).trim().slice(0, 200)}`);
  if (perf !== undefined && perf !== null) {
    const v = Number(perf.opaqueDepth);
    if (!Number.isFinite(v)) out.push('__omwWgpuPerf has no opaqueDepth (an engine before OT3-984)');
    else if (!(v > 0)) out.push(`__omwWgpuPerf.opaqueDepth is ${v} at the view: no opaque depth copy per frame while smoke or fire is in view`);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Shared: the pair of pictures and the contact sheet.

const pct = (x) => (Number.isFinite(x) ? `${Math.round(x * 1000) / 10}%` : '-');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** The file of one shot: <renderer>-<boot>-<shot>-<view>.png. */
export const shotFile = (renderer, boot, shot, view) => `${renderer}-${boot}-${shot}${view ? `-${view}` : ''}.png`;

/** One pair's verdict: { pass, reasons } against `t` (PAIR), with `error` and the poses apart. */
export function pairVerdict(cmp, { t = PAIR, poseApart = null, maxApart = 64 } = {}) {
  if (!cmp || cmp.error) return { pass: false, reasons: [`not compared: ${cmp?.error ?? 'a screenshot is missing'}`] };
  const reasons = [];
  if (Number.isFinite(poseApart) && poseApart > maxApart) reasons.push(`the two clients stood ${Math.round(poseApart)} u apart (max ${maxApart}): not the same view`);
  if (!(cmp.ssim >= t.minSsim)) reasons.push(`ssim ${cmp.ssim} < ${t.minSsim}`);
  if (!(cmp.diffShare <= t.maxDiffShare)) reasons.push(`${pct(cmp.diffShare)} of pixels differ > ${pct(t.maxDiffShare)}`);
  return { pass: reasons.length === 0, reasons };
}

/**
 * The contact sheet: one row per pair, WebGL2 | WebGPU | the heat map, the numbers and the
 * verdict beside it, for a person to judge by eye too. rows: [{ name, what, webgl2, webgpu,
 * diff, ssim, diffShare, pass, reasons, notes }].
 */
export function acceptSheet(title, intro, rows) {
  const body = rows.map((r) => `<tr><th>${esc(r.name)}<div class="w">${esc(r.what)}</div>`
    + `<div class="n">${Number.isFinite(r.ssim) ? `ssim ${r.ssim} · ${pct(r.diffShare)} differ` : 'not compared'}`
    + ` · <b class="${r.pass ? 'ok' : 'bad'}">${r.pass ? 'pass' : esc((r.reasons ?? []).join('; ') || 'fail')}</b></div>`
    + `${(r.notes ?? []).map((n) => `<div class="n">${esc(n)}</div>`).join('')}</th>`
    + `<td>${r.webgl2 ? `<img src="${esc(r.webgl2)}" alt="webgl2 ${esc(r.name)}">` : '-'}</td>`
    + `<td>${r.webgpu ? `<img src="${esc(r.webgpu)}" alt="webgpu ${esc(r.name)}">` : '-'}</td>`
    + `<td>${r.diff ? `<img src="${esc(r.diff)}" alt="diff ${esc(r.name)}">` : '-'}</td></tr>`).join('\n');
  return `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title>
<style>:root{color-scheme:light dark}body{font:14px system-ui,sans-serif;margin:16px;background:Canvas;color:CanvasText}
table{border-collapse:collapse}th,td{border:1px solid #8884;padding:6px;vertical-align:top}th{text-align:left;width:18em}
img{width:420px;max-width:30vw;height:auto;display:block}.w{font-weight:normal;opacity:.8;margin:4px 0}.n{font-weight:normal;font-size:12px}
.ok{color:#2a2}.bad{color:#d33}</style>
<h1>${esc(title)}: WebGL2 | WebGPU | difference</h1>
<p>${esc(intro)}</p>
<table><tr><th>pair</th><th>WebGL2</th><th>WebGPU</th><th>difference (heat map)</th></tr>
${body}
</table>
`;
}
