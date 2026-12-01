// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1032: "strange dark to light shadowing" (the maintainer, 2026-12-01). Shading that changes
// while the camera turns or the player walks, with nothing in the world changing. These pin the
// root causes fixed in the engine's shaders and the page's defaults, on both renderers (the WebGPU
// modules are baked from the same GLSL, wasm-build/webgpu/wgsl-bake.mjs).

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = fileURLToPath(new URL('../../', import.meta.url));
const indexPath = join(root, 'play', 'index.html');
const shaderRoots = [join(root, 'openmw', 'files', 'shaders'), join(root, 'fsroot', 'resources', 'shaders')];
const page = existsSync(indexPath) ? {} : { skip: 'play/ is not part of the server image' };
const shaders = shaderRoots.every((d) => existsSync(d)) ? {} : { skip: 'openmw/ or fsroot/ is not part of the server image' };
const read = (p: string): string => readFileSync(p, 'utf8');

type Cfg = Map<string, Map<string, string>>;

function parseCfg(text: string): Cfg {
  const out: Cfg = new Map();
  let sec = '';
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^\[(.+)\]$/.exec(line);
    if (m) { sec = m[1] ?? ''; if (!out.has(sec)) out.set(sec, new Map()); continue; }
    const eq = line.indexOf('=');
    if (eq < 0) continue;
    out.get(sec)!.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim());
  }
  return out;
}

/** The page's settings block run as the page runs it (webgfxsettings.test.ts does the same). */
function pageSettings(search: string, deviceMemory = 8): Cfg {
  const html = read(indexPath);
  const at = html.indexOf('var rW = (typeof window!==');
  const end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  assert.ok(at > 0 && end > at, 'index.html has the settings block');
  const ctx: Record<string, unknown> = {
    window: {},
    navigator: { deviceMemory, hardwareConcurrency: 8 },
    location: { search },
    ENV: { OPENMW_MP_URL: 'wss://x/w/vvardenfell' },
    append: () => {},
    StreamFS: { engineOpts: () => [], applySetting: (s: string) => s },
  };
  vm.runInNewContext(`${html.slice(at, end)}\nthis.__out = settingsCfg;`, ctx);
  return parseCfg(String(ctx.__out));
}

const get = (cfg: Cfg, sec: string, key: string): string => {
  const v = cfg.get(sec)?.get(key);
  assert.ok(v !== undefined, `[${sec}] ${key} is written`);
  return v;
};

const TIERS = ['low', 'mid', 'high'] as const;

// ---------------------------------------------------------------------------------------------
// 1. The shadow fade (OT3-1042).
//
// Shadows end at [Shadows] maximum shadow map distance (the page: 512/768/1024 by tier) and fade
// out from shadow fade start x that distance. Every scene shader fed the fade its VIEW DEPTH
// (objects -passViewPos.z, terrain/groundcover/water/bs the linearDepth varying = clip z). A ground
// spot at the screen's edge (horizontal half field of view ~46 deg at 16:9 and fov 60) is 1/cos 46
// = 1.44x nearer in depth than in distance, so turning in place moved the fade line across the
// land by up to 44% of the distance: shadows came and went with the yaw. The fade now takes the
// true distance (length of the view position), which turning does not change.

const FADE_CALLERS: { file: string; arg: RegExp }[] = [
  { file: 'compatibility/objects.frag', arg: /unshadowedLightRatio\(length\(passViewPos\)\)/ },
  { file: 'compatibility/terrain.frag', arg: /unshadowedLightRatio\(euclideanDepth\)/ },
  { file: 'compatibility/groundcover.frag', arg: /unshadowedLightRatio\(euclideanDepth\)/ },
  { file: 'compatibility/bs/default.frag', arg: /unshadowedLightRatio\(euclideanDepth\)/ },
  { file: 'compatibility/water.frag', arg: /unshadowedLightRatio\(distance\(position\.xyz, \(gl_ModelViewMatrixInverse \* vec4\(0\.0, 0\.0, 0\.0, 1\.0\)\)\.xyz\)\)/ },
];

test('OT3-1032: every shadow-fade caller passes the radial distance, in the engine tree and the copy the web build packs', shaders, () => {
  for (const dir of shaderRoots) {
    for (const { file, arg } of FADE_CALLERS) {
      const src = read(join(dir, file));
      const calls = src.match(/unshadowedLightRatio\([^;]*\);/g) ?? [];
      assert.equal(calls.length, 1, `${dir}/${file}: one shadow fade call`);
      assert.match(src, arg, `${dir}/${file}: the fade takes the distance from the eye, not the view depth`);
      assert.doesNotMatch(calls[0]!, /linearDepth|-passViewPos\.z/, `${dir}/${file}: no depth-based fade`);
    }
  }
});

test('OT3-1032: no other shader feeds the shadow fade (a new caller must take the radial distance too)', shaders, () => {
  const walk = (d: string, rel = ''): string[] => readdirSync(join(d, rel), { withFileTypes: true })
    .flatMap((e) => (e.isDirectory() ? walk(d, join(rel, e.name)) : [join(rel, e.name)]));
  for (const dir of shaderRoots) {
    const callers = walk(dir).filter((f) => !f.endsWith('shadows_fragment.glsl') && /unshadowedLightRatio\(/.test(read(join(dir, f))));
    assert.deepEqual(callers.sort(), FADE_CALLERS.map((c) => c.file).sort(), `${dir}: the shadow fade callers`);
  }
});

test('OT3-1032: the fade function is the one the callers feed (distance against maximumShadowMapDistance)', shaders, () => {
  for (const dir of shaderRoots) {
    const src = read(join(dir, 'compatibility', 'shadows_fragment.glsl'));
    assert.match(src, /float unshadowedLightRatio\(float distance\)/);
    assert.match(src, /float fade = clamp\(\(distance - shadowFadeStart\) \/ \(maximumShadowMapDistance - shadowFadeStart\), 0\.0, 1\.0\);/);
  }
});

/** The shader's fade (shadows_fragment.glsl): 0 = full shadow, 1 = none. */
const fadeAt = (d: number, start: number, max: number): number => Math.min(1, Math.max(0, (d - start) / (max - start)));

test('OT3-1032: turning in place no longer moves a shadow: a spot keeps its fade at every yaw (it did by depth)', page, () => {
  const cfg = pageSettings('?tier=high');
  const max = Number(get(cfg, 'Shadows', 'maximum shadow map distance'));
  const start = Number(get(cfg, 'Shadows', 'shadow fade start')) * max;
  const halfH = Math.atan(Math.tan((60 / 2) * Math.PI / 180) * (1280 / 720)); // the page's 16:9, fov 60
  const spot = max * 0.95; // a shadowed spot near the end of the range
  // By depth (the old input) the same spot's fade changed as the yaw put it at the centre or the edge.
  const byDepth = [0, halfH].map((yaw) => fadeAt(spot * Math.cos(yaw), start, max));
  assert.ok(Math.abs(byDepth[0]! - byDepth[1]!) > 0.3, `by depth the fade moved with the yaw (${byDepth.map((v) => v.toFixed(2))})`);
  // By distance (the new input) it is the same at every yaw.
  const byDistance = [0, halfH / 2, halfH].map(() => fadeAt(spot, start, max));
  assert.ok(byDistance.every((v) => v === byDistance[0]), 'by distance the yaw does not enter');
});

// The band the shadows fade over. At 0.9 (the engine default the page left) it was the last tenth of
// the range: on high 922 -> 1024 units, ground seen from eye height (~120 units) between 7.4 and
// 6.7 deg below the horizon, ~5 pixels of a 633-pixel 60-degree view: a line, which moved with the
// player. The page now writes 0.6 for every tier.
test('OT3-1032: every tier fades its shadows over at least a third of their range (a gradient, not a line on the ground)', page, () => {
  for (const tier of TIERS) {
    const cfg = pageSettings(`?tier=${tier}`);
    const max = Number(get(cfg, 'Shadows', 'maximum shadow map distance'));
    const f = Number(get(cfg, 'Shadows', 'shadow fade start'));
    assert.equal(f, 0.6, `${tier}: shadow fade start`);
    const band = max * (1 - f);
    assert.ok(band >= max / 3, `${tier}: the fade band ${band} of ${max}`);
    // On screen: the band's height in pixels for ground seen from eye height, view 633 px / 60 deg.
    const eye = 120;
    const px = (Math.atan(eye / (max * f)) - Math.atan(eye / max)) * (180 / Math.PI) * (633 / 60);
    assert.ok(px >= 20, `${tier}: the fade spans ${px.toFixed(1)} px of the ground, not a line`);
  }
});

test('OT3-1032: ?shadowfade=F still overrides it for an A/B, and nothing else moves', page, () => {
  const base = pageSettings('?tier=high');
  const ab = pageSettings('?tier=high&shadowfade=0.9');
  assert.equal(get(ab, 'Shadows', 'shadow fade start'), '0.9');
  for (const [sec, keys] of base) {
    for (const [k, v] of keys) if (!(sec === 'Shadows' && k === 'shadow fade start')) assert.equal(ab.get(sec)?.get(k), v, `[${sec}] ${k}`);
  }
  assert.equal(get(pageSettings('?tier=high&shadowfade=abc'), 'Shadows', 'shadow fade start'), '0.6', 'a malformed value falls back');
});
