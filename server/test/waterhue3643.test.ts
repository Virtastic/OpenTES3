// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3643 (?waterhue=1): in a red ash storm the shallows were a teal strip: the water swallows the red of the light, and red is nearly
// all such a light has. waterlook.hpp is compiled and run on the host with the light of the game's own weathers, the floor under water is
// worked out as water.frag does it (its two lines are held against the shader), and the wiring is checked as text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const MW = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender');
const CFG = join(ROOT, 'fsroot', 'openmw.cfg');
const here = { skip: existsSync(MW) && existsSync(CFG) ? false : 'openmw/ is not part of the server image' };
const host = { skip: here.skip || (spawnSync('g++', ['--version']).status === 0 ? false : 'no g++') };
type Rgb = [number, number, number];

/** Sun and ambient of every weather at sunrise, by day, at sunset and by night, as the game has them. */
function lights(): Record<string, Record<string, { sun: Rgb; ambient: Rgb }>> {
  const out: Record<string, Record<string, { sun: Rgb; ambient: Rgb }>> = {};
  for (const [, weather, part, hour, rgb] of readFileSync(CFG, 'utf8').matchAll(/^fallback=Weather_(\w+?)_(Ambient|Sun)_(Sunrise|Day|Sunset|Night)_Color,([\d,]+)/gm))
    ((out[weather!] ??= {})[hour!] ??= {} as never)[part === 'Sun' ? 'sun' : 'ambient'] = rgb!.split(',').map((v) => Number(v) / 255) as Rgb;
  return out;
}

/** Per light: how red it is, and the clear, swamp, northern and cold water before and in it: k (per metre), deep. */
function run(of: Rgb[]): { red: number; before: { k: Rgb; deep: Rgb }[]; after: { k: Rgb; deep: Rgb }[] }[] {
  const dir = tmpDir('omw-waterhue-'), src = join(dir, 'a.cpp'), exe = join(dir, 'a');
  writeFileSync(src, `#include "${join(MW, 'waterlook.hpp')}"
#include <cstdio>
using namespace MWRender::WaterLook;
static void say(const Mixed& m) { std::printf(" %.9g %.9g %.9g %.9g %.9g %.9g", m.k[0], m.k[1], m.k[2], m.deep[0], m.deep[1], m.deep[2]); }
int main() {
  const float lights[][3] = { ${of.map((c) => `{ ${c.map((v) => `${v.toFixed(7)}f`).join(', ')} }`).join(', ')} };
  for (const auto& l : lights) {
    const float red = redLight(l[0], l[1], l[2]);
    std::printf("%.9g", red);
    for (int id = Clear; id <= Cold; ++id) { Mixed m = waterAt(id, 0.f); say(m); inRedLight(m, red); say(m); }
    std::printf("\\n");
  }
}`);
  execFileSync('g++', ['-std=c++17', src, '-o', exe]);
  return execFileSync(exe, { encoding: 'utf8' }).trim().split('\n').map((line) => {
    const [red, ...n] = line.split(' ').map(Number) as [number, ...number[]];
    const sets = Array.from({ length: n.length / 6 }, (_, i) => ({ k: n.slice(6 * i, 6 * i + 3) as Rgb, deep: n.slice(6 * i + 3, 6 * i + 6) as Rgb }));
    return { red, before: sets.filter((_, i) => i % 2 === 0), after: sets.filter((_, i) => i % 2 === 1) };
  });
}
const both = (l: { sun: Rgb; ambient: Rgb }): Rgb => l.sun.map((v, i) => v + l.ambient[i]!) as Rgb;
const bright = (c: Rgb): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

test('OT3-3643: only an ash or blight storm and a clear or cloudy sunset count as red light; a sunrise a little, a night not at all', host, () => {
  const all = lights(), names = Object.keys(all);
  assert.equal(names.length, 10, names.join(' '));
  const dawn: Record<string, number> = { Clear: 0.36, Cloudy: 0.18, Snow: 0.14 };
  for (const [hour, red] of [['Day', ['Ashstorm', 'Blight']], ['Sunset', ['Ashstorm', 'Blight', 'Clear', 'Cloudy']], ['Sunrise', ['Ashstorm', 'Blight']], ['Night', []]] as [string, string[]][]) {
    const got = run(names.map((n) => both(all[n]![hour]!)));
    got.forEach((g, i) => {
      const what = `${names[i]} ${hour}`, some = hour === 'Sunrise' ? dawn[names[i]!] : undefined;
      if (red.includes(names[i]!)) assert.ok(g.red > 0.95 && g.red <= 1, `${what}: ${g.red}`);
      else if (some) assert.ok(Math.abs(g.red - some) < 0.01, `${what}: ${g.red}`); // part of the way: s2009 hue-dawn shows it
      else { assert.equal(g.red, 0, what); assert.deepEqual(g.after, g.before, `${what}: to the last digit as it was`); }
    });
  }
  assert.equal(run([[0, 0, 0]])[0]!.red, 0, 'no light at all');
});

test('OT3-3643: the floor under a red light stays red at every depth; before, it was teal from a metre on', host, () => {
  const frag = readFileSync(join(ROOT, 'openmw', 'files', 'shaders', 'compatibility', 'water.frag'), 'utf8');
  srcMatch(frag, /vec3 transmit = exp\(-waterAbsorb \* \(waterDepthDistorted \+ omwFloorDepth\)\);\s*refraction = refraction \* transmit \+ waterColor \* \(1\.0 - transmit\);/);
  srcMatch(frag, /float sunFade = length\(sun\.ambient\.xyz\);/);
  srcMatch(frag, /waterColor = waterDeep \* sunFade;/);
  const all = lights(), sand: Rgb = [0.33, 0.29, 0.23];
  // `metres` down, seen on a slant (2.5 times as far), under the light of a sun `height` up
  const seen = (w: { k: Rgb; deep: Rgb }, l: { sun: Rgb; ambient: Rgb }, height: number, metres: number): Rgb => sand.map((albedo, i) => {
    const through = Math.exp(-w.k[i]! * metres * 3.5);
    return albedo * (l.ambient[i]! + l.sun[i]! * height) * through + w.deep[i]! * Math.hypot(...l.ambient) * (1 - through);
  }) as Rgb;
  for (const [weather, hour, height] of [['Ashstorm', 'Day', 0.7], ['Blight', 'Day', 0.7], ['Clear', 'Sunset', 0.2]] as const) {
    const l = all[weather]![hour]!, got = run([both(l)])[0]!;
    for (const id of [0, 2, 3]) for (const metres of [0.3, 0.7, 1.4, 2, 3.5, 7]) {
      const before = seen(got.before[id]!, l, height, metres), after = seen(got.after[id]!, l, height, metres), what = `${weather} ${hour}, water ${id}, ${metres} m`;
      if (metres >= 1.4) assert.ok(before[1] > before[0] * 1.2, `${what}: the fault, ${before}`);
      assert.ok(after[0] > after[1] && after[1] > after[2] * 0.95, `${what}: ${after}`);
    }
    got.after.forEach((w, id) => {
      assert.ok(Math.abs(bright(w.k) / bright(got.before[id]!.k) - 1) < 1e-3, 'it lets as much light through as before');
      assert.ok(Math.abs(bright(w.deep) / bright(got.before[id]!.deep) - 1) < 1e-3, 'and the deep is as bright');
    });
  }
});

test('OT3-3643: the engine asks the light of the frame, for the view from above and not indoors', here, () => {
  const rm = readFileSync(join(MW, 'renderingmanager.cpp'), 'utf8');
  const fn = rm.slice(rm.indexOf('void RenderingManager::updateWaterLook('), rm.indexOf('void RenderingManager::updatePlayerPtr('));
  srcMatch(fn, /regionTint\(now, 2\)[\s\S]*if \(Settings::water\(\)\.mWebWaterHue && !interior\)\s*\{\s*const osg::Vec4f light = mSunLight->getDiffuse\(\) \+ mSunLight->getAmbient\(\);\s*WaterLook::inRedLight\(now, WaterLook::redLight\(light\.x\(\), light\.y\(\), light\.z\(\)\)\);\s*\}[\s\S]*look\.mAbsorb = osg::Vec3f\(now\.k\[0\], now\.k\[1\], now\.k\[2\]\)[\s\S]*look\.mDeep = osg::Vec3f\(now\.deep/, 'after the fog under water has taken the place\'s own colour');
  srcMatch(readFileSync(join(ROOT, 'openmw', 'files', 'settings-default.cfg'), 'utf8'), /^web water hue = false$/m);
});
