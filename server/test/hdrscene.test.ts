// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1110: the HDR scene, first step, OFF by default. [Post Processing] web float scene renders the
// scene to RGBA16F (WebGL2 with EXT_color_buffer_float; the WebGPU renderer keeps rgba8 for now),
// turns the 8-bit scene dither (OT3-1104) off, and gives the adjustments pass's highlight shoulder
// its white point ([Post Processing] web white point). These pin the decision (webscene.hpp, run on
// the host), the curve (modelled, and its source in both omwfx copies), the wiring and the page.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { withPageFns } from './pagecut';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (...p: string[]): string => readFileSync(join(root, ...p), 'utf8');
const headerPath = join(root, 'openmw', 'apps', 'openmw', 'mwrender', 'webscene.hpp');
const engine = existsSync(headerPath) ? {} : { skip: 'openmw/ is not part of the server image' };
const fxRoots = [join(root, 'openmw', 'files', 'data', 'shaders'), join(root, 'fsroot', 'resources', 'vfs', 'shaders')];
const fx = fxRoots.every((d) => existsSync(d)) ? {} : { skip: 'openmw/ or fsroot/ is not part of the server image' };
const indexPath = join(root, 'play', 'index.html');
const page = existsSync(indexPath) ? {} : { skip: 'play/ is not part of the server image' };

test('webscene.hpp: the float target only where asked, renderable and on WebGL2; the dither off under it; the white point', engine, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'webscene-'));
  const src = join(dir, 'webscene.cpp');
  writeFileSync(src, `#include "${headerPath}"\n#include <cstdio>\nusing namespace MWRender::WebScene;\nint main(){\n`
    + `for(int s=0;s<2;++s)for(int e=0;e<2;++e)for(int g=0;g<2;++g)std::printf("f %d%d%d %d\\n",s,e,g,(int)floatScene(s,e,g));\n`
    + `for(int d=0;d<2;++d)for(int f=0;f<2;++f)std::printf("d %d%d %d\\n",d,f,(int)sceneDither(d,f));\n`
    + `const float ws[]={0.5f,1.0f,2.0f,4.0f,40.0f};for(float w:ws)for(int f=0;f<2;++f)std::printf("w %g %d %g\\n",w,f,whitePoint(w,f));}\n`);
  const exe = join(dir, 'webscene');
  const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++17', '-O1', '-o', exe, src], { encoding: 'utf8' });
  if (cc.error) { t.skip('no host compiler'); return; }
  assert.equal(cc.status, 0, `webscene.hpp compiles on the host: ${cc.stderr}`);
  const out = spawnSync(exe, { encoding: 'utf8' }).stdout.trim().split('\n');
  const f = out.filter((l) => l.startsWith('f ')).map((l) => l.slice(2));
  assert.deepEqual(f, ['000 0', '001 0', '010 0', '011 0', '100 0', '101 0', '110 1', '111 0'], 'setting AND extension AND not WebGPU');
  assert.deepEqual(out.filter((l) => l.startsWith('d ')).map((l) => l.slice(2)), ['00 0', '01 0', '10 1', '11 0'], 'the dither only on an 8-bit scene');
  assert.deepEqual(out.filter((l) => l.startsWith('w ')).map((l) => l.slice(2)),
    ['0.5 0 1', '0.5 1 1', '1 0 1', '1 1 1', '2 0 1', '2 1 2', '4 0 1', '4 1 4', '40 0 1', '40 1 16'], 'identity on 8 bits; >= 1, <= 16 on a float scene');
});

// The shoulder as adjustments.omwfx writes it (adjShoulder), on luminance.
const LUM = [0.2126, 0.7152, 0.0722];
function shoulder(rgb: number[], white: number, s = 0.6): number[] {
  const lum = rgb[0]! * LUM[0]! + rgb[1]! * LUM[1]! + rgb[2]! * LUM[2]!;
  if (white <= 1 || lum <= s) return rgb;
  const x = lum - s;
  const k = 1 / (1 - s) - 1 / (white - s);
  const mapped = s + x / (1 + k * x);
  return rgb.map((c) => c * (mapped / lum));
}
const lumOf = (c: number[]) => c[0]! * LUM[0]! + c[1]! * LUM[1]! + c[2]! * LUM[2]!;

test('the shoulder: identity at white 1 and below the shoulder, white lands on 1, no kink, monotonic, hue kept', () => {
  for (const g of [0, 0.3, 0.6, 0.8, 1, 1.5]) assert.deepEqual(shoulder([g, g, g], 1), [g, g, g], 'white point 1: the identity (8-bit scene)');
  for (const W of [1.5, 2, 4, 16]) {
    for (const g of [0, 0.2, 0.45, 0.6]) assert.deepEqual(shoulder([g, g, g], W), [g, g, g], `W ${W}: the mid-tones below the shoulder untouched`);
    assert.ok(Math.abs(lumOf(shoulder([W, W, W], W)) - 1) < 1e-9, `W ${W}: the white point maps to 1`);
    // Slope 1 just above the shoulder (no kink), and increasing all the way.
    const e = 1e-6, at = lumOf(shoulder([0.6 + e, 0.6 + e, 0.6 + e], W));
    assert.ok(Math.abs((at - 0.6) / e - 1) < 1e-3, `W ${W}: slope 1 at the shoulder`);
    let prev = 0;
    for (let L = 0; L <= W * 1.5; L += 0.01) { const v = lumOf(shoulder([L, L, L], W)); assert.ok(v >= prev - 1e-12, `W ${W}: monotonic at ${L}`); prev = v; }
  }
  // A warm highlight keeps its channel ratios.
  const c = shoulder([1.6, 1.2, 0.8], 2);
  assert.ok(Math.abs(c[0]! / c[1]! - 1.6 / 1.2) < 1e-9 && Math.abs(c[1]! / c[2]! - 1.2 / 0.8) < 1e-9);
  assert.ok(lumOf(c) < 1 && lumOf(c) > 0.6);
});

test('adjustments.omwfx (both copies): uWhite (default 1) and uShoulder, the curve as modelled, before contrast and gamma', fx, () => {
  for (const dir of fxRoots) {
    const s = readFileSync(join(dir, 'adjustments.omwfx'), 'utf8');
    assert.match(s, /uniform_float uWhite \{\s*default = 1\.0;\s*static = false;/, `${dir}: uWhite, the identity by default`);
    assert.match(s, /uniform_float uShoulder \{\s*default = 0\.6;\s*static = false;/, `${dir}: uShoulder 0.6`);
    assert.match(s, /float lum = dot\(rgb, vec3\(0\.2126, 0\.7152, 0\.0722\)\);\s*if \(uWhite <= 1\.0 \|\| lum <= uShoulder\)\s*return rgb;/);
    assert.match(s, /float k = 1\.0 \/ \(1\.0 - uShoulder\) - 1\.0 \/ \(uWhite - uShoulder\);\s*float mapped = uShoulder \+ x \/ \(1\.0 \+ k \* x\);\s*return rgb \* \(mapped \/ lum\);/);
    const curve = s.indexOf('color.rgb = adjShoulder(color.rgb);'), contrast = s.indexOf('color.rgb = (color.rgb - vec3(0.5)) * uContrast + 0.5;');
    assert.ok(curve > 0 && contrast > curve, `${dir}: the shoulder first, on the scene's own values`);
  }
});

test('the engine: Tex_Scene RGBA16F + HALF_FLOAT under the float scene, uWhite from the setting, the dither define through webscene.hpp', engine, () => {
  const pp = read('openmw', 'apps', 'openmw', 'mwrender', 'postprocessor.cpp');
  assert.match(pp, /textures\[Tex_Scene\]->setInternalFormat\(GL_RGBA8\);[\s\S]{0,600}?if \(WebScene::floatSceneActive\(\)\)\s*\{\s*textures\[Tex_Scene\]->setInternalFormat\(GL_RGBA16F_ARB\);\s*textures\[Tex_Scene\]->setSourceType\(GL_HALF_FLOAT\);/);
  assert.match(pp, /setUniform\(technique, "uWhite",\s*WebScene::whitePoint\(\s*Settings::postProcessing\(\)\.mWebWhitePoint\.get\(\), WebScene::floatSceneActive\(\)\)\);/);
  const rm = read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp');
  assert.match(rm, /globalDefines\["sceneDither"\]\s*= WebScene::sceneDither\(Settings::shaders\(\)\.mWebSceneDither, WebScene::floatSceneActive\(\)\) \? "1" : "0";/);
  const h = read('openmw', 'apps', 'openmw', 'mwrender', 'webscene.hpp');
  assert.match(h, /GLctx\.getExtension\('EXT_color_buffer_float'\)/);
  assert.match(h, /w\.chosen === 'webgpu'/);
  assert.match(h, /"\[pp\] scene target " << \(on \? "rgba16f" : "rgba8"\)/);
  assert.match(read('openmw', 'components', 'settings', 'categories', 'postprocessing.hpp'),
    /SettingValue<bool> mWebFloatScene\{ mIndex, "Post Processing", "web float scene" \};\s*SettingValue<float> mWebWhitePoint\{ mIndex, "Post Processing", "web white point",\s*makeClampSanitizerFloat\(1, 16\) \};/);
  const cfg = read('openmw', 'files', 'settings-default.cfg');
  const sec = cfg.slice(cfg.indexOf('[Post Processing]'), cfg.indexOf('\n[', cfg.indexOf('[Post Processing]') + 1));
  assert.match(sec, /\nweb float scene = false\n/, 'OFF by default');
  assert.match(sec, /\nweb white point = 2\.0(\n|$)/);
  // The page enables the extension the probe asks for, at context creation.
  if (existsSync(indexPath)) assert.match(readFileSync(indexPath, 'utf8'), /ctx\.getExtension\('EXT_color_buffer_float'\)/);
});

function pagePost(search: string): Map<string, string> {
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
    if (eq > 0 && sec === 'Post Processing') out.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim());
  }
  return out;
}

test('?floatscene=0|1 and ?white=F write the settings for one boot; without them the engine defaults (off, 2.0) stand', page, () => {
  for (const tier of ['low', 'mid', 'high']) {
    const p = pagePost(`?tier=${tier}`);
    assert.equal(p.has('web float scene'), false, tier);
    assert.equal(p.has('web white point'), false, tier);
  }
  assert.equal(pagePost('?floatscene=1').get('web float scene'), 'true');
  assert.equal(pagePost('?tier=high&floatscene=0').get('web float scene'), 'false');
  assert.equal(pagePost('?floatscene=1&white=4').get('web white point'), '4');
  assert.equal(pagePost('?white=2.5&floatscene=1').get('web white point'), '2.5');
  for (const s of ['?floatscene=2', '?floatscene=', '?white=0.5', '?white=abc', '?white=']) {
    const p = pagePost(s);
    assert.equal(p.has('web float scene') && !/floatscene=[01]/.test(s), false, s);
    assert.equal(p.has('web white point'), false, s);
  }
  assert.equal(pagePost('?pp=0&floatscene=1').size, 0, 'no post-processing, nothing written');
});
