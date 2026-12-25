// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 528: NOBODY IS HERDED OFF A BRIDGE. On the sim peer an NPC steps aside for whoever walks at it
// (finding 292). The step was never looked at, so on a bridge, a pier or a ledge a passer-by walked it over the edge.
// Actors::predictAndAvoidCollisions itself is cut out of the engine, compiled with the host c++ and walked past, with
// the ground looked at and without. Skips when openmw/ is absent (the server image).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tmpDir } from './tmpdirs';

const APPS = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const ACTORS = join(APPS, 'mwmechanics', 'actors.cpp');
const CXX = process.env.CXX || 'c++';
const src = existsSync(ACTORS) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = 'skip' in src ? src : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };
const STUBBED = ['apps/openmw/mwbase/environment.hpp', 'apps/openmw/mwbase/world.hpp', 'apps/openmw/mwworld/cellstore.hpp',
  'apps/openmw/mwworld/class.hpp', 'apps/openmw/mwworld/esmstore.hpp', 'apps/openmw/mwphysics/raycasting.hpp',
  'components/detournavigator/agentbounds.hpp', 'components/esm3/loaddoor.hpp', 'components/esm3/loadscpt.hpp',
  'components/misc/strings/algorithm.hpp', 'components/sceneutil/positionattitudetransform.hpp', 'osg/Vec3f'];
const REAL = ['mwmechanics/obstacle.cpp', 'mwmechanics/obstacle.hpp', 'mwmechanics/movement.hpp', 'mwmp/blockedwalk.hpp',
  'mwworld/movementdirection.hpp'];

test('finding 528: a step aside for a passer-by is taken only where there is ground', src, () => {
  srcMatch(readFileSync(ACTORS, 'utf8'), /void Actors::predictAndAvoidCollisions\([\s\S]{0,20000}?if \(MWMP::isSimPeer\(\) && !isMovementSafe\(ptr, [^;]*\)\)\s*continue;[\s\S]{0,300}?movement\.mPosition\[0\] = newMovement\.x\(\);/);
});

test('finding 528: the engine\'s own code on a bridge and in the open (host c++)', host, () => {
  const text = readFileSync(ACTORS, 'utf8');
  const from = text.indexOf('    void Actors::predictAndAvoidCollisions(');
  const to = text.indexOf('\n    }\n', from);
  assert.ok(from > 0 && to > from);
  const dir = tmpDir('crowdstep-');
  const put = (f: string, copy?: string) => {
    mkdirSync(dirname(join(dir, f)), { recursive: true });
    if (copy) copyFileSync(copy, join(dir, f)); else writeFileSync(join(dir, f), '#include "obstacle_stub.hpp"\n');
  };
  for (const f of STUBBED) put(f);
  for (const f of REAL) put(`apps/openmw/${f}`, join(APPS, f));
  writeFileSync(join(dir, 'actors_avoid.inc'), text.slice(from, to + 7));
  const exe = join(dir, 't');
  const cc = spawnSync(CXX, ['-std=c++20', '-O2', '-Wall', '-Wextra', '-I', join(APPS, 'mwmp', 'test'), '-I', dir, '-I', join(dir, 'apps', 'openmw'),
    '-o', exe, join(APPS, 'mwmp', 'test', 'crowdstep_test.cpp'), join(dir, 'apps', 'openmw', 'mwmechanics', 'obstacle.cpp')], { encoding: 'utf8' });
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 4000));
  const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 300_000 });
  const lines = (run.stdout || '').trim().split('\n');
  assert.equal(lines.length, 7, run.stderr);
  for (const l of lines.slice(0, 6)) assert.match(l, /now 0 of 500$/);
  assert.ok(lines.slice(0, 6).some((l) => Number(/before (\d+)/.exec(l)![1]) > 50), `nobody fell before: ${lines.join(' | ')}`);
  assert.equal(lines[6], 'on open ground, over 500000 frames: yes, ways that differ: 0');
});
