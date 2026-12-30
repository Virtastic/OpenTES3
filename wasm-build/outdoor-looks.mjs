// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// The plan of s2009: the before/after pictures of the outdoor looks (OT3-1065, play/index.html
// omwOutdoorLooks). Each look has its page switch, the settings.cfg line the switch writes, and the scenes
// that show it: an absolute camera pose (world x, y; the snap finds z), degrees (yaw 0 = north, 90 = east;
// pitch > 0 looks down), a game hour and a weather. Clients are shared: a `before` with every look of the run
// off visits all the scenes, an `after` has one look on, or the looks of a SHARE set, which cannot be seen in
// each other's scenes. The rest is as the page ships it. The poses come from the retail LAND, CELL and LTEX
// records. server/test/outdoorplan.test.ts pins the plan and that every switch really writes its line.
// The ones with `decides` stand first: their pictures still decide. Most are on since 1 January 2027 (the maintainer, 2026-12-27), and a bad picture takes one out again (`together` and `cloudyday` hold `daycolour`, which is on).
import { SPOTS, VIEWS, WEATHER } from './look-ab.mjs';
import { WATER_VIEWS, WATER_SPOTS } from './webgpu-accept-sky.mjs';

const BC = 'Bitter Coast Region', AI = 'Ascadian Isles Region', GL = 'Grazelands Region', WG = 'West Gash Region', ASH = 'Ashlands Region', MM = 'Molag Mar Region', IP = 'Isinfier Plains Region', FC = 'Felsaad Coast Region', RM = 'Red Mountain Region', MO = 'Moesring Mountains Region';
export const SPAWN = { ...SPOTS.spawn, yaw: 0, pitch: 0 };
const from = (view) => ({ ...SPOTS[VIEWS[view].spot], yaw: VIEWS[view].yaw, pitch: VIEWS[view].pitch });
// The point south-west of Seyda Neen's docks with open sea to the horizon (cell -2,-10), and the bank east of it.
// Open, level snow in the Isinfier Plains of Solstheim (cell -20,20): no obstacle for 1600 units east and south.
const SNOW = { x: -158720, y: 166912, z: 1000 };
// The top of the coast hills west of Seyda Neen (cell -5,-7), 2,600 up, nothing in the way: half the picture south-west is sea.
const HEIGHT = { x: -34048, y: -55552, z: 3000 };
// Ascadian Isles (cell 3,-7), south of one flora_tree_ai_03 at 29598,-54370 with nothing else within 600 units: painted 0.44 in a ring of 0.94.
const LONE = { x: 29598, y: -55700, z: 1400, yaw: 0, pitch: 12 };
// The rise west of Seyda Neen (lowfog-cloudy): moss and road, level, straight ahead. And along its pier, planks of meshes (drawup.mjs seyda-docks).
const RISE = { x: -16779, y: -67673, z: 460, yaw: 105, pitch: 2 }, PIER = { x: -9511, y: -72714, z: 300, yaw: 122.7, pitch: 4 };
const POINT = { x: -14432, y: -76824, z: 400 }, BANK = { x: -9568, y: -76312, z: 400 }, BEACH = { x: -21088, y: -75800, z: 400 };

// Balmora, the middle of the northern one of three bridges; the next is 1,936 units south.
const BRIDGE = { x: -19296, y: -12960, z: 500 };
// Hla Oad (cell -6,-5), under ex_de_shack_awning_01 at -47743,-38062,278, turned 45 degrees: its roof is 352 to 425 up, open to the south-east.
const AWNING = { x: -47743, y: -38062, z: 230 };
// Ald'ruhn (cell -2,6), under ex_redoran_awning_01 at -11306,56965,2820, turned 80 degrees: its roof is 2,750 to 2,819 up, open to the west.
const SHELL = { x: -11350, y: 56957, z: 2600 };
// Ald'ruhn, the street of drawup.mjs aldruhn-street.
const ALDRUHN = { x: -10936.6, y: 56504.8, z: 2700 };
/** The yaw that looks INTO the ash or blight storm at a place: it blows away from Red Mountain (weather.cpp calculateStormDirection). A blizzard always blows north. */
export const intoStorm = ({ x, y }) => Math.round(Math.atan2(25000 - x, 70000 - y) * 1800 / Math.PI) / 10;
// Seyda Neen, 420 units east of the boulder terrain_rock_bc_15 at -5967,-71500,181 (cell -1,-9), looking where the sun stands at 18:30, 15 degrees up:
// by the land and the placed things nothing stands between them, nor at the camera.
const BOULDER = { x: -5558, y: -71403, z: 400, yaw: 256.6 };
// Seyda Neen, on the jetty before the first door of the game (chargen customs door at -9977,-72344,247), 590 units from it.
const FIRST_DOOR = { x: -9500, y: -72692, z: 400, yaw: -53.9 };
// The Skaal village, over the snow to the great hall: the place of the old-against-new picture `snow` (oldnew/mod stops.lua).
const SKAAL = { x: -159500, y: 212400, z: 3400, yaw: 32 };
// Zainab Camp, on the rug under the tent roof, 190 units from the fire in its middle (furn_de_firepit_f at 76927,83870,845), looking at it.
const CAMPFIRE = { x: 76793, y: 83736, z: 900, yaw: 45 };
// Knee-deep beside the docks of Seyda Neen, towards the prison ship: s1001's place for the rings.
const WADE = { ...WATER_SPOTS.wade, yaw: WATER_VIEWS.find((v) => v.name === 'ripples').yaw };
// A waterfall on the east side of Vivec's Telvanni canton (46452,-81930, its foot in the canal), from the one bank of land before it (cell 5,-11):
// swimming 340 units off: the bank itself is too steep to stand on (27 December, whoever was set down there slid into the canal, always to this place).
const EASTFALL = { x: 46831, y: -82062, z: 400, yaw: 293, region: AI };
// AND THERE ONE SINKS: by the time of the picture the eye is under water (28 December, all four). The north side below is the place that works.
// One on the north side of the Foreign Quarter (32166,-76747), from the shallows 400 units before it (cell 3,-10).
const NORTHFALL = { x: 32166, y: -76347, z: 400, yaw: 180, region: AI };
export const LOOKS = {
  // These six first: whoever judges a run in the evening has them before the rest.
  stormsight: { // the poses on Red Mountain and at the gate: flat ground with a long view, from the LAND records; never stood on yet
    ticket: 'OT3-3696', decides: true, line: 'web original storm = true', what: 'in ash, blight and fog the land fades slowly, as in the original (half of it at 46 to 51 m); before, half is gone at 15 to 40 m and all of it soon after. A blizzard is thicker close by and thinner far off. Is it still a storm? With the thicker dust (fulldust) it has more of one',
    scenes: [
      { name: 'sight-mountain', x: 29760, y: 50752, z: 6100, yaw: 0, pitch: -8, hour: 12, sky: true, weather: 'blight', region: RM, frames: 3, what: 'Red Mountain (cell 3,6), up the slope to the north, in the blight that is always there: the way to Dagoth Ur' },
      { name: 'sight-gate', x: 21551, y: 38952, z: 1500, yaw: 180, pitch: 0, hour: 12, sky: true, weather: 'blight', region: ASH, frames: 3, fists: true, what: 'by the Ghostgate (cell 2,4), south along the fence in a blight storm, fists raised: the fog begins at the eye, so a tenth of it lies on them' },
      { name: 'sight-night', x: 29760, y: 50752, z: 6100, yaw: 0, pitch: -8, hour: 0, sky: true, weather: 'blight', region: RM, frames: 3, fists: true, what: 'the mountain at midnight, when the fog is a little thicker: a sixth of it lies on the raised fists' },
      { name: 'sight-door', x: 20898, y: 71292, z: 12718, yaw: -117, pitch: 4, hour: 12, sky: true, weather: 'blight', region: RM, frames: 3, what: 'Red Mountain, inside the crater (cell 2,8), from the slope across to the round door of Dagoth Ur, 30 m away, at noon in blight: before, red and nothing else; after, the door is there to be seen, and it is still a storm. The end of the main quest: judge this one first' },
      { name: 'sight-rim-east', x: 24300, y: 69300, z: 14734, yaw: -83, pitch: 14, hour: 12, sky: true, weather: 'blight', region: RM, frames: 3, what: 'the crater from its rim in the east, looking down to the west: towers in the pit, the far ones pale; neither red alone nor a clear view' },
      { name: 'sight-rim-north', x: 20700, y: 73600, z: 16174, yaw: -177, pitch: 18, hour: 12, sky: true, weather: 'blight', region: RM, frames: 3, what: 'the crater from its rim in the north, looking down to the south: the same' },
      { name: 'sight-ash', ...ALDRUHN, yaw: -80.2, pitch: 3, hour: 12, sky: true, weather: 'ash', region: ASH, frames: 3, what: "Ald'ruhn down the street in an ash storm" },
      { name: 'sight-blizzard', ...SNOW, yaw: 90, pitch: 0, hour: 12, weather: 'blizzard', region: IP, frames: 3, fists: true, what: 'Solstheim in a blizzard, fists raised: before, clear for a few steps and nothing after 14 m; now two thirds white from the feet on, and shapes to 74 m. Does one find the way, and are the fists too white' },
      { name: 'sight-fog', ...from('street'), hour: 12, weather: 'foggy', region: BC, what: 'Seyda Neen down the street in fog: the nearest huts stand in it and are easy to see, the far ones are pale and not gone' },
      { name: 'sight-fog-night', ...from('street'), hour: 0, weather: 'foggy', region: BC, sky: true, what: 'the same at midnight, by the depth of the day' },
      { name: 'sight-rain', ...from('street'), hour: 12, weather: 'rain', region: BC, what: 'the control: rain, which must stay alike' },
    ],
  },
  softrim: { // asked for by name: its scenes have trees that bend, and no other look may move the light in them
    ticket: 'OT3-3651', decides: true, asked: true, not: 'low', line: 'web soft rim = true', what: 'leaves and twigs near the player end softly instead of like a punched sheet; behind 2,048 units they stay as they are. Look for a bright or dark line round the leaves, crowns that got thicker, a rim that flickers, a line on the ground where it stops',
    scenes: [
      { name: 'softrim-under', ...from('bctree-near'), hour: 12, weather: 'clear', region: BC, what: 'the Bitter Coast, up into the leaves of one tree from 5 m at noon, against the sky: the look at its best' },
      { name: 'softrim-under-night', ...from('bctree-near'), hour: 23, weather: 'clear', region: BC, what: 'the same at 23:00: no pale line round the leaves' },
      { name: 'softrim-under-fog', ...from('bctree-near'), hour: 12, weather: 'foggy', region: BC, what: 'the same in fog, the look at its worst: the haze of the rim is worked out for what lies behind it' },
      { name: 'softrim-wood', ...from('bc-ferns'), hour: 12, weather: 'clear', region: BC, what: 'the Bitter Coast ferns and trees on the bank: the most leaves one behind the other, the dearest place' },
      { name: 'softrim-isles', ...from('isles-trees'), hour: 9, weather: 'clear', region: AI, what: 'up the hillside north of the saltrice paddy: the crowns, near and far' },
      { name: 'softrim-walk', ...from('isles-trees'), hour: 9, weather: 'clear', region: AI, frames: 3, clip: 6, run: 3000, what: 'the same while running up to them: the rim comes slowly, without a jump at one distance' },
      { name: 'softrim-lilies', ...from('bc-pond'), hour: 12, weather: 'clear', region: BC, what: 'a swamp pond with lily pads: no rim over the water that covers a plant' },
      { name: 'softrim-vivec', ...from('vivec-walls'), x: 45105, y: -77856, hour: 12, weather: 'clear', region: AI, what: 'the control: Vivec across the water, no plant near: both pictures alike' },
    ],
  },
  windowlight: {
    ticket: 'OT3-1245', decides: true, line: 'web window light = true', what: 'after dark the windows of houses somebody lives in are lit warmly from inside, and go out house by house; before, every window is as dark as the wall. No light falls on the street',
    scenes: [ // standing where people walk, facing the most panes (traced against the retail meshes)
      { name: 'win-pelagiad', x: 1564, y: -56906, z: 1541, yaw: 60, pitch: -5, hour: 21, sky: true, weather: 'clear', region: AI, what: 'Pelagiad at 21:00, seven windows of three houses, the tavern among them: lamp light behind leaded glass, the leading still dark; warm, not neon' },
      { name: 'win-pelagiad-late', x: 1564, y: -56906, z: 1541, yaw: 60, pitch: -5, hour: 0.5, sky: true, weather: 'clear', region: AI, what: 'the same at half past midnight: the homes are dark, the tavern is still lit' },
      { name: 'win-pelagiad-noon', x: 1564, y: -56906, z: 1541, yaw: 60, pitch: -5, hour: 12, weather: 'clear', region: AI, what: 'the same at noon: no difference at all' },
      { name: 'win-caldera', x: -10354, y: 19451, z: 1474, yaw: 225, pitch: -8, hour: 21, sky: true, weather: 'clear', region: WG, what: "Caldera at 21:00: the inn's front, all its windows and dormers" },
      { name: 'win-balmora', x: -18401, y: -13642, z: 293, yaw: 75, pitch: -3, hour: 21, sky: true, weather: 'clear', region: WG, what: 'Balmora at 21:00, two amber windows close by, a nearly black picture that glows all over: is it still glass, or an orange plate' },
      { name: 'win-seyda', x: -12887, y: -70962, z: 169, yaw: 240, pitch: -3, hour: 21, sky: true, weather: 'clear', region: BC, what: 'Seyda Neen at 21:00, three shacks of reed: light through the holes of the weave, and not a wall that shines' },
      { name: 'win-rain', x: -18401, y: -13642, z: 293, yaw: 75, pitch: -3, hour: 21, sky: true, weather: 'rain', region: WG, what: 'the Balmora windows in rain: dimmed by the fog like everything else' },
    ],
  },
  lowsky: {
    ticket: 'OT3-3619', decides: true, line: 'web low sky = true', what: 'in fog, rain, storms and snow the light sinks towards evening, as in the original; before, the ground has at 19:00 one and a half times its light. Is it still a place one can play in?',
    scenes: [
      { name: 'lowsky-rain', ...from('street'), hour: 19, weather: 'rain', region: BC, what: 'Seyda Neen down the street in rain at 19:00: the evening one meets most, and the look at its best' },
      { name: 'lowsky-fog', ...from('street'), hour: 21, weather: 'foggy', region: BC, what: 'the same in fog at 21:00, the darkest it makes: can one see the way and the people' },
      { name: 'lowsky-ash', ...ALDRUHN, yaw: -80.2, pitch: 3, hour: 19, weather: 'ash', region: ASH, what: "Ald'ruhn down the street in an ash storm at 19:00, where the light falls most" },
      { name: 'lowsky-morning', ...ALDRUHN, yaw: -80.2, pitch: 3, hour: 8, weather: 'ash', region: ASH, frames: 3, what: 'the same at 8:00: the flying ash itself, which only a morning sun lights, gets about a third darker. Is it still ash in the air' },
      { name: 'lowsky-snow', ...SNOW, yaw: 90, pitch: 0, hour: 19, weather: 'snow', region: IP, what: 'Solstheim in snow at 19:00: white ground, no longer as by day' },
      { name: 'lowsky-nightfall', ...from('street'), hour: 20, weather: 'clear', region: BC, what: 'the street under a clear sky at 20:00, medium and high: the ground no longer lights up at nightfall. Low: no difference' },
      { name: 'lowsky-noon', ...from('street'), hour: 13, weather: 'rain', region: BC, what: 'the control: rain at 13:00, which must stay alike' },
    ],
  },
  shadeshape: {
    ticket: 'OT3-2884, with OT3-3579', decides: true, base: '&mirror=1', line: 'web shade shape = 1', what: 'in the shade walls, eaves and undersides differ in brightness; before, all of it is one flat grey (both pictures have ?mirror=1, or no house stands in the water)',
    scenes: [
      { name: 'shade-street', ...from('balmora-street'), hour: 12, weather: 'clear', region: WG, what: 'Balmora down the street at noon, its shaded walls and eaves: do they have a shape, is any too dark, do leaves look patchy' },
      { name: 'shade-overcast', ...from('balmora-street'), hour: 12, weather: 'overcast', region: WG, what: 'the same without a sun, where all of the light is shade: undersides darker than walls, the ground as bright as before' },
      { name: 'shade-night', ...from('balmora-street'), hour: 23, weather: 'clear', region: WG, what: 'the same at 23:00, above all on low: the night must be no darker' },
      { name: 'shade-water', ...BANK, yaw: 330, pitch: 8, hour: 12, weather: 'overcast', region: BC, what: 'Seyda Neen, over the water to the town under clouds: the houses in the water are lit from above as the real ones are, and no brighter than they' },
    ],
  },
  skycurve: {
    ticket: 'OT3-1209, with OT3-1225 and OT3-1218', decides: true, line: 'web sky curve = true', what: 'the sky goes from the horizon to its height without a band, warmer round a low sun, and far land fades into the colour of the sky behind it',
    scenes: [
      { name: 'sky-dawn-sun', sea: true, ...POINT, yaw: 102, pitch: -4, hour: 7, weather: 'clear', region: BC, what: 'Seyda Neen, the point past the docks at 7:00, towards the sun: no edge between water, land and sky; is the glow too strong' },
      { name: 'sky-dawn-away', sea: true, ...POINT, yaw: 282, pitch: -4, hour: 7, weather: 'clear', region: BC, what: 'the same with the sun at the back: the sky is cooler there, not grey' },
      { name: 'sky-dusk-sun', sea: true, ...POINT, yaw: 258, pitch: -4, hour: 19, weather: 'clear', region: BC, what: 'the same point at 19:00, over the open sea into the sun: thin clouds have bright edges towards it' },
      { name: 'sky-dusk-away', sea: true, ...POINT, yaw: 78, pitch: -4, hour: 19, weather: 'clear', region: BC, what: 'the same at 19:00 with the sun at the back' },
      { name: 'sky-far-hills', ...from('ash-vista'), hour: 19, weather: 'clear', region: ASH, what: 'from the slope of Red Mountain west over the Ashlands at 19:00: far ridges take the colour of the sky behind them, no pale strip where the land ends' },
      { name: 'sky-rain', sea: true, ...POINT, yaw: 78, pitch: -4, hour: 13, weather: 'rain', region: BC, what: 'the point at 13:00 in rain, which has no sun: as before' },
    ],
  },
  grasstint: {
    ticket: 'OT3-2070', decides: true, base: '&grass=1', line: 'web ground tint = true',
    what: 'grass as dark as the ground it stands on (both pictures have ?grass=1; grass itself stays off by default)',
    scenes: [
      { name: 'grass-isles', x: -9088, y: -43648, z: 2000, yaw: 120, pitch: 8, hour: 12, weather: 'clear', region: AI, what: 'Ascadian Isles, cell -2,-6: grass across bright and dark ground' },
      { name: 'grass-isles-hill', x: 23936, y: -31104, z: 3000, yaw: 240, pitch: 8, hour: 12, weather: 'clear', region: AI, what: 'Ascadian Isles, cell 2,-4, the darkest grassland there' },
      { name: 'grass-grazelands', x: 100224, y: 71808, z: 3000, yaw: 60, pitch: 8, hour: 12, weather: 'clear', region: GL, openSky: 0.05, what: 'Grazelands, cell 12,8' },
      { name: 'grass-grazelands-dusk', x: 100224, y: 71808, z: 3000, yaw: 60, pitch: 8, hour: 18, weather: 'clear', region: GL, what: 'the same place at 18:00' },
    ],
  },
  wind: {
    ticket: 'OT3-1253', decides: true, line: 'web wind sway = true', what: 'trees, shrubs, reeds and flowers bend in the wind of the weather (it moves: three frames 0.7 s apart, before they are alike, and a clip to judge how it looks)',
    scenes: [
      { name: 'wind-isles-storm', ...from('isles-paddy'), hour: 12, weather: 'thunder', region: AI, frames: 3, clip: 12, what: 'the Ascadian Isles saltrice paddy in a thunderstorm' },
      { name: 'wind-trees-storm', ...from('isles-trees'), hour: 12, weather: 'thunder', region: AI, frames: 3, clip: 6, what: 'up the hillside there: the tree crowns' },
      { name: 'wind-isles-clear', ...from('isles-paddy'), hour: 12, weather: 'clear', region: AI, frames: 3, clip: 12, what: 'the paddy under a clear sky: a light breeze' },
      { name: 'wind-coast-clear', ...from('bc-ferns'), hour: 12, weather: 'clear', region: BC, frames: 3, what: 'the Bitter Coast ferns and trees under a clear sky' },
      { name: 'wind-fog', ...from('bc-ferns'), hour: 12, weather: 'foggy', region: BC, frames: 2, what: 'the same place in fog: no wind, nothing moves' },
    ],
  },
  todease: {
    ticket: 'OT3-1515', decides: true, line: 'web ease time of day = true', what: 'dawn and dusk come and go gently: the same colours at the same hours, without the bends between them (the hours below are those that differ most)',
    scenes: [
      { name: 'dawn-first', ...HEIGHT, yaw: 240, pitch: 6, hour: 5.75, weather: 'clear', region: BC, what: 'from the top of the coast hills west of Seyda Neen, over the sea, at 5:45, a quarter of an hour into the dawn: it starts more slowly' },
      { name: 'dawn-late', ...HEIGHT, yaw: 240, pitch: 6, hour: 6.75, weather: 'clear', region: BC, what: 'the same at 6:45, before the sunrise colours are full' },
      { name: 'dusk-first', ...HEIGHT, yaw: 240, pitch: 6, hour: 17.25, weather: 'clear', region: BC, what: 'the same at 17:15: the day stays a little longer' },
      { name: 'dusk-late', ...HEIGHT, yaw: 240, pitch: 6, hour: 19, weather: 'clear', region: BC, what: 'the same at 19:00: the red haze stays a little longer' },
      { name: 'dusk-last', ...HEIGHT, yaw: 240, pitch: 6, hour: 20.25, weather: 'clear', region: BC, what: 'the same at 20:15, the last of the dusk' },
    ],
  },
  blizzard: {
    ticket: 'OT3-1651', decides: true, line: 'web blizzard anchor = true', what: 'in a blizzard you walk through the flakes; before, they ride along with you. The pictures show whether the snow stays as thick on every side (it should); the movement itself is in the clip',
    scenes: [
      { name: 'bliz-stand', ...SNOW, yaw: 90, pitch: 0, hour: 12, weather: 'blizzard', region: IP, frames: 3, what: 'Solstheim, standing in a blizzard: no difference expected' },
      { name: 'bliz-across', ...SNOW, yaw: 90, pitch: 0, hour: 12, weather: 'blizzard', region: IP, frames: 3, clip: 6, run: 6000, what: 'running east, across the wind' },
      { name: 'bliz-into', ...SNOW, yaw: 180, pitch: 0, hour: 12, weather: 'blizzard', region: IP, frames: 3, run: 6000, what: 'running south, into the wind' },
    ],
  },
  snoweye: {
    ticket: 'OT3-3770', decides: true, not: 'low', line: 'web snow eye = true', what: 'open snow at noon is white under a blue sky, and a sky one looks up at keeps its blue; before, the eye closes over both as over a lamp in the face, and everything in the picture goes grey with them. Needs a graphics card of its own: elsewhere there is no such eye',
    scenes: [
      { name: 'eye-peak', x: -184320, y: 217088, z: 1100, yaw: 210, pitch: 3, hour: 12, weather: 'clear', region: MO, what: 'the Moesring Mountains at noon: white snow and not evening; do its drifts still show, or is it one white sheet (then it needs ?snowsoft=1 beside it)' },
      { name: 'eye-plain', ...SNOW, yaw: 135, pitch: 4, hour: 12, weather: 'clear', region: IP, what: 'open snow in the Isinfier Plains at noon' },
      { name: 'eye-snowfall', ...SNOW, yaw: 135, pitch: 4, hour: 12, weather: 'snow', region: IP, what: 'the same in snowfall: brighter, and is it still a grey day' },
      { name: 'eye-sky', ...from('hill-isles'), pitch: -40, hour: 12, weather: 'clear', region: AI, what: 'the Ascadian Isles, looking up: the sky is as blue as it is when one looks straight ahead' },
      { name: 'eye-clouds', ...from('hill-isles'), pitch: -40, hour: 12, weather: 'cloudy', region: AI, what: 'the same under white clouds, where the eye still closes, but less' },
      { name: 'eye-sun', ...from('hill-isles'), yaw: 108, pitch: -35, hour: 9, weather: 'clear', region: AI, what: 'into the morning sun: its glare stays, the sky around it is not dimmed; does it hurt' },
      { name: 'eye-level', ...from('hill-isles'), hour: 12, weather: 'clear', region: AI, what: 'the control: the same hill, straight ahead. No difference expected, or next to none' },
    ],
  },
  calmflash: {
    ticket: 'OT3-1263', decides: true, line: 'web calm lightning = true', what: 'lightning lights the picture a quarter as brightly, at most once a second; before, the closest strike turns the whole picture white for a moment (only the films show it: each has a strike of the closest kind)',
    scenes: [
      { name: 'flash-night', ...from('isles-paddy'), hour: 0, weather: 'thunder', region: AI, clip: 10, strike: true, what: 'the Ascadian Isles in a thunderstorm at midnight: is a strike still seen as lightning, and is none brighter than a clear noon' },
      { name: 'flash-noon', ...from('isles-paddy'), hour: 12, weather: 'thunder', region: AI, clip: 10, strike: true, what: 'the same lightning at noon, in daylight' },
    ],
  },
  shelter: {
    ticket: 'OT3-1148', decides: true, line: 'weather particle occlusion = true', what: 'no rain and no flakes of snow, blizzard or ash under a roof; before, they fall through it (the big puffs of a storm still drift in)',
    scenes: [
      { name: 'shelter-rain', ...AWNING, yaw: 135, pitch: 0, hour: 12, weather: 'rain', region: BC, frames: 3, clip: 6, what: 'Hla Oad, under the awning of a hut, looking out: no drop near the eye, rain outside as thick as before' },
      { name: 'shelter-snow', ...AWNING, yaw: 135, pitch: 0, hour: 12, weather: 'snow', region: BC, frames: 3, what: 'the same place in (made) snow: the flakes too' },
      { name: 'shelter-bliz', ...AWNING, yaw: 135, pitch: 0, hour: 12, weather: 'blizzard', region: BC, frames: 3, clip: 6, what: 'the same place in a (made) blizzard: the flakes stay outside, the big puffs still drift in. Look past a lone tree or a hut some 15 m off (the edge of the roof map): is there a strip behind it without flakes' },
      { name: 'shelter-ash', ...SHELL, yaw: 260, pitch: -5, hour: 12, weather: 'ash', region: ASH, frames: 3, clip: 6, what: "Ald'ruhn, under an awning, looking out into an ash storm: the small black flakes stay outside (they are few: 100 in all); the puffs as before, with no straight edge" },
      { name: 'shelter-open', ...from('street'), hour: 12, weather: 'rain', region: BC, frames: 3, what: 'Seyda Neen, the open street in rain: no difference expected, no strip without drops' },
    ],
  },
  dryroof: {
    ticket: 'OT3-1238', decides: true, not: 'low', webgl2: true, base: '&wet=1', line: 'web dry under roofs = true', what: 'rain wets nothing under a roof; before, the floor there is as dark and shiny as the street (both pictures have ?wet=1)',
    scenes: [
      { name: 'dry-awning', ...AWNING, yaw: 135, pitch: 20, hour: 12, weather: 'rain', region: BC, what: 'Hla Oad, under the awning of a hut: the ground under the roof is dry, outside wet as before; is the edge between them soft, and where the roof ends' },
      { name: 'dry-street', ...from('balmora-street'), hour: 12, weather: 'rain', region: WG, what: 'Balmora down the open street in rain: wet as before. Look for a dry strip along walls (one of up to 64 units, a step of the map, can be there)' },
    ],
  },
  ashnight: {
    ticket: 'OT3-1284', decides: true, line: 'web ash night = true', what: 'the clouds of an ash storm take the light of the hour: grey-brown in the dark; before, they glow orange at midnight as by day (the original too)',
    scenes: [
      { name: 'ash-night', ...ALDRUHN, yaw: -80.2, pitch: 3, hour: 23, sky: true, weather: 'ash', region: ASH, frames: 3, what: "Ald'ruhn down the street in an ash storm at 23:00: no orange blobs; is there still a storm to see?" },
      { name: 'ash-dusk', ...ALDRUHN, yaw: -80.2, pitch: 3, hour: 19, sky: true, weather: 'ash', region: ASH, frames: 3, what: 'the same at 19:00: a little dimmer' },
      { name: 'ash-noon', ...ALDRUHN, yaw: -80.2, pitch: 3, hour: 12, sky: true, weather: 'ash', region: ASH, frames: 3, what: 'the same at noon: no difference (the puffs move: hold it against the frames of one side)' },
    ],
  },
  fulldust: {
    ticket: 'OT3-2838', decides: true, line: 'web full dust = true', what: 'the dust of storms and the flakes of snow are about as thick as in the original, whichever way one looks; before, about a quarter is left, and in some directions next to nothing (it moves: three frames 0.7 s apart, and clips)',
    scenes: [
      { name: 'dust-into', ...ALDRUHN, yaw: intoStorm(ALDRUHN), pitch: -3, hour: 12, sky: true, weather: 'ash', region: ASH, frames: 3, clip: 8, what: "Ald'ruhn, looking into an ash storm: thick puffs come at the eye and thin out before they reach it. Can one still find the way, and does any puff vanish at once" },
      { name: 'dust-with', ...ALDRUHN, yaw: intoStorm(ALDRUHN) - 180, pitch: 3, hour: 12, sky: true, weather: 'ash', region: ASH, frames: 3, what: 'the same place, with the storm at the back: less dust than into it, on both sides' },
      { name: 'dust-thin', ...ALDRUHN, yaw: intoStorm(ALDRUHN) - 45, pitch: -3, hour: 12, sky: true, weather: 'ash', region: ASH, frames: 3, what: 'half into the storm, to the left: before, the thinnest way to look (a tenth of the dust); after, as thick as in the next picture' },
      { name: 'dust-thick', ...ALDRUHN, yaw: intoStorm(ALDRUHN) + 45, pitch: -3, hour: 12, sky: true, weather: 'ash', region: ASH, frames: 3, what: 'half into it, to the right, the mirror of the last one: before, far more dust than there; after, alike' },
      { name: 'dust-blight', ...ALDRUHN, yaw: intoStorm(ALDRUHN), pitch: -3, hour: 12, sky: true, weather: 'blight', region: ASH, frames: 3, what: 'into a (made) blight storm' },
      { name: 'snow-thin', ...SNOW, yaw: 135, pitch: 0, hour: 12, weather: 'snow', region: IP, frames: 3, clip: 6, what: 'Solstheim in snowfall, to the south-east: before, a tenth of the flakes; after, as many as in the next picture; none may fill the picture' },
      { name: 'snow-thick', ...SNOW, yaw: 45, pitch: 0, hour: 12, weather: 'snow', region: IP, frames: 3, what: 'the same place, to the north-east: before, more than to the south-east' },
      { name: 'bliz-thin', ...SNOW, yaw: 225, pitch: 0, hour: 12, weather: 'blizzard', region: IP, frames: 3, clip: 6, what: 'Solstheim, half into a blizzard, to the right: before, the thinnest way to look (an eighth of the drifts); after, as thick as in the next picture. Can one still see where one goes, as far as before' },
      { name: 'bliz-thick', ...SNOW, yaw: 135, pitch: 0, hour: 12, weather: 'blizzard', region: IP, frames: 3, what: 'half into it, to the left, the mirror of the last one: before, more drifts than there; after, alike' },
    ],
  },
  ashstream: {
    ticket: 'OT3-1272', decides: true, line: 'web ash stream = true', what: 'in an ash or blight storm the dust streams past as you walk; before, it rides along with you, as in the original (only the films show it; the pictures show whether the storm stays as thick)',
    scenes: [
      { name: 'stream-stand', ...ALDRUHN, yaw: intoStorm(ALDRUHN), pitch: -3, hour: 12, sky: true, weather: 'ash', region: ASH, frames: 3, what: "Ald'ruhn, standing, looking into an ash storm: no difference expected" },
      { name: 'stream-into', ...SNOW, yaw: intoStorm(SNOW), pitch: 0, hour: 12, weather: 'ash', region: IP, frames: 3, clip: 6, run: 6000, what: 'open snow on Solstheim (nothing in the way there), running into a (made) ash storm: the clouds come at one faster than before. Does any appear at once out of clear air' },
      { name: 'stream-with', x: SNOW.x + 1400, y: SNOW.y - 740, z: SNOW.z, yaw: intoStorm(SNOW) - 180, pitch: 0, hour: 12, weather: 'ash', region: IP, frames: 3, clip: 6, run: 6000, what: 'near there, running back over the same snow with the storm: the clouds drift by slowly; are there still some ahead' },
      { name: 'stream-across', ...SNOW, yaw: intoStorm(SNOW) + 90, pitch: 0, hour: 12, weather: 'blight', region: IP, frames: 3, clip: 6, run: 6000, what: 'across a (made) blight storm: the clouds pass slantwise; as many on the left as on the right' },
    ],
  },
  evenlight: {
    ticket: 'OT3-1320', decides: true, line: 'web even light = true', what: 'dust, snow, steam and blood are lit from above; before, by which way their model was turned: an ash storm is bright on one side of Red Mountain and dark on the other (it moves: three frames 0.7 s apart)',
    scenes: [
      { name: 'even-west', ...ALDRUHN, yaw: intoStorm(ALDRUHN), pitch: -3, hour: 8, sky: true, weather: 'ash', region: ASH, frames: 3, what: "Ald'ruhn, west of Red Mountain, looking into an ash storm at 8:00: before, the sun does not reach the dust; after, it does. Hold it against the next picture" },
      { name: 'even-south', x: 124416, y: -1550, z: 1200, yaw: intoStorm({ x: 124416, y: -1550 }), pitch: -3, hour: 8, weather: 'ash', region: MM, frames: 3, what: 'Molag Amur, south-east of the mountain, into the same storm at the same hour: before, its dust is brighter than at the last place; after, alike' },
      { name: 'even-snow', ...SNOW, yaw: 45, pitch: 0, hour: 16, weather: 'snow', region: IP, frames: 3, what: 'Solstheim in snowfall at 16:00: before, the flakes are lit by the sky alone from mid-afternoon on; after, by what sun there is too. No flake may shine' },
    ],
  },
  splash: {
    ticket: 'OT3-1256', decides: true, not: 'low', base: '&shelter=1', line: { mid: 'web rain splashes = 200', high: 'web rain splashes = 300' }, what: "raindrops break on the ground in the game's own small crowns; before, they go through it (both pictures have ?shelter=1; it moves: three frames 0.7 s apart, and a clip)",
    scenes: [
      { name: 'splash-seyda', ...SPAWN, yaw: 0, pitch: 30, hour: 12, weather: 'rain', region: BC, frames: 3, clip: 6, what: 'Seyda Neen, down at the ground in rain at noon: small crowns at the feet and out to the middle of the picture. Are there as many on the bare ground as on the docks and steps; is any in the air, on a wall or on the water; are they too many or too bright' },
      { name: 'splash-balmora', ...from('balmora-street'), pitch: 12, hour: 12, weather: 'thunder', region: WG, frames: 3, clip: 6, what: 'Balmora down the open street in a thunderstorm: on the cobbles and the steps, none under a roof' },
      { name: 'splash-awning', ...AWNING, yaw: 135, pitch: 20, hour: 12, weather: 'rain', region: BC, frames: 3, what: 'Hla Oad, under the awning of a hut: none on the dry ground under it, some outside. Above the roof there are some that nobody sees' },
      { name: 'splash-rain-night', ...from('balmora-street'), pitch: 12, hour: 23, weather: 'rain', region: WG, frames: 3, what: 'the same street at 23:00: dim, none shines' },
    ],
  },
  farrain: {
    ticket: 'OT3-1228', decides: true, not: 'low', base: '&shelter=1&splash=1', line: { mid: 'web far rain = true', high: 'web far rain = true' }, what: 'rain is seen down the street and before the hills; before, it ends 4 m from the eye (both pictures have ?shelter=1 and ?splash=1; it moves: three frames 0.7 s apart, and a clip)',
    scenes: [
      { name: 'rain-river', ...BRIDGE, yaw: 180, pitch: 2, hour: 22, weather: 'rain', region: WG, frames: 3, clip: 6, what: 'Balmora from the northern bridge down the river, 22:00: rain before the next bridge (1,900 units) and beyond it. Rain, or a curtain with a pattern' },
      { name: 'rain-river-day', ...BRIDGE, yaw: 180, pitch: 2, hour: 12, weather: 'thunder', region: WG, frames: 3, clip: 6, what: 'the same at noon in a thunderstorm, half as strong again: is the far town still to be seen' },
      { name: 'rain-fields', x: 12950, y: -57450, z: 1200, yaw: 56.3, pitch: 6, hour: 12, weather: 'rain', region: AI, frames: 3, clip: 6, run: 6000, what: 'Ascadian Isles over the fields at noon, first standing, then running: the far rain goes along with the runner. Does that show' },
      { name: 'rain-under-awning', ...AWNING, yaw: 135, pitch: -20, hour: 12, weather: 'rain', region: BC, frames: 3, what: 'Hla Oad, under the awning, looking out: the far rain is outside, none on the underside of the roof' },
      { name: 'rain-steps', ...from('balmora-street'), pitch: 20, hour: 12, weather: 'rain', region: WG, frames: 3, what: 'Balmora, down at the street and its steps: with the look the map of the ground is coarser (8 units, not 3). Do the crowns still sit on the steps, or some up to 4 units over or under them' },
      { name: 'rain-up', ...BRIDGE, yaw: 180, pitch: -60, hour: 12, weather: 'rain', region: WG, frames: 3, what: 'the same bridge, looking up: no edge where the rings end' },
    ],
  },
  rainlamps: {
    ticket: 'OT3-1232', decides: true, line: 'web rain lamps = true', what: 'at night a lantern lights the rain round it, most of all the drops before it; before, rain is next to unseen even there (it moves: three frames 0.7 s apart, and a clip)',
    scenes: [
      { name: 'rain-lantern', x: -15231, y: -13085, z: 541, yaw: 174, pitch: -5, hour: 22, weather: 'rain', region: WG, frames: 3, clip: 6, what: "Balmora, 200 units before the street lantern south of Caius Cosades' door, 22:00: streaks in the colour of the lantern round it, paler and yellower right before it, fading out within some 200 units. Rain, or sparks; is the colour right" },
      { name: 'rain-lantern-storm', x: -15231, y: -13085, z: 541, yaw: 174, pitch: -5, hour: 22, weather: 'thunder', region: WG, frames: 3, what: 'the same in a thunderstorm, twice the rain: does it hide the street' },
      { name: 'rain-lantern-day', x: -15231, y: -13085, z: 541, yaw: 174, pitch: -5, hour: 12, weather: 'rain', region: WG, frames: 3, what: 'the same at noon: hardly a difference' },
      { name: 'rain-torch', ...BRIDGE, yaw: 180, pitch: 2, hour: 22, weather: 'rain', region: WG, frames: 3, clip: 6, holds: 'torch', what: 'Balmora, the northern bridge at 22:00, a torch in one\'s own hand, first person: the case players meet most. The drops in its reach are lit all alike. Rain in the light of a torch, or an orange curtain' },
      { name: 'rain-dark', ...from('balmora-street'), hour: 22, weather: 'rain', region: WG, frames: 3, what: 'down the street, the lantern out of sight, 22:00: as before' },
    ],
  },
  grit: {
    ticket: 'OT3-1291', decides: true, not: 'low', line: { mid: 'web storm grit = 600', high: 'web storm grit = 1200' }, what: 'in ash and blight storms fine dark grit streaks past the eye; before, a hundred flakes in all, next to none of them near (it moves: three frames 0.7 s apart, and clips)',
    scenes: [
      { name: 'grit-across', ...ALDRUHN, yaw: intoStorm(ALDRUHN) + 90, pitch: 0, hour: 12, sky: true, weather: 'ash', region: ASH, frames: 3, clip: 8, what: "Ald'ruhn, across an ash storm: streaks from left to right, thin and quick. Do they read as grit, or as scratches on the screen; is there one on the lens" },
      { name: 'grit-into', ...ALDRUHN, yaw: intoStorm(ALDRUHN), pitch: 0, hour: 12, sky: true, weather: 'ash', region: ASH, frames: 3, clip: 6, what: 'the same place, into the storm: they come out of the middle of the picture. Can one still find the way' },
      { name: 'grit-night', ...ALDRUHN, yaw: intoStorm(ALDRUHN) + 90, pitch: 0, hour: 23, sky: true, weather: 'ash', region: ASH, frames: 3, what: 'the same at 23:00: next to nothing of it is seen, and nothing shines' },
      { name: 'grit-blight', ...ALDRUHN, yaw: intoStorm(ALDRUHN) + 90, pitch: 0, hour: 12, sky: true, weather: 'blight', region: ASH, frames: 3, what: 'across a (made) blight storm' },
    ],
  },
  steamfade: {
    ticket: 'OT3-1266', decides: true, line: 'web steam fade = true', what: 'steam and smoke thin out close to the eye; before, one puff after the other fills the picture as one walks through and is cut off at once (it moves: three frames 0.7 s apart, and a clip)',
    scenes: [
      { name: 'steam-in', x: 124539, y: -660, z: 1200, yaw: 0, pitch: 0, hour: 12, weather: 'clear', region: MM, frames: 3, clip: 8, what: 'Molag Amur, 60 units from a fumarole, in its steam (its place is from the game files; nobody has stood there yet): after, one sees through the nearest puffs' },
      { name: 'steam-by', x: 124539, y: -900, z: 1200, yaw: 0, pitch: 0, hour: 12, weather: 'clear', region: MM, frames: 3, what: 'the same fumarole from 300 units: no difference expected (the steam moves: hold it against the frames of one side)' },
      { name: 'steam-far', x: 124416, y: -1550, z: 1200, yaw: 352, pitch: 5, hour: 12, weather: 'clear', region: MM, frames: 3, what: 'three fumaroles from 1,000 to 1,400 units: no difference expected' },
    ],
  },
  plumewind: {
    ticket: 'OT3-1337, OT3-1342', decides: true, line: 'web plume wind = true', what: 'chimney smoke and the steam of the fumaroles bend with the wind of the weather and spread as they rise; before, they rise plumb through every storm and shrink to nothing (it moves: three frames 0.7 s apart, and a clip)',
    scenes: [
      { name: 'smokewind-clear', ...SPAWN, yaw: 93.6, pitch: -23, hour: 12, weather: 'clear', region: BC, frames: 3, what: 'Seyda Neen, the chimney east of the start under a clear sky: a light lean to the north (left), a wider top' },
      { name: 'smokewind-thunder', ...SPAWN, yaw: 93.6, pitch: -23, hour: 12, weather: 'thunder', region: BC, frames: 3, clip: 6, what: 'the same in a thunderstorm: well over to the south (right), as the drops are blown' },
      { name: 'smokewind-ash', ...SPAWN, yaw: 93.6, pitch: -23, hour: 12, weather: 'ash', region: BC, frames: 3, what: 'the same in an ash storm: laid over away from Red Mountain, to the south (right), as the ash flies' },
      { name: 'steamwind-ash', x: 124416, y: -1550, z: 1200, yaw: 352, pitch: 5, hour: 12, weather: 'ash', region: MM, frames: 3, what: 'Molag Amur (cell 15,-1), three fumaroles 1,000 to 1,400 units north in an ash storm: the steam goes east (right) with the ash' },
    ],
  },
  mirror: {
    ticket: 'OT3-2417', decides: true, line: 'web reflection distance = 8192', what: 'the banks, houses and trees stand in the water; before, it mirrors the pale sky where they are',
    scenes: [
      { name: 'mirror-street', ...from('street'), hour: 12, weather: 'clear', region: BC, what: 'Seyda Neen, the channel seen from the start, the place of the picture with the milky water' },
      { name: 'mirror-bank', ...BANK, yaw: 330, pitch: 8, hour: 12, weather: 'clear', region: BC, what: 'from the bank east of the docks back over the water to the town' },
      { name: 'mirror-bay', ...from('bay'), hour: 12, weather: 'clear', region: BC, what: 'from the Seyda Neen street south onto the bay' },
      { name: 'mirror-dusk', ...BANK, yaw: 330, pitch: 8, hour: 18, weather: 'clear', region: BC, what: 'the bank again at 18:00: no dark band along the waterline' },
      { name: 'mirror-pond', ...from('bc-pond'), hour: 12, weather: 'clear', region: BC, what: 'a pond in the Bitter Coast swamp under trees' },
    ],
  },
  calmleaves: { // on high SMAA stands in this pass's place, so it is off here
    ticket: 'OT3-3219, with OT3-3153', decides: true, base: '&smaa=0', line: 'web calm leaves = true', what: 'distant leaves and ropes flicker less while one walks. The films show it, the still pictures hardly; the last scene is for what it may cost: the grain of a wall close by',
    scenes: [
      { name: 'calm-isles', ...from('isles-paddy'), hour: 12, weather: 'clear', region: AI, clip: 8, run: 12000, what: 'the Ascadian Isles, running towards the trees on the hillside: how much do the crowns far away sparkle' },
      { name: 'calm-coast', ...from('bc-ferns'), hour: 12, weather: 'clear', region: BC, clip: 8, run: 12000, what: 'the Bitter Coast, running past the trees of the swamp' },
      // the rope is 1 to 1.3 pixels thick from the start (smaa-high-edge-fence-before.png of 65b8c54f, 1080 lines), and 1.5 some 600 units on, short of the footbridge
      { name: 'calm-rope', ...from('street'), hour: 12, weather: 'clear', region: BC, clip: 8, run: 12000, stroll: true, what: 'Seyda Neen, walking down the street. THIS ONE DECIDES: the rope between two posts on the hill behind the footbridge, left of the middle, grows from one pixel to one and a half and more. Computed, a line of one and a half crawls 16 % more with the switch: can one see that' },
      { name: 'calm-walls', ...from('balmora-street'), hour: 12, weather: 'clear', region: WG, what: 'Balmora, standing: the grain of the walls and the faces must be as sharp as before. Open both at full size' },
    ],
  },
  farpose: {
    ticket: 'OT3-1408', decides: true, not: 'low', line: 'object paging pose = true', what: '(low sees 8,192 units, less far than these stand) a banner in the distance hangs down, and a silt strider has its arms under its head; before, whatever has bones was drawn there as its mesh is stored, without them: the banner lay flat in the air',
    scenes: [
      { name: 'pose-balmora', x: -21644, y: -25240, z: 1900, yaw: 0, pitch: 6, hour: 12, weather: 'clear', region: AI, what: 'the hill south of Balmora, north over the town: the shop signs of cloth some 9,000 units off, about 10 pixels high. Before: a thin line in the air; after: a cloth that hangs. Nothing may float or stand in a wall' },
      { name: 'pose-strider', x: 42798, y: -72879, z: 720, yaw: 274, pitch: 2, hour: 12, weather: 'clear', region: AI, what: 'the hill east of the silt strider port at Vivec, west to the strider, 10,000 units off, about 90 pixels high. Before: arms under its feet, in the ground; after: under its head. It must stand on its legs and not jump when one walks on towards it' },
    ],
  },
  swapease: { // the swap is one frame: only the film shows it
    ticket: 'OT3-1408', decides: true, line: 'object paging ease motion = true', what: 'a banner far away hangs still and starts to flutter over two seconds when its cell comes in; before, it jumps in one frame. Only the film shows it, and only while one moves',
    scenes: [
      { name: 'swap-vivec', x: 30592, y: -73136, z: 800, yaw: 180, pitch: 0, hour: 12, weather: 'clear', region: AI, clip: 12, run: 16000, swapAt: 1600, least: 2200, what: "running south from the shore towards Vivec: at y -74,752, some 1,600 units on, the cells of the Redoran canton come in, 7,200 units and more ahead. Hold the canton's banners in the eye: is there a jump before, and none after" },
    ],
  },
  farbeasts: { // where the creatures stand in Morrowind.esm; never stood on yet. They wander: look for how many, not where
    ticket: 'OT3-3717', decides: true, only: 'low', line: 'web far creatures = true', what: 'creatures are there from 102 m on, as on medium; before, low shows them from 51 m',
    scenes: [
      { name: 'beasts-netch', x: 27904, y: -69376, z: 930, yaw: 330, pitch: 0, hour: 12, weather: 'clear', region: AI, frames: 3, clip: 8, what: 'the netch ranch north of Vivec, five netches at 4,300 to 6,200 units: big and high above the ground, the best case' },
      { name: 'beasts-guar', x: -54272, y: 54264, z: 2740, yaw: 165, pitch: 14, hour: 12, weather: 'clear', region: WG, frames: 3, what: 'from a slope down on three guars 4,300 to 4,700 units away: what an ordinary beast adds' },
      { name: 'beasts-run', x: 27904, y: -69376, z: 930, yaw: 330, pitch: 0, hour: 12, weather: 'clear', region: AI, clip: 8, run: 3000, what: 'running at the netches: before, they fade in ahead one by one' },
    ],
  },
  smallfar: { // chosen by counting what stands 10,240 to 20,480 units away and is not behind a hill; never stood on yet
    ticket: 'OT3-3718', decides: true, not: 'low', line: 'object paging nearest use = true', what: 'plants, signposts and lamp posts of the far land are there as soon as they are 6 pixels high (9 on medium) and none pops up as you walk; before, at worst 18 pixels (29), by calculation. Not of this look, and still there at once: lanterns (?farlamps=1) and, on high, crates, barrels and the plants one can pick at 20,480 units',
    scenes: [
      { name: 'small-gash', x: -44992, y: 32832, z: 2230, yaw: 210, pitch: 5, hour: 12, weather: 'clear', region: WG, frames: 1, what: 'from a hill in the West Gash south-west: some 600 plants, posts and crates at 10,000 to 20,000 units; a few more of them stand there' },
      { name: 'small-run', x: -44992, y: 32832, z: 2230, yaw: 210, pitch: 5, hour: 12, weather: 'clear', region: WG, clip: 12, run: 9000, what: 'the film that decides: running down into that view. Hold a far slope in the eye (ferns near by may look softer, that is softrim): does something come there at once that is no lantern, crate, barrel or plant one can pick' },
    ],
  },
  sharpland: { // places chosen by adding up the land between 8,192 and 12,288 units that faces the player; never stood on yet
    ticket: 'OT3-3724', decides: true, not: 'low', line: 'composite map level = 1', what: 'medium, and high on built-in graphics: the ground of hillsides 117 to 175 m away has its real textures; before, a picture of a whole cell drawn up to 1.8 times too large, so that a slope blurs at a line. Judge on medium, and look for bands on far slopes at dusk; on high with a card the two must look alike (the control)',
    scenes: [
      { name: 'land-redmt', x: 14400, y: 45120, z: 10460, yaw: 90, pitch: 23, hour: 12, weather: 'clear', region: RM, frames: 1, what: 'from a height of Red Mountain east over its slopes: they fill up to 28 of 100 parts of the picture, the best case' },
      { name: 'land-gash', x: -4032, y: 10304, z: 3760, yaw: 270, pitch: 3, hour: 12, weather: 'clear', region: WG, frames: 1, what: 'the West Gash, west to the hills across the valley: 18 of 100 parts, and the most draws more (4 become 10)' },
      { name: 'land-run', x: -4032, y: 10304, z: 3760, yaw: 270, pitch: 3, hour: 12, weather: 'clear', region: WG, clip: 12, run: 9000, what: 'running at the same hills: before, the ground ahead turns sharp a whole cell at a time' },
    ],
  },
  farhills: {
    ticket: 'OT3-1128', decides: true, line: 'vertex lod mod = 0', off: 'vertex lod mod = -1', what: 'distant hills keep their true shape; before, their land is drawn from every second point and more, and jumps to its true shape in one frame when you come within 8,192 units (mid) or 10,240 (high)',
    scenes: [
      { name: 'hills-jump', x: 4096, y: 33000, z: 3100, yaw: 0, pitch: -4, hour: 12, weather: 'clear', region: ASH, what: 'the Ashlands, cell 0,4, north to the hill in cell 0,5: the place on mid where the hill grows by 22 pixels in one frame (computed)' },
      { name: 'hills-ash', ...from('ash-vista'), hour: 12, weather: 'clear', region: ASH, what: 'from the slope of Red Mountain west over the Ashlands: ridge behind ridge' },
      { name: 'hills-coast', ...from('hill-coast'), hour: 12, weather: 'clear', region: AI, what: 'from the hill near Seyda Neen, south-west over the coast' },
    ],
  },
  farlamps: {
    ticket: 'OT3-1406', decides: true, line: 'object paging lamps = true', what: 'the lamp posts and lanterns of a town are there from afar; before, they appear one cell at a time as you come near. They give no light until then',
    scenes: [
      { name: 'lamps-balmora', x: -21644, y: -25240, z: 1900, yaw: 0, pitch: 6, hour: 12, weather: 'clear', region: AI, what: 'from the hill south of Balmora, 9,000 units: the street lamps' },
      { name: 'lamps-balmora-night', x: -21644, y: -25240, z: 1900, yaw: 0, pitch: 6, hour: 22, weather: 'clear', region: AI, what: 'the same at 22:00: their paper glows' },
      { name: 'lamps-vivec', x: 30592, y: -73136, z: 800, yaw: 180, pitch: 0, hour: 22, weather: 'clear', region: AI, what: 'Vivec from the north shore at 22:00, 8,900 units: the lanterns of the Redoran canton' },
      { name: 'lamps-vos', x: 88960, y: 115280, z: 3100, yaw: 100, pitch: 15, hour: 12, weather: 'clear', region: GL, what: 'from the slope west of Vos, 9,600 units' },
    ],
  },
  meshround: {
    ticket: 'OT3-2501', decides: true, line: 'mesh round outlines = true', what: 'pots, barrels, posts, stalks and trunks near you have twice the sides, so their outline is round; what is far away, and what you bump into, stays as it was',
    scenes: [
      { name: 'round-stall', x: -86330, y: 92472, z: 1300, yaw: 27, pitch: 20, hour: 12, weather: 'clear', region: WG, what: 'Gnisis, down at the pots, bowls and baskets of the market stall (from 260 units)' },
      { name: 'round-yams', x: 45781, y: -44663, z: 1000, yaw: 97, pitch: 12, hour: 12, weather: 'clear', region: AI, what: 'the ash yam field in cell 5,-6: yams, saltrice and the cart behind them' },
      { name: 'round-paddy', ...from('isles-paddy'), hour: 12, weather: 'clear', region: AI, what: 'the Ascadian Isles saltrice paddy' },
      { name: 'round-tree', ...from('bctree-near'), hour: 12, weather: 'clear', region: BC, what: 'a Bitter Coast tree from 350 units, its trunk and the root beside it' },
    ],
  },
  meshflat: {
    ticket: 'OT3-2609', decides: true, line: 'mesh face normals = true', what: 'walls, towers and planks shade flat instead of like cushions, and the narrow strips along their edges catch the light; no shape changes',
    scenes: [
      { name: 'flat-balmora', ...from('balmora-street'), hour: 15, weather: 'clear', region: WG, what: "down Balmora's street from Caius Cosades' door, the sun from the side" },
      { name: 'flat-balmora-overcast', ...from('balmora-street'), hour: 12, weather: 'overcast', region: WG, what: 'the same under clouds: no sun to shape the walls' },
      { name: 'flat-vivec', ...from('vivec-walls'), x: 45105, y: -77856, hour: 9, weather: 'clear', region: AI, what: 'the canton walls of Vivec from the north shore' },
      { name: 'flat-balmora-hill', x: -21644, y: -25240, z: 1900, yaw: 0, pitch: 6, hour: 12, weather: 'clear', region: AI, what: 'Balmora from the hill south of it, 9,000 units: the far houses are weighed too' },
    ],
  },
  shore: {
    ticket: 'OT3-2067', decides: true, line: 'web shore tint = true', what: 'shallow water turns light and sandy and the waterline is soft',
    scenes: [
      { name: 'shore-point', ...POINT, yaw: 240, pitch: 24, hour: 12, weather: 'clear', region: BC, what: 'Seyda Neen, the point past the docks: down at the waterline' },
      { name: 'shore-bank', ...BANK, yaw: 210, pitch: 16, hour: 12, weather: 'clear', region: BC, what: 'the bank east of the docks, a long shallow shelf' },
      { name: 'shore-bay', ...from('bay'), hour: 12, weather: 'clear', region: BC, what: 'from the Seyda Neen street south onto the bay' },
      { name: 'shore-dusk', ...BEACH, yaw: 180, pitch: 14, hour: 18, weather: 'clear', region: BC, what: 'the beach west of Seyda Neen (cell -3,-10) at 18:00: the tint must not glow' },
    ],
  },
  // These change the whole picture (but for the iron), so none shares a client (SHARE; in a run of named scenes see EVENING).
  cloudshade: { // the clouds are elsewhere in each client: hold the two frames of one side against each other
    ticket: 'OT3-1205', decides: true, not: 'low', line: 'web cloud shade = true', what: 'on a cloudy day slow patches of shade drift over the land, which on the whole is as bright as before (two frames a minute apart: the patches have gone some 5,000 units north)',
    scenes: [
      { name: 'cloudshade-isles', ...from('isles-paddy'), hour: 12, weather: 'cloudy', region: AI, frames: 2, gap: 60, what: 'Ascadian Isles over the fields at noon: soft patches, no hard edge or square, no pattern of the shadow map, no dark haze far off. Do leaves or grass sparkle' },
      { name: 'cloudshade-low-sun', ...from('isles-paddy'), hour: 16.5, weather: 'cloudy', region: AI, frames: 2, gap: 60, what: 'the same at 16:30: no stripes on walls and trunks the sun only grazes' },
      { name: 'cloudshade-street', ...from('balmora-street'), hour: 12, weather: 'cloudy', region: WG, frames: 2, gap: 60, what: 'Balmora down the street at noon: no dark rim at the roofs, pale walls not washed out' },
      { name: 'cloudshade-clear', ...from('isles-paddy'), hour: 12, weather: 'clear', region: AI, what: 'the fields under a clear sky: no difference at all' },
    ],
  },
  dullrock: {
    ticket: 'OT3-2885', decides: true, not: 'low', line: 'web dull edge = true', what: 'mossy rocks and bark keep their colour against a low sun; before, they turn to chalk',
    scenes: [
      { name: 'rock-dusk', ...BOULDER, pitch: 4, hour: 18.5, weather: 'clear', region: BC, what: 'east of Seyda Neen at 18:30, a mossy boulder against the sun (its place is from the game files; nobody has stood there yet): green and brown, not white, and not flat either' },
      { name: 'rock-noon', ...BOULDER, pitch: 4, hour: 12, weather: 'clear', region: BC, what: 'the same rock at noon: hardly a difference' },
    ],
  },
  agediron: {
    ticket: 'OT3-3645', decides: true, not: 'low', line: 'web aged iron = true', what: 'the iron bands of doors and the bars of windows are dark, as they are painted; before, they gleam white',
    scenes: [
      { name: 'iron-morning', ...FIRST_DOOR, pitch: -4, hour: 9, weather: 'clear', region: BC, what: 'Seyda Neen, the door of the census office from the jetty at 9:00: the two bands and the bars of the window above. Do they still look like metal' },
      { name: 'iron-evening', ...FIRST_DOOR, pitch: -4, hour: 17, weather: 'clear', region: BC, what: 'the same at 17:00, the sun behind the house: the bands in full shade were pale blue' },
    ],
  },
  snowsoft: {
    ticket: 'OT3-1317', decides: true, not: 'low', line: 'web snow soft = true', what: 'sunlit snow shows its drifts and ripples; before, it is a white sheet close by',
    scenes: [
      { name: 'snow-noon', ...SKAAL, pitch: 3, hour: 12, weather: 'clear', region: FC, what: 'the Skaal village at noon: the pattern of the snow at your feet, and is it still bright beside the houses. No edge where snow meets grass' },
      { name: 'snow-low-sun', ...SKAAL, pitch: 3, hour: 9, weather: 'clear', region: FC, what: 'the same at 9:00: snow in the sun against snow in the shade, whose blue-grey stays' },
      { name: 'snow-plain', ...SNOW, yaw: 135, pitch: 4, hour: 12, weather: 'clear', region: IP, what: 'open snow in the Isinfier Plains: from the feet to the far hills one kind of white, no step where the ground gets coarser' },
      { name: 'snow-falling', ...SNOW, yaw: 135, pitch: 4, hour: 12, weather: 'snow', region: IP, what: 'the same in snowfall, where nothing was too bright: as before' },
    ],
  },
  flameglow: {
    ticket: 'OT3-1213', decides: true, not: 'low', line: 'web flame glow = true', what: 'fire is orange with a yellow heart and brighter than what it lights; before, it is pale and pinkish',
    scenes: [
      { name: 'fire-night', ...CAMPFIRE, pitch: 4, hour: 1, weather: 'clear', region: GL, frames: 3, what: 'the campfire of Zainab Camp at 1:00, three frames: orange rim, yellow heart, no flat white or pink patch, no halo over half of the tent; smoke and the tent as before' },
      { name: 'fire-noon', ...CAMPFIRE, pitch: 4, hour: 12, weather: 'clear', region: GL, frames: 3, what: 'the same at noon: the fire still shows, and is not redder than fire' },
    ],
  },
  flamebreath: {
    ticket: 'OT3-1240', decides: true, line: 'web flame breath = true', what: 'a flame grows brighter and darker with the light it throws on the ground, by a tenth; before, the ground flickers and the flame does not',
    scenes: [
      { name: 'breath-night', ...CAMPFIRE, pitch: 4, hour: 1, weather: 'clear', region: GL, frames: 3, clip: 12, what: 'the campfire of Zainab Camp at 1:00, a film of twelve seconds: fire and ground swell and sink together; no pumping, no jump, the smoke as before' },
    ],
  },
  waterhue: {
    ticket: 'OT3-3643', decides: true, not: 'low', line: 'web water hue = true', what: 'in the red light of an ash or blight storm and of a sunset the shallows are as red-brown as the shore; before, they are a teal strip, and fish are turquoise',
    scenes: [
      { name: 'hue-storm', ...POINT, yaw: 210, pitch: 12, hour: 12, weather: 'ash', region: BC, what: 'Seyda Neen, the point past the docks in an ash storm at noon, where the strip was seen: is it gone, and is the shallow floor not brighter than the shore beside it' },
      { name: 'hue-blight', ...POINT, yaw: 240, pitch: 24, hour: 12, weather: 'blight', region: BC, what: 'the same point in a (made) blight storm, down at the waterline' },
      { name: 'hue-dusk', ...BEACH, yaw: 180, pitch: 14, hour: 18.5, weather: 'clear', region: BC, what: 'the beach west of Seyda Neen under a clear sky at 18:30: does the sea still look like water, and not like mud' },
      { name: 'hue-dawn', ...BEACH, yaw: 180, pitch: 14, hour: 7, weather: 'clear', region: BC, what: 'the same beach at 7:00, where the light is nearly half way to red: a little greyer, not mud' },
      { name: 'hue-noon', ...POINT, yaw: 240, pitch: 24, hour: 12, weather: 'clear', region: BC, what: 'the point under a clear sky at noon: no difference expected' },
    ],
  },
  ripplebody: {
    ticket: 'OT3-1196', decides: true, line: 'web ripple bodies = true', what: 'the rings on the water fit the body and its speed: wide ones round a big creature, small ones round a rat or where an arrow falls in, weak ones round somebody who stands; before, all are alike, 34 cm across and as strong for one who stands as for one who runs',
    scenes: [
      { name: 'ring-stand', sea: true, ...WADE, pitch: 30, hour: 12, weather: 'clear', region: BC, frames: 3, clip: 6, what: 'knee-deep beside the docks of Seyda Neen, standing still: weaker rings go out from the feet than before' },
      { name: 'ring-run', sea: true, wade: 700, ...WADE, pitch: 30, hour: 12, weather: 'clear', region: BC, frames: 3, what: 'the same place right after a run of some 2 m out and back: the wake ahead is broader and as strong as before. Does it still look like water, not like a bowl' },
    ],
  },
  whitewater: {
    ticket: 'OT3-1264', decides: true, not: 'low', line: 'web white water = true', what: 'waterfalls are lit as water: the side away from the sun is no longer as dark as the wall behind it, and the streaks glint as they fall; before, a fall takes the light like stone (it moves: three frames 0.7 s apart, and a clip)',
    scenes: [
      { name: 'white-sun', ...EASTFALL, pitch: 8, hour: 9, weather: 'clear', frames: 3, clip: 8, what: 'Vivec, a fall on the east side of the Telvanni canton in the morning sun: glints that run down with the streaks; it must not blink, and not be much brighter as a whole than before' },
      { name: 'white-shade', ...EASTFALL, pitch: 8, hour: 16, weather: 'clear', frames: 3, what: 'the same fall in the afternoon, in the shade of the canton: up to twice as bright as before, still clearly in the shade, never glowing' },
      { name: 'white-north', ...NORTHFALL, pitch: 0, hour: 12, weather: 'clear', frames: 3, what: 'Vivec, a fall on the north side of the Foreign Quarter at noon, the sun along it' },
      { name: 'white-night', ...NORTHFALL, pitch: 0, hour: 0, weather: 'clear', frames: 3, what: 'the fall on the north side at midnight: a little moonlight in it, it must not shine' },
      { name: 'white-rain', ...EASTFALL, pitch: 8, hour: 12, weather: 'rain', frames: 3, what: 'the first fall in rain: no sun, so no difference to speak of' },
    ],
  },
  fallfoam: {
    ticket: 'OT3-1257', decides: true, not: 'low', line: 'web fall foam = true', what: 'the water is white and churned where a waterfall lands, a patch some 2.5 m across that runs outward; before, the sheet ends at the water without a mark (it moves: three frames 0.7 s apart, and a clip)',
    scenes: [
      { name: 'foam-sun', ...EASTFALL, pitch: 24, hour: 9, weather: 'clear', frames: 3, clip: 8, what: 'Vivec, down at the foot of a fall on the east side of the Telvanni canton, in the morning sun: froth, whole in the middle and in flecks at the rim; it must sit under the sheet, have no round edge and no beat to it' },
      { name: 'foam-shade', ...EASTFALL, pitch: 24, hour: 16, weather: 'clear', frames: 3, what: 'the same in the afternoon, in the shade of the canton: grey, not white' },
      { name: 'foam-far', ...EASTFALL, pitch: 4, hour: 9, weather: 'clear', frames: 3, what: 'the same place, straight ahead: the feet of the falls beyond in one picture, small pale strips' },
      { name: 'foam-north', ...NORTHFALL, pitch: 18, hour: 12, weather: 'clear', frames: 3, what: 'the foot of a fall on the north side of the Foreign Quarter at noon, from the shallows close by' },
      { name: 'foam-fall-night', ...EASTFALL, pitch: 24, hour: 0, weather: 'clear', frames: 3, what: 'the first place at midnight: it must not shine' },
      { name: 'foam-rain', ...EASTFALL, pitch: 24, hour: 12, weather: 'rain', frames: 3, what: 'the same in rain, among the rings of the drops' },
    ],
  },
  fallripple: {
    ticket: 'OT3-1248', decides: true, line: 'web fall ripples = true', what: 'rings go out over the canal from the foot of a waterfall; before, the water there is as smooth as anywhere (it moves: three frames 0.7 s apart, and a clip)',
    scenes: [
      { name: 'fallring-sun', ...EASTFALL, pitch: 24, hour: 9, weather: 'clear', frames: 3, clip: 8, what: 'Vivec, down at the foot of a fall on the east side of the Telvanni canton, in the morning sun: restless water that spreads toward the eye; no beat to it, no bowl, nothing square at the edge of the ringed part' },
      { name: 'fallring-shade', ...EASTFALL, pitch: 14, hour: 16, weather: 'clear', frames: 3, what: 'the same in the afternoon shade, flatter: do the rings show in the mirrored sky' },
      { name: 'fallring-north', ...NORTHFALL, pitch: 18, hour: 12, weather: 'clear', frames: 3, what: 'the foot of a fall on the north side of the Foreign Quarter at noon, from the shallows close by' },
      { name: 'fallring-rain', ...EASTFALL, pitch: 24, hour: 12, weather: 'rain', frames: 3, what: 'the first place in rain: the rings of the drops go on, over the larger ones of the fall' },
    ],
  },
  fallspeed: {
    ticket: 'OT3-1274', decides: true, line: 'mesh fall speed = true', what: 'the water of a fall turns over the lip slowly and gathers speed, its streaks longer toward the foot; before, it bolts over the lip and slows down below it. ONLY THE FILM SHOWS IT: play both clips; in the pictures only the length of the streaks differs',
    scenes: [
      { name: 'speed-tall', x: -78300, y: 143435, z: 700, yaw: 270, pitch: 0, hour: 12, weather: 'clear', region: WG, frames: 3, clip: 12, what: 'the West Gash, a tall fall in the hills (cell -10,17), 600 units before it: from a slow edge to a fast foot, no jerk at any height' },
      { name: 'speed-east', ...EASTFALL, pitch: 8, hour: 9, weather: 'clear', frames: 3, clip: 12, what: 'Vivec, a low fall on the east side of the Telvanni canton: the same in little; the streaks at the foot must not look smeared' },
    ],
  },
  bodysplash: {
    ticket: 'OT3-1207', decides: true, line: 'web body splash = true', what: 'water flies up, and foam stays for a moment, where somebody falls into the water; before, only rings go out. The splash is in the films, the stills are from before the fall and must look the same',
    scenes: [
      { name: 'splash-noon', sea: true, fall: 200, ...WADE, pitch: 35, hour: 12, weather: 'clear', region: BC, clip: 6, what: 'the player is let fall from 3 m into the shallow water beside the docks of Seyda Neen and looks down at it' },
      { name: 'splash-night', sea: true, fall: 200, ...WADE, pitch: 35, hour: 0, weather: 'clear', region: BC, clip: 6, what: 'the same at midnight: the drops and the foam are no brighter than the water round them' },
      { name: 'splash-low', sea: true, fall: 0, ...WADE, pitch: 35, hour: 12, weather: 'clear', region: BC, clip: 6, what: 'lifted no higher than the surface: no splash on either side' },
    ],
  },
  wakefoam: {
    ticket: 'OT3-1215', decides: true, line: 'web wake foam = true', what: 'a trail of foam lies on the water for a second and a half behind who wades or swims; before, only rings, and none at all more than 15 m from the eye',
    scenes: [
      { name: 'foam-stand', sea: true, ...WADE, pitch: 30, hour: 12, weather: 'clear', region: BC, frames: 2, what: 'knee-deep beside the docks of Seyda Neen, standing still: no foam, no difference expected' },
      { name: 'foam-run', sea: true, wade: 700, ...WADE, pitch: 30, hour: 12, weather: 'clear', region: BC, frames: 3, what: 'the same place right after a run out and back: foam on the way ahead, broken up, not a row of rings' },
      { name: 'foam-night', sea: true, wade: 700, ...WADE, pitch: 30, hour: 0, weather: 'clear', region: BC, frames: 3, what: 'the same at midnight: the foam is no brighter than the night' },
    ],
  },
  watercut: { // the pictures must be ALIKE: what is saved is drawn where the water covers it
    ticket: 'OT3-2486', decides: true, line: 'web refraction sky = false', what: 'a saving: before and after must look the same (the sky is no longer drawn under the water). Water moves: hold the difference against that of the two frames of one side',
    scenes: [
      { name: 'watercut-shore', ...POINT, yaw: 240, pitch: 24, hour: 12, weather: 'clear', region: BC, frames: 2, what: 'Seyda Neen, the point past the docks: down at the waterline, where a thin line would show' },
      { name: 'watercut-bank', ...BANK, yaw: 210, pitch: 16, hour: 12, weather: 'clear', region: BC, frames: 2, what: 'the bank east of the docks, a long shallow shelf' },
      { name: 'watercut-lowsun', ...POINT, yaw: 270, pitch: 2, hour: 19, weather: 'clear', region: BC, frames: 2, what: 'west out to sea with the sun low: no floor under the far water, up to the edge of the drawn land' },
      { name: 'watercut-night', ...from('bay'), hour: 0, weather: 'clear', region: BC, frames: 2, what: 'the bay at midnight, when the sky is 10 to 12 draws' },
    ],
  },
  refrdist: { // the pictures must be ALIKE: what is left out lies under the water's own colour
    ticket: 'OT3-1529', decides: true, line: 'web refraction distance = 8192', off: 'web refraction distance = 0', what: 'a saving: before and after must look the same (the sea floor and the feet of far coasts are drawn under the water to 8,192 units only, further from a height). Look at the far water: is any patch of it darker, lighter or bluer than before, and does a far shore stand on a hard line. Water moves: hold the difference against that of the two frames of one side',
    scenes: [
      { name: 'refrdist-sea', sea: true, ...POINT, yaw: 210, pitch: 5, hour: 12, weather: 'clear', region: BC, frames: 2, what: 'Seyda Neen, the point past the docks: the open sea from near the surface to the horizon' },
      { name: 'refrdist-bank', ...BANK, yaw: 210, pitch: 16, hour: 12, weather: 'clear', region: BC, frames: 2, what: 'the bank east of the docks, a long shallow shelf: the near floor is as before' },
      { name: 'refrdist-shelf', ...BANK, yaw: 210, pitch: 4, hour: 12, weather: 'clear', region: BC, frames: 2, what: 'the same shelf along the water: pale shallows far off keep their tint and their soft waterline. By hand: once more with ?shore=0, and turn on the spot, nothing under the water may come and go at the edges' },
      { name: 'refrdist-height', ...HEIGHT, yaw: 240, pitch: 6, hour: 12, weather: 'clear', region: BC, frames: 2, what: 'the control, 2,600 up on the hills west of Seyda Neen: from here nothing is cut before 41,600 units' },
      { name: 'refrdist-hill', ...from('hill-coast'), hour: 12, weather: 'clear', region: AI, frames: 2, what: 'from the hill, south-west over the bay of Seyda Neen: shallow water a long way off, seen from above, the hardest case' },
      { name: 'refrdist-vivec', x: 36541.8, y: -88450.2, z: 1900, yaw: 180, pitch: 3, hour: 12, weather: 'clear', region: AI, frames: 2, what: 'Vivec from a walkway to the south: the feet of the far cantons in the water' },
      { name: 'refrdist-run', x: 30592, y: -73136, z: 800, yaw: 180, pitch: 0, hour: 12, weather: 'clear', region: AI, frames: 3, clip: 12, run: 16000, what: 'a run south along the shore towards Vivec (nobody has stood there yet): no patch of the far water may change its colour on the way' },
    ],
  },
  groundpass: { // `made`: land takes the normal maps of its ground when it is built, so it is left and entered again
    ticket: 'OT3-1073', decides: true, made: true, base: '&genframems=200', line: 'web ground one pass = true', what: 'a saving: the ground near the player is drawn once, not once per texture. Before and after must look the same but for a little relief where two textures meet. Look for a hard line, a black or a flat patch in the ground; what counts is the time a frame takes and the draws',
    scenes: [
      { name: 'pass-street', ...from('balmora-street'), hour: 12, weather: 'clear', region: WG, what: 'down a street of Balmora, stone and earth' },
      { name: 'pass-gate', x: 19715, y: 38795, z: 1369, yaw: 180, pitch: 12, hour: 12, weather: 'clear', region: ASH, what: 'Ghostgate, the ash ground of the court' },
      { name: 'pass-start', ...SPAWN, yaw: 93.6, pitch: 12, hour: 12, weather: 'clear', region: BC, what: 'Seyda Neen, the ground at the start: moss, mud and the road' },
      { name: 'pass-low', ...SPAWN, yaw: 93.6, pitch: 12, hour: 17.5, weather: 'clear', region: BC, what: 'the same under a low sun, which shows every relief' },
    ],
  },
  lowfog: {
    ticket: 'OT3-2742', decides: true, only: 'low', line: 'web early fog start = 0.4', what: 'low only: the fog of clear and light weather starts at 3,277 units, not at 6,144, so hills and trees fade over a distance and do not stand in a white wall',
    scenes: [
      { name: 'lowfog-street', ...from('street'), hour: 12, weather: 'clear', region: BC, what: 'Seyda Neen down the street: the hills behind the huts and the mushroom trees' },
      { name: 'lowfog-coast', ...from('hill-coast'), hour: 12, weather: 'clear', region: AI, what: 'from the hill, south-west over Seyda Neen and the Bitter Coast' },
      { name: 'lowfog-balmora', ...from('balmora-street'), hour: 12, weather: 'clear', region: WG, what: 'Balmora down the street: the far roofs and the mountain behind them; the near walls must not look washed out' },
      { name: 'lowfog-cloudy', x: -16779, y: -67673, z: 460, yaw: 105, pitch: 2, hour: 12, weather: 'cloudy', region: BC, what: 'from the rise west of Seyda Neen over the village in cloudy weather, six of ten rolls of the weather there and the sky the opening script sets: its fog is nearly white' },
      { name: 'lowfog-rain', ...from('street'), hour: 12, weather: 'rain', region: BC, what: 'the street in rain, no clearer than under a clear sky' },
      { name: 'lowfog-fog', ...from('street'), hour: 12, weather: 'foggy', region: BC, what: 'the control: thick fog, which must stay alike' },
    ],
  },
  worldedge: {
    ticket: 'OT3-3672', decides: true, base: '&rs=0.75', line: 'web world edges = true', what: 'the world drawn with three quarters of the points each way, as for a slow card (both pictures have ?rs=0.75): edges smoothed before the picture is enlarged, not after. Cut a roof line out at 1:1 on both: finer, not softer, steps are the good side',
    scenes: [
      { name: 'worldedge-roofs', x: -21319, y: -18232, z: 1300, yaw: -5, pitch: 14, hour: 12, weather: 'clear', region: WG, what: 'Balmora from the strider port: the long roof lines and the canal walls' },
      { name: 'worldedge-fence', ...from('street'), hour: 12, weather: 'clear', region: BC, what: 'Seyda Neen down the street: the fence, the lamp posts and the eaves against the sky' },
      { name: 'worldedge-leaves', ...from('bctree-near'), hour: 12, weather: 'clear', region: BC, what: 'up into a Bitter Coast tree: leaves against the sky' },
    ],
  },
  stormfog: { // medium and high have the haze: their ash-noon (look ashnight) is what low's should come near
    ticket: 'OT3-1197', decides: true, only: 'low', line: 'web storm fog = true', what: 'low (and built-in graphics): in ash, blight, blizzard and fog the fog thickens from near by (fog and blizzard from the eye, ash from 9 m, blight from 7); before, the air is clear and then closes like a wall',
    scenes: [
      { name: 'stormfog-ash', ...ALDRUHN, yaw: -80.2, pitch: 3, hour: 12, sky: true, weather: 'ash', region: ASH, frames: 3, what: "Ald'ruhn down the street in an ash storm: near walls a little brown, far ones more, no line where the fog begins; can one still find the way" },
      { name: 'stormfog-blight', ...ALDRUHN, yaw: -80.2, pitch: 3, hour: 12, sky: true, weather: 'blight', region: ASH, frames: 3, what: 'the same in the blight, which closes at 1,966 units' },
      { name: 'stormfog-bliz', ...SNOW, yaw: 90, pitch: 0, hour: 12, weather: 'blizzard', region: IP, frames: 3, what: 'Solstheim in a blizzard: the smallest difference of the four' },
      { name: 'stormfog-fog', ...from('street'), hour: 12, weather: 'foggy', region: BC, what: 'Seyda Neen down the street in fog: the huts at 10 to 30 m stand in it, not before it; is a person 15 m away still easy to see' },
      { name: 'stormfog-rain', ...from('street'), hour: 12, weather: 'rain', region: BC, what: 'the control: rain, which must stay alike' },
    ],
  },
  // Beside lowsky, which it needs: on in both pictures of a pair.
  lownight: {
    ticket: 'OT3-3778', decides: true, base: '&lowsky=1', line: 'web low night = true', what: 'a clear night is as dim as in the original, on every tier; before, the ground has at 23:00 one and two thirds of its moonlight, and snow is a strong blue. Is it still a night one can play in?',
    scenes: [
      { name: 'lownight-snow', ...SNOW, yaw: 135, pitch: 4, hour: 23, weather: 'clear', region: IP, what: 'open snow on Solstheim at 23:00: the blue of a night, not of a lamp' },
      { name: 'lownight-street', ...from('street'), hour: 23, weather: 'clear', region: BC, what: 'Seyda Neen down the street at 23:00: can one see the way and the people between the lamps' },
      { name: 'lownight-wild', ...from('isles-trees'), hour: 21, weather: 'clear', region: AI, what: 'the Ascadian Isles without a lamp at 21:00, the darkest hour of the original. Low: a little lighter than before; medium and high: no difference' },
      { name: 'lownight-nightfall', ...from('street'), hour: 20.5, weather: 'clear', region: BC, what: 'the street at 20:30, for low: its light is level at 20:00 and rises within a minute, now to 0.26 of its colour and before to 0.11. Too light just after nightfall? Medium and high: no difference' },
      { name: 'lownight-one', ...from('street'), hour: 1, weather: 'clear', region: BC, what: 'the street at 1:00, when the original is lightest as well: a fifth of the moonlight less' },
      { name: 'lownight-rain', ...from('street'), hour: 23, weather: 'rain', region: BC, what: 'the control: rain at 23:00, which must stay alike' },
    ],
  },
  treeshade: { // asked for by name: its scenes have trees that bend, and no other look may move the light in them
    ticket: 'OT3-1275', decides: true, asked: true, not: 'low', line: 'web tree shade = true', what: 'the round dark spot the game paints on the ground under a tree no longer lies in full sunshine beside the tree\'s real shadow; in the shadow, under clouds and far away the ground stays as it is. Look for ground that is too bright right at a trunk, a light ring round a tree, an edge between two pieces of land',
    scenes: [
      { name: 'treeshade-lone', ...LONE, hour: 9, weather: 'clear', region: AI, what: 'Ascadian Isles, one tree on open ground at 9:00, 1,330 units ahead: before, a dark spot under it and the shadow beside it; after, the shadow and a faint spot' },
      { name: 'treeshade-lone-late', ...LONE, hour: 15.5, weather: 'clear', region: AI, what: 'the same at 15:30, the shadow on the other side' },
      { name: 'treeshade-lone-noon', ...LONE, hour: 12, weather: 'clear', region: AI, what: 'the same at noon: the shadow lies on the spot, hardly a difference' },
      { name: 'treeshade-lone-grey', ...LONE, hour: 9, weather: 'overcast', region: AI, what: 'the control: under clouds nothing throws a shadow, both pictures must be alike' },
      { name: 'treeshade-lone-night', ...LONE, hour: 23, weather: 'clear', region: AI, what: 'the same at 23:00: no light spots under the trees' },
      { name: 'treeshade-hill', ...from('isles-trees'), hour: 9, weather: 'clear', region: AI, what: 'the hillside north of the saltrice paddy at 9:00: many trees, their spots and shadows across each other' },
      { name: 'treeshade-hill-walk', ...from('isles-trees'), hour: 9, weather: 'clear', region: AI, frames: 3, clip: 6, run: 3000, what: 'the same while running up to them: the spots go as the shadows come, without an edge that moves along' },
      { name: 'treeshade-coast', ...from('bc-ferns'), hour: 9, weather: 'clear', region: BC, what: 'the Bitter Coast, dense and dark: it must stay a dark wood' },
    ],
  },
  wetshade: { // both sides have the painted shade told apart (`base`): without it this look has nothing to go by
    ticket: 'OT3-1278', decides: true, asked: true, not: 'low', base: '&treeshade=1', line: 'web wet tree shade = true', what: 'in rain the ground under a tree no longer shines as if the open sky were over it; the open ground beside it keeps its shine. Look for black holes under the trees, a hard rim round them',
    scenes: [
      { name: 'wetshade-lone-dry', ...LONE, hour: 12, weather: 'clear', region: AI, what: 'the control: the same tree on dry ground at noon, hardly a difference' },
      { name: 'wetshade-lone', ...LONE, hour: 12, weather: 'rain', region: AI, what: 'Ascadian Isles, one tree on open ground in rain at noon: a duller round under it' },
      { name: 'wetshade-under', x: 29598, y: -54770, z: 1400, yaw: 0, pitch: 8, hour: 12, weather: 'rain', region: AI, what: 'the same from the rim of the crown, 400 units from the trunk, seen flat, where wet ground shines most' },
      { name: 'wetshade-hill', ...from('isles-trees'), hour: 12, weather: 'rain', region: AI, what: 'the hillside north of the saltrice paddy in rain' },
      { name: 'wetshade-coast', ...from('bc-ferns'), hour: 12, weather: 'rain', region: BC, what: 'the Bitter Coast in rain, where most of the ground lies under trees: is it still wet' },
    ],
  },
  rimwind: { // the soft rim with plants that bend, which medium and high have only for ?wind=1: the rim must stay on its leaf
    ticket: 'OT3-3651', decides: true, asked: true, not: 'low', base: '&wind=1', switches: { softrim: 'web soft rim = true' }, what: 'the soft rim of leaves that bend in a storm (both sides have ?wind=1): the rim goes with the leaf, nothing flickers. For the film; the leaves stand differently in every still',
    scenes: [
      { name: 'rimwind-under', ...from('bctree-near'), hour: 12, weather: 'thunder', region: BC, frames: 3, clip: 6, what: 'the Bitter Coast, up into the leaves of one tree from 5 m in a thunderstorm' },
    ],
  },
  grainfar: { // asked for by name, for a run of every look has the grain itself off; never in one run with `grain`, whose BEFORE would have it on
    ticket: 'OT3-3650', decides: true, asked: true, not: 'low', base: '&grain=1', line: 'web far grain = true', what: 'the ground 5 to 13 m ahead is as sharp as that at the feet; before, a smeared band lies across the middle of the picture. Look for glitter and crawling while one walks (the films), small copies in a row, an edge at 13 m',
    scenes: [
      { name: 'grainfar-rise', ...RISE, hour: 12, weather: 'clear', region: BC, what: 'the rise west of Seyda Neen, straight ahead at noon: no smeared band between the feet and the village' },
      { name: 'grainfar-rise-walk', ...RISE, hour: 12, weather: 'clear', region: BC, frames: 3, clip: 6, run: 3000, what: 'the same on the move: three frames and a film. Calm ground, no sparkling points' },
      { name: 'grainfar-rise-low', ...RISE, hour: 7.5, weather: 'clear', region: BC, what: 'the same with the low sun of 7:30 ahead' },
      { name: 'grainfar-rise-low-walk', ...RISE, hour: 7.5, weather: 'clear', region: BC, frames: 3, clip: 6, run: 3000, what: 'the same on the move in the low sun, where glitter would show first' },
      { name: 'grainfar-isles', ...from('isles-paddy'), pitch: 2, hour: 12, weather: 'clear', region: AI, what: 'Ascadian Isles, the open field by the paddy at noon' },
      { name: 'grainfar-isles-walk', ...from('isles-paddy'), pitch: 2, hour: 12, weather: 'clear', region: AI, frames: 3, clip: 6, run: 3000, what: 'the same on the move: nothing crawls' },
      { name: 'grainfar-pier', ...PIER, hour: 12, weather: 'clear', region: BC, what: 'along the pier of Seyda Neen: its planks are meshes, which gain too' },
      { name: 'grainfar-street', ...from('balmora-street'), hour: 12, weather: 'clear', region: WG, what: 'Balmora down the street: ground and the long walls beside it, seen at a flat angle' },
    ],
  },
  together: { // the looks the maintainer answers one by one, all at once: `switches` in place of the look's own
    ticket: 'OT3-2742, OT3-1253, OT3-2529', only: 'low', switches: { lowfog: 'web early fog start = 0.4', wind: 'web wind sway = true', daycolour: 'web day colour = true' },
    what: 'low only: the earlier haze, the wind in the plants and the stronger colours, all three on against all three off. Each has a pair of its own; here: do they still look like one picture',
    // Open ground in the hills north of Seyda Neen (cell -3,-8): grass, a fern and four trees at 700 to 1,700 units, ridge behind ridge to 8,100.
    scenes: [
      { name: 'together-clear', x: -16896, y: -59872, z: 900, yaw: 315, pitch: -6, hour: 12, weather: 'clear', region: BC, clip: 8, what: 'the hills north of Seyda Neen, north-west under a clear sky' },
      { name: 'together-cloudy', x: -16896, y: -59872, z: 900, yaw: 315, pitch: -6, hour: 12, weather: 'cloudy', region: BC, clip: 8, what: 'the same in cloudy weather, six of ten rolls there: whiter haze, twice the wind' },
    ],
  },
  // Two looks that are on for medium and high since the release and have no row in the page's look table (their switches stand with the water and the
  // materials). `not`: low has neither. `asked`: only when OUTDOOR_LOOKS or OUTDOOR_SCENES names them, or every other client of a run
  // would have them off. The rain last: ground that got wet dries over three minutes, and would be wet in a dry scene after it.
  caustics: {
    ticket: 'OT3-1315', asked: true, not: 'low', line: 'web caustics = true', what: 'the sun plays on the shallow floor, seen from above the water (it moves: two frames 0.7 s apart)',
    scenes: [
      { name: 'caustics-point', ...POINT, yaw: 240, pitch: 24, hour: 12, weather: 'clear', region: BC, frames: 2, what: 'Seyda Neen, the point past the docks: down at the waterline' },
      { name: 'caustics-bank', ...BANK, yaw: 210, pitch: 16, hour: 12, weather: 'clear', region: BC, frames: 2, what: 'the bank east of the docks, a long shallow shelf: a net of light on the floor, not on the surface; not brighter than the sand beside it' },
      { name: 'caustics-vivec', x: 46320, y: -78727, z: 200, yaw: 195, pitch: 20, hour: 12, weather: 'clear', region: AI, frames: 2, what: 'the north shore before Vivec, clearer water: the same' },
    ],
  },
  wet: {
    ticket: 'OT3-1216', asked: true, not: 'low', line: 'pbr wetness = true', what: 'in rain, ground, stone, wood and cloth that face up get darker and shine',
    scenes: [
      { name: 'wet-balmora', ...from('balmora-street'), hour: 12, weather: 'rain', region: WG, what: 'Balmora down the street in rain: wet, not varnished' },
      { name: 'wet-street', ...from('street'), hour: 12, weather: 'rain', region: BC, what: 'Seyda Neen down the street in rain: earth, planks and roofs' },
      { name: 'wet-awning', ...AWNING, yaw: 135, pitch: 20, hour: 12, weather: 'rain', region: BC, what: 'Hla Oad, under the awning of a hut: known fault, the ground under the roof is as wet as outside (OT3-1238); how much does it show' },
    ],
  },
  cloudyday: { // the weather a newcomer meets most, as mid and high draw it: `daycolour` was only ever paired under a clear sky (s2005)
    ticket: 'OT3-2529', switches: { daycolour: 'web day colour = true' },
    what: 'open country at noon, clear and cloudy, without and with the stronger colours (on since 2026-12-23): is the haze too white under clouds, does it glare?',
    scenes: [
      { name: 'cloudyday-clear', x: -16896, y: -59872, z: 900, yaw: 315, pitch: -6, hour: 12, weather: 'clear', region: BC, what: 'the hills north of Seyda Neen, north-west under a clear sky' },
      { name: 'cloudyday-cloudy', x: -16896, y: -59872, z: 900, yaw: 315, pitch: -6, hour: 12, weather: 'cloudy', region: BC, what: 'the same in cloudy weather, six of ten rolls there' },
    ],
  },
  rainlite: {
    ticket: 'OT3-2503', only: 'low', line: 'rain ripple detail = 1', what: 'low only: fewer drop rings on the water in rain (OpenMW\'s own default), for about 7 ms less graphics time on a UHD 620 when half the screen is sea (computed)',
    scenes: [
      { name: 'rain-shore', sea: true, ...POINT, yaw: 240, pitch: 24, hour: 12, weather: 'rain', region: BC, frames: 3, what: 'Seyda Neen, the point past the docks in rain: down at the rings close by; three frames 0.7 s apart' },
      { name: 'rain-sea', sea: true, ...POINT, yaw: 210, pitch: 5, hour: 12, weather: 'rain', region: BC, frames: 3, what: 'the same place out over the open sea in rain' },
    ],
  },
  rainmid: {
    ticket: 'OT3-3601', asked: true, not: 'low', switches: { rainlite: 'rain ripple detail = 1' }, what: 'medium and high: two grids of drop rings in place of five, as low has them; meant for built-in graphics. May the sea look less rained on there',
    scenes: [
      { name: 'rainmid-shore', sea: true, ...POINT, yaw: 240, pitch: 24, hour: 12, weather: 'rain', region: BC, frames: 3, what: 'Seyda Neen, the point past the docks in rain: down at the rings close by; three frames 0.7 s apart' },
      { name: 'rainmid-sea', sea: true, ...POINT, yaw: 210, pitch: 5, hour: 12, weather: 'rain', region: BC, frames: 3, what: 'the same place out over the open sea in rain' },
    ],
  },
  seastate: {
    ticket: 'OT3-2066', line: { mid: 'web sea state = 2', high: 'web sea state = 2', low: 'web sea state = 1' }, off: 'web sea state = 0',
    what: 'the open sea follows the wind (flat water in fog, taller and faster waves in a storm) and keeps its waves in the distance',
    scenes: [
      { name: 'sea-storm', sea: true, ...POINT, yaw: 210, pitch: 5, hour: 12, weather: 'thunder', region: BC, frames: 3, clip: 6, what: 'Seyda Neen, the point past the docks: open sea in a thunderstorm; three frames 0.7 s apart' },
      { name: 'sea-ashwind', sea: true, ...POINT, yaw: 210, pitch: 12, hour: 12, weather: 'ash', region: BC, frames: 3, what: 'the same place looking a little down, in the wind of an ash storm (the strongest sea)' },
      { name: 'sea-clear', sea: true, ...POINT, yaw: 210, pitch: 5, hour: 12, weather: 'clear', region: BC, what: 'the same place at noon under a clear sky: near today\'s sea close by, waves kept further out' },
      { name: 'sea-far', ...HEIGHT, yaw: 210, pitch: 6, hour: 12, weather: 'clear', region: BC, what: 'from the top of the coast hills west of Seyda Neen: the far sea' },
      { name: 'sea-fog', sea: true, ...POINT, yaw: 210, pitch: 5, hour: 12, weather: 'foggy', region: BC, what: 'the same place in fog, no wind: the flattest sea' },
    ],
  },
  stars: {
    ticket: 'OT3-2068', line: 'web star field = true', what: 'many small stars and a faint Milky Way on clear nights',
    scenes: [
      { name: 'stars-way', ...SPAWN, yaw: -142.6, pitch: -36, hour: 0, weather: 'clear', region: BC, sky: true, what: 'Seyda Neen at midnight, up along the Milky Way' },
      { name: 'stars-sea', ...POINT, yaw: 210, pitch: -14, hour: 0, weather: 'clear', region: BC, sky: true, what: 'over the sea at midnight: stars down to the horizon' },
      { name: 'stars-dusk', ...POINT, yaw: 210, pitch: -14, hour: 20.5, weather: 'clear', region: BC, sky: true, what: 'the same at 20:30, as they come out' },
      { name: 'stars-cloudy', ...SPAWN, yaw: -142.6, pitch: -36, hour: 0, weather: 'overcast', region: BC, sky: true, what: 'midnight under an overcast sky: no stars, in both' },
    ],
  },
  // Waits for a yes and is off, but its switches hold `stars`, which is on for medium and high: so not among the first. Left there are no small stars on any
  // tier. With OUTDOOR_LOOKS=stars,starlite on medium the rights of both looks show the same sky, worked out in every pixel and as a mesh: they must be alike.
  starlite: {
    ticket: 'OT3-3716', switches: { stars: 'web star field = true', starlite: 'web star quads = true' }, what: 'the small stars and the Milky Way drawn as one light mesh, so that low can have them',
    scenes: [
      { name: 'starlite-way', ...SPAWN, yaw: -142.6, pitch: -36, hour: 0, weather: 'clear', region: BC, sky: true, what: 'as stars-way: Seyda Neen at midnight, up along the Milky Way; fine points, no small squares, no net of triangles in the band' },
      { name: 'starlite-sea', ...POINT, yaw: 210, pitch: -14, hour: 0, weather: 'clear', region: BC, sky: true, what: 'as stars-sea: over the sea at midnight, fading out towards the horizon' },
      { name: 'starlite-dusk', ...POINT, yaw: 210, pitch: -14, hour: 20.5, weather: 'clear', region: BC, sky: true, what: 'as stars-dusk: at 20:30, as they come out' },
      { name: 'starlite-cloudy', ...SPAWN, yaw: -142.6, pitch: -36, hour: 0, weather: 'overcast', region: BC, sky: true, what: 'as stars-cloudy: midnight under an overcast sky, no stars in both' },
    ],
  },
  distland: {
    ticket: 'OT3-2065', line: 'composite map resolution = 1024', off: 'composite map resolution = 512', what: 'sharper distant ground, distant hills with more shape, small distant objects kept longer (high tier)',
    scenes: [
      { name: 'far-isles', ...from('hill-isles'), hour: 12, weather: 'clear', region: AI, what: 'from the hill near Seyda Neen, east over the Ascadian Isles' },
      { name: 'far-coast', ...from('hill-coast'), hour: 12, weather: 'clear', region: AI, what: 'from the hill, south-west over Seyda Neen and the Bitter Coast' },
      { name: 'far-ash', ...from('ash-vista'), hour: 12, weather: 'clear', region: ASH, what: 'from the slope of Red Mountain west over the Ashlands' },
      { name: 'far-street', ...from('inland'), hour: 12, weather: 'clear', region: BC, what: 'from the Seyda Neen street inland to the horizon' },
    ],
  },
  smaa: {
    ticket: 'OT3-2069', line: 'web smaa = true', what: 'roof lines, posts, branches and hair without stairs (high tier; before = the pass the game has today). Open the pictures at full size and look along the edges',
    scenes: [
      { name: 'edge-roofs', x: -21319, y: -18232, z: 1300, yaw: -5, pitch: 14, hour: 12, weather: 'clear', region: WG, what: 'Balmora from the strider port: the long roof lines and the canal walls' },
      { name: 'edge-trees', ...from('isles-trees'), hour: 12, weather: 'clear', region: AI, what: 'the hillside north of the saltrice paddy: branches and leaves against the sky' },
      { name: 'edge-fence', ...from('street'), hour: 12, weather: 'clear', region: BC, what: 'Seyda Neen down the street: the fence, the lamp posts and the eaves against the sky' },
      { name: 'edge-leaves', ...from('bctree-near'), hour: 12, weather: 'clear', region: BC, what: 'up into a Bitter Coast tree: leaves against the sky' },
      { name: 'edge-hair', ...from('coast'), npc: { rec: 'fargoth', distance: 110 }, hour: 12, weather: 'clear', region: BC, what: 'Fargoth from close by: his hair and ears against the sky and the water (he may look another way in the second picture)' },
      { name: 'edge-night', ...from('street'), hour: 23, weather: 'clear', region: BC, what: 'the street again at 23:00: dark roofs against a dark sky' },
    ],
  },
  ownstage: {
    ticket: 'OT3-2064', line: 'object paging script state = true', what: 'a stronghold or Raven Rock is seen from afar only as far as this character has built it (a new character: bare ground, not every stage at once)',
    scenes: [
      { name: 'stage-odai', x: -24295, y: -36772, z: 1700, yaw: 269, pitch: -4, hour: 12, weather: 'clear', region: AI, what: 'from the Ascadian Isles (cell -3,-5) west to the Odai Plateau, 11,300 units: the Hlaalu stronghold no one has built' },
      { name: 'stage-balisra', x: -24241, y: 78992, z: 5700, yaw: 272, pitch: 15, hour: 12, weather: 'clear', region: ASH, what: 'from the hill east of Bal Isra (cell -3,9), 11,300 units: the Redoran stronghold' },
      { name: 'stage-uvirith', x: 85302, y: -707, z: 1100, yaw: 13, pitch: -8, hour: 12, weather: 'clear', region: MM, what: "from the south of Uvirith's Grave (cell 10,-1), 11,000 units: the Telvanni tower" },
    ],
  },
  plume: {
    ticket: 'OT3-1296', line: 'web plume light = true', what: 'chimney smoke takes the light of the hour: dark at night, coloured at sunset, white by day; before, it shines at midnight',
    // From the start of the game to the chimney of the house in the east, 1,290 units: smoke from z 728 to about 1,000.
    scenes: [
      { name: 'plume-midnight', ...SPAWN, yaw: 93.6, pitch: -23, hour: 0, sky: true, weather: 'clear', region: BC, what: 'Seyda Neen, the chimney east of the start, at midnight: the smoke is moonlit, no longer white' },
      { name: 'plume-sunset', ...SPAWN, yaw: 93.6, pitch: -23, hour: 18.5, weather: 'clear', region: BC, what: 'the same at 18:30, the reddest light: the smoke is dimmer and a little warm' },
      { name: 'plume-noon', ...SPAWN, yaw: 93.6, pitch: -23, hour: 12, weather: 'clear', region: BC, what: 'the same at noon: no difference to speak of' },
      { name: 'plume-steam', x: 124416, y: -1550, z: 700, yaw: 352, pitch: 5, hour: 0, sky: true, weather: 'clear', region: MM, what: 'Molag Amur (cell 15,-1), three fumaroles 1,000 to 1,400 units north at midnight: the steam is dark too' },
    ],
  },
  grain: {
    ticket: 'OT3-2213', line: 'web self grain = true', what: 'wood, plaster, stone and soil stay sharp at arm\'s length instead of blurring; nothing changes a few metres away. Look for a small copy of the texture\'s own drawing: there must be none',
    scenes: [
      { name: 'grain-wall', x: -16370, y: -11780, z: 220, yaw: 175.9, pitch: 0, hour: 12, weather: 'clear', region: WG, close: true, what: 'Balmora, a house wall at arm\'s length (86 units, tx_hlaalu_wall2_02 fills the picture)' },
      { name: 'grain-far', ...from('balmora-street'), hour: 12, weather: 'clear', region: WG, what: 'the control: Balmora down the street, where only the nearest wall and ground may differ' },
      { name: 'grain-post', x: -9494, y: -72465, z: 90, yaw: 330, pitch: 5, hour: 12, weather: 'clear', region: BC, close: true, what: 'Seyda Neen docks: a wooden pile at 107 units (tx_wood_wethered)' },
      { name: 'grain-planks', x: -9511, y: -72714, z: 300, yaw: 0, pitch: 55, hour: 12, weather: 'clear', region: BC, close: true, what: 'the planks of the pier at the feet (tx_wood_docks_01)' },
      { name: 'grain-ground', x: -11080, y: -69707, z: 220, yaw: 0, pitch: 55, hour: 12, weather: 'clear', region: BC, close: true, what: 'Seyda Neen, moss at the feet; the border between two pieces of ground (y -69632, half a cell) runs across the middle: no seam' },
    ],
  },
  watercull: { // the pictures must be ALIKE: what is saved is drawn while no water is in view; waterPics= on [telemetry] counts it
    ticket: 'OT3-3577', line: 'web skip unseen pictures = true', off: 'web skip unseen pictures = false', what: 'a saving: before and after must look the same (the mirror and the refraction are no longer drawn while no water is in view). In the film watch the sea as it comes into view: no flash, no old picture in the first moment',
    scenes: [
      { name: 'watercull-ash', ...from('ash-vista'), hour: 12, weather: 'clear', region: ASH, frames: 2, what: 'from the slope of Red Mountain west over the Ashlands: no water in most of these views' },
      { name: 'watercull-aldruhn', ...ALDRUHN, yaw: -80.2, pitch: 3, hour: 12, weather: 'clear', region: ASH, frames: 2, what: "Ald'ruhn down the street: no water far and wide (waterPics= on [telemetry] should say 0 drawn)" },
      { name: 'watercull-shore', ...POINT, yaw: 240, pitch: 5, hour: 12, weather: 'clear', region: BC, frames: 2, what: 'the control, Seyda Neen, the point past the docks: the open sea to the horizon, nothing may be saved' },
      { name: 'watercull-height', ...HEIGHT, yaw: 240, pitch: 6, hour: 12, weather: 'clear', region: BC, frames: 2, what: 'from the hills west of Seyda Neen, 2,600 up: far below half the picture is sea, to its last edge' },
      { name: 'watercull-comes', ...BEACH, y: -72600, z: 1200, yaw: 180, pitch: 0, hour: 12, weather: 'clear', region: BC, frames: 3, clip: 10, run: 6000, what: 'a run south to the beach west of Seyda Neen (nobody has stood there yet): the sea comes into view on the way' },
    ],
  },
  relief: {
    ticket: 'OT3-2511', made: true, base: '&genframems=200', line: 'web new relief = true', what: 'paint is no longer taken for depth: house walls lie flat, stones stand out of their joints, the face of a stone is calm. Look for a wall that looks like foil, or stones that stick out too far',
    scenes: [
      { name: 'relief-adobe', differs: 0.01, x: -17108, y: -16551, z: 304, yaw: 265.9, pitch: -6.9, hour: 12, weather: 'clear', region: WG, what: 'Balmora, the wall of a house at 300 units, the noon sun along it (tx_hlaalu_wall2_03): was rough stone, is plaster. The biggest change' },
      { name: 'relief-street', differs: 0.01, ...from('balmora-street'), hour: 12, weather: 'clear', region: WG, what: 'Balmora down the street: the same walls as a player passes them' },
      { name: 'relief-dwemer', x: 69042, y: 103031, z: 1960, yaw: 337.7, pitch: 4.1, hour: 12, weather: 'clear', region: GL, what: 'Nchuleft, a Dwemer wall at 280 units (tx_dwrv_wall11): the control among the materials, only a little calmer' },
      { name: 'relief-telvanni', differs: 0.01, x: 104096, y: 43344, z: 710, yaw: 11.1, pitch: 1.3, hour: 12, weather: 'clear', region: GL, what: 'Grazelands, cell 12,5: the stones of the Telvanni roofs at arm\'s length (tx_telv_roof01); their light joints lie in, not out. The likeliest to be too strong' },
      { name: 'relief-fort', differs: 0.01, x: -15287, y: 43056, z: 2560, yaw: 90, pitch: -6.4, hour: 14, weather: 'clear', region: ASH, close: true, what: 'Buckmoth, the wall of an Imperial fort at 96 units (tx_imp_wall_01 fills the picture): the blocks stand out, their faces are calm' },
    ],
  },
};
export const REGIONS = [BC, AI, GL, WG, ASH, MM, IP, FC, RM, MO];

/**
 * Looks that may be on in one client, because no scene of one shows the other (read from the retail LAND and
 * CELL records; look again before a scene is added):
 *   seastate + wind: the sea scenes have no plant that bends but kelp under water from 3,800 units and one tree
 *     at 6,300 (it fades out at 6,500), and from the hilltop (sea-far) a few trees far below, from 2,000 units; the isles wind scenes have no water, and that of the Bitter Coast ones
 *     ends 5,400 units away, in clear weather and fog: there the sea is the old one up to 6,000.
 *   todease + blizzard: at noon the one changes nothing, under a clear sky the other.
 *   shore + ownstage: no water in the stronghold scenes, no stronghold in the shore scenes.
 *   together shares with none: it is three looks at once, for the eye that has judged them one by one.
 *   rainlite + wind (low): the rain scenes stand where the sea scenes do; no water in the isles wind scenes, no rain on that of the Bitter Coast ones.
 *   todease + caustics + wet: noon has one colour with either curve, the sun plays on no floor in rain or at dusk, and nothing is wet before it rains.
 *   meshround alone: round things stand in most scenes. meshflat alone: so do buildings.
 * grasstint has a client pair of its own: its pictures need ?grass=1, the others are taken as the page ships.
 * worldedge too: ?rs=0.75, for where the world has as many points as the screen it changes nothing.
 * relief too: `made` scenes are visited, left and entered again, for a wall gets its generated map when it loads the
 * second time; ?genframems=200 has the maps made on slow frames as well, so both sides have all of them.
 * `gap`: seconds between the frames of a scene (0.7 without).
 * `differs`: the least share of pixels that must differ, or the pair shows nothing (0.01 is a guess until the first run prints the shares).
 */
export const SHARE = [['seastate', 'wind'], ['todease', 'blizzard'], ['shore', 'ownstage'], ['rainlite', 'wind'], ['todease', 'caustics'], ['todease', 'wet'], ['caustics', 'wet']];
/**
 * More of them, for a run whose scenes are named (OUTDOOR_SCENES), and only for the scenes of the picture evening of December 2026: worked out from their
 * weather, hour and place. In other scenes of the same looks one may well show the other: another choice of scenes wants the check anew.
 */
export const EVENING = [
  ['stormsight', 'windowlight'], ['farbeasts', 'stormsight'], ['farbeasts', 'starlite'], ['farbeasts', 'windowlight'], ['farbeasts', 'lowsky'],
  ['softrim', 'stormsight'], ['softrim', 'starlite'], ['softrim', 'wakefoam'],
  ['lowsky', 'wakefoam'], ['lowsky', 'smallfar'], ['bodysplash', 'softrim'], ['bodysplash', 'lowsky'], ['bodysplash', 'flamebreath'],
  ['bodysplash', 'smallfar'], ['flamebreath', 'softrim'], ['flamebreath', 'lowsky'], ['flamebreath', 'wakefoam'], ['flamebreath', 'smallfar'],
  ['smallfar', 'softrim'], ['smallfar', 'windowlight'], ['smallfar', 'wakefoam'], ['flameglow', 'treeshade'], ['flameglow', 'snowsoft'],
  ['flameglow', 'swapease'], ['flameglow', 'meshflat'], ['flameglow', 'meshround'], ['flameglow', 'steamfade'], ['snowsoft', 'treeshade'],
  ['snowsoft', 'swapease'], ['snowsoft', 'steamfade'], ['farpose', 'treeshade'], ['farpose', 'flameglow'], ['farpose', 'snowsoft'],
  ['farpose', 'meshround'], ['farpose', 'steamfade'], ['swapease', 'treeshade'], ['farlamps', 'treeshade'], ['farlamps', 'snowsoft'],
  ['farlamps', 'farpose'], ['farlamps', 'swapease'], ['farlamps', 'meshround'], ['farlamps', 'steamfade'], ['meshflat', 'treeshade'],
  ['meshflat', 'snowsoft'], ['meshflat', 'swapease'], ['meshflat', 'steamfade'], ['meshround', 'snowsoft'], ['meshround', 'swapease'],
  ['meshround', 'steamfade'], ['farhills', 'treeshade'], ['farhills', 'flameglow'], ['farhills', 'snowsoft'], ['farhills', 'farpose'],
  ['farhills', 'swapease'], ['farhills', 'farlamps'], ['farhills', 'meshflat'], ['farhills', 'meshround'], ['farhills', 'steamfade'],
  ['steamfade', 'treeshade'], ['steamfade', 'swapease'], ['cloudshade', 'flameglow'], ['cloudshade', 'snowsoft'], ['cloudshade', 'farpose'],
  ['cloudshade', 'swapease'], ['cloudshade', 'farlamps'], ['cloudshade', 'meshround'], ['cloudshade', 'farhills'], ['cloudshade', 'steamfade'],
  ['cloudshade', 'dullrock'], ['dullrock', 'treeshade'], ['dullrock', 'snowsoft'], ['dullrock', 'farpose'],
  ['dullrock', 'swapease'], ['dullrock', 'farlamps'], ['dullrock', 'meshflat'], ['dullrock', 'meshround'], ['dullrock', 'farhills'],
  ['dullrock', 'steamfade'], ['agediron', 'treeshade'], ['agediron', 'flameglow'], ['agediron', 'snowsoft'], ['agediron', 'farpose'],
  ['agediron', 'swapease'], ['agediron', 'farlamps'], ['agediron', 'meshround'], ['agediron', 'farhills'], ['agediron', 'steamfade'],
  ['agediron', 'cloudshade'], ['fulldust', 'rainlamps'], ['fulldust', 'plumewind'], ['fulldust', 'todease'], ['blizzard', 'rainlamps'],
  ['blizzard', 'plumewind'], ['blizzard', 'calmflash'], ['blizzard', 'todease'], ['shelter', 'todease'], ['rainlamps', 'todease'],
  ['ashstream', 'blizzard'], ['ashstream', 'rainlamps'], ['ashstream', 'plumewind'], ['ashstream', 'calmflash'], ['ashstream', 'todease'],
  ['evenlight', 'rainlamps'], ['evenlight', 'plumewind'], ['ashnight', 'blizzard'], ['ashnight', 'rainlamps'], ['ashnight', 'plumewind'],
  ['ashnight', 'calmflash'], ['ashnight', 'todease'], ['plumewind', 'rainlamps'], ['plumewind', 'todease'], ['calmflash', 'fulldust'],
  ['calmflash', 'evenlight'], ['calmflash', 'todease'], ['fallfoam', 'ripplebody'], ['fallspeed', 'waterhue'], ['fallspeed', 'refrdist'],
  ['fallspeed', 'watercut'], ['fallspeed', 'ripplebody'], ['ripplebody', 'whitewater'],
];
/** Where a weather is entered from: a teleport into another region sets that region's weather at once. */
export const HOP = { ...SPOTS.hill, yaw: 0, pitch: 0, region: AI };
export const SPAWN_REGION = BC;

/** The page switches a look turns on: { switch: its settings.cfg line }. */
export const switchesOf = (l, tier) => l.switches ?? { [l.look]: typeof l.line === 'string' ? l.line : l.line[tier] };

/**
 * The clients of a run: [{ name, side: 'before' | 'after', tier, base, on: [look], query, lines: [{ look, line, wants }],
 * groups: [{ hour, weather, scenes: [{ ...scene, look }] }] }]. `scenes`: only these (a picture taken again).
 */
export function outdoorPlan({ looks = [], tiers = ['high'], scenes = [], renderer = '' } = {}) {
  for (const l of looks) if (!LOOKS[l]) throw new Error(`unknown look "${l}" (${Object.keys(LOOKS).join(', ')})`);
  for (const t of tiers) if (!/^(low|mid|high)$/.test(t)) throw new Error(`unknown tier "${t}"`);
  // `webgl2`: a look whose shaders are not in the WebGPU bake while it is off (keycheck.json devBaked). There the page starts
  // again on WebGL2, and the pair would be one of two renderers: on WebGPU it is left out, or refused if somebody names it.
  const elsewhere = (l) => renderer === 'webgpu' && !!l.webgl2;
  for (const [look, l] of Object.entries(LOOKS)) if (elsewhere(l) && (looks.includes(look) || l.scenes.some((s) => scenes.includes(s.name)))) throw new Error(`${look} has no WebGPU shaders while it is off: OUTDOOR_RENDERER=webgl2`);
  const wanted = Object.entries(LOOKS).filter(([, l]) => !elsewhere(l)).filter(([look, l]) => (looks.length ? looks.includes(look) : !l.asked || l.scenes.some((s) => scenes.includes(s.name))))
    .map(([look, l]) => ({ look, ...l, scenes: l.scenes.filter((s) => !scenes.length || scenes.includes(s.name)).map((s) => ({ ...s, look, ...(l.made ? { made: true } : {}) })) }));
  for (const n of scenes) if (!wanted.some((l) => l.scenes.some((s) => s.name === n))) throw new Error(`unknown scene "${n}" (${wanted.flatMap((l) => l.scenes.map((s) => s.name)).join(', ')})`);
  const all = wanted.filter((l) => l.scenes.length);
  const groupsOf = (ls) => {
    const groups = [];
    for (const s of ls.flatMap((l) => l.scenes)) {
      if (!(s.weather in WEATHER)) throw new Error(`${s.name}: unknown weather ${s.weather}`);
      let g = groups.find((x) => x.hour === s.hour && x.weather === s.weather);
      if (!g) groups.push(g = { hour: s.hour, weather: s.weather, scenes: [] });
      g.scenes.push(s);
    }
    // the spawn's region last: its weather is entered from the others' (HOP when there are none)
    for (const g of groups) g.scenes.sort((x, y) => (x.region === SPAWN_REGION) - (y.region === SPAWN_REGION));
    return groups.sort((x, y) => (x.weather === 'rain') - (y.weather === 'rain')); // what the rain wetted is in no dry picture
  };
  const share = scenes.length ? [...SHARE, ...EVENING] : SHARE;
  const clients = [];
  for (const tier of tiers) for (const base of new Set(all.map((l) => l.base ?? ''))) {
    const run = all.filter((l) => (!l.only || l.only === tier) && l.not !== tier); // a look one tier alone has, or has not
    const mine = run.filter((l) => (l.base ?? '') === base);
    if (!mine.length) continue;
    const lines = new Map(run.flatMap((l) => Object.entries(switchesOf(l, tier))).filter(([n]) => !base.includes(`&${n}=`))); // a switch two looks share stands in the address once, and what the base sets stays set
    const client = (side, on) => clients.push({ name: `${side} ${on.map((l) => l.look).join('+') || mine.map((l) => l.look).join('+')}`, side, tier, base, on: on.map((l) => l.look),
      query: `&tier=${tier}${base}${[...lines.keys()].map((n) => `&${n}=${on.some((l) => n in switchesOf(l, tier)) ? 1 : 0}`).join('')}`,
      lines: [...lines].map(([look, line]) => ({ look, line, wants: on.some((l) => look in switchesOf(l, tier)) })),
      groups: groupsOf(on.length ? on : mine) });
    client('before', []);
    const left = [...mine];
    while (left.length) {
      const on = [];
      for (const l of left) if (on.every((o) => share.some((x) => x.includes(o.look) && x.includes(l.look)))) on.push(l);
      for (const l of on) left.splice(left.indexOf(l), 1);
      client('after', on);
    }
  }
  return clients;
}

/** `sea` scenes: water and sky fill the picture, with 187 to 189 colours, 20 to 30 % in one (rain on low, 2026-12-23). Empty, black and white ones still fail. */
export const seaDrawn = (st) => !!st && st.colours > 120 && st.dominant < 0.5 && st.meanLum > 8 && st.meanLum < 245;
/** Nor may one side have lost most of what the other shows. */
export const seasAlike = (a, b) => !!a && !!b && Math.min(a.colours, b.colours) >= 0.6 * Math.max(a.colours, b.colours);
export const SEA_SLIP = 30; // units: POINT is a steep rock, where the player slipped 15 on both sides

const r2 = (x) => Math.round(x * 100) / 100;
/** Two readings of the engine's running totals (window.__omwPhases: { n: frames, ms: { lua, rend, ... } }) -> ms a frame by part, or null. */
export function partsPerFrame(a, b) {
  const n = (b?.n ?? 0) - (a?.n ?? 0);
  return a?.ms && b?.ms && n > 0 ? Object.fromEntries(Object.keys(b.ms).map((k) => [k, r2((b.ms[k] - (a.ms[k] ?? 0)) / n)])) : null;
}
/** The `on` run of a pair against its `off` run, whichever came first; null when one is missing. */
export function slowerBy(x, y) {
  if (!x || !y || x.turn === y.turn) return null;
  const on = x.turn === 'on' ? x : y, off = on === x ? y : x, d = (f) => (Number.isFinite(f(on)) && Number.isFinite(f(off)) ? r2(f(on) - f(off)) : null);
  return { p50: d((v) => v.p50), engine: d((v) => v.engine), lua: d((v) => v.parts?.lua), rend: d((v) => v.parts?.rend), gpu: d((v) => v.gpu), draws: d((v) => v.draws) };
}

const minutes = (clients, boot, group, scene, made, strike) => clients.reduce((t, c) => t + boot + c.groups.reduce((u, g) => u + group + g.scenes.length * scene + g.scenes.filter((s) => s.made).length * made + g.scenes.filter((s) => s.strike).length * strike + g.scenes.reduce((v, s) => v + (s.gap ?? 0) * ((s.frames ?? 1) - 1) / 60, 0), 0), 0);
/** Minutes a plan may take before it is stopped: every wait at its cap. */
export const outdoorMinutes = (clients) => Math.ceil(10 + minutes(clients, 7, 5, 2.5, 10, 6));
/** Minutes it should take: a boot 3, an hour and weather 1, a scene 0.8 (15 s of settling, 5 of measuring, the way there), 2 more to have its maps made, 1.5 to film a close strike. */
export const outdoorExpected = (clients) => Math.ceil(minutes(clients, 3, 1, 0.8, 2, 1.5));
/** The rows of the page: `fresh` in place of the same rows of the last run, which keep theirs when only some scenes were taken again. */
export function mergeRows(old, fresh) {
  const key = (r) => `${r.look} ${r.tier} ${r.scene}`, now = new Map(fresh.map((r) => [key(r), r]));
  const order = Object.entries(LOOKS).flatMap(([look, l]) => l.scenes.map((s) => `${look} ${s.name}`)), at = (r) => order.indexOf(`${r.look} ${r.scene}`);
  const all = [...old.filter((r) => !now.has(key(r)) && at(r) >= 0), ...fresh];
  return all.sort((a, b) => at(a) - at(b) || String(a.tier).localeCompare(String(b.tier)));
}
/** b: { look, tier, side }. */
export const shotName = (b, scene, frame = 0) => `${b.look}-${b.tier}-${scene.name}-${b.side}${frame ? `-f${frame + 1}` : ''}.png`;

export const clipName = (b, scene) => shotName(b, scene).replace(/\.png$/, '.webm');
/** In the page: `seconds` of the game's canvas as a webm, base64 (motion cannot be judged from stills). */
export const clipScript = (seconds) => `new Promise(function(done,fail){
  var kind=['video/webm;codecs=vp9','video/webm;codecs=vp8','video/webm'].find(function(t){return MediaRecorder.isTypeSupported(t)});
  var stream=document.getElementById('canvas').captureStream(30),parts=[],rec=new MediaRecorder(stream,{mimeType:kind,videoBitsPerSecond:12e6});
  rec.ondataavailable=function(e){if(e.data.size)parts.push(e.data)};rec.onerror=function(e){fail(e.error||e)};
  rec.onstop=function(){stream.getTracks().forEach(function(t){t.stop()});var r=new FileReader();r.onload=function(){done(String(r.result).split(',')[1]||'')};r.readAsDataURL(new Blob(parts,{type:'video/webm'}))};
  rec.start();setTimeout(function(){rec.stop()},${seconds * 1000})})`;

/** OT3-1263: the closest strike (0 to 3) a film of `seconds` begun at `from` (ms) really shows, null for none: `strikes` are the engine's lines (s1611
 *  strikesOf). Not one at the film's ends, nor one that follows another within a second, which ?calmflash=1 does not light. */
export function strikeFilmed(strikes, from, seconds) {
  const seen = strikes.filter((x) => x.wall >= from + 500 && x.wall <= from + seconds * 1000 - 1000 && !strikes.some((y) => y !== x && y.wall <= x.wall && x.wall - y.wall < 1100));
  return seen.length ? Math.min(...seen.map((x) => x.dist)) : null;
}

const clock = (h) => `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** The page for the maintainer: a row a scene, before beside after, the difference, the cost. */
export function outdoorSheet(rows, renderer) {
  const all = (s) => (s?.files ?? [s?.file]).map(img).join('') + (s?.clip ? `<video src="${esc(s.clip)}" controls loop muted autoplay></video>` : ''); // every frame of a scene that moves
  const img = (f) => (f ? `<a href="${esc(f)}"><img src="${esc(f)}" alt="${esc(f)}"></a>` : '-');
  let last = '';
  const body = rows.map((r) => {
    const head = r.look === last ? '' : `<tr><th colspan="4" class="h">${esc(r.look)} (${esc(r.ticket)})${r.decides ? ': these pictures decide' : ''}<div class="w">${esc(r.lookWhat)}</div></th></tr>`;
    last = r.look;
    const cost = (s) => (s ? `${s.p50} ms a frame${s.draws ? `, ${s.draws} draws` : ''}` : 'no measure');
    return `${head}<tr><th>${esc(r.scene)} (${esc(r.tier)})<div class="w">${esc(r.what)}</div><div class="w">${esc(clock(r.hour))}, ${esc(r.weather)}. Before ${cost(r.before)}; after ${cost(r.after)}.${r.problem ? ` <b>${esc(r.problem)}</b>` : ''}</div></th>`
      + `<td>${all(r.before)}</td><td>${all(r.after)}</td><td>${img(r.diff)}</td></tr>`;
  }).join('\n');
  return `<!doctype html><meta charset="utf-8"><title>Outdoor looks, before and after</title>
<style>:root{color-scheme:light dark}body{font:14px system-ui,sans-serif;margin:16px;background:Canvas;color:CanvasText}
table{border-collapse:collapse}th,td{border:1px solid #8884;padding:6px;vertical-align:top}th{text-align:left;width:16em}
.h{font-size:18px;background:#8882}.w{font-weight:normal;font-size:13px;opacity:.85;margin:4px 0}img{width:480px;max-width:28vw;height:auto;display:block}video{width:480px;max-width:28vw;display:block}</style>
<h1>Outdoor looks, before and after (${esc(renderer)})</h1>
<table><tr><th>scene</th><th>before</th><th>after</th><th>what changed (heat map)</th></tr>
${body}
</table>
`;
}

/** Finding 1351: the share of the picture's top eighth that is not blue sky. A scene with `openSky` has nothing but
 *  a few bare twigs there: more is a mesh torn over the view, which a before/after pair does not show (both have it).
 *  The middle is left out (the page's notes). `png`: image-diff.mjs decodePng. */
export function skyCovered({ width, height, data }) {
  const n = data.length / (width * height);
  let covered = 0, all = 0;
  for (let y = 0; y < height * 0.12; y += 2) for (let x = 0; x < width; x += 2) {
    if (Math.abs(x - width / 2) < width * 0.16) continue;
    const i = (y * width + x) * n, [r, g, b] = [data[i], data[i + 1], data[i + 2]];
    all++;
    if (b <= g + 2 || r + g + b < 230) covered++;
  }
  return covered / all;
}

/** Finding 1351: a client that began on `want` and is not on it at the picture ('' = it is). A page that has no
 *  shader for something it draws goes on in WebGL2 without a word in the picture. */
export function rendererLeft(want, decision, misses = []) {
  const now = decision?.chosen ?? 'unknown';
  return now === want && !misses.length ? '' : `the page is on ${now}, not ${want}${misses.length ? `; ${misses[0].slice(0, 160)}` : ''}`;
}
