// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// The plan of s2009: the before/after pictures of the outdoor looks (OT3-1065, play/index.html
// omwOutdoorLooks). Each look has its page switch, the settings.cfg line the switch writes, and the scenes
// that show it: an absolute camera pose (world x, y; the snap finds z), degrees (yaw 0 = north, 90 = east;
// pitch > 0 looks down), a game hour and a weather. Clients are shared: a `before` with every look of the run
// off visits all the scenes, an `after` has one look on, or the looks of a SHARE set, which cannot be seen in
// each other's scenes. The rest is as the page ships it. The poses come from the retail LAND, CELL and LTEX
// records. server/test/outdoorplan.test.ts pins the plan and that every switch really writes its line.
// The ones with `decides` wait for the maintainer's yes and are off by default: they stand first (`together` and `cloudyday` hold `daycolour`, which is on).
// `onAt`: on there already, and still waiting for the other tiers.
import { SPOTS, VIEWS, WEATHER } from './look-ab.mjs';

const BC = 'Bitter Coast Region', AI = 'Ascadian Isles Region', GL = 'Grazelands Region', WG = 'West Gash Region', ASH = 'Ashlands Region', MM = 'Molag Mar Region', IP = 'Isinfier Plains Region';
export const SPAWN = { ...SPOTS.spawn, yaw: 0, pitch: 0 };
const from = (view) => ({ ...SPOTS[VIEWS[view].spot], yaw: VIEWS[view].yaw, pitch: VIEWS[view].pitch });
// The point south-west of Seyda Neen's docks with open sea to the horizon (cell -2,-10), and the bank east of it.
// Open, level snow in the Isinfier Plains of Solstheim (cell -20,20): no obstacle for 1600 units east and south.
const SNOW = { x: -158720, y: 166912, z: 1000 };
// The top of the coast hills west of Seyda Neen (cell -5,-7), 2,600 up, nothing in the way: half the picture south-west is sea.
const HEIGHT = { x: -34048, y: -55552, z: 3000 };
const POINT = { x: -14432, y: -76824, z: 400 }, BANK = { x: -9568, y: -76312, z: 400 }, BEACH = { x: -21088, y: -75800, z: 400 };

export const LOOKS = {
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
    ticket: 'OT3-1253', decides: true, onAt: 'low', line: 'web wind sway = true', what: 'trees, shrubs, reeds and flowers bend in the wind of the weather (it moves: three frames 0.7 s apart, before they are alike, and a clip to judge how it looks)',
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
      { name: 'lamps-balmora', x: -21632, y: -25008, z: 1700, yaw: 0, pitch: 6, hour: 12, weather: 'clear', region: AI, what: 'from the hill south of Balmora, 9,000 units: the street lamps' },
      { name: 'lamps-balmora-night', x: -21632, y: -25008, z: 1700, yaw: 0, pitch: 6, hour: 22, weather: 'clear', region: AI, what: 'the same at 22:00: their paper glows' },
      { name: 'lamps-vivec', x: 30592, y: -73136, z: 800, yaw: 180, pitch: 0, hour: 22, weather: 'clear', region: AI, what: 'Vivec from the north shore at 22:00, 8,900 units: the lanterns of the Redoran canton' },
      { name: 'lamps-vos', x: 88960, y: 115280, z: 3100, yaw: 100, pitch: 15, hour: 12, weather: 'clear', region: GL, what: 'from the slope west of Vos, 9,600 units' },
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
  watercut: { // the pictures must be ALIKE: what is saved is drawn where the water covers it
    ticket: 'OT3-2486', decides: true, line: 'web refraction sky = false', what: 'a saving: before and after must look the same (the sky is no longer drawn under the water). Water moves: hold the difference against that of the two frames of one side',
    scenes: [
      { name: 'watercut-shore', ...POINT, yaw: 240, pitch: 24, hour: 12, weather: 'clear', region: BC, frames: 2, what: 'Seyda Neen, the point past the docks: down at the waterline, where a thin line would show' },
      { name: 'watercut-bank', ...BANK, yaw: 210, pitch: 16, hour: 12, weather: 'clear', region: BC, frames: 2, what: 'the bank east of the docks, a long shallow shelf' },
      { name: 'watercut-lowsun', ...POINT, yaw: 270, pitch: 2, hour: 19, weather: 'clear', region: BC, frames: 2, what: 'west out to sea with the sun low: no floor under the far water, up to the edge of the drawn land' },
      { name: 'watercut-night', ...from('bay'), hour: 0, weather: 'clear', region: BC, frames: 2, what: 'the bay at midnight, when the sky is 10 to 12 draws' },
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
  together: { // the looks the maintainer answers one by one, all at once: `switches` in place of the look's own
    ticket: 'OT3-2742, OT3-1253, OT3-2529', only: 'low', switches: { lowfog: 'web early fog start = 0.4', wind: 'web wind sway = true', daycolour: 'web day colour = true' },
    what: 'low only: the earlier haze, the wind in the plants and the stronger colours, all three on against all three off. Each has a pair of its own; here: do they still look like one picture',
    // Open ground in the hills north of Seyda Neen (cell -3,-8): grass, a fern and four trees at 700 to 1,700 units, ridge behind ridge to 8,100.
    scenes: [
      { name: 'together-clear', x: -16896, y: -59872, z: 900, yaw: 315, pitch: -6, hour: 12, weather: 'clear', region: BC, clip: 8, what: 'the hills north of Seyda Neen, north-west under a clear sky' },
      { name: 'together-cloudy', x: -16896, y: -59872, z: 900, yaw: 315, pitch: -6, hour: 12, weather: 'cloudy', region: BC, clip: 8, what: 'the same in cloudy weather, six of ten rolls there: whiter haze, twice the wind' },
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
export const REGIONS = [BC, AI, GL, WG, ASH, MM, IP];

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
 * grasstint has a client pair of its own: its pictures need ?grass=1, the others are taken as the page ships.
 * relief too: `made` scenes are visited, left and entered again, for a wall gets its generated map when it loads the
 * second time; ?genframems=200 has the maps made on slow frames as well, so both sides have all of them.
 * `differs`: the least share of pixels that must differ, or the pair shows nothing (0.01 is a guess until the first run prints the shares).
 */
export const SHARE = [['seastate', 'wind'], ['todease', 'blizzard'], ['shore', 'ownstage'], ['rainlite', 'wind']];
/** Where a weather is entered from: a teleport into another region sets that region's weather at once. */
export const HOP = { ...SPOTS.hill, yaw: 0, pitch: 0, region: AI };
export const SPAWN_REGION = BC;

/** The page switches a look turns on: { switch: its settings.cfg line }. */
export const switchesOf = (l, tier) => l.switches ?? { [l.look]: typeof l.line === 'string' ? l.line : l.line[tier] };

/**
 * The clients of a run: [{ name, side: 'before' | 'after', tier, base, on: [look], query, lines: [{ look, line, wants }],
 * groups: [{ hour, weather, scenes: [{ ...scene, look }] }] }]. `scenes`: only these (a picture taken again).
 */
export function outdoorPlan({ looks = [], tiers = ['high'], scenes = [] } = {}) {
  for (const l of looks) if (!LOOKS[l]) throw new Error(`unknown look "${l}" (${Object.keys(LOOKS).join(', ')})`);
  for (const t of tiers) if (!/^(low|mid|high)$/.test(t)) throw new Error(`unknown tier "${t}"`);
  const wanted = Object.entries(LOOKS).filter(([look]) => !looks.length || looks.includes(look))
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
    return groups;
  };
  const clients = [];
  for (const tier of tiers) for (const base of new Set(all.map((l) => l.base ?? ''))) {
    const run = all.filter((l) => !l.only || l.only === tier); // a look one tier alone has
    const mine = run.filter((l) => (l.base ?? '') === base);
    if (!mine.length) continue;
    const lines = new Map(run.flatMap((l) => Object.entries(switchesOf(l, tier)))); // a switch two looks share stands in the address once
    const client = (side, on) => clients.push({ name: `${side} ${on.map((l) => l.look).join('+') || mine.map((l) => l.look).join('+')}`, side, tier, base, on: on.map((l) => l.look),
      query: `&tier=${tier}${base}${[...lines.keys()].map((n) => `&${n}=${on.some((l) => n in switchesOf(l, tier)) ? 1 : 0}`).join('')}`,
      lines: [...lines].map(([look, line]) => ({ look, line, wants: on.some((l) => look in switchesOf(l, tier)) })),
      groups: groupsOf(on.length ? on : mine) });
    client('before', []);
    const left = [...mine];
    while (left.length) {
      const on = [];
      for (const l of left) if (on.every((o) => SHARE.some((x) => x.includes(o.look) && x.includes(l.look)))) on.push(l);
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

const minutes = (clients, boot, group, scene, made) => clients.reduce((t, c) => t + boot + c.groups.reduce((u, g) => u + group + g.scenes.length * scene + g.scenes.filter((s) => s.made).length * made, 0), 0);
/** Minutes a plan may take before it is stopped: every wait at its cap. */
export const outdoorMinutes = (clients) => Math.ceil(10 + minutes(clients, 7, 5, 2.5, 10));
/** Minutes it should take: a boot 3, an hour and weather 1, a scene 0.8 (15 s of settling, 5 of measuring, the way there), 2 more to have its maps made. */
export const outdoorExpected = (clients) => Math.ceil(minutes(clients, 3, 1, 0.8, 2));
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

const clock = (h) => `${Math.floor(h)}:${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
/** The page for the maintainer: a row a scene, before beside after, the difference, the cost. */
export function outdoorSheet(rows, renderer) {
  const all = (s) => (s?.files ?? [s?.file]).map(img).join('') + (s?.clip ? `<video src="${esc(s.clip)}" controls loop muted autoplay></video>` : ''); // every frame of a scene that moves
  const img = (f) => (f ? `<a href="${esc(f)}"><img src="${esc(f)}" alt="${esc(f)}"></a>` : '-');
  let last = '';
  const body = rows.map((r) => {
    const head = r.look === last ? '' : `<tr><th colspan="4" class="h">${esc(r.look)} (${esc(r.ticket)})${r.decides ? `: off until you say yes${LOOKS[r.look]?.onAt ? `, but on at ${LOOKS[r.look].onAt}` : ''}` : ''}<div class="w">${esc(r.lookWhat)}</div></th></tr>`;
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
