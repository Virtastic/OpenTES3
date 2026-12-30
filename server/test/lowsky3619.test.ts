// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3619, [Shaders] web low sky (?lowsky=1, off): in weathers that hide the sun the light sinks with the hour, as in the original. Open ground in the eight such
// weathers of the game's own settings, every quarter of an hour, against the original's formula (a sun of the weather's colour behind any cloud,
// at the height Morrowind had it), with the functions the engine uses (mwworld/nightlight.hpp).
// It judges open ground and walls, which are lit point by point; flying ash, rain, snow and grass are lit by their corners and are for the pictures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch, srcNoMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const root = join(import.meta.dirname, '..', '..');
const read = (...p: string[]): string => readFileSync(join(root, ...p), 'utf8');
const wx = join(root, 'openmw', 'apps', 'openmw', 'mwworld', 'weather.cpp'), cfgFile = join(root, 'fsroot', 'openmw.cfg');
const skip = existsSync(wx) && existsSync(cfgFile) ? {} : { skip: 'openmw/ and fsroot/ are not part of the server image' };
const hasGxx = spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0;

const BESIDE = 75, UP = 100, LEVEL = 400; // weather.cpp: sunDir(-400 * orbit, 75, -100)
const SUNRISE = 6, NIGHT = 20;
const orbitAt = (h: number): number => (h >= SUNRISE && h < NIGHT ? 1 - (2 * (h - SUNRISE)) / 14 : (2 * ((h - NIGHT + 24) % 24)) / 10 - 1);
const sine = (x: number, z: number): number => z / Math.hypot(x, BESIDE, z);
const originalUp = (h: number): number => sine(LEVEL * orbitAt(h), UP);
const oursUp = (h: number): number => { const x = LEVEL * Math.abs(orbitAt(h)); return sine(x, LEVEL - x); }; // RenderingManager::setSunDirection, match sunlight to sun

/** weather -> its share of direct light, and the luminance of its two lights at an hour (TimeOfDayInterpolator without web ease time of day). */
function weathers(): Map<string, { glare: number; ambient: (h: number) => number; sun: (h: number) => number }> {
  const cfg = read('fsroot', 'openmw.cfg'), num = (k: string): number => { const m = new RegExp(`^fallback=Weather_${k},([\\d.]+)\\s*$`, 'm').exec(cfg); assert.ok(m, k); return +m[1]!; };
  const lum = (k: string): number => { const m = new RegExp(`^fallback=Weather_${k}_Color,(\\d+),(\\d+),(\\d+)`, 'm').exec(cfg); assert.ok(m, k); return (0.2126 * +m[1]! + 0.7152 * +m[2]! + 0.0722 * +m[3]!) / 255; };
  assert.deepEqual([num('Sunrise_Time'), num('Sunrise_Duration'), num('Sunset_Time') + num('Sunset_Duration')], [SUNRISE, 2, NIGHT]);
  const light = (w: string, of: string) => {
    const [rise, day, set, night] = ['Sunrise', 'Day', 'Sunset', 'Night'].map((t) => lum(`${w}_${of}_${t}`)) as [number, number, number, number];
    const from = SUNRISE - num(`${of}_Pre-Sunrise_Time`), to = 8 + num(`${of}_Post-Sunrise_Time`), off = 18 - num(`${of}_Pre-Sunset_Time`), end = NIGHT + num(`${of}_Post-Sunset_Time`);
    const three = (a: number, b: number, c: number, f: number): number => (f < 0.5 ? a + (b - a) * f * 2 : b + (c - b) * (f * 2 - 1));
    return (h: number): number => (h < from || h > end ? night : h <= to ? three(night, rise, day, (h - from) / (to - from)) : h < off ? day : three(day, set, night, (h - off) / (end - off)));
  };
  const names = [...cfg.matchAll(/^fallback=Weather_(\w+)_Glare_View,/gm)].map((m) => m[1]!);
  return new Map(names.map((w) => [w, { glare: num(`${w}_Glare_View`), ambient: light(w, 'Ambient'), sun: light(w, 'Sun') }]));
}

/** The engine's own numbers: rows of [orbit, up, directness] -> [skyOfHour, the light's factor, the shader's directness]; `night`: without a moon, with keepGround. */
function engine(rows: number[][], night = false): number[][] {
  const dir = tmpDir('omw-lowsky-');
  try {
    const src = join(dir, 'a.cpp'), exe = join(dir, 'a');
    writeFileSync(src, `#include <apps/openmw/mwworld/nightlight.hpp>
#include <cstdio>
using namespace MWWorld::NightLight;
int main() { float o, up, d; while (std::scanf("%f %f %f", &o, &up, &d) == 3) { const float sky = skyOfHour(o);
  const Sunk s = sinkSky(${night ? '0.f' : 'd'}, sky); std::printf("%.6f %.6f %.6f\\n", sky, s.mLight${night ? ' * keepGround(up, d, 1.f, 0.f, sky)' : ''}, s.mDirectness); } }
`);
    const cc = spawnSync('g++', ['-std=c++20', '-O1', '-I', join(root, 'openmw'), src, '-o', exe], { encoding: 'utf8' });
    assert.equal(cc.status, 0, cc.stderr.slice(0, 2000));
    const run = spawnSync(exe, [], { encoding: 'utf8', input: rows.map((r) => r.join(' ')).join('\n') });
    const out = run.stdout.trim().split('\n').map((l) => l.split(' ').map(Number));
    assert.equal(out.length, rows.length);
    return out;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const HOURS = Array.from({ length: 96 }, (_, i) => i / 4);
const GAMMA = (v: number): number => Math.min(1, v) ** (1 / 1.2); // the page's; the original has none
const FILL = 0.75;

test('open ground has the original\'s light in fog, rain, storms and snow at every hour; before, half as much again in the evening', hasGxx ? skip : { skip: 'no host g++' }, () => {
  const hidden = [...weathers()].filter(([, w]) => w.glare < 1);
  assert.deepEqual(hidden.map(([n]) => n).sort(), ['Ashstorm', 'Blight', 'Blizzard', 'Foggy', 'Overcast', 'Rain', 'Snow', 'Thunderstorm']);
  let least = 9;
  for (const [name, w] of hidden) {
    const rows = engine(HOURS.map((h) => [orbitAt(h), oursUp(h), w.glare]));
    HOURS.forEach((h, i) => {
      const a = w.ambient(h), s = w.sun(h), up = originalUp(h), ours = oursUp(h), g = w.glare, at = `${name} ${h}`;
      const [sky, light, d] = rows[i] as [number, number, number];
      assert.ok(Math.abs(sky - Math.min(FILL, up)) < 1e-4, at);
      const original = a + s * up, before = a + s * (g * ours + (1 - g) * FILL), after = a + s * light * (d * ours + (1 - d) * FILL);
      const ratio = after / original;
      if (g === 0) assert.ok(ratio > 0.955 && ratio < 1.001, `${at}: ${ratio}`); // under 1 only round 13:00 and 1:00, where it is today's light
      else assert.ok(ratio > 0.88 && ratio < 1.1, `${at}: ${ratio}`); // fog: its quarter of a beam stands where the disc is, lower than the original's
      if (h === 19) assert.ok(before / original > 1.45 && before / original < 1.75, `${at} before: ${before / original}`);
      assert.ok(Math.abs(light * d - g) < 1e-4, `${at}: the beam stays`);
      if (up >= FILL) assert.equal(light, 1, `${at}: as it was`);
      // A wall has half the sky, and the original's low sun lit walls more than ground. On average over the way a wall may face it falls below
      // the original's light (to 0.75 of it in an ash storm at dusk), yet not on the screen, after the page's gamma: the light can sink this far and no further.
      const wall = a + (s * Math.sqrt(1 - up * up)) / Math.PI, wallAfter = a + s * light * ((d * Math.sqrt(1 - ours * ours)) / Math.PI + ((1 - d) * FILL) / 2);
      least = Math.min(least, GAMMA(0.3 * wallAfter) / (0.3 * wall), GAMMA(0.3 * after) / (0.3 * original));
    });
  }
  assert.ok(least > 1.05, `a surface of middle brightness is never darker on the screen than the original's: ${least}`);
});

test('a clear night without a moon (medium, high): as dim as the original at nightfall, never darker than under the unseen sun', hasGxx ? skip : { skip: 'no host g++' }, () => {
  const w = weathers().get('Clear')!, hours = HOURS.filter((h) => h >= NIGHT || h < SUNRISE);
  engine(hours.map((h) => [orbitAt(h), oursUp(h), w.glare]), true).forEach(([, light], i) => {
    const h = hours[i]!, a = w.ambient(h), s = w.sun(h), ground = a + s * light! * FILL;
    assert.ok(ground > a + s * Math.max(oursUp(h), Math.min(FILL, originalUp(h))) - 1e-4, `${h}`);
    if (h === 20 || h === 21) assert.ok(Math.abs(ground / (a + s * originalUp(h)) - 1) < 0.01, `${h}`);
  });
});

test('the engine: the hour\'s share first, only with the switch and the weather light; turned down last, and with the switch off not a number is touched', skip, () => {
  const s = readFileSync(wx, 'utf8'), at = (x: string): number => { const i = s.indexOf(x); assert.ok(i > 0, x); return i; };
  srcMatch(s, /mRendering\.setSkyShare\(Settings::shaders\(\)\.mWebLowSky && Settings::shaders\(\)\.mWeatherLight\n\s*\? NightLight::skyOfHour\(orbit\)\n\s*: NightLight::sSkyShare\);/);
  assert.ok(at('mRendering.setSkyShare(') < at('mRendering.setMoonLight(') && at('mRendering.setSunColour(mResult.mSunColor') < at('mRendering.setSunDirectness(directness);'));
  srcMatch(s, /const osg::Vec3f sunDir\(-400\.f \* orbit, 75\.f, -100\.f\);/, 'the original\'s sun, whose height skyOfHour repeats');
  const rm = read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp'), i = rm.indexOf('void RenderingManager::setSunDirectness('), body = rm.slice(i, rm.indexOf('\n    }', i));
  // The shadow gate and the highlight go by the weather's beam, which is as strong as before.
  srcMatch(body, /mShadowManager->setSunDirectness\(directness\);/);
  srcMatch(body, /setSpecular\([^;]*;\n\s*if \(mSkyShare >= MWWorld::NightLight::sSkyShare\)\n\s*return;/);
  const low = body.slice(body.indexOf('mSkyShare >='));
  srcMatch(low, /sinkSky\(beam, mSkyShare\)/);
  srcMatch(low, /mSunLight->setDiffuse\(dimmed\);\n\s*mPostProcessor->getStateUpdater\(\)->setSunColor\(dimmed\);\n\s*mSharedUniformStateUpdater->setSunDirectness\(sunk\.mDirectness\);\n\s*mPostProcessor->getSunShadow\(\)->setDirectness\(sunk\.mDirectness\);/);
  srcNoMatch(low, /setSpecular/);
  srcMatch(read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.hpp'), /float mSkyShare = 0\.75f;/);
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /\nweb low sky = false\n/);
  srcMatch(read('openmw', 'files', 'shaders', 'lib', 'light', 'skylight.glsl'), /#define SKYLIGHT_FILL 0\.75\n[^]*direct \* \(shadowing \* directness\) \+ sunColour \* \(SKYLIGHT_FILL \* hemisphere \* \(1\.0 - directness\)\)/);
});
