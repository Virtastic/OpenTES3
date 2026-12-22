// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1271 (SP5): additive particle systems that write no depth skip the per-frame back-to-front
// sort (addition commutes, so the picture is identical); alpha-blended ones keep it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const hdr = join(root, 'openmw', 'components', 'nifosg', 'particlesort.hpp');
const loader = join(root, 'openmw', 'components', 'nifosg', 'nifloader.cpp');
const hasEngine = existsSync(loader);
const hasGxx = spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0;
const engine = hasEngine ? {} : { skip: 'openmw/ is not part of the server image' };
const host = hasEngine && hasGxx ? {} : { skip: hasEngine ? 'no host g++' : 'openmw/ is not part of the server image' };

const CPP = `
#include <components/nifosg/particlesort.hpp>
#include <cstdio>
using namespace NifOsg; using namespace NifOsg::ParticleSortGL;
static int bad = 0;
static void expect(const char* n, bool got, bool want) { if (got != want) { std::printf("FAIL %s\\n", n); ++bad; } }
int main() {
  // additive: SRC_ALPHA,ONE (473 retail systems), ONE,ONE; the loader turns DST_ALPHA dest into ONE
  expect("src_alpha,one", isOrderIndependentBlend(SRC_ALPHA, ONE, false), true);
  expect("one,one", isOrderIndependentBlend(ONE, ONE, false), true);
  // alpha blended keeps the sort
  expect("src_alpha,1-src_alpha", isOrderIndependentBlend(SRC_ALPHA, ONE_MINUS_SRC_ALPHA, false), false);
  expect("one,1-src_alpha", isOrderIndependentBlend(ONE, ONE_MINUS_SRC_ALPHA, false), false);
  expect("dst_color,zero", isOrderIndependentBlend(DST_COLOR, ZERO, false), false);
  // a source factor reading the destination is order dependent even with dst ONE
  expect("dst_color,one", isOrderIndependentBlend(DST_COLOR, ONE, false), false);
  expect("dst_alpha,one", isOrderIndependentBlend(DST_ALPHA, ONE, false), false);
  expect("saturate,one", isOrderIndependentBlend(SRC_ALPHA_SATURATE, ONE, false), false);
  // depth writes make the order visible
  expect("additive+depthwrite", isOrderIndependentBlend(SRC_ALPHA, ONE, true), false);
  std::printf("%d failure(s)\\n", bad);
  return bad ? 1 : 0;
}
`;

test('OT3-1271: bin selection: additive without depth write skips the sort, alpha-blended and depth-writing keep it', host, () => {
  assert.ok(existsSync(hdr), 'components/nifosg/particlesort.hpp exists');
  const dir = mkdtempSync(join(tmpdir(), 'particlesort-'));
  try {
    const src = join(dir, 't.cpp');
    const exe = join(dir, 't');
    writeFileSync(src, CPP);
    execFileSync('g++', ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', join(root, 'openmw'), src, '-o', exe], { stdio: ['ignore', 'pipe', 'pipe'] });
    const run = spawnSync(exe, [], { encoding: 'utf8' });
    assert.equal(run.status, 0, String(run.stdout));
    srcMatch(String(run.stdout), /0 failure\(s\)/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('OT3-1271: the loader keeps SORT_BACK_TO_FRONT by default and drops it only through isOrderIndependentBlend', engine, () => {
  const src = readFileSync(loader, 'utf8');
  srcMatch(src, /partsys->setSortMode\(osgParticle::ParticleSystem::SORT_BACK_TO_FRONT\)/);
  srcMatch(src, /isOrderIndependentBlend\(blend->getSource\(\), blend->getDestination\(\), depthWrite\)\)\s*partsys->setSortMode\(osgParticle::ParticleSystem::NO_SORT\)/);
  const at = src.indexOf('isOrderIndependentBlend(blend');
  const applyAt = src.indexOf('applyDrawableProperties(parentNode, drawableProps, composite, true, animflags)');
  assert.ok(applyAt > 0 && at > applyAt, 'decided after the blend and depth state were applied');
});
