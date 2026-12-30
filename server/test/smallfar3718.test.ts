// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3718: small things of the far land do not pop up as one walks ([Terrain] object paging nearest use, ?smallfar=1, off): a far piece judges
// what is too small from the nearest place it is still seen from, not from where the player stood when it was built.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { bootPage } from './outdoorpage';
import { tmpDir } from './tmpdirs';

const REPO = join(import.meta.dirname, '..', '..'), MW = join(REPO, 'openmw', 'apps', 'openmw', 'mwrender');
const opts = existsSync(MW) && existsSync(join(REPO, 'play', 'index.html')) ? {} : { skip: 'the engine and the page are not part of the server image' };
const read = (...p: string[]): string => readFileSync(join(REPO, 'openmw', ...p), 'utf8');

test('the nearest use is where the quad tree takes finer pieces, or where the live cells begin; what comes there is 6 pixels high on high, 9 on medium', opts, (t) => {
  const quad = read('components', 'terrain', 'quadtreeworld.cpp');
  srcMatch(quad, /return Log2\(static_cast<unsigned int>\(node->getSize\(\) \/ minSize\)\);/);
  srcMatch(quad, /return Log2\(static_cast<unsigned int>\(dist \/ \(cellSize \* minSize \* factor\)\)\);/);
  srcMatch(read('apps', 'openmw', 'mwworld', 'scene.cpp'), /mCellLoadingThreshold\(1024\.f\)/);
  const dir = tmpDir('omw-smallfar-'), src = join(dir, 'f.cpp'), exe = join(dir, 'f');
  // the quad tree's own rule, asked step by step: the first distance at which it uses a piece of this size
  writeFileSync(src, `#include "${join(MW, 'pagingsize.hpp')}"
#include <cstdio>
unsigned lg(unsigned n){ unsigned r=0; while(n>1){ n>>=1; ++r; } return r; }
int main(){ using namespace MWRender; for(float lod : {1.f, 1.25f}) for(float s=0.125f; s<=4.f; s*=2.f) {
  float d=7168.f; while(!(lg(unsigned(s/0.125f)) <= lg(unsigned(d/(8192.f*0.125f*lod))))) d+=8.f;
  std::printf("%.0f %.0f\\n", d, nearestUse(s, 8192.f, lod)); }
  std::printf("%.0f %.0f %.0f\\n", judgedFromSqr(9.f, 0.f), judgedFromSqr(9.f, 2.f), judgedFromSqr(9.f, 5.f)); }\n`);
  const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++17', '-Wall', '-Wextra', '-Werror', '-o', exe, src], { encoding: 'utf8' });
  if (cc.error) return t.skip('no host C++ compiler');
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
  const rows = spawnSync(exe, [], { encoding: 'utf8' }).stdout.trim().split('\n').map((l) => l.split(' ').map(Number));
  assert.deepEqual(rows.pop(), [9, 4, 9], 'off: as before; on: never judged from farther away than it is seen from');
  assert.equal(rows.length, 12);
  for (const [tree, ours] of rows as [number, number][]) assert.ok(Math.abs(tree - ours) <= 8, `${ours} for the tree's ${tree}`);
  const minSize = (tier: string): number => Number(bootPage(`?stream&tier=${tier}`).cfg.get('Terrain/object paging min size'));
  const px = (tier: string): number => (2 * minSize(tier) * 540) / Math.tan(Math.PI / 6);
  assert.ok(px('high') < 6 && px('mid') < 9.5, `${px('high')} and ${px('mid')} pixels`);
});

test('the engine: both size tests ask it, and never for the live cells; the page: on for medium and high (the maintainer, 2026-12-27), off by request', opts, () => {
  const cpp = read('apps', 'openmw', 'mwrender', 'objectpaging.cpp');
  srcMatch(cpp, /const float nearest = !activeGrid && Settings::terrain\(\)\.mObjectPagingNearestUse\s*\? nearestUse\(size, static_cast<float>\(cellSize\), Settings::terrain\(\)\.mLodFactor\)\s*: 0\.f;/);
  assert.equal(cpp.split('judgedFromSqr((viewPoint - ref.mPosition).length2(), nearest)').length - 1, 2);
  assert.equal(cpp.split('(viewPoint - ref.mPosition).length2()').length - 1, 2, 'no third test that stayed as it was');
  assert.match(read('files', 'settings-default.cfg'), /^object paging nearest use = false$/m);
  for (const q of ['&tier=low', '&tier=high&smallfar=0']) assert.equal(bootPage(`?stream${q}`).cfg.get('Terrain/object paging nearest use'), undefined, q);
  for (const tier of ['low', 'mid', 'high']) assert.equal(bootPage(`?stream&tier=${tier}&smallfar=1`).cfg.get('Terrain/object paging nearest use'), 'true');
});
