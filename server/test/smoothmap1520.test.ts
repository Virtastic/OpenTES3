// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1520, ?smoothmap=1: the world map had one flat square of two by two pixels for each of the nine by nine heights of
// a cell, and its coast went in steps. Checks, compiled and run on the host (mwrender/smoothmap.hpp): a slope comes out as
// a slope, over the borders of the cells too; the coast lies where the slope crosses it and its texel is land by its share;
// flat land at the sea's level stays land; a cell without a record is deep sea. On the retail land: the coast agrees better
// with the true ground (VHGT), which is what the pictures of the explored cells show. That the page writes the setting is in
// outdoorlooks.test.ts. How it looks is for the eye: s2003 with S2003_QUERY.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { landOf } from './landof';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..'), MW = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender');
const ESM = join(process.env['OMW_MWDATA'] ?? join(ROOT, 'play', 'mwdata'), 'Morrowind.esm');
const opts = existsSync(MW) ? {} : { skip: 'openmw/ is not part of the server image' };
const cxx = process.env['CXX'] || 'c++', compiler = existsSync(MW) && spawnSync(cxx, ['--version']).status === 0;

function run(main: string, ...args: string[]): string[] {
  const dir = tmpDir('smoothmap-'), file = join(dir, 't.cpp'), exe = join(dir, 't');
  writeFileSync(file, `#include "${join(MW, 'smoothmap.hpp')}"
#include <cmath>
#include <cstdio>
#include <vector>
using namespace MWRender::SmoothMap;
int main(int argc, char** argv) {
${main}
}`);
  const cc = spawnSync(cxx, ['-std=c++17', '-O1', '-Wall', '-o', exe, file], { encoding: 'utf8' });
  assert.equal(cc.status, 0, cc.stderr);
  return spawnSync(exe, args, { encoding: 'utf8' }).stdout.trim().split('\n');
}

test('slopes, borders, the coast, flat ground at the level of the sea, no record', compiler ? {} : { skip: 'needs openmw/ and a host C++ compiler' }, () => {
  const out = run(`
  (void)argc; (void)argv;
  // land that rises to the east by one step (128 units) for every seventh of a cell's 64 points; the cell x cells east of the start
  auto slope = [](int cells) { return Cell([=](bool east, bool, int x, int) { return static_cast<int>(std::lround(((cells + east) * 64 + x * 7) / 8.0)); }); };
  float worst = 0, last = -1, back = 0;
  for (int c = 0; c < 3; ++c) { const Cell cell = slope(c); for (int x = 0; x < 18; ++x) {
    const float place = texel(cell, x, 5, 18).mLandPalette, want = 128 + (c * 64 + (x + 0.5f) * 64 / 18) / 8;
    worst = std::max(worst, std::fabs(place - want)); back = std::max(back, last - place); last = place; } }
  std::printf("slope %d %d\\n", worst < 0.6f, back <= 0.f); // the samples are whole steps
  // deep water on the west side, land on the east side of the sample at 28: height -160 there, 128 at 35; -8 is at 31.69
  const Cell coast([](bool east, bool, int x, int) { return east || x > 4 ? 1 : -10; });
  float land = 0; int soft = 0;
  for (int x = 0; x < 18; ++x) { const Texel t = texel(coast, x, 9, 18); land += t.mLand; soft += t.mLand > 0.f && t.mLand < 1.f;
    if ((t.mLand > 0.f && t.mLandPalette < 128.f) || (t.mLand < 1.f && t.mSeaPalette > 127.f)) std::printf("a wrong colour at %d\\n", x); }
  std::printf("coast %.1f %d\\n", land * 64 / 18, soft);
  auto flat = [](int s) { return texel(Cell([=](bool, bool, int, int) { return s; }), 3, 17, 18); };
  std::printf("flat %g %g %g %g\\n", flat(0).mLand, flat(0).mLandPalette, flat(-1).mLand, flat(-1).mSeaPalette);
  std::printf("ends %g %g\\n", flat(127).mLandPalette, flat(sNoLand).mSeaPalette);
  // the last strip of a cell belongs to the next one's first row, to the north and to the east, and at the corner
  const Cell corner([](bool east, bool north, int, int) { return east && north ? 100 : -100; });
  std::printf("corner %g %g %g\\n", texel(corner, 17, 17, 18).mLand + texel(corner, 17, 17, 18).mSeaPalette, texel(corner, 15, 15, 18).mSeaPalette, texel(corner, 17, 3, 18).mSeaPalette);
  std::printf("one %g\\n", texel(corner, 0, 0, 1).mSeaPalette); // the smallest cell the setting allows
  std::printf("even %d %d %d\\n", Cell([](bool, bool, int, int) { return -128; }).isFlat(), corner.isFlat(), coast.isFlat());
  `);
  const of = Object.fromEntries(out.map((l) => { const [k, ...v] = l.split(' '); return [k!, v.map(Number)]; }));
  assert.deepEqual(of['slope'], [1, 1]);
  assert.ok(Math.abs(of['coast']![0]! - (64 - 31.69)) < 0.4, `the coast lies at its height: ${of['coast']}`);
  assert.equal(of['coast']![1], 1, 'and is one texel wide');
  assert.deepEqual(of['flat'], [1, 128, 0, 127]);
  assert.deepEqual(of['ends'], [255, 0]);
  assert.ok(of['corner']![0]! > 28.5 && of['corner']![1] === 28 && of['corner']![2] === 28, `the corner alone rises: ${of['corner']}`);
  assert.deepEqual(of['even'], [1, 0, 0], 'one height everywhere, the next cells counted');
  assert.equal(out.length, 7, out.join('\n'));
});

/** The nine by nine samples of every cell (WNAM). */
function samplesOf(esm: string): Map<string, Int8Array> {
  const b = readFileSync(esm), out = new Map<string, Int8Array>();
  for (let o = 0; o < b.length; o += 16 + b.readUInt32LE(o + 4)) {
    if (b.toString('latin1', o, o + 4) !== 'LAND') continue;
    let key = '';
    for (let p = o + 16; p < o + 16 + b.readUInt32LE(o + 4); p += 8 + b.readUInt32LE(p + 4)) {
      const sub = b.toString('latin1', p, p + 4);
      if (sub === 'INTV') key = `${b.readInt32LE(p + 8)},${b.readInt32LE(p + 12)}`;
      else if (sub === 'WNAM') out.set(key, new Int8Array(b.subarray(p + 8, p + 89)));
    }
  }
  return out;
}

test('on the retail land the coast is nearer to the true one than the squares were', !compiler || !existsSync(ESM) ? { skip: 'needs openmw/, a host C++ compiler and the retail data' } : {}, () => {
  const samples = samplesOf(ESM), { heightAt } = landOf(ESM), size = 18, rows: number[] = [];
  let cells = 0;
  for (const [key, own] of samples) {
    if (!own.some((v) => v >= 0) || !own.some((v) => v < 0)) continue; // a cell with a coast
    const [x, y] = key.split(',').map(Number) as [number, number], at = (dx: number, dy: number) => samples.get(`${x + dx},${y + dy}`);
    const next = [own, at(1, 0), at(0, 1), at(1, 1)];
    for (const s of next) rows.push(...(s ?? new Int8Array(81).fill(-128)));
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) rows.push(heightAt((x + (i + 0.5) / size) * 8192, (y + (j + 0.5) / size) * 8192) >= 0 ? 1 : 0);
    cells++;
  }
  assert.ok(cells > 100, `${cells} cells with a coast`);
  const file = join(tmpDir('smoothmap-land-'), 'land');
  writeFileSync(file, Int8Array.from(rows));
  const [squares, smooth] = run(`
  (void)argc; std::FILE* f = std::fopen(argv[1], "rb"); std::vector<signed char> b(4 * 81 + 324);
  long squares = 0, smooth = 0;
  while (std::fread(b.data(), 1, b.size(), f) == b.size()) {
    const Cell cell([&](bool east, bool north, int x, int y) { return static_cast<int>(b[(east + 2 * north) * 81 + y * 9 + x]); });
    for (int y = 0; y < 18; ++y) for (int x = 0; x < 18; ++x) {
      const bool truth = b[4 * 81 + y * 18 + x] != 0;
      squares += (b[(y * 9 / 18) * 9 + x * 9 / 18] >= 0) != truth;
      smooth += (texel(cell, x, y, 18).mLand >= 0.5f) != truth;
    }
  }
  std::printf("%ld %ld\\n", squares, smooth);`, file)[0]!.split(' ').map(Number) as [number, number];
  assert.ok(smooth < 0.75 * squares, `wrong pixels at the coasts: ${squares} as squares, ${smooth} smooth, of ${cells * size * size}`);
});

test('the engine draws the map that way behind the setting, and the mask of the explored cells with it', opts, () => {
  const cpp = readFileSync(join(MW, 'globalmap.cpp'), 'utf8');
  srcMatch(cpp, /if \(mSmooth\)\s*\{\s*drawSmooth\(\*image, \*alphaImage, x, y\);\s*continue;/);
  srcMatch(cpp, /lands\[north\]\[east\] = mLandStore\.search\(x \+ east, y \+ north\);/);
  srcMatch(cpp, /alphaImage\.setColor\(osg::Vec4\(0\.f, 0\.f, 0\.f, texel\.mLand\), texelX, texelY\);/);
  srcMatch(cpp, /colorLut,\s*Settings::map\(\)\.mWebSmoothWorldMap\);/);
  srcMatch(cpp, /lutIndex < 128 \? 0\.0f : 1\.0f/, 'without the setting: as before');
  srcMatch(readFileSync(join(ROOT, 'openmw', 'files', 'settings-default.cfg'), 'utf8'), /\nweb smooth world map = false\n/);
});
