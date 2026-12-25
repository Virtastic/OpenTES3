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
  assert.deepEqual(one('[Shaders]\nweb lava light = true\n'), ['lavalight']);
  assert.deepEqual(one('[Shaders]\nweb people cap = true\n'), ['peoplecap']);
  assert.deepEqual(one('[Shaders]\nweb moon light = true\n'), ['moonlight']);
  assert.deepEqual(one('[Shaders]\nweb sun cap = true\n'), ['suncap']);
  assert.deepEqual(one('[Post Processing]\nenabled = true\nweb day colour = true\n'), ['daycolour']);
  assert.deepEqual(one('[Post Processing]\nenabled = true\nweb contact shadows = true\n'), ['contact']);
  assert.deepEqual(one('[Post Processing]\nenabled = true\nweb smaa = true\n'), ['smaa']);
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
