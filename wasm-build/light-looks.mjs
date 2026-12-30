// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-2060: the plan of s2005, before and after of every light, shadow and interior look. Pure: the browser half is
// mp-scenarios/s2005-light-looks-ab.mjs, the test server/test/lightlooks.test.ts.
//
// A look is a page switch, so one side of a pair is one boot. The looks act in different places (moonlight outdoors by
// night, contact shadows outdoors by day, the lamp looks indoors), so one boot serves several pairs and twenty-three cover all.
import { HOURS, placeNamed } from './drawup.mjs';
import { SPOTS, VIEWS as LOOK_VIEWS } from './look-ab.mjs';
import { meshListErrors } from './harness-loglines.mjs';

const outdoors = (place, hour, pitch) => {
  const p = placeNamed(place);
  return { place, region: p.region, hour, pose: { ...p.spot, yaw: p.yaw, pitch }, night: hour >= 20 || hour < 6 };
};

/** Two directions of the camera, in radians, that look at opposite sides of a body. */
export const opposite = (a, b) => Math.cos(a - b) < -0.9;
/** OT3-1190: the hair models with an entry `switch: hair` in the mesh fix list, and the head each is worn with here. */
export const HAIRS = [
  ...['f_hair02', 'f_hair03', 'f_hair04', 'f_hair05', 'm_hair01', 'm_hair03', 'm_hair04'].map((h) => ['argonian', h]),
  ...['f_hair_08', 'm_hair_09', 'm_hair_16'].map((h) => ['dark elf', h]),
  ...['f_hair01', 'f_hair03', 'f_hair04', 'f_hair05', 'm_hair01', 'm_hair03'].map((h) => ['khajiit', h]),
].map(([race, h]) => ({ race, head: `b_n_${race}_${h[0]}_head_01`, hair: `b_n_${race}_${h}` }));

/** Every camera: outdoors an exact spot, hour and Clear sky; indoors from where the door leads, so only yaw and pitch. */
export const VIEWS = {
  // 01:00: Masser stands 47 to 75 degrees up in the north, full or nearly, on any of a character's first four days.
  'balmora-moon': { ...outdoors('balmora-street', HOURS.late, 8), what: "Balmora, down the street from Caius Cosades' door, 01:00: which way the houses' shadows fall, and how hard they are" },
  'docks-moon': { ...outdoors('seyda-docks', HOURS.late, 6), what: 'Seyda Neen, along the pier, 01:00: the posts\' shadows and the light on the sea' },
  // Not from drawup's vivec-canton spot: it lies between two rocks that keep the moon off everything near.
  'canton-moon': { ...outdoors('vivec-canton', HOURS.late, 3), pose: { x: 46320, y: -78727, z: 200, yaw: 195, pitch: 3 }, what: 'Vivec from open ground on the north shore, 01:00: the canton\'s lit side and the water' },
  // 21:00: he is never up yet on those days.
  'balmora-moonless': { ...outdoors('balmora-street', 21, 8), what: 'the same Balmora street at 21:00, before Masser is up: soft light, no shadows' },
  // A low sun ahead of the camera, so what stands on the ground throws its shadow toward it.
  'seyda-morning': { ...outdoors('seyda-street', 10, 14), what: 'Seyda Neen, east down the street, 10:00: where posts, crates, walls and feet meet the ground' },
  'balmora-afternoon': { ...outdoors('balmora-street', 16, 14), what: 'Balmora, down the street, 16:00: the foot of the walls and steps' },
  'seyda-noon': { ...outdoors('seyda-street', HOURS.noon, 8), what: 'Seyda Neen, east down the street, 12:00: faces, pale walls and planks in full sun' },
  'skaal-noon': { ...outdoors('solstheim-skaal', HOURS.noon, 3), what: 'Solstheim, the Skaal village, 12:00: snow in full sun' },
  'docks-noon': { ...outdoors('seyda-docks', HOURS.noon, 4), what: 'Seyda Neen, along the pier, 12:00: the sky, the far shore, the ship and the planks' },
  'balmora-noon': { ...outdoors('balmora-street', HOURS.noon, 4), what: 'Balmora, down the street, 12:00: the sky, the moss and the walls' },
  'canton-noon': { ...outdoors('vivec-canton', HOURS.noon, 3), pose: { x: 46320, y: -78727, z: 200, yaw: 195, pitch: 3 }, what: 'Vivec from open ground on the north shore, 12:00: a canton, the bridge and the water' },
  // The land, the sea and the haze as far as the tier draws them.
  'hill-noon': { place: 'hill', region: 'Ascadian Isles Region', hour: HOURS.noon, night: false, pose: { ...SPOTS.hill, yaw: LOOK_VIEWS['hill-coast'].yaw, pitch: LOOK_VIEWS['hill-coast'].pitch },
    what: 'from the hill, south-west over Seyda Neen and the Bitter Coast, 12:00: open country, the sea and the haze' },
  // OT3-3353: where shadows between 44 and 58 m (3,072 and 4,096 units) can be seen: along the shops from the door of the Eight Plates past the
  // Mages Guild (1,980 units off), and from the strider's landing down on the town, whose middle lies 3,000 to 5,000 units away.
  'balmora-long': { place: 'balmora-long', region: 'West Gash Region', hour: 16, night: false, pose: { x: -21774, y: -12078, z: 620, yaw: 188.5, pitch: 3 },
    what: 'Balmora, along the street of the shops from the Eight Plates, 16:00: do the far houses still throw shadows' },
  'balmora-over': { place: 'balmora-over', region: 'West Gash Region', hour: 16, night: false, pose: { x: -21319, y: -18232, z: 1300, yaw: -5, pitch: 14 },
    what: 'Balmora from the strider\'s landing, 16:00: where on the ground the shadows end' },
  // OT3-3353: the same spot turned 20 degrees. The foot of the house ahead lies some 17 to 28 m off (reckoned from the picture of 2026-12-23): there
  // ?snugshadow=1 takes shadows from the far map where the near one was read before.
  'balmora-turned': { place: 'balmora-over', region: 'West Gash Region', hour: 16, night: false, pose: { x: -21319, y: -18232, z: 1300, yaw: 15, pitch: 14 },
    what: 'Balmora from the strider\'s landing, 16:00, turned to the right: the same shadows elsewhere in the picture' },
  // The low sun of 8:00 behind the hill: what is far fades into the haze.
  'hill-morning': { place: 'hill', region: 'Ascadian Isles Region', hour: 8, night: false, pose: { ...SPOTS.hill, yaw: LOOK_VIEWS['hill-coast'].yaw, pitch: LOOK_VIEWS['hill-coast'].pitch },
    what: 'from the hill, south-west over Seyda Neen and the Bitter Coast, 8:00: near land clear, far land in the haze' },
  // OT3-956: on low houses cast nothing, but hills do. With the low sun of 17:00 behind it, the hill's own shadow lies on the slope at one's feet and ends at the
  // shadows' distance, 7 or 11 m down it: that is where a line would show.
  'hill-lee': { place: 'hill', region: 'Ascadian Isles Region', hour: 17, night: false, pose: { ...SPOTS.hill, yaw: LOOK_VIEWS['hill-isles'].yaw, pitch: 16 },
    what: 'on the hill, east and down the slope, 17:00: where on the grass the hill\'s own shadow ends' },
  // OT3-2489: the two poses of s2009's shore pair (outdoor-looks.mjs shore-point and shore-dusk).
  'point-noon': { place: 'point', region: 'Bitter Coast Region', hour: HOURS.noon, night: false, pose: { x: -14432, y: -76824, z: 400, yaw: 240, pitch: 24 },
    what: 'Seyda Neen, the point past the docks, 12:00: down at the waterline' },
  'beach-dusk': { place: 'beach', region: 'Bitter Coast Region', hour: 18, night: false, pose: { x: -21088, y: -75800, z: 400, yaw: 180, pitch: 14 },
    what: 'the beach west of Seyda Neen, 18:00: the shallows and the foam must not glow' },
  arrille: {
    interior: { cell: "Seyda Neen, Arrille's Tradehouse", outsideCell: '-2,-9', outside: { x: -12415, y: -70046, z: 427 } }, yaw: -176.6, pitch: 8,
    what: "Arrille behind his counter, 250 units ahead, a candle beside him and a chandelier above: the wall behind him, his face, his shadow",
  },
  mages: {
    interior: placeNamed('balmora-mages').interior, yaw: -16.8, pitch: 8,
    what: 'Balmora Mages Guild, Ranis Athrys 200 units ahead between a candle behind her and the lantern over the camera',
  },
  // OT3-2871: `holds` = lit in the left hand for this picture, put away after it.
  'mages-torch': {
    interior: placeNamed('balmora-mages').interior, yaw: -16.8, pitch: 8, holds: 'torch',
    what: 'the same room with a torch in one\'s own hand, first person: the hand and the head of the torch',
  },
  // OT3-2213: the same room, in by the same door, turned to the wall in the south-west: from where the door puts one, plaster, a stone foot,
  // wooden posts and some of the shop are all in the picture.
  'arrille-wall': {
    interior: { cell: "Seyda Neen, Arrille's Tradehouse", outsideCell: '-2,-9', outside: { x: -12415, y: -70046, z: 427 } }, yaw: -120, pitch: 5,
    what: 'a plastered wall with a stone foot, about 150 units from where the door puts one (tx_wall_plaster_interior, tx_stone_plain_01), between wooden posts',
  },
  // OT3-2480, the repaired meshes: no pair, one picture each (MESH_STOPS). `stand`: on or between points of the room's own path grid.
  'arrille-brace': {
    interior: { cell: "Seyda Neen, Arrille's Tradehouse", outsideCell: '-2,-9', outside: { x: -12415, y: -70046, z: 427 } }, stand: { x: -512, y: -512, z: 384 }, yaw: 102, pitch: 20,
    what: 'Arrille upstairs: the slanted brace under the beam by the stair, seen from its back. It must be a whole piece of wood; before, one saw the room through it and only a thin line of it was drawn',
  },
  'mages-stairs': {
    interior: placeNamed('balmora-mages').interior, stand: { x: -256, y: 0, z: -248 }, yaw: 174, pitch: -18,
    what: 'Balmora Mages Guild, up at the wall of the stairs from behind: plaster to the edge; before, there was a hole and the next room showed in it',
  },
  'eight-plates': {
    interior: { cell: 'Balmora, Eight Plates', outsideCell: '-3,-2', outside: { x: -21774, y: -12078, z: 620 } }, yaw: 90.0, pitch: 5,
    what: 'Balmora, the Eight Plates, from where the street door puts one: tables, plates, bottles and the people in the room',
  },
  waistworks: {
    interior: placeNamed('vivec-waistworks').interior, yaw: 90, pitch: 5,
    what: 'Vivec, Foreign Quarter Upper Waistworks, down the corridor from the door: paper lanterns, the dark between them',
  },
  // At level 1 only the burial by the door can wake (a wolf skeleton, 570 units from where the door leads, 2,250 from here), so s2005 jumps
  // here at once; door:enter does not mind the lock.
  'barrow-rock': {
    interior: { cell: 'Solstheim, Eddard Barrow', outsideCell: '-23,21', outside: { x: -185223, y: 176670, z: 889 } }, stand: { x: 78, y: -2760, z: -128 }, yaw: 339, pitch: -40, dim: true,
    foes: true,
    what: 'Eddard Barrow on Solstheim, the round room, up at the vault over the way in: rock with its grain on every face; before, one face in the middle was grey streaks',
  },
  // OT3-2791, dark places, whose only light with a direction is the cell's own: tombs and Dwemer ruins, where the look shows most (in caves,
  // shrines and strongholds it is slight). The nearest body or spawn point is 1,525, 1,677 and 1,045 units away.
  'tomb-hall': {
    interior: { cell: 'Salothan Ancestral Tomb', outsideCell: '-8,10', outside: { x: -58313, y: 87550, z: 1146 } }, stand: { x: -2456, y: -5739, z: 1000 }, yaw: 0, pitch: 8,
    foes: true,
    what: 'Salothan Ancestral Tomb, down the passage to the next door, a torch on its left: with the look the right wall is lit and the left one and the roof are darker',
  },
  'tomb-stair': {
    interior: { cell: 'Norvayn Ancestral Tomb', outsideCell: '-5,0', outside: { x: -37522, y: 1410, z: 142 } }, stand: { x: -1118, y: -1797, z: 1664 }, yaw: 90, pitch: 6,
    foes: true,
    what: 'Norvayn Ancestral Tomb, from the way in down to the door: with the look one wall is lit and the roof stands off from it',
  },
  'dwemer-hall': {
    interior: { cell: 'Mzuleft', outsideCell: '6,21', outside: { x: 54208, y: 175968, z: 1344 } }, stand: { x: -1220, y: 1960, z: -992 }, yaw: 0, pitch: 5,
    foes: true,
    what: 'Mzuleft, a Dwemer ruin, along the hall to the round door: the floor, the pipes and the columns on both sides',
  },
  // OT3-2792: a lava pool with one of the game's lava lights over it. The nearest spawn points are 2,647 and 1,093 units away.
  'lava-column': {
    interior: { cell: 'Subdun', outsideCell: '-11,8', outside: { x: -87113, y: 69660, z: 184 } }, stand: { x: -2012, y: -1993, z: 145 }, yaw: -117, pitch: 14,
    foes: true,
    what: 'Subdun, over a lava pool to the column of rock and the wall behind it',
  },
  'lava-wall': {
    interior: { cell: 'Assemanu', outsideCell: '0,-11', outside: { x: 1495, y: -86637, z: 184 } }, stand: { x: -870, y: 1764, z: -935 }, yaw: 109, pitch: 22,
    foes: true,
    what: 'Assemanu, a lava pool at one\'s feet, a pillar in it and the wall on the left',
  },
  // OT3-1190: after the picture of the street, `figures`: one's own body with each of these heads and hairs in turn, seen by a camera `far`
  // units off, from before and from behind. The camera does not go back to the eyes, so this view is the last of its boot. No picture has been taken yet.
  'hair-noon': { ...outdoors('seyda-street', HOURS.noon, 8), far: 60, figures: HAIRS, what: 'Seyda Neen, 12:00: the 16 repaired hair models on one\'s own head, from before and from behind' },
  // OT3-1195: `through` = the doors after the first, each with the place from which it is the nearest one. By the retail placements three lamps stand
  // round the ash pit 1,500 to 1,750 units ahead and two at the far wall, 3,850 off, their flames 1.2 pixels wide at 1080p. `frames`: so many pictures more.
  // No picture has been taken from here yet, and nobody has checked that the stairs leave the view free.
  'council-hall': {
    interior: { cell: 'Ald-ruhn, Manor District', outsideCell: '-2,7', outside: { x: -12353, y: 57603, z: 2680 } },
    through: [{ at: { x: 24, y: 1312, z: 16 }, cell: 'Ald-ruhn, Redoran Council Entrance' }, { at: { x: 2160, y: 2048, z: -32 }, cell: 'Ald-ruhn, Redoran Council Hall' }],
    stand: { x: 0, y: 1648, z: -288 }, yaw: 180, pitch: 0, frames: 8,
    what: 'Ald-ruhn, the Redoran council hall under Skar, lower floor, from the north door across the ash pit to the south wall: oil lamps near and far',
  },
};

/** The room a view is in: behind the last of its doors. */
export const roomOf = (v) => v.through?.at(-1).cell ?? v.interior.cell;

// OT3-1249: two of the game's lights that darken, in a Telvanni tower. Its people are peaceful, its door is not locked. The places
// are points of the room's own path grid (counted); no picture has been taken from them yet.
Object.assign(VIEWS, {
  'tower-stair': {
    interior: { cell: 'Tel Aruhn, Tower Living Quarters', outsideCell: '15,5', outside: { x: 126267, y: 45966, z: 3300 } }, stand: { x: 4094, y: 4774, z: 14849 }, yaw: 41, pitch: -14,
    what: 'Tel Aruhn, the living quarters, upper floor: the wall behind a light that darkens, three paces off',
  },
  'tower-hall': {
    interior: { cell: 'Tel Aruhn, Tower Living Quarters', outsideCell: '15,5', outside: { x: 126267, y: 45966, z: 3300 } }, stand: { x: 4100, y: 5040, z: 14850 }, yaw: 1, pitch: 0,
    what: 'Tel Aruhn, the living quarters, along the hall to its end, where a light darkens the walls',
  },
});

/** The looks that became defaults on 2026-12-23. Every side of a pair names them, all off but the pair's own (`own`), so a pair
 *  still differs in one switch. The boots that show a computer as a player has it (laptop, mid..., ...all) leave them alone. */
const SINCE = ['daycolour', 'peoplecap', 'roomshape', 'suncap',
  // on since 1 January 2027 (the maintainer, 2026-12-27)
  'cleanhair', 'farflame', 'flameglow', 'flamebreath', 'softdark', 'moonsoft', 'snugshadow', 'meshround', 'meshflat'];
const since = (own) => SINCE.map((n) => `&${n}=${n === own ? 1 : 0}`).join('');
const ROOM = `&wind=0&lampamb=1&lampshadow=1&skin=1${since()}`;
/** The other looks that are on since 1 January 2027 (the maintainer, 2026-12-27; play/index.html omwOutdoorLooks), all off: what a boot of the live build's looks adds. */
export const JANUARY_OFF = ['shadeshape', 'skycurve', 'dullrock', 'agediron', 'cloudshade', 'shore', 'waterhue', 'bodysplash', 'wakefoam', 'treeshade', 'wetshade', 'softrim', 'wind', 'grainfar', 'todease',
  'blizzard', 'calmflash', 'shelter', 'ownshadow', 'farlamps', 'farpose', 'swapease', 'smallfar', 'farleave', 'farhills', 'plumewind', 'ashnight', 'fulldust', 'steamfade', 'eventrail', 'ashstream', 'evenlight',
  'splash', 'rainlamps', 'windowlight', 'watercut', 'refrdist', 'smoothmap', 'ripplebody', 'whitewater', 'fallfoam', 'fallripple', 'fallspeed', 'stormfog', 'weaponclose', 'calmleaves', 'farbeasts', 'sharpland', 'starlite', 'legturn', 'bodyslope', 'onename'].map((n) => `&${n}=0`).join('');
/** Every look of the release that costs time, off: what the live build 8093645c draws, on the new engine, and the colours and
 *  light limits of 2026-12-23. Not off: trees and faces lit in the shade, moons, repaired meshes, and the savings, so a pair shows the looks alone. */
export const LIVE_LOOKS = {
  low: `&moonlight=0&seastate=0&lampamb=0&plume=0&skin=0&relief=0&indoorshadow=1${since()}${JANUARY_OFF}`,
  mid: `&seastate=0&lampamb=0&plume=0&skin=0&relief=0&ssao=0&bloom=0&hdr=0&contact=0&pbr=0&gennormals=0&grain=0&volfog=0&caustics=0&foam=0&uwcolor=0&moonlight=0&stars=0&shadowpcf=0${since()}${JANUARY_OFF}`,
};
LIVE_LOOKS.high = `${LIVE_LOOKS.mid}&godrays=0&smaa=0&distland=0&vd24k=0`;
/** Low as it was before the savings (people's shadows indoors, off since OT3-1672, are on here), with the switches of the savings and of what they pay for
 *  named on both sides of every pair (docs/graphics-overhaul/plan-january.md, section 2). */
const lowWith = (o = {}) => {
  const v = { indoorshadow: 1, shadowdist: 512, shadowfade: 0.6, shore: 0, foam: 0, aniso: 16, ...o };
  return { query: `&tier=low&wind=0${Object.entries(v).map(([k, x]) => `&${k}=${x}`).join('')}`,
    cfg: { 'Shadows/enable indoor shadows': v.indoorshadow ? null : 'false', 'Shadows/maximum shadow map distance': `${v.shadowdist}`, 'Shadows/shadow fade start': `${v.shadowfade}`,
      'Water/web shore tint': `${!!v.shore}`, 'Water/web water colour': v.shore ? '2' : '1', 'Water/web shore foam': `${!!v.foam}`, 'General/anisotropy': `${v.aniso}` } };
};
/** One client each. The trees stand still (?wind=0), or every branch would show as a change. On high the ground stays
 *  dry (?wet=0): rain before a boot's first picture left it shining, and only on that side of a pair. `cfg`: the settings lines it must have written ("Section/key" -> value, null = no such line). */
export const BOOTS = {
  before: { query: `&tier=high&wet=0&wind=0&moonlight=0&contact=0&lampamb=0&lampshadow=0${since()}`,
    cfg: { 'Shaders/web wind sway': null, 'Shaders/web moon light': null, 'Post Processing/web contact shadows': null, 'Shaders/web lamp ambient': null, 'Shaders/web lamp shadow': null } },
  after: { query: `&tier=high&wet=0&wind=0&moonlight=1&contact=1&lampamb=1&lampshadow=0${since()}`,
    cfg: { 'Shaders/web wind sway': null, 'Shaders/web moon light': 'true', 'Post Processing/web contact shadows': 'true', 'Shaders/web lamp ambient': /^0\.(08|12)$/, 'Shaders/web lamp shadow': null, 'Post Processing/web day colour': null, 'Shaders/web people cap': null, 'Shaders/web room shape': null } },
  colour: { query: `&tier=high&wet=0&wind=0&moonlight=1&contact=1&lampamb=1&lampshadow=0${since('daycolour')}`, cfg: { 'Shaders/web wind sway': null, 'Post Processing/web day colour': 'true' } },
  shape: { query: `&tier=high&wet=0&wind=0&moonlight=1&contact=1&lampamb=1&lampshadow=0${since('roomshape')}`, cfg: { 'Shaders/web wind sway': null, 'Shaders/web room shape': 'true' } },
  lava: { query: `&tier=high&wet=0&wind=0&moonlight=1&contact=1&lampamb=1&lampshadow=0&lavalight=1${since()}`, cfg: { 'Shaders/web wind sway': null, 'Shaders/web lava light': 'true' } },
  cleanhair: { query: `&tier=high&wet=0&wind=0&moonlight=1&contact=1&lampamb=1&lampshadow=0${since('cleanhair')}`, cfg: { 'Models/mesh fix hair': 'true' } },
  farflame: { query: `&tier=high&wet=0&wind=0&moonlight=1&contact=1&lampamb=1&lampshadow=0${since('farflame')}`, cfg: { 'Shaders/web particle min pixels': '3' } },
  flameglow: { query: `&tier=high&wet=0&wind=0&moonlight=1&contact=1&lampamb=1&lampshadow=0${since('flameglow')}`, cfg: { 'Shaders/web flame glow': 'true' } },
  flamebreath: { query: `&tier=high&wet=0&wind=0&moonlight=1&contact=1&lampamb=1&lampshadow=0${since('flamebreath')}`, cfg: { 'Shaders/web flame breath': 'true' } },
  dark: { query: `&tier=high&wet=0&wind=0&moonlight=1&contact=1&lampamb=1&lampshadow=0${since('softdark')}`, cfg: { 'Shaders/web wind sway': null, 'Shaders/web soft darkness': 'true' } },
  people: { query: `&tier=high&wet=0&wind=0&moonlight=1&contact=1&lampamb=1&lampshadow=0${since('peoplecap')}`, cfg: { 'Shaders/web wind sway': null, 'Shaders/web people cap': 'true' } },
  // `after` with one switch more each: light through glass off (OT3-1243), every bone walked (OT3-2646), no asset pack (OT3-3309), the snug shadow
  // maps (OT3-3499), and every pixel of a dense screen (OT3-1521; only together with S2005_SCREEN).
  noglass: { query: `&tier=high&wet=0&wind=0&moonlight=1&contact=1&lampamb=1&lampshadow=0${since()}&glass=0`, cfg: { 'Shaders/pbr glass': 'false' } },
  bones: { query: `&tier=high&wet=0&wind=0&moonlight=1&contact=1&lampamb=1&lampshadow=0${since()}&barebones=0`, cfg: { 'Shaders/web skip bare bones': 'false' } },
  packless: { query: `&tier=high&wet=0&wind=0&moonlight=1&contact=1&lampamb=1&lampshadow=0${since()}&noassets=1`, cfg: {} },
  highsnug: { query: `&tier=high&wet=0&wind=0&moonlight=1&contact=1&lampamb=1&lampshadow=0${since('snugshadow')}`, cfg: { 'Shadows/web snug fit': 'true' } },
  full: { query: `&tier=high&wet=0&wind=0&moonlight=1&contact=1&lampamb=1&lampshadow=0${since()}&fullres=1`, cfg: {} },
  // OT3-3500: the same page, but it draws the shadows of a small room (`via`) before its first picture outdoors.
  fromroom: { query: `&tier=high&wet=0&wind=0&moonlight=1&contact=1&lampamb=1&lampshadow=0${since()}`, via: 'arrille', cfg: {} },
  midstreet: { query: `&tier=mid&wind=0${since()}`, cfg: {} },
  midfromroom: { query: `&tier=mid&wind=0${since()}`, via: 'arrille', cfg: {} },
  room: { query: `&tier=high&wet=0${ROOM}`, cfg: { 'Shaders/web lamp ambient': /^0\.(08|12)$/, 'Shaders/web lamp shadow': 'true' } },
  quada: { query: `&tier=high&wet=0${ROOM}&lightquad=A`, cfg: { 'Shaders/web lamp shadow': 'true' } },
  quadb: { query: `&tier=high&wet=0${ROOM}&lightquad=B`, cfg: { 'Shaders/web lamp shadow': 'true' } },
  round: { query: `&tier=high&wet=0&meshround=1${ROOM}`, cfg: { 'Models/mesh round outlines': 'true', 'Shaders/web lamp shadow': 'true' } },
  flat: { query: `&tier=high&wet=0&meshflat=1${ROOM}`, cfg: { 'Models/mesh face normals': 'true', 'Shaders/web lamp shadow': 'true' } },
  low: { query: `&tier=low${ROOM}&indoorshadow=1`, cfg: { 'Shaders/web sun cap': null, 'Shadows/enable indoor shadows': null, 'Shaders/actor skin': 'true', 'Shaders/web lamp shadow': 'true' } },
  lowcap: { query: `&tier=low&wind=0&lampamb=1&lampshadow=1&skin=1${since('suncap')}&indoorshadow=1`, cfg: { 'Shaders/web sun cap': 'true' } },
  lowflat: { query: `&tier=low${ROOM}&indoorshadow=0`, cfg: { 'Shadows/enable indoor shadows': 'false', 'Shaders/actor skin': 'true' } },
  grainoff: { query: `&tier=high&wet=0${ROOM}&grain=0`, cfg: { 'Shaders/web self grain': null } },
  grainon: { query: `&tier=high&wet=0${ROOM}&grain=1`, cfg: { 'Shaders/web self grain': 'true' } },
  // OT3-1142 on the low tier, where it is off: two boots of their own, everything else as low has it.
  lownight: { query: `&tier=low&wind=0&moonlight=0${since()}`, cfg: { 'Shaders/web moon light': null } },
  lowmoon: { query: `&tier=low&wind=0&moonlight=1${since()}`, cfg: { 'Shaders/web moon light': 'true' } },
  // OT3-1113: the light of the night a little up, on low. It stands in /openmw.cfg, not among the settings: nightAmbProblem reads it.
  lownight115: { query: `&tier=low&wind=0&moonlight=0${since()}&nightamb=115`, cfg: { 'Shaders/web moon light': null } },
  lownight130: { query: `&tier=low&wind=0&moonlight=0${since()}&nightamb=130`, cfg: { 'Shaders/web moon light': null } },
  // What players on low, and on an integrated card of any tier, see: no filmic curve and no eye adaptation, which on high lift a dark room.
  lowshape: { query: `&tier=low&wind=0&moonlight=0${since('roomshape')}`, cfg: { 'Shaders/web moon light': null, 'Shaders/web room shape': 'true' } },
  lowlava: { query: `&tier=low&wind=0&moonlight=0&lavalight=1${since()}`, cfg: { 'Shaders/web moon light': null, 'Shaders/web lava light': 'true' } },
  lowflame: { query: `&tier=low&wind=0&moonlight=0${since('farflame')}`, cfg: { 'Shaders/web moon light': null, 'Shaders/web particle min pixels': '3' } },
  lowdark: { query: `&tier=low&wind=0&moonlight=0${since('softdark')}`, cfg: { 'Shaders/web moon light': null, 'Shaders/web soft darkness': 'true' } },
  // What all looks cost together: the live build's looks against the release's defaults, a tier at a time.
  highlive: { query: `&tier=high&wet=0${LIVE_LOOKS.high}`, cfg: { 'Post Processing/chain': 'adjustments', 'Post Processing/web float scene': 'false', 'Post Processing/web contact shadows': null, 'Post Processing/web smaa': null, 'Camera/viewing distance': '16384.0' } },
  highall: { query: '&tier=high&wet=0', cfg: { 'Post Processing/chain': 'ssao,godrays,bloomlinear,adjustments', 'Post Processing/web float scene': 'true', 'Post Processing/web contact shadows': 'true', 'Post Processing/web smaa': 'true', 'Camera/viewing distance': '24576.0' } },
  midlive: { query: `&tier=mid&wet=0${LIVE_LOOKS.mid}`, cfg: { 'Post Processing/chain': 'adjustments', 'Post Processing/web float scene': 'false', 'Post Processing/web contact shadows': null } },
  midall: { query: '&tier=mid&wet=0', cfg: { 'Post Processing/chain': 'ssao,bloomlinear,adjustments', 'Post Processing/web float scene': 'true', 'Post Processing/web contact shadows': 'true' } },
  // What a laptop with built-in graphics, 8 GB and more than four threads runs: tier high under the built-in cap. a88801509b9586efd compared the settings.cfg this
  // query writes on a card of its own with an Iris Xe boot's (2026-12-23). Chrome never picks mid: deviceMemory is 2, 4 or 8 there.
  laptop: { query: '&tier=high&wet=0&wind=0&vd=12288&shadowres=2048&godrays=0&pbr=0&gennormals=0&genmaps=0&bloom=0&ssao=0&hdr=0&contact=0&grain=0&smaa=0&distland=0&meshround=0&shelter=0&agediron=0&calmleaves=1&cloudshade=0&fallripple=0&grainfar=0&ownshadow=0&rainlamps=0&splash=0&softrim=0&farhills=0&suncap=1&moonsoft=0&snugshadow=0',
    cfg: { 'Fog/web aerial haze': 'true', 'Shaders/web sun cap': 'true', 'Shaders/web moon light': 'true', 'Camera/viewing distance': '12288.0', 'Shadows/maximum shadow map distance': '4096' } },
  laptopnear: { query: '&tier=high&wet=0&wind=0&vd=12288&shadowres=2048&godrays=0&pbr=0&gennormals=0&genmaps=0&bloom=0&ssao=0&hdr=0&contact=0&grain=0&smaa=0&distland=0&meshround=0&shelter=0&agediron=0&calmleaves=1&cloudshade=0&fallripple=0&grainfar=0&ownshadow=0&rainlamps=0&splash=0&softrim=0&farhills=0&suncap=1&moonsoft=0&snugshadow=0&shadowdist=3072',
    cfg: { 'Camera/viewing distance': '12288.0', 'Shadows/maximum shadow map distance': '3072' } },
  // OT3-3617: the shade under the moon, on each computer that has moonlight.
  highsoft: { query: `&tier=high&wet=0&wind=0&moonlight=1&contact=1&lampamb=1&lampshadow=0${since('moonsoft')}`, cfg: { 'Shaders/web wind sway': null, 'Shaders/web moon light': 'true', 'Post Processing/web contact shadows': 'true', 'Shaders/web lamp ambient': /^0\.(08|12)$/, 'Shaders/web lamp shadow': null, 'Post Processing/web day colour': null, 'Shaders/web people cap': null, 'Shaders/web room shape': null, 'Shaders/web moon soft': 'true' } },
  midsoft: { query: '&tier=mid&wet=0&wind=0&moonsoft=1', cfg: { 'Fog/web aerial haze': 'true', 'Shaders/web moon light': 'true', 'Shaders/web moon soft': 'true' } },
  laptopsoft: { query: '&tier=high&wet=0&wind=0&vd=12288&shadowres=2048&godrays=0&pbr=0&gennormals=0&genmaps=0&bloom=0&ssao=0&hdr=0&contact=0&grain=0&smaa=0&distland=0&meshround=0&shelter=0&agediron=0&calmleaves=1&cloudshade=0&fallripple=0&grainfar=0&ownshadow=0&rainlamps=0&splash=0&softrim=0&farhills=0&suncap=1&moonsoft=1&snugshadow=0',
    cfg: { 'Fog/web aerial haze': 'true', 'Shaders/web sun cap': 'true', 'Shaders/web moon light': 'true', 'Camera/viewing distance': '12288.0', 'Shadows/maximum shadow map distance': '4096', 'Shaders/web moon soft': 'true' } },
  // Low has moonlight only with ?moonlight=1 (off until pictures were judged): so both stand in the address.
  lowsoft: { query: `&tier=low&wind=0&moonlight=1${since('moonsoft')}`, cfg: { 'Shaders/web moon light': 'true', 'Shaders/web moon soft': 'true' } },
  // OT3-3353: the same reach, each map no larger than its part of the view needs.
  laptopsnug: { query: '&tier=high&wet=0&wind=0&vd=12288&shadowres=2048&godrays=0&pbr=0&gennormals=0&genmaps=0&bloom=0&ssao=0&hdr=0&contact=0&grain=0&smaa=0&distland=0&meshround=0&shelter=0&agediron=0&calmleaves=1&cloudshade=0&fallripple=0&grainfar=0&ownshadow=0&rainlamps=0&splash=0&softrim=0&farhills=0&suncap=1&moonsoft=0&snugshadow=1',
    cfg: { 'Shadows/web snug fit': 'true', 'Shadows/maximum shadow map distance': '4096', 'Shadows/shadow map resolution': '2048' } },
  // The sun cap AND the stronger colours, both in the release of 2026-12-25 (the maintainer, 12-23): the two were never in one picture.
  laptopplain: { query: '&tier=high&wet=0&wind=0&vd=12288&shadowres=2048&godrays=0&pbr=0&gennormals=0&genmaps=0&bloom=0&ssao=0&hdr=0&contact=0&grain=0&smaa=0&distland=0&meshround=0&shelter=0&agediron=0&calmleaves=1&cloudshade=0&fallripple=0&grainfar=0&ownshadow=0&rainlamps=0&splash=0&softrim=0&farhills=0&moonsoft=0&snugshadow=0&suncap=0&daycolour=0', cfg: { 'Shaders/web sun cap': null, 'Post Processing/web day colour': null } },
  laptopboth: { query: '&tier=high&wet=0&wind=0&vd=12288&shadowres=2048&godrays=0&pbr=0&gennormals=0&genmaps=0&bloom=0&ssao=0&hdr=0&contact=0&grain=0&smaa=0&distland=0&meshround=0&shelter=0&agediron=0&calmleaves=1&cloudshade=0&fallripple=0&grainfar=0&ownshadow=0&rainlamps=0&splash=0&softrim=0&farhills=0&moonsoft=0&snugshadow=0&suncap=1&daycolour=1', cfg: { 'Shaders/web sun cap': 'true', 'Post Processing/web day colour': 'true' } },
  // Medium as a player gets it, and without the haze and the moon's light (main, 2026-12-23: no picture of medium was there for the release notes).
  midbare: { query: '&tier=mid&wet=0&wind=0&volfog=0&moonlight=0', cfg: { 'Fog/web aerial haze': 'false', 'Shaders/web moon light': null } },
  midnote: { query: '&tier=mid&wet=0&wind=0&moonsoft=0', cfg: { 'Fog/web aerial haze': 'true', 'Shaders/web moon light': 'true' } },
  lowlive: { query: `&tier=low${LIVE_LOOKS.low}`, cfg: { 'Shaders/actor skin': null } },
  lowall: { query: '&tier=low', cfg: { 'Shaders/actor skin': 'true' } },
  // The asset pack (play/moddata: merged meshes and shared textures) left out: the other side is lowall or midall, the page as a player gets it.
  midraw: { query: '&tier=mid&wet=0&noassets=1', cfg: {} },
  lowraw: { query: '&tier=low&noassets=1', cfg: {} },
  // OT3-956, OT3-2489, OT3-2487: what low could have, each paid for by a saving, and all of it at once.
  lownow: lowWith(), lowfar: lowWith({ shadowdist: 768, shadowfade: 0.8 }), lowshore: lowWith({ shore: 1, foam: 1 }), lowshore8: lowWith({ shore: 1, foam: 1, aniso: 8 }),
  lowplan: lowWith({ indoorshadow: 0, shadowdist: 768, shadowfade: 0.8, shore: 1, foam: 1, aniso: 8 }),
  lowskin: { query: `&tier=low&wind=0&lampamb=1&lampshadow=1&skin=0&indoorshadow=1${since()}`, cfg: { 'Shaders/actor skin': null } },
};

/** The pairs. First moonlight (on for mid and high since 2026-12-22), then the five that wait for a yes, then what else is on, then the falloff question.
 *  shadow: what the engine's shadow counters must say on the two sides, per view (shadowProblem). */
export const LOOKS = [
  { name: 'moonlight', ticket: 'OT3-1142', on: true, a: 'before', b: 'after', views: ['balmora-moon', 'docks-moon', 'canton-moon', 'balmora-moonless'], shadow: 'moon',
    what: 'night light from Masser (?moonlight=1)', look: 'Shadows point away from the moon one sees, and at 21:00 there are none. The night must not be darker.' },
  { name: 'indoorshadow', ticket: 'OT3-1672', on: true, a: 'low', b: 'lowflat', views: ['arrille', 'mages'], shadow: 'none',
    what: 'low tier: no shadows indoors (?tier=low&indoorshadow=0)', look: 'What is lost: the shadow under a person within 7 m.' },
  { name: 'suncap', ticket: 'OT3-2456', on: true, a: 'low', b: 'lowcap', views: ['seyda-noon', 'skaal-noon'],
    what: "low tier: by day the light stops where the original's did (?tier=low&suncap=1)", look: 'Faces, snow and pale walls show their texture instead of burning out; everything in the sun is darker, the shade is as it was. Is it too dark?' },
  { name: 'daycolour', ticket: 'OT3-2529', on: true, a: 'after', b: 'colour', views: ['docks-noon', 'balmora-noon', 'balmora-moon', 'mages'],
    what: 'colours as strong as the original draws them (?daycolour=1)', look: 'By day a bluer sky and greener moss, no brighter glare on pale stone. By night and in the room: is it still light enough, and are lamps too orange?' },
  { name: 'meshround', ticket: 'OT3-2501', on: false, a: 'room', b: 'round', views: ['arrille'],
    what: 'rounder pots, cups, barrels, stools and posts near the camera (?meshround=1)', look: 'Rounder outlines; nothing with a gap, a bulge or a cup sunk into its table.' },
  { name: 'meshflat', ticket: 'OT3-2609', on: false, a: 'room', b: 'flat', views: ['arrille', 'mages', 'waistworks'],
    what: 'walls that shade flat, edges that catch the light (?meshflat=1)', look: 'No smear of light across a flat wall or floor. Look for a hard line where two pieces of a room meet, or on an arch or column that was round.' },
  { name: 'lowmoonlight', ticket: 'OT3-1142', on: false, a: 'lownight', b: 'lowmoon', views: ['balmora-moon', 'docks-moon', 'canton-moon', 'balmora-moonless'], shadow: 'moon',
    what: 'low tier: night light from Masser (?tier=low&moonlight=1)', look: 'Shadows point away from the moon one sees, and at 21:00 there are none. The night must not be darker, and a frame not longer.' },
  { name: 'roomshape', ticket: 'OT3-2791', on: true, a: 'after', b: 'shape', views: ['tomb-hall', 'tomb-stair', 'dwemer-hall'],
    what: 'tombs and ruins keep their shape (?roomshape=1)', look: 'Is a side turned from the light too dark to play in? That decides first. Then: corners, ledges and steps stand out, and the picture as a whole is as bright as before.' },
  { name: 'lavalight', ticket: 'OT3-2792', on: false, a: 'after', b: 'lava', views: ['lava-column', 'lava-wall'],
    what: 'lava lights the rock around it (?lavalight=1)', look: 'The walls beside the pool are red, as in the original. Is the crust of the lava itself too bright?' },
  { name: 'softdark', ticket: 'OT3-1249', on: false, a: 'after', b: 'dark', views: ['tower-stair', 'tower-hall'],
    what: "the game's lights that darken leave soft dark corners (?softdark=1)", look: 'Before: round black holes on the walls. After: the same corners are darker than the room, with no edge, and nothing is black. Does the tower keep its gloom?' },
  { name: 'lowsoftdark', ticket: 'OT3-1249', on: false, a: 'lownight', b: 'lowdark', views: ['tower-stair', 'tower-hall'],
    what: 'low tier: soft dark corners (?tier=low&softdark=1)', look: 'As on high. Low has nothing that lifts a dark room: are the corners light enough?' },
  { name: 'lowroomshape', ticket: 'OT3-2791', on: true, a: 'lownight', b: 'lowshape', views: ['tomb-hall', 'tomb-stair'],
    what: 'low tier: tombs and ruins keep their shape (?tier=low&roomshape=1)', look: 'Is the side turned from the light still light enough to play in? Low has nothing that lifts a dark room, so this picture decides for low and for integrated cards.' },
  { name: 'lowlavalight', ticket: 'OT3-2792', on: false, a: 'lownight', b: 'lowlava', views: ['lava-wall', 'lava-column'],
    what: 'low tier: lava lights the rock around it (?tier=low&lavalight=1)', look: 'Is the crust of the lava too bright? Low has no filmic curve that would hold it back.' },
  { name: 'peoplecap', ticket: 'OT3-2871', on: true, a: 'after', b: 'people', views: ['mages-torch', 'arrille'],
    what: 'indoors a held torch does not burn out its holder (?peoplecap=1)', look: 'The hand keeps the colour of skin and the torch its iron, and it still looks lit by fire. The control is Arrille, who holds none: he must look the same.' },
  { name: 'lampshadow', ticket: 'OT3-1178', on: false, a: 'after', b: 'room', views: ['arrille', 'mages', 'waistworks'], shadow: 'turned',
    what: 'indoor shadows fall away from the lamps (?lampshadow=0|1)', look: 'The shadow lies on the far side of the lamp. Look for a hard line across a face turned from the lamp.' },
  { name: 'lampamb', ticket: 'OT3-2059', on: true, a: 'before', b: 'after', views: ['arrille', 'mages', 'waistworks'],
    what: 'a lamp warms what faces away from it (?lampamb=0|1)', look: 'Warmer corners and turned faces; no wall beside a lamp burnt out.' },
  { name: 'contact', ticket: 'OT3-1133', on: true, a: 'before', b: 'after', views: ['seyda-morning', 'balmora-afternoon'],
    what: 'contact shadows (?contact=0|1)', look: 'A short dark line at the foot of things. No halo round people, no dark film on walls.' },
  { name: 'skin', ticket: 'OT3-1736', on: true, a: 'lowskin', b: 'low', views: ['arrille', 'mages'],
    what: 'low tier: soft skin shading (?tier=low&skin=0|1)', look: 'Faces less like clay.' },
  { name: 'grain', ticket: 'OT3-2213', on: true, a: 'grainoff', b: 'grainon', views: ['arrille-wall', 'arrille'],
    what: 'wood, plaster and stone stay sharp up close (?grain=0|1)', look: 'A sharper wall. The control is Arrille: his face, hair and clothes must be the same (he breathes, so his outline may differ).' },
  { name: 'lightquad-a', ticket: 'OT3-1169', on: false, a: 'room', b: 'quada', views: ['arrille', 'mages', 'waistworks'],
    what: 'lamp falloff 1/(1 + 3 (d/r)^2) (?lightquad=A)', look: 'Less glare close to a lamp, a slightly darker room.' },
  { name: 'lightquad-b', ticket: 'OT3-1169', on: false, a: 'room', b: 'quadb', views: ['arrille', 'mages', 'waistworks'],
    what: 'lamp falloff 1/(1 + 8 (d/r)^2) (?lightquad=B)', look: 'The same, further: small pools of light.' },
  // `asked`: only when asked for by name.
  { name: 'nightamb115', ticket: 'OT3-1113', on: false, asked: true, a: 'lownight', b: 'lownight115', views: ['balmora-moonless', 'balmora-moon', 'docks-moon'],
    what: 'low tier: nights 15 percent lighter on the ground (?tier=low&nightamb=115)', look: "Can the way, the walls and people in the shade be told apart (OT3-1146)? The sky and the stars must be as before, and it must still be night. Look at lowmoonlight first: if the moon's light is enough, this is not needed." },
  { name: 'nightamb130', ticket: 'OT3-1113', on: false, asked: true, a: 'lownight', b: 'lownight130', views: ['balmora-moonless', 'balmora-moon', 'docks-moon'],
    what: 'low tier: nights 30 percent lighter on the ground (?tier=low&nightamb=130)', look: "Can the way, the walls and people in the shade be told apart (OT3-1146)? The sky and the stars must be as before, and it must still be night. Look at lowmoonlight first: if the moon's light is enough, this is not needed." },
  { name: 'midmoon', ticket: 'OT3-1142', on: true, asked: true, a: 'midbare', b: 'midnote', views: ['balmora-moon'], shadow: 'moon',
    what: 'medium: night light from Masser (?tier=mid&moonlight=0|1)', look: 'Shadows point away from the moon one sees. The night must not be darker.' },
  { name: 'midhaze', ticket: 'OT3-1186', on: true, asked: true, a: 'midbare', b: 'midnote', views: ['hill-morning'],
    what: 'medium: the land fades into haze (?tier=mid&volfog=0|1)', look: 'Far hills are paler than near ones, step by step, and no edge shows where the land ends.' },
  { name: 'laptop', ticket: 'OT3-1065', on: true, asked: true, a: 'midnote', b: 'laptop', views: ['balmora-noon', 'balmora-moon', 'hill-morning', 'tomb-hall'],
    what: 'medium, and what a laptop with built-in graphics gets (high under its cap)', look: 'Two different computers, no before and after. Haze by day and moon shadows by night must be in both.' },
  { name: 'laptopmoon', ticket: 'OT3-1142', on: true, asked: true, a: 'midnote', b: 'laptop', views: ['balmora-moon'], shadow: 'moon',
    what: 'the same two at 1:00', look: 'On the laptop too the shadows point away from the moon one sees.' },
  ...[['moonsoft', 'after', 'highsoft', 'high'], ['midmoonsoft', 'midnote', 'midsoft', 'medium'], ['laptopmoonsoft', 'laptop', 'laptopsoft', 'laptop'], ['lowmoonsoft', 'lowmoon', 'lowsoft', 'low, both with ?moonlight=1']].map(([name, a, b, tier]) => ({ name, ticket: 'OT3-3617', on: false, asked: true, a, b, views: ['balmora-moon', 'docks-moon', 'canton-moon', 'balmora-moonless'], shadow: 'moon',
    what: `${tier}: part of the moon's light comes from the whole sky (?moonsoft=0|1)`, look: 'Right: one can see what stands in the shade of a house, as at 21:00, and the shadow still shows on the open ground, which is as bright as on the left or a tenth less. The path of the moon on the sea is ALIKE, and so is 21:00, without a moon. Is any shadow too faint?' })),
  { name: 'laptopshadow', ticket: 'OT3-3353', on: false, asked: true, a: 'laptop', b: 'laptopnear', views: ['balmora-afternoon', 'balmora-long', 'balmora-over'],
    what: 'laptop: shadows to 44 m, not 58 m (?shadowdist=3072)', look: 'Finer edges near by. What is lost: the shadows between 44 and 58 m. Does a line show where they end?' },
  { name: 'laptopsnug', ticket: 'OT3-3353', on: false, asked: true, a: 'laptop', b: 'laptopsnug', views: ['balmora-afternoon', 'balmora-noon', 'balmora-long', 'balmora-over', 'balmora-turned'],
    what: 'laptop: finer shadows from the same maps, as far as before (?snugshadow=1)', look: 'Steeper edges near by and far off, no shadow missing that was there, and small things 15 to 28 m ahead cast one. COARSER is expected at 20 to 34 m: compare the shadow at the foot of the house ahead in the last two, standing and turned. Is it too rough there, does it change with the turn, does a line show where the fine map ends? Read the times and the draws.' },
  { name: 'laptopboth', ticket: 'OT3-2456', on: false, asked: true, a: 'laptopplain', b: 'laptopboth', views: ['balmora-noon', 'skaal-noon'],
    what: 'laptop: the sun cap and the stronger colours together (?suncap=0|1&daycolour=0|1)', look: 'Snow and pale walls keep their texture, the sky is bluer, moss greener. Is anything too dark, or any colour too loud?' },
  // No picture shows snow in clear sun where the film curve holds the light (mid and high on a card). By hand, before the eyes adapt: of 37 levels
  // between a dark mark and bright snow it leaves 15, with the stronger colours 8. Run it on both renderers (WebGL2 has the curve since OT3-2730).
  { name: 'highsnow', ticket: 'OT3-1317', on: true, asked: true, a: 'after', b: 'colour', views: ['skaal-noon'],
    what: 'high: snow in full sun under the film curve, without and with the stronger colours (?daycolour=0|1)', look: 'Do the drifts and marks painted on the snow still show, as they do on low with the sun cap (look suncap)?' },
  // The pairs of January that had none (after/PICTURES.md of the January session).
  // OT3-3500: on the build before 4681d298c these two must FAIL (near map outdoors 16,384 units wide on high after the room, 8,192 on medium), or the pair shows nothing.
  ...[['fromroom', 'fromroom', 'after', 'high', 4096], ['midfromroom', 'midfromroom', 'midstreet', 'medium', 2048]].map(([name, a, b, tier, near]) => ({ name, near, ticket: 'OT3-3500', on: true, asked: true, a, b, views: ['balmora-afternoon', 'balmora-long'], shadow: 'size',
    what: `${tier}: the street after a visit to a small room (left) and without one (right)`, look: 'The two must be ALIKE: shadows near by as fine on the left. Before the mend they were blocky there, two to four times as coarse.' })),
  { name: 'glass', ticket: 'OT3-1243', on: true, asked: true, a: 'noglass', b: 'after', views: ['arrille', 'eight-plates', 'mages', 'balmora-moonless'],
    what: 'light through glass (?glass=0|1)', look: 'Bottles in front of a lamp and lantern glass glow in their own colour. Does any of them shine like a lamp of its own, or burn out to white?' },
  { name: 'bones', ticket: 'OT3-2646', on: true, asked: true, a: 'bones', b: 'after', views: ['balmora-afternoon', 'arrille', 'mages'],
    what: 'a saving: the cameras leave out bones that carry nothing (?barebones=0|1)', look: 'The two must be ALIKE: nobody without a hand, a head or a shadow. People breathe and walk, so outlines may differ.' },
  { name: 'packmodels', ticket: 'OT3-3309', on: true, asked: true, a: 'packless', b: 'after', views: ['mages-stairs', 'mages'],
    what: 'repaired models with the asset pack, as without it (?noassets=1 on the left)', look: 'The two must be ALIKE: plaster to the edge of the stairs on both sides, no hole.' },
  // Finding 2172: along the light's axes nothing small casts a shadow from 15 to 28 m (1,070 to 1,990 units). This street runs south, so does the camera.
  { name: 'highsnug', ticket: 'OT3-3499', on: false, asked: true, a: 'after', b: 'highsnug', views: ['balmora-noon', 'balmora-long'],
    what: 'high: people and small things 15 to 28 m ahead cast their shadow (?snugshadow=0|1)', look: 'balmora-long, left: do posts, crates and people 15 to 28 m down the street stand WITHOUT a shadow, and nearer and farther ones with one? If they have theirs, finding 2172 is wrong. Right: all of them have one.' },
  { name: 'fullres', ticket: 'OT3-1521', on: false, asked: true, a: 'after', b: 'full', views: ['balmora-over', 'balmora-long'],
    what: 'high on a dense screen: every pixel drawn, up to 5.5 million (?fullres=1), with S2005_SCREEN=1440x790x2', look: 'Roof lines, ropes and far posts at full size: is the right one sharper at all? Read the times.' },
  { name: 'flameglow', ticket: 'OT3-1213', on: false, asked: true, a: 'after', b: 'flameglow', views: ['mages-torch', 'council-hall'],
    what: 'flames brighter than white and more orange (?flameglow=0|1)', look: 'Right: the torch in the hand is orange with a yellow heart, the lamps of the hall are yellow at their rim, and nothing glows that is no fire. The holder, the walls and the smoke are ALIKE. Is any flame red, or whiter than on the left? The spells: two runs with S2005_LOOKS=spells, one of them with S2005_QUERY=flameglow=1.' },
  { name: 'flamebreath', ticket: 'OT3-1240', on: false, asked: true, a: 'after', b: 'flamebreath', views: ['mages-torch', 'council-hall'],
    what: 'a flame moves with its lamp, by a tenth (?flamebreath=0|1)', look: 'Stills hardly show it: this pair is to see that nothing else changed. The holders, the walls and the smoke are ALIKE, no flame is dark or white. The movement itself: the film of s2009, OUTDOOR_LOOKS=flamebreath.' },
  { name: 'farflame', ticket: 'OT3-1195', on: false, asked: true, a: 'after', b: 'farflame', views: ['council-hall', 'mages'],
    what: 'small flames far off burn steadily (?farflame=0|1)', look: 'Leaf through the eight frames of each side at full size. Left: the flames of the farthest lamps crawl and wink, a pixel here and there. Right: they stay where they are, a little wider and softer. Is any far flame clearly BRIGHTER than on the left, or its rim gone? The mages guild is the control: its flames are near and must be alike.' },
  { name: 'lowfarflame', ticket: 'OT3-1195', on: false, asked: true, a: 'lownight', b: 'lowflame', views: ['council-hall', 'mages'],
    what: 'low tier: small flames far off burn steadily (?tier=low&farflame=0|1)', look: 'As on high. Low cuts off what is brighter than white, so here a far flame can come out up to about four times as bright as on the left: does it look like a lamp across the hall, or like a spark that is too bright?' },
  { name: 'cleanhair', ticket: 'OT3-1190', on: false, asked: true, a: 'after', b: 'cleanhair', views: ['hair-noon'],
    what: 'hair and manes without holes: 16 models that are blended get an alpha test too (?cleanhair=0|1)', look: 'Go through the figures of each side at full size (hair-<before|behind>-<n>). Left: a clear strip of one frill, feather or lock cuts a piece out of the one behind it, so scalp, street or sky show through. Right: no such holes. The other way round, and the switch stays off: frills or manes on the right thinner, frayed or with a hard edge, first the tassels of figure 10 and the feathers of 7. The street and figures 9, 12 and 13, on which nothing is clear, are the control and must be alike.' },
  // `cost`: every look at once, only when asked for by name; three windows of the GPU's clock a view (medianPerf).
  ...['high', 'mid', 'low'].map((t) => ({ name: `all-${t}`, ticket: 'OT3-1065', on: true, cost: true, a: `${t}live`, b: `${t}all`, views: ['hill-noon', 'balmora-noon', 'mages'],
    what: `${t}: every look of the release against the looks of the live build`, look: 'Read the times: the limit for all looks together is 2 ms a frame on high, 1 on mid, none on low.' })),
  // What the asset pack is worth (main, 2026-12-23): without it -> with it, and per boot the loading time and the memory (the "BOOT NUMBERS" lines).
  ...['mid', 'low'].map((t) => ({ name: `pack-${t}`, ticket: 'OT3-1065', on: true, cost: true, a: `${t}raw`, b: `${t}all`, views: ['balmora-noon', 'canton-noon', 'eight-plates'],
    what: `${t}: without the asset pack (?noassets=1) and with it`, look: 'The two pictures should be the same. Read the times, the draws and the triangles.' })),
  // What low could have in January and the savings that pay for it (plan-january.md section 2, rows 2, 4 and 6). None is on.
  { name: 'lowfarshadow', ticket: 'OT3-956', on: false, cost: true, a: 'lownow', b: 'lowfar', views: ['seyda-morning', 'balmora-long', 'hill-lee'],
    what: 'low tier: people keep their shadow to 11 m, not 7 (?tier=low&shadowdist=768&shadowfade=0.8)', look: 'Someone 7 to 11 m away has a shadow on the right only; with nobody there the two are alike. On the hill: does a line show where the shadow of the slope ends?' },
  { name: 'lowshore', ticket: 'OT3-2489', on: false, cost: true, a: 'lownow', b: 'lowshore', views: ['point-noon', 'beach-dusk'],
    what: 'low tier: a soft shoreline with foam (?tier=low&shore=1&foam=1)', look: 'Lighter, sandy shallows and a thin moving line of foam instead of a hard edge. At 18:00 neither may glow.' },
  { name: 'lowaniso', ticket: 'OT3-2487', on: false, cost: true, a: 'lowshore', b: 'lowshore8', views: ['balmora-long', 'beach-dusk', 'point-noon'],
    what: 'low tier: a saving, ground at a flat angle sampled 8 times, not 16 (?tier=low&aniso=8)', look: 'What is lost: the road and the beach from about 20 m on are a little softer. Can it be seen at all?' },
  { name: 'lowplan', ticket: 'OT3-1065', on: false, cost: true, a: 'lownow', b: 'lowplan', views: ['balmora-long', 'point-noon', 'arrille', 'mages'],
    what: 'low tier: the two savings and what they pay for, all at once', look: 'Read the times: the right may not be slower in any view. In the rooms people have lost the shadow under them.' },
];

/** OT3-2480: the repaired meshes, one picture each, taken by a boot that goes that way for its pairs (S2005_LOOKS=...,meshes). */
export const MESH_STOPS = [['grainon', 'arrille-brace'], ['after', 'mages-stairs'], ['after', 'barrow-rock']];

/** OT3-2749: a fire shield on the player's own body and a fire area spell on the ground in front, really cast, right after the view's own
 *  picture in a boot that goes that way anyway (S2005_LOOKS=...,spells): at noon, and in a dark room. No "before": ?pclamp=0 is WebGL2 only.
 *  The barrow comes last in its boot: nothing there can put the camera back into first person. */
export const SPELL_STOPS = [['after', 'docks-noon'], ['after', 'barrow-rock']];
export const SPELLS = [
  { name: 'shield', spell: 'fire shield', skill: 'alteration', lasts: 30, third: true, at: [300, 500, 700, 900, 1200, 1600], what: 'a fire shield on oneself, from behind' },
  { name: 'area', spell: 'firebloom', skill: 'destruction', lasts: 0, ahead: 380, at: [500, 700, 900, 1100, 1300, 1600, 2000], what: 'Firebloom on the ground 380 units ahead: the bolt, then the burst' },
];

/** What a client's lines say against the mesh fix list this checkout ships (its text), or null: refused, another one, or entries that did not fit.
 *  `packed`: the engine has the asset pack, whose own files take the place of 236 of the meshes; their entries cannot fit ("hash differs"), no fault of the list. */
export function meshListProblem(lines, yaml, packed = false) {
  const refused = meshListErrors(lines)[0]; if (refused) return refused;
  const want = new Set([...yaml.matchAll(/^  - mesh: (.+?)\s*$/gm)].map((m) => m[1].toLowerCase())).size;
  const got = (lines ?? []).map((l) => /Mesh fix list: (\d+) meshes/.exec(l)).filter(Boolean).at(-1)?.[1];
  if (got === undefined) return 'the engine never said it read the mesh fix list';
  if (Number(got) !== want) return `the engine has another mesh fix list: ${got} meshes, ${want} in this checkout`;
  return (lines ?? []).find((l) => /Mesh fixes .+?: \d+ applied, \d+ did not match/.test(l) && !(packed && /: 0 applied, 0 did not match, hash differs/.test(l)))?.trim() ?? null;
}

/** The looks asked for (all by default) -> { looks, boots: [{ name, query, cfg, views }], stops }: each view once a boot, outdoors
 *  first and by the hour from 10:00 on, so the clock is only ever rested forward. Throws on an unknown look. */
export function lightPlan(only = []) {
  for (const n of only) if (n !== 'meshes' && n !== 'spells' && !LOOKS.some((l) => l.name === n)) throw new Error(`unknown look ${n} (${[...LOOKS.map((l) => l.name), 'meshes', 'spells'].join(', ')})`);
  const looks = LOOKS.filter((l) => (only.length ? only.includes(l.name) : !l.cost && !l.asked));
  const stops = !only.length || only.includes('meshes') ? MESH_STOPS : [], spells = !only.length || only.includes('spells') ? SPELL_STOPS : [];
  // A spell cast in a room leaves the camera behind the player, and indoors nothing puts it back: that room comes last (2026-12-23: five rooms after it had no picture).
  const stays = (name, v) => !!VIEWS[v].interior && spells.some(([b, s]) => b === name && s === v);
  const when = (v, name) => (VIEWS[v].figures ? 300 : stays(name, v) ? 200 : VIEWS[v].interior ? 100 : (VIEWS[v].hour + 24 - 10) % 24);
  const boots = Object.keys(BOOTS).map((name) => ({ name, ...BOOTS[name],
    views: Object.keys(VIEWS).filter((v) => looks.some((l) => (l.a === name || l.b === name) && l.views.includes(v)) || [...stops, ...spells].some(([b, s]) => b === name && s === v)).sort((x, y) => when(x, name) - when(y, name)) }))
    .filter((b) => b.views.length);
  return { looks, boots, stops, spells };
}

/** Minutes for one renderer: a boot, then per hour a rest and a sky, per view a walk in and a settle. */
export function lightMinutes(plan) {
  return Math.ceil(plan.boots.reduce((m, b) => {
    const hours = new Set(b.views.filter((v) => !VIEWS[v].interior).map((v) => VIEWS[v].hour));
    return m + 6 + hours.size * 4 + b.views.length * 2.5 + b.views.filter((v) => VIEWS[v].figures).length * 4 + (plan.spells ?? []).filter(([n]) => n === b.name).length * 2;
  }, 10));
}

/** The settings.cfg a boot wrote ({ section: { key: value } }) against its `cfg`: problems. */
export function cfgProblems(boot, settings, off = []) {
  // What the server's config takes from everybody ([fx] off) and the boot's own address does not name: expected to be gone.
  const gone = (n) => off.includes(n) && !new RegExp(`[?&]${n}=`).test(boot.query);
  return Object.entries(boot.cfg).flatMap(([k, was]) => {
    const want = k === 'Post Processing/chain' && gone('ssao') ? was.split(',').filter((t) => t !== 'ssao').join(',')
      : k === 'Post Processing/web contact shadows' && gone('contact') ? null : was;
    const [section, key] = k.split('/'), got = settings?.[section]?.[key] ?? null;
    const ok = want instanceof RegExp ? want.test(got ?? '') : got === want;
    return ok ? [] : [`[${section}] ${key} is ${got}, expected ${want} (${boot.query})`];
  });
}

/** Degrees between the directions of two __omwShadowStats readings, null without both. */
export function apartDeg(a, b) {
  if (![a, b].every((s) => s && [s.dx, s.dy, s.dz].every(Number.isFinite) && Math.hypot(s.dx, s.dy, s.dz) > 0.5)) return null;
  const cos = (a.dx * b.dx + a.dy * b.dy + a.dz * b.dz) / (Math.hypot(a.dx, a.dy, a.dz) * Math.hypot(b.dx, b.dy, b.dz));
  return Math.acos(Math.min(1, Math.max(-1, cos))) * 180 / Math.PI;
}

/** Whether a shadow map is being drawn: its counters moved between two readings and a light cast. */
export const castsNow = (first, second) => !!(second && second.light && first && second.frame > first.frame);

/** OT3-3500, the look up at a hill and back. `level`: the two readings in the street, `up`: those on the way (counters or null), `near`: the width the tier has.
 *  Null when it was shown and the width is the same again. Shown = one reading on the way at least twice as wide: the size goes in powers of two, so an
 *  end of the near map that moved out only a little changes nothing, on the old build either. */
export function lookUpProblem(level, up, near) {
  if (level.length !== 2 || level.some((s) => !nearWidthOk(s?.width0, near))) return `the near shadow map is ${level.map((s) => s?.width0).join(' and then ')} units wide in the street, not ${near}`;
  return up.some((s) => s?.width0 >= 2 * near * 0.99) ? null : `not shown: no look up made the near map twice as wide as ${near} units, so this says nothing about the second way to the fault (another height: S2005_UP=x,y,z)`;
}
/** OT3-3500: is the near shadow map as wide as it should be (units)? */
export const nearWidthOk = (width0, near) => near > 0 && Math.abs(width0 - near) <= 0.01 * near;

/**
 * What the counters say against a look, or null. `a` and `b`: { casts, stats } of the two sides at one view.
 *   moon    at 01:00 the light stands where Masser can (elevation 45 to 80, from the north half), at 21:00 nothing casts;
 *   none    side b draws no shadow map, side a does;
 *   turned  both draw one and the light of side b stands elsewhere;
 *   size    both draw one and the near map is `near` units wide on both (width0, read outdoors).
 */
export function shadowProblem(kind, view, a, b, near = 0) {
  if (!kind) return null;
  if (!a?.stats && !b?.stats) return 'no window.__omwShadowStats (needs a TEST_HOOKS engine)';
  if (kind === 'moon') {
    if (VIEWS[view].hour === 21) return b.casts ? 'a shadow map is drawn though Masser is down' : null;
    if (!b.casts) return 'no shadow map though Masser is up (is it a later day than the fourth?)';
    const { elev, dy } = b.stats;
    return elev >= 45 && elev <= 81 && dy < 0.2 ? null : `the light stands ${elev} degrees up with dy ${dy}: not where Masser is at 01:00`;
  }
  if (!a.casts) return 'no shadow map on the before side';
  if (kind === 'none') return b.casts ? 'a shadow map is still drawn indoors' : null;
  if (!b.casts) return 'no shadow map on the after side';
  if (kind === 'size') {
    const [x, y] = [a.stats.width0, b.stats.width0];
    return [x, y].every((w) => nearWidthOk(w, near)) ? null : `the near shadow map is ${x} units wide on the left and ${y} on the right, not ${near}`;
  }
  const turned = apartDeg(a.stats, b.stats);
  return turned >= 5 ? null : `the light turned ${turned === null ? '?' : turned.toFixed(1)} degrees: the lamps do not aim it`;
}

/** Counts what the page hands to the graphics card for `n` animation frames -> { frames, draws, tris } a frame. The two draw calls are only wrapped
 *  while it counts: the frame times are read before. Every pass counts, shadows too; indirect draws do not. */
export const countTriangles = (n = 40) => `new Promise(function(done){var P=self.GPURenderPassEncoder&&GPURenderPassEncoder.prototype;if(!P)return done('null');`
  + 'var d=P.draw,x=P.drawIndexed,c=0,t=0,f=0;function add(count,inst){c++;t+=count/3*(inst===undefined?1:inst);}'
  + 'P.draw=function(a,b){add(a,b);return d.apply(this,arguments);};P.drawIndexed=function(a,b){add(a,b);return x.apply(this,arguments);};'
  + `requestAnimationFrame(function step(){if(f===0){c=0;t=0;}if(++f<=${n})return requestAnimationFrame(step);P.draw=d;P.drawIndexed=x;`
  + `done(JSON.stringify({frames:${n},draws:Math.round(c/${n}),tris:Math.round(t/${n})}));});})`;

/** Whether the engine was given the asset pack, from the openmw.cfg the page wrote, against the boot's query: a problem, or null. Without the pack
 *  on the server both sides of a pair are the same page. */
export function packProblem(cfg, query) {
  const has = /^fallback-archive=openmw-web-assets\.bsa\s*$/m.test(cfg ?? ''), want = !/[?&]noassets\b/.test(query);
  return has === want ? null : want ? 'the engine has no asset pack (is play/moddata missing in the checkout?)' : 'the engine has the asset pack though ?noassets was set';
}

/** OT3-1113: the night light of a clear sky in the engine's own /openmw.cfg against the boot's ?nightamb= , or null; for boots without eye adaptation. */
export function nightAmbProblem(cfg, query) {
  const got = [...String(cfg ?? '').matchAll(/^fallback=Weather_Clear_Ambient_Night_Color,(\d+),(\d+),(\d+)/gm)].at(-1)?.slice(1).map(Number);
  const percent = Number(/[?&]nightamb=(\d+)/.exec(query ?? '')?.[1] ?? 100), want = [32, 35, 42].map((v) => Math.round(v * percent / 100));
  if (!got) return 'no night light of a clear sky in /openmw.cfg';
  return got.join() === want.join() ? null : `the night light of a clear sky is ${got.join()}, not ${want.join()}`;
}

/** One reading of several windows (5 s each) of the engine's clocks: the median of every number. The GPU's longest frame is taken out of its
 *  window's mean first: about one timed frame in ten held 3 ms of something else (2026-12-22). null without a timed window. */
export function medianPerf(windows) {
  const good = (windows ?? []).filter((w) => Number.isFinite(w?.gpuMs) && w.gpuTimed > 2).map((w) => ({ ...w, gpuMs: (w.gpuMs * w.gpuTimed - w.gpuMaxMs) / (w.gpuTimed - 1) }));
  if (!good.length) return null;
  const mid = (v) => { const s = v.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : null; };
  return { windows: good.length, ...Object.fromEntries(['gpuMs', 'gpuShadow', 'gpuBefore', 'gpuScene', 'gpuPost', 'gpuCanvas', 'draws', 'frameMs'].map((k) => [k, mid(good.map((w) => w[k]))])) };
}
/** Every part of a `cost` pair, in ms of the graphics card. */
export function partsNote(a, b) {
  if (!a || !b) return 'GPU time not measured';
  const d = (k) => `${a[k]?.toFixed(2) ?? '-'} -> ${b[k]?.toFixed(2) ?? '-'}`;
  return `GPU ${d('gpuMs')} ms (${(b.gpuMs - a.gpuMs >= 0 ? '+' : '')}${(b.gpuMs - a.gpuMs).toFixed(2)}): shadows ${d('gpuShadow')}, before the scene ${d('gpuBefore')}, scene ${d('gpuScene')}, effects ${d('gpuPost')}, screen ${d('gpuCanvas')}; `
    + `processor ${d('frameMs')} ms, draws ${Math.round(a.draws)} -> ${Math.round(b.draws)}; ${a.windows} and ${b.windows} windows`;
}

/** What the pair costs, from the engine's GPU clock (window.__omwWgpuPerf, WebGPU only, OT3-1893): the whole frame and the shadow pass. */
export function costNote(a, b) {
  if (![a?.gpuMs, b?.gpuMs].every(Number.isFinite)) return 'GPU time not measured';
  const ms = (v) => (Number.isFinite(v) ? v.toFixed(1) : '-');
  return `GPU ${ms(a.gpuMs)} -> ${ms(b.gpuMs)} ms, the shadow pass ${ms(a.gpuShadow)} -> ${ms(b.gpuShadow)}`;
}

/**
 * How far the lamps' shadow light may turn in `ms`, in degrees: lampaim.hpp eases it with a time constant of 0.3 s, over 90 degrees
 * at most between two lamps; 5 for the readings. A limit per reading measured the frame rate (41 degrees at 23 fps, 2026-12-22).
 */
export const turnAllowed = (ms) => 90 * (1 - Math.exp(-Math.max(0, ms) / 300)) + 5;

/** A walk's readings of the shadow light (`t` in ms): the biggest turn between two, and those faster than the ease can go. */
export function turnsOf(samples) {
  const out = { most: 0, ms: 0, jumps: [] };
  for (let i = 1; i < samples.length; i++) {
    const deg = apartDeg(samples[i - 1], samples[i]) ?? 0, ms = samples[i].t - samples[i - 1].t;
    if (deg > out.most) { out.most = deg; out.ms = ms; }
    if (deg > turnAllowed(ms)) out.jumps.push({ deg, ms });
  }
  return out;
}

/** The slow frames of a sample (frame times in ms, in order): those over twice the median, and when each ended, in s. */
export function slowFrames(times) {
  const sorted = [...times].sort((a, b) => a - b), p50 = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const out = [];
  let t = 0;
  for (const ms of times) { t += ms; if (ms > 2 * p50) out.push({ ms: Math.round(ms), at: Math.round(t / 100) / 10 }); }
  return out;
}

/** The engine's own longest frame of a view (globalThis.__omwLong, OT3-1825), its biggest parts first. */
export function longestNote(long) {
  if (!long || !long.ms) return 'the engine named no frame of 100 ms or more';
  const parts = Object.entries(long.ms).filter(([, v]) => v >= 5).sort((a, b) => b[1] - a[1]).slice(0, 4);
  return `the engine's longest: ${Math.round(long.t)} ms, ${parts.map(([k, v]) => `${k} ${Math.round(v)}`).join(', ') || 'no part over 5 ms'}`;
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** The page to show: per look and view, before | after | what changed, one block a renderer. rows: { look, view, renderer, a, b, diff, notes }; a row of look 'meshes' has one picture, b. */
export function lookSheet(rows, title) {
  const stops = rows.filter((r) => r.look === 'meshes'), cast = rows.filter((r) => r.look === 'spells');
  const block = (l) => {
    const mine = rows.filter((r) => r.look === l.name);
    if (!mine.length) return '';
    return `<h2>${esc(l.what)} <small>${esc(l.ticket)}, ${l.on ? 'on in this build' : 'off until decided'}</small></h2><p>${esc(l.look)}</p>`
      + mine.map((r) => `<h3>${esc(r.view)} <small>${esc(r.renderer)}: ${esc(VIEWS[r.view].what)}</small></h3><div class="r">`
        + [['before', r.a], ['after', r.b], ['what changed', r.diff]].map(([t, f]) => `<figure>${f ? `<a href="${esc(f)}"><img src="${esc(f)}" alt="${esc(`${t} ${l.name} ${r.view}`)}"></a>` : '<p>no picture</p>'}<figcaption>${t}</figcaption></figure>`).join('')
        + `</div>${(r.notes ?? []).map((n) => `<p class="n">${esc(n)}</p>`).join('')}`).join('');
  };
  return `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title>
<style>:root{color-scheme:light dark}body{font:15px system-ui,sans-serif;margin:16px;background:Canvas;color:CanvasText}
small{font-weight:normal;opacity:.75}.r{display:grid;grid-template-columns:2fr 2fr 1fr;gap:8px}figure{margin:0}img{width:100%;height:auto;display:block}.n{font-size:13px;opacity:.85}</style>
<h1>${esc(title)}</h1>
${LOOKS.map(block).join('\n')}
${cast.length ? `<h2>Spells <small>OT3-2749, on in this build</small></h2><p>Fire has the orange of its texture (176, 81, 0), not yellow (255, 202, 0), and its shape can be seen.</p>${cast.map((r) => `<h3>${esc(r.view)} <small>${esc(r.renderer)}: ${esc(r.what)}</small></h3><div class="r">${r.files.map((f) => `<figure><a href="${esc(f)}"><img src="${esc(f)}" alt="${esc(f)}"></a></figure>`).join('')}</div>`).join('')}` : ''}
${stops.length ? `<h2>Repaired meshes <small>OT3-2480, on in this build</small></h2>${stops.map((r) => `<h3>${esc(r.view)} <small>${esc(r.renderer)}: ${esc(VIEWS[r.view].what)}</small></h3>${r.b ? `<a href="${esc(r.b)}"><img src="${esc(r.b)}" alt="${esc(r.view)}"></a>` : '<p>no picture</p>'}`).join('')}` : ''}
`;
}
