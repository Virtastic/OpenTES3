// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2070: grass takes the land's vertex colour under it. groundtint.hpp (the sampling and the packing)
// and groundcover.vert's unpacking are run on the host; the off case must be exactly white.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { hasGpp, runGlsl } from './glslhost';

const ROOT = join(import.meta.dirname, '..', '..');
const MW = join(ROOT, 'openmw/apps/openmw/mwrender');
const TREES = [join(ROOT, 'openmw/files/shaders/compatibility'), join(ROOT, 'fsroot/resources/shaders/compatibility')];
const opts = existsSync(MW) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = existsSync(MW) && hasGpp ? {} : { skip: 'no openmw/ or no g++' };

test('the land colour is read where the clump stands, blended between vertices, white without data', host, () => {
  const dir = mkdtempSync(join(tmpdir(), 'grasstint-'));
  writeFileSync(join(dir, 't.cpp'), `#include "${join(MW, 'groundtint.hpp')}"
#include <cstdio>
#include <vector>
using namespace MWRender::GroundTint;
int main() {
  std::vector<std::uint8_t> c(65 * 65 * 3); // red grows eastward, green northward, blue fixed: the LAND layout
  for (int y = 0; y < 65; ++y) for (int x = 0; x < 65; ++x) { c[(y * 65 + x) * 3] = x * 3; c[(y * 65 + x) * 3 + 1] = y * 3; c[(y * 65 + x) * 3 + 2] = 77; }
  auto show = [](float p) { const long v = long(p); std::printf("%ld,%ld,%ld ", v / 65536, v / 256 % 256, v % 256); };
  show(at(c, 65, 0, 0)); show(at(c, 65, 1, 0)); show(at(c, 65, 0, 1)); show(at(c, 65, 0.5f, 0.25f)); show(at(c, 65, 10.5f / 64, 20.5f / 64)); show(at({}, 65, 0.5f, 0.5f)); show(at(c, 129, 0.5f, 0.5f));
}`);
  execFileSync('g++', ['-std=c++20', join(dir, 't.cpp'), '-o', join(dir, 't')]);
  assert.equal(execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim(), '0,0,77 192,0,77 0,192,77 96,48,77 32,62,77 255,255,255 255,255,255');
});

test('groundcover.vert unpacks every byte exactly, and the untinted value is exactly 1', host, () => {
  const src = readFileSync(join(TREES[0]!, 'groundcover.vert'), 'utf8');
  const line = /passTint = (vec3\([^;]+\/ 255\.0);/.exec(src);
  assert.ok(line, 'the unpacking line');
  const out = runGlsl(`vec3 unpack(vec4 aRotation) { return ${line[1]}; }`, `
  int bad = 0; for (int r = 0; r < 256; r += 5) for (int g = 0; g < 256; g += 3) for (int b = 0; b < 256; ++b) { vec3 t = unpack(vec4(0, 0, 0, r * 65536.f + g * 256.f + b)); if (std::lround(t.x * 255) != r || std::lround(t.y * 255) != g || std::lround(t.z * 255) != b) ++bad; }
  vec3 w = unpack(vec4(0, 0, 0, 16777215.f)); std::printf("%d %d\\n", bad, w.x == 1 && w.y == 1 && w.z == 1);`);
  assert.equal(out[0], '0 1');
});

test('no new shader key, attribute or program: the colour rides in the rotation\'s spare number', opts, () => {
  for (const f of ['groundcover.vert', 'groundcover.frag']) {
    const [a, b] = TREES.map((d) => readFileSync(join(d, f), 'utf8').replace(/^(\/\/ (?:Modified by|See WASM).*\n)+/, ''));
    assert.equal(a, b, `${f}: the two shader trees match`);
  }
  srcMatch(readFileSync(join(TREES[0]!, 'groundcover.frag'), 'utf8'), /\*= lighting \* passTint;/);
  const gc = readFileSync(join(MW, 'groundcover.cpp'), 'utf8');
  srcMatch(gc, /osg::Vec4f\(mInstances\[i\]\.mPos\.asRotationVec3\(\), mInstances\[i\]\.mTint\)/);
  srcMatch(gc, /if \(mTintTerrain != nullptr\)\s*applyLandTint\(instances\);/);
  srcMatch(readFileSync(join(MW, 'groundcover.hpp'), 'utf8'), /float mTint = GroundTint::sWhite;/);
});
