// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1115 (R3c): the half-resolution screen-space god rays (shaders/godrays.omwfx), in the high
// tier's default post chain before 'adjustments' (perf budget: high +2 ms, mid +1, low +0, so mid and
// low go without), ?godrays=0|1 for one boot; and the s990 entries that measure it and OT3-1186's
// aerial haze off against on per view (look-ab.mjs TICKETS).

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { withPageFns } from './pagecut';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = fileURLToPath(new URL('../../', import.meta.url));
const tech = join(root, 'openmw', 'files', 'data', 'shaders', 'godrays.omwfx');
const techFs = join(root, 'fsroot', 'resources', 'vfs', 'shaders', 'godrays.omwfx');
const indexPath = join(root, 'play', 'index.html');
const engine = existsSync(join(root, 'openmw', 'files', 'data')) ? {} : { skip: 'openmw/ is not part of the server image' };
const page = existsSync(indexPath) ? {} : { skip: 'play/ is not part of the server image' };
const read = (p: string): string => readFileSync(p, 'utf8');
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

function ppChain(search: string): string | undefined {
  const html = read(indexPath);
  const at = html.indexOf('var rW = (typeof window!==');
  const end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  assert.ok(at > 0 && end > at, 'index.html has the settings block');
  const ctx: Record<string, unknown> = {
    window: {}, navigator: { deviceMemory: 8, hardwareConcurrency: 8 }, location: { search },
    ENV: { OPENMW_MP_URL: 'wss://x/w/vvardenfell' }, append: () => {},
    StreamFS: { engineOpts: () => [], applySetting: (s: string) => s },
  };
  vm.runInNewContext(`${withPageFns(html, html.slice(at, end))}\nthis.__out = settingsCfg;`, ctx);
  let sec = '';
  for (const line of String(ctx.__out).split('\n')) {
    const m = /^\[(.+)\]$/.exec(line.trim());
    if (m) { sec = m[1]!; continue; }
    if (sec === 'Post Processing' && /^chain\s*=/.test(line)) return line.slice(line.indexOf('=') + 1).trim();
  }
  return undefined;
}

test('OT3-1115: god rays are on by default on high only (VOLFOG_TIER_DEFAULTS, maintainer 2026-12-09), before adjustments; ?godrays= and ?ppchain= override', page, () => {
  // VOLFOG_TIER_DEFAULTS = true, SSAO on mid and high (maintainer 2026-12-09)
  assert.equal(ppChain('?tier=high'), 'ssao,godrays,adjustments', 'the order: ssao, god rays, adjustments');
  assert.equal(ppChain('?tier=high&godrays=1'), 'ssao,godrays,adjustments');
  assert.equal(ppChain('?tier=high&ssao=0'), 'godrays,adjustments');
  assert.equal(ppChain('?tier=mid'), 'ssao,adjustments');
  assert.equal(ppChain('?tier=low'), 'adjustments');
  assert.equal(ppChain('?tier=high&godrays=0'), 'ssao,adjustments');
  assert.equal(ppChain('?tier=high&godrays=0&ssao=0'), 'adjustments');
  assert.equal(ppChain('?tier=mid&godrays=1&ssao=0'), 'godrays,adjustments');
  assert.equal(ppChain('?tier=high&ppchain=bloomlinear,adjustments'), 'bloomlinear,adjustments');
  assert.equal(ppChain('?tier=high&pp=0'), undefined);
});

test('OT3-1115: the technique ships twice, installs, half resolution, day only, from the sky', engine, () => {
  const t = read(tech);
  assert.equal(read(techFs), t, 'the same file in both places');
  srcMatch(read(join(root, 'openmw', 'files', 'data', 'CMakeLists.txt')), /\n {4}shaders\/godrays\.omwfx\n/);
  srcMatch(t, /passes = mask, rays, final;/);
  assert.equal((t.match(/width_ratio = 0\.5;/g) || []).length, 2, 'both targets at half resolution');
  srcMatch(t, /const int GR_TAPS = 24;/);
  srcMatch(t, /dist > omw\.far \* 0\.999/, 'outdoors only the sky casts rays');
  srcMatch(t, /grDaylight\(\)/);
  srcMatch(t, /omw\.isUnderwater \? 0\.0 : 1\.0/);
  srcNoMatch(t, /glsl_version\s*=/);
  // no early return before a texture read (WGSL uniform control flow)
  srcNoMatch(t, /\breturn;/);
});

// Retail windows are dark (133 of 1,340 rooms have one; the brightest pane averages 0.50, against the 0.85 the
// indoor branch asked for), so indoors the pass streaked flames and lit walls, and cost its three draws.
test('OT3-2146: no god rays indoors: the passes are left out, not drawn dark; an open-air interior keeps them', engine, () => {
  for (const f of [tech, techFs]) {
    const code = read(f).replace(/\/\/.*$/gm, '');
    srcMatch(code, /technique \{[^}]*\n {4}flags = disable_interiors;/);
    srcNoMatch(code, /isInterior|uWindowThreshold|indoor/, 'nothing left of the window branch');
  }
  const canvas = read(join(root, 'openmw', 'apps', 'openmw', 'mwrender', 'pingpongcanvas.cpp'));
  // left out before the chain asks which pass is the last, so the picture still reaches the canvas
  srcMatch(canvas, /if \(mMask & node\.mFlags\)\s*continue;\s*filtered\.push_back\(i\);/);
  srcMatch(canvas, /pass\.mResolve && index == filtered\.back\(\)/);
  srcMatch(canvas, /exterior \? Fx::Technique::Flag_Disable_Exteriors : Fx::Technique::Flag_Disable_Interiors/);
  srcMatch(read(join(root, 'openmw', 'apps', 'openmw', 'mwworld', 'scene.cpp')), /setExteriorFlag\(cell\.getCell\(\)->isQuasiExterior\(\)\)/, 'Mournhold has a sky');
});

test('OT3-1115 / OT3-1186: s990 measures all the new features off against on, per view, and every switch writes its key', engine, async () => {
  const m: Any = await import(join(root, 'wasm-build', 'look-ab.mjs'));
  const p = m.buildPlan({ tickets: ['1186', '1186-dusk', '1186-dawn', '1115'] });
  assert.deepEqual(p.runs.map((r: Any) => [r.query, r.weather, r.hour, r.views.join(',')]), [
    ['&tier=high&godrays=0&volfog=0', 'ash', null, 'ash-vista'],
    ['&tier=high&godrays=1&volfog=1', 'ash', null, 'ash-vista'],
    ['&tier=mid&volfog=0', 'ash', null, 'ash-vista'],
    ['&tier=mid&volfog=1', 'ash', null, 'ash-vista'],
    ['&tier=high&godrays=0&volfog=0', 'clear', m.DUSK_HOUR, 'balmora-street'],
    ['&tier=high&godrays=1&volfog=1', 'clear', m.DUSK_HOUR, 'balmora-street'],
    ['&tier=high&godrays=0&volfog=0', 'foggy', m.DAWN_HOUR, 'coast,hill-coast'],
    ['&tier=high&godrays=1&volfog=1', 'foggy', m.DAWN_HOUR, 'coast,hill-coast'],
    ['&tier=high&godrays=0', 'clear', m.SUN_HOUR, 'hill-sun'],
    ['&tier=high&godrays=1', 'clear', m.SUN_HOUR, 'hill-sun'],
  ]);
  for (const r of p.runs) if (!/=0/.test(r.query)) assert.deepEqual(r.asserts, ['shaders'], `${r.query}: an 'on' boot fails on a shader error`);
  assert.ok(m.REGIONS.includes('Ashlands Region'), 'the ash storm is forced where the vista stands');
  assert.deepEqual(m.expectedSettings({ volfog: 0, godrays: 0 }), [
    { section: 'Fog', key: 'web aerial haze', value: 'false' },
    { section: 'Post Processing', key: 'chain', value: 'ssao,adjustments' },
  ]);
  assert.deepEqual(m.expectedSettings({ godrays: 1 }), [{ section: 'Post Processing', key: 'chain', value: 'ssao,godrays,adjustments' }]);
  // the pairs are each 'on' against its 'off', per view
  assert.deepEqual(p.pairs.map((d: Any) => `${d.ticket}:${d.base}>${d.variant}@${d.view}`), [
    'OT3-1186:high-off>high-on@ash-vista', 'OT3-1186:mid-off>mid-on@ash-vista',
    'OT3-1186-dusk:high-off>high-on@balmora-street',
    'OT3-1186-dawn:high-off>high-on@coast', 'OT3-1186-dawn:high-off>high-on@hill-coast',
    'OT3-1115:high-godrays0>high-godrays1@hill-sun',
  ]);
});
