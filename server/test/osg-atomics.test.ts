// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1162: the web build's OSG counts references with wasm atomics, not a pthread mutex.
// OpenThreads picks its atomics with a CHECK_CXX_SOURCE_RUNS test that cmake runs through emsdk's
// node 22, which emscripten 6.0.1's output refuses ("requires node v24.0.0"), so every test "failed"
// and OpenThreads fell back to _OPENTHREADS_ATOMIC_USE_MUTEX: a lock and an unlock in every
// osg::Referenced::ref()/unref(), ~6% of the cull + draw CPU on both renderers (osg-bench). The
// result is now given to cmake, and the staged headers are checked after the build.
// Skips when wasm-build/ is absent (the server image).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const OSG = join(ROOT, 'wasm-build', 'build-osg.sh');
const opts = existsSync(OSG) ? {} : { skip: 'wasm-build/ is not part of the server image' };

test('OT3-1162: build-osg.sh configures OpenThreads with the GCC atomic builtins and refuses a mutex build', opts, () => {
  const src = readFileSync(OSG, 'utf8');
  // On the emcmake line itself (a defined result makes check_source_runs skip the run).
  const cmake = src.slice(src.indexOf('emcmake cmake ..'), src.indexOf('-DOSG_WINDOWING_SYSTEM'));
  srcMatch(cmake, /-D_OPENTHREADS_ATOMIC_USE_GCC_BUILTINS:INTERNAL=1 \\/);
  assert.ok(!/-DOPENTHREADS_ATOMIC_USE_MUTEX[^\n]*ON/.test(cmake), 'the mutex is never forced');
  // After the headers are staged: the Config must select the builtins and not the mutex.
  const staged = src.slice(src.indexOf('cp -R "$BUILD/include/." "$DW/include/"'));
  srcMatch(staged, /grep -q '\^#define _OPENTHREADS_ATOMIC_USE_GCC_BUILTINS' "\$DW\/include\/OpenThreads\/Config"/);
  srcMatch(staged, /grep -q '\^#define _OPENTHREADS_ATOMIC_USE_MUTEX' "\$DW\/include\/OpenThreads\/Config"; then[\s\S]*exit 1/);
  // build-deps.sh builds OSG through it.
  const deps = readFileSync(join(ROOT, 'wasm-build', 'build-deps.sh'), 'utf8');
  srcMatch(deps, /build_osg\(\) \{[^\n]*bash "\$ROOT\/wasm-build\/build-osg\.sh"; \}/);
});
