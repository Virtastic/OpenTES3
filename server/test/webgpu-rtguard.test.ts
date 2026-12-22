// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1821 / OT3-1822: the WebGPU bridge asks the device what it can hold, and every render-target
// creation reports a failure instead of leaving an invalid texture behind. The pure parts run in
// wasm-build/webgpu/test/wg_arena_test.cpp and wg_rtguard_test.cpp (webgpu-logic.test.ts) and in
// rtoom.test.ts; this file pins the calls between them, which only an OMW_WEBGPU=1 bake compiles.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(import.meta.dirname, '..', '..', 'wasm-build', 'webgpu');
const opts = existsSync(DIR) ? {} : { skip: 'wasm-build/ is not part of the server image' };
const read = (f: string) => readFileSync(join(DIR, f), 'utf8');

test('OT3-1821 the geometry arenas are capped by the device, not by a constant', opts, () => {
  const scene = read('wgpu_scene.cpp'), device = read('omw_webgpu.cpp');
  srcMatch(device, /wgpuDeviceGetLimits\(device, &\w+\)/);
  srcMatch(scene, /arena::arenaCap\(omw::wg::maxBufferSize\(\)\)/);
  // set before the first allocation: where the arena mode is read, for all three arenas
  const at = scene.indexOf('arena::arenaCap(');
  const block = scene.slice(scene.lastIndexOf('if (I.arenaMode < 0)', at), at + 200);
  srcMatch(block, /\{ &I\.vertexArena, &I\.index16Arena, &I\.index32Arena \}/);
});
