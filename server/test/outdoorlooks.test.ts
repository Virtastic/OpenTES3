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
const LOOKS: Record<string, { key: string; on: string | Record<string, string>; tiers: string[]; igpu: boolean; only?: string; capped?: boolean }> = {
  lampamb: { key: 'Shaders/web lamp ambient', on: '0.08', tiers: ['low', 'mid', 'high'], igpu: true }, // no GPU name here: no HDR scene
  lampshadow: { key: 'Shaders/web lamp shadow', on: 'true', tiers: [], igpu: true }, // off for Christmas: next to nothing to see in s2005's rooms
  roomshape: { key: 'Shaders/web room shape', on: 'true', tiers: ['low', 'high'], igpu: true }, // low and high: the maintainer, 2026-12-23; medium has no picture
  lavalight: { key: 'Shaders/web lava light', on: 'true', tiers: [], igpu: true }, // off until the maintainer's yes (A/B first)
  peoplecap: { key: 'Shaders/web people cap', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // the maintainer, 2026-12-23
  moonlight: { key: 'Shaders/web moon light', on: 'true', tiers: ['mid', 'high'], igpu: true }, // the maintainer's yes, 2026-12-22
  suncap: { key: 'Shaders/web sun cap', on: 'true', tiers: ['low', 'mid'], igpu: true, capped: true }, // and a capped high, not a card's (the maintainer, 2026-12-23)
  lampcolour: { key: 'Post Processing/web lamp colour', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // does nothing where the filmic curve is off
  daycolour: { key: 'Post Processing/web day colour', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // the maintainer, 2026-12-23
  contact: { key: 'Post Processing/web contact shadows', on: 'true', tiers: ['mid', 'high'], igpu: false },
  smaa: { key: 'Post Processing/web smaa', on: 'true', tiers: ['high'], igpu: false },
  distland: { key: 'Terrain/composite map resolution', on: '1024', tiers: ['high'], igpu: false },
  seastate: { key: 'Water/web sea state', on: { low: '1', mid: '2', high: '2' }, tiers: ['low', 'mid', 'high'], igpu: true }, // the maintainer's yes of 2026-12-22
  shore: { key: 'Water/web shore tint', on: 'true', tiers: [], igpu: true }, // off until the maintainer's yes (A/B first)
  ghosts: { key: 'Shaders/clean ghosts', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true },
  stars: { key: 'Shaders/web star field', on: 'true', tiers: ['mid', 'high'], igpu: true },
  grasstint: { key: 'Groundcover/web ground tint', on: 'true', tiers: [], igpu: true }, // off until the maintainer's yes
  wind: { key: 'Shaders/web wind sway', on: 'true', tiers: ['low'], igpu: true }, // low: the maintainer, 2026-12-23; medium and high not asked
  grain: { key: 'Shaders/web self grain', on: 'true', tiers: ['mid', 'high'], igpu: false }, // row 67; not on an iGPU: up to 8 reads a ground pixel, not measured
  relief: { key: 'Shaders/web new relief', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true },
  ownstage: { key: 'Terrain/object paging script state', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true },
  todease: { key: 'Game/web ease time of day', on: 'true', tiers: [], igpu: true }, // off until the maintainer's yes (A/B first)
  blizzard: { key: 'Game/web blizzard anchor', on: 'true', tiers: [], igpu: true }, // off until the maintainer's yes (A/B first)
  mirror: { key: 'Water/web reflection distance', on: '8192', tiers: [], igpu: false }, // off until the maintainer's yes (A/B first)
  farlamps: { key: 'Terrain/object paging lamps', on: 'true', tiers: [], igpu: true }, // off until the maintainer's yes (A/B first)
  farhills: { key: 'Terrain/vertex lod mod', on: '0', tiers: [], igpu: false }, // off until the maintainer's yes (A/B first)
  plume: { key: 'Shaders/web plume light', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true },
  watercut: { key: 'Water/web refraction sky', on: 'false', tiers: [], igpu: true }, // a saving; off until its pictures are alike
  rainlite: { key: 'Water/rain ripple detail', on: '1', tiers: ['low'], igpu: true, only: 'low' }, // a saving on low (the maintainer, 2026-12-23)
  lowfog: { key: 'Fog/web early fog start', on: '0.4', tiers: [], igpu: true, only: 'low' }, // off until the maintainer's yes (A/B first)
  animblend: { key: 'Game/smooth animation transitions', on: 'true', tiers: [], igpu: true }, // off until the maintainer's yes (seen in motion first)
  idlegestures: { key: 'Game/web idle gestures', on: 'true', tiers: ['low', 'mid', 'high'], igpu: true }, // the original's, lost in the shared world
};

test('the page and this file name the same looks, and the server can switch each off', opts, () => {
  assert.deepEqual(Object.keys(lib().omwOutdoorLooks()), Object.keys(LOOKS));
  for (const name of Object.keys(LOOKS)) assert.ok((FX_EFFECTS as readonly string[]).includes(name), `${name} is in FX_EFFECTS`);
});

for (const [name, l] of Object.entries(LOOKS)) {
  test(`${name}: tiers ${l.tiers.join('+')}, ?${name}=0|1, the [fx] off list, an integrated GPU, fx=`, opts, () => {
    for (const tier of l.only ? [l.only] : ['low', 'mid', 'high']) {
      const want = l.tiers.includes(tier), on = typeof l.on === 'string' ? l.on : l.on[tier];
      const b = boot(`?stream&tier=${tier}`);
      assert.equal(b.cfg.get(l.key) === on, want, `${tier}: ${l.key} = ${b.cfg.get(l.key)}`);
      assert.equal(b.fx[name], want, `${tier}: fx`);
      assert.equal(boot(`?stream&tier=${tier}&${name}=0`).fx[name], false, `${tier} ?${name}=0`);
      assert.equal(boot(`?stream&tier=${tier}&${name}=1`).cfg.get(l.key), on, `${tier} ?${name}=1`);
      assert.equal(boot(`?stream&tier=${tier}`, { off: [name] }).fx[name], false, `${tier} [fx] off`);
    }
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

test('farhills (OT3-1128): ?vlod= still wins, and without either the land is thinned as before', opts, () => {
  const v = (q: string) => boot(`?stream&tier=mid${q}`).cfg.get('Terrain/vertex lod mod');
  assert.deepEqual([v(''), v('&farhills=1'), v('&farhills=1&vlod=-1')], ['-1', '0', '-1']);
});

test('distland (OT3-2065): the three values move together, the QA switches win, the other tiers keep theirs', opts, () => {
  const v = (q: string) => { const c = boot(q).cfg; return [c.get('Terrain/composite map resolution'), c.get('Terrain/lod factor'), c.get('Terrain/object paging min size')]; };
  assert.deepEqual(v('?stream&tier=high'), ['1024', '1.25', '0.003']);
  assert.deepEqual(v('?stream&tier=high&distland=0'), [undefined, '1.0', '0.005']);
  assert.deepEqual(v('?stream&tier=mid'), [undefined, '1.0', '0.01']);
  assert.deepEqual(v('?stream&tier=low'), [undefined, '1.0', '0.02']);
  assert.deepEqual(v('?stream&tier=high&compres=512&lodfactor=2'), ['512', '2', '0.003']);
});

test('rainlite (OT3-2503): low only, as WebGPU has the water with two ring grids baked for low alone', opts, () => {
  const v = (q: string) => { const b = boot(`?stream&${q}`); return [b.cfg.get('Water/rain ripple detail'), b.fx.rainlite]; };
  assert.deepEqual([v('tier=low'), v('tier=low&rainlite=0'), v('tier=mid&rainlite=1'), v('tier=high&rainlite=1')], [['1', true], ['2', false], ['2', false], ['2', false]]);
});

test('shore on low (OT3-2489): the tint is part of the water colour, so ?shore=1 brings that too; ?uwcolor=0 and the kill list still win', opts, () => {
  const v = (q: string, over = {}) => { const b = boot(`?stream&${q}`, over); return [b.cfg.get('Water/web water colour'), b.cfg.get('Water/web shore tint'), b.fx.uwcolor]; };
  assert.deepEqual(v('tier=low'), ['1', 'false', false]);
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
