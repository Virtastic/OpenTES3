// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1202: a hit's blood point lies on the victim's body, not on its collision box face.
// mwmp/hitcontact.hpp is compiled with the host c++ and its driver (mwmp/test/hitcontact_test.cpp)
// and run, and combat.cpp is pinned to use it for melee (bodyContact) and arrows (pullOntoBody).
// Skips when openmw/ is absent (the server image) or no host compiler is installed.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const MWMP = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmp');
const HDR = join(MWMP, 'hitcontact.hpp');
const DRIVER = join(MWMP, 'test', 'hitcontact_test.cpp');
const COMBAT = join(ROOT, 'openmw', 'apps', 'openmw', 'mwmechanics', 'combat.cpp');
const CXX = process.env.CXX || 'c++';
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const src = existsSync(COMBAT) ? {} : { skip: 'openmw/ is not part of the server image' };
const opts = !existsSync(COMBAT) ? src : !existsSync(HDR) ? {} : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

test('OT3-1202: the blood contact point lies on the victim\'s body ellipse (host c++)', opts, () => {
  assert.ok(existsSync(HDR), 'mwmp/hitcontact.hpp is missing: blood sprays on the collision box face');
  const out = tmpDir('omw-hitcontact-');
  try {
    const exe = join(out, 'hitcontact_test');
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-I', MWMP, '-o', exe, DRIVER],
      { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
    srcMatch(run.stdout, /\d+ checks, 0 failed/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('OT3-1202: combat.cpp places melee and arrow blood with the helper', src, () => {
  const s = readFileSync(COMBAT, 'utf8');
  srcMatch(s, /#include "\.\.\/mwmp\/hitcontact\.hpp"/);
  srcMatch(s, /MWMP::HitContact::bodyContact\(/, 'melee hit position goes on the body ellipse');
  srcMatch(s, /MWMP::HitContact::pullOntoBody\(/, 'arrow contact is pulled onto the body ellipse');
});
