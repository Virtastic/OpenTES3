// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3578: the box round the part of a piece of land that lies under the water gets a margin of one grid step on all
// four sides. It had none to the north (xMax was widened twice, yMax never), so that a strip of water there counted as
// out of view. The body of TerrainDrawable::setupWaterBoundingBox is cut out and run on the host with small stand-ins.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';

const FILE = join(import.meta.dirname, '..', '..', 'openmw', 'components', 'terrain', 'terraindrawable.cpp');
const opts = existsSync(FILE) ? {} : { skip: 'openmw/ is not part of the server image' };

test('the box round the water of a piece of land is widened on all four sides, and stays inside the land', opts, (t) => {
  const body = /void TerrainDrawable::setupWaterBoundingBox\(float waterheight, float margin\)\n( {4}\{[\s\S]*?\n {4}\})/.exec(readFileSync(FILE, 'utf8'))?.[1];
  assert.ok(body, 'the function is where it was');
  const cxx = process.env['CXX'] || 'c++';
  if (spawnSync(cxx, ['--version']).status !== 0) return t.skip('no host C++ compiler');
  const dir = tmpDir('waterbox-'), file = join(dir, 't.cpp'), exe = join(dir, 't');
  writeFileSync(file, `#include <algorithm>
#include <cstdio>
#include <vector>
namespace osg {
struct Vec3f { float v[3]; float z() const { return v[2]; } };
using Vec3Array = std::vector<Vec3f>;
struct BoundingBox {
  float lo[3] = { 1e30f, 1e30f, 1e30f }, hi[3] = { -1e30f, -1e30f, -1e30f };
  void expandBy(const Vec3f& p) { for (int i = 0; i < 3; ++i) { lo[i] = std::min(lo[i], p.v[i]); hi[i] = std::max(hi[i], p.v[i]); } }
  bool valid() const { return hi[0] >= lo[0]; }
  float& xMin() { return lo[0]; } float& yMin() { return lo[1]; } float& xMax() { return hi[0]; } float& yMax() { return hi[1]; }
  float xMin() const { return lo[0]; } float yMin() const { return lo[1]; } float xMax() const { return hi[0]; } float yMax() const { return hi[1]; }
};
}
struct Land {
  osg::Vec3Array points; osg::BoundingBox mWaterBoundingBox;
  osg::Vec3Array* getVertexArray() { return &points; }
  osg::BoundingBox getBoundingBox() const { osg::BoundingBox b; for (auto& p : points) b.expandBy(p); return b; }
  void setupWaterBoundingBox(float waterheight, float margin)
${body}
};
static void run(int fromX, int toX, int fromY, int toY) {
  Land l; // nine by nine points, 128 apart; under water where the four numbers say
  for (int x = 0; x < 9; ++x) for (int y = 0; y < 9; ++y)
    l.points.push_back({ { x * 128.f, y * 128.f, x >= fromX && x <= toX && y >= fromY && y <= toY ? -50.f : 50.f } });
  l.setupWaterBoundingBox(-1.f, 128.f);
  auto& b = l.mWaterBoundingBox;
  if (!b.valid()) std::printf("none\\n"); else std::printf("%g %g %g %g\\n", b.xMin(), b.yMin(), b.xMax(), b.yMax());
}
int main() { run(3, 4, 3, 5); run(0, 8, 0, 8); run(9, 9, 9, 9); }
`);
  const cc = spawnSync(cxx, ['-std=c++17', '-o', exe, file], { encoding: 'utf8' });
  assert.equal(cc.status, 0, cc.stderr);
  assert.deepEqual(spawnSync(exe, [], { encoding: 'utf8' }).stdout.trim().split('\n'), ['256 256 640 768', '0 0 1024 1024', 'none']);
});
