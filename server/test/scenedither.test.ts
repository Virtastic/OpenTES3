// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1104: night posterization. The web scene is written to an 8-bit target (Tex_Scene RGBA8,
// postprocessor.cpp) and the adjustments pass lifts it with pow(rgb, 1 / gamma), gamma 1.2 on the
// web: scene levels 0..4 land on screen levels 0, 3, 4, 6, 8, so half the dark levels never occur
// (88b3e8a1's s992 night stills: no pixel at green 1, 2, 5, 7, 9, 12, 15, 18, 22) and night
// gradients break into contours. The fix dithers both 8-bit writes: the scene shaders add half a
// step of screen-fixed noise to the final colour (shaders/lib/util/dither.glsl under @sceneDither),
// and the adjustments pass adds the same to its output (uDither). These pin the pipeline's model
// (the posterized levels, and that the two dithers fill them while keeping the local average) and
// the wiring on both shader trees, the settings, the page and the WebGPU corpus.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { withPageFns } from './pagecut';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (...p: string[]): string => readFileSync(join(root, ...p), 'utf8');
const shaderRoots = [join(root, 'openmw', 'files', 'shaders'), join(root, 'fsroot', 'resources', 'shaders')];
const fxRoots = [join(root, 'openmw', 'files', 'data', 'shaders'), join(root, 'fsroot', 'resources', 'vfs', 'shaders')];
const shaders = [...shaderRoots, ...fxRoots].every((d) => existsSync(d)) ? {} : { skip: 'openmw/ or fsroot/ is not part of the server image' };
const engine = existsSync(join(root, 'openmw', 'apps', 'openmw', 'mwrender', 'postprocessor.cpp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const indexPath = join(root, 'play', 'index.html');
const page = existsSync(indexPath) ? {} : { skip: 'play/ is not part of the server image' };
const wb = existsSync(join(root, 'wasm-build', 'image-diff.mjs')) ? {} : { skip: 'wasm-build/ is not part of the server image' };

// ---------------------------------------------------------------------------------------------
// The pipeline's model, with the shaders' own noise.

const fract = (x: number): number => x - Math.floor(x);
/** Interleaved gradient noise, as dither.glsl writes it (the formula is checked against the file below). */
const ign = (x: number, y: number): number => fract(52.9829189 * fract(x * 0.06711056 + y * 0.00583715));
const unorm8 = (v: number): number => Math.max(0, Math.min(255, Math.round(v * 255)));
const GAMMA = 1.2; // play/index.html's [Video] gamma

/** A frame of a dark gradient: the scene shader's value `scene(x, y)`, written to 8 bits, the
 *  adjustments pass (contrast 1, gamma), written to 8 bits again. Returns an RGBA image (grey). */
function render(w: number, h: number, scene: (x: number, y: number) => number, { sceneDither, outDither }: { sceneDither: boolean; outDither: boolean }) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const fx = x + 0.5, fy = y + 0.5; // gl_FragCoord is the pixel centre
      let v = scene(x, y);
      if (sceneDither) v += (ign(fx, fy) - 0.5) / 255;
      const s8 = unorm8(v) / 255; // Tex_Scene RGBA8
      let o = Math.pow(s8, 1 / GAMMA);
      if (outDither) o += (ign(fx + 47, fy + 17) - 0.5) / 255;
      const g = unorm8(o);
      const i = (y * w + x) * 4;
      data[i] = data[i + 1] = data[i + 2] = g;
      data[i + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}

/** The night ramp: scene values 0 .. 0.08 left to right (screen levels 0 .. 31). */
const W = 512, H = 64;
const ramp = (x: number) => (x / (W - 1)) * 0.08;

/** Mean |8x8 block average - the exact gamma-lifted value| over the dark blocks (exact value up to
 *  `maxLevel`), in screen levels: how far the picture a viewer averages over a few pixels is from the
 *  one the shader computed (banding). */
function bandError(img: { width: number; height: number; data: Uint8Array }, maxLevel = 12): number {
  let sum = 0, n = 0;
  for (let by = 0; by + 8 <= img.height; by += 8) {
    for (let bx = 0; bx + 8 <= img.width; bx += 8) {
      let s = 0, t = 0;
      for (let y = by; y < by + 8; y++) for (let x = bx; x < bx + 8; x++) { s += img.data[(y * img.width + x) * 4 + 1]!; t += Math.pow(ramp(x), 1 / GAMMA) * 255; }
      if (t / 64 > maxLevel) continue;
      sum += Math.abs(s - t) / 64; n++;
    }
  }
  return sum / n;
}

test('levelGaps: the green levels with no pixel above the HUD, a posterized night still and a full one', wb, async () => {
  const { levelGaps } = await import(join(root, 'wasm-build', 'image-diff.mjs'));
  // Posterized as the s992 night stills: only the images of whole scene levels occur.
  const plain = render(W, H, ramp, { sceneDither: false, outDither: false });
  const g = levelGaps(plain, { from: 1, to: 30 });
  for (const l of [1, 2, 5, 7, 9, 12, 15, 18, 22]) assert.ok(g.gaps.includes(l), `level ${l} is empty without the dither (gaps ${g.gaps.join(',')})`);
  for (const l of [3, 4, 6, 8]) assert.ok(!g.gaps.includes(l), `level ${l} is the image of a scene level`);
  assert.equal(g.counts.length, 30);
  assert.equal(g.empty, false);
  // The HUD rows are not counted: a frame whose only dark pixels sit in its bottom 22% is empty.
  const hudOnly = { width: 4, height: 10, data: new Uint8Array(4 * 10 * 4).fill(200) };
  for (let i = 8 * 4; i < 10 * 4; i++) hudOnly.data[i * 4 + 1] = 5;
  assert.equal(levelGaps(hudOnly).empty, true);
  assert.equal(levelGaps(hudOnly, { top: 1 }).pixels, 8);
});

test('the two dithers fill every dark level from 3 to 30 and keep the local average; either alone does not fill them', wb, async () => {
  const { levelGaps } = await import(join(root, 'wasm-build', 'image-diff.mjs'));
  const plain = render(W, H, ramp, { sceneDither: false, outDither: false });
  const both = render(W, H, ramp, { sceneDither: true, outDither: true });
  const sceneOnly = render(W, H, ramp, { sceneDither: true, outDither: false });
  assert.deepEqual(levelGaps(both, { from: 3, to: 30 }).gaps, [], 'the fix: no empty level from 3 to 30');
  // The scene dither alone cannot add levels (the gamma pass still reads whole 8-bit levels) ...
  assert.ok(levelGaps(sceneOnly, { from: 3, to: 30 }).gaps.length > 0, 'the scene dither alone leaves the gamma pass\'s gaps');
  // ... but it is what removes the bands: an 8x8 average sits on the exact lifted value.
  const e0 = bandError(plain), e1 = bandError(sceneOnly), e2 = bandError(both);
  // (2026-12-01: plain 0.41, scene dither 0.21, both 0.09 levels off.)
  assert.ok(e0 > 0.3, `posterized: the block averages are ${e0.toFixed(2)} levels off`);
  assert.ok(e1 < e0 * 0.6, `the scene dither: ${e1.toFixed(2)} levels off (plain ${e0.toFixed(2)})`);
  assert.ok(e2 < e0 / 3, `both dithers: ${e2.toFixed(2)} levels off (plain ${e0.toFixed(2)})`);
  // The grain is one scene level either way of the plain picture: at most 3 screen levels in the
  // darkest steps (scene 0 -> 1 is screen 0 -> 3), and pure black stays black.
  let most = 0;
  for (let i = 0; i < both.data.length; i += 4) most = Math.max(most, Math.abs(both.data[i + 1]! - plain.data[i + 1]!));
  assert.ok(most <= 3, `the dither moves a pixel by ${most} levels at most`);
  const black = render(64, 8, () => 0, { sceneDither: true, outDither: true });
  assert.ok(black.data.every((v, i) => i % 4 === 3 || v === 0), 'black stays black (the noise is under half a level)');
  // Daylight: a mid-grey flat field stays within one level of its value.
  const day = render(64, 8, () => 0.5, { sceneDither: true, outDither: true });
  const want = unorm8(Math.pow(128 / 255, 1 / GAMMA));
  for (let i = 1; i < day.data.length; i += 4) assert.ok(Math.abs(day.data[i]! - want) <= 1);
});

// ---------------------------------------------------------------------------------------------
// The wiring.

const SCENE_SHADERS: { file: string; after: RegExp }[] = [
  { file: 'compatibility/objects.frag', after: /gl_FragData\[0\] = applyFogAtPos\(gl_FragData\[0\], passViewPos, far\);/ },
  { file: 'compatibility/terrain.frag', after: /gl_FragData\[0\] = applyFogAtDistView\(gl_FragData\[0\], euclideanDepth, linearDepth, far, passViewPos\);/ },
  { file: 'compatibility/groundcover.frag', after: /gl_FragData\[0\] = applyFogAtDist\(gl_FragData\[0\], euclideanDepth, linearDepth, far\);/ },
  { file: 'compatibility/water.frag', after: /gl_FragData\[0\] = applyFogAtDistZ\(gl_FragData\[0\], radialDepth, linearDepth, far, 0\.0\);/ },
  { file: 'compatibility/bs/default.frag', after: /gl_FragData\[0\] = applyFogAtDistView\(gl_FragData\[0\], euclideanDepth, linearDepth, far, passViewPos\);/ },
];
const CALL = /#if @sceneDither\n(?:\s*\/\/[^\n]*\n)*\s*gl_FragData\[0\]\.rgb \+= omw_dither\(gl_FragCoord\.xy\);\n#endif/;

test('every scene shader, in both trees, dithers its final colour after the fog and before the debug overlay', shaders, () => {
  for (const dir of shaderRoots) {
    const lib = readFileSync(join(dir, 'lib', 'util', 'dither.glsl'), 'utf8');
    // The noise is the model's: IGN of gl_FragCoord, centred, half a step.
    srcMatch(lib, /fract\(52\.9829189 \* fract\(dot\(fragCoord, vec2\(0\.06711056, 0\.00583715\)\)\)\)/);
    srcMatch(lib, /vec3\(\(omw_ditherNoise\(fragCoord\) - 0\.5\) \/ 255\.0\)/);
    for (const { file, after } of SCENE_SHADERS) {
      const src = readFileSync(join(dir, file), 'utf8');
      srcMatch(src, /#include "lib\/util\/dither\.glsl"/, `${dir} ${file}: includes the dither`);
      const call = CALL.exec(src);
      assert.ok(call, `${dir} ${file}: dithers under @sceneDither`);
      const fog = after.exec(src);
      assert.ok(fog, `${dir} ${file}: the fog line`);
      assert.ok(fog!.index < call!.index, `${dir} ${file}: after the fog`);
      assert.ok(call!.index < src.lastIndexOf('applyShadowDebugOverlay();'), `${dir} ${file}: before the debug overlay`);
      assert.ok(!/\.a \+= omw_dither|gl_FragData\[0\] \+= omw_dither/.test(src), `${dir} ${file}: alpha untouched`);
    }
    const sky = readFileSync(join(dir, 'compatibility', 'sky.frag'), 'utf8');
    srcMatch(sky, /#include "lib\/util\/dither\.glsl"/);
    srcMatch(sky, /#if @sceneDither\n(?:\s*\/\/[^\n]*\n)*\s*color\.rgb \+= omw_dither\(gl_FragCoord\.xy\);\n#endif\n\n\s*gl_FragData\[0\] = color;\n\}/, `${dir} sky.frag: the sky's colour is dithered`);
  }
  srcMatch(read('openmw', 'files', 'shaders', 'CMakeLists.txt'), /\n\s*lib\/util\/dither\.glsl\n/, 'installed with the other shaders');
});

test('the adjustments pass dithers its own 8-bit output after the gamma lift, in both copies; the engine drives it', { ...shaders, ...engine }, () => {
  for (const dir of fxRoots) {
    const fx = readFileSync(join(dir, 'adjustments.omwfx'), 'utf8');
    srcMatch(fx, /uniform_float uDither \{\s*default = 0\.0;\s*static = false;/, `${dir}: uDither, off unless the engine sets it`);
    const lift = fx.indexOf('color.rgb = pow(color.rgb, vec3(1.0 / uGamma));');
    const add = fx.indexOf('color.rgb += vec3(uDither * (adjDitherNoise(gl_FragCoord.xy) - 0.5) / 255.0);');
    assert.ok(lift > 0 && add > lift, `${dir}: the noise goes on after the gamma lift`);
    srcMatch(fx, /fract\(52\.9829189 \* fract\(dot\(fragCoord \+ vec2\(47\.0, 17\.0\), vec2\(0\.06711056, 0\.00583715\)\)\)\)/, `${dir}: the model's output noise`);
  }
  const pp = read('openmw', 'apps', 'openmw', 'mwrender', 'postprocessor.cpp');
  srcMatch(pp, /setUniform\(technique, "uGamma", gamma\);\s*(?:\/\/[^\n]*\n\s*)*setUniform\(technique, "uDither", Settings::shaders\(\)\.mWebSceneDither\.get\(\) \? 1\.0f : 0\.0f\);/);
});

test('[Shaders] web scene dither: declared, on by default, the sceneDither define on the web only', engine, () => {
  srcMatch(read('openmw', 'components', 'settings', 'categories', 'shaders.hpp'), /SettingValue<bool> mWebSceneDither\{ mIndex, "Shaders", "web scene dither" \};/);
  const cfg = read('openmw', 'files', 'settings-default.cfg');
  const sec = cfg.slice(cfg.indexOf('[Shaders]'), cfg.indexOf('\n[', cfg.indexOf('[Shaders]') + 1));
  srcMatch(sec, /\nweb scene dither = true\n/);
  srcMatch(read('openmw', 'components', 'shader', 'shadermanager.cpp'), /\{ "sceneDither", "0" \}/, 'getDefaultDefines: off');
  const rm = read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp');
  const web = rm.slice(rm.indexOf('globalDefines["useGLES"] = "1";'), rm.indexOf('globalDefines["useGLES"] = "0";'));
  // OT3-1110: through webscene.hpp, which turns it off under the float scene target (off by default).
  srcMatch(web, /globalDefines\["sceneDither"\]\s*= WebScene::sceneDither\(Settings::shaders\(\)\.mWebSceneDither, WebScene::floatSceneActive\(\)\) \? "1" : "0";/);
  srcMatch(rm, /globalDefines\["useGLES"\] = "0";\s*globalDefines\["sceneDither"\] = "0";/, 'desktop: off');
});

/** The page's settings block (webgfxsettings.test.ts does the same). */
function pageShaders(search: string): Map<string, string> {
  const html = readFileSync(indexPath, 'utf8');
  const at = html.indexOf('var rW = (typeof window!==');
  const end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  assert.ok(at > 0 && end > at, 'index.html has the settings block');
  const ctx: Record<string, unknown> = {
    window: {}, navigator: { deviceMemory: 8, hardwareConcurrency: 8 }, location: { search },
    ENV: { OPENMW_MP_URL: 'wss://x/w/vvardenfell' }, append: () => {},
    StreamFS: { engineOpts: () => [], applySetting: (s: string) => s },
  };
  vm.runInNewContext(`${withPageFns(html, html.slice(at, end))}\nthis.__out = settingsCfg;`, ctx);
  const out = new Map<string, string>();
  let sec = '';
  for (const raw of String(ctx.__out).split('\n')) {
    const line = raw.trim();
    const m = /^\[(.+)\]$/.exec(line);
    if (m) { sec = m[1] ?? ''; continue; }
    const eq = line.indexOf('=');
    if (eq > 0 && sec === 'Shaders') out.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim());
  }
  return out;
}

test('?dither=0|1 writes the setting for one boot; without it the engine default (on) stands', page, () => {
  for (const tier of ['low', 'mid', 'high']) assert.equal(pageShaders(`?tier=${tier}`).has('web scene dither'), false, tier);
  for (const s of ['?dither=0', '?tier=low&dither=0', '?dither=0&tier=high']) assert.equal(pageShaders(s).get('web scene dither'), 'false', s);
  for (const s of ['?dither=1', '?tier=mid&dither=1']) assert.equal(pageShaders(s).get('web scene dither'), 'true', s);
  for (const s of ['?dither=10', '?nodither=0', '?dither=']) assert.equal(pageShaders(s).has('web scene dither'), false, s);
});

test('the WebGPU corpus is expanded with the dither on (the engine default), getDefaultDefines\' off underneath', async (t) => {
  const permPath = join(root, 'wasm-build', 'webgpu', 'permutations.mjs');
  if (!existsSync(permPath)) { t.skip('wasm-build/ is not part of the server image'); return; }
  const m = await import(permPath);
  assert.equal(m.GLOBAL_DEFINES.sceneDither, '1');
  srcMatch(readFileSync(permPath, 'utf8'), /useGLES: '0', sceneDither: '0',/);
});
