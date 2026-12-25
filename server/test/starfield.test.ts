// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2068: the star field over the vanilla night sky. sky.frag's own omwStarField is compiled on the
// host (glslhost.ts) and counted: how many stars, how steady they are as the view turns, no seams.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { glslCut, hasGpp, runGlsl } from './glslhost';

const ROOT = join(import.meta.dirname, '..', '..');
const SHADERS = [join(ROOT, 'openmw/files/shaders/compatibility'), join(ROOT, 'fsroot/resources/shaders/compatibility')];
const MW = join(ROOT, 'openmw/apps/openmw/mwrender');
const opts = existsSync(MW) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = existsSync(MW) && hasGpp ? {} : { skip: 'no openmw/ or no g++' };
const field = (): string => glslCut(readFileSync(join(SHADERS[0]!, 'sky.frag'), 'utf8'), 'const float STAR_GRID', 'omwStarField');

test('about 1700 stars above the horizon, most faint, a few bright', host, () => {
  // Walk every cell of the cube by its centre key: the stars themselves, not a picture of them.
  const out = runGlsl(field(), `
  int n = 0, bright = 0; float top = 0; const float px = 0.00097f;
  for (int f = 0; f < 6; ++f) for (int i = -64; i < 64; ++i) for (int j = -64; j < 64; ++j) {
    vec3 best; // the brightest point of the cell
    float b = 0;
    for (int a = 0; a < 12; ++a) for (int c = 0; c < 12; ++c) {
      vec2 at((i + (a + .5f) / 12) / 64, (j + (c + .5f) / 12) / 64); float up = f % 2 ? 1.f : -1.f;
      vec3 d = normalize(f < 2 ? vec3(at, up) : f < 4 ? vec3(up, at) : vec3(at.x, up, at.y));
      if (d.z < 0) continue;
      vec3 s = omwStarField(d, px); b = max(b, s.z);
    }
    if (b > 0.09f) ++n; if (b > 0.5f) ++bright; top = max(top, b);
  }
  std::printf("%d %d %.2f\\n", n, bright, top);`);
  const [n, bright, top] = out[0]!.split(' ').map(Number);
  assert.ok(n! > 900 && n! < 2100, `${n} stars seen (some fall between the 12 x 12 samples)`);
  assert.ok(bright! > 20 && bright! < n! / 5, `${bright} bright ones`);
  assert.ok(top! <= 1.1, `brightest ${top}`);
});

test('a star keeps its light as the view turns by fractions of a pixel (no blinking)', host, () => {
  // One bright star, drawn on a pixel grid shifted in tenths of a pixel: the light summed over the pixels.
  const out = runGlsl(field(), `
  for (float px : { 0.00065f, 0.00097f, 0.00145f, 0.0022f }) {
    vec3 c; float b = 0;
    for (int i = 0; i < 4000000 && b < 0.7f; ++i) { float z = fract(i * 0.7548777f), a = i * 2.3999632f, r = std::sqrt(1 - z * z); vec3 d(r * std::cos(a), r * std::sin(a), z); float s = omwStarField(d, 0.00097f).z; if (s > b) { b = s; c = d; } }
    vec3 u = normalize(vec3(-c.y, c.x, 0)), v(c.y * u.z - c.z * u.y, c.z * u.x - c.x * u.z, c.x * u.y - c.y * u.x);
    float lo = 1e9, hi = 0, peakLo = 9;
    for (int sx = 0; sx < 10; ++sx) for (int sy = 0; sy < 10; ++sy) {
      float sum = 0, peak = 0;
      for (int x = -4; x <= 4; ++x) for (int y = -4; y <= 4; ++y) { float s = omwStarField(normalize(c + u * ((x + sx * .1f) * px) + v * ((y + sy * .1f) * px)), px).z - 0.03f; if (s > 0) { sum += s; peak = max(peak, s); } }
      lo = min(lo, sum); hi = max(hi, sum); peakLo = min(peakLo, peak);
    }
    std::printf("%.3f %.3f\\n", lo / hi, peakLo);
  }`);
  for (const l of out) {
    const [keep, peak] = l.split(' ').map(Number);
    // Which star the search above finds hangs on the processor's sin and cos in the last digit: 0.739 on GitHub's runner.
    assert.ok(keep! > 0.7, `light kept ${keep}`);
    assert.ok(peak! > 0.1, `never vanishes between pixels (${peak})`);
  }
});

test('no star is cut at a cell or cube face edge, and the Milky Way is faint and smooth', host, () => {
  const out = runGlsl(field(), `
  float cut = 0, way = 0, jump = 0; const float px = 0.00097f;
  for (int i = 0; i < 400000; ++i) { float z = fract(i * 0.7548777f), a = i * 2.3999632f, r = std::sqrt(1 - z * z); vec3 d(r * std::cos(a), r * std::sin(a), z);
    vec3 e = normalize(d + vec3(0.00001f, -0.00001f, 0.00001f)); float x = omwStarField(d, px).z, y = omwStarField(e, px).z; jump = max(jump, abs(x - y)); }
  for (int i = 0; i < 2000; ++i) { float a = i * 0.0031416f; vec3 d = normalize(vec3(std::cos(a), std::sin(a), 0.4f)); float off = dot(d, vec3(0.349f, 0.549f, 0.759f)); if (abs(off) < 0.05f) way = max(way, min(omwStarField(d, px).z, 0.05f)); }
  std::printf("%.3f %.3f\\n", jump, way);`);
  const [jump, way] = out[0]!.split(' ').map(Number);
  assert.ok(jump! < 0.06, `largest step over 1/50 of a pixel: ${jump}`);
  assert.ok(way! > 0.02 && way! <= 0.05, `Milky Way ${way}`);
});

test('the stars have a dome of their own: the retail night dome is patched over itself', opts, () => {
  const [a, b] = SHADERS.map((d) => readFileSync(join(d, 'sky.frag'), 'utf8').replace(/^(\/\/ (?:Modified by|See WASM).*\n)+/, ''));
  assert.equal(a, b, 'the two shader trees match');
  srcMatch(a!, /if \(starLayer > 0\.5\)\s*\{\s*vec3 dir = normalize\(passSkyDir\);\s*color = vec4\(omwStarField\(dir, max\(length\(dFdx\(dir\)\), length\(dFdy\(dir\)\)\)\), passColor\.a \* opacity\);/);
  const sky = readFileSync(join(MW, 'sky.cpp'), 'utf8'), util = readFileSync(join(MW, 'skyutil.cpp'), 'utf8');
  srcMatch(sky, /if \(Settings::shaders\(\)\.mWebStarField\)/);
  srcMatch(sky, /mStarFieldUpdater->setFade\(mStarsOpacity\);/, 'fades with the vanilla stars');
  srcMatch(util, /addUniform\(new osg::Uniform\("starLayer", 1\.f\)\)/);
  assert.match(sky + util, /starLayer/);
  srcMatch(sky, /addUniform\(new osg::Uniform\("starLayer", 0\.f\)\)/, '0 for every other sky draw');
});
