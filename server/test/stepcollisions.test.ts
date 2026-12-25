// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 619: every physics step cleared a flag on every collision object of every loaded cell. The
// flag now carries the step it was set in. mwphysics/stepcollisions.hpp is compiled with the host c++
// and its driver, which compares it with the old way; the engine's use of it is pinned.
// Skips when openmw/ is absent (the server image) or no host compiler is installed.

import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const PHYS = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwphysics');
const CXX = process.env.CXX || 'c++';
const src = existsSync(join(PHYS, 'object.cpp')) ? {} : { skip: 'openmw/ is not part of the server image' };
const haveCxx = spawnSync(CXX, ['--version'], { encoding: 'utf8' }).status === 0;
const opts = 'skip' in src ? src : !haveCxx ? { skip: `no host C++ compiler (${CXX})` } : {};

test('finding 619: a flag from an earlier step reads as not set, as when every object was cleared (host c++)', opts, () => {
  const out = tmpDir('omw-stepcollisions-');
  try {
    const exe = join(out, 'stepcollisions_test');
    const cc = spawnSync(CXX, ['-std=c++17', '-O1', '-Wall', '-Wextra', '-Werror', '-pthread', '-I', PHYS, '-o', exe,
      join(PHYS, 'test', 'stepcollisions_test.cpp')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 4000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 60_000 });
    assert.equal(run.status, 0, `checks failed:\n${(run.stdout || '').slice(-4000)}`);
    srcMatch(run.stdout, /\d+ checks, 0 failed/);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('finding 619: a physics step visits no collision object just to clear it', src, () => {
  const system = readFileSync(join(PHYS, 'physicssystem.cpp'), 'utf8');
  const at = system.indexOf('void PhysicsSystem::stepSimulation(');
  assert.ok(at > 0, 'stepSimulation is missing');
  const step = system.slice(at, system.indexOf('\n    }\n', at));
  assert.doesNotMatch(step, /:\s*mObjects\)/, 'stepSimulation walks every collision object');
  // Before the movement is solved, and also in a step that solves none, as the clearing was.
  const next = step.indexOf('StepCollisions::nextStep();');
  assert.ok(next > 0 && next < step.indexOf('if (skipSimulation)'), 'the step is not counted before the solver');
  const object = readFileSync(join(PHYS, 'object.cpp'), 'utf8');
  srcMatch(object, /bool Object::collidedWith\(ScriptedCollisionType type\) const\s*\{\s*return mCollisions\.has\(type\);/);
  srcMatch(object, /void Object::addCollision\(ScriptedCollisionType type\)\s*\{\s*mCollisions\.add\(type\);/);
});
