// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1077: the sim peer's threat table (openmw/apps/openmw/mwmp/aggro.{hpp,cpp}) is compiled with
// the host c++ together with its driver (mwmp/test/aggro_test.cpp) and run: pulling, switching
// with 110%/130% hysteresis, decay and drops (range, invisibility, death, another room or phase,
// disconnect), owner credit for pets, split healing and buff credit, one table per actor copy,
// and the OPENMW_MP_AGGRO tunables string. Skips when openmw/ is absent (the server image) or no
// host compiler is installed.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const MWMP = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp');
const SRC = join(MWMP, 'aggro.cpp');
const DRIVER = join(MWMP, 'test', 'aggro_test.cpp');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const opts = !existsSync(SRC)
  ? { skip: 'openmw/ is not part of the server image' }
  : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

test('OT3-1077: the threat table switches, holds, decays, drops and credits owners (host c++)', opts, () => {
  const out = tmpDir('omw-aggro-');
  try {
    const exe = join(out, 'aggro_test');
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-I', MWMP, '-o', exe, DRIVER, SRC],
      { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
    assert.match(run.stdout, /\d+ checks, 0 failed/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});
