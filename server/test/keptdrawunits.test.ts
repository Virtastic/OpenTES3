// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2234 (finding 714): the engine takes the units of the shadow maps, the opaque depth and the sky from
// the top of what the driver reports (ShaderManager::reserveGlobalTextureUnits), and WebGPU's kept draws
// follow the first kUnits units (wg_keep.hpp): a draw that reads one past them is never kept. Drivers that
// report 32 (Linux, so the harness too) put them on 28 to 31, and every draw of the scene reads the shadow maps.
// openmw/ is not in the peer image's server/ copy: the test skips there.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const ENGINE = join(ROOT, 'openmw', 'apps', 'openmw', 'engine.cpp');
const KEEP = join(ROOT, 'wasm-build', 'webgpu', 'wg_keep.hpp');
const opts = existsSync(ENGINE) && existsSync(KEEP) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (p: string): string => readFileSync(p, 'utf8');

/** The units the browser's engine works with on a driver that reports `driver` of them. */
function engineUnits(driver: number): number {
  const src = read(ENGINE);
  const at = src.indexOf('glGetIntegerv(GL_MAX_TEXTURE_IMAGE_UNITS, &mMaxTextureImageUnits);');
  assert.ok(at > 0);
  const cap = /^[^\n]*\n#ifdef __EMSCRIPTEN__\n(?:\s*\/\/[^\n]*\n)*\s*mMaxTextureImageUnits = std::min\(mMaxTextureImageUnits, (\d+)\);/.exec(src.slice(at));
  return cap ? Math.min(driver, Number(cap[1])) : driver;
}

/** reserveGlobalTextureUnits over the engine's slots, in its order: the units each one gets. */
function reserved(units: number, shadowMaps: number): Record<string, number[]> {
  let taken = 0;
  const reserve = (count: number): number[] => {
    taken += count;
    return Array.from({ length: count }, (_, i) => units - taken + i);
  };
  return { shadow: reserve(shadowMaps), depth: reserve(1), sky: reserve(1) };
}

test('OT3-2234: the units every draw of the scene reads are among those a kept draw follows, whatever the driver reports', opts, () => {
  srcMatch(read(join(ROOT, 'openmw', 'components', 'shader', 'shadermanager.cpp')),
    /mReservedTextureUnits \+= count;\s*unit\.index = mMaxTextureUnits - mReservedTextureUnits;/, 'taken from the top');
  const kUnits = Number(/constexpr std::size_t kUnits = (\d+);/.exec(read(KEEP))![1]);
  for (const driver of [16, 32, 64])
    for (const maps of [1, 2])
      for (const [what, units] of Object.entries(reserved(engineUnits(driver), maps)))
        assert.ok(units.every((u) => u < kUnits), `driver ${driver}, ${maps} shadow maps: ${what} on ${units.join(', ')}, followed: 0 to ${kUnits - 1}`);
});

test('OT3-2234: a driver with 16 units keeps the units it has, and materials keep theirs', opts, () => {
  assert.equal(engineUnits(16), 16);
  // four at most are reserved: a material has 12 left, as on every driver with 16 units
  assert.equal(Math.min(...Object.values(reserved(engineUnits(32), 2)).flat()), 12);
});
