// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1306 / OT3-1335 / OT3-1315 / OT3-1147 / OT3-1356: the realistic water. The numbers
// (waterlook.hpp: water classes, the swamp by enclosure, the underwater light, the per-tier defaults)
// are compiled and run on the host (g++); the shader, the engine wiring, the page and the WebGPU
// permutations are checked as text. openmw/, play/ and wasm-build/ are not in the peer image's
// server/: those skip.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { landOf } from './landof';

const ROOT = join(import.meta.dirname, '..', '..');
const MW = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender');
const hpp = join(MW, 'waterlook.hpp');
const indexPath = join(ROOT, 'play', 'index.html');
const permPath = join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs');
const FRAG = [join(ROOT, 'openmw', 'files', 'shaders', 'compatibility', 'water.frag'),
  join(ROOT, 'fsroot', 'resources', 'shaders', 'compatibility', 'water.frag')];
const CAUSTICS = [join(ROOT, 'openmw', 'files', 'shaders', 'lib', 'water', 'caustics.glsl'),
  join(ROOT, 'fsroot', 'resources', 'shaders', 'lib', 'water', 'caustics.glsl')];
const eng = existsSync(join(MW, 'water.cpp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const page = existsSync(indexPath) ? {} : { skip: 'play/ is not part of the server image' };
const perm = existsSync(permPath) ? {} : { skip: 'wasm-build/ is not part of the server image' };

function hasGpp(): boolean {
  try { execFileSync('g++', ['--version'], { stdio: 'ignore' }); return true; } catch { return false; }
}
const host = { skip: (eng as { skip?: string }).skip ?? (hasGpp() ? false : 'no g++') }; // no header = a failure (the old code)

function runHost(body: string): string[] {
  const dir = mkdtempSync(join(tmpdir(), 'waterlook-'));
  const src = join(dir, 't.cpp');
  writeFileSync(src, `#include "${hpp}"
#include <cstdio>
using namespace MWRender::WaterLook;
int main() {
${body}
}`);
  const exe = join(dir, 't');
  execFileSync('g++', ['-std=c++17', src, '-o', exe]);
  return execFileSync(exe, { encoding: 'utf8' }).trim().split('\n');
}

test('OT3-1306: the water class by region -- the Bitter Coast is clear sea except where enclosed, Sheogorad northern, Solstheim cold', host, () => {
  const out = runHost(`
  std::printf("%d %d %d %d %d %d\\n", classForRegion("Bitter Coast Region"), classForRegion("Sheogorad"),
    classForRegion("West Gash Region"), classForRegion("Felsaad Coast Region"), classForRegion("Azura's Coast Region"), classForRegion(""));
  // Seyda Neen's harbour (enclosure ~0.01), a channel near Hla Oad (0.6), a mid case (0.375)
  std::printf("%g %g %g %g\\n", swampBlend(swampiness("Bitter Coast Region"), 0.01f), swampBlend(swampiness("bitter coast region"), 0.6f),
    swampBlend(1.f, 0.375f), swampBlend(swampiness("Ascadian Isles Region"), 0.9f));
  bool ring[24] = {}; for (int i = 0; i < 6; ++i) ring[i] = true;
  std::printf("%g %d\\n", enclosureOf(ring, 24), kEnclosureRings * kEnclosureDirs);`);
  assert.equal(out[0], `${0} ${2} ${2} ${3} ${0} ${0}`, 'Clear=0 Northern=2 Cold=3; unknown is the default clear');
  assert.equal(out[1], '0 1 0.5 0', 'the harbour stays clear, the channel is swamp, half way at 0.375, no swamp outside the Bitter Coast');
  assert.equal(out[2], '0.25 24');
});

test('OT3-2984: the ways out to sea are counted, and do not clear the water: land around does that alone', host, () => {
  const out = runHost(`
  // the rings at 4096, 8192 and 12288 units, 8 directions each, as the retail land has them
  const int dirs = kEnclosureDirs, rings = kEnclosureRings;
  for (int open = 0; open <= 4; ++open) {
    bool land[24]; for (int i = 0; i < 24; ++i) land[i] = i % dirs >= open;
    std::printf("%d %g ", openDirections(land, rings, dirs), swampAt(1.f, land, rings, dirs)); }
  bool pond[24] = {}; for (int i = 0; i < 8; ++i) pond[i] = true; // land all round, water behind it
  std::printf("%d %g", openDirections(pond, rings, dirs), swampAt(0.f, pond, rings, dirs));`);
  assert.equal(out[0], '0 1 1 1 2 1 3 1 4 1 0 0');
});

const ESM = join(process.env['OMW_MWDATA'] ?? join(ROOT, 'play', 'mwdata'), 'Morrowind.esm');
test('OT3-2984: Seyda Neen on the retail land: the murky green of the original at the start, as at Hla Oad', { skip: host.skip || (existsSync(ESM) ? false : 'needs the retail data') }, () => {
  const { heightAt } = landOf(ESM);
  const places: [string, number, number, number][] = [['start', -12288, -69632, 1], ['dock', -10200, -72000, 1], ['bank', -9568, -76312, 0.740741], ['lighthouse', -9000, -73500, 0.925926], ['Hla Oad', -45056, -36864, 1]];
  const land = places.map(([, x, y]) => [4096, 8192, 12288].flatMap((r) => Array.from({ length: 8 }, (_, d) => (heightAt(x + r * Math.cos(d * Math.PI / 4), y + r * Math.sin(d * Math.PI / 4)) > 0 ? 1 : 0))));
  const out = runHost(land.map((l) => `{ const bool l[24] = { ${l.join(',')} }; std::printf("%g ", swampAt(1.f, l, 3, 8)); }`).join('\n'));
  assert.deepEqual(out[0]!.trim().split(' ').map(Number), places.map((p) => p[3]), places.map((p) => p[0]).join(', '));
});

test('OT3-2417: the mirror ends in haze: its fog is complete at the distance limit, and a storm keeps its own', host, () => {
  const out = runHost(`
  for (const auto& f : { std::pair{ 9000.f, 16384.f }, std::pair{ -300.f, 1180.f } }) {
    float start = f.first, end = f.second; mirrorFog(start, end, 8192.f); std::printf("%g %g ", start, end); }`);
  assert.equal(out[0]!.trim(), '4915.2 8192 -300 1180');
  const cpp = readFileSync(join(MW, 'water.cpp'), 'utf8');
  srcMatch(cpp, /if \(maxDistance > 0\.f\)[^\n]*\n\s+cv->getProjectionCullingStack\(\)\.back\(\)\.getFrustum\(\)\.add\(osg::Plane\(0\.0, 0\.0, 1\.0, maxDistance\)\);/);
  srcMatch(cpp, /mClipCullNode->setMaxDistance\(mInterior \? 0\.f : mDistance\);/, 'rooms keep their whole reflection');
  srcMatch(readFileSync(join(MW, 'renderingmanager.cpp'), 'utf8'), /setFogColor\(fogColor\);\n\s+mWater->setSceneFog\(fogStart, fogEnd, fogColor\);/);
});

test('OT3-1529: the picture under the water ends at the limit, further from a height; from under water, in rooms and without the switch it does not end', host, () => {
  const out = runHost(`
  for (const float height : { 250.f, 512.f, 700.f, 2000.f, 0.f, -300.f }) std::printf("%g ", waterPictureDistance(8192.f, kRefractionPerHeight, height));
  std::printf("\\n%g %g\\n", waterPictureDistance(0.f, kRefractionPerHeight, 700.f), waterPictureDistance(0.f, 0.f, 700.f));
  std::printf("%g %g\\n", waterPictureDistance(8192.f, 0.f, 700.f), waterPictureDistance(8192.f, 0.f, -700.f));`);
  assert.deepEqual(out.map((l) => l.trim()), ['8192 8192 11200 32000 0 0', '0 0', '8192 8192'], 'by height; off; the mirror has the limit alone');
  const cpp = readFileSync(join(MW, 'water.cpp'), 'utf8');
  // the refraction's plane looks down, so the eye above the water is at a negative distance from it
  srcMatch(cpp, /waterPictureDistance\(\s*\*mMaxDistance, \*mDistancePerHeight, static_cast<float>\(-mCullPlane->distance\(eyePoint\)\)\);/);
  srcMatch(cpp, /osg::Plane\(osg::Vec3d\(0, 0, -1\), osg::Vec3d\(0, 0, waterLevel\)\)/);
  srcMatch(cpp, /setMaxDistance\(\s*isInterior \? 0\.f : Settings::water\(\)\.mWebRefractionDistance\.get\(\), WaterLook::kRefractionPerHeight\);/, 'rooms keep their whole floor');
  srcMatch(cpp, /if \(mInterior != wasInterior && mRefraction\)\s*mRefraction->setInterior\(mInterior\);/, 'and the switch follows the door');
  srcMatch(readFileSync(join(ROOT, 'openmw', 'files', 'settings-default.cfg'), 'utf8'), /\nweb refraction distance = 0\n/);
});

test('OT3-1335: the underwater light -- noon 1, midnight at the floor (>= 2x darker), less as the day fades, interiors untouched', host, () => {
  const out = runHost(`
  std::printf("%g %g %g %g %g\\n", underwaterLightScale(1.f, 1.f, false), underwaterLightScale(1.f, -0.6f, false),
    underwaterLightScale(0.f, 1.f, false), underwaterLightScale(0.f, -1.f, true), underwaterLightScale(0.6f, 1.f, false));`);
  const [noon, midnight, masser, interior, fading] = out[0]!.split(' ').map(Number);
  assert.equal(noon, 1);
  assert.equal(midnight, 0.3, 'the night floor');
  assert.ok(noon! / midnight! >= 2, 'a night dive at least 2x darker than noon (the ticket\'s pass line)');
  assert.equal(masser, 0.3, 'by night with Masser overhead, where the sun was: still night');
  assert.equal(interior, 1);
  assert.ok(Math.abs(fading! - 0.6) < 1e-6);
});

test('OT3-1335 / OT3-1306: the region tint -- clear coast 1, swamp olive (G > B), each channel held in [0.35, 2]; borders ease over ~3 s', host, () => {
  const out = runHost(`
  Mixed c = waterAt(Clear, 0.f), s = waterAt(Clear, 1.f), n = waterAt(Cold, 0.f);
  std::printf("%g %g %g\\n", regionTint(c, 0), regionTint(c, 1), regionTint(c, 2));
  std::printf("%g %g %g\\n", regionTint(s, 0), regionTint(s, 1), regionTint(s, 2));
  std::printf("%g %g %g\\n", regionTint(n, 0), regionTint(n, 1), regionTint(n, 2));
  std::printf("%.4f %.4f %g %g\\n", approach(0.f, 1.f, 3.f), approach(0.f, 1.f, 1.f / 60.f), approach(0.3f, 1.f, 0.f), approach(0.f, 1.f, 1e6f));`);
  assert.equal(out[0], '1 1 1');
  const [sr, sg, sb] = out[1]!.split(' ').map(Number);
  assert.equal(sr, sg, 'red no stronger than green: 0.07 / 0.02 made the creek rust-brown under water');
  assert.ok(sg! > sb!, 'the swamp\'s underwater fog is olive: G > B');
  assert.equal(sb, 0.35, 'blue clamped at 0.35');
  const [nr, ng, nb] = out[2]!.split(' ').map(Number);
  assert.ok(nr === ng && ng! < 1 && nb! < 1 && nb! > ng!, 'Solstheim slate: darker, blue least');
  assert.equal(out[3], '0.6321 0.0055 0.3 1', 'e-folding 3 s; a frame moves 0.55%; no time no change; a load jumps');
});

const CFG = join(ROOT, 'openmw', 'files', 'openmw.cfg');
/** The original's colour under water (FogManager::getFogColor without the web's light and tint) at an hour of a weather. */
function original() {
  const cfg = readFileSync(CFG, 'utf8');
  const nums = (k: string) => { const m = new RegExp(`^fallback=${k},(.*)$`, 'm').exec(cfg); assert.ok(m, k); return m[1]!.split(',').map(Number); };
  const one = (k: string) => nums(k)[0]!;
  const rise = one('Weather_Sunrise_Time'), dayStart = rise + one('Weather_Sunrise_Duration'), dayEnd = one('Weather_Sunset_Time'), night = dayEnd + one('Weather_Sunset_Duration');
  const from = rise - one('Weather_Fog_Pre-Sunrise_Time'), to = dayStart + one('Weather_Fog_Post-Sunrise_Time');
  const down = dayEnd - one('Weather_Fog_Pre-Sunset_Time'), dark = night + one('Weather_Fog_Post-Sunset_Time');
  const water = nums('Water_UnderwaterColor'), weight = one('Water_UnderwaterColorWeight');
  const mix = (a: number[], b: number[], t: number) => a.map((v, i) => v + (b[i]! - v) * t);
  const weathers = [...cfg.matchAll(/^fallback=Weather_(\w+)_Fog_Day_Color,/gm)].map((m) => m[1]!);
  const colour = (weather: string, hour: number) => { // TimeOfDayInterpolator::getValue
    const [N, R, D, S] = ['Night', 'Sunrise', 'Day', 'Sunset'].map((k) => nums(`Weather_${weather}_Fog_${k}_Color`)) as [number[], number[], number[], number[]];
    const leg = (a: number[], m: number[], b: number[], t: number) => (t <= 1 ? mix(a, m, t) : mix(m, b, t - 1));
    const fog = hour < from || hour > dark ? N : hour <= to ? leg(N, R, D, 2 * (hour - from) / (to - from)) : hour < down ? D : leg(D, S, N, 2 * (hour - down) / (dark - down));
    return fog.map((f, i) => water[i]! * weight + f * (1 - weight));
  };
  return { weathers, colour, times: [rise, dayStart, dayEnd, night] };
}

test('finding 2076 (OT3-3301): no water is brown or mauve for a diver, and none is brighter than the original, in every weather at every hour', host, () => {
  const { weathers, colour } = original();
  assert.equal(weathers.length, 10);
  // every class, and the Bitter Coast's way from the clear coast to the swamp in tenths
  const out = runHost(`
  for (int c = 0; c < ClassCount; ++c) for (int i = 0; i <= (c == Clear ? 10 : 0); ++i) { const Mixed m = waterAt(c, i / 10.f);
    std::printf("%d %d %.6f %.6f %.6f\\n", c, i, regionTint(m, 0), regionTint(m, 1), regionTint(m, 2)); }`);
  assert.equal(out.length, 15);
  for (const line of out) {
    const [c, swamp, ...tint] = line.split(' ').map(Number);
    for (const w of weathers)
      for (let h = 0; h < 24; h += 0.5) {
        const was = colour(w, h), [r, g, b] = was.map((v, i) => v * tint[i]!), what = `class ${c}, swamp ${swamp! / 10}, ${w} ${h}:00: ${[r, g, b].map((v) => Math.round(v!))}`;
        assert.ok(r! * was[1]! <= g! * was[0]! + 1e-3, `${what}: redder than the original ${was.map(Math.round)}`);
        if (w !== 'Blight') assert.ok(r! <= g!, `${what}: red over green`); // the original's own fog is red there
        was.forEach((v, i) => assert.ok([r, g, b][i]! <= v + 1e-3, `${what}: brighter than the original ${was.map(Math.round)}`));
        if (c === 0 && swamp === 0) assert.deepEqual(tint, [1, 1, 1], 'the clear coast is the original');
      }
  }
});

test('finding 2076 (OT3-3301): the light under water goes by the hour: the original\'s by day in every weather, the night as it was, never more', host, () => {
  const weather = readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwworld', 'weather.cpp'), 'utf8');
  const body = /float WeatherManager::getSunPercentage\(float hour\) const\n( {4}\{[\s\S]*?\n {4}\})/.exec(weather)?.[1];
  assert.ok(body, 'WeatherManager::getSunPercentage');
  srcMatch(weather, /mRendering\.setWaterDaylight\(getSunPercentage\(time\.getHour\(\)\)\);/);
  const rm = readFileSync(join(MW, 'renderingmanager.cpp'), 'utf8');
  srcMatch(rm, /underwaterLightScale\(mWaterDaylight, sunHeight, interior\)/);
  assert.ok(!rm.includes('mWaterDaylight ='), 'the sun\'s colour and glare do not reach it');
  const { weathers, colour, times: [rise, dayStart, dayEnd, night] } = original();
  // every minute: the engine's share of daylight, the sun's height as RenderingManager::setSunDirection puts it, and the scale by day and
  // with Masser straight overhead by night
  const out = runHost(`
  static const struct { float mNightEnd, mDayStart, mDayEnd, mNightStart; } mTimeSettings{ ${rise}.f, ${dayStart}.f, ${dayEnd}.f, ${night}.f };
  static const float mSunriseDuration = ${dayStart! - rise!}.f, mSunsetDuration = ${night! - dayEnd!}.f;
  struct S { static float share(float hour) ${body} };
  for (int i = 0; i < 24 * 60; ++i) { const float h = i / 60.f, share = S::share(h), x = std::abs(400.f * (1.f - 2.f * (h - ${rise}.f) / ${night! - rise!}.f));
    const bool day = h >= ${rise}.f && h <= ${night}.f;
    const float height = day ? (400.f - x) / std::sqrt(x * x + 75.f * 75.f + (400.f - x) * (400.f - x)) : 1.f;
    std::printf("%.5f ", underwaterLightScale(share, height, false)); }`);
  const scale = out[0]!.trim().split(' ').map(Number);
  assert.equal(scale.length, 1440);
  scale.forEach((v, i) => {
    const h = i / 60;
    assert.ok(v >= 0.3 && v <= 1, `${h}: between the night's and the original's`);
    if (h <= rise! || h >= night!) assert.equal(v, 0.3, `${h}: the night as it was`);
    if (h >= 8.75 && h <= 17.25) assert.equal(v, 1, `${h}: the original's light`);
    assert.ok(Math.abs(v - scale[(i + 1) % 1440]!) < 0.02, `${h}: no jump`);
  });
  for (const w of weathers) for (const h of [9, 13]) assert.deepEqual(colour(w, h).map((v) => v * scale[h * 60]!), colour(w, h), `${w} ${h}:00 on the clear coast: the original`);
});

test('finding 2076: the view from above keeps its colours: the tint reaches the fog of the diver alone', eng, () => {
  const rm = readFileSync(join(MW, 'renderingmanager.cpp'), 'utf8'), frag = readFileSync(FRAG[0]!, 'utf8');
  srcMatch(rm, /now\.deep\[i\] = mWaterDeep\[i\];[\s\S]*look\.mDeep = osg::Vec3f\(now\.deep\[0\], now\.deep\[1\], now\.deep\[2\]\);/, 'from above: the deep colour, untinted');
  assert.equal(rm.match(/regionTint\(/g)?.length, 3, 'one use, three channels');
  assert.equal(frag.match(/underwaterColour/g)?.length, 2, 'declared, and read once');
  srcMatch(frag, /if \(cameraPos\.z < 0\.0\)\s*reflection = underwaterColour;/, 'only with the camera below the surface');
});

test('OT3-1306: Beer-Lambert as the shader does it -- red half gone in 2.3 m, green in 11 m, blue in 23 m (clear coast)', host, () => {
  const out = runHost(`
  const WaterClass& w = waterClass(Clear);
  for (int i = 0; i < 3; ++i) std::printf("%.2f ", 0.69314718f / w.k[i]);
  std::printf("\\n%g\\n", sUnitsPerMetre);`);
  const [r, g, b] = out[0]!.trim().split(' ').map(Number);
  assert.ok(Math.abs(r! - 2.31) < 0.01 && Math.abs(g! - 11.55) < 0.01 && Math.abs(b! - 23.1) < 0.01, out[0]);
  // the shader: transmit = exp(-waterAbsorb * path), waterAbsorb = k / 70 (per unit)
  const kUnit = 0.30 / Number(out[1]);
  assert.ok(Math.abs(Math.exp(-kUnit * 2.31 * 70) - 0.5) < 0.005);
});

test('OT3-1306/1315/1147: the per-tier defaults and the compile switch -- low gets only the free colour', host, () => {
  const out = runHost(`
  for (const char* t : { "low", "mid", "high" }) { TierDefaults d = tierDefaults(t); std::printf("%d%d%d ", d.caustics, d.colour, d.foam); }
  std::printf("\\n%d %d %d %d %d\\n", shaderRealism(false, 1, false), shaderRealism(false, 0, false), shaderRealism(true, 0, false),
    shaderRealism(false, 2, false), shaderRealism(false, 0, true));`);
  assert.equal(out[0]!.trim(), '010 121 121');
  assert.equal(out[1], '0 0 1 1 1', 'colour level 1 (CPU fog only) leaves the shader as it was');
});

test('OT3-1306/1315/1147/1356: water.frag -- both trees the same, every addition delimited and behind @webWaterRealism', eng, () => {
  const [a, b] = FRAG.map((p) => readFileSync(p, 'utf8'));
  assert.equal(a!.split('\n').slice(2).join('\n'), b, 'fsroot is openmw/files without the two-line header');
  const [ca, cb] = CAUSTICS.map((p) => readFileSync(p, 'utf8'));
  assert.equal(ca, cb);
  srcMatch(ca!, /float omw_caustic\(sampler2D nm, vec2 p, float t\)/);
  const src = a!;
  const opens = src.match(/\/\/ ---- OT3 realistic water/g)?.length ?? 0;
  const closes = src.match(/\/\/ ---- end OT3 realistic water ----/g)?.length ?? 0;
  assert.equal(opens, 6);
  assert.equal(closes, 6);
  srcMatch(src, /#if @webWaterRealism\n#include "lib\/water\/caustics.glsl"/);
  for (const u of ['vec4 waterLook', 'vec3 waterAbsorb', 'vec3 waterDeep', 'vec3 underwaterColour']) assert.ok(src.includes(`uniform ${u};`), u);
  // absorption in the existing refraction step, down to the floor and back
  srcMatch(src, /vec3 transmit = exp\(-waterAbsorb \* \(waterDepthDistorted \+ omwFloorDepth\)\);\s*refraction = refraction \* transmit \+ waterColor \* \(1\.0 - transmit\);/);
  // caustics at the floor point, projected along the sun, only from above
  srcMatch(src, /floorXY -= sunWorldDir\.xy \/ max\(sunWorldDir\.z, 0\.2\) \* omwFloorDepth;/);
  srcMatch(src, /cameraPos\.z >= 0\.0 && waterLook\.x > 0\.0/);
  // Snell's ring from below shows the depths' colour
  srcMatch(src, /if \(cameraPos\.z < 0\.0\)\s*reflection = underwaterColour;/);
  // A4: sun scatter in the water's colour
  srcMatch(src, /scatterBase = min\(waterDeep \* 4\.0, vec3\(1\.0\)\);/);
  // foam from the depth already there (no new sample of the depth map)
  srcMatch(src, /#if @waterRefraction && @webWaterRealism[\s\S]*?float foamBand = 1\.0 - smoothstep\(0\.0, FOAM_DEPTH, omwFloorDepth\);/);
  // the old path is still there for define 0
  srcMatch(src, /refraction = mix\(refraction, waterColor, clamp\(factor, 0\.0, 1\.0\)\);/);
  // no new sampler: the caustics reuse the normal map
  assert.equal(src.match(/uniform sampler2D/g)?.length, 2);
});

test('OT3-1306/1335: the engine wiring -- define, uniforms, the fog colour and the per-frame driver', eng, () => {
  const water = readFileSync(join(MW, 'water.cpp'), 'utf8');
  srcMatch(water, /defineMap\["webWaterRealism"\] = WaterLook::shaderRealism\(Settings::water\(\)\.mWebCaustics,/);
  for (const u of ['waterLook', 'waterAbsorb', 'waterDeep', 'underwaterColour']) assert.ok(water.includes(`new osg::Uniform("${u}"`), u);
  const fog = readFileSync(join(MW, 'fogmanager.cpp'), 'utf8');
  srcMatch(fog, /base\.x\(\) \* mUnderwaterLight \* mUnderwaterTint\.x\(\)/);
  const rm = readFileSync(join(MW, 'renderingmanager.cpp'), 'utf8');
  const i = rm.indexOf('updateWaterLook(paused ? 0.f : dt, mCamera->getPosition());');
  assert.ok(i > 0 && i < rm.indexOf('osg::Vec4f fogColor = mFog->getFogColor(isUnderwater);'), 'the look is set before the frame reads the fog colour');
  srcMatch(rm, /if \(colour >= 1\)\s*mFog->setUnderwaterLook\(WaterLook::underwaterLightScale/);
  srcMatch(rm, /now\.k\[i\] = mWaterK\[i\];[\s\S]*look\.mAbsorb = osg::Vec3f\(now\.k\[0\], now\.k\[1\], now\.k\[2\]\) \/ WaterLook::sUnitsPerMetre;/);
  const cfg = readFileSync(join(ROOT, 'openmw', 'files', 'settings-default.cfg'), 'utf8');
  srcMatch(cfg, /web caustics = false\n[\s\S]*web water colour = 0\n[\s\S]*web shore foam = false\n/, 'desktop defaults: off');
  const cat = readFileSync(join(ROOT, 'openmw', 'components', 'settings', 'categories', 'water.hpp'), 'utf8');
  srcMatch(cat, /"web water colour", makeClampSanitizerInt\(0, 2\)/);
});

test('OT3-1306/1315/1147: the page -- TIER defaults as waterlook.hpp says, ?caustics ?uwcolor ?foam override', page, () => {
  const html = readFileSync(indexPath, 'utf8');
  const tier = (t: string) => new RegExp(`${t}:\\s*\\{[^}]*caustics: (true|false), waterColour: (\\d), foam: (true|false)\\b`).exec(html)!.slice(1).join(' ');
  assert.equal(tier('low'), 'false 1 false');
  assert.equal(tier('mid'), 'true 2 true');
  assert.equal(tier('high'), 'true 2 true');
  srcMatch(html, /'web caustics = ' \+ \(\/\[\?&\]caustics=\(\[01\]\)/);
  srcMatch(html, /'web water colour = ' \+ \(\/\[\?&\]uwcolor=\(\[01\]\)\(\?:&\|\$\)\/\.test\(__fxQ\) \? \(RegExp\.\$1 === '1' \? '2' : '0'\) : __outdoor\('shore'\) \? '2' : String\(REALWATER_TIER_DEFAULTS \? TIER\.waterColour : Math\.min\(TIER\.waterColour, 1\)\)\)/);
  // Maintainer 2026-12-09: the TIER table is on (mid and high real water, low only the free colour).
  srcMatch(html, /var REALWATER_TIER_DEFAULTS = true;/);
  srcMatch(html, /'web shore foam = ' \+ \(\/\[\?&\]foam=\(\[01\]\)/);
});

test('OT3-1306: WebGPU -- every water program carries webWaterRealism, and the realistic pair exists', perm, async () => {
  const m = await import(permPath);
  const all = m.permutations().filter((p: [string, Record<string, string>, string]) => p[0] === 'water.frag');
  const water = all.filter((p: [string, Record<string, string>]) => p[1].rainRippleDetail === '2');
  assert.equal(all.length - water.length, 16, 'plain and realistic with two grids of drop rings: low (OT3-2503), and medium and high (OT3-3601)');
  // OT3-1692: each of the 8 also exists with the single-tap (sky-only) reflection, reflectionBlurEnabled 0.
  assert.equal(water.length, 16, 'plain and realistic, mid/high at 1024 and low at 512 (OT3-1174, OT3-2489), each blurred and sky-only (OT3-1692)');
  assert.equal(water.filter((p: [string, Record<string, string>]) => p[1].reflectionBlurEnabled === '0').length, 8);
  for (const p of water) assert.ok(p[1].webWaterRealism === '0' || p[1].webWaterRealism === '1', p[2]);
  assert.deepEqual(water.map((p: [string, Record<string, string>]) => `${p[1].waterRefraction}${p[1].webWaterRealism}`).sort(), ['00', '01', '10', '11'].flatMap((x) => [x, x, x, x]));
});
