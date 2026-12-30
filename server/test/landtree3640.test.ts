// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3640: the tree that picks the land's detail was about 131,600 scene nodes of over 300 bytes; now they are records of 88 bytes. A host
// program holds it against the tree as it was: the same places, neighbours, tiles and order, so the same land and the same seams.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const OMW = join(ROOT, 'openmw');
const HOST = join(ROOT, 'wasm-build', 'nanview-hosttest');
const CXX = process.env.CXX || 'g++';
const engine = existsSync(OMW) && existsSync(HOST) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = engine.skip ? engine : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };

test('OT3-3640: the same places, neighbours and tiles as when each place was a scene node (host c++)', host, () => {
  const dir = tmpDir('omw-landtree-'), exe = join(dir, 'landtree');
  try {
    const cc = spawnSync(CXX, ['-std=c++20', '-O1', '-w', '-I', join(HOST, 'stub'), '-I', OMW, '-o', exe, join(HOST, 'landtree.cpp'),
      join(OMW, 'components', 'terrain', 'viewdata.cpp'), join(OMW, 'components', 'terrain', 'quadtreenode.cpp')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 3000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 120_000 });
    assert.equal(run.status, 0, `status ${run.status}: ${(run.stdout || '').slice(0, 1000)}`);
    srcMatch(run.stdout, /of 88 bytes, \d+ tiles, 0 failure\(s\)/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('OT3-3640: only the root is a scene node, the tree is built from the land\'s own bounds, and the log says how long it took', engine, () => {
  const node = readFileSync(join(OMW, 'components', 'terrain', 'quadtreenode.hpp'), 'utf8');
  srcNoMatch(node, /osg::Group\b(?! each)|#include <osg\/(?:Group|Node)>/);
  const world = readFileSync(join(OMW, 'components', 'terrain', 'quadtreeworld.cpp'), 'utf8');
  srcMatch(world, /class RootNode : public osg::Group\b/);
  srcMatch(world, /mStorage->getBounds\(land\.mMinX, land\.mMaxX, land\.mMinY, land\.mMaxY, mWorldspace\);/);
  srcMatch(world, /\(land\.mMinX \+ land\.mMaxX\) \/ 2\.f \+ \(size - origSizeX\) \/ 2\.f,\s*\(land\.mMinY \+ land\.mMaxY\) \/ 2\.f \+ \(size - origSizeY\) \/ 2\.f\);/);
  srcMatch(world, /"\[terrain\] detail tree: " << nodes/);
});
