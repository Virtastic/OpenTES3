// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1065: the graphics overhaul's looks, indoors too (play/index.html omwOutdoorLooks): each is on for its tiers, off for a
// capped integrated GPU when it says so, off with ?x=0, on with ?x=1, off for everyone with [fx] off, and
// named in fx= telemetry when it is on. The page's own settings block is run as it is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { FX_EFFECTS } from '../src/config';
import { bootPage as boot, hasPage, pageLib as lib } from './outdoorpage';
import { srcMatch } from './srcassert';

const opts = hasPage ? {} : { skip: 'play/ is not part of the server image' };
const IGPU = 'ANGLE (Intel, Intel(R) UHD Graphics 630, OpenGL 4.6)';

/** name -> the setting it writes, its value when on, the tiers it is on for, and whether a capped iGPU keeps it. */
const LOOKS: Record<string, { key: string; on: string | Record<string, string>; tiers: string[]; igpu: boolean; only?: string; not?: string; capped?: boolean }> = {
  lampamb: { key: 'Shaders/web lamp ambient', on: '0.08', tiers: ['low', 'mid', 'high'], igpu: true }, // no GPU name here: no HDR scene
  lampshadow: { key: 'Shaders/web lamp shadow', on: 'true', tiers: [], igpu: true }, // off for Christmas: next to nothing to see in s2005's rooms
  roomshape: { key: 'Shaders/web room shape', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  shadeshape: { key: 'Shaders/web shade shape', on: '1', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  skycurve: { key: 'Shaders/web sky curve', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  dullrock: { key: 'Shaders/web dull edge', on: 'true', tiers: ['mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  agediron: { key: 'Shaders/web aged iron', on: 'true', tiers: ['high'], igpu: false }, // on: the maintainer, 2026-12-27
  farflame: { key: 'Shaders/web particle min pixels', on: '3', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  softdark: { key: 'Shaders/web soft darkness', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  lavalight: { key: 'Shaders/web lava light', on: 'true', tiers: [], igpu: true }, // off until the maintainer's yes (A/B first)
  cleanhair: { key: 'Models/mesh fix hair', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  peoplecap: { key: 'Shaders/web people cap', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // the maintainer, 2026-12-23
  moonlight: { key: 'Shaders/web moon light', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  moonsoft: { key: 'Shaders/web moon soft', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  lownight: { key: 'Shaders/web low night', on: 'true', tiers: [], igpu: true }, // off until a picture was seen (OT3-3778)
  lowsky: { key: 'Shaders/web low sky', on: 'true', tiers: [], igpu: true }, // off until a picture was seen (OT3-3619)
  suncap: { key: 'Shaders/web sun cap', on: 'true', tiers: ['low', 'mid'], igpu: true, capped: true }, // and a capped high, not a card's (the maintainer, 2026-12-23)
  snowsoft: { key: 'Shaders/web snow soft', on: 'true', tiers: [], igpu: true }, // off until pictures were judged (OT3-1317)
  lampcolour: { key: 'Post Processing/web lamp colour', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // does nothing where the filmic curve is off
  flameglow: { key: 'Shaders/web flame glow', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  flamebreath: { key: 'Shaders/web flame breath', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  daycolour: { key: 'Post Processing/web day colour', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // the maintainer, 2026-12-23
  contact: { key: 'Post Processing/web contact shadows', on: 'true', tiers: ['mid', 'high'], igpu: false },
  cloudshade: { key: 'Post Processing/web cloud shade', on: 'true', tiers: ['mid', 'high'], igpu: false, not: 'low' }, // on: the maintainer, 2026-12-27
  smaa: { key: 'Post Processing/web smaa', on: 'true', tiers: ['high'], igpu: false },
  calmleaves: { key: 'Post Processing/web calm leaves', on: 'true', tiers: ['low', 'mid'], igpu: true, capped: true }, // on: the maintainer, 2026-12-27
  worldedge: { key: 'Post Processing/web world edges', on: 'true', tiers: [], igpu: true }, // off until a picture was seen (OT3-3672)
  roomcolour: { key: 'Shaders/web room colour', on: 'true', tiers: [], igpu: true }, // off until pictures were judged (OT3-3771)
  snoweye: { key: 'Post Processing/web snow eye', on: 'true', tiers: [], igpu: true }, // off until pictures were judged (OT3-3770)
  distland: { key: 'Terrain/composite map resolution', on: '1024', tiers: ['high'], igpu: false },
  seastate: { key: 'Water/web sea state', on: { low: '1', mid: '2', high: '2' }, tiers: ['low', 'mid', 'high'], igpu: true }, // the maintainer's yes of 2026-12-22
  shore: { key: 'Water/web shore tint', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  waterhue: { key: 'Water/web water hue', on: 'true', tiers: ['mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  bodysplash: { key: 'Water/web body splash', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  wakefoam: { key: 'Water/web wake foam', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  ghosts: { key: 'Shaders/clean ghosts', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true },
  stars: { key: 'Shaders/web star field', on: 'true', tiers: ['mid', 'high'], igpu: true },
  starlite: { key: 'Shaders/web star quads', on: 'true', tiers: ['low'], igpu: true }, // on: the maintainer, 2026-12-27
  grasstint: { key: 'Groundcover/web ground tint', on: 'true', tiers: [], igpu: true }, // off until the maintainer's yes
  treeshade: { key: 'Shaders/web tree shade', on: 'true', tiers: ['mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  wetshade: { key: 'Shaders/web wet tree shade', on: 'true', tiers: ['mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  softrim: { key: 'Shaders/web soft rim', on: 'true', tiers: ['high'], igpu: false }, // on: the maintainer, 2026-12-27
  wind: { key: 'Shaders/web wind sway', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  grain: { key: 'Shaders/web self grain', on: 'true', tiers: ['mid', 'high'], igpu: false }, // row 67; not on an iGPU: up to 8 reads a ground pixel, not measured
  grainfar: { key: 'Shaders/web far grain', on: 'true', tiers: ['mid', 'high'], igpu: false }, // on: the maintainer, 2026-12-27
  relief: { key: 'Shaders/web new relief', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true },
  ownstage: { key: 'Terrain/object paging script state', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true },
  todease: { key: 'Game/web ease time of day', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  blizzard: { key: 'Game/web blizzard anchor', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  calmflash: { key: 'Game/web calm lightning', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  shelter: { key: 'Shaders/weather particle occlusion', on: 'true', tiers: ['mid', 'high'], igpu: false }, // on: the maintainer, 2026-12-27
  dryroof: { key: 'Shaders/web dry under roofs', on: 'true', tiers: [], igpu: false }, // off until a picture was seen; needs the wet ground, which mid and high on a card have
  mirror: { key: 'Water/web reflection distance', on: '8192', tiers: [], igpu: false }, // off until the maintainer's yes (A/B first)
  snugshadow: { key: 'Shadows/web snug fit', on: 'true', tiers: ['high'], igpu: true }, // on: the maintainer, 2026-12-27
  ownshadow: { key: 'Shadows/web own shadow', on: 'true', tiers: ['high'], igpu: false }, // on: the maintainer, 2026-12-27
  farlamps: { key: 'Terrain/object paging lamps', on: 'true', tiers: ['mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  farpose: { key: 'Terrain/object paging pose', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  swapease: { key: 'Terrain/object paging ease motion', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  farbeasts: { key: 'Game/web far creatures', on: 'true', tiers: ['low'], igpu: true }, // on: the maintainer, 2026-12-27
  smallfar: { key: 'Terrain/object paging nearest use', on: 'true', tiers: ['mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  farleave: { key: 'Game/web far players leave', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  sharpland: { key: 'Terrain/composite map level', on: '1', tiers: ['mid'], igpu: true, capped: true }, // on: the maintainer, 2026-12-27
  farhills: { key: 'Terrain/vertex lod mod', on: '0', tiers: ['mid', 'high'], igpu: false }, // on: the maintainer, 2026-12-27
  groundpass: { key: 'Terrain/web ground one pass', on: 'true', tiers: [], igpu: false }, // off until its pictures were seen (OT3-1073)
  plume: { key: 'Shaders/web plume light', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true },
  plumewind: { key: 'Shaders/web plume wind', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  ashnight: { key: 'Shaders/web ash night', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  fulldust: { key: 'Shaders/web full dust', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  steamfade: { key: 'Shaders/web steam fade', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  eventrail: { key: 'Shaders/web even trails', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  ashstream: { key: 'Game/web ash stream', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  evenlight: { key: 'Shaders/web even light', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  grit: { key: 'Shaders/web storm grit', on: { mid: '600', high: '1200' }, tiers: [], igpu: false, not: 'low' }, // off until pictures were judged
  splash: { key: 'Shaders/web rain splashes', on: { mid: '200', high: '300' }, tiers: ['mid', 'high'], igpu: false, not: 'low' }, // on: the maintainer, 2026-12-27
  rainlamps: { key: 'Shaders/web rain lamps', on: 'true', tiers: ['mid', 'high'], igpu: false }, // on: the maintainer, 2026-12-27
  farrain: { key: 'Shaders/web far rain', on: 'true', tiers: [], igpu: false, not: 'low' }, // off until pictures were judged
  windowlight: { key: 'Shaders/web window light', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  watercut: { key: 'Water/web refraction sky', on: 'false', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  watercull: { key: 'Water/web skip unseen pictures', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // a saving nobody sees (OT3-3577)
  refrdist: { key: 'Water/web refraction distance', on: '8192', tiers: ['mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  smoothmap: { key: 'Map/web smooth world map', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  ripplebody: { key: 'Water/web ripple bodies', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  whitewater: { key: 'Shaders/web white water', on: 'true', tiers: ['mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  fallfoam: { key: 'Water/web fall foam', on: 'true', tiers: [], igpu: true }, // off: it drew nothing (27 December 2026); not in the release of 1 January, the maintainer's word
  fallripple: { key: 'Water/web fall ripples', on: 'true', tiers: ['high'], igpu: false }, // on: the maintainer, 2026-12-27
  fallspeed: { key: 'Models/mesh fall speed', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  rainlite: { key: 'Water/rain ripple detail', on: '1', tiers: ['low'], igpu: true }, // a saving on low (the maintainer, 2026-12-23); a switch on the others (OT3-3601)
  lowfog: { key: 'Fog/web early fog start', on: '0.4', tiers: [], igpu: true, only: 'low' }, // off until the maintainer's yes (A/B first)
  stormfog: { key: 'Fog/web storm fog', on: 'true', tiers: ['low'], igpu: true, only: 'low' }, // on: the maintainer, 2026-12-27
  meshround: { key: 'Models/mesh round outlines', on: 'true', tiers: ['high'], igpu: false }, // on: the maintainer, 2026-12-27
  meshflat: { key: 'Models/mesh face normals', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  weaponclose: { key: 'Models/weapon close up', on: 'true', tiers: ['mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  stormsight: { key: 'Fog/web original storm', on: 'true', tiers: [], igpu: true }, // off until a picture was judged (OT3-3696)
  cityfog: { key: 'Fog/web original city fog', on: 'true', tiers: [], igpu: true }, // off until a picture was judged (OT3-3706)
  animblend: { key: 'Game/smooth animation transitions', on: 'true', tiers: [], igpu: true }, // off until the maintainer's yes (seen in motion first)
  legturn: { key: 'Game/web leg turn', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  bodyslope: { key: 'Game/web body slope', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
  idlegestures: { key: 'Game/web idle gestures', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // the original's, lost in the shared world
  onename: { key: 'Game/web one name', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // on: the maintainer, 2026-12-27
};

test('the page and this file name the same looks, and the server can switch each off', opts, () => {
  assert.deepEqual(Object.keys(lib().omwOutdoorLooks()), Object.keys(LOOKS));
  for (const name of Object.keys(LOOKS)) assert.ok((FX_EFFECTS as readonly string[]).includes(name), `${name} is in FX_EFFECTS`);
});

for (const [name, l] of Object.entries(LOOKS)) {
  test(`${name}: tiers ${l.tiers.join('+')}, ?${name}=0|1, the [fx] off list, an integrated GPU, fx=`, opts, () => {
    for (const tier of l.only ? [l.only] : ['low', 'mid', 'high'].filter((t) => t !== l.not)) {
      const want = l.tiers.includes(tier), on = typeof l.on === 'string' ? l.on : l.on[tier];
      const b = boot(`?stream&tier=${tier}${name === 'stars' ? '&starlite=0' : ''}`); // starlite brings the star field along (OT3-3716)
      assert.equal(b.cfg.get(l.key) === on, want, `${tier}: ${l.key} = ${b.cfg.get(l.key)}`);
      assert.equal(b.fx[name], want, `${tier}: fx`);
      assert.equal(boot(`?stream&tier=${tier}&${name}=0`).fx[name], false, `${tier} ?${name}=0`);
      assert.equal(boot(`?stream&tier=${tier}&${name}=1`).cfg.get(l.key), on, `${tier} ?${name}=1`);
      assert.equal(boot(`?stream&tier=${tier}`, { off: [name] }).fx[name], false, `${tier} [fx] off`);
    }
    if (l.not) assert.equal(boot(`?stream&tier=${l.not}&${name}=1`).fx[name], false, `never on ${l.not}`);
    // deviceMemory 8 is high; the same machine with an integrated GPU is capped (omwTierGpuCap).
    assert.equal(boot('?stream').fx[name], l.tiers.includes('high'));
    assert.equal(boot('?stream', { gl: IGPU }).fx[name], !!l.capped || (l.igpu && l.tiers.includes('high')), 'integrated GPU');
    assert.equal(boot('?stream', { gl: 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060)', off: ['hdr'] }).fx[name], l.tiers.includes('high'), 'a card without the float scene');
    assert.match(lib().omwFxTelemetry({ [name]: true }, 'chrome'), new RegExp(` fx=${name} `));
  });
}

test('mirror (OT3-2417): land and buildings come into the reflection with the distance, and ?refldetail= still wins', opts, () => {
  const v = (q: string) => boot(q).cfg.get('Water/reflection detail');
  assert.deepEqual([v('?stream&tier=high'), v('?stream&tier=high&mirror=1'), v('?stream&tier=high&mirror=1&norefl=1'), v('?stream&tier=high&mirror=1&refldetail=1')], ['0', '2', '0', '1']);
});

test('relief (OT3-2511): ?relief=old is the relief before, and maps can be made on slow frames for a picture', opts, () => {
  const v = (q: string, k: string) => boot(q).cfg.get(`Shaders/${k}`);
  assert.deepEqual(['', '&relief=old', '&relief=0', '&relief=1'].map((q) => v(`?stream&tier=high${q}`, 'web new relief')), ['true', 'false', 'false', 'true']);
  assert.deepEqual(['', '&genframems=200', '&genframems=x'].map((q) => v(`?stream&tier=high${q}`, 'web generated maps frame ms')), ['18', '200', '18']);
});

test('farhills (OT3-1128): ?vlod= still wins, and without it the land is thinned as before', opts, () => {
  const v = (q: string) => boot(`?stream&tier=mid${q}`).cfg.get('Terrain/vertex lod mod');
  assert.deepEqual([v(''), v('&farhills=0'), v('&farhills=1&vlod=-1')], ['0', '-1', '-1']);
});

test('distland (OT3-2065): the three values move together, the QA switches win, the other tiers keep theirs', opts, () => {
  const v = (q: string) => { const c = boot(q).cfg; return [c.get('Terrain/composite map resolution'), c.get('Terrain/lod factor'), c.get('Terrain/object paging min size')]; };
  assert.deepEqual(v('?stream&tier=high'), ['1024', '1.25', '0.003']);
  assert.deepEqual(v('?stream&tier=high&distland=0'), [undefined, '1.0', '0.005']);
  assert.deepEqual(v('?stream&tier=mid'), [undefined, '1.0', '0.005']); // OT3-2607: 0.01 let barrels and plants pop in with their cell
  assert.deepEqual([v('?stream&tier=mid&minsize=0.01')[2], v('?stream&tier=mid&minsize=x')[2]], ['0.01', '0.005']);
  assert.deepEqual(v('?stream&tier=low'), [undefined, '1.0', '0.02']);
  assert.deepEqual(v('?stream&tier=high&compres=512&lodfactor=2'), ['512', '2', '0.003']);
});

test('rainlite (OT3-2503, OT3-3601): two ring grids on low; medium and high keep five, on built-in graphics too, unless asked', opts, () => {
  const v = (q: string) => { const b = boot(`?stream&${q}`); return [b.cfg.get('Water/rain ripple detail'), b.fx.rainlite]; };
  assert.deepEqual([v('tier=low'), v('tier=low&rainlite=0'), v('tier=mid'), v('tier=high'), v('tier=mid&rainlite=1'), v('tier=high&rainlite=1')],
    [['1', true], ['2', false], ['2', false], ['2', false], ['1', true], ['1', true]]);
  assert.deepEqual(['', '&rainlite=1'].map((q) => boot(`?stream${q}`, { gl: IGPU }).cfg.get('Water/rain ripple detail')), ['2', '1']);
});

test('grit (OT3-1291): never on low, and an integrated GPU that is capped flies what medium does', opts, () => {
  const v = (q: string, over = {}) => boot(`?stream&${q}`, over).cfg.get('Shaders/web storm grit');
  assert.deepEqual([v('tier=low&grit=1'), v('grit=1'), v('grit=1', { gl: IGPU })], ['0', '1200', '600']);
  assert.equal(boot('?stream&tier=low&grit=1').fx.grit, false);
});

test('shore on low (OT3-2489): the tint is part of the water colour, so ?shore=1 brings that too; ?uwcolor=0 and the kill list still win', opts, () => {
  const v = (q: string, over = {}) => { const b = boot(`?stream&${q}`, over); return [b.cfg.get('Water/web water colour'), b.cfg.get('Water/web shore tint'), b.fx.uwcolor]; };
  assert.deepEqual(v('tier=low'), ['2', 'true', true]); // on for low (the maintainer, 2026-12-27)
  assert.deepEqual(v('tier=low&shore=0'), ['1', 'false', false]);
  assert.deepEqual(v('tier=low&shore=1'), ['2', 'true', true]);
  assert.deepEqual(v('tier=low&shore=1&uwcolor=0'), ['0', 'true', false]);
  assert.deepEqual(v('tier=low&shore=1', { off: ['uwcolor'] }), ['0', 'true', false]);
  assert.deepEqual(v('tier=mid&shore=1'), ['2', 'true', true]);
});

test('aniso (OT3-2487): 16 on every tier; ?aniso=8 for a picture to judge, and nothing else', opts, () => {
  const v = (q: string) => boot(`?stream&${q}`).cfg.get('General/anisotropy');
  assert.deepEqual([v('tier=low'), v('tier=mid'), v('tier=high'), v('tier=low&aniso=8'), v('tier=low&aniso=4'), v('tier=low&aniso=99')], ['16', '16', '16', '8', '4', '16']);
});

test('the red flash of a blow (OT3-3070): off where the computer asks for reduced motion, as a default only; everybody else keeps it', opts, () => {
  const v = (asks: boolean) => boot('?stream', { media: (q) => ({ matches: asks && q === '(prefers-reduced-motion: reduce)' }) });
  assert.equal(v(true).cfg.get('GUI/hit fader'), 'false');
  for (const b of [v(false), boot('?stream')]) assert.ok(!b.text.includes('hit fader')); // the second: a browser that cannot say
  assert.equal(v(true).text.replace('[GUI]\nhit fader = false\n', ''), v(false).text, 'and nothing else changes');
  // The engine still knows the setting, and it covers the flash of a blow that landed on the simulator too (mp.hitFlash).
  const wm = new URL('../../openmw/apps/openmw/mwgui/windowmanagerimp.cpp', import.meta.url);
  if (existsSync(wm)) srcMatch(readFileSync(wm, 'utf8'), /::activateHitOverlay\(bool interrupt\)\s*\{\s*if \(!Settings::gui\(\)\.mHitFader\)\s*return;/);
});

test('OT3-2609, OT3-2501, OT3-1123: the simulator, which draws nothing, takes the shapes as the file has them whatever its settings say', opts, () => {
  const engine = new URL('../../openmw/apps/openmw/engine.cpp', import.meta.url);
  if (!existsSync(engine)) return;
  const src = readFileSync(engine, 'utf8');
  srcMatch(src, /const bool drawn = std::getenv\("OPENMW_HEADLESS"\) == nullptr;/);
  for (const [set, name] of [['setMeshSmoothNormals', 'mMeshSmoothNormals'], ['setMeshFaceNormals', 'mMeshFaceNormals'], ['setRoundOutlines', 'mMeshRoundOutlines']])
    srcMatch(src, new RegExp(`${set}\\(drawn && Settings::models\\(\\)\\.${name}\\);`));
});

// What the server of 25 December knows (server/src/config.ts of 40fbfa0f6). Any other word stops it, after a way back to its images.
const CHRISTMAS_FX = ('adapt animblend blizzard bloom caustics contact daycolour distland exact farhills farlamps filmic foam gennormals ghosts godrays grain grass grasstint ' +
  'hdr idlegestures lampamb lampcolour lampshadow lavalight lowfog mirror moonlight ownstage pbr peoplecap plume rainlite relief roomshape seastate shore ' +
  'smaa ssao stars startbytes suncap todease uwcolor vd24k volfog watercut wgappear wgfadehold wgkeep wgshipped wind').split(' ');
test('OPS-RECOVERY names every word of [fx] off that the Christmas server would not start with', opts, () => {
  const doc = new URL('../../docs/OPS-RECOVERY.md', import.meta.url);
  if (!existsSync(doc)) return;
  const list = /New since Christmas:\s([^.]*)\./.exec(readFileSync(doc, 'utf8'))?.[1] ?? '';
  assert.deepEqual([...list.matchAll(/`(\w+)`/g)].map((m) => m[1]).sort(), FX_EFFECTS.filter((w) => !CHRISTMAS_FX.includes(w)).sort());
});
