// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1032: "strange dark to light shadowing" (the maintainer, 2026-12-01). Shading that changes
// while the camera turns or the player walks, with nothing in the world changing. These pin the
// root causes fixed in the engine's shaders and the page's defaults, on both renderers (the WebGPU
// modules are baked from the same GLSL, wasm-build/webgpu/wgsl-bake.mjs).

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { withPageFns } from './pagecut';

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
  vm.runInNewContext(`${withPageFns(html, html.slice(at, end))}\nthis.__out = settingsCfg;`, ctx);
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
  { file: 'compatibility/terrain_layers.frag', arg: /unshadowedLightRatio\(euclideanDepth\)/ }, // OT3-1073: four layers a pass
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
      srcMatch(src, arg, `${dir}/${file}: the fade takes the distance from the eye, not the view depth`);
      srcNoMatch(calls[0]!, /linearDepth|-passViewPos\.z/, `${dir}/${file}: no depth-based fade`);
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
    srcMatch(src, /float unshadowedLightRatio\(float distance\)/);
    srcMatch(src, /float fade = clamp\(\(distance - shadowFadeStart\) \/ \(maximumShadowMapDistance - shadowFadeStart\), 0\.0, 1\.0\);/);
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
// player. The page wrote 0.6 for every tier; since OT3-1048 (two cascades, the range 3072/4096 on
// mid/high) 40% of the far range is a band near the horizon, so mid and high fade from 0.45.
const FADE_START = { low: 0.6, mid: 0.45, high: 0.45 } as const;
test('OT3-1032: every tier fades its shadows over at least a third of their range (a gradient, not a line on the ground)', page, () => {
  for (const tier of TIERS) {
    const cfg = pageSettings(`?tier=${tier}`);
    const max = Number(get(cfg, 'Shadows', 'maximum shadow map distance'));
    const f = Number(get(cfg, 'Shadows', 'shadow fade start'));
    assert.equal(f, FADE_START[tier], `${tier}: shadow fade start`);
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
  assert.equal(get(pageSettings('?tier=high&shadowfade=abc'), 'Shadows', 'shadow fade start'), String(FADE_START.high), 'a malformed value falls back');
});

// ---------------------------------------------------------------------------------------------
// 2. The per-object light cap (OT3-1045).
//
// WebGL2 has no clustered lighting (it needs GLSL 430 SSBOs: lightmanager.cpp supportsSSBO), so
// every object takes ONE list of [Shaders] max lights point lights: the nearest by radius/distance
// of those whose sphere (radius x light radius multiplier 1.75) reaches its bound
// (LightListCallback::pushLightState). A terrain chunk of a cell or less (chunkmanager.cpp) and an
// active-grid object-paging chunk (objectpaging.cpp, a town's merged buildings) are single objects
// whose size the quadtree changes as the player walks, so with too small a cap the lamps that win
// change with the chunk: lamp pools came and went.

const lightingTestOpts = existsSync(indexPath) ? {} : { skip: 'play/ is not part of the server image' };

test('OT3-1045: every tier lights an object with 32 point lights, a value the Options menu offers, inside WebGL2\'s uniform minimum', lightingTestOpts, () => {
  for (const tier of TIERS) {
    assert.equal(get(pageSettings(`?tier=${tier}`), 'Shaders', 'max lights'), '32', tier);
    assert.equal(get(pageSettings(`?tier=${tier}`, 0), 'Shaders', 'max lights'), '32', `${tier}, no deviceMemory`);
  }
  assert.equal(get(pageSettings('?tier=high&maxlights=8'), 'Shaders', 'max lights'), '8', '?maxlights still overrides');
  // uniform mat4 LightBuffer[@maxLights] (lib/light/bindings-legacy.glsl): 4 vec4 each. WebGL2
  // guarantees 224 fragment and 256 vertex uniform vectors; leave the rest of the shader 64.
  assert.ok(32 * 4 + 64 <= 224, 'the light buffer fits the WebGL2 minimum');
  const layoutPath = join(root, 'openmw', 'files', 'data', 'mygui', 'openmw_settings_window.layout');
  if (existsSync(layoutPath)) {
    const layout = read(layoutPath);
    const box = layout.slice(layout.indexOf('name="MaxLights"'), layout.indexOf('</Widget>', layout.indexOf('name="MaxLights"')));
    const items = [...box.matchAll(/<Property key="AddItem" value="(\d+)"\/>/g)].map((m) => m[1]);
    assert.ok(items.includes('32'), `the Options menu offers 32 (${items.join(' ')}), so a player's own pick still stands`);
  }
});

test('OT3-1045: the WebGPU corpus is expanded with the page\'s max lights (else every lit module misses)', lightingTestOpts, async (t) => {
  const permPath = join(root, 'wasm-build', 'webgpu', 'permutations.mjs');
  if (!existsSync(permPath)) { t.skip('wasm-build/ is not part of the server image'); return; }
  const m = await import(permPath);
  assert.equal(m.GLOBAL_DEFINES.maxLights, get(pageSettings('?tier=high'), 'Shaders', 'max lights'));
});

// The retail exteriors, counted: which object-sized chunks more lights reach than the cap.
const MW = [process.env.OMW_MWDATA, join(root, 'play', 'mwdata'), join(root, '..', '..', '..', 'play', 'mwdata')]
  .find((d) => !!d && existsSync(join(d!, 'Morrowind.esm')));

interface ExtLight { cx: number; cy: number; x: number; y: number; z: number; r: number }

function exteriorLights(esm: Buffer): ExtLight[] {
  const radius = new Map<string, number>();
  const records: { name: string; at: number; end: number }[] = [];
  for (let o = 0; o + 16 <= esm.length;) {
    const size = esm.readUInt32LE(o + 4);
    records.push({ name: esm.toString('latin1', o, o + 4), at: o + 16, end: o + 16 + size });
    o += 16 + size;
  }
  const subs = function* (at: number, end: number) {
    for (let o = at; o + 8 <= end;) {
      const size = esm.readUInt32LE(o + 4);
      yield { name: esm.toString('latin1', o, o + 4), at: o + 8, size };
      o += 8 + size;
    }
  };
  const zstr = (at: number, size: number) => esm.toString('latin1', at, at + size).replace(/\0.*$/s, '').toLowerCase();
  for (const r of records) {
    if (r.name !== 'LIGH') continue;
    let id: string | null = null, rad: number | null = null;
    for (const s of subs(r.at, r.end)) {
      if (s.name === 'NAME') id = zstr(s.at, s.size);
      if (s.name === 'LHDT') rad = esm.readInt32LE(s.at + 12); // weight f, value i, time i, radius i, colour, flags
    }
    if (id !== null && rad !== null) radius.set(id, rad);
  }
  const out: ExtLight[] = [];
  for (const r of records) {
    if (r.name !== 'CELL') continue;
    let flags: number | null = null, cx = 0, cy = 0;
    let ref: { id?: string; done?: boolean } | null = null;
    for (const s of subs(r.at, r.end)) {
      if (s.name === 'DATA' && flags === null) { flags = esm.readInt32LE(s.at); cx = esm.readInt32LE(s.at + 4); cy = esm.readInt32LE(s.at + 8); continue; }
      if (s.name === 'FRMR') ref = {};
      else if (s.name === 'NAME' && ref && ref.id === undefined) ref.id = zstr(s.at, s.size);
      else if (s.name === 'DATA' && ref && !ref.done && s.size === 24) {
        ref.done = true;
        const rad = ref.id !== undefined ? radius.get(ref.id) : undefined;
        if (!((flags ?? 1) & 1) && rad !== undefined) out.push({ cx, cy, x: esm.readFloatLE(s.at), y: esm.readFloatLE(s.at + 4), z: esm.readFloatLE(s.at + 8), r: rad * 1.75 });
      }
    }
  }
  return out;
}

/** The most lights reaching any chunk of `size` cells (bound: the sphere round its square, 0-2000 units high). */
function worstChunks(lights: ExtLight[], size: number, cap: number): { worst: number; over: number } {
  const CELL = 8192;
  const byCell = new Map<string, ExtLight[]>();
  for (const l of lights) { const k = `${l.cx},${l.cy}`; (byCell.get(k) ?? byCell.set(k, []).get(k)!).push(l); }
  const half = (size * CELL) / 2, cz = 1000;
  const br = Math.sqrt(2 * half * half + 1000 * 1000);
  let worst = 0, over = 0;
  for (const key of byCell.keys()) {
    const [gx, gy] = key.split(',').map(Number) as [number, number];
    const near: ExtLight[] = [];
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) near.push(...(byCell.get(`${gx + dx},${gy + dy}`) ?? []));
    const steps = Math.round(1 / size);
    for (let i = 0; i < steps; i++) for (let j = 0; j < steps; j++) {
      const x = gx * CELL + (i + 0.5) * size * CELL, y = gy * CELL + (j + 0.5) * size * CELL;
      const n = near.filter((l) => Math.hypot(l.x - x, l.y - y, l.z - cz) < br + l.r).length;
      worst = Math.max(worst, n);
      if (n > cap) over++;
    }
  }
  return { worst, over };
}

test('OT3-1045 on the retail exteriors: no terrain/object-paging chunk of half a cell or less is reached by more lights than the page lights it with (16 dropped lamps in 15 of them)', { skip: MW ? false : 'no retail Morrowind.esm (play/mwdata or OMW_MWDATA)' }, () => {
  const lights = exteriorLights(readFileSync(join(MW!, 'Morrowind.esm')));
  assert.ok(lights.length > 1000, `exterior lights read: ${lights.length}`);
  const cap = existsSync(indexPath) ? Number(get(pageSettings('?tier=high'), 'Shaders', 'max lights')) : 32;
  for (const size of [0.5, 0.25, 0.125]) {
    const old = worstChunks(lights, size, 16);
    const now = worstChunks(lights, size, cap);
    assert.equal(now.over, 0, `${size}-cell chunks reached by more than ${cap} lights (worst ${now.worst})`);
    if (size === 0.5) assert.ok(old.over >= 10 && old.worst > 16, `the old cap of 16 dropped lamps on half-cell chunks (${old.over}, worst ${old.worst})`);
  }
  const whole = worstChunks(lights, 1, cap);
  assert.ok(whole.over <= 5, `whole-cell chunks over ${cap}: ${whole.over} (worst ${whole.worst}), out where the lights fade`);
});
