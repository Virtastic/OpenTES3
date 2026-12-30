// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-955 / OT3-956 / OT3-957 / OT3-958: the pure half of s990 (the look A/B of the OT3-917
// audit's four graphics calls). Which tickets, which variants of each one's setting, which fixed
// views, and how the boots are shared: kept out of the scenario so server/test can pin the plan
// (and that every variant's URL switch writes the engine key it is meant to) without a browser.
//
// A VARIANT is a quality tier (?tier=) plus the page's existing QA switches (play/index.html, all
// written only when present in the URL): ?complevel= ?compres= ?vlod= (terrain, 4301e40a),
// ?objshadow=1 ?shadowdist= (shadows), ?refldetail= (water), ?fogend= (land fog, 3b02aea0).
// A RUN is one boot of one retail WebGL2 client: one tier, one set of switches and one forced
// weather. Variants of different tickets that boot the same way (high with no switch is the
// baseline of 955, 956 and 957) share one run, and that run takes every view any of them wants.
// A VIEW is a fixed absolute camera pose (x, y, yaw, pitch; z is where the snap lands) at one of
// two spots: the Seyda Neen start, or a hilltop one cell north-east of it, the highest land the
// LAND records give near Seyda Neen (cell -1,-8, WNAM 22): it looks south-west over Seyda Neen and
// the Bitter Coast and east over the Ascadian Isles. The scenario applies it (snapto:, face:),
// READS IT BACK from the pose mirror (position, body yaw/pitch, the camera's mode and yaw/pitch)
// and retries until it matches (poseCheck), in first person with the idle vanity orbit off; then
// waits until the streamed loads and the object paging are idle (settleVerdict) before the shot.

/** Weather indices on the wire (core.weather.records order, the ChangeWeather argument). */
export const WEATHER = { clear: 0, cloudy: 1, foggy: 2, overcast: 3, rain: 4, thunder: 5, ash: 6, blight: 7, snow: 8, blizzard: 9 };

/** The regions a run's weather is forced in (the spawn is Bitter Coast; the hill may be either;
 *  OT3-964's chokeweed field is in the West Gash; OT3-1186's ash vista in the Ashlands). REGIONS[0]
 *  is the spawn's. */
export const REGIONS = ['Bitter Coast Region', 'Ascadian Isles Region', 'West Gash Region', 'Ashlands Region'];

/**
 * Where the views stand: absolute world positions, the same on every boot. snapto: runs with
 * onGround (the engine lifts the point to the LAND height and traces it down onto whatever stands
 * there), so z is only a start height; the z the snap gives is measured on every boot and the
 * boots must agree on it (poseSpread).
 */
export const SPOTS = {
  // The centre of cell -2,-9, where ?start=Seyda Neen puts a new character (all 16 boots of the
  // 17eabffd run stood at -12288,-69632,87 when they joined).
  spawn: { x: -12288, y: -69632, z: 120 },
  hill: { x: -7737, y: -59620, z: 6000 },
  // OT3-964: where the mesh fix list's alpha entries are thickest (the retail CELL refs of the
  // listed meshes, densest within 1200 u). isles: the Ascadian Isles saltrice paddy in cell 1,-7
  // (22 listed refs: saltrice, comberry, corkbulb, emperor parasols, the hillside trees), from its
  // south-west edge. bc: the Bitter Coast swamp pond in cell -7,-6 (25: lilypads and ferns), from
  // the bank. gash: the West Gash chokeweed field in cell -4,3 (flora_chokeweed_01, the costliest
  // mesh of the world list; it grows in the West Gash, not on the Bitter Coast).
  isles: { x: 12950, y: -57450, z: 1200 },
  bc: { x: -52650, y: -43050, z: 1200 },
  gash: { x: -32300, y: 32100, z: 3000 },
  // OT3-1108: Balmora outside Caius Cosades' door (drawup.mjs PLACES balmora-street, s992), the
  // town frame with the most NPCs on the draw-up's route (West Gash Region, in REGIONS).
  balmora: { x: -15263, y: -12790, z: 541 },
  // OT3-1126: under a Bitter Coast tree (flora_bc_tree_01 at -54494,-43853, z 808, cell -7,-6: the
  // nearest copy to the bc spot, from the retail CELL refs), 350 u south-east of its trunk.
  bctree: { x: -54244, y: -44103, z: 1200 },
  // OT3-1131 (part 2, node collapse): Raven Rock, where the collapse cuts the most draws (the
  // colony houses, 20-97 draws a copy with the atlas, 4-7 after; cells -25,19 and -24,19 about
  // 40% fewer). The densest cluster of their retail CELL refs is centred at -193943,159169 (59
  // refs within 1500 u); this stands 1270 u south of it, on the road, looking north up the colony.
  ravenrock: { x: -193943, y: 157900, z: 2500 },
  // OT3-1131 (part 2, geometry repair): the densest cluster of the ash trees whose inverted vertex
  // normals the repair recomputes (flora_ashtree_05/06/07: 39-67 a copy; 12 refs within 1500 u
  // of 123835,134 in cell 15,0, the Molag Amur edge); this stands 1200 u south, looking north.
  ashtrees: { x: 123835, y: -1066, z: 3000 },
  // OT3-1185: in front of Caius Cosades' door (the Morrowind.esm ref hlaalu_loaddoor_ 02 at
  // -15259,-12649, rotation 0: the house wall runs east-west through it), 41 units south of it,
  // about where the player's 29-unit collision box stops a walk into the wall; and 200 units
  // further back (the control: nothing in reach).
  wallfp: { x: -15259, y: -12690, z: 541 },
  wallback: { x: -15259, y: -12890, z: 541 },
  // OT3-1157: Vivec from the north shore (drawup.mjs PLACES vivec-canton, cell 5,-10, s989): the
  // canton walls across the water.
  vivec: { x: 45070, y: -77827, z: 400 },
  // OT3-1199: a glass-armour close-up. Seyda Neen, 300 u east of the spawn on the street (the
  // spawn's ref fargoth is near, for the mwscript: hook); s990 lays the pieces of VIEWS
  // glass-closeup's `place` on the ground in front of the body (PlaceItem) once the pose is read back.
  glassyard: { x: -11988, y: -69632, z: 120 },
  // OT3-1186: the centre of cell -1,7 (Ashlands Region; LAND mean height 5612, on the western slope
  // of Red Mountain north-east of Ald'ruhn), the highest Ashlands cell with the lowlands west of it
  // (-2..-5,7: means 3391, 2731, 1720) to fill with haze and ash.
  ashlands: { x: -4096, y: 61440, z: 7000 },
  // OT3-1306 / OT3-1335: a dive in Seyda Neen's harbour, the open sea of cell -2,-10 south of the
  // spawn (clear coast water, enclosure near 0); the snap lands the body on the sea floor, so the
  // eye is under water. If the floor there is shallower than about 2 m, move the spot south.
  harbourdive: { x: -12288, y: -77824, z: 0 },
  // OT3-1170: the same place, its own spot so the glow boots pose only at their own views.
  glowfp: { x: -15259, y: -12890, z: 541 },
};

// OT3-925: where the sun stands at a game hour, as the engine puts it. WeatherManager::update
// (mwworld/weather.cpp) runs the sun east to west: over the day (Weather_Sunrise_Time 6 to
// Weather_Sunset_Time + Weather_Sunset_Duration, 18 + 2) orbit = 1 - 2 t, the light direction
// (-400 orbit, 75, -100); RenderingManager::setSunDirection (mwrender/renderingmanager.cpp) puts
// the sun disc at minus that, with z = 400 - |x|. The glare's time-of-day fade (the same
// update) is 1 at the day's midpoint (13) and falls linearly to 0 at sunrise and at night start.
// The fallbacks are retail Morrowind.ini's (openmw/files/openmw.cfg, fsroot/openmw.cfg).
export const SUN_TIMES = { sunrise: 6, sunset: 18, sunsetDuration: 2 };
/** The sun disc at GameHour `hour`: { x, y, z } (world: +x east, +y north, +z up), yaw/elevation in degrees. */
export function sunPosition(hour, t = SUN_TIMES) {
  const nightStart = t.sunset + t.sunsetDuration;
  const h = hour < t.sunrise ? hour + 24 : hour;
  const ns = nightStart < t.sunrise ? nightStart + 24 : nightStart;
  const dayLen = ns - t.sunrise;
  const orbit = h >= ns ? 2 * ((h - ns) / (24 - dayLen)) - 1 : 1 - 2 * ((h - t.sunrise) / dayLen);
  const x = 400 * orbit, y = -75, z = 400 - Math.abs(x);
  const deg = 180 / Math.PI;
  return { x, y, z, yaw: Math.atan2(x, y) * deg, elev: Math.atan2(z, Math.hypot(x, y)) * deg };
}
/** WeatherManager's glare time-of-day fade at `hour` (0..1). */
export function sunGlareFade(hour, t = SUN_TIMES) {
  const nightStart = t.sunset + t.sunsetDuration, peak = t.sunrise + (nightStart - t.sunrise) / 2;
  if (hour < t.sunrise || hour > nightStart) return 0;
  return hour < peak ? 1 - (peak - hour) / (peak - t.sunrise) : 1 - (hour - peak) / (nightStart - peak);
}
// The hour OT3-925's boots rest to: a daytime sun low enough (21 deg up, east-south-east) that
// the camera can face it with land along the bottom of the frame, and a glare fade of 0.29
// (Weather_Sun_Glare_Fader_Max 0.5 x that x the cone factor: an orange wash of about 25 levels
// in red over the whole frame). At noon the sun is 75 deg up, nearly overhead.
export const SUN_HOUR = 8;
// OT3-1104: the night hour of the dither A/B (the s992 night stills' 23:00).
export const NIGHT_HOUR = 23;
// OT3-1186 / OT3-1115: dusk in Balmora (the sun low in the west, an hour before it sets at 20) and
// dawn on the Bitter Coast (an hour after sunrise).
export const DUSK_HOUR = 19;
export const DAWN_HOUR = 7;
// The sun sits this far above the frame centre (the glare's cone is 30 deg,
// Weather_Sun_Glare_Fader_Angle_Max; the first person vertical field of view is 60, so 30 each way).
export const SUN_ABOVE_DEG = 7;
const SUN_AT = sunPosition(SUN_HOUR);

// A view is an absolute camera pose: its spot's x/y, and a yaw/pitch in DEGREES in the engine's
// own convention (yaw 0 = north (+y), 90 = east; pitch > 0 looks DOWN -- player.lua's face:
// and self.rotation:getPitch()). Defined once and applied the same way on every boot: the
// 17eabffd run aimed each view relative to wherever the camera was, and the idle vanity orbit
// (camera.lua: 30 s without input in any mode) had turned the "same" street view by up to 180
// degrees between boots. The angles are the 17eabffd targets, as seen from the eye.
export const VIEWS = {
  inland: { spot: 'spawn', yaw: 2.5, pitch: -1.0, what: 'inland to the horizon: distant terrain and the fog edge (s988)' },
  grazing: { spot: 'spawn', yaw: 26.6, pitch: 8.1, what: 'down onto the land 1-2 cells out: the composite-mapped chunks (s988)' },
  coast: { spot: 'spawn', yaw: -80.5, pitch: 0.0, what: 'west along the Bitter Coast, water in front (s988)' },
  bay: { spot: 'spawn', yaw: -161.6, pitch: 4.1, what: 'south down onto the bay: the waterline and what the water reflects' },
  shore: { spot: 'spawn', yaw: 116.6, pitch: 2.1, what: 'east along the shoreline: docks and the shore across the water' },
  ground: { spot: 'spawn', yaw: 36.9, pitch: 20.1, what: 'the ground among the Seyda Neen buildings, where their shadows fall' },
  street: { spot: 'spawn', yaw: 78.7, pitch: 3.7, what: 'east down the street: buildings, NPCs and their shadows at distance' },
  'hill-coast': { spot: 'hill', yaw: -132.9, pitch: 5.5, what: 'from the hill, south-west over Seyda Neen and the Bitter Coast' },
  'hill-isles': { spot: 'hill', yaw: 114.9, pitch: 6.0, what: 'from the hill, east over the Ascadian Isles' },
  // OT3-925: into the sun at SUN_HOUR, the sun SUN_ABOVE_DEG above the centre. `sky`: a frame
  // that is mostly sky by design may be up to 80% one colour (the scene check).
  // OT3-964: the listed flora up close (SPOTS isles, bc, gash), aimed at each cluster's centre.
  'isles-paddy': { spot: 'isles', yaw: 56.3, pitch: 6.0, what: 'the Ascadian Isles saltrice paddy, comberry and corkbulb (OT3-964 alpha entries)' },
  'isles-trees': { spot: 'isles', yaw: 15.0, pitch: -12.0, what: 'up the hillside north of the paddy: flora_tree_01/03/ai_06, emperor parasols' },
  'bc-pond': { spot: 'bc', yaw: 117.9, pitch: 15.0, what: 'a Bitter Coast swamp pond: lilypads (flora_bc_lilypad_01)' },
  'bc-ferns': { spot: 'bc', yaw: 43.0, pitch: 10.0, what: 'the Bitter Coast ferns on the bank (flora_bc_fern_02/03)' },
  // OT3-1126: the same tree (flora_bc_tree_01 at -54494,-43853) from the bc spot (~2000 u, 28 m), and
  // from under its canopy (spot bctree, ~350 u, looking up into the leaves).
  'bc-tree': { spot: 'bc', yaw: -113.5, pitch: -6.0, what: 'a Bitter Coast tree at ~28 m (flora_bc_tree_01, OT3-1126 alpha entries)' },
  'bctree-near': { spot: 'bctree', yaw: -45.0, pitch: -30.0, what: 'up into a Bitter Coast tree\'s leaves from ~5 m (flora_bc_tree_01, OT3-1126)' },
  'gash-chokeweed': { spot: 'gash', yaw: 53.0, pitch: 8.0, what: 'a West Gash chokeweed field (flora_chokeweed_01: 23 draws a copy, 2 alpha-tested)' },
  // OT3-1131: the Raven Rock colony houses, whose shapes sit under separate textured nodes.
  'rr-colony': { spot: 'ravenrock', yaw: 0.0, pitch: 3.0, what: 'north up the Raven Rock colony: ex_colony_* houses (OT3-1131 node collapse)' },
  'ash-trees': { spot: 'ashtrees', yaw: 0.0, pitch: 4.0, what: 'north over an Ashlands ash-tree stand: flora_ashtree_05/06/07 (OT3-1131 normal repair)' },
  'hill-sun': { spot: 'hill', yaw: Math.round(SUN_AT.yaw * 10) / 10, pitch: Math.round(-(SUN_AT.elev - SUN_ABOVE_DEG) * 10) / 10, sky: true,
    what: `from the hill into the morning sun (hour ${SUN_HOUR}): the sun flash and the full-screen glare` },
  // OT3-1108: down Balmora's street, the NPCs of a town frame (drawup.mjs balmora-street's pose).
  'balmora-street': { spot: 'balmora', yaw: -116.57, pitch: 2.56, what: "Balmora down the street from Caius Cosades' door: a town frame's NPCs (OT3-1108)" },
  // OT3-1185: first person facing the wall (north, at Caius Cosades' door) with something in the
  // hands (`hold`: s990 equips the item in the right hand, equip:<id>:16, and takes the stance
  // before posing; a view without `hold` is posed with nothing drawn). The claymore reaches 87
  // units from the grip, the longsword 60: both past the wall 41 units ahead.
  'fp-wall-claymore': { spot: 'wallfp', yaw: 0, pitch: 5, hold: { item: 'iron claymore', stance: 'weapon' }, what: 'first person at a house wall, an iron claymore drawn: the blade reaches past the wall (OT3-1185)' },
  'fp-wall-longsword': { spot: 'wallfp', yaw: 0, pitch: 5, hold: { item: 'iron longsword', stance: 'weapon' }, what: 'first person at a house wall, an iron longsword drawn (OT3-1185)' },
  'fp-wall-hands': { spot: 'wallfp', yaw: 0, pitch: 5, hold: { stance: 'spell' }, what: 'first person at a house wall, bare hands raised to cast (OT3-1185)' },
  'fp-back-claymore': { spot: 'wallback', yaw: 0, pitch: 5, hold: { item: 'iron claymore', stance: 'weapon' }, what: 'the claymore pose 200 units back from the wall: the control, alike before and after (OT3-1185)' },
  // OT3-2612: one weapon of each other class at the same place, and an enchanted one: a round haft, a head with real
  // edges, a wrapped grip, a blade.
  'fp-back-longsword': { spot: 'wallback', yaw: 0, pitch: 5, hold: { item: 'iron longsword', stance: 'weapon' }, what: 'first person, an iron longsword drawn: the grip and the guard (OT3-2612)' },
  'fp-back-mace': { spot: 'wallback', yaw: 0, pitch: 5, hold: { item: 'iron mace', stance: 'weapon' }, what: 'first person, an iron mace drawn: the round haft, the flanges stay sharp (OT3-2612)' },
  'fp-back-axe': { spot: 'wallback', yaw: 0, pitch: 5, hold: { item: 'iron battle axe', stance: 'weapon' }, what: 'first person, an iron battle axe drawn: the haft round, the blade flat (OT3-2612)' },
  'fp-back-spear': { spot: 'wallback', yaw: 0, pitch: 5, hold: { item: 'iron spear', stance: 'weapon' }, what: 'first person, an iron spear drawn: the shaft against the wall (OT3-2612)' },
  'fp-back-staff': { spot: 'wallback', yaw: 0, pitch: 5, hold: { item: 'steel staff', stance: 'weapon' }, what: 'first person, a steel staff drawn: the shaft and its head (OT3-2612)' },
  'fp-back-dagger': { spot: 'wallback', yaw: 0, pitch: 5, hold: { item: 'iron dagger', stance: 'weapon' }, what: 'first person, an iron dagger drawn, the closest to the eye (OT3-2612)' },
  'fp-back-flamesword': { spot: 'wallback', yaw: 0, pitch: 5, hold: { item: 'iron flamesword', stance: 'weapon' }, what: 'first person, an Iron Flamesword drawn: the glow lies on the finer mesh without a gap (OT3-2612)' },
  // OT3-1199: glass armour up close at noon (the class glass-armour, the NIF sphere map x2.5 of
  // OT3-1313), laid on the street 90-110 u ahead and looked down onto. `place`: [record, ahead (u),
  // side (u, + = right), z rotation (deg)] relative to the read-back pose.
  'glass-closeup': { spot: 'glassyard', yaw: 90.0, pitch: 38.0, place: [['glass_cuirass', 95, 0, 0], ['glass_helm', 110, -40, 30], ['glass_boots', 90, 45, 60]],
    what: 'glass armour on the Seyda Neen street at noon, looked down onto from 1 m (OT3-1199/1313)' },
  // OT3-1157: the generated normal maps' surfaces. Vivec's canton walls (drawup.mjs vivec-canton's
  // pose); its lamp-lit interiors are s1280's (DRAWUP_PLACES=balmora-mages,arkngthand).
  'vivec-walls': { spot: 'vivec', yaw: -95.0, pitch: 3.0, what: 'Vivec from the north shore: the canton walls across the water (OT3-1157)' },
  // OT3-1186: from the Red Mountain slope west over the Ashlands lowlands toward Ald'ruhn.
  'ash-vista': { spot: 'ashlands', yaw: -100.0, pitch: 4.0, what: "from Red Mountain's western slope over the Ashlands lowlands (OT3-1186 haze and ash depth)" },
  // OT3-1306 / OT3-1335: under water in the harbour, down at the floor ahead and up at the surface
  // (Snell's window and the ring beyond it).
  'dive-floor': { spot: 'harbourdive', yaw: 180.0, pitch: 25.0, what: "diving in Seyda Neen's harbour: the floor ahead and the underwater fog" },
  'dive-up': { spot: 'harbourdive', yaw: 180.0, pitch: -35.0, what: "diving in Seyda Neen's harbour: the surface from below (Snell's window)" },
  // OT3-1170: the same street at night, an enchanted blade drawn: Fireblade (w_shortsword00, the NIF's
  // own enviro 01 shine plus the fire glow, which used to replace the shine and turn white) and the
  // Iron Flamesword (a plain mesh: the glow alone, lit like a reflection before).
  'fp-glow-fireblade': { spot: 'glowfp', yaw: 0, pitch: 5, hold: { item: 'fireblade', stance: 'weapon' }, what: 'first person at night, Fireblade drawn: the fire glow and the steel shine (OT3-1170)' },
  'fp-glow-flamesword': { spot: 'glowfp', yaw: 0, pitch: 5, hold: { item: 'iron flamesword', stance: 'weapon' }, what: 'first person at night, an Iron Flamesword drawn: the enchantment glow in the dark (OT3-1170)' },
};
const VIEW_ORDER = Object.keys(VIEWS);

/**
 * The tickets. variants[0] is the baseline (the default page on that tier; OT3-925: the page with
 * its switch off, since the default is the thing to prove) unless
 * `baseline` names another; every other variant is diffed against it per view. `still`: views
 * shot twice 1 s apart while standing still (the shadow swim, OT3-956). `hour`: the GameHour the
 * ticket's boots rest to instead of the scenario's MEASURE_LOOK_HOUR (OT3-925's sun). A
 * variant's `asserts` are checks s990 FAILS on, beyond the plan's own: 'glare' (against its
 * baseline at every view, the warm full-screen wash the sun glare adds, glareVerdict) and
 * 'shaders' (no shader compile/link failure and no post-processing technique error in the boot's
 * console, shaderErrors).
 */
export const TICKETS = [
  {
    id: 'OT3-955', what: 'composite map level / resolution and vertex lod mod: the land about one cell out',
    weather: 'clear', views: ['grazing', 'hill-coast', 'hill-isles'],
    variants: [
      { name: 'high-base', tier: 'high', params: {} },
      { name: 'high-complevel1', tier: 'high', params: { complevel: 1 } },
      { name: 'high-compres1024', tier: 'high', params: { compres: 1024 } },
      { name: 'high-vlod0', tier: 'high', params: { vlod: 0 } },
      { name: 'high-all', tier: 'high', params: { complevel: 1, compres: 1024, vlod: 0 } },
    ],
  },
  {
    id: 'OT3-956', what: 'object shadows (buildings, trees) and the shadow distance per tier',
    weather: 'clear', views: ['ground', 'street'], still: ['ground'],
    variants: [
      { name: 'high-base', tier: 'high', params: {} },
      { name: 'high-objshadow', tier: 'high', params: { objshadow: 1 } },
      { name: 'mid-objshadow', tier: 'mid', params: { objshadow: 1 }, against: 'mid-base' },
      { name: 'mid-base', tier: 'mid', params: {}, baseline: true },
      { name: 'low-base', tier: 'low', params: {}, baseline: true },
      { name: 'low-shadowdist768', tier: 'low', params: { shadowdist: 768 }, against: 'low-base' },
    ],
  },
  {
    id: 'OT3-957', what: 'water reflection detail: sky only (0) against statics+terrain (2) and world (3)',
    weather: 'clear', views: ['coast', 'bay', 'shore'],
    variants: [
      { name: 'high-base', tier: 'high', params: {} },
      { name: 'high-refl2', tier: 'high', params: { refldetail: 2 } },
      { name: 'high-refl3', tier: 'high', params: { refldetail: 3 } },
      { name: 'mid-base', tier: 'mid', params: {}, baseline: true },
      { name: 'mid-refl2', tier: 'mid', params: { refldetail: 2 }, against: 'mid-base' },
    ],
  },
  {
    id: 'OT3-958', what: 'the land fog reference in a thick weather (Foggy, the Bitter Coast at Seyda Neen)',
    weather: 'foggy', views: ['inland', 'coast', 'grazing'],
    variants: [
      // OT3-958 decided 24576 (the page default since then); 16384 was the default before.
      { name: 'mid-fog24576', tier: 'mid', params: {} },
      { name: 'mid-fog16384', tier: 'mid', params: { fogend: 16384 } },
      { name: 'mid-fog40960', tier: 'mid', params: { fogend: 40960 } },
    ],
  },
  {
    // b14215c9: [Video] web sun glare draws the sun flash and the glare on WebGL2 through boolean
    // occlusion queries on a 4x4 grid of the sun quad. On by default since the maintainer's call of
    // 2026-11-30, so the default page is the variant that must draw the glare and ?sunglare=0 (off,
    // the old WebGL2 look) is its baseline; the frame cost of both is reported as for every switch.
    id: 'OT3-925', what: 'the sun flash and the full-screen sun glare on WebGL2 (the default; ?sunglare=0 is the old look without them)',
    weather: 'clear', hour: SUN_HOUR, views: ['hill-sun'],
    variants: [
      { name: 'high-nosunglare', tier: 'high', params: { sunglare: 0 } },
      { name: 'high-base', tier: 'high', params: {}, asserts: ['glare'] },
    ],
  },
  {
    // 53e84629: bloomlinear.omwfx's `sample` locals (a GLSL ES 3.00 reserved word) became
    // `texel`. The proof is a boot with the technique in the chain whose console has no shader
    // compile or link failure; the picture against the default chain shows it ran.
    id: 'OT3-918', what: 'the bloomlinear post-processing technique compiles and runs on WebGL2 (?ppchain=bloomlinear,adjustments)',
    weather: 'clear', views: ['inland', 'coast'],
    variants: [
      { name: 'high-base', tier: 'high', params: {} },
      { name: 'high-bloomlinear', tier: 'high', params: { ppchain: 'bloomlinear,adjustments' }, asserts: ['shaders'] },
    ],
  },
  {
    // OT3-964 (maintainer, 2026-11-30: "do it, with a before/after check"): the mesh fix list's
    // alpha entries (40 meshes: flora, tapestries, tents, shacks, the ship) turn sorted blending on
    // binary alpha into an alpha test, so the leaf cards merge. Before = ?meshalpha=0 (every alpha
    // entry off at load), after = the default page. Both boots count GL calls (?glcount=1, its own
    // boots: the counting wrapper perturbs the frame time), and s990 records the draw calls per
    // frame at each shot (glDraws) beside the pictures; the diff is the draw-call drop the fix buys.
    id: 'OT3-964', what: 'mesh fix list alpha entries: flora leaves alpha-tested instead of sorted-blended (before ?meshalpha=0 / after)',
    weather: 'clear', views: ['hill-isles', 'isles-paddy', 'isles-trees', 'bc-pond', 'bc-ferns', 'gash-chokeweed'],
    variants: [
      { name: 'high-meshalpha0', tier: 'high', params: { meshalpha: 0, glcount: 1 } },
      { name: 'high-meshalpha1', tier: 'high', params: { glcount: 1 } },
    ],
  },
  {
    // OT3-1108 (the count that decides OT3-1114): the actors' share of a frame's draws. The same
    // views with every actor and the player hidden in the main view (?noactors=1, the TEST_HOOKS
    // export omw_debug_hide_actors); the GL draws/frame difference is the actors' main-view share,
    // and the noshadow variant against the noactors one takes the shadow maps out as well. Every
    // shot also records the engine's own count (window.__omwActorDraws: main and shadow draws per
    // frame of the actors' subgraphs, actorDraws in look-ab's index). Decision (the note): >= 25% of
    // glDraws at balmora-street -> OT3-1114 (one draw per NPC body); under 10% -> drop it.
    id: 'OT3-1108', what: "the actors' draws: the same views with the actors hidden (?noactors=1), with and without shadows",
    weather: 'clear', views: ['ground', 'street', 'balmora-street'],
    variants: [
      { name: 'high-glcount', tier: 'high', params: { glcount: 1 } },
      { name: 'high-noactors', tier: 'high', params: { glcount: 1, noactors: 1 } },
      { name: 'high-noactors-noshadow', tier: 'high', params: { glcount: 1, noactors: 1, noshadow: 1 } },
    ],
  },
  {
    // OT3-1104: night posterization. The scene is written to 8 bits and the gamma pass (1.2) lifts
    // the dark end, so the screen's dark levels are only the images of whole scene levels (88b3e8a1's
    // s992 night stills: no pixel at green 1, 2, 5, 7, 9, 12, 15, 18, 22) and night gradients band.
    // The dither ([Shaders] web scene dither, on by default) adds half an 8-bit step of noise to the
    // scene write and to the gamma pass's output. Before = ?dither=0, after = the default page, at
    // 23:00 Clear. The 'levels' assert fails the default page on any empty green level from 3 to 30
    // in a night shot (image-diff.mjs levelGaps); the baseline's gaps are recorded beside it.
    id: 'OT3-1104', what: 'night posterization: the dithered scene write against ?dither=0, at 23:00',
    weather: 'clear', hour: NIGHT_HOUR, views: ['ground', 'street', 'hill-coast'],
    variants: [
      { name: 'high-nodither', tier: 'high', params: { dither: 0 } },
      { name: 'high-base', tier: 'high', params: {}, asserts: ['levels'] },
    ],
  },
  {
    // OT3-1126: the Bitter Coast trees (flora_bc_tree_01/02: 58 sorted blended leaf and moss cards each,
    // texture alpha 26% soft, 60 draws a copy) get alpha-test entries at threshold 160 in the mesh fix
    // list, so the cards merge. Before = ?meshalpha=0 (every alpha entry off: for these views the
    // bc trees are the ones that change), after = the default page; both count GL calls (glDrawsDelta
    // must be negative) and the look is judged at range (bc-tree, ~28 m) and near (bctree-near, ~5 m
    // under the canopy): no holes, no dark halos at the cut edges. Shares its boots with OT3-964.
    id: 'OT3-1126', what: 'Bitter Coast trees: soft-alpha leaves alpha-tested at threshold 160 (before ?meshalpha=0 / after)',
    weather: 'clear', views: ['bc-tree', 'bctree-near'],
    variants: [
      { name: 'high-meshalpha0', tier: 'high', params: { meshalpha: 0, glcount: 1 } },
      { name: 'high-meshalpha1', tier: 'high', params: { glcount: 1 } },
    ],
  },
  {
    // OT3-1175 (O1): the sun's light split by the weather's Glare_View into a shadowed beam and unshadowed
    // sky light (lib/light/skylight.glsl, [Shaders] weather light), against ?wxlight=0 (the old look: every
    // weather's sun shadows as deep as Clear's; it also keeps OT3-1187's shadow pass in sunless weather).
    // At noon in Overcast (Glare_View 0: no shadow-map edges, a wall facing away from the sun near one
    // facing it, open ground within 15% of the old) and in Clear (d = 1: the pixels must not change).
    // Each variant names its own weather (the ticket asks about both); the Clear default page is the
    // noon base boot the other tickets share. Which look is better is the maintainer's call.
    id: 'OT3-1175', what: 'sunless sky light: no hard sun shadows in Overcast (?wxlight=0 against the default), Clear unchanged',
    weather: 'overcast', views: ['ground', 'street', 'hill-isles'],
    variants: [
      { name: 'high-overcast-wxlight0', tier: 'high', params: { wxlight: 0 }, weather: 'overcast' },
      { name: 'high-overcast', tier: 'high', params: {}, weather: 'overcast' },
      { name: 'high-clear-wxlight0', tier: 'high', params: { wxlight: 0 }, weather: 'clear' },
      { name: 'high-clear', tier: 'high', params: {}, weather: 'clear', against: 'high-clear-wxlight0' },
    ],
  },
  {
    // OT3-1110: the scene rendered to RGBA16F ([Post Processing] web float scene, OFF by default)
    // with the adjustments pass's highlight shoulder (white point 2.0: luminance 0.6..2 rolled into
    // 0.6..1; below 0.6 unchanged) against the default 8-bit scene, at noon in the sun. The variant
    // must boot without a shader or technique error ('shaders'); the boot's "[pp] scene target"
    // line says whether the float target was really used (WebGL2 with EXT_color_buffer_float).
    // Which picture is better is the maintainer's call.
    id: 'OT3-1110', what: 'HDR scene: RGBA16F target and the highlight shoulder (?floatscene=1) against the 8-bit scene',
    weather: 'clear', views: ['inland', 'street', 'hill-coast'],
    variants: [
      { name: 'high-base', tier: 'high', params: {} },
      { name: 'high-floatscene', tier: 'high', params: { floatscene: 1 }, asserts: ['shaders'] },
      // Steps 2 and 3: the filmic curve with the light's exposure, and eye adaptation (eyeadapt.omwfx).
      { name: 'high-hdr', tier: 'high', params: { floatscene: 1, filmic: 1, adapt: 1 }, asserts: ['shaders'] },
    ],
  },
  {
    // OT3-1110 at dusk (19:00, the sun low and orange, the lamps lit): the filmic curve must keep the
    // sunset palette (E4: identity up to 0.88 display) and adaptation must not lift the dusk.
    id: 'OT3-1110-dusk', what: 'HDR scene at dusk (19:00): ?floatscene=1&filmic=1&adapt=1 against the 8-bit scene',
    weather: 'clear', hour: DUSK_HOUR, views: ['inland', 'street', 'hill-coast'],
    variants: [
      { name: 'high-base', tier: 'high', params: {} },
      { name: 'high-hdr', tier: 'high', params: { floatscene: 1, filmic: 1, adapt: 1 }, asserts: ['shaders'] },
    ],
  },
  {
    // OT3-1110 at night (23:00, OT3-1104's hour, so the base boot is shared): the night must stay
    // dark (adaptation brightens at most 'web adaptation brighten', 0.5 stop) and the float scene
    // keeps the dark levels without the dither ('levels' on the hdr boot: no empty green level 3-30).
    id: 'OT3-1110-night', what: 'HDR scene at night (23:00): ?floatscene=1&filmic=1&adapt=1 against the 8-bit scene',
    weather: 'clear', hour: NIGHT_HOUR, views: ['ground', 'street', 'hill-coast'],
    variants: [
      { name: 'high-base', tier: 'high', params: {} },
      { name: 'high-hdr', tier: 'high', params: { floatscene: 1, filmic: 1, adapt: 1 }, asserts: ['shaders', 'levels'] },
    ],
  },
  {
    // OT3-1131 (our rebuild of the Morrowind Optimization Patch, docs/mop-rebuild.md): the flora pass
    // now covers every placed world mesh on binary blending (OT3-964's 40 plus 135: the Bitter Coast
    // ferns, lichens, bittergreen, kanet, tree_wg_06, tapestries, banners, awnings). Before =
    // ?meshalpha=0 (no alpha entry), after = the default page, both counting GL calls (?glcount=1).
    // The after boot also FAILS on any NIF load error or mesh-fix mismatch in its console ('nif':
    // the fix list's entries are keyed by retail hash, so a warning means an entry did not apply).
    // Run as s1350 (MEASURE_LOOK_TICKETS=1131 by default there).
    // Part 2 (node collapse, [Models] mesh merge nodes): a third boot with ?meshmerge=0 (every
    // static node of shapes kept, as before), diffed against the default page: its glDrawsDelta is
    // what the collapse saves (> 0: the page without it draws more), at the flora views (the
    // Ascadian trees, marshmerrow) and at rr-colony (Raven Rock, the largest saving).
    id: 'OT3-1131', what: 'our MOP rebuild: the alpha test on every placed world mesh on binary blending (before ?meshalpha=0 / after), no NIF errors; the node collapse (?meshmerge=0 against the default)',
    weather: 'clear', views: ['hill-isles', 'isles-trees', 'bc-ferns', 'bc-pond', 'gash-chokeweed', 'rr-colony', 'ash-trees'],
    variants: [
      { name: 'high-meshalpha0', tier: 'high', params: { meshalpha: 0, glcount: 1 } },
      { name: 'high-meshalpha1', tier: 'high', params: { glcount: 1 }, asserts: ['nif'] },
      { name: 'high-meshmerge0', tier: 'high', params: { meshmerge: 0, glcount: 1 }, against: 'high-meshalpha1' },
      // Part 2 step 2: the geometry repair off (?meshrepair=0) against the default page: draws the
      // same, the picture differs where an inverted normal shaded a corner black (the ash trees).
      { name: 'high-meshrepair0', tier: 'high', params: { meshrepair: 0, glcount: 1 }, against: 'high-meshalpha1' },
      // Part 2 step 3: foliage normals ON (?meshfoliage=1; off by default) against the default
      // page: the same draws, the trees' leaf clumps shade as rounded canopies. The look is for the
      // maintainer to judge before the default changes.
      { name: 'high-meshfoliage1', tier: 'high', params: { meshfoliage: 1, glcount: 1 }, against: 'high-meshalpha1' },
      // OT3-1123: smooth normals ON (?meshsmooth=1; off by default): the same draws, and hardly a change
      // to see (1.8% of the placed objects, at rr-colony the doors): a check that nothing else moved.
      { name: 'high-meshsmooth1', tier: 'high', params: { meshsmooth: 1, glcount: 1 }, against: 'high-meshalpha1' },
    ],
  },
  {
    // OT3-1185 (FP1): the first-person arms and weapon in the front 1% of the depth range
    // (objects.vert viewmodelDepth), so the wall the player stands against no longer cuts the
    // blade. Before = ?vmdepth=0 (the world's depth, the old look), after = ?vmdepth=1 (the default
    // written explicitly: a boot of its own, so the shared high baseline keeps its views). Pass for
    // the person: the blade whole at the wall, the control 200 units back alike (ssim >= 0.98), no
    // z-fighting within the arms.
    id: 'OT3-1185', what: 'first-person arms and weapon drawn in front of the world (before ?vmdepth=0 / after ?vmdepth=1)',
    weather: 'clear', views: ['fp-wall-claymore', 'fp-wall-longsword', 'fp-wall-hands', 'fp-back-claymore'],
    variants: [
      { name: 'high-vmdepth0', tier: 'high', params: { vmdepth: 0 } },
      { name: 'high-vmdepth1', tier: 'high', params: { vmdepth: 1 } },
    ],
  },
  {
    // OT3-2612: the weapon in one's own hands with real edges and round hafts, off by default. Before =
    // ?weaponclose=0, after = ?weaponclose=1, both written out: boots of their own. For the person: the
    // silhouette of haft and grip round, no faceted grip, no blade that lost its bevel, no stain in the
    // shading, no gap at a collar. A friend's weapon stays the file's mesh (not in these pictures).
    id: 'OT3-2612', what: "the weapon in one's own hands with a finer shape (before ?weaponclose=0 / after ?weaponclose=1)",
    weather: 'clear', views: ['fp-back-claymore', 'fp-back-longsword', 'fp-back-mace', 'fp-back-axe', 'fp-back-spear', 'fp-back-staff', 'fp-back-dagger', 'fp-back-flamesword'],
    variants: [
      { name: 'high-weaponclose0', tier: 'high', params: { weaponclose: 0 } },
      { name: 'high-weaponclose1', tier: 'high', params: { weaponclose: 1 } },
    ],
  },
  {
    // OT3-1192 (O3) / OT3-1133: screen-space ambient occlusion (shaders/ssao.omwfx), off by default
    // until this look check. Under a hidden sun (O1: no shadow-map term) the contact shade comes from
    // occlusion of the sky light, so the pass is judged under Overcast: the street and ground (wall
    // bases, the shade the shadow map used to give), the Ascadian Isles from the hill (trees and
    // fields at distance: the fade) and Balmora's street (many walls). Before = the default page,
    // after = ?ssao=1 (the chain 'ssao,adjustments'); the after boot FAILS on a shader or technique
    // error. Interiors (the corners the pass helps most) are s1280's: DRAWUP_PLACES=balmora-mages,
    // arkngthand,vivec-waistworks DRAWUP_QUERY=&ssao=1 against the same without it (s990 poses
    // exterior spots only).
    // On by default on mid and high since the maintainer's call 2026-12-09: the pair is ?ssao=0 (the
    // high chain without it) against ?ssao=1 (the default high chain).
    id: 'OT3-1192', what: 'screen-space ambient occlusion under Overcast: ?ssao=0 against ?ssao=1 (ssao,godrays,adjustments, the high default), no shader or technique error',
    weather: 'overcast', views: ['ground', 'street', 'hill-isles', 'balmora-street'],
    variants: [
      { name: 'high-ssao0', tier: 'high', params: { ssao: 0 } },
      { name: 'high-ssao', tier: 'high', params: { ssao: 1 }, asserts: ['shaders'] },
    ],
  },
  {
    // OT3-1157: normal maps (and on high a gloss map) generated in the browser from the player's own
    // diffuse textures ([Shaders] web generated normal maps, OFF by default until this look call).
    // Base = the default page; on = ?gennormals=2 (high: full size up to 256 px, plus gloss) and
    // ?gennormals=1 (mid's level: half size). Maps are made in idle time and used on the NEXT load
    // of a cell, so the 'on' boots must stand a while first: s990's spot minimum and the walk from
    // the spawn give the queue its time; the boot's window.__omwGenMaps says how many were made.
    // Views: Balmora's stone street and Vivec's walls (noon, the scenario's hour). s990 poses
    // exterior spots only on this line, so the lamp-lit interiors (the Mages Guild's plaster and
    // wood, Arkngthand's Dwemer metal) are s1280's: DRAWUP_PLACES=balmora-mages,arkngthand
    // DRAWUP_QUERY=&gennormals=2 against the same without it. The 'on' variants
    // fail on a shader error. Which picture is better (subtle relief, no plastic shine) is the
    // maintainer's call.
    id: 'OT3-1157', what: 'generated normal and gloss maps (?gennormals=1|2) against the default page: stone and wood at noon',
    weather: 'clear', views: ['balmora-street', 'vivec-walls'],
    variants: [
      { name: 'high-base', tier: 'high', params: {} },
      { name: 'high-gennormals2', tier: 'high', params: { gennormals: 2 }, asserts: ['shaders'] },
      { name: 'high-gennormals1', tier: 'high', params: { gennormals: 1 }, asserts: ['shaders'] },
    ],
  },
  {
    // OT3-1199 and siblings (OT3-1227, 1243, 1261, 1290, 1299, 1313): PBR-lite materials, the
    // performance record the per-tier budget asks for (opentes3-work/perf-budget.md: frame p50/p95
    // per view, off against on, same bake). Base = the default page, which has them on for high (everything
    // incl. the ambient specular of OT3-1208) and mid (the cheap subset) since 2026-12-10; off = ?pbr=0 (until
    // January this pair was ?pbr=1 against the default: a page against itself), and high without the
    // hemisphere (?pbrambient=0) for its own cost.
    // Views at noon, clear: Balmora's street and glass armour up close (a Dwemer ruin, Arkngthand:
    // half metal, grit floor, is s1280's: DRAWUP_PLACES=arkngthand DRAWUP_QUERY=&pbr=1, since s990
    // poses exterior spots only on this line). The 'on' boots fail on a shader error; the look is the maintainer's call.
    id: 'OT3-1199', what: 'PBR-lite materials (the default page) against ?pbr=0: frame time and the look at noon',
    weather: 'clear', views: ['balmora-street', 'glass-closeup'],
    variants: [
      { name: 'high-base', tier: 'high', params: {} },
      { name: 'high-pbr0', tier: 'high', params: { pbr: 0 }, asserts: ['shaders'] },
      { name: 'high-pbr1-noambient', tier: 'high', params: { pbr: 1, pbrambient: 0 }, asserts: ['shaders'] },
      { name: 'mid-base', tier: 'mid', params: {} },
      { name: 'mid-pbr0', tier: 'mid', params: { pbr: 0 }, asserts: ['shaders'] },
    ],
  },
  {
    // OT3-1216: wetness. Balmora's street in rain, against PBR-lite on and wetness off (?wet=0), and
    // the default page in rain for the total cost. The rain is forced in the spawn's region and the
    // West Gash (REGIONS); s990's weather wait (MEASURE_LOOK_WEATHER_S, 90 s) is past the 30 s soak.
    id: 'OT3-1216', what: 'wet surfaces in rain (?pbr=1, ?wet=0|1) against the default page: frame time and the look',
    weather: 'rain', views: ['balmora-street'],
    variants: [
      { name: 'high-base', tier: 'high', params: {} },
      { name: 'high-pbr1-wet1', tier: 'high', params: { pbr: 1, wet: 1 }, asserts: ['shaders'] },
      { name: 'high-pbr1-wet0', tier: 'high', params: { pbr: 1, wet: 0 }, asserts: ['shaders'] },
      { name: 'mid-base', tier: 'mid', params: {} },
      { name: 'mid-pbr1-wet1', tier: 'mid', params: { pbr: 1, wet: 1 }, asserts: ['shaders'] },
    ],
  },
  // OT3-1186 / OT3-1115 (the volumetric look: the height-aware aerial haze in fog.glsl and the
  // half-resolution god rays, maintainer 2026-12-01: "they have to pass the performance tests, don't
  // bog people down"). Each pair is ALL the new features off (?volfog=0&godrays=0) against them on
  // (?volfog=1&godrays=1: off by default since the OT3-1065 integration), so the frame p50/p95 difference per view is the cost the budget (perf-budget: high +2.0 ms
  // p50 / +3.0 p95, mid +1.0 / +1.5, low +0) is judged on. Every 'on' boot FAILS on a shader or
  // technique error. The Mages Guild window (an interior: s990 poses exterior spots only) is s1280's:
  // DRAWUP_PLACES=balmora-mages with DRAWUP_QUERY=&volfog=0&godrays=0 against the same without it.
  {
    id: 'OT3-1186', what: 'aerial haze + god rays in an Ashlands ash storm, high and mid: all off (?volfog=0&godrays=0) against ?volfog=1&godrays=1 (off by default)',
    weather: 'ash', views: ['ash-vista'],
    variants: [
      { name: 'high-off', tier: 'high', params: { volfog: 0, godrays: 0 } },
      { name: 'high-on', tier: 'high', params: { volfog: 1, godrays: 1 }, asserts: ['shaders'] },
      { name: 'mid-off', tier: 'mid', params: { volfog: 0 }, baseline: true },
      { name: 'mid-on', tier: 'mid', params: { volfog: 1 }, against: 'mid-off', asserts: ['shaders'] },
    ],
  },
  {
    id: 'OT3-1186-dusk', what: 'aerial haze + god rays in Balmora at dusk (19:00, Clear): all off against ?volfog=1&godrays=1 (off by default)',
    weather: 'clear', hour: DUSK_HOUR, views: ['balmora-street'],
    variants: [
      { name: 'high-off', tier: 'high', params: { volfog: 0, godrays: 0 } },
      { name: 'high-on', tier: 'high', params: { volfog: 1, godrays: 1 }, asserts: ['shaders'] },
    ],
  },
  {
    id: 'OT3-1186-dawn', what: 'aerial haze + god rays over the Bitter Coast at dawn (07:00, Foggy: the swamp mist): all off against ?volfog=1&godrays=1 (off by default)',
    weather: 'foggy', hour: DAWN_HOUR, views: ['coast', 'hill-coast'],
    variants: [
      { name: 'high-off', tier: 'high', params: { volfog: 0, godrays: 0 } },
      { name: 'high-on', tier: 'high', params: { volfog: 1, godrays: 1 }, asserts: ['shaders'] },
    ],
  },
  {
    // OT3-2489: the haze on low, where it is off: today the land ends in a flat wall of fog at 8192 units.
    id: 'OT3-2489', what: 'the low tier with aerial haze (noon, Clear): the page as it ships against ?volfog=1 (off by default)',
    weather: 'clear', views: ['coast', 'hill-coast', 'balmora-street'],
    variants: [
      { name: 'low-base', tier: 'low', params: {}, baseline: true },
      { name: 'low-haze', tier: 'low', params: { volfog: 1 }, asserts: ['shaders'] },
    ],
  },
  {
    // Into the morning sun from the hill (OT3-925's pose and boot: its default page is this one's).
    // Rays through a canopy are s1280's (DRAWUP_PLACES with a Bitter Coast or Ascadian tree line).
    id: 'OT3-1115', what: 'god rays alone: into the morning sun from the hill (08:00, Clear), ?godrays=0 against ?godrays=1 (off by default)',
    weather: 'clear', hour: SUN_HOUR, views: ['hill-sun'],
    variants: [
      { name: 'high-godrays0', tier: 'high', params: { godrays: 0 } },
      { name: 'high-godrays1', tier: 'high', params: { godrays: 1 }, asserts: ['shaders'] },
    ],
  },
  {
    // OT3-1306 / OT3-1315 / OT3-1147 / OT3-1356 (with OT3-1335's colour): the realistic water at noon.
    // The perf budget (opentes3-work/perf-budget.md) judges all new features together: per tier the
    // (OT3-1065 integration: off by default, so the 'on' boots name every switch) water on against every water switch off (?caustics=0&uwcolor=0&foam=0; low: ?uwcolor=0, its
    // only default), frame p50/p95 per view; each switch alone off against the default says which one
    // costs. Views: the harbour from above (bay), the Bitter Coast channel (bc-pond: enclosed, so
    // swamp-coloured), diving (dive-floor, dive-up). The look is the maintainer's call on the sheet.
    id: 'OT3-1306', what: 'realistic water at noon: caustics, colour by depth and place, shore foam (all off against all on: off by default until REALWATER_TIER_DEFAULTS)',
    weather: 'clear', hour: 12, views: ['bay', 'bc-pond', 'dive-floor', 'dive-up'],
    variants: [
      { name: 'high-wateroff', tier: 'high', params: { caustics: 0, uwcolor: 0, foam: 0 } },
      { name: 'high-water', tier: 'high', params: { caustics: 1, uwcolor: 1, foam: 1 }, asserts: ['shaders'] },
      { name: 'high-caustics0', tier: 'high', params: { caustics: 0, uwcolor: 1, foam: 1 }, against: 'high-water' },
      { name: 'high-uwcolor0', tier: 'high', params: { caustics: 1, uwcolor: 0, foam: 1 }, against: 'high-water' },
      { name: 'high-foam0', tier: 'high', params: { caustics: 1, uwcolor: 1, foam: 0 }, against: 'high-water' },
      { name: 'mid-wateroff', tier: 'mid', params: { caustics: 0, uwcolor: 0, foam: 0 }, baseline: true },
      { name: 'mid-water', tier: 'mid', params: { caustics: 1, uwcolor: 1, foam: 1 }, against: 'mid-wateroff', asserts: ['shaders'] },
      { name: 'low-wateroff', tier: 'low', params: { uwcolor: 0 }, baseline: true },
      { name: 'low-base', tier: 'low', params: {}, against: 'low-wateroff' },
    ],
  },
  {
    // OT3-1335 (U2) / OT3-1356 (U5): the night dive. At midnight the underwater fog must be at least
    // 2x darker in luma than at noon (OT3-1306's dive shots) with the default, and the ring beyond
    // Snell's window dark, not mirrored sky. Same switches as OT3-1306; the cost under water at night.
    id: 'OT3-1335', what: 'the night dive: underwater colour by sun and place, the surface from below (all off against the default) at 0:00',
    weather: 'clear', hour: 0, views: ['bay', 'dive-floor', 'dive-up'],
    variants: [
      { name: 'high-wateroff', tier: 'high', params: { caustics: 0, uwcolor: 0, foam: 0 } },
      { name: 'high-water', tier: 'high', params: { caustics: 1, uwcolor: 1, foam: 1 }, asserts: ['shaders'] },
      { name: 'mid-wateroff', tier: 'mid', params: { caustics: 0, uwcolor: 0, foam: 0 }, baseline: true },
      { name: 'mid-water', tier: 'mid', params: { caustics: 1, uwcolor: 1, foam: 1 }, against: 'mid-wateroff' },
    ],
  },
  {
    // OT3-1170 (G1): the enchantment glow in its own slot (glowMap), added after lighting like an
    // emission. Before = ?glowlit=1 (the env-map slot, lit like a reflection: dark at night, white
    // and shine-less on Fireblade), after = ?glowlit=0 (the default written explicitly: a boot of
    // its own). At night (hour 1) on the Balmora street, the blades drawn in first person. For the
    // person: the glow visible in the dark and coloured, Fireblade's shine between the crests.
    id: 'OT3-1170', what: 'the enchantment glow as an emission at night (before ?glowlit=1 / after ?glowlit=0)',
    weather: 'clear', hour: 1, views: ['fp-glow-fireblade', 'fp-glow-flamesword'],
    variants: [
      { name: 'high-glowlit1', tier: 'high', params: { glowlit: 1 } },
      { name: 'high-glowlit0', tier: 'high', params: { glowlit: 0 } },
    ],
  },
  {
    // OT3-1174 (WR1): the wake ripple map sleeps 4 s after the last wake and is 512 texels on low.
    // Before = ?ripplemap=1024&ripplesleep=0 (the old map, both passes every exterior frame), after =
    // ?ripplemap=512&ripplesleep=1 (the low tier's default, written explicitly: boots of their own).
    // The pictures should agree (nobody wades at these views); the call is the frame time s990
    // records per shot: on the shore and in Balmora, away from the water.
    id: 'OT3-1174', what: 'the ripple map sleeping without wakes, 512 on low (before ?ripplemap=1024&ripplesleep=0 / after ?ripplemap=512&ripplesleep=1)',
    weather: 'clear', views: ['shore', 'balmora-street'],
    variants: [
      { name: 'low-ripple-always', tier: 'low', params: { ripplemap: 1024, ripplesleep: 0 } },
      { name: 'low-ripple-sleep512', tier: 'low', params: { ripplemap: 512, ripplesleep: 1 } },
    ],
  },
  {
    // OT3-1260 (SP3): storm puffs fade out near the eye (particleFade, 450 units) instead of filling
    // the screen and vanishing at the near plane. Before = ?eyefade=0, after = ?eyefade=1 (the
    // default written explicitly). An ash storm forced in the Bitter Coast and the West Gash, at the
    // Seyda Neen street and down Balmora's: s990's frame sample shows the flicker as frame-to-frame
    // jumps only in the pictures (the ticket's luma-jump count is s1280's), the stills the veil.
    id: 'OT3-1260', what: 'storm puffs fading near the eye in an ash storm (before ?eyefade=0 / after ?eyefade=1)',
    weather: 'ash', views: ['street', 'balmora-street'],
    variants: [
      { name: 'high-eyefade0', tier: 'high', params: { eyefade: 0 } },
      { name: 'high-eyefade1', tier: 'high', params: { eyefade: 1 } },
    ],
  },
];

/** The checks a variant may ask s990 to fail on (TICKETS `asserts`). */
export const ASSERTS = ['glare', 'shaders', 'levels', 'nif'];

/**
 * The engine setting each switch writes (play/index.html's settings block), as
 * [section, key, value-of(param)]. server/test runs the page's block with each planned variant
 * and checks these lines, so a plan can only use a switch that really reaches the engine.
 */
export const SETTING_OF = {
  complevel: ['Terrain', 'composite map level', (v) => String(v)],
  compres: ['Terrain', 'composite map resolution', (v) => String(v)],
  vlod: ['Terrain', 'vertex lod mod', (v) => String(v)],
  objshadow: ['Shadows', 'object shadows', (v) => (Number(v) === 1 ? 'true' : 'false')],
  shadowdist: ['Shadows', 'maximum shadow map distance', (v) => String(v)],
  refldetail: ['Water', 'reflection detail', (v) => String(v)],
  fogend: ['Fog', 'distant land fog end', (v) => String(v)],
  // OT3-925: ?sunglare=0 writes false (the A/B's baseline), ?sunglare=1 true; anything else leaves
  // the engine default (on since 2026-11-30).
  sunglare: ['Video', 'web sun glare', (v) => (String(v) === '1' ? 'true' : String(v) === '0' ? 'false' : '(absent)')],
  // OT3-918: the post-processing chain, a comma list of technique names (?ppchain=; the page's default is adjustments).
  ppchain: ['Post Processing', 'chain', (v) => String(v)],
  // OT3-1192: ssao first in the page's default chain (on by default on mid and high since 2026-12-09;
  // low none). s990 switches it on high only, where god rays are on too: ?ssao=0|1 moves only ssao.
  ssao: ['Post Processing', 'chain', (v) => (String(v) === '1' ? 'ssao,godrays,adjustments' : 'godrays,adjustments')],
  // OT3-1104: the dither on the 8-bit scene write and the gamma pass's output; ?dither=0 writes false
  // (the A/B's baseline), ?dither=1 true; anything else leaves the engine default (on).
  // OT3-1110: the RGBA16F scene target with the adjustments shoulder (off by default); ?floatscene=1 on.
  floatscene: ['Post Processing', 'web float scene', (v) => (String(v) === '1' ? 'true' : String(v) === '0' ? 'false' : '(absent)')],
  // OT3-1175: the sun split by Glare_View; ?wxlight=0 writes false (the A/B's baseline), ?wxlight=1 true; anything else leaves the default (on).
  wxlight: ['Shaders', 'weather light', (v) => (String(v) === '1' ? 'true' : String(v) === '0' ? 'false' : '(absent)')],
  // OT3-1110 steps 2 and 3: the filmic curve and eye adaptation (both off by default, float scene only).
  filmic: ['Post Processing', 'web filmic', (v) => (String(v) === '1' ? 'true' : String(v) === '0' ? 'false' : '(absent)')],
  adapt: ['Post Processing', 'web eye adaptation', (v) => (String(v) === '1' ? 'true' : String(v) === '0' ? 'false' : '(absent)')],
  dither: ['Shaders', 'web scene dither', (v) => (String(v) === '1' ? 'true' : String(v) === '0' ? 'false' : '(absent)')],
  // OT3-964: the mesh fix list's alpha entries (play/streamfs.js engineOpts; the engine default is on).
  meshalpha: ['Models', 'mesh fix alpha', (v) => (Number(v) === 1 ? 'true' : 'false')],
  // OT3-1108: ?noshadow=1 turns shadows off (the page's QA switch); anything else leaves them on.
  noshadow: ['Shadows', 'enable shadows', (v) => (Number(v) === 1 ? 'false' : 'true')],
  // OT3-1131: the cleanup pass's node collapse (play/streamfs.js engineOpts; the engine default is on).
  meshmerge: ['Models', 'mesh merge nodes', (v) => (Number(v) === 1 ? 'true' : 'false')],
  // OT3-1131: the cleanup pass's geometry repair (inverted normals, slivers, hairline seams).
  meshrepair: ['Models', 'mesh repair', (v) => (Number(v) === 1 ? 'true' : 'false')],
  // OT3-1131: foliage normals on flora leaf clumps (off by default; ?meshfoliage=1 is the after).
  meshfoliage: ['Models', 'mesh foliage normals', (v) => (Number(v) === 1 ? 'true' : 'false')],
  // OT3-1123: smooth normals (off by default; ?meshsmooth=1 is the after).
  meshsmooth: ['Models', 'mesh smooth normals', (v) => (Number(v) === 1 ? 'true' : 'false')],
  // OT3-2612: the weapon in one's own hands (off by default, and then the page writes nothing).
  weaponclose: ['Models', 'weapon close up', (v) => (Number(v) === 1 ? 'true' : '(absent)')],
  // OT3-1185: ?vmdepth=0 draws the first-person arms in the world's depth (the old look), 1 writes the default.
  vmdepth: ['Camera', 'web viewmodel depth', (v) => (Number(v) === 1 ? 'true' : 'false')],
  // OT3-1157: generated normal maps (off by default, nothing written); ?gennormals=1|2 writes the level.
  gennormals: ['Shaders', 'web generated normal maps', (v) => (['1', '2'].includes(String(v)) ? String(v) : '(absent)')],
  // OT3-1199: PBR-lite (on for mid and high); ?pbr=0 writes nothing, ?pbr=1 it and its parts.
  pbr: ['Shaders', 'pbr lite', (v) => (Number(v) === 1 ? 'true' : '(absent)')],
  pbrambient: ['Shaders', 'pbr ambient specular', (v) => (Number(v) === 1 ? 'true' : 'false')],
  wet: ['Shaders', 'pbr wetness', (v) => (Number(v) === 1 ? 'true' : 'false')],
  // OT3-1186: the aerial haze (off by default until the tier defaults are on; ?volfog=0|1 for the A/B).
  volfog: ['Fog', 'web aerial haze', (v) => (Number(v) === 1 ? 'true' : 'false')],
  // OT3-1115: the god rays in the default chain (on by default on high, 2026-12-09; ?godrays=0|1). s990
  // switches them on high only, where SSAO is on too: ?godrays=0|1 moves only the god rays.
  godrays: ['Post Processing', 'chain', (v) => (Number(v) === 1 ? 'ssao,godrays,adjustments' : 'ssao,adjustments')],
  // OT3-1315 / OT3-1306 / OT3-1147: the realistic water (play/index.html; off by default until REALWATER_TIER_DEFAULTS).
  caustics: ['Water', 'web caustics', (v) => (Number(v) === 1 ? 'true' : 'false')],
  uwcolor: ['Water', 'web water colour', (v) => (Number(v) === 1 ? '2' : '0')],
  foam: ['Water', 'web shore foam', (v) => (Number(v) === 1 ? 'true' : 'false')],
  // OT3-1170: ?glowlit=1 puts the enchantment glow back in the lit env-map slot (the old look), 0 writes the default.
  glowlit: ['Shaders', 'enchant glow emissive', (v) => (Number(v) === 1 ? 'false' : 'true')],
  // OT3-1174: the ripple map's size (512 | 1024) and its sleep (?ripplesleep=0 = the old every-frame passes).
  ripplemap: ['Water', 'ripple map size', (v) => String(v)],
  ripplesleep: ['Water', 'web ripple sleep', (v) => (Number(v) === 1 ? 'true' : 'false')],
  // OT3-1260: ?eyefade=0 keeps storm puffs at full alpha up to the near plane (the old look), 1 writes the default.
  eyefade: ['Shaders', 'weather particle eye fade', (v) => (Number(v) === 1 ? 'true' : 'false')],
};

/** Page switches that write no engine setting, with the values a plan may give them:
 *  ?glcount=1 wraps the GL context's draw and state calls with counters (window.__glPerFrame);
 *  ?noactors=1 (OT3-1108) hides the actors in the main view every frame (a TEST_HOOKS engine). */
export const PAGE_ONLY = { glcount: [1], noactors: [1] };

/** The switches whose value is not an integer, and the shape it must have (it goes on a URL unescaped). */
const SWITCH_FORM = { ppchain: [/^[a-z0-9_]+(,[a-z0-9_]+)*$/, 'a technique list'] };

/** The settings lines a variant's switches must produce: [{ section, key, value }]. */
export function expectedSettings(params) {
  return Object.entries(params ?? {}).filter(([k]) => !(k in PAGE_ONLY)).map(([k, v]) => {
    const s = SETTING_OF[k];
    if (!s) throw new Error(`no URL switch "${k}" is known to s990 (SETTING_OF)`);
    return { section: s[0], key: s[1], value: s[2](v) };
  });
}

/** The page query of a variant: &tier=<tier> then its switches in name order. */
export function queryOf(tier, params) {
  if (!/^(low|mid|high)$/.test(tier)) throw new Error(`unknown tier "${tier}"`);
  const p = Object.entries(params ?? {}).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [k, v] of p) {
    if (k in PAGE_ONLY) {
      if (!PAGE_ONLY[k].includes(v)) throw new Error(`page switch ${k}=${v} is not one of ${PAGE_ONLY[k].join(', ')}`);
      continue;
    }
    if (!SETTING_OF[k]) throw new Error(`no URL switch "${k}" is known to s990 (SETTING_OF)`);
    const [re, what] = SWITCH_FORM[k] ?? [/^-?\d+$/, 'an integer'];
    if (!re.test(String(v))) throw new Error(`switch ${k}=${v} is not ${what}`);
  }
  return `&tier=${tier}` + p.map(([k, v]) => `&${k}=${v}`).join('');
}

const lc = (s) => String(s).toLowerCase();
/** "955", "ot3-955" and "OT3-955" all name OT3-955; "1110" also names its parts (OT3-1110-dusk ...). */
export const ticketMatches = (t, sel) => {
  const a = lc(sel).replace(/^ot3-/, ''), b = lc(t.id).replace(/^ot3-/, '');
  return a === b || (/^\d+$/.test(a) && b.startsWith(`${a}-`));
};
export const slugOf = (t) => lc(t.id);
export const shotFile = (t, variant, view, suffix = '') => `${slugOf(t)}-${variant}-${view}${suffix}.png`;
export const STILL_SUFFIX = '-still1s';

/** The variant each non-baseline variant is diffed against (its `against`, else the ticket's first). */
export function baselineOf(t, v) {
  if (v.baseline) return null;
  const name = v.against ?? t.variants[0].name;
  if (name === v.name) return null;
  if (!t.variants.some((x) => x.name === name)) throw new Error(`${t.id} ${v.name}: baseline ${name} is not a variant`);
  return name;
}

/**
 * The runs (boots) of a selection, deduplicated.
 *   tickets: ['955', ...] (empty / undefined = all); variants: names to keep (empty = all);
 *   weatherOn: false = no run forces a weather except the ones whose ticket is about a weather
 *   (the clear forcing is for comparability, not for the question); fogWeather: the thick
 *   weather of OT3-958's runs instead of foggy (ash, blight, blizzard: WEATHER's names).
 * Returns { tickets, runs: [{ key, name, tier, params, query, weather, hour, views: [..], path: [..],
 *   still: [..], uses: [{ ticket, variant }], asserts: [..] }], shots: [{ ticket, variant, view, run,
 *   file, still }], pairs: [{ ticket, view, base, variant, a, b, asserts }] }. `hour` is the
 *   ticket's (OT3-925) or null (the scenario's MEASURE_LOOK_HOUR); boots at another hour are
 *   other boots. Views are in VIEW_ORDER, so every spawn
 *   view is shot before the run moves to the hill. `path` is every view the run poses at, shot or
 *   not: at each spot it visits, the spot's views in VIEW_ORDER up to the last one it shoots, so a
 *   view is reached in the same order and after the same steps on every boot that shoots it (a
 *   run that wants only `street` still passes inland..ground first, as the baseline run does).
 */
export function buildPlan({ tickets, variants, weatherOn = true, fogWeather = null } = {}) {
  const tsel = (tickets ?? []).map(String).filter(Boolean);
  const vsel = (variants ?? []).map(String).filter(Boolean);
  const chosen = TICKETS.filter((t) => !tsel.length || tsel.some((s) => ticketMatches(t, s)));
  for (const s of tsel) if (!TICKETS.some((t) => ticketMatches(t, s))) throw new Error(`unknown ticket "${s}" (s990 knows ${TICKETS.map((t) => t.id).join(', ')})`);
  const runs = new Map();
  const shots = [], pairs = [];
  for (const t of chosen) {
    for (const v of t.views) if (!VIEWS[v]) throw new Error(`${t.id}: unknown view ${v}`);
    const keep = t.variants.filter((v) => !vsel.length || vsel.includes(v.name) || vsel.includes(`${slugOf(t)}:${v.name}`));
    // A diff needs its baseline shot too: a kept variant pulls its baseline in.
    const names = new Set(keep.map((v) => v.name));
    for (const v of keep) { const b = baselineOf(t, v); if (b) names.add(b); }
    const vs = t.variants.filter((v) => names.has(v.name));
    for (const v of vs) {
      // A variant that names its weather (OT3-1175: Overcast and Clear in one ticket) always gets it.
      const weather = v.weather ?? (t.weather === 'clear' ? (weatherOn ? 'clear' : null) : (fogWeather ?? t.weather));
      if (weather !== null && !(weather in WEATHER)) throw new Error(`${t.id}: unknown weather ${weather}`);
      const query = queryOf(v.tier, v.params);
      const hour = Number.isFinite(t.hour) ? t.hour : null;
      for (const a of v.asserts ?? []) if (!ASSERTS.includes(a)) throw new Error(`${t.id} ${v.name}: unknown assert ${a}`);
      const key = `${v.tier}|${query}|${weather ?? 'as-is'}${hour === null ? '' : `|h${hour}`}`;
      let r = runs.get(key);
      if (!r) {
        r = { key, name: '', tier: v.tier, params: { ...v.params }, query, weather, hour, views: [], still: [], uses: [], asserts: [] };
        runs.set(key, r);
      }
      r.uses.push({ ticket: t.id, variant: v.name });
      for (const a of v.asserts ?? []) if (!r.asserts.includes(a)) r.asserts.push(a);
      for (const view of t.views) {
        if (!r.views.includes(view)) r.views.push(view);
        const still = (t.still ?? []).includes(view);
        if (still && !r.still.includes(view)) r.still.push(view);
        shots.push({ ticket: t.id, variant: v.name, view, run: key, file: shotFile(t, v.name, view), still: still ? shotFile(t, v.name, view, STILL_SUFFIX) : null });
      }
    }
    for (const v of vs) {
      const b = baselineOf(t, v);
      if (!b) continue;
      for (const view of t.views) pairs.push({ ticket: t.id, view, base: b, variant: v.name, a: shotFile(t, b, view), b: shotFile(t, v.name, view), asserts: [...(v.asserts ?? [])] });
    }
  }
  const list = [...runs.values()];
  list.forEach((r, i) => {
    r.views.sort((a, b) => VIEW_ORDER.indexOf(a) - VIEW_ORDER.indexOf(b));
    r.path = pathOf(r.views);
    r.name = `look${String(i + 1).padStart(2, '0')}-${r.tier}`;
  });
  return { tickets: chosen.map((t) => t.id), runs: list, shots, pairs };
}

/** Hours to rest from GameHour h0 to reach `target` (0..24): 0 when already within 15 minutes. */
export function restHoursTo(h0, target) {
  if (!Number.isFinite(h0) || !Number.isFinite(target)) return 0;
  const d = (((target - h0) % 24) + 24) % 24;
  return d < HOUR_TOL || d > 24 - HOUR_TOL ? 0 : Math.round(d * 100) / 100;
}

// OT3-979: s990's server rules. The world clock is frozen ([time] scale = 0) so every boot shoots
// at one hour, and the character rests to it (rest:N, a clock-only rest: the jump detector's
// WorldTimeRequest reason=rest). A rest is personal (OT3-108): the server files it as this
// character's offset and answers TimeOffset {hours, sky}, and under the shipped [rules] restSky =
// "shared" only whole days of it reach the rester's clock (m7.ts offsetBody, OT3-278: one sun for
// everyone), so the client handed the 3 h back (world.lua MP_TimeOffset) and slewed from 12 to 9
// again: every 17eabffd boot read "hour 9 -> 9.1x (want 12)" 4 s after the rest, mid-slew. This
// scenario is about the look, not the sky rule, so its world shows a rest in full, as s184's does.
export const SERVER_RULES = '\n[rules]\nrestSky = "personal"\n[time]\nscale = 0\n';
/** How far (h) the rested clock may sit from the hour asked for (restHoursTo's own window). */
export const HOUR_TOL = 0.25;

/** Hours between GameHour `a` and `b` around the clock (0..12); NaN when either is not a number. */
export function hourOff(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return NaN;
  const d = (((a - b) % 24) + 24) % 24;
  return Math.round(Math.min(d, 24 - d) * 1000) / 1000;
}

/** The rest's verdict: null when the clock reads `want` within HOUR_TOL, else the problem. */
export function hourCheck({ h0, rest, hour, want, when = 'after the rest' }) {
  const off = hourOff(hour, want);
  if (off <= HOUR_TOL) return null;
  return `the clock reads ${Number.isFinite(hour) ? hour : 'nothing'} ${when} (want ${want}; ${rest > 0 ? `rest:${rest} from ${h0}` : `no rest from ${h0}`})`;
}

/** The widest spread (h) of the boots' clocks among boots that wanted the same hour: [{ want, hour }]. */
export function hourSpreadOf(boots) {
  const by = new Map();
  for (const b of boots) {
    if (!Number.isFinite(b.hour)) continue;
    const xs = by.get(b.want) ?? [];
    xs.push(b.hour);
    by.set(b.want, xs);
  }
  let worst = 0;
  for (const xs of by.values()) for (const a of xs) for (const b of xs) worst = Math.max(worst, hourOff(a, b));
  return Math.round(worst * 100) / 100;
}

/** Mean red, green, blue and luminance (Rec. 709, as image-diff.mjs sceneStats) of a decoded RGBA image. */
export function channelMeans(img) {
  const n = img.width * img.height;
  let r = 0, g = 0, b = 0;
  for (let i = 0; i < n; i++) { const o = i * 4; r += img.data[o]; g += img.data[o + 1]; b += img.data[o + 2]; }
  const f = (x) => Math.round((x / Math.max(1, n)) * 10) / 10;
  return { r: f(r), g: f(g), b: f(b), lum: f(0.2126 * r + 0.7152 * g + 0.0722 * b) };
}

/**
 * OT3-925: does the sun glare draw? The glare (SunGlareCallback, skyutil.cpp) is a full-screen
 * quad added (SRC_ALPHA, ONE) in Weather_Sun_Glare_Fader_Color 222,95,39 doubled and clamped
 * (1, 0.75, 0.31) at alpha fade = 0.5 x the cone factor x the time-of-day fade x the visible
 * ratio, and the sun flash brightens the disc. Facing the sun at SUN_HOUR (fade ~0.11) that is
 * about +28 red, +21 green, +9 blue on every pixel, so against the same pose without the switch
 * the frame is brighter AND warmer (red gains more than blue). Neither when nothing draws: the
 * WebGL2 queries never answered, as before b14215c9, leave the two frames alike but for clouds.
 * base / variant: channelMeans of the two shots. Returns { ok, dLum, dWarm, reason }.
 */
/**
 * OT3-1104: the 'levels' verdict on a night shot: the green levels from LEVELS_FROM to LEVELS_TO
 * no pixel above the HUD has (image-diff.mjs levelGaps on the decoded shot). ok when there are none,
 * or when the shot has no pixel in that range at all (nothing to judge: said in the reason).
 */
export const LEVELS_FROM = 3;
export const LEVELS_TO = 30;
export function levelsVerdict(gaps) {
  if (!gaps) return { ok: false, reason: 'no level count (the shot is missing)' };
  if (gaps.empty) return { ok: true, reason: `no pixel at green ${LEVELS_FROM}-${LEVELS_TO}: nothing to judge` };
  if (gaps.gaps.length) return { ok: false, reason: `empty green levels ${gaps.gaps.join(', ')} (posterized: the dither did not reach the frame)` };
  return { ok: true, reason: `every green level ${LEVELS_FROM}-${LEVELS_TO} present (${gaps.pixels} px)` };
}

export const GLARE_MIN = { lum: 6, warm: 4 };
export function glareVerdict(base, variant, min = GLARE_MIN) {
  if (!base || !variant) return { ok: false, dLum: null, dWarm: null, reason: 'a shot is missing' };
  const dLum = Math.round((variant.lum - base.lum) * 10) / 10;
  const dWarm = Math.round(((variant.r - variant.b) - (base.r - base.b)) * 10) / 10;
  const why = [];
  if (!(dLum >= min.lum)) why.push(`luminance ${dLum >= 0 ? '+' : ''}${dLum} (wanted >= +${min.lum})`);
  if (!(dWarm >= min.warm)) why.push(`red - blue ${dWarm >= 0 ? '+' : ''}${dWarm} (wanted >= +${min.warm})`);
  return { ok: !why.length, dLum, dWarm, reason: why.length ? `no sun glare against the base: ${why.join(', ')}` : 'the glare draws' };
}

/**
 * OT3-918: the console lines that say a shader or a post-processing technique did not build:
 * OSG's "FRAGMENT glCompileShader "<name>" FAILED" / "glLinkProgram 0x..."<name>" FAILED"
 * (osg/Shader.cpp, Program.cpp, through OpenMW's OSG log handler), the compiler's own
 * "'sample' : Reserved word" (glslang) or "Illegal use of reserved word" (ANGLE) from the info
 * log, the browser's "program not valid" when a failed program is used, and the fx layer's own errors ("Failed parsing technique", "Could not load technique",
 * "Technique ... requires GLSL version"). Distinct lines, trimmed, in order.
 */
export const SHADER_ERROR_RE = /glCompileShader\b.*FAILED|glLinkProgram\b.*FAILED|reserved word|program not valid|Failed parsing technique|Could not load technique|Technique \S+ requires GLSL version/i;
/** OT3-1131: a NIF that failed to load (the engine draws marker_error instead), a mesh fix list
 *  that did not parse, or fix-list entries that did not match their file (scenemanager.cpp,
 *  niffilemanager.cpp, nif/exception.hpp). */
export const NIF_ERROR_RE = /NIFFile Error|Failed to load '[^']*\.nif'|Mesh fix list \S+ ignored|Mesh fixes .+?: \d+ applied, \d+ did not match|hash differs \(file is/i;
export function nifErrors(lines) {
  const out = [];
  for (const raw of lines ?? []) {
    const l = String(raw).trim();
    if (NIF_ERROR_RE.test(l) && !out.includes(l)) out.push(l);
  }
  return out;
}

export function shaderErrors(lines) {
  const out = [];
  for (const raw of lines ?? []) {
    const l = String(raw).trim();
    if (SHADER_ERROR_RE.test(l) && !out.includes(l)) out.push(l);
  }
  return out;
}

/**
 * OT3-925: whether a boot's engine stopped. The page's pump reports a wasm trap or a JS exception
 * thrown inside a frame as "[pump] frame threw: <error>" (play/index.html; the harness's
 * jsErrors() keeps those and the page's EXC: lines). After it the engine answers no command, so
 * every later step of the boot times out, which says nothing of the cause (look925 on b7c67860:
 * "DisableVanityMode failed: timeout"; the console said "frame threw: TypeError: Cannot read
 * properties of null (reading 'createQueryEXT')"). Returns the first such line's first line
 * (trimmed, "EXC: " dropped, at most 300 characters), or null when no frame threw.
 */
export function engineStopped(jsErrors) {
  for (const raw of jsErrors ?? []) {
    const l = String(raw).split('\n')[0].trim().replace(/^EXC:\s*/, '');
    if (/\[pump\] frame threw/.test(l)) return l.slice(0, 300);
  }
  return null;
}

/** The views a run poses at, in order: per spot it shoots at, that spot's views up to its last shot one. */
export function pathOf(views) {
  const last = new Map();
  for (const v of views) {
    if (!VIEWS[v]) throw new Error(`unknown view ${v}`);
    last.set(VIEWS[v].spot, Math.max(last.get(VIEWS[v].spot) ?? -1, VIEW_ORDER.indexOf(v)));
  }
  return VIEW_ORDER.filter((v, i) => last.has(VIEWS[v].spot) && i <= last.get(VIEWS[v].spot));
}

/** A view's absolute pose: { spot, x, y, z (the snap's start height), yaw, pitch (degrees) }. */
export function poseOf(view) {
  const v = typeof view === 'string' ? VIEWS[view] : view;
  if (!v) throw new Error(`unknown view ${view}`);
  const at = SPOTS[v.spot];
  if (!at) throw new Error(`view on an unknown spot ${v.spot}`);
  return { spot: v.spot, x: at.x, y: at.y, z: at.z, yaw: v.yaw, pitch: v.pitch };
}

/** The stance mirror's word (player.lua mp.set('stance')) for a stance: command's. */
export const STANCE_MIRROR = { none: 'nothing', weapon: 'weapon', spell: 'spell' };

/**
 * OT3-1185: what a view wants in the hands (VIEWS `hold`; none = nothing drawn) as harness
 * commands from what is held now. `held`/the result's `next`: { item (the right hand's record id
 * s990 equipped, or null), stance ('none' | 'weapon' | 'spell') }. A new item is equipped with
 * nothing drawn (equip:<id>:16 grants it first), then the stance is taken. Every boot that poses
 * at a view runs the same commands before it, so the hands are the same on each.
 */
export function holdCommands(held, hold) {
  const want = { item: hold?.item ?? held.item ?? null, stance: hold?.stance ?? 'none' };
  if (!(want.stance in STANCE_MIRROR)) throw new Error(`unknown stance ${want.stance}`);
  const cmds = [];
  const newItem = Boolean(hold?.item) && hold.item !== held.item;
  if (newItem) {
    if (held.stance !== 'none') cmds.push('stance:none');
    cmds.push(`equip:${hold.item}:16`);
  }
  if (want.stance !== (newItem ? 'none' : held.stance)) cmds.push(`stance:${want.stance}`);
  return { cmds, next: want };
}


/** OT3-1199: where a view's `place` pieces go: [record, x, y, z, zrot] from the read-back pose
 *  (ahead along the yaw, side to the right of it, on the body's z). */
export function placements(view, at) {
  const v = VIEWS[view];
  if (!v?.place || !at) return [];
  const ry = v.yaw * RAD;
  return v.place.map(([rec, ahead, side, rot]) => [rec,
    Math.round(at.x + ahead * Math.sin(ry) + side * Math.cos(ry)),
    Math.round(at.y + ahead * Math.cos(ry) - side * Math.sin(ry)),
    Math.round(at.z), rot]);
}

/** The snapto: command that puts the body at a pose's spot. */
export const snapCommand = (pose) => `snapto:${Math.round(pose.x)},${Math.round(pose.y)},${Math.round(pose.z)}`;

/** player.lua's face: aims from the eye at z + 100 (the arrow leaves the hand). */
export const FACE_EYE = 100;
const RAD = Math.PI / 180;
/**
 * The face: command that turns a body standing at `at` ({x, y, z}, measured) to yaw/pitch
 * (degrees): a point `reach` units out along that direction, so a few units of drift between the
 * read and the command move the angle by a hundredth of a degree. Plain decimals (face: takes
 * no exponent).
 */
export function faceCommand(at, yaw, pitch, reach = 100_000) {
  const ry = yaw * RAD, rp = pitch * RAD;
  const f = (n) => (Math.abs(n) < 0.05 ? 0 : n).toFixed(1);
  return `face:${f(at.x + reach * Math.cos(rp) * Math.sin(ry))},${f(at.y + reach * Math.cos(rp) * Math.cos(ry))},${f(at.z + FACE_EYE - reach * Math.sin(rp))}`;
}

/** a - b in degrees, folded into (-180, 180]. */
export function angleDiff(a, b) {
  let d = (((a - b) % 360) + 360) % 360;
  if (d > 180) d -= 360;
  return d;
}

/** How close a read-back pose must be: position (x/y) and angles. z is checked across boots (poseSpread). */
export const POSE_TOL = { xy: 8, deg: 1, z: 24 };
const r2 = (x) => Math.round(x * 100) / 100;

/**
 * A pose mirror reading (window.omw.state.pose: x, y, z, yaw and pitch in radians, cam: { mode,
 * yaw, pitch } in radians) against the wanted pose (poseOf). Returns { ok, moved, turned, camera,
 * measured: { x, y, z, yaw, pitch, cam: { mode, yaw, pitch } } (degrees), off: [reasons] }.
 *   moved: the body is not at the spot (snap again); turned: the body's yaw/pitch is off (face
 *   again); camera: the camera is not first person or does not look where the body does (the
 *   vanity orbit, a third-person offset). A mirror with no pitch or no cam is an engine baked
 *   before the mirror had them: not a pose that can be checked, so never ok.
 */
/** `want.slip`: a place on a slope, where the player comes to rest that many units off at most. */
export function poseCheck(want, got, tol = POSE_TOL) {
  const off = [];
  if (!got || !Number.isFinite(got.x) || !Number.isFinite(got.y) || !Number.isFinite(got.z)) {
    return { ok: false, moved: true, turned: true, camera: true, measured: null, off: ['no pose mirror'] };
  }
  const deg = (r) => (Number.isFinite(r) ? r2(r / RAD) : null);
  const cam = got.cam && typeof got.cam === 'object' ? { mode: String(got.cam.mode ?? ''), yaw: deg(got.cam.yaw), pitch: deg(got.cam.pitch) } : null;
  const measured = { x: Math.round(got.x), y: Math.round(got.y), z: Math.round(got.z), yaw: deg(got.yaw), pitch: deg(got.pitch), cam };
  const dxy = Math.hypot(got.x - want.x, got.y - want.y);
  const moved = dxy > Math.max(tol.xy, want.slip ?? 0);
  if (moved) off.push(`${Math.round(dxy)} u from ${Math.round(want.x)},${Math.round(want.y)}`);
  let turned = false;
  if (measured.yaw === null || measured.pitch === null) {
    turned = true;
    off.push(measured.pitch === null && measured.yaw !== null
      ? 'the pose mirror has no pitch (an engine baked before the OT3-955 mirror: rebake)' : 'the pose mirror has no yaw');
  } else {
    const dy = angleDiff(measured.yaw, want.yaw), dp = measured.pitch - want.pitch;
    if (Math.abs(dy) > tol.deg) { turned = true; off.push(`body yaw ${measured.yaw} (wanted ${want.yaw})`); }
    if (Math.abs(dp) > tol.deg) { turned = true; off.push(`body pitch ${measured.pitch} (wanted ${want.pitch})`); }
  }
  let camera = false;
  if (!cam) {
    camera = true;
    off.push('the pose mirror has no camera (an engine baked before the OT3-955 mirror: rebake)');
  } else {
    if (cam.mode !== 'FirstPerson') { camera = true; off.push(`camera mode ${cam.mode || '?'} (wanted FirstPerson)`); }
    if (cam.yaw === null || Math.abs(angleDiff(cam.yaw, want.yaw)) > tol.deg) { camera = true; off.push(`camera yaw ${cam.yaw} (wanted ${want.yaw})`); }
    if (cam.pitch === null || Math.abs(cam.pitch - want.pitch) > tol.deg) { camera = true; off.push(`camera pitch ${cam.pitch} (wanted ${want.pitch})`); }
  }
  return { ok: !moved && !turned && !camera, moved, turned, camera, measured, off };
}

/**
 * The page counters a settle reads, one sample (an expression for c.eval, JSON): the streamed
 * reads (StreamFS.stats: misses = reads that had to fetch, stallMs, bytes fetched, hits, evictions;
 * StreamFS.waiting: reads in flight), the engine's object paging (window.__omwPagingStats, set by
 * ObjectPaging::createChunk: cumulative groups/instances, so a change = a chunk built), the
 * engine's 1 s frame mean (__frameMs) and the wasm heap.
 */
export const SETTLE_SAMPLE = 'JSON.stringify((function(){var F=window.StreamFS,s=(F&&F.stats)?F.stats():{},w=(F&&F.waiting)?F.waiting():{},p=window.__omwPagingStats||null,m=window.__omwMem||null;'
  + 'return {t:Math.round(performance.now()),misses:s.misses||0,stallMs:Math.round(s.stallMs||0),bytes:s.bytes||0,hits:s.hits||0,evictions:s.evictions||0,inFlight:w.n||0,'
  + 'pagingGroups:p?p.groups:null,pagingInstances:p?p.instances:null,frameMs:+(window.__frameMs||0),heapMb:m?m.heapMb:null};})())';

/** The counters that say "still loading" when they move: streamed fetches and paging chunks. */
export const SETTLE_KEYS = ['misses', 'bytes', 'pagingGroups', 'pagingInstances'];
export const SETTLE_DEFAULTS = { minMs: 6000, quietMs: 4000, capMs: 90_000, frameTol: 0.25, frameFloorMs: 4 };

/**
 * Is the scene settled? samples: SETTLE_SAMPLE readings, oldest first, `t` in ms since the pose
 * was reached. Settled = at least minMs since arrival AND over the last quietMs: none of
 * SETTLE_KEYS moved, no read in flight, and the engine's frame mean steady (spread within
 * max(frameFloorMs, frameTol x median)) -- the composite maps and terrain chunks have no counter,
 * a steady frame is what says they stopped. Gives up at capMs (settled: false) and says what
 * kept moving. Returns { done, settled, atMs, reason }.
 */
export function settleVerdict(samples, opts = {}) {
  const o = { ...SETTLE_DEFAULTS, ...opts };
  if (!samples.length) return { done: false, settled: false, atMs: 0, reason: 'no sample yet' };
  const last = samples[samples.length - 1];
  const atMs = last.t;
  // The newest sample at least quietMs old: the window runs from it to the last one.
  let from = -1;
  for (let i = samples.length - 1; i >= 0; i--) if (last.t - samples[i].t >= o.quietMs) { from = i; break; }
  const why = [];
  if (from < 0) why.push(`under ${o.quietMs} ms of samples`);
  else {
    const w = samples.slice(from);
    const base = w[0];
    for (const k of SETTLE_KEYS) if (last[k] !== base[k]) why.push(`${k} ${base[k]} -> ${last[k]}`);
    const busy = w.reduce((m, s) => Math.max(m, s.inFlight || 0), 0);
    if (busy > 0) why.push(`${busy} read(s) in flight`);
    const fm = w.map((s) => s.frameMs).filter((x) => x > 0).sort((a, b) => a - b);
    if (fm.length >= 2) {
      const med = fm[Math.floor(fm.length / 2)], spread = fm[fm.length - 1] - fm[0];
      if (spread > Math.max(o.frameFloorMs, o.frameTol * med)) why.push(`frame ${fm[0]}..${fm[fm.length - 1]} ms`);
    }
  }
  if (atMs < o.minMs) why.push(`minimum ${o.minMs} ms`);
  if (!why.length) return { done: true, settled: true, atMs, reason: 'quiet' };
  if (atMs >= o.capMs) return { done: true, settled: false, atMs, reason: `cap ${o.capMs} ms: ${why.join(', ')}` };
  return { done: false, settled: false, atMs, reason: why.join(', ') };
}

/** OT3-964: one reading of the page's GL call counter (?glcount=1, play/index.html): the calls of
 *  the last frame, { draw, total }, or null when the counter is not armed. */
export const GL_SAMPLE = 'JSON.stringify(window.__glPerFrame||null)';
/**
 * The draw calls of a view from GL_SAMPLE readings: the median per-frame draw and total count over
 * the frames sampled (a frame with no draw is a frame the pump saw between engine frames: left
 * out). Returns { draw, total, frames } or null when no reading had a draw.
 */
export function glSummary(readings) {
  const xs = (readings ?? []).filter((r) => r && Number.isFinite(r.draw) && r.draw > 0);
  if (!xs.length) return null;
  const med = (a) => { const v = [...a].sort((x, y) => x - y); return v[Math.floor(v.length / 2)]; };
  return { draw: med(xs.map((r) => r.draw)), total: med(xs.map((r) => r.total)), frames: xs.length };
}

/** OT3-1108: one reading of the engine's actor draw counter (mwrender/objects.cpp). */
export const ACTOR_SAMPLE = 'JSON.stringify(globalThis.__omwActorDraws||null)';
/**
 * The actors' draws per frame between two ACTOR_SAMPLE readings: { main, shadow, other, actors,
 * frames } (means over the frames between them), or null when the engine has no counter or no
 * frame passed. main: the render leaves (one draw each) the actors added to the main view;
 * shadow: to the shadow maps; actors: the actors that drew in the main view.
 */
export function actorDrawsOf(a, b) {
  if (!a || !b || !Number.isFinite(a.frame) || !Number.isFinite(b.frame) || !(b.frame > a.frame)) return null;
  const n = b.frame - a.frame;
  const per = (k) => (Number.isFinite(a[k]) && Number.isFinite(b[k]) && b[k] >= a[k] ? Math.round(((b[k] - a[k]) / n) * 10) / 10 : null);
  return { main: per('main'), shadow: per('shadow'), other: per('other'), actors: per('actors'), frames: n };
}

/**
 * The actors' share of a view's draws: the main-view draws with the actors (glDraws of the
 * variant that shows them) less the draws with them hidden, over the first. null without both.
 */
export function actorShare(withActors, without) {
  const a = withActors?.draw, b = without?.draw;
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0) return null;
  return Math.round(((a - b) / a) * 1000) / 1000;
}

/** b - a for the counters of two SETTLE_SAMPLE readings (null where either lacks it). */
export function counterDelta(a, b) {
  const out = {};
  for (const k of ['misses', 'stallMs', 'bytes', 'hits', 'evictions', 'pagingGroups', 'pagingInstances']) {
    out[k] = a && b && Number.isFinite(a[k]) && Number.isFinite(b[k]) ? b[k] - a[k] : null;
  }
  return out;
}

/**
 * The same named view must be the same camera on every boot: per view, the spread of the
 * read-back poses over the shots ({ view, boot, pose: poseCheck's measured }) -- x/y/yaw/pitch
 * are each within POSE_TOL of the plan already, z is where the snap landed and must agree too.
 * Returns [{ view, boots, spread: { xy, z, yaw, pitch }, ok }].
 */
export function poseSpread(shots, tol = POSE_TOL) {
  const by = new Map();
  for (const s of shots) {
    if (!s.pose) continue;
    const m = by.get(s.view) ?? new Map();
    m.set(s.boot, s.pose); // one pose per boot and view (a shared boot's shot is one shot)
    by.set(s.view, m);
  }
  const out = [];
  for (const [view, m] of by) {
    const ps = [...m.values()];
    const range = (f) => { const v = ps.map(f).filter(Number.isFinite); return v.length ? v.reduce((a, b) => Math.max(a, b)) - v.reduce((a, b) => Math.min(a, b)) : 0; };
    const yaws = ps.map((p) => p.yaw).filter(Number.isFinite);
    const yd = yaws.map((y) => angleDiff(y, yaws[0]));
    const yawSpread = yd.length ? yd.reduce((a, b) => Math.max(a, b)) - yd.reduce((a, b) => Math.min(a, b)) : 0;
    let xy = 0;
    for (const a of ps) for (const b of ps) xy = Math.max(xy, Math.hypot(a.x - b.x, a.y - b.y));
    const spread = { xy: Math.round(xy), z: range((p) => p.z), yaw: r2(yawSpread), pitch: r2(range((p) => p.pitch)) };
    const ok = spread.xy <= 2 * tol.xy && spread.z <= tol.z && spread.yaw <= 2 * tol.deg && spread.pitch <= 2 * tol.deg;
    out.push({ view, boots: m.size, spread, ok });
  }
  return out;
}

/** Minutes a plan takes, generously: boot, settle, weather, then per posed view the pose, the
 *  settle (viewS typical) and the sample, plus one settle cap per run. */
export function planMinutes(plan, { bootMin = 6, settleS = 15, weatherS = 90, viewS = 25, sampleS = 5, hillS = 30, capS = 90 } = {}) {
  let s = 0;
  for (const r of plan.runs) {
    s += bootMin * 60 + settleS + (r.weather !== null ? weatherS + 60 : 0) + 60 + capS;
    // Every spot past the spawn: the snap, its first-view minimum and maybe a region's weather.
    for (const spot of new Set(r.views.map((v) => VIEWS[v].spot))) if (spot !== 'spawn') s += hillS + 60 + (r.weather !== null ? weatherS : 0);
    s += (r.path ?? r.views).length * (viewS + sampleS + 6) + r.still.length * 3;
  }
  return Math.ceil(s / 60) + 15;
}

/** The settings of interest out of a settings.cfg text: { "Section/key": value }. */
export function pickSettings(text) {
  const want = new Set(Object.values(SETTING_OF).map(([s, k]) => `${s}/${k}`).concat(['Fog/distant land fog start', 'Camera/viewing distance', 'Shadows/shadow map resolution']));
  const out = {};
  let sec = '';
  for (const raw of String(text ?? '').split('\n')) {
    const line = raw.trim();
    const m = /^\[(.+)\]$/.exec(line);
    if (m) { sec = m[1]; continue; }
    const eq = line.indexOf('=');
    if (eq < 0 || line.startsWith('#')) continue;
    const k = `${sec}/${line.slice(0, eq).trim()}`;
    if (want.has(k)) out[k] = line.slice(eq + 1).trim(); // a later line wins, as the engine reads it
  }
  return out;
}

/** The expected lines a run's switches must have produced, missing or different: [] when applied. */
export function settingsMismatch(params, picked) {
  return expectedSettings(params).filter((e) => picked[`${e.section}/${e.key}`] !== e.value)
    .map((e) => `[${e.section}] ${e.key} = ${picked[`${e.section}/${e.key}`] ?? '(absent)'}, wanted ${e.value}`);
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/**
 * A contact sheet: one table per ticket, a row per view, a column per variant, each cell the
 * shot (relative path) with its frame p50 and, against its baseline, ssim / share differing.
 * rows: the index's shots ({ ticket, variant, view, file, frameP50, ssim, diffShare, error }).
 */
export function contactSheet(plan, rows) {
  const by = new Map(rows.map((r) => [`${r.ticket}|${r.variant}|${r.view}`, r]));
  let h = '<!doctype html><meta charset="utf-8"><title>s990 look A/B</title>'
    + '<style>body{font:13px system-ui,sans-serif;background:#111;color:#ddd;margin:16px}table{border-collapse:collapse;margin-bottom:24px}'
    + 'td,th{border:1px solid #333;padding:4px;vertical-align:top}img{width:420px;display:block}a{color:#9cf}.e{color:#f88}</style>'
    + `<h1>s990 look A/B (${esc(plan.tickets.join(', '))})</h1>`;
  for (const t of TICKETS.filter((x) => plan.tickets.includes(x.id))) {
    const vs = [...new Set(plan.shots.filter((s) => s.ticket === t.id).map((s) => s.variant))];
    h += `<h2>${esc(t.id)}: ${esc(t.what)}</h2><table><tr><th>view</th>${vs.map((v) => `<th>${esc(v)}</th>`).join('')}</tr>`;
    for (const view of t.views) {
      h += `<tr><th>${esc(view)}<br><small>${esc(VIEWS[view].what)}</small></th>`;
      for (const v of vs) {
        const r = by.get(`${t.id}|${v}|${view}`);
        if (!r || r.error) { h += `<td class="e">${esc(r?.error ?? 'not shot')}</td>`; continue; }
        const d = Number.isFinite(r.ssim) ? `, ssim ${r.ssim} / ${Math.round(r.diffShare * 1000) / 10}% differ` : '';
        const st = Number.isFinite(r.settleS) ? `<br>settled ${r.settleS} s${r.settled === false ? ` <span class="e">NOT (${esc(r.settleReason ?? '')})</span>` : ''}` : '';
        const gl = r.glare ? `<br>${r.glare.ok ? '' : '<span class="e">'}glare: luminance ${r.glare.dLum}, red - blue ${r.glare.dWarm}${r.glare.ok ? '' : ' (NOT DRAWN)</span>'}` : '';
        const gd = r.glDraws ? `<br>GL draws/frame ${r.glDraws.draw}${Number.isFinite(r.glDrawsDelta) ? ` (${r.glDrawsDelta >= 0 ? '+' : ''}${r.glDrawsDelta} vs base)` : ''}` : '';
        const pg = r.paging ? `<br>paging ${r.paging.groups ?? '?'} groups / ${r.paging.instances ?? '?'} inst., streamfs ${r.streamfs?.misses ?? '?'} misses` : '';
        h += `<td><a href="${esc(r.file)}"><img src="${esc(r.file)}" loading="lazy"></a>frame p50 ${r.frameP50 ?? '?'} ms${d}${gd}${gl}${st}${pg}</td>`;
      }
      h += '</tr>';
    }
    h += '</table>';
  }
  return h + '\n';
}
