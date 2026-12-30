// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1731: the [telemetry] line says which look effects this session runs (fx=) and from which
// browser family (fam=), so hotfix 15's watch (docs/graphics-overhaul/hotfix15-watch.md) can cut
// frame time by effect and family. fx= comes from the settings.cfg defaults layer the page wrote.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { OUTDOOR_FX } from '../src/config';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const lib = (): Any => {
  const m = /\/\*RENDERER\*\/([\s\S]*?)\/\*END RENDERER\*\//.exec(html);
  assert.ok(m, 'RENDERER block present');
  return new Function(`${m[1]}; return { omwFxTelemetry, omwFxFromSettings };`)();
};

const CFG_HIGH = '[Camera]\nviewing distance = 24576.0\n[Shaders]\npbr lite = true\nweb generated normal maps = 2\n[Water]\nweb caustics = true\nweb water colour = 2\nweb shore foam = true\n[Fog]\nweb aerial haze = true\n'
  + '[Post Processing]\nenabled = true\nchain = ssao,godrays,bloomlinear,adjustments\nweb float scene = true\nweb filmic = true\nweb eye adaptation = true\n';

test('omwFxFromSettings reads what the defaults layer turns on', opts, () => {
  const { omwFxFromSettings } = lib();
  assert.deepEqual(omwFxFromSettings(CFG_HIGH), { ssao: true, godrays: true, volfog: true, hdr: true, adapt: true, filmic: true, caustics: true, foam: true, uwcolor: true,
    pbr: true, gennormals: true, bloom: true, vd24k: true, grass: false, ...Object.fromEntries(OUTDOOR_FX.map((n) => [n, false])) }, 'the looks of OUTDOOR_FX (OT3-1065) write their own lines: outdoorlooks.test.ts');
  // Rows 33-36 one at a time: each reads only its own key.
  const one = (cfg: string) => Object.entries(omwFxFromSettings(cfg)).filter(([, v]) => v).map(([k]) => k);
  assert.deepEqual(one('[Shaders]\npbr lite = true\n'), ['pbr']);
  assert.deepEqual(one('[Shaders]\npbr lite = false\n'), []);
  assert.deepEqual(one('[Shaders]\nweb generated normal maps = 1\n'), ['gennormals']);
  assert.deepEqual(one('[Shaders]\nweb generated normal maps = 0\n'), []);
  assert.deepEqual(one('[Post Processing]\nenabled = true\nchain = bloomlinear,adjustments\n'), ['bloom']);
  assert.deepEqual(one('[Post Processing]\nenabled = false\nchain = bloomlinear,adjustments\n'), []);
  assert.deepEqual(one('[Camera]\nviewing distance = 24576.0\n'), ['vd24k']);
  assert.deepEqual(one('[Camera]\nviewing distance = 16384.0\n'), []);
  assert.deepEqual(one('[Groundcover]\nprocedural = true\n'), ['grass']);
  assert.deepEqual(one('[Groundcover]\nprocedural = false\n'), []);
  assert.deepEqual(one('[Shaders]\nweb lamp ambient = 0.08\n'), ['lampamb']);
  assert.deepEqual(one('[Shaders]\nweb lamp ambient = 0\n'), []);
  assert.deepEqual(one('[Shaders]\nweb lamp shadow = true\n'), ['lampshadow']);
  assert.deepEqual(one('[Shaders]\nweb room shape = true\n'), ['roomshape']);
  assert.deepEqual(one('[Shaders]\nweb room colour = true\n'), ['roomcolour']);
  assert.deepEqual(one('[Shaders]\nweb lava light = true\n'), ['lavalight']);
  assert.deepEqual(one('[Shaders]\nweb shade shape = 1\n'), ['shadeshape']);
  assert.deepEqual(one('[Shaders]\nweb sky curve = true\n'), ['skycurve']);
  assert.deepEqual(one('[Shaders]\nweb dull edge = true\n'), ['dullrock']);
  assert.deepEqual(one('[Shaders]\nweb aged iron = true\n'), ['agediron']);
  assert.deepEqual(one('[Shaders]\nweb soft darkness = true\n'), ['softdark']);
  assert.deepEqual(one('[Models]\nmesh fix hair = true\n'), ['cleanhair']);
  assert.deepEqual(one('[Shaders]\nweb particle min pixels = 3\n'), ['farflame']);
  assert.deepEqual(one('[Shaders]\nweb particle min pixels = 0\n'), []);
  assert.deepEqual(one('[Shaders]\nweather particle occlusion = true\n'), ['shelter']);
  assert.deepEqual(one('[Shaders]\nweb dry under roofs = true\n'), ['dryroof']);
  assert.deepEqual(one('[Terrain]\nobject paging pose = true\n'), ['farpose']);
  assert.deepEqual(one('[Terrain]\nobject paging ease motion = true\n'), ['swapease']);
  assert.deepEqual(one('[Game]\nweb far players leave = true\n'), ['farleave']);
  assert.deepEqual(one('[Game]\nweb calm lightning = true\n'), ['calmflash']);
  assert.deepEqual(one('[Water]\nweb body splash = true\n'), ['bodysplash']);
  assert.deepEqual(one('[Water]\nweb wake foam = true\n'), ['wakefoam']);
  assert.deepEqual(one('[Shaders]\nweb ash night = true\n'), ['ashnight']);
  assert.deepEqual(one('[Shaders]\nweb full dust = true\n'), ['fulldust']);
  assert.deepEqual(one('[Shaders]\nweb even trails = true\n'), ['eventrail']);
  assert.deepEqual(one('[Shaders]\nweb steam fade = true\n'), ['steamfade']);
  assert.deepEqual(one('[Shaders]\nweb far rain = true\n'), ['farrain']);
  assert.deepEqual(one('[Shaders]\nweb rain lamps = true\n'), ['rainlamps']);
  assert.deepEqual(one('[Shaders]\nweb rain splashes = 300\n'), ['splash']);
  assert.deepEqual(one('[Shaders]\nweb storm grit = 1200\n'), ['grit']);
  assert.deepEqual(one('[Shaders]\nweb even light = true\n'), ['evenlight']);
  assert.deepEqual(one('[Game]\nweb ash stream = true\n'), ['ashstream']);
  assert.deepEqual(one('[Shaders]\nweb window light = true\n'), ['windowlight']);
  assert.deepEqual(one('[Fog]\nweb storm fog = true\n'), ['stormfog']);
  assert.deepEqual(one('[Shaders]\nweb tree shade = true\n'), ['treeshade']);
  assert.deepEqual(one('[Shaders]\nweb wet tree shade = true\n'), ['wetshade']);
  assert.deepEqual(one('[Shaders]\nweb soft rim = true\n'), ['softrim']);
  assert.deepEqual(one('[Fog]\nweb original storm = true\n'), ['stormsight']);
  assert.deepEqual(one('[Fog]\nweb original city fog = true\n'), ['cityfog']);
  assert.deepEqual(one('[Shaders]\nweb far grain = true\n'), ['grainfar']);
  assert.deepEqual(one('[Shadows]\nweb snug fit = true\n'), ['snugshadow']);
  assert.deepEqual(one('[Post Processing]\nweb snow eye = true\n'), ['snoweye']);
  assert.deepEqual(one('[Water]\nweb ripple bodies = true\n'), ['ripplebody']);
  assert.deepEqual(one('[Shaders]\nweb white water = true\n'), ['whitewater']);
  assert.deepEqual(one('[Water]\nweb fall foam = true\n'), ['fallfoam']);
  assert.deepEqual(one('[Water]\nweb fall ripples = true\n'), ['fallripple']);
  assert.deepEqual(one('[Models]\nmesh fall speed = true\n'), ['fallspeed']);
  assert.deepEqual(one('[Map]\nweb smooth world map = true\n'), ['smoothmap']);
  assert.deepEqual(one('[Water]\nweb skip unseen pictures = true\n'), ['watercull']);
  assert.deepEqual(one('[Water]\nweb skip unseen pictures = false\n'), []);
  assert.deepEqual(one('[Water]\nweb refraction distance = 8192\n'), ['refrdist']);
  assert.deepEqual(one('[Water]\nweb refraction distance = 0\n'), []);
  assert.deepEqual(one('[Shadows]\nweb own shadow = true\n'), ['ownshadow']);
  assert.deepEqual(one('[Game]\nweb far creatures = true\n'), ['farbeasts']);
  assert.deepEqual(one('[Game]\nweb body slope = true\n'), ['bodyslope']);
  assert.deepEqual(one('[Game]\nweb leg turn = true\n'), ['legturn']);
  assert.deepEqual(one('[Terrain]\nobject paging nearest use = true\n'), ['smallfar']);
  assert.deepEqual(one('[Terrain]\ncomposite map level = 1\n'), ['sharpland']);
  assert.deepEqual(one('[Shaders]\nweb plume wind = true\n'), ['plumewind']);
  assert.deepEqual(one('[Shaders]\nweb people cap = true\n'), ['peoplecap']);
  assert.deepEqual(one('[Shaders]\nweb moon light = true\n'), ['moonlight']);
  assert.deepEqual(one('[Shaders]\nweb moon soft = true\n'), ['moonsoft']);
  assert.deepEqual(one('[Shaders]\nweb low sky = true\n'), ['lowsky']);
  assert.deepEqual(one('[Shaders]\nweb low night = true\n'), ['lownight']);
  assert.deepEqual(one('[Shaders]\nweb sun cap = true\n'), ['suncap']);
  assert.deepEqual(one('[Shaders]\nweb snow soft = true\n'), ['snowsoft']);
  assert.deepEqual(one('[Shaders]\nweb flame glow = true\n'), ['flameglow']);
  assert.deepEqual(one('[Shaders]\nweb flame breath = true\n'), ['flamebreath']);
  assert.deepEqual(one('[Shaders]\nweb star quads = true\n'), ['starlite']);
  assert.deepEqual(one('[Post Processing]\nenabled = true\nweb day colour = true\n'), ['daycolour']);
  assert.deepEqual(one('[Post Processing]\nenabled = true\nweb contact shadows = true\n'), ['contact']);
  assert.deepEqual(one('[Post Processing]\nenabled = true\nweb cloud shade = true\n'), ['cloudshade']);
  assert.deepEqual(one('[Post Processing]\nenabled = true\nweb smaa = true\n'), ['smaa']);
  assert.deepEqual(one('[Post Processing]\nenabled = true\nweb calm leaves = true\n'), ['calmleaves']);
  assert.deepEqual(one('[Post Processing]\nenabled = true\nweb world edges = true\n'), ['worldedge']);
  const low = '[Water]\nweb caustics = false\nweb water colour = 1\nweb shore foam = false\n[Fog]\nweb aerial haze = false\n[Post Processing]\nenabled = true\nchain = adjustments\n';
  const none = omwFxFromSettings(low);
  for (const k of Object.keys(none)) assert.equal(none[k], false, k);
  // ?pp=0: no [Post Processing] section, so no post effect even if a key leaked.
  const noPp = omwFxFromSettings('[Fog]\nweb aerial haze = true\n');
  assert.equal(noPp.ssao, false); assert.equal(noPp.hdr, false); assert.equal(noPp.volfog, true);
});

test('omwFxTelemetry: compact fx=, fxOff= only when set, fam=', opts, () => {
  const { omwFxTelemetry } = lib();
  assert.equal(omwFxTelemetry({ ssao: true, godrays: true, hdr: true, adapt: true, igpucap: false, off: [] }, 'chrome-desktop'),
    ' fx=ssao,godrays,hdr,adapt fam=chrome-desktop');
  assert.equal(omwFxTelemetry({ ssao: true, pbr: true, gennormals: true, bloom: true, vd24k: true, off: ['vd24k'] }, 'chrome-desktop'),
    ' fx=ssao,pbr,gennormals,bloom,vd24k fxOff=vd24k fam=chrome-desktop');
  assert.equal(omwFxTelemetry({ caustics: true, igpucap: true, off: ['ssao', 'bogus'] }, 'firefox'), ' fx=caustics,igpucap fxOff=ssao fam=firefox');
  assert.equal(omwFxTelemetry({ off: [] }, 'safari'), ' fx=- fam=safari');
  assert.equal(omwFxTelemetry(undefined, ''), ' fx=? fam=?', 'before the settings were written');
});

test('the page records the boot\'s effects and puts fx=/fam= on [telemetry]', opts, () => {
  srcMatch(html, /\+ omwFxTelemetry\(window\.__omwFx, omwBrowserFamily\(navigator\.userAgent\)\)/);
  srcMatch(html, /FS\.writeFile\('\/settings\.cfg', settingsCfg\);\n[^\n]*\n\s*try \{ var __fxOn = omwFxFromSettings\(settingsCfg\)/);
  srcMatch(html, /if \(__capped\.tier !== TIER\) window\.__omwFx\.igpucap = true;\n\s*TIER = __capped\.tier;/);
});
