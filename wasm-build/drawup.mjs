// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1032: the pure half of s1280, THE VISUAL DRAW-UP: the plan (places, hours, sequences), the
// per-frame engine state, and the detectors that read a frame SEQUENCE (a slow camera turn, a walk,
// a still control) for shading that changes while the camera moves. s989/s990/s992 and look-ab
// compare still shots by ssim, which cannot see a light that switches off as the camera turns.
// Pinned by server/test/drawup.test.ts on synthetic frames (a known pop is flagged, a smooth turn
// is not).
//
// THE MEASURE. Every frame is reduced to a luminance grid (Rec. 709 luma of the 8-bit sRGB values,
// box-downscaled by `scale`, default 4: 320x180 for a 1280x720 frame) and a finer DETAIL grid (half
// that scale). Consecutive frames are compared with the motion taken out:
//   1. the global shift: the (dx, dy) that best maps the previous frame onto this one, by a
//      zero-mean absolute difference (a pure brightness change does not move it), coarse to fine;
//   2. per tile (default 16 grid px = 64 full-res px): the best local shift within `search` of the
//      global one (parallax on a walk, the non-uniform flow of a yaw), again zero-mean, so the match
//      is on STRUCTURE. What is left is `delta`, the tile's mean luminance against the matched
//      previous tile: the part of the change the motion does not explain. `residual` is how well
//      the structure matched (high: new content came into the tile, water, an NPC walking).
// A tile that stays the same while the camera moves is an overlay (the HUD, the crosshair, a page
// note): it is masked for the whole sequence.
//
// THE DETECTORS (all on a sequence; each finding has a frame index, a region in full-res pixels
// and as fractions, and a signed magnitude in luminance levels 0..255):
//   pop      a connected group of cells (4 grid px = 16 full-res px, inside matched tiles) whose
//            matched difference is one-signed (popConsistency: a lighting change brightens every
//            pixel; a mismatch or new content goes both ways) and popMin or more beyond what its
//            surroundings (the ring of cells around it) do: a light that enters or
//            leaves an object's light list, a shadow cascade switching under it, a fade. A change
//            over most of the frame is not a pop (it is pumping, below).
//   flip     a pop followed within flipWindow frames by the opposite pop where the content went
//            (the bounding box carried along by the global shifts): dark -> lit -> dark.
//   seam     a brightness step along a constant row band below the horizon that persists through
//            the sequence: on a yaw turn at a fixed pitch the constant-depth bands stay on the same
//            rows while the scene slides through them, so a shadow cascade boundary, a terrain LOD
//            or composite-map ring, or a fog step stands still on screen and textures do not.
//   pumping  the whole frame (the median tile delta) brightening and darkening back and forth,
//            or the far band near the horizon doing it (fog, the dynamic view distance, an
//            eye-adaptation pass); `jump` is a single whole-frame change of pumpJump or more.
//   mip      a tile whose fine detail jumps (ratio mipRatio) while its mean and its coarse
//            structure stay: a mip level or a texture swapped in.
// Every finding carries the engine state of the two frames it is between (stateDelta: the view
// distance, the sky, the cell and region, paging chunks built, streamed reads, the frame time,
// and the light and shadow stats if the engine exposes them) so a person can attribute it.
import { deflateSync } from 'node:zlib';
import { blackLand, warningMagenta } from './image-diff.mjs';
import { viewDistOf } from './renderer-ab.mjs';
import { skyOf } from './webgpu-accept-sky.mjs';

const RAD = Math.PI / 180;
const r1 = (x) => (Number.isFinite(x) ? Math.round(x * 10) / 10 : null);
const r3 = (x) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : null);
/** a - b in degrees folded into (-180, 180]. */
export function foldDeg(d) {
  let x = ((d % 360) + 360) % 360;
  if (x > 180) x -= 360;
  return Math.round(x * 1e6) / 1e6;
}
/** The yaw (degrees, 0 = north (+y), 90 = east) from `from` to `to`. */
export const yawFromTo = (from, to) => Math.round((Math.atan2(to.x - from.x, to.y - from.y) / RAD) * 100) / 100;

// ---------------------------------------------------------------------------------------------
// THE PLAN
// ---------------------------------------------------------------------------------------------

/**
 * The game hours of the draw-up: noon, dusk (sunset 18 + half its 2 h), night (s992's 23), and
 * (OT3-1106) nightfall (20: the night light lies flat, the long shadow bands) and late (1: the night
 * light overhead), the hours that tell a shadow from geometry. Asked for by name (DRAWUP_HOURS);
 * a run that names none takes DEFAULT_HOURS.
 */
export const HOURS = { noon: 12, dusk: 19, night: 23, nightfall: 20, late: 1 };
export const HOUR_ORDER = ['noon', 'dusk', 'night', 'nightfall', 'late'];
export const DEFAULT_HOURS = ['noon', 'dusk', 'night'];
/** Clear (core.weather.records order, the ChangeWeather argument). */
export const CLEAR = 0;
/** The regions the exterior places stand in (Morrowind.esm CELL RGNN): Clear is forced in all. */
export const REGIONS = ['Bitter Coast Region', 'Ascadian Isles Region', 'West Gash Region', 'Ashlands Region', 'Red Mountain Region', "Azura's Coast Region",
  // OT3-1651: the Solstheim places (Bloodmoon.esm CELL RGNN): Raven Rock -25,19, the Skaal village -20,25, Moesring -24,25.
  'Hirstaang Forest Region', 'Felsaad Coast Region', 'Moesring Mountains Region'];
/** OT3-1651: Blizzard (core.weather.records index 9, weather.cpp addWeather order). */
export const BLIZZARD = 9, SNOW = 8;
/** The weather a place is shot in: its own `weather` (an index), else Clear. */
export const placeWeather = (place) => (Number.isFinite(place?.weather) ? place.weather : CLEAR);
/**
 * OT3-1651: the weather each region is forced to, [[region, index]] in REGIONS order: Clear, except a
 * region whose place carries its own weather (Moesring: Blizzard). Two places in one region must agree.
 */
export function regionWeathers(places = PLACES.filter((p) => !p.shares)) { // `shares`: the same spot in another weather, only when asked for by name
  const w = new Map(REGIONS.map((r) => [r, CLEAR]));
  const set = new Map();
  for (const p of places) {
    if (p.interior || !Number.isFinite(p.weather)) continue;
    if (set.has(p.region) && set.get(p.region) !== p.weather) throw new Error(`${p.region}: two weathers asked for`);
    set.set(p.region, p.weather);
    w.set(p.region, p.weather);
  }
  for (const p of places) if (!p.interior && placeWeather(p) !== w.get(p.region)) throw new Error(`${p.name}: ${p.region} is forced to another weather`);
  return [...w.entries()];
}

/** The slow 360 degree turn: face: steps every stepMs at rateDegS. */
export const TURN = { totalDeg: 360, rateDegS: 30, stepMs: 100 };
/** The walk: walk:0,1,<ms> straight ahead (player.lua: dy = forward). */
export const WALK = { ms: 5000 };
/** The still control: the same camera, not moving (flicker, NPCs, water: what moves on its own). */
export const STILL = { ms: 2000 };
/** A frame every ~200 ms (a capture that takes longer is taken back to back; each frame has its time). */
export const CADENCE_MS = 200;
export const SEQUENCES = ['still', 'turn', 'walk'];

// The Seyda Neen pier (Morrowind.esm, cell -2,-9: ex_de_docks_end at -9726.62,-72575.18 and
// -8868.63,-73126.66, ex_de_docks_center between): stood on from above (snapto: traces down onto
// the deck; the LAND under it is below the water), along the pier.
const DOCK_A = { x: -9726.62, y: -72575.18 };
const DOCK_B = { x: -8868.63, y: -73126.66 };
const DOCK_YAW = yawFromTo(DOCK_A, DOCK_B);

/** Three towns at night (opt-in: DRAWUP_PLACES names them). */
export const NIGHT_TOWN_PLACES = ['aldruhn-street', 'sadrith-street', 'vivec-walk'];
/** OT3-1651: the Solstheim poses (opt-in: DRAWUP_PLACES names them). */
export const SOLSTHEIM_PLACES = ['solstheim-ravenrock-shore', 'solstheim-moesring-blizzard', 'solstheim-skaal'];
/**
 * The places, in the order a pass visits them. Exteriors: `spot` (snapto: with onGround: z is only
 * a start height), the view `yaw`/`pitch` (degrees, pitch > 0 looks down) the turn starts from and
 * the anchor still is shot at, `walkYaw` the walk's heading. Interiors are entered through their
 * own door (_journey.mjs enterDoor: snapto: the interior's exit destination outside, door:enter):
 * `outside` is that destination (Morrowind.esm DODT of the interior's exit door), `yaw` the door's
 * arrival rotation (the DODT of the door that leads in), the walk goes on into the room.
 */
export const PLACES = [
  { name: 'seyda-street', region: 'Bitter Coast Region', spot: { x: -12288, y: -69632, z: 120 }, yaw: 78.7, pitch: 3.7, walkYaw: 78.7,
    what: 'Seyda Neen from the start, east down the street: buildings, lanterns, NPCs, their shadows (s990 street)' },
  { name: 'seyda-docks', region: 'Bitter Coast Region', spot: { x: -9511, y: -72714, z: 300 }, yaw: DOCK_YAW, pitch: 4, walkYaw: DOCK_YAW,
    what: 'on the Seyda Neen pier, along it: water, the prison ship, the shore' },
  { name: 'isles-fields', region: 'Ascadian Isles Region', spot: { x: 12950, y: -57450, z: 1200 }, yaw: 56.3, pitch: 6, walkYaw: 56.3,
    what: 'the Ascadian Isles saltrice paddy (s990 isles-paddy, cell 1,-7): flora, trees, open fields' },
  { name: 'vivec-canton', region: 'Ascadian Isles Region', spot: { x: 45070, y: -77827, z: 400 }, yaw: -95, pitch: 3, walkYaw: 26.6,
    what: 'Vivec from the north shore (cell 5,-10, s989): a canton across the water; the walk goes up the slope' },
  { name: 'balmora-street', region: 'West Gash Region', spot: { x: -15263, y: -12790, z: 541 }, yaw: -116.57, pitch: 2.56, walkYaw: -116.57,
    what: "Balmora outside Caius Cosades' door (s992 balmora-street), down the street" },
  { name: 'ghostgate', region: 'Ashlands Region', spot: { x: 19715, y: 38795, z: 1369 }, yaw: 180, pitch: 3, walkYaw: 180,
    what: 'Ghostgate (cell 2,4, Ashlands) outside the Tower of Dusk, south through the gate court; Red Mountain behind' },
  // OT3-1106: s992's region-south stop (webgpu-walk.mjs SPOTS.regionWalker), where the night still
  // shows a near-black stair-stepped band across terrain_rock_bc_17/18: shadow or geometry? Cell
  // -2,-7 is the Ascadian Isles side of the Bitter Coast border (webgpu-walk.mjs region-watch: the
  // walker crossed into it from -2,-8); Clear is forced in both regions.
  { name: 'bitter-rock', region: 'Ascadian Isles Region', spot: { x: -12551, y: -56900, z: 900 }, yaw: 180, pitch: 2.7, walkYaw: 180,
    what: 's992 region-south: terrain_rock_bc_17/18, the night band (cell -2,-7)' },
  // OT3-1651 (solstheim-look.md: no Solstheim frame existed). Bloodmoon.esm LAND heights and refs:
  // Raven Rock's south shore (cell -25,19, land 376 u, the inlet below 0 from y 156,600 south, open
  // sea beyond): south over the water, noon and night (does the sea ice / shore flicker?).
  { name: 'solstheim-ravenrock-shore', optIn: true, region: 'Hirstaang Forest Region', spot: { x: -197000, y: 157400, z: 900 }, yaw: 180, pitch: 4, walkYaw: 180,
    what: 'Solstheim: Raven Rock, the south shore over the inlet to the sea (cell -25,19): water, shore, sea ice at noon and night' },
  // Moesring (cell -24,25 by Hrothmund's Bane; land 1616 u, the ice field west of it at 856 u and
  // below 0): west over the ice, Blizzard forced in the Moesring Mountains Region.
  { name: 'solstheim-moesring-blizzard', optIn: true, region: 'Moesring Mountains Region', weather: BLIZZARD, slip: 60, spot: { x: -197200, y: 209300, z: 2200 }, // on a slope: one stood 11 units off (2026-12-23)
    yaw: 90, pitch: 3, walkYaw: -90, // towards the slope (2 to 10 m): over the valley a blizzard is one grey, 6 colours
    what: 'Solstheim: the Moesring Mountains in a forced Blizzard (cell -25,25), west over the ice field: blizzard.nif particles, fog, snow' },
  // The Skaal village (cell -20,25, land 2968 u) south of the great hall (Ex_S_MainHall at
  // -158713,214202, cell -20,26): north to the hall and the houses; at night the window lights.
  { name: 'solstheim-skaal', optIn: true, region: 'Felsaad Coast Region', spot: { x: -159500, y: 212400, z: 3400 }, yaw: 23.6, pitch: 3, walkYaw: 23.6,
    what: 'Solstheim: the Skaal village (cell -20,25) north to the great hall: snow roofs, window lights at night' },
  { name: 'solstheim-skaal-snow', optIn: true, shares: 'solstheim-skaal', region: 'Felsaad Coast Region', weather: SNOW, spot: { x: -159500, y: 212400, z: 3400 }, yaw: 23.6, pitch: 3, walkYaw: 23.6,
    what: 'Solstheim: the Skaal village in plain snowfall: flakes, grey sky' }, // not in one run with solstheim-skaal: a region has one forced weather
  // Towns at night (docs/graphics-overhaul/towns-at-night.md): outside a house door (the door's own goal, so there is room to stand),
  // looking away from it to where most lamps are. Clear, `night` and `nightfall`; ?farlamps=1 beside it shows the posts from afar.
  { name: 'aldruhn-street', optIn: true, region: 'Ashlands Region', spot: { x: -10936.6, y: 56504.8, z: 2700 }, yaw: -80.2, pitch: 3, walkYaw: -80.2,
    what: "Ald-ruhn outside Bevene Releth's shop (cell -2,6), west over the town: three lamps in all, the darkest town" },
  { name: 'sadrith-street', optIn: true, region: "Azura's Coast Region", spot: { x: 150640.4, y: 40050.4, z: 1145 }, yaw: -126.1, pitch: 3, walkYaw: -126.1,
    what: "Sadrith Mora outside Rolis Garvon's house (cell 18,4), south-west: six lamps in view" },
  { name: 'vivec-walk', optIn: true, region: 'Ascadian Isles Region', spot: { x: 36541.8, y: -88450.2, z: 1900 }, yaw: 180, pitch: 3, walkYaw: 180,
    what: 'Vivec, on the walk outside the Arena waistworks (cell 4,-11), south: lamps over the walk, the next cantons' },
  // OT3-3500: on a height, the nearest house some 17 m off (reckoned from a picture): as one turns, the near shadow map's end moves out to it and back.
  { name: 'balmora-landing', optIn: true, region: 'West Gash Region', spot: { x: -21319, y: -18232, z: 1300 }, yaw: -5, pitch: 14, walkYaw: -5,
    what: "Balmora from the strider's landing (cell -3,-3), down over the town: does the grain of the shadows change as one turns" },
  { name: 'vivec-waistworks', interior: { cell: 'Vivec, Foreign Quarter Upper Waistworks', outsideCell: '3,-10', outside: { x: 32199, y: -79119, z: 3095 } },
    yaw: 90, pitch: 5, what: 'a Vivec canton interior with many lights (Foreign Quarter Upper Waistworks: 44 light refs)' },
  { name: 'balmora-mages', interior: { cell: 'Balmora, Guild of Mages', outsideCell: '-3,-2', outside: { x: -22067, y: -14040, z: 621 } },
    yaw: 0, pitch: 5, what: 'the Balmora Mages Guild, ground floor (30 light refs)' },
  { name: 'arkngthand', dungeon: true, interior: { cell: 'Arkngthand, Hall of Centrifuge', outsideCell: '0,-2', outside: { x: 3397, y: -15440, z: 3801 } },
    yaw: 180, pitch: 5, what: 'a Dwemer ruin (Arkngthand, Hall of Centrifuge: 27 light refs; its nearest actor is 1648 u from the door)' },
];
export const placeNamed = (name) => PLACES.find((p) => p.name === name) ?? null;

/** OT3-1120: the exact-black share above the HUD an anchor still may have (image-diff.mjs blackLand). */
export const BLACK_MAX = 0.005;
/**
 * OT3-1120: an anchor still checked for the two web-only rendering failures every draw-up run must
 * prove absent: black land (OT3-811: an RTT pass with an unset uniform or no VAO left composite
 * maps pure black; no rendered scene of record, night included, has more than 0.2% exact black
 * above the HUD) and missing textures (the engine's warning magenta, OT3-966/OT3-1075). A place may
 * carry its own `blackMax` (a dim dungeon whose anchor trips it), never a skip.
 * Returns { blackLand: { share, pixels, black }, magenta: { share, pixels }, problems: [] }.
 */
export function anchorCheck(img, place = null, label = '') {
  const maxShare = Number.isFinite(place?.blackMax) ? place.blackMax : BLACK_MAX;
  const black = blackLand(img, { maxShare });
  const magenta = warningMagenta(img);
  const problems = [];
  const at = label ? `${label}: ` : '';
  if (black.black) problems.push(`${at}black land (OT3-811): ${Math.round(black.share * 1000) / 10}% of the frame above the HUD is pure black (max ${Math.round(maxShare * 1000) / 10}%); re-run the place with DRAWUP_QUERY=&terraindiag=1 for the composite maps`);
  if (magenta.pixels > 0) problems.push(`${at}missing textures: ${magenta.pixels} warning-magenta pixels above the HUD (share ${magenta.share})`);
  return { blackLand: black, magenta, problems };
}

const lc = (s) => String(s).trim().toLowerCase();
/**
 * The pass's segments in order. Exteriors: every selected hour (noon, dusk, night), each hour's
 * block opening with the rest and the forced weather at the Seyda Neen start. Interiors (no sky:
 * the hour changes nothing) once, after the last hour's exteriors, the dungeon last (its actors
 * are the only danger on the route) -- or in every hour block with interiorHours 'all'.
 * Returns { hours, places, segments: [{ key, place, hour, hourValue, interior, sequences }], blocks: [hour] }.
 */
export function drawupPlan({ places = [], hours = [], interiorHours = 'once' } = {}) {
  const ps = (places ?? []).map(lc).filter(Boolean);
  for (const p of ps) if (!placeNamed(p)) throw new Error(`unknown place "${p}" (drawup.mjs PLACES: ${PLACES.map((x) => x.name).join(', ')})`);
  const hs = (hours ?? []).map(lc).filter(Boolean);
  for (const h of hs) if (!(h in HOURS)) throw new Error(`unknown hour "${h}" (${HOUR_ORDER.join(', ')})`);
  // OT3-1651: an opt-in place (the Solstheim set) runs only when named, never in the default pass.
  const keepP = PLACES.filter((p) => (ps.length ? ps.includes(p.name) : !p.optIn));
  const keepH = HOUR_ORDER.filter((h) => (hs.length ? hs.includes(h) : DEFAULT_HOURS.includes(h)));
  if (!keepP.length || !keepH.length) throw new Error('the selection keeps nothing');
  const ext = keepP.filter((p) => !p.interior), int = keepP.filter((p) => p.interior).sort((a, b) => Number(!!a.dungeon) - Number(!!b.dungeon));
  const seg = (p, h) => ({ key: `${p.name}-${h}`, place: p.name, hour: h, hourValue: HOURS[h], interior: !!p.interior, sequences: [...SEQUENCES] });
  const segments = [];
  for (const h of keepH) {
    for (const p of ext) segments.push(seg(p, h));
    if (interiorHours === 'all') for (const p of int) segments.push(seg(p, h));
  }
  if (interiorHours !== 'all' && int.length) for (const p of int) segments.push(seg(p, keepH[keepH.length - 1]));
  return { hours: keepH, places: keepP.map((p) => p.name), segments, blocks: keepH };
}

/**
 * OT3-1106: DRAWUP_QUERY, page switches for an attribution run (&noshadow=1, &maxlights=8,
 * &gamma=1 ...) appended to the client's URL as they are -- so only &name=value pairs of plain
 * characters pass. Returns { query } or { error } (the scenario fails on it, never drops it).
 */
export const QUERY_FORM = /^(&[a-z0-9]+=[A-Za-z0-9.,_-]*)*$/;
export function drawupQuery(raw) {
  const q = String(raw ?? '').trim();
  if (!QUERY_FORM.test(q)) return { query: q, error: `DRAWUP_QUERY "${q}" is not a list of &name=value page switches (letters, digits and . , _ - only)` };
  if (/(^|&)tier=/.test(q)) return { query: q, error: 'DRAWUP_QUERY must not set the tier (DRAWUP_TIER does)' };
  return { query: q };
}

/** The run's time budget in minutes: the boot, each hour block (rest, weather), each segment. */
export function drawupMinutes(plan, { bootMin = 7, hourMin = 5, exteriorMin = 4, interiorMin = 3.5 } = {}) {
  const s = plan.segments.reduce((m, g) => m + (g.interior ? interiorMin : exteriorMin), 0);
  return Math.ceil(bootMin + plan.blocks.length * hourMin + s + 10);
}

/** How many frames a sequence is meant to have (the capture runs for this long at CADENCE_MS). */
export function sequenceMs(kind, { turn = TURN, walk = WALK, still = STILL } = {}) {
  if (kind === 'turn') return Math.round((turn.totalDeg / turn.rateDegS) * 1000) + 600;
  if (kind === 'walk') return walk.ms + 400;
  if (kind === 'still') return still.ms;
  throw new Error(`unknown sequence ${kind}`);
}

/** The turn's target yaw `elapsedMs` into it, and whether it is done. */
export function turnTarget(startYaw, elapsedMs, turn = TURN) {
  const deg = Math.min(turn.totalDeg, (elapsedMs / 1000) * turn.rateDegS);
  return { yaw: foldDeg(startYaw + deg), turned: deg, done: deg >= turn.totalDeg };
}

// ---------------------------------------------------------------------------------------------
// THE ENGINE STATE OF A FRAME
// ---------------------------------------------------------------------------------------------

/**
 * One page read per frame (c.eval, JSON): the pose mirror, the dynamic view distance and why, the
 * sky the engine draws, the game hour, the cell and region, the engine's 1 s frame mean, the
 * object paging chunk counters, the streamed reads, and the engine's attribution counters (TEST
 * builds only, OMW_TEST_HOOKS; null on a release engine or a bake before them):
 *   window.__omwLightStats (lightmanager.cpp, OT3-1071/OT3-1105), running totals: lists picked,
 *     lit (got a light), overflow (cut at max lights), changed (a cut list's lamps changed since
 *     the node's last frame: the pop signal), repicks; and per publish maxCand, maxLights,
 *     stateSets (distinct light-list StateSets the last frame built);
 *   window.__omwShadowStats (mwshadowtechnique.cpp, OT3-1048/OT3-1105): cascades, split, near,
 *     far, maxDistance; light, dx/dy/dz (the light's direction), elev (degrees above the horizon),
 *     width/texel (base map, units), width0/texel0 (cascade 0), fadeStart/fadeEnd, night.
 */
export const FRAME_STATE = 'JSON.stringify((function(){var s=(window.omw&&window.omw.state)||{},p=window.__omwPagingStats||null,F=window.StreamFS,st=(F&&F.stats)?F.stats():{};'
  + 'var g=null;try{g=JSON.parse(s.gameTime||"null")}catch(e){}'
  + 'var opt=function(v){try{return typeof v==="function"?v():(v===undefined?null:v)}catch(e){return null}};'
  + 'return {t:Math.round(performance.now()),pose:s.pose||null,vd:s.viewDistance===undefined?"":String(s.viewDistance),vdWhy:s.viewDistanceWhy===undefined?"":String(s.viewDistanceWhy),'
  + 'sky:s.skyWeather===undefined?null:String(s.skyWeather),hour:g&&Number.isFinite(g.gameHour)?g.gameHour:null,cell:String(s.cell||""),region:String(s.region||""),'
  + 'frameMs:+(window.__frameMs||0),paging:p?[p.groups,p.instances]:null,misses:st.misses||0,lights:opt(window.__omwLightStats),shadows:opt(window.__omwShadowStats)};})())';

/** FRAME_STATE's text -> { t, pose: { x, y, z, yaw, pitch (deg), cam }, vd, vdWhy, sky, hour, cell, region, frameMs, paging, misses, lights, shadows }. */
export function frameStateOf(raw) {
  let s = null;
  try { s = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { s = null; }
  if (!s || typeof s !== 'object') return null;
  let pose = null;
  try {
    const p = typeof s.pose === 'string' ? JSON.parse(s.pose) : s.pose;
    if (p && Number.isFinite(p.x)) {
      const deg = (r) => (Number.isFinite(r) ? r1(r / RAD) : null);
      pose = { x: Math.round(p.x), y: Math.round(p.y), z: Math.round(p.z), yaw: deg(p.yaw), pitch: deg(p.pitch),
        cam: p.cam ? { mode: p.cam.mode ?? null, yaw: deg(p.cam.yaw), pitch: deg(p.cam.pitch) } : null };
    }
  } catch { pose = null; }
  const v = viewDistOf(s.vd, s.vdWhy);
  return { t: s.t ?? null, pose, vd: v.vd, vdWhy: v.why, vdPinned: v.pinned, sky: skyOf(s.sky), hour: Number.isFinite(s.hour) ? r3(s.hour) : null,
    cell: s.cell ?? '', region: s.region ?? '', frameMs: Number.isFinite(s.frameMs) ? r1(s.frameMs) : null,
    paging: Array.isArray(s.paging) ? s.paging : null, misses: Number.isFinite(s.misses) ? s.misses : null, lights: s.lights ?? null, shadows: s.shadows ?? null };
}

/**
 * What changed in the engine between two frames: [{ what, from, to }] -- the view distance, the
 * sky (current/next weather), the cell, the region, paging chunks built, streamed reads, the frame
 * time by more than half again, the light or shadow stats. The attribution of a finding.
 */
export function stateDelta(a, b) {
  const out = [];
  if (!a || !b) return out;
  const push = (what, from, to) => out.push({ what, from, to });
  if (a.vd !== b.vd) push('view distance', a.vd, b.vd);
  const sk = (s) => (s ? `${s.current}${Number.isFinite(s.next) && s.next !== s.current ? `>${s.next}` : ''}` : null);
  if (sk(a.sky) !== sk(b.sky)) push('sky', sk(a.sky), sk(b.sky));
  if (a.cell !== b.cell) push('cell', a.cell, b.cell);
  if (a.region !== b.region) push('region', a.region, b.region);
  if (a.paging && b.paging && (a.paging[0] !== b.paging[0] || a.paging[1] !== b.paging[1])) push('paging chunks', a.paging.join('/'), b.paging.join('/'));
  if (Number.isFinite(a.misses) && Number.isFinite(b.misses) && a.misses !== b.misses) push('streamed reads', a.misses, b.misses);
  if (a.frameMs > 0 && b.frameMs > 0 && Math.max(a.frameMs, b.frameMs) / Math.min(a.frameMs, b.frameMs) > 1.5) push('frame ms', a.frameMs, b.frameMs);
  lightDelta(a.lights, b.lights, push);
  shadowDelta(a.shadows, b.shadows, push);
  return out;
}

const num = (x) => Number.isFinite(x);
/**
 * OT3-1105: the light counters are running totals and carry a frame number, so two readings always
 * differ; what attributes a finding is their growth. 'light cut changes' (a cut list's lamps
 * changed between the frames: the pop the cut makes), 'max lights' and 'light StateSets' (the
 * distinct lamp sets, when they differ by more than a quarter).
 * Readings of another shape (an older engine) fall back to the whole object.
 */
function lightDelta(a, b, push) {
  if (a && b && num(a.lists) && num(b.lists)) {
    if (num(a.changed) && num(b.changed) && b.changed > a.changed) push('light cut changes', 0, b.changed - a.changed);
    if (num(a.maxLights) && num(b.maxLights) && a.maxLights !== b.maxLights) push('max lights', a.maxLights, b.maxLights);
    if (num(a.stateSets) && num(b.stateSets) && Math.max(a.stateSets, b.stateSets) > 0
      && Math.abs(a.stateSets - b.stateSets) / Math.max(a.stateSets, b.stateSets) > 0.25) push('light StateSets', a.stateSets, b.stateSets);
    return;
  }
  if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) push('lights', a ?? null, b ?? null);
}

/**
 * OT3-1105: the shadow fields that explain a finding, not the frame number: the cascades and the
 * split, the shadow map's width (and cascade 0's), the night light taking over, the fade, and the
 * light's elevation by more than half a degree (the sun moves a little every frame).
 */
function shadowDelta(a, b, push) {
  if (a && b && num(a.cascades) && num(b.cascades)) {
    for (const [k, what] of [['cascades', 'shadow cascades'], ['split', 'shadow split'], ['width', 'shadow width'], ['width0', 'shadow cascade 0 width'],
      ['fadeStart', 'shadow fade start'], ['fadeEnd', 'shadow fade end'], ['night', 'night light'], ['light', 'shadow light']]) {
      if (a[k] !== undefined && b[k] !== undefined && a[k] !== b[k]) push(what, a[k], b[k]);
    }
    if (num(a.elev) && num(b.elev) && Math.abs(a.elev - b.elev) > 0.5) push('shadow light elevation', a.elev, b.elev);
    return;
  }
  if (JSON.stringify(a ?? null) !== JSON.stringify(b ?? null)) push('shadows', a ?? null, b ?? null);
}

/** The settings of a settings.cfg text, by section: { Section: { key: value } } for the sections asked (later lines win). */
export const SETTING_SECTIONS = ['Shadows', 'Shaders', 'Camera', 'Fog', 'Terrain', 'Post Processing', 'Video', 'Water', 'General', 'Models'];
export function settingsSections(text, sections = SETTING_SECTIONS) {
  const want = new Set(sections);
  const out = Object.fromEntries(sections.map((s) => [s, {}]));
  let sec = '';
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.trim();
    const m = /^\[(.+)\]$/.exec(line);
    if (m) { sec = m[1]; continue; }
    const eq = line.indexOf('=');
    if (eq < 0 || line.startsWith('#') || !want.has(sec)) continue;
    out[sec][line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return out;
}
/** The vertical field of view a settings.cfg gives ([Camera] field of view, OpenMW's default 60). */
export function fovOfSettings(sections) {
  const v = Number(sections?.Camera?.['field of view']);
  return Number.isFinite(v) && v > 1 && v < 179 ? v : 60;
}

// ---------------------------------------------------------------------------------------------
// THE DETECTORS
// ---------------------------------------------------------------------------------------------

/** The thresholds (luminance levels are 0..255). */
export const DETECT = {
  scale: 4, // the luminance grid: frame / 4 (the detail grid is frame / 2)
  tile: 16, // grid px a tile (64 full-res px at scale 4)
  search: 5, // a tile's own search around the global shift, grid px
  maxShift: 48, // the global shift's range in x (a 6 degree step is ~16 at scale 4 on 720 rows)
  maxShiftY: 8,
  popMin: 12, // an unexplained mean change of a region, levels
  residualMax: 12, // the zero-mean match error a tile (or a cell) may have and still count as the same content
  cell: 4, // grid px a cell: pops are measured per cell inside the matched tiles (16 full-res px at scale 4)
  popConsistency: 0.75, // the share of a cell's pixels changing the same way (a lighting change is one-signed)
  popMinCells: 2, // the smallest pop (2 cells: 512 full-res px at scale 4)
  maxRegionShare: 0.5, // a region over this share of the tiles is a whole-frame change, not a pop
  flipWindow: 5, // frames
  flipRatio: 2.5, // the two halves of a flip within this factor of each other
  seamMin: 5, // a row step, levels
  seamBand: 3, // grid rows each side of a step
  seamStrips: 8,
  seamStripsMin: 5,
  seamFrac: 0.6, // share of a sequence's frames a band must be on
  seamMinFrames: 6,
  seamBottom: 0.82, // rows below this fraction are left out (the HUD's bars if they show)
  horizonMargin: 0.06, // rows this close to the horizon are left out (the skyline is a band too)
  pumpMin: 4, // a whole-frame delta that counts as a swing
  pumpReversals: 2, // swings that change direction this often are pumping
  pumpJump: 12, // a single whole-frame jump
  // OT3-1106: night frames. The absolute levels above are blind in the dark (s992's night stills
  // have a mean luminance of 16-20: a surface going from level 4 to 11, nearly 3x brighter, is under
  // popMin) and the dark end is posterized, so where both sides of a change are dark it is also
  // judged as a ratio: |log2((after + logFloor) / (before + logFloor))|.
  popLog2: 0.6, // a dark cell's (or region's) change, log2 ratio
  popDarkMax: 48, // "dark": both the before and the after mean under this level
  logFloor: 2, // levels added to both sides (sensor noise and the 0 level)
  pumpLog2: 0.25, // a dark whole frame's swing, log2 ratio
  farBand: 0.1, // the far band: rows within this fraction of the frame height of the horizon
  mipRatio: 1.6, // a fine-detail jump
  mipDetailMin: 3, // a tile with less detail than this (sky, a flat wall) is not judged
  mipMeanMax: 6, // ... while its mean moves less than this
  mipCoarseMax: 6, // ... and its quadrant means match this well
  staticMax: 1.5, // a tile changing less than this while the camera moves is an overlay
  staticShare: 0.9, // ... on this share of the pairs
  motionMin: 2, // grid px of median global shift that make a sequence "moving"
  seamSweep: 1, // seams are judged on a sequence whose scene slid at least this many frame widths through
};

/** Rec. 709 luma of an RGBA image, box-downscaled by an integer `scale`: { width, height, scale, l }. */
export function lumaGrid(img, scale = 1) {
  const s = Math.max(1, Math.floor(scale));
  const w = Math.floor(img.width / s), h = Math.floor(img.height / s), n = s * s;
  const l = new Float32Array(w * h);
  const d = img.data, W = img.width;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0;
      for (let dy = 0; dy < s; dy++) {
        let o = ((y * s + dy) * W + x * s) * 4;
        for (let dx = 0; dx < s; dx++, o += 4) sum += 0.2126 * d[o] + 0.7152 * d[o + 1] + 0.0722 * d[o + 2];
      }
      l[y * w + x] = sum / n;
    }
  }
  return { width: w, height: h, scale: s, l };
}

/** A grid at half the resolution (2x2 means). */
export function halveGrid(g) {
  const w = Math.floor(g.width / 2), h = Math.floor(g.height / 2);
  const l = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const o = 2 * y * g.width + 2 * x;
      l[y * w + x] = (g.l[o] + g.l[o + 1] + g.l[o + g.width] + g.l[o + g.width + 1]) / 4;
    }
  }
  return { width: w, height: h, scale: g.scale * 2, l };
}

/** A frame's two grids: g (the luminance grid at opts.scale) and d (the detail grid at half that scale, or the same). */
export function frameGrids(img, { scale = DETECT.scale } = {}) {
  const ds = Math.max(1, Math.floor(scale / 2));
  const d = lumaGrid(img, ds);
  const g = ds * 2 === scale ? halveGrid(d) : lumaGrid(img, scale);
  return { g, d, width: img.width, height: img.height };
}

/** Summed-area table of a grid (for O(1) block sums). */
function integral(g) {
  const w = g.width, h = g.height, I = new Float64Array((w + 1) * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += g.l[y * w + x];
      I[(y + 1) * (w + 1) + x + 1] = I[y * (w + 1) + x + 1] + row;
    }
  }
  return I;
}
const blockSum = (I, w, x0, y0, bw, bh) => {
  const W = w + 1;
  return I[(y0 + bh) * W + x0 + bw] - I[y0 * W + x0 + bw] - I[(y0 + bh) * W + x0] + I[y0 * W + x0];
};

/** The zero-mean mean absolute difference of cur against prev shifted by (dx, dy) over their overlap (every `step` px). */
function overlapCost(prev, cur, dx, dy, step, minOverlap) {
  const w = cur.width, h = cur.height;
  const x0 = Math.max(0, -dx), x1 = Math.min(w, w - dx), y0 = Math.max(0, -dy), y1 = Math.min(h, h - dy);
  if (x1 <= x0 || y1 <= y0 || (x1 - x0) * (y1 - y0) < minOverlap * w * h) return Infinity;
  let sc = 0, sp = 0, n = 0;
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) { sc += cur.l[y * w + x]; sp += prev.l[(y + dy) * w + x + dx]; n++; }
  const mc = sc / n, mp = sp / n;
  let e = 0;
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) e += Math.abs(cur.l[y * w + x] - mc - (prev.l[(y + dy) * w + x + dx] - mp));
  return e / n;
}

/**
 * The global shift between two grids: cur(x, y) ~ prev(x + dx, y + dy) (a turn to the right moves
 * the scene left: dx > 0). Searched on halved grids over +-maxShift/2, +-maxShiftY/2, then refined
 * +-2 at full resolution. Returns { dx, dy, cost }.
 */
export function globalShift(prev, cur, { maxShift = DETECT.maxShift, maxShiftY = DETECT.maxShiftY } = {}) {
  if (prev.width !== cur.width || prev.height !== cur.height) throw new Error(`grid size differs: ${prev.width}x${prev.height} vs ${cur.width}x${cur.height}`);
  let bx = 0, by = 0;
  if (cur.width >= 48 && cur.height >= 24) {
    const P = halveGrid(prev), C = halveGrid(cur);
    const mx = Math.ceil(maxShift / 2), my = Math.ceil(maxShiftY / 2);
    let best = Infinity;
    for (let dy = -my; dy <= my; dy++) {
      for (let dx = -mx; dx <= mx; dx++) {
        const c = overlapCost(P, C, dx, dy, 1, 0.3);
        if (c < best - 1e-9 || (Math.abs(c - best) <= 1e-9 && Math.abs(dx) + Math.abs(dy) < Math.abs(bx / 2) + Math.abs(by / 2))) { best = c; bx = 2 * dx; by = 2 * dy; }
      }
    }
  }
  let best = Infinity, fx = bx, fy = by;
  const R = cur.width >= 48 && cur.height >= 24 ? 2 : Math.max(maxShift, maxShiftY);
  for (let dy = by - Math.min(R, maxShiftY + 2); dy <= by + Math.min(R, maxShiftY + 2); dy++) {
    for (let dx = bx - R; dx <= bx + R; dx++) {
      if (Math.abs(dx) > maxShift || Math.abs(dy) > maxShiftY) continue;
      const c = overlapCost(prev, cur, dx, dy, 1, 0.3);
      if (c < best - 1e-9 || (Math.abs(c - best) <= 1e-9 && Math.abs(dx) + Math.abs(dy) < Math.abs(fx) + Math.abs(fy))) { best = c; fx = dx; fy = dy; }
    }
  }
  return { dx: fx, dy: fy, cost: r3(best) };
}

/** Mean |horizontal| + |vertical| neighbour difference of a block of a grid (texture detail). */
function detailOf(g, x0, y0, bw, bh) {
  const w = g.width;
  let s = 0, n = 0;
  const xe = Math.min(g.width - 1, x0 + bw - 1), ye = Math.min(g.height - 1, y0 + bh - 1);
  for (let y = Math.max(0, y0); y < ye; y++) {
    for (let x = Math.max(0, x0); x < xe; x++) {
      const v = g.l[y * w + x];
      s += Math.abs(g.l[y * w + x + 1] - v) + Math.abs(g.l[(y + 1) * w + x] - v);
      n++;
    }
  }
  return n ? s / n : 0;
}

/** OT3-1106: log2 of a change from `base` by `delta` levels, both sides lifted by the floor. */
export const logRatio = (o, base, delta) => Math.log2((Math.max(0, base + delta) + o.logFloor) / (Math.max(0, base) + o.logFloor));
/** Dark: the before and the after under popDarkMax. */
export const darkPair = (o, base, delta) => Number.isFinite(base) && base < o.popDarkMax && base + delta < o.popDarkMax;
/**
 * OT3-1106: a change `delta` from `base` is a pop's size in the direction `sign` (+1 lighter, -1
 * darker): popMin levels (the day test), or -- both sides dark -- popLog2 as a ratio (a 4 -> 11
 * surface at night).
 */
export function popHit(o, base, delta, sign) {
  if (delta * sign >= o.popMin) return true;
  return darkPair(o, base, delta) && sign * logRatio(o, base, delta) >= o.popLog2;
}

/**
 * The tiles of one frame pair with the motion taken out (the per-tile search around the global
 * shift). Returns { tw, th, tile, shift, valid, dx, dy, delta, residual, coarse, detail,
 * prevDetail, raw } -- typed arrays over tw x th tiles; valid 0 where no shift keeps the tile
 * inside the previous frame (content entering at an edge).
 */
export function pairTiles(prevF, curF, shift, o = DETECT) {
  const P = prevF.g, C = curF.g, PD = prevF.d, CD = curF.d;
  const T = o.tile, S = o.search, w = C.width, h = C.height;
  const tw = Math.floor(w / T), th = Math.floor(h / T), n = tw * th;
  const r = C.scale / CD.scale;
  const IP = integral(P), IC = integral(C);
  const out = { tw, th, tile: T, shift, valid: new Uint8Array(n), dx: new Int16Array(n), dy: new Int16Array(n), delta: new Float32Array(n),
    residual: new Float32Array(n), coarse: new Float32Array(n), detail: new Float32Array(n), prevDetail: new Float32Array(n), raw: new Float32Array(n),
    base: new Float32Array(n) }; // OT3-1106: the matched previous tile's mean (the "before" of delta)
  // The cells (cell x cell grid px inside each tile) of the matched difference: where in the tile
  // the change is, so a pop that covers part of a tile is measured where it is.
  const CS = Math.max(1, Math.min(T, o.cell ?? 4)), k = Math.floor(T / CS), cw = tw * k, ch = th * k;
  // OT3-1106: cellBase, the previous frame's mean over the matched cell (the "before" of cellDelta).
  Object.assign(out, { cell: CS, cw, ch, cellDelta: new Float32Array(cw * ch), cellCons: new Float32Array(cw * ch), cellRes: new Float32Array(cw * ch), cellBase: new Float32Array(cw * ch) });
  const TT = T * T, H2 = T >> 1;
  for (let ty = 0; ty < th; ty++) {
    for (let tx = 0; tx < tw; tx++) {
      const i = ty * tw + tx, x0 = tx * T, y0 = ty * T;
      const mc = blockSum(IC, w, x0, y0, T, T) / TT;
      // Unshifted change (the overlay mask).
      let raw = 0;
      for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) raw += Math.abs(C.l[(y0 + y) * w + x0 + x] - P.l[(y0 + y) * w + x0 + x]);
      out.raw[i] = raw / TT;
      let best = Infinity, bsx = 0, bsy = 0, bmp = 0;
      for (let sy = shift.dy - S; sy <= shift.dy + S; sy++) {
        const py = y0 + sy;
        if (py < 0 || py + T > h) continue;
        for (let sx = shift.dx - S; sx <= shift.dx + S; sx++) {
          const px = x0 + sx;
          if (px < 0 || px + T > w) continue;
          const mp = blockSum(IP, w, px, py, T, T) / TT;
          let e = 0;
          for (let y = 0; y < T && e < best * TT; y++) {
            const co = (y0 + y) * w + x0, po = (py + y) * w + px;
            for (let x = 0; x < T; x++) e += Math.abs(C.l[co + x] - mc - (P.l[po + x] - mp));
          }
          e /= TT;
          if (e < best - 1e-9 || (Math.abs(e - best) <= 1e-9 && Math.abs(sx - shift.dx) + Math.abs(sy - shift.dy) < Math.abs(bsx - shift.dx) + Math.abs(bsy - shift.dy))) {
            best = e; bsx = sx; bsy = sy; bmp = mp;
          }
        }
      }
      // Content coming in at an edge: where the global motion says it was is outside the previous
      // frame, so any match the local search finds is a different piece of the scene.
      if (!Number.isFinite(best) || x0 + shift.dx < 0 || y0 + shift.dy < 0 || x0 + shift.dx + T > w || y0 + shift.dy + T > h) continue;
      out.valid[i] = 1;
      out.dx[i] = bsx; out.dy[i] = bsy;
      out.delta[i] = mc - bmp;
      out.base[i] = bmp;
      out.residual[i] = best;
      // The coarse structure: the four quadrant means, zero-mean, against the matched tile's.
      let cq = 0;
      for (const [qx, qy] of [[0, 0], [H2, 0], [0, H2], [H2, H2]]) {
        const a = blockSum(IC, w, x0 + qx, y0 + qy, H2, H2) / (H2 * H2) - mc;
        const b = blockSum(IP, w, x0 + bsx + qx, y0 + bsy + qy, H2, H2) / (H2 * H2) - bmp;
        cq += Math.abs(a - b);
      }
      out.coarse[i] = cq / 4;
      out.detail[i] = detailOf(CD, x0 * r, y0 * r, T * r, T * r);
      out.prevDetail[i] = detailOf(PD, (x0 + bsx) * r, (y0 + bsy) * r, T * r, T * r);
      for (let cy = 0; cy < k; cy++) {
        for (let cx = 0; cx < k; cx++) {
          let sum = 0, pos = 0, neg = 0, before = 0;
          const ds = [];
          for (let y = cy * CS; y < (cy + 1) * CS; y++) {
            const co = (y0 + y) * w + x0, po = (y0 + bsy + y) * w + x0 + bsx;
            for (let x = cx * CS; x < (cx + 1) * CS; x++) {
              const d = C.l[co + x] - P.l[po + x];
              ds.push(d); sum += d; before += P.l[po + x];
              if (d >= 2) pos++; else if (d <= -2) neg++;
            }
          }
          const md = sum / ds.length;
          let res = 0;
          for (const d of ds) res += Math.abs(d - md);
          const j = (ty * k + cy) * cw + tx * k + cx;
          out.cellDelta[j] = md;
          out.cellBase[j] = before / ds.length;
          out.cellCons[j] = (md >= 0 ? pos : neg) / ds.length;
          out.cellRes[j] = res / ds.length;
        }
      }
    }
  }
  return out;
}

/** The row bands of one frame: rows below the horizon where the luminance steps across most of the width. */
export function rowBands(F, o = DETECT, horizonRow = null) {
  const g = F.g, w = g.width, h = g.height, b = o.seamBand, S = o.seamStrips;
  const top = Math.max(b, horizonRow === null || !Number.isFinite(horizonRow) ? Math.round(h * 0.5) : Math.ceil(horizonRow + o.horizonMargin * h));
  const bottom = Math.min(h - b, Math.floor(h * o.seamBottom) - b);
  // Per strip, the row means.
  const sw = Math.floor(w / S);
  const rowMean = [];
  for (let s = 0; s < S; s++) {
    const m = new Float32Array(h);
    for (let y = 0; y < h; y++) { let sum = 0; for (let x = s * sw; x < (s + 1) * sw; x++) sum += g.l[y * w + x]; m[y] = sum / sw; }
    rowMean.push(m);
  }
  const raw = [];
  for (let r = top; r < bottom; r++) {
    const steps = [];
    for (let s = 0; s < S; s++) {
      let a = 0, c = 0;
      for (let k = 0; k < b; k++) { a += rowMean[s][r + k]; c += rowMean[s][r - 1 - k]; }
      steps.push((a - c) / b);
    }
    for (const sign of [1, -1]) {
      const on = steps.filter((x) => x * sign >= o.seamMin);
      if (on.length >= o.seamStripsMin) {
        const sorted = on.map(Math.abs).sort((x, y) => x - y);
        raw.push({ row: r, sign, mag: sorted[Math.floor(sorted.length / 2)] * sign, strips: on.length });
      }
    }
  }
  // Non-maximum suppression along the rows (a step spans b rows of the window).
  return raw.filter((x) => !raw.some((y) => y !== x && y.sign === x.sign && Math.abs(y.row - x.row) <= b && (Math.abs(y.mag) > Math.abs(x.mag) || (Math.abs(y.mag) === Math.abs(x.mag) && y.row < x.row))));
}

/** The grid row of the horizon for a camera pitch (degrees, > 0 looks down) and vertical fov. */
export function horizonRowOf(pitchDeg, fovYDeg, gridHeight) {
  if (!Number.isFinite(pitchDeg) || !Number.isFinite(fovYDeg)) return null;
  const f = (gridHeight / 2) / Math.tan((fovYDeg * RAD) / 2);
  return gridHeight / 2 - f * Math.tan(pitchDeg * RAD);
}

/** 4-connected components of the tiles `on` (Uint8Array tw x th): arrays of tile indices. */
function components(on, tw, th) {
  const seen = new Uint8Array(on.length), out = [];
  for (let i = 0; i < on.length; i++) {
    if (!on[i] || seen[i]) continue;
    const comp = [], stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const j = stack.pop();
      comp.push(j);
      const x = j % tw, y = (j - x) / tw;
      for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
        if (nx < 0 || ny < 0 || nx >= tw || ny >= th) continue;
        const k = ny * tw + nx;
        if (on[k] && !seen[k]) { seen[k] = 1; stack.push(k); }
      }
    }
    out.push(comp);
  }
  return out;
}
const median = (xs) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

/**
 * A sequence's detectors over its frames, streamed: add() takes each frame's grids (frameGrids),
 * its time and its engine state; finish() returns the findings. meta: { fovY, pitch, name }.
 * A frame's grids are kept only until the next frame comes (the pair) -- the rest is tile stats.
 */
export function createAnalyzer(opts = {}, meta = {}) {
  const o = { ...DETECT, ...opts };
  const pairs = [], frames = [], bands = [];
  let prev = null, horizon = null;
  return {
    add(F, { t = null, state = null } = {}) {
      const k = frames.length;
      if (horizon === null) horizon = horizonRowOf(meta.pitch, meta.fovY ?? 60, F.g.height);
      frames.push({ k, t, state, width: F.width, height: F.height });
      bands.push(rowBands(F, o, horizon));
      if (prev) {
        const shift = globalShift(prev.g, F.g, o);
        pairs.push({ k, shift, tiles: pairTiles(prev, F, shift, o) });
      }
      prev = F;
      return k;
    },
    finish() {
      prev = null;
      return analyzePairs({ frames, pairs, bands, horizon, opts: o, meta });
    },
  };
}

/**
 * The detectors on a sequence's pair stats (createAnalyzer.finish). Returns { grid, horizonRow,
 * moving, staticTiles, perPair: [{ k, shift, global, far, matched, valid }], findings, counts }.
 */
export function analyzePairs({ frames, pairs, bands, horizon, opts, meta = {} }) {
  const o = { ...DETECT, ...opts };
  const first = pairs[0]?.tiles;
  const fw = frames[0]?.width ?? 0, fh = frames[0]?.height ?? 0;
  const tw = first?.tw ?? 0, th = first?.th ?? 0, n = tw * th, T = o.tile, sc = o.scale;
  const findings = [];
  const region = (x0, y0, x1, y1) => {
    const px = { x: Math.round(x0 * sc), y: Math.round(y0 * sc), w: Math.round((x1 - x0) * sc), h: Math.round((y1 - y0) * sc) };
    return { ...px, fx: r3(px.x / fw), fy: r3(px.y / fh), fw: r3(px.w / fw), fh: r3(px.h / fh) };
  };
  const stateAt = (k) => frames[k]?.state ?? null;
  const attribution = (k0, k1) => stateDelta(stateAt(k0), stateAt(k1));

  // The overlay mask: tiles that did not change while the camera moved.
  const shifts = pairs.map((p) => Math.abs(p.shift.dx) + Math.abs(p.shift.dy));
  const moving = pairs.length > 0 && median(shifts) >= o.motionMin;
  const isStatic = new Uint8Array(n);
  if (moving) {
    for (let i = 0; i < n; i++) {
      let still = 0;
      for (const p of pairs) if (p.tiles.raw[i] < o.staticMax) still++;
      if (still >= o.staticShare * pairs.length) isStatic[i] = 1;
    }
  }
  const staticTiles = [...isStatic.keys()].filter((i) => isStatic[i]);
  const tileRow = (i) => Math.floor(i / tw);
  const farRows = horizon === null ? null : [horizon - o.farBand * (th * T), horizon + o.farBand * (th * T)];

  // Per pair: the whole-frame and far-band change, and the pop components.
  const perPair = [];
  const pops = [];
  // A tile matched onto an overlay in the previous frame (the scene slid out from under the HUD)
  // compared the scene with the HUD: not usable either.
  // The source is where the global motion and the local search could have taken it from.
  const fromOverlay = (t, i) => {
    if (!staticTiles.length) return false;
    const S = o.search;
    const xa = (i % tw) * T + t.shift.dx - S, ya = tileRow(i) * T + t.shift.dy - S;
    const tx0 = Math.max(0, Math.floor(xa / T)), ty0 = Math.max(0, Math.floor(ya / T));
    const tx1 = Math.min(tw - 1, Math.floor((xa + T + 2 * S - 1) / T)), ty1 = Math.min(th - 1, Math.floor((ya + T + 2 * S - 1) / T));
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) if (isStatic[ty * tw + tx]) return true;
    return false;
  };
  const usableIn = (t) => (i) => t.valid[i] && !isStatic[i] && !fromOverlay(t, i);
  for (const p of pairs) {
    const t = p.tiles;
    const usable = usableIn(t);
    const matched = (i) => usable(i) && t.residual[i] <= o.residualMax;
    const all = [], far = [];
    let validN = 0;
    for (let i = 0; i < n; i++) {
      if (usable(i)) validN++;
      if (!matched(i)) continue;
      all.push(t.delta[i]);
      const cy = (tileRow(i) + 0.5) * T;
      if (farRows && cy >= farRows[0] && cy <= farRows[1]) far.push(t.delta[i]);
    }
    const enough = all.length >= Math.max(4, n * 0.15);
    const bases = [];
    for (let i = 0; i < n; i++) if (matched(i)) bases.push(t.base[i]);
    const rec = { k: p.k, shift: { dx: p.shift.dx, dy: p.shift.dy }, global: enough ? r1(median(all)) : null,
      globalBase: enough ? r1(median(bases)) : null, // OT3-1106: the frame's level before the change
      far: far.length >= 3 ? r1(median(far)) : null, matched: all.length, valid: validN };
    perPair.push(rec);

    // Pops: cells of usable tiles whose matched difference is one-signed (the same content, lit
    // differently: a mismatch or new content is both signs) and popMin or more, grouped by sign;
    // a group whose change is popMin beyond its ring of cells is a pop.
    const { cw, ch } = t, k = Math.floor(T / t.cell), cn = cw * ch;
    const cellUsable = (j) => { const cx = j % cw, cy = (j - cx) / cw; return usable(Math.floor(cy / k) * tw + Math.floor(cx / k)); };
    let usableCells = 0;
    for (let j = 0; j < cn; j++) if (cellUsable(j)) usableCells++;
    for (const sign of [1, -1]) {
      const on = new Uint8Array(cn);
      for (let j = 0; j < cn; j++) {
        if (!popHit(o, t.cellBase[j], t.cellDelta[j], sign) || t.cellCons[j] < o.popConsistency || t.cellRes[j] > o.residualMax) continue;
        if (cellUsable(j)) on[j] = 1;
      }
      for (const comp of components(on, cw, ch)) {
        if (comp.length > o.maxRegionShare * Math.max(1, usableCells)) continue; // a whole-frame change: pumping's
        if (comp.length < o.popMinCells) continue;
        const inComp = new Set(comp);
        const ring = new Set();
        for (const j of comp) {
          const x = j % cw, y = (j - x) / cw;
          for (let yy = y - 1; yy <= y + 1; yy++) for (let xx = x - 1; xx <= x + 1; xx++) {
            if (xx < 0 || yy < 0 || xx >= cw || yy >= ch) continue;
            const q = yy * cw + xx;
            if (!inComp.has(q) && cellUsable(q)) ring.add(q);
          }
        }
        if (!ring.size) continue;
        const m = comp.reduce((acc, j) => acc + t.cellDelta[j], 0) / comp.length;
        const ringMed = median([...ring].map((j) => t.cellDelta[j]));
        const excess = m - ringMed;
        // OT3-1106: in the dark, the excess over the ring as a ratio (the region's change less the
        // ring's, each in log2 against its own before).
        const mb = comp.reduce((acc, j) => acc + t.cellBase[j], 0) / comp.length;
        const ringBase = median([...ring].map((j) => t.cellBase[j]));
        const dark = darkPair(o, mb, m) && darkPair(o, ringBase, ringMed);
        const excessLog = dark ? logRatio(o, mb, m) - logRatio(o, ringBase, ringMed) : null;
        if (excess * sign < o.popMin && !(dark && excessLog * sign >= o.popLog2)) continue;
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const j of comp) { const x = j % cw, y = (j - x) / cw; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1); }
        const c = t.cell;
        const bbox = { x0: x0 * c, y0: y0 * c, x1: x1 * c, y1: y1 * c };
        pops.push({ k: p.k, sign, mag: m, excess, ringMed, cells: comp.length, bbox, base: mb, excessLog,
          residual: comp.reduce((acc, j) => acc + t.cellRes[j], 0) / comp.length, consistency: comp.reduce((acc, j) => acc + t.cellCons[j], 0) / comp.length });
      }
    }
  }
  for (const e of pops) {
    findings.push({ kind: 'pop', frame: e.k, frames: [e.k - 1, e.k], sign: e.sign > 0 ? 'lighter' : 'darker', magnitude: r1(e.mag), excess: r1(e.excess),
      before: r1(e.base), ...(e.excessLog !== null ? { excessLog2: r3(e.excessLog) } : {}),
      ringDelta: r1(e.ringMed), cells: e.cells, residual: r1(e.residual), consistency: r3(e.consistency), region: region(e.bbox.x0, e.bbox.y0, e.bbox.x1, e.bbox.y1), state: attribution(e.k - 1, e.k) });
  }

  // Flips: a pop and the opposite pop where its content went, within flipWindow frames.
  const used = new Set();
  const pairAt = new Map(pairs.map((p) => [p.k, p]));
  for (const e of pops) {
    if (used.has(e)) continue;
    let cx = 0, cy = 0;
    for (let j = 1; j <= o.flipWindow; j++) {
      const p = pairAt.get(e.k + j);
      if (!p) break;
      cx -= p.shift.dx; cy -= p.shift.dy; // content at x in frame k is at x - dx in frame k+1
      const f = pops.find((q) => q.k === e.k + j && q.sign === -e.sign && !used.has(q)
        && Math.max(Math.abs(q.mag), Math.abs(e.mag)) / Math.max(1e-6, Math.min(Math.abs(q.mag), Math.abs(e.mag))) <= o.flipRatio
        && q.bbox.x0 < e.bbox.x1 + cx && q.bbox.x1 > e.bbox.x0 + cx && q.bbox.y0 < e.bbox.y1 + cy && q.bbox.y1 > e.bbox.y0 + cy);
      if (f) {
        used.add(e); used.add(f);
        findings.push({ kind: 'flip', frame: e.k, frames: [e.k - 1, e.k, f.k], sign: e.sign > 0 ? 'lit then dark' : 'dark then lit', magnitude: r1(e.mag), back: r1(f.mag),
          cells: e.cells, region: region(e.bbox.x0, e.bbox.y0, e.bbox.x1, e.bbox.y1), regionBack: region(f.bbox.x0, f.bbox.y0, f.bbox.x1, f.bbox.y1),
          state: attribution(e.k - 1, e.k), stateBack: attribution(f.k - 1, f.k) });
        break;
      }
    }
  }

  // Whole-frame jumps and pumping, overall and in the far band.
  for (const [key, kind] of [['global', 'pumping'], ['far', 'far-pumping']]) {
    const series = perPair.map((p) => ({ k: p.k, v: p[key], b: p.globalBase })).filter((x) => Number.isFinite(x.v));
    for (const x of series) {
      if (Math.abs(x.v) >= o.pumpJump) findings.push({ kind: key === 'global' ? 'jump' : 'far-jump', frame: x.k, frames: [x.k - 1, x.k], sign: x.v > 0 ? 'lighter' : 'darker', magnitude: x.v, state: attribution(x.k - 1, x.k) });
    }
    // OT3-1106: a dark frame (its level and the swing's other side under popDarkMax) also swings
    // by a ratio: pumpLog2 (the far band is judged against the whole frame's level).
    const swings = series.filter((x) => Math.abs(x.v) >= o.pumpMin || (darkPair(o, x.b, x.v) && Math.abs(logRatio(o, x.b, x.v)) >= o.pumpLog2));
    let reversals = 0;
    for (let i = 1; i < swings.length; i++) if (Math.sign(swings[i].v) !== Math.sign(swings[i - 1].v)) reversals++;
    if (reversals >= o.pumpReversals) {
      const peak = swings.reduce((m, x) => (Math.abs(x.v) > Math.abs(m.v) ? x : m), swings[0]);
      findings.push({ kind, frame: peak.k, frames: swings.map((x) => x.k), magnitude: r1(peak.v), reversals, swings: swings.map((x) => ({ k: x.k, v: x.v })),
        state: swings.flatMap((x) => attribution(x.k - 1, x.k).map((d) => ({ frame: x.k, ...d }))) });
    }
  }

  // Mip / texture pops: detail jumps where the mean and the coarse structure stay.
  for (const p of pairs) {
    const t = p.tiles;
    const usable = usableIn(t);
    let validN = 0;
    for (let i = 0; i < n; i++) if (usable(i)) validN++;
    for (const sign of [1, -1]) {
      const on = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        if (!usable(i)) continue;
        if (Math.max(t.detail[i], t.prevDetail[i]) < o.mipDetailMin || Math.abs(t.delta[i]) > o.mipMeanMax || t.coarse[i] > o.mipCoarseMax) continue;
        const ratio = (t.detail[i] + 1) / (t.prevDetail[i] + 1);
        if (sign > 0 ? ratio >= o.mipRatio : ratio <= 1 / o.mipRatio) on[i] = 1;
      }
      for (const comp of components(on, tw, th)) {
        if (comp.length > o.maxRegionShare * Math.max(1, validN)) continue;
        let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
        for (const j of comp) { const x = j % tw, y = (j - x) / tw; x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + 1); y1 = Math.max(y1, y + 1); }
        const ratio = comp.reduce((s, j) => s + (t.detail[j] + 1) / (t.prevDetail[j] + 1), 0) / comp.length;
        findings.push({ kind: 'mip', frame: p.k, frames: [p.k - 1, p.k], sign: sign > 0 ? 'sharper' : 'blurrier', magnitude: r3(ratio), tiles: comp.length,
          region: region(x0 * T, y0 * T, x1 * T, y1 * T), state: attribution(p.k - 1, p.k) });
      }
    }
  }

  // Seams: a row band on most frames of the sequence, the same sign -- judged only when the scene
  // slid through the bands (a turn sweeps it; standing still or walking straight on, a texture's
  // own row would stay where it is too).
  const nf = bands.length;
  const sweep = first ? pairs.reduce((s, p) => s + Math.abs(p.shift.dx), 0) / (first.tw * T) : 0;
  const seamJudged = moving && nf >= o.seamMinFrames && sweep >= o.seamSweep;
  if (seamJudged) {
    const hits = new Map();
    for (let f = 0; f < nf; f++) {
      const seen = new Set();
      for (const b of bands[f]) {
        for (let r = b.row - 1; r <= b.row + 1; r++) {
          const key = `${r}:${b.sign}`;
          if (seen.has(key)) continue;
          seen.add(key);
          if (!hits.has(key)) hits.set(key, { row: r, sign: b.sign, frames: [], mags: [] });
          const h = hits.get(key);
          h.frames.push(f); h.mags.push(b.mag);
        }
      }
    }
    const cand = [...hits.values()].filter((h) => h.frames.length >= o.seamFrac * nf);
    const keep = cand.filter((h) => !cand.some((g) => g !== h && g.sign === h.sign && Math.abs(g.row - h.row) <= 2
      && (g.frames.length > h.frames.length || (g.frames.length === h.frames.length && Math.abs(median(g.mags)) > Math.abs(median(h.mags)))
        || (g.frames.length === h.frames.length && Math.abs(median(g.mags)) === Math.abs(median(h.mags)) && g.row < h.row))));
    for (const h of keep) {
      const gw = first ? first.tw * T : Math.floor(fw / sc);
      findings.push({ kind: 'seam', frame: h.frames[0], frames: h.frames, sign: h.sign > 0 ? 'lighter below' : 'darker below', magnitude: r1(median(h.mags)),
        share: r3(h.frames.length / nf), row: Math.round(h.row * sc), rowFraction: r3((h.row * sc) / fh), region: region(0, h.row - o.seamBand, gw, h.row + o.seamBand), state: [] });
    }
  }

  const counts = {};
  for (const f of findings) counts[f.kind] = (counts[f.kind] ?? 0) + 1;
  return { name: meta.name ?? null, grid: { tw, th, tile: T, scale: sc }, horizonRow: horizon === null ? null : r1(horizon * sc), moving, sweep: r3(sweep), seamJudged, staticTiles,
    perPair, findings, counts };
}

/** Findings ranked for a person: the largest magnitude of each kind first, pops and flips before mips. */
export const KIND_ORDER = ['flip', 'pop', 'jump', 'pumping', 'far-jump', 'far-pumping', 'seam', 'mip'];
export function rankFindings(findings) {
  const w = (f) => (f.kind === 'mip' ? Math.abs(Math.log(f.magnitude || 1)) * 10 : Math.abs(f.magnitude || 0));
  return [...findings].sort((a, b) => KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || w(b) - w(a));
}

/** The frames worth keeping at full resolution: every finding's frames (seams and pumping: their first and peak), the first frame, capped. */
export function framesToKeep(findings, nFrames, max = 24) {
  const keep = new Set(nFrames ? [0] : []);
  for (const f of rankFindings(findings)) {
    const fr = f.kind === 'seam' || f.kind.endsWith('pumping') ? [f.frames[0], f.frame] : f.frames;
    for (const k of fr) if (Number.isInteger(k) && k >= 0 && k < nFrames) { if (keep.size >= max) break; keep.add(k); }
    if (keep.size >= max) break;
  }
  return [...keep].sort((a, b) => a - b);
}

/** The gate (DRAWUP_GATE=1): findings at or above `levels` of the kinds a person sees, outside the still control. */
export const GATE_KINDS = ['pop', 'flip', 'jump', 'pumping', 'far-jump', 'far-pumping', 'seam'];
export function gateFindings(rows, levels = 20) {
  return rows.filter((r) => r.sequence !== 'still' && GATE_KINDS.includes(r.kind) && Math.abs(r.magnitude) >= (r.kind === 'seam' ? levels / 2 : levels));
}

// ---------------------------------------------------------------------------------------------
// THE PICTURES: thumbnails, boxes, contact sheets, the animated strip (APNG)
// ---------------------------------------------------------------------------------------------

/** An RGBA thumbnail, box-downscaled by an integer factor. */
export function thumbOf(img, scale = 4) {
  const s = Math.max(1, Math.floor(scale));
  const w = Math.floor(img.width / s), h = Math.floor(img.height / s), n = s * s;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0;
      for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) {
        const o = ((y * s + dy) * img.width + x * s + dx) * 4;
        r += img.data[o]; g += img.data[o + 1]; b += img.data[o + 2];
      }
      const o = (y * w + x) * 4;
      data[o] = r / n; data[o + 1] = g / n; data[o + 2] = b / n; data[o + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

/** Mean absolute RGB difference of two same-size RGBA images inside a box (fractions): the HUD check (ToggleMenus took the bars away). */
export function meanAbsDiff(a, b, { fx = 0, fy = 0, fw = 1, fh = 1 } = {}) {
  if (a.width !== b.width || a.height !== b.height) throw new Error('size differs');
  const x0 = Math.floor(fx * a.width), y0 = Math.floor(fy * a.height), x1 = Math.ceil((fx + fw) * a.width), y1 = Math.ceil((fy + fh) * a.height);
  let s = 0, n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const o = (y * a.width + x) * 4;
    s += (Math.abs(a.data[o] - b.data[o]) + Math.abs(a.data[o + 1] - b.data[o + 1]) + Math.abs(a.data[o + 2] - b.data[o + 2])) / 3;
    n++;
  }
  return n ? r1(s / n) : null;
}
/** Where the HUD's bars and the weapon/spell boxes are (bottom left at 1280x720) and a box of scene for comparison. */
export const HUD_BOX = { fx: 0, fy: 0.84, fw: 0.22, fh: 0.16 };
export const SCENE_BOX = { fx: 0.3, fy: 0.3, fw: 0.4, fh: 0.3 };

/** One line about a sequence's engine state: view distance, sky, hour, cells, frame time, paging and streaming, the light/shadow hooks. */
export function stateSummary(states) {
  const s = states.filter(Boolean);
  if (!s.length) return 'no engine state read';
  const uniq = (xs) => [...new Set(xs.filter((x) => x !== null && x !== undefined && x !== ''))];
  const vds = uniq(s.map((x) => x.vd));
  const sky = uniq(s.map((x) => (x.sky ? `${x.sky.current}${Number.isFinite(x.sky.next) && x.sky.next !== x.sky.current ? `>${x.sky.next}` : ''}` : 'none')));
  const hours = s.map((x) => x.hour).filter(Number.isFinite);
  const fm = s.map((x) => x.frameMs).filter((x) => x > 0).sort((a, b) => a - b);
  const pg = s.filter((x) => x.paging);
  const pgd = pg.length >= 2 ? pg[pg.length - 1].paging[0] - pg[0].paging[0] : null;
  const ms = s.map((x) => x.misses).filter(Number.isFinite);
  const sh = s[0].shadows; // OT3-3500: the near shadow map of the first frame, for its end moves out when nothing near is in view
  return `view distance ${vds.length ? vds.join('/') : '?'}${s.some((x) => x.vdPinned) ? ' (pinned)' : ''}; sky ${sky.join('/') || '?'}; hour ${hours.length ? `${Math.min(...hours)}-${Math.max(...hours)}` : '?'}; `
    + `cell ${uniq(s.map((x) => x.cell)).join('/') || '?'} (${uniq(s.map((x) => x.region)).join('/') || 'no region'}); engine frame p50 ${fm.length ? fm[fm.length >> 1] : '?'} ms; `
    + `paging +${pgd ?? '?'} chunks; streamed reads +${ms.length >= 2 ? ms[ms.length - 1] - ms[0] : '?'}; light stats ${s.some((x) => x.lights !== null) ? 'recorded' : 'not exposed by this engine'}; `
    + `shadow stats ${s.some((x) => x.shadows !== null) ? 'recorded' : 'not exposed by this engine'}${sh ? `, first frame: near map ${sh.width0} units wide, ends at ${sh.split}` : ''}`;
}

/** The colour a finding is drawn in. */
export const KIND_RGB = { lighter: [255, 48, 48], darker: [48, 140, 255], flip: [255, 230, 0], mip: [0, 230, 230], seam: [255, 0, 255], pumping: [255, 150, 0] };
export function colourOf(f) {
  if (f.kind === 'flip') return KIND_RGB.flip;
  if (f.kind === 'mip') return KIND_RGB.mip;
  if (f.kind === 'seam') return KIND_RGB.seam;
  if (/pumping|jump/.test(f.kind)) return KIND_RGB.pumping;
  return f.sign === 'darker' ? KIND_RGB.darker : KIND_RGB.lighter;
}

/** Draws a rectangle outline (fractions of the image) in place, `t` px thick. */
export function drawBox(img, { fx, fy, fw, fh }, rgb, t = 2) {
  const x0 = Math.max(0, Math.floor(fx * img.width)), y0 = Math.max(0, Math.floor(fy * img.height));
  const x1 = Math.min(img.width, Math.ceil((fx + fw) * img.width)), y1 = Math.min(img.height, Math.ceil((fy + fh) * img.height));
  const put = (x, y) => { if (x < 0 || y < 0 || x >= img.width || y >= img.height) return; const o = (y * img.width + x) * 4; img.data[o] = rgb[0]; img.data[o + 1] = rgb[1]; img.data[o + 2] = rgb[2]; img.data[o + 3] = 255; };
  for (let k = 0; k < t; k++) {
    for (let x = x0; x < x1; x++) { put(x, y0 + k); put(x, y1 - 1 - k); }
    for (let y = y0; y < y1; y++) { put(x0 + k, y); put(x1 - 1 - k, y); }
  }
  return img;
}

/** The boxes of the findings on frame k: [{ box (fractions), rgb }]. A seam marks its row on every frame it is on; pumping frames get a frame border. */
export function boxesOn(findings, k) {
  const out = [];
  for (const f of findings) {
    if (f.kind === 'seam') { if (f.frames.includes(k)) out.push({ box: { fx: 0, fy: f.region.fy, fw: 1, fh: f.region.fh }, rgb: colourOf(f) }); continue; }
    if (/pumping|jump/.test(f.kind)) { if ((f.kind.endsWith('jump') ? f.frame === k : f.frames.includes(k))) out.push({ box: { fx: 0, fy: 0, fw: 1, fh: 1 }, rgb: colourOf(f) }); continue; }
    if (f.frame === k && f.region) out.push({ box: { fx: f.region.fx, fy: f.region.fy, fw: f.region.fw, fh: f.region.fh }, rgb: colourOf(f) });
    if (f.kind === 'flip' && f.frames[2] === k && f.regionBack) out.push({ box: { fx: f.regionBack.fx, fy: f.regionBack.fy, fw: f.regionBack.fw, fh: f.regionBack.fh }, rgb: colourOf(f) });
  }
  return out;
}

/** A contact sheet: `thumbs` (same size) in `cols` columns with a `gap` px dark border. Returns { width, height, data, cols, rows, cell }. */
export function contactSheet(thumbs, { cols = 6, gap = 4 } = {}) {
  if (!thumbs.length) throw new Error('no frames');
  const tw = thumbs[0].width, th = thumbs[0].height;
  const rows = Math.ceil(thumbs.length / cols);
  const W = cols * tw + (cols + 1) * gap, H = rows * th + (rows + 1) * gap;
  const data = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) { data[i * 4] = 24; data[i * 4 + 1] = 24; data[i * 4 + 2] = 28; data[i * 4 + 3] = 255; }
  thumbs.forEach((t, i) => {
    const cx = gap + (i % cols) * (tw + gap), cy = gap + Math.floor(i / cols) * (th + gap);
    for (let y = 0; y < Math.min(th, t.height); y++) {
      data.set(t.data.subarray(y * t.width * 4, y * t.width * 4 + Math.min(tw, t.width) * 4), ((cy + y) * W + cx) * 4);
    }
  });
  return { width: W, height: H, data, cols, rows, cell: { w: tw, h: th, gap } };
}

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(buf) { let c = 0xffffffff; for (const x of buf) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(kind, body) {
  const len = Buffer.alloc(4); len.writeUInt32BE(body.length);
  const kb = Buffer.from(kind, 'latin1');
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([kb, body])));
  return Buffer.concat([len, kb, body, crc]);
}
function scanlines({ width, height, data }) {
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) Buffer.from(data.buffer, data.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1);
  return deflateSync(raw);
}

/**
 * The animated strip: an APNG of `frames` (same size, RGBA) shown for `delaysMs` each (one per
 * frame, or one number for all), looping. A viewer without APNG shows the first frame (the IDAT).
 */
export function encodeApng(frames, delaysMs = 200, { loops = 0 } = {}) {
  if (!frames.length) throw new Error('no frames');
  const { width, height } = frames[0];
  for (const f of frames) if (f.width !== width || f.height !== height) throw new Error('frames differ in size');
  const SIG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
  const actl = Buffer.alloc(8); actl.writeUInt32BE(frames.length, 0); actl.writeUInt32BE(loops, 4);
  const parts = [SIG, chunk('IHDR', ihdr), chunk('acTL', actl)];
  let seq = 0;
  frames.forEach((f, i) => {
    const d = Math.max(1, Math.min(65535, Math.round(Array.isArray(delaysMs) ? delaysMs[i] ?? 200 : delaysMs)));
    const fc = Buffer.alloc(26);
    fc.writeUInt32BE(seq++, 0); fc.writeUInt32BE(width, 4); fc.writeUInt32BE(height, 8); fc.writeUInt32BE(0, 12); fc.writeUInt32BE(0, 16);
    fc.writeUInt16BE(d, 20); fc.writeUInt16BE(1000, 22); fc[24] = 0; fc[25] = 0;
    parts.push(chunk('fcTL', fc));
    const z = scanlines(f);
    if (i === 0) parts.push(chunk('IDAT', z));
    else { const sb = Buffer.alloc(4); sb.writeUInt32BE(seq++, 0); parts.push(chunk('fdAT', Buffer.concat([sb, z]))); }
  });
  parts.push(chunk('IEND', Buffer.alloc(0)));
  return Buffer.concat(parts);
}

/** The chunk types of a PNG/APNG, in order (for a check). */
export function pngChunks(buf) {
  const out = [];
  for (let off = 8; off + 8 <= buf.length;) {
    const len = buf.readUInt32BE(off), kind = buf.toString('latin1', off + 4, off + 8);
    out.push({ kind, len, body: buf.subarray(off + 8, off + 8 + len) });
    off += 12 + len;
    if (kind === 'IEND') break;
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// THE SHEETS
// ---------------------------------------------------------------------------------------------

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const CSS = 'body{font:13px/1.4 system-ui,sans-serif;background:#16161a;color:#ddd;margin:16px}a{color:#8cf}h1{font-size:20px}h2{font-size:16px;margin-top:28px;border-top:1px solid #333;padding-top:12px}'
  + 'h3{font-size:14px;margin:14px 0 6px}table{border-collapse:collapse;margin:6px 0}td,th{border:1px solid #333;padding:2px 6px;text-align:left;vertical-align:top}'
  + '.sheet{position:relative;display:inline-block;max-width:100%}.sheet img{max-width:100%;display:block}.lbl{position:absolute;font:10px monospace;color:#fff;background:rgba(0,0,0,.55);padding:0 2px}'
  + '.k-pop{color:#f66}.k-flip{color:#fe0}.k-seam{color:#f0f}.k-mip{color:#0ee}.k-pumping,.k-jump,.k-far-pumping,.k-far-jump{color:#fa0}.dim{color:#888}.strip{max-width:640px;display:block}'
  + '.legend span{margin-right:12px}.bad{color:#f66;font-weight:bold}';
const fmtState = (st) => (st?.length ? st.slice(0, 6).map((d) => `${d.frame !== undefined ? `#${d.frame} ` : ''}${d.what} ${typeof d.from === 'object' ? JSON.stringify(d.from) : d.from} -> ${typeof d.to === 'object' ? JSON.stringify(d.to) : d.to}`).join('; ') : '');
const fmtRegion = (r) => (r ? `${r.x},${r.y} ${r.w}x${r.h}` : '');

/**
 * One renderer's sheet. seg: [{ key, place, hour, what, interior, anchor (file), sequences: [{ kind,
 * frames, sheet, strip, cols, cell, kept: [{ k, file, marked }], findings, counts, stateSummary }] }].
 */
export function drawupSheet({ renderer, engine = '', at = '', segments, settings = null, hud = null, notes = [], query = '' }) {
  const total = {};
  for (const s of segments) for (const q of s.sequences) for (const f of q.findings) total[f.kind] = (total[f.kind] ?? 0) + 1;
  const kinds = KIND_ORDER.filter((k) => segments.some((s) => s.sequences.some((q) => q.counts?.[k])));
  const summary = `<table><tr><th>place</th><th>hour</th>${['still', 'turn', 'walk'].map((q) => `<th>${q}</th>`).join('')}</tr>`
    + segments.map((s) => `<tr><td><a href="#${esc(s.key)}">${esc(s.place)}</a></td><td>${esc(s.hour)}</td>${['still', 'turn', 'walk'].map((kind) => {
      const q = s.sequences.find((x) => x.kind === kind);
      if (!q) return '<td class="dim">-</td>';
      if (q.error) return `<td class="bad">${esc(q.error)}</td>`;
      const c = Object.entries(q.counts ?? {}).sort((a, b) => KIND_ORDER.indexOf(a[0]) - KIND_ORDER.indexOf(b[0]));
      return `<td>${c.length ? c.map(([k, v]) => `<span class="k-${k}">${v} ${k}</span>`).join(', ') : '<span class="dim">none</span>'}</td>`;
    }).join('')}</tr>`).join('') + '</table>';
  const legend = '<p class="legend"><span class="k-pop">red box: lighter pop</span><span style="color:#59f">blue box: darker pop</span><span class="k-flip">yellow: flip</span>'
    + '<span class="k-seam">magenta band: seam</span><span class="k-mip">cyan: mip/texture pop</span><span class="k-pumping">orange border: whole-frame jump/pumping</span></p>';
  const body = segments.map((s) => {
    const seqs = s.sequences.map((q) => {
      if (q.error) return `<h3>${esc(q.kind)}</h3><p class="bad">${esc(q.error)}</p>`;
      const labels = Array.from({ length: q.frames }, (_, k) => {
        const x = q.cell.gap + (k % q.cols) * (q.cell.w + q.cell.gap), y = q.cell.gap + Math.floor(k / q.cols) * (q.cell.h + q.cell.gap);
        return `<span class="lbl" style="left:${(100 * x / q.sheetW).toFixed(3)}%;top:${(100 * y / q.sheetH).toFixed(3)}%">#${k}</span>`;
      }).join('');
      const rows = rankFindings(q.findings).slice(0, 60).map((f) => `<tr><td class="k-${f.kind}">${esc(f.kind)}</td><td>#${f.frame}${f.frames?.length > 2 && f.kind === 'flip' ? ` -> #${f.frames[2]}` : ''}</td>`
        + `<td>${esc(f.sign ?? '')}</td><td>${esc(f.magnitude)}${f.excess !== undefined ? ` (ring ${esc(f.ringDelta)})` : ''}${f.back !== undefined ? ` / back ${esc(f.back)}` : ''}${f.reversals ? ` x${f.reversals}` : ''}</td>`
        + `<td>${esc(fmtRegion(f.region))}${f.row !== undefined ? ` row ${f.row} (${f.rowFraction}), on ${Math.round(f.share * 100)}% of frames` : ''}</td><td>${esc(f.residual ?? '')}</td>`
        + `<td>${esc(fmtState(f.state))}</td></tr>`).join('');
      const kept = (q.kept ?? []).map((x) => `<a href="${esc(x.file)}">#${x.k}</a>${x.marked ? ` (<a href="${esc(x.marked)}">marked</a>)` : ''}`).join(' ');
      return `<h3>${esc(q.kind)}: ${q.frames} frames over ${(q.durationMs / 1000).toFixed(1)} s${q.moving === false && q.kind !== 'still' ? ' <span class="bad">(the camera did not move)</span>' : ''}</h3>`
        + `<p class="dim">${esc(q.stateSummary ?? '')}</p>`
        + `<div class="sheet"><img src="${esc(q.sheet)}" alt="contact sheet">${labels}</div>`
        + `<p>animated strip: <a href="${esc(q.strip)}">${esc(q.strip)}</a><img class="strip" src="${esc(q.strip)}" alt="strip"></p>`
        + (rows ? `<table><tr><th>kind</th><th>frame</th><th>way</th><th>magnitude (levels; mip: detail ratio)</th><th>region (full-res px)</th><th>residual</th><th>engine state between the frames</th></tr>${rows}</table>`
          : '<p class="dim">no findings</p>')
        + (kept ? `<p>full-resolution frames: ${kept}</p>` : '');
    }).join('');
    return `<h2 id="${esc(s.key)}">${esc(s.place)} at ${esc(s.hour)}${s.interior ? ' (interior)' : ''}</h2><p>${esc(s.what ?? '')}</p>`
      + (s.anchor ? `<p>anchor still (settled, paired across renderers on index.html): <a href="${esc(s.anchor)}">${esc(s.anchor)}</a></p>` : '')
      + (s.problems?.length ? `<p class="bad">${s.problems.map(esc).join('<br>')}</p>` : '') + seqs;
  }).join('');
  // OT3-1106: the attribution run's page switches (DRAWUP_QUERY) name the sheet: run B (&noshadow=1)
  // must never be read as run A.
  const run = query ? ` ${query}` : '';
  return `<!doctype html><meta charset="utf-8"><title>s1280 draw-up ${esc(renderer)}${esc(run)}</title><style>${CSS}</style>`
    + `<h1>s1280 visual draw-up: ${esc(renderer)}${query ? ` (page switches ${esc(query)})` : ''}</h1><p>OT3-1032. Engine ${esc(engine)}, ${esc(at)}. Findings: ${Object.entries(total).map(([k, v]) => `${v} ${esc(k)}`).join(', ') || 'none'}.</p>`
    + `<p class="dim">Each place and hour: a still control (2 s, the camera not moving: what changes on its own: flicker, NPCs, water), a slow 360 degree turn and a 5 s walk, a frame every ~200 ms. `
    + 'A finding is a change the camera motion does not explain (wasm-build/drawup.mjs). Compare a place\'s turn and walk with its still control: a kind that shows only when the camera moves is the target.</p>'
    + (hud ? `<p class="dim">HUD: ${esc(JSON.stringify(hud))}</p>` : '') + (settings ? `<details><summary>settings.cfg (the sections that shape lighting)</summary><pre>${esc(JSON.stringify(settings, null, 1))}</pre></details>` : '')
    + notes.map((n) => `<p class="dim">${esc(n)}</p>`).join('') + legend + summary + (kinds.length ? '' : '') + body;
}

/** The cross-renderer index (drawup.html): per segment and sequence the counts on each renderer on record. */
// OT3-1071: s1284 (the lamp and shadow walk) writes the same page with its own sequences, title and sheet name.
export function drawupIndex(byRenderer, { kinds = ['still', 'turn', 'walk'], title = 's1280 visual draw-up (OT3-1032)', sheet = 'drawup' } = {}) {
  const rs = Object.keys(byRenderer).filter((r) => byRenderer[r]);
  const keys = [];
  for (const r of rs) for (const s of byRenderer[r].segments ?? []) if (!keys.includes(s.key)) keys.push(s.key);
  const cell = (r, key, kind) => {
    const s = (byRenderer[r].segments ?? []).find((x) => x.key === key);
    const q = s?.sequences?.find((x) => x.kind === kind);
    if (!q) return '<td class="dim">-</td>';
    if (q.error) return '<td class="bad">error</td>';
    const c = Object.entries(q.counts ?? {});
    return `<td>${c.length ? c.map(([k, v]) => `<span class="k-${k}">${v} ${k}</span>`).join(', ') : '<span class="dim">none</span>'}</td>`;
  };
  const head = `<tr><th>place-hour</th>${rs.map((r) => kinds.map((k) => `<th>${esc(r)} ${k}</th>`).join('')).join('')}</tr>`;
  const rows = keys.map((key) => `<tr><td>${esc(key)}</td>${rs.map((r) => kinds.map((k) => cell(r, key, k)).join('')).join('')}</tr>`).join('');
  return `<!doctype html><meta charset="utf-8"><title>${esc(title.split(' (')[0])}</title><style>${CSS}</style><h1>${esc(title)}</h1>`
    + `<p>${rs.map((r) => `<a href="${esc(r)}-${esc(sheet)}.html">${esc(r)} sheet</a> (engine ${esc(byRenderer[r].engine ?? '?')}, ${esc(byRenderer[r].at ?? '')})`).join(' | ')}`
    + ' | <a href="index.html">anchor stills side by side</a> (written when both passes are on record for one engine)</p>'
    + `<table>${head}${rows}</table>`;
}
