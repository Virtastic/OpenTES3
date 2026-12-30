// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1110: the HDR scene, OFF by default. [Post Processing] web float scene renders the scene to
// RGBA16F (WebGL2 with EXT_color_buffer_float, or the WebGPU renderer: rgba16float is core there),
// turns the 8-bit scene dither (OT3-1104) off, and gives the adjustments pass's highlight shoulder
// its white point ([Post Processing] web white point). Steps 2-4: web filmic (PBR Neutral with the
// toe off, the light's exposure), web eye adaptation (eyeadapt.omwfx), the per-tier table. These pin
// the decisions (webscene.hpp, run on the host), the curves and the adaptation (modelled, and their
// source in both omwfx copies), the wiring and the page.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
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
    + `const float ws[]={0.5f,1.0f,2.0f,4.0f,40.0f};for(float w:ws)for(int f=0;f<2;++f)std::printf("w %g %d %g\\n",w,f,whitePoint(w,f));\n`
    + `for(int a=0;a<2;++a)for(int f=0;f<2;++f)std::printf("c %d%d %d %d\\n",a,f,(int)filmic(a,f),(int)eyeAdaptation(a,f));\n`
    + `for(int c=0;c<2;++c)for(int l=0;l<2;++l)std::printf("m %d%d %g\\n",c,l,filmicMode(c,l));}\n`);
  const exe = join(dir, 'webscene');
  const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++17', '-O1', '-o', exe, src], { encoding: 'utf8' });
  if (cc.error) { t.skip('no host compiler'); return; }
  assert.equal(cc.status, 0, `webscene.hpp compiles on the host: ${cc.stderr}`);
  const out = spawnSync(exe, { encoding: 'utf8' }).stdout.trim().split('\n');
  const f = out.filter((l) => l.startsWith('f ')).map((l) => l.slice(2));
  // OT3-1110 step 1 refused WebGPU ('111 0', '101 0'); WebGPU's rgba16float needs no extension.
  assert.deepEqual(f, ['000 0', '001 0', '010 0', '011 0', '100 0', '101 1', '110 1', '111 1'], 'setting AND (extension OR WebGPU)');
  assert.deepEqual(out.filter((l) => l.startsWith('c ')).map((l) => l.slice(2)), ['00 0 0', '01 0 0', '10 0 0', '11 1 1'], 'filmic and adaptation only on the float scene');
  assert.deepEqual(out.filter((l) => l.startsWith('m ')).map((l) => l.slice(2)), ['00 0', '01 0', '10 1', '11 2'], 'OT3-2898: no curve is 0 with the lamp colour too');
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
    srcMatch(s, /uniform_float uWhite \{\s*default = 1\.0;\s*static = false;/, `${dir}: uWhite, the identity by default`);
    srcMatch(s, /uniform_float uShoulder \{\s*default = 0\.6;\s*static = false;/, `${dir}: uShoulder 0.6`);
    srcMatch(s, /float lum = dot\(rgb, vec3\(0\.2126, 0\.7152, 0\.0722\)\);\s*if \(uWhite <= 1\.0 \|\| lum <= uShoulder\)\s*return rgb;/);
    srcMatch(s, /float k = 1\.0 \/ \(1\.0 - uShoulder\) - 1\.0 \/ \(uWhite - uShoulder\);\s*float mapped = uShoulder \+ x \/ \(1\.0 \+ k \* x\);\s*return rgb \* \(mapped \/ lum\);/);
    const curve = s.indexOf('color.rgb = uFilmic > 0.5 ? adjFilmic(color.rgb) : adjShoulder(color.rgb);'), contrast = s.indexOf('color.rgb = (color.rgb - vec3(0.5)) * uContrast + 0.5;');
    assert.ok(curve > 0 && contrast > curve, `${dir}: the shoulder first, on the scene's own values`);
  }
});

test('the engine: Tex_Scene RGBA16F + HALF_FLOAT under the float scene, uWhite from the setting, the dither define through webscene.hpp', engine, () => {
  const pp = read('openmw', 'apps', 'openmw', 'mwrender', 'postprocessor.cpp');
  srcMatch(pp, /textures\[Tex_Scene\]->setInternalFormat\(GL_RGBA8\);[\s\S]{0,600}?if \(WebScene::floatSceneActive\(\)\)\s*\{\s*textures\[Tex_Scene\]->setInternalFormat\(GL_RGBA16F_ARB\);\s*textures\[Tex_Scene\]->setSourceType\(GL_HALF_FLOAT\);/);
  srcMatch(pp, /setUniform\(technique, "uWhite",\s*WebScene::whitePoint\(\s*Settings::postProcessing\(\)\.mWebWhitePoint\.get\(\), WebScene::floatSceneActive\(\)\)\);/);
  const rm = read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp');
  srcMatch(rm, /globalDefines\["sceneDither"\]\s*= WebScene::sceneDither\(Settings::shaders\(\)\.mWebSceneDither, WebScene::floatSceneActive\(\)\) \? "1" : "0";/);
  const h = read('openmw', 'apps', 'openmw', 'mwrender', 'webscene.hpp');
  // OT3-2730: the probe as the browser runs it. The first question comes with no context current (GLctx undefined).
  const body = h.slice(h.indexOf('EM_ASM_INT({') + 'EM_ASM_INT({'.length, h.indexOf('});', h.indexOf('EM_ASM_INT({')));
  const probe = (contexts: unknown[], chosen: string) => new Function('GL', 'GLctx', 'window', body)({ contexts }, undefined, { __omwRenderer: { chosen } }) as number;
  const ctx = (has: boolean) => ({ GLctx: { getExtension: (n: string) => (has && n === 'EXT_color_buffer_float' ? {} : null) } });
  assert.equal(probe([null, ctx(true)], 'webgl2'), 1, 'WebGL2 with the extension, nothing current: yes');
  assert.equal(probe([null, ctx(false)], 'webgl2'), 0, 'WebGL2 without it: no');
  assert.equal(probe([null, undefined, ctx(true)], 'webgl2'), 1, 'a deleted context is passed over');
  assert.equal(probe([], 'webgpu'), 2, 'WebGPU needs none');
  assert.equal(probe([null, {}], 'webgpu'), 2, '...and a context it cannot ask takes nothing away');
  srcMatch(h, /w\.chosen === 'webgpu'/);
  srcMatch(h, /"\[pp\] scene target " << \(on \? "rgba16f" : "rgba8"\)/);
  srcMatch(read('openmw', 'components', 'settings', 'categories', 'postprocessing.hpp'),
    /SettingValue<bool> mWebFloatScene\{ mIndex, "Post Processing", "web float scene" \};\s*SettingValue<float> mWebWhitePoint\{ mIndex, "Post Processing", "web white point",\s*makeClampSanitizerFloat\(1, 16\) \};/);
  const cfg = read('openmw', 'files', 'settings-default.cfg');
  const sec = cfg.slice(cfg.indexOf('[Post Processing]'), cfg.indexOf('\n[', cfg.indexOf('[Post Processing]') + 1));
  srcMatch(sec, /\nweb float scene = false\n/, 'OFF by default');
  srcMatch(sec, /\nweb white point = 2\.0(\n|$)/);
  // Steps 2-3 (OT3-1110): filmic and eye adaptation, off by default; the adaptation clamps in stops.
  srcMatch(sec, /\nweb filmic = false\n/);
  srcMatch(sec, /\nweb eye adaptation = false\n/);
  srcMatch(sec, /\nweb adaptation brighten = 0\.5\n/);
  srcMatch(sec, /\nweb adaptation darken = 1\.0(\n|$)/);
  const cat = read('openmw', 'components', 'settings', 'categories', 'postprocessing.hpp');
  srcMatch(cat, /SettingValue<bool> mWebFilmic\{ mIndex, "Post Processing", "web filmic" \};/);
  srcMatch(cat, /SettingValue<bool> mWebEyeAdaptation\{ mIndex, "Post Processing", "web eye adaptation" \};/);
  srcMatch(cat, /mWebAdaptationBrighten\{ mIndex, "Post Processing", "web adaptation brighten",\s*makeClampSanitizerFloat\(0, 2\) \};/);
  srcMatch(cat, /mWebAdaptationDarken\{ mIndex, "Post Processing", "web adaptation darken",\s*makeClampSanitizerFloat\(0, 3\) \};/);
  // uFilmic from the setting through webscene.hpp; eyeadapt's clamps; eyeadapt first in loadChain.
  srcMatch(pp, /setUniform\(technique, "uFilmic",\s*WebScene::filmicMode\(\s*WebScene::filmic\(Settings::postProcessing\(\)\.mWebFilmic\.get\(\), WebScene::floatSceneActive\(\)\),\s*Settings::postProcessing\(\)\.mWebLampColour\.get\(\)\)\);/);
  srcMatch(pp, /technique->getName\(\) == sEyeAdaptationTechnique\)\s*\{[^}]*setUniform\(technique, "uBrighten", Settings::postProcessing\(\)\.mWebAdaptationBrighten\.get\(\)\);\s*setUniform\(technique, "uDarken", Settings::postProcessing\(\)\.mWebAdaptationDarken\.get\(\)\);/);
  const lc = pp.slice(pp.indexOf('void PostProcessor::loadChain()'));
  const adaptAt = lc.indexOf('loadTechnique(sEyeAdaptationTechnique)'), chainAt = lc.indexOf('Settings::postProcessing().mChain.get()');
  assert.ok(adaptAt > 0 && chainAt > adaptAt, 'eyeadapt goes before the user chain (it reads the scene\'s own values)');
  srcMatch(lc, /WebScene::eyeAdaptation\(\s*Settings::postProcessing\(\)\.mWebEyeAdaptation, WebScene::floatSceneActive\(\)\);\s*if \(adapt\)\s*\{\s*auto technique = loadTechnique\(sEyeAdaptationTechnique\);\s*technique->setInternal\(true\);/);
  srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'postprocessor.hpp'), /static constexpr std::string_view sEyeAdaptationTechnique = "eyeadapt";/);
  srcMatch(read('openmw', 'files', 'data', 'CMakeLists.txt'), /\n\s*shaders\/eyeadapt\.omwfx\n/);
  // The page enables the extension the probe asks for, at context creation.
  if (existsSync(indexPath)) srcMatch(readFileSync(indexPath, 'utf8'), /ctx\.getExtension\('EXT_color_buffer_float'\)/);
});

function pagePost(search: string, extra: Record<string, unknown> = {}): Map<string, string> {
  const html = readFileSync(indexPath, 'utf8');
  const at = html.indexOf('var rW = (typeof window!==');
  const end = html.indexOf("FS.writeFile('/settings.cfg', settingsCfg);", at);
  assert.ok(at > 0 && end > at, 'index.html has the settings block');
  const ctx: Record<string, unknown> = {
    window: {}, navigator: { deviceMemory: 8, hardwareConcurrency: 8 }, location: { search },
    ENV: { OPENMW_MP_URL: 'wss://x/w/vvardenfell' }, append: () => {},
    StreamFS: { engineOpts: () => [], applySetting: (s: string) => s },
    ...extra,
  };
  // OT3-1110: the per-tier table (defined beside omwGlCheck, outside this block).
  const a = html.indexOf('/*HDRTIER*/'), b = html.indexOf('/*END HDRTIER*/');
  if (a > 0 && b > a) vm.runInNewContext(`${html.slice(a, b)}\nthis.omwHdrTierDefault = omwHdrTierDefault; this.OMW_HDR_TIER_DEFAULTS = OMW_HDR_TIER_DEFAULTS;`, ctx);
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
  // OMW_HDR_TIER_DEFAULTS (maintainer 2026-12-09): with no discrete renderer the table writes off.
  for (const tier of ['low', 'mid', 'high']) {
    const p = pagePost(`?tier=${tier}`);
    assert.equal(p.get('web float scene'), 'false', tier);
    assert.equal(p.has('web white point'), false, tier);
  }
  assert.equal(pagePost('?floatscene=1').get('web float scene'), 'true');
  assert.equal(pagePost('?tier=high&floatscene=0').get('web float scene'), 'false');
  assert.equal(pagePost('?floatscene=1&white=4').get('web white point'), '4');
  assert.equal(pagePost('?white=2.5&floatscene=1').get('web white point'), '2.5');
  for (const s of ['?floatscene=2', '?floatscene=', '?white=0.5', '?white=abc', '?white=']) {
    const p = pagePost(s);
    assert.notEqual(p.get('web float scene'), 'true', s);
    assert.equal(p.has('web white point'), false, s);
  }
  assert.equal(pagePost('?pp=0&floatscene=1').size, 0, 'no post-processing, nothing written');
});

// ---- OT3-1110 step 2: the filmic curve (adjustments.omwfx adjFilmic and adjLightExposure) ----------
// The JS twin of the shader: PBR Neutral (Khronos) with F0 = 0 on linearised values, after the
// exposure from the sun and ambient key (uKeyStrength 0.3, uKeyMin 0.75, never brightening).
function lightExposure(sun: number[], amb: number[], strength = 0.3, floor = 0.75): number {
  const key = lumOf([sun[0]! + amb[0]!, sun[1]! + amb[1]!, sun[2]! + amb[2]!]);
  return Math.min(1, Math.max(floor, Math.pow(Math.max(key, 0.001), -strength)));
}
function filmic(rgb: number[], exposure = 1): number[] {
  let x = rgb.map((c) => Math.pow(Math.max(c * exposure, 0), 2.2));
  const peak = Math.max(...x);
  if (peak > 0.76) {
    const newPeak = 1 - 0.0576 / (peak - 0.52);
    x = x.map((c) => c * (newPeak / peak));
    const g = 1 - 1 / (0.15 * (peak - newPeak) + 1);
    x = x.map((c) => c + (newPeak - c) * g);
  }
  return x.map((c) => Math.pow(c, 1 / 2.2));
}
const to8 = (c: number[]) => c.map((v) => Math.round(Math.min(1, v) * 255));
const luma8 = (c: number[]) => lumOf(c.map((v) => Math.min(1, v))) * 255;

test('the filmic curve: the identity up to 0.88 display, a smooth roll-off above that never clips, E4\'s weather colours kept', () => {
  // Identity below the knee (0.76 linear = 0.8827 display), at every channel.
  const knee = Math.pow(0.76, 1 / 2.2);
  for (const g of [0, 0.05, 0.2, 0.45, 0.7, 0.88]) for (const c of [[g, g, g], [g, g * 0.5, g * 0.2]]) {
    const out = filmic(c);
    for (let i = 0; i < 3; ++i) assert.ok(Math.abs(out[i]! - c[i]!) < 1e-9, `identity at ${c} (knee ${knee.toFixed(4)})`);
  }
  // Continuous with slope 1 at the knee, increasing, below 1 forever (no clipped white).
  const e = 1e-6;
  const at = filmic([knee + e, knee + e, knee + e])[0]!;
  assert.ok(Math.abs((at - knee) / e - 1) < 1e-3, `slope 1 at the knee: ${(at - knee) / e}`);
  let prev = 0;
  for (let v = 0; v <= 16; v += 0.01) { const o = filmic([v, v, v])[0]!; assert.ok(o >= prev - 1e-12 && o < 1, `monotonic and < 1 at ${v}`); prev = o; }
  // E4 (fog-exterior-aerial-weather.md, the ticket's comment): the storm palettes and lit land within
  // one level, the bright fogs within 5% luma; the published toe (0.04) is not there.
  const c8 = (r: number, g: number, b: number) => [r / 255, g / 255, b / 255];
  for (const [name, c] of [['Ashstorm', c8(124, 73, 58)], ['Blight', c8(128, 19, 19)], ['Foggy day', c8(150, 187, 209)], ['lit rock', [0.45, 0.45, 0.45]]] as [string, number[]][]) {
    const a = to8(c), b = to8(filmic(c));
    for (let i = 0; i < 3; ++i) assert.ok(Math.abs(a[i]! - b[i]!) <= 1, `${name}: ${a} -> ${b}`);
  }
  for (const [name, c] of [['Clear fog day', c8(206, 227, 255)], ['Cloudy fog day', c8(245, 235, 224)], ['Clear sunrise', c8(255, 189, 157)]] as [string, number[]][]) {
    // As displayed (E4 measured after the web's gamma 1.2 pass).
    const shown = (x: number[]) => x.map((v) => Math.pow(Math.min(1, v), 1 / 1.2));
    const a = luma8(shown(c)), b = luma8(shown(filmic(c)));
    assert.ok(b <= a + 1e-9 && (a - b) / a <= 0.05, `${name}: luma ${a.toFixed(1)} -> ${b.toFixed(1)} (at most 5% darker)`);
  }
  // Snow in the Solstheim noon (comment SN1): 1.1-1.3 on the float scene keeps its texel contrast.
  const s11 = filmic([1.1, 1.1, 1.1])[0]!, s13 = filmic([1.3, 1.3, 1.3])[0]!;
  assert.ok((s13 - s11) * 255 >= 4, `snow 1.1 -> ${(s11 * 255).toFixed(1)}, 1.3 -> ${(s13 * 255).toFixed(1)}: at least 4 levels apart`);
  assert.ok(s13 < 1, 'snow is not clipped');
});

test('the light\'s exposure: dims only a scene lit above 1, at most to 0.75, never brightens', () => {
  const c8 = (r: number, g: number, b: number) => [r / 255, g / 255, b / 255];
  // Clear noon (sun 255,252,238 x ~0.87 and ambient 137,140,160: key ~1.42, comment SN1).
  const noon = lightExposure(c8(222, 219, 207), c8(137, 140, 160));
  assert.ok(noon > 0.88 && noon < 0.92, `clear noon ${noon}`);
  assert.equal(lightExposure([0.1, 0.1, 0.12], [0.1, 0.1, 0.15]), 1, 'night: untouched');
  assert.equal(lightExposure([0.3, 0.3, 0.3], [0.5, 0.5, 0.5]), 1, 'key 0.8: untouched');
  assert.equal(lightExposure([3, 3, 3], [1, 1, 1]), 0.75, 'a blinding key stops at the floor');
  assert.equal(lightExposure([3, 3, 3], [1, 1, 1], 0), 1, 'strength 0: no exposure');
});

test('adjustments.omwfx (both copies): uFilmic (default 0), the PBR Neutral body with the toe off, the light\'s key', fx, () => {
  for (const dir of fxRoots) {
    const s = readFileSync(join(dir, 'adjustments.omwfx'), 'utf8');
    srcMatch(s, /uniform_float uFilmic \{\s*default = 0\.0;\s*static = false;/, `${dir}: off unless the engine sets it`);
    srcMatch(s, /uniform_float uKeyStrength \{\s*default = 0\.3;/);
    srcMatch(s, /uniform_float uKeyMin \{\s*default = 0\.75;/);
    srcMatch(s, /float key = dot\(omw\.sunColor\.rgb \+ omw\.ambientColor\.rgb, vec3\(0\.2126, 0\.7152, 0\.0722\)\);\s*return clamp\(pow\(max\(key, 0\.001\), -uKeyStrength\), uKeyMin, 1\.0\);/);
    srcMatch(s, /vec3 x = pow\(max\(rgb \* adjLightExposure\(\), vec3\(0\.0\)\), vec3\(2\.2\)\);\s*float peak = max\(x\.r, max\(x\.g, x\.b\)\);\s*if \(peak > 0\.76\)/);
    srcMatch(s, /float newPeak = 1\.0 - 0\.0576 \/ \(peak - 0\.52\);\s*vec3 bright = uFilmic > 1\.5 \? min\(x, vec3\(newPeak\)\) : vec3\(newPeak\);\s*x \*= newPeak \/ peak;\s*float g = 1\.0 - 1\.0 \/ \(0\.15 \* \(peak - newPeak\) \+ 1\.0\);\s*x = mix\(x, bright, g\);\s*\}\s*return pow\(x, vec3\(1\.0 \/ 2\.2\)\);/);
  }
});

// ---- OT3-1110 step 3: eye adaptation (eyeadapt.omwfx lumadapt) ------------------------------------
type Eye = { low: number; high: number; up: number; down: number; fast: number; slow: number };
const EYE: Eye = { low: 0.08, high: 0.45, up: 0.5, down: 1.0, fast: 2.0, slow: 0.5 };
function adaptGoal(logAvg: number, e: Eye = EYE): number {
  const lo = Math.log2(e.low), hi = Math.log2(Math.max(e.high, e.low));
  let goal = 0;
  if (logAvg < lo) goal = lo - logAvg;
  else if (logAvg > hi) goal = hi - logAvg;
  return Math.min(e.up, Math.max(-e.down, goal));
}
function adaptStep(prev: { r: number; a: number }, logAvg: number, dt: number, e: Eye = EYE): number {
  const goal = adaptGoal(logAvg, e);
  let x = goal;
  if (prev.a > 0.5) {
    const rate = goal < prev.r ? e.fast : e.slow;
    x = prev.r + (goal - prev.r) * (1 - Math.exp(-Math.min(1, Math.max(0, dt)) * rate));
  }
  return Math.min(e.up, Math.max(-e.down, x));
}

test('eye adaptation: nothing inside the band, clamped outside it, fast into light and slow into dark, frame-rate free', () => {
  // An ordinary scene (log-average 0.08-0.45) is left exactly as it is: the vanilla look.
  for (const avg of [0.08, 0.15, 0.3, 0.45]) assert.equal(adaptGoal(Math.log2(avg)), 0, `avg ${avg}`);
  // A dark interior asks for at most half a stop; a glaring frame for at most one stop down.
  assert.ok(Math.abs(adaptGoal(Math.log2(0.06)) - Math.log2(0.08 / 0.06)) < 1e-12, 'a little dark: up to the band');
  assert.equal(adaptGoal(Math.log2(0.01)), 0.5, 'a crypt stays dark: +0.5 stop at most');
  assert.ok(Math.abs(adaptGoal(Math.log2(0.6)) - Math.log2(0.45 / 0.6)) < 1e-12);
  assert.equal(adaptGoal(Math.log2(4)), -1, 'snow in the sun: -1 stop at most');
  // The first frame (the target cleared to alpha 0) takes the goal at once.
  assert.equal(adaptStep({ r: 0, a: 0 }, Math.log2(0.01), 1 / 60), 0.5);
  // Out of the dark interior (+0.5) into the day (goal 0): fast, e^-2 a second.
  let x = 0.5;
  for (let i = 0; i < 60; ++i) x = adaptStep({ r: x, a: 1 }, Math.log2(0.3), 1 / 60);
  assert.ok(Math.abs(x - 0.5 * Math.exp(-2)) < 1e-9, `1 s after the door: ${x}`);
  // Into the dark (goal +0.5 from 0): slow, 1 - e^-0.5 of the way in a second.
  let y = 0;
  for (let i = 0; i < 30; ++i) y = adaptStep({ r: y, a: 1 }, Math.log2(0.01), 1 / 30);
  assert.ok(Math.abs(y - 0.5 * (1 - Math.exp(-0.5))) < 1e-9, `1 s in the dark: ${y}`);
  // The same second at 20 fps or 144 fps ends at the same exposure; a paused frame (dt 0) holds it.
  let a = 0.5, b = 0.5;
  for (let i = 0; i < 20; ++i) a = adaptStep({ r: a, a: 1 }, Math.log2(0.3), 1 / 20);
  for (let i = 0; i < 144; ++i) b = adaptStep({ r: b, a: 1 }, Math.log2(0.3), 1 / 144);
  assert.ok(Math.abs(a - b) < 1e-9, 'frame-rate free');
  assert.equal(adaptStep({ r: 0.3, a: 1 }, Math.log2(0.01), 0), 0.3, 'paused: held');
  // A load screen's long frame snaps no further than the goal.
  assert.ok(adaptStep({ r: 0.5, a: 1 }, Math.log2(0.3), 30) < 0.07);
});

test('eyeadapt.omwfx (both copies, identical): the four passes, the grid, the band, the rates, the clamps', fx, () => {
  const a = readFileSync(join(fxRoots[0]!, 'eyeadapt.omwfx'), 'utf8');
  assert.equal(readFileSync(join(fxRoots[1]!, 'eyeadapt.omwfx'), 'utf8'), a, 'the openmw.data copy is the same file');
  srcMatch(a, /passes = lumprev, lumgrid, lumadapt, main;/);
  for (const [u, d] of [['uBrighten', '0.5'], ['uDarken', '1.0'], ['uLow', '0.08'], ['uHigh', '0.45'], ['uFastRate', '2.0'], ['uSlowRate', '0.5']] as [string, string][]) {
    srcMatch(a, new RegExp(`uniform_float ${u} \\{\\s*default = ${d.replace('.', '\\.')};`), `${u} = ${d}`);
  }
  srcMatch(a, /render_target RT_EyeGrid \{\s*width = 16;\s*height = 16;\s*internal_format = rgba16f;/);
  srcMatch(a, /render_target RT_EyeAdapt \{\s*width = 1;\s*height = 1;\s*internal_format = rgba16f;[\s\S]*?clear_color = vec4\(0,0,0,0\);/);
  srcMatch(a, /fragment lumprev\(target=RT_EyePrev, rt1=RT_EyeAdapt\)/);
  srcMatch(a, /fragment lumadapt\(target=RT_EyeAdapt, rt1=RT_EyeGrid, rt2=RT_EyePrev\)/);
  srcMatch(a, /float lum = dot\([^;]*, vec3\(0\.2126, 0\.7152, 0\.0722\)\);[^\n]*\n\s*sum \+= log2\(max\(\(floatBitsToUint\(lum\) & 0x7f800000u\) != 0x7f800000u \? lum : 0\.0, 0\.0001\)\);/);
  srcMatch(a, /if \(logAvg < lo\)\s*goal = lo - logAvg;\s*else if \(logAvg > hi\)\s*goal = hi - logAvg;\s*goal = clamp\(goal, -uDarken, uBrighten\);/);
  srcMatch(a, /if \(prev\.a > 0\.5\)\s*\{\s*float rate = goal < prev\.r \? uFastRate : uSlowRate;\s*float dt = clamp\(omw\.deltaSimulationTime, 0\.0, 1\.0\);\s*exposure = prev\.r \+ \(goal - prev\.r\) \* \(1\.0 - exp\(-dt \* rate\)\);/);
  srcMatch(a, /omw_FragColor = vec4\(color\.rgb \* exp2\(exposure\), color\.a\);/);
  srcNoMatch(a, /^\s*hdr\s*=/m, 'not upstream\'s hdr = true path (WebGPU does not record its luminance pass)');
});

function hdrTier(): (r: string) => boolean {
  const html = readFileSync(indexPath, 'utf8');
  const a = html.indexOf('/*HDRTIER*/'), b = html.indexOf('/*END HDRTIER*/');
  assert.ok(a > 0 && b > a, 'index.html has the HDRTIER block');
  const ctx: Record<string, unknown> = {};
  vm.runInNewContext(`${html.slice(a, b)}\nthis.f = omwHdrTierDefault; this.on = OMW_HDR_TIER_DEFAULTS;`, ctx);
  assert.equal(ctx.on, true, 'the per-tier defaults are on (maintainer 2026-12-09; the page gates low tier off)');
  return ctx.f as (r: string) => boolean;
}

test('the per-tier table: the float scene on GPUs with their own memory, off on integrated, mobile and software', page, () => {
  const f = hdrTier();
  for (const r of ['ANGLE (Intel, Mesa Intel(R) Arc(tm) A750 Graphics (DG2), OpenGL ES 3.2)', 'Apple M4', 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2 Pro, Unspecified Version)',
    'ANGLE (NVIDIA, NVIDIA GeForce RTX 4080 Laptop GPU Direct3D11 vs_5_0 ps_5_0, D3D11)', 'NVIDIA GeForce GTX 980/PCIe/SSE2',
    'ANGLE (AMD, AMD Radeon RX 6700 XT Direct3D11 vs_5_0 ps_5_0, D3D11)']) assert.equal(f(r), true, r);
  for (const r of ['ANGLE (Intel, Intel(R) UHD Graphics 630 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)', 'AMD Radeon Vega 8 Graphics', 'Mali-G78', 'Adreno (TM) 740', 'Apple GPU',
    'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'llvmpipe (LLVM 15.0.7, 256 bits)', '', 'Search Engine GPU']) assert.equal(f(r), false, r);
});

test('?hdr=1|0|tier, ?filmic=0|1, ?adapt=0|1: one boot each, every key once; without them the tier table (mid/high, discrete GPU) decides', page, () => {
  // Maintainer 2026-12-09: on by default on mid and high with a discrete GPU, off on low even on one,
  // off on an integrated GPU; ?hdr=0 (and ?filmic=0, ?adapt=0) turn it off per player.
  const ARC = { omwGl: { renderer: 'ANGLE (Intel, Mesa Intel(R) Arc(tm) A750 Graphics (DG2), OpenGL ES 3.2)' } };
  const UHD = { omwGl: { renderer: 'Intel(R) UHD Graphics 630' } };
  const keys = (p: Map<string, string>) => ['web float scene', 'web filmic', 'web eye adaptation'].map((k) => p.get(k));
  for (const tier of ['low', 'mid', 'high']) {
    const want = tier === 'low' ? 'false' : 'true';
    assert.deepEqual(keys(pagePost(`?tier=${tier}`, ARC)), [want, want, want], `${tier} on a discrete GPU`);
    assert.deepEqual(keys(pagePost(`?tier=${tier}`, UHD)), ['false', 'false', 'false'], `${tier} on an integrated GPU`);
    assert.deepEqual(keys(pagePost(`?tier=${tier}`)), ['false', 'false', 'false'], `${tier} with no renderer`);
    assert.deepEqual(keys(pagePost(`?tier=${tier}&hdr=0`, ARC)), ['false', 'false', 'false'], `${tier}: ?hdr=0`);
  }
  assert.deepEqual(keys(pagePost('?tier=high&adapt=0', ARC)), ['true', 'true', 'false'], '?adapt=0');
  assert.deepEqual(keys(pagePost('?tier=high&filmic=0', ARC)), ['true', 'false', 'true'], '?filmic=0');
  assert.deepEqual(keys(pagePost('?tier=low&hdr=1', UHD)), ['true', 'true', 'true'], '?hdr=1 forces on (QA)');
  const on = pagePost('?hdr=1');
  assert.deepEqual([on.get('web float scene'), on.get('web filmic'), on.get('web eye adaptation')], ['true', 'true', 'true']);
  const off = pagePost('?hdr=0');
  assert.deepEqual([off.get('web float scene'), off.get('web filmic'), off.get('web eye adaptation')], ['false', 'false', 'false']);
  const mix = pagePost('?hdr=1&adapt=0');
  assert.deepEqual([mix.get('web float scene'), mix.get('web filmic'), mix.get('web eye adaptation')], ['true', 'true', 'false']);
  const one = pagePost('?floatscene=1&filmic=1');
  assert.deepEqual([one.get('web float scene'), one.get('web filmic'), one.get('web eye adaptation')], ['true', 'true', 'false'], 'the unnamed key keeps the table (no renderer: off)');
  assert.equal(pagePost('?adapt=1').get('web eye adaptation'), 'true');
  // s990's hdr variants: the query look-ab.mjs builds.
  const s990 = pagePost('?tier=high&adapt=1&filmic=1&floatscene=1');
  assert.deepEqual([s990.get('web float scene'), s990.get('web filmic'), s990.get('web eye adaptation')], ['true', 'true', 'true']);
  // ?hdr=tier asks the table with the renderer omwGlCheck read: an Arc turns all three on, a UHD off.
  const arc = pagePost('?hdr=tier', { omwGl: { renderer: 'ANGLE (Intel, Mesa Intel(R) Arc(tm) A750 Graphics (DG2), OpenGL ES 3.2)' } });
  assert.equal(arc.get('web float scene'), 'true');
  const uhd = pagePost('?hdr=tier', { omwGl: { renderer: 'Intel(R) UHD Graphics 630' } });
  assert.equal(uhd.get('web float scene'), 'false');
  // A malformed switch is ignored: the default (the table) stands.
  for (const bad of ['?hdr=2', '?hdr=', '?filmic=yes', '?adapt=']) {
    assert.deepEqual(keys(pagePost(`?tier=high${bad.replace('?', '&')}`, ARC)), ['true', 'true', 'true'], bad);
    assert.deepEqual(keys(pagePost(`?tier=high${bad.replace('?', '&')}`, UHD)), ['false', 'false', 'false'], bad);
  }
  // Every key at most once in the block (a later duplicate would be ambiguous to read back).
  const html = readFileSync(indexPath, 'utf8');
  assert.equal((html.match(/'web float scene = '/g) ?? []).length, 1);
});
