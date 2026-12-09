// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1199: Resource::sharedMaterials is a std::call_once over a VFS read of materials/materials.yaml.
// First reached from a WorkQueue loader thread (PBR-lite, generated maps), a main-thread caller spins on
// the once flag while the loader's VFS read needs the main thread (wasm threads): a boot hang. The engine
// warms it once on the main thread, after the VFS and resource system exist, before the WorkQueue starts.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const eng = join(ROOT, 'openmw', 'apps', 'openmw', 'engine.cpp');
const opt = existsSync(eng) ? {} : { skip: 'openmw/ is not part of the server image' };

test('engine init warms sharedMaterials on the main thread before the WorkQueue starts', opt, () => {
  const src = readFileSync(eng, 'utf8');
  srcMatch(src, /#include <components\/resource\/materials\.hpp>/, 'engine.cpp no longer includes materials.hpp');
  const vfs = src.indexOf('mVFS = std::make_unique<VFS::Manager>();');
  const res = src.indexOf('mResourceSystem = std::make_unique<Resource::ResourceSystem>(');
  const warm = src.indexOf('Resource::sharedMaterials(mVFS.get());');
  const wq = src.indexOf('mWorkQueue = new SceneUtil::WorkQueue(');
  assert.ok(vfs >= 0 && res >= 0 && wq >= 0, 'engine init anchors moved');
  assert.ok(warm >= 0, 'the main-thread sharedMaterials warm is gone');
  assert.ok(vfs < warm && res < warm, 'the warm runs before the VFS / resource system exist');
  assert.ok(warm < wq, 'the warm must precede the WorkQueue start (loader threads)');
});
