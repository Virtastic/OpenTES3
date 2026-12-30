// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1408 (?farpose=1, after OpenMW !5930): past the active grid a skinned object was drawn as its mesh is stored, without its
// bones: most banners lay flat, a silt strider had no arms under its head. RigGeometry::createPosedCopy is run by
// apps/components_tests (which nothing builds by itself); here is what must hold in the source. Skips without openmw/.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const OMW = join(import.meta.dirname, '..', '..', 'openmw');
const opts = existsSync(OMW) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (...p: string[]): string => readFileSync(join(OMW, ...p), 'utf8');

test('off by default, and off it is the stored mesh as before; without a skeleton too', opts, () => {
  srcMatch(read('files', 'settings-default.cfg'), /^object paging pose = false$/m);
  const paging = read('apps', 'openmw', 'mwrender', 'objectpaging.cpp');
  srcMatch(paging, /if \(mPose\)\s*if \(const osg::Drawable\* posed = getPosed\(\*rig\)\)\s*return operator\(\)\(posed\);\s*return operator\(\)\(rig->getSourceGeometry\(\)\);/);
  srcMatch(paging, /CopyOp copyop\(activeGrid, copyMask\);\s*copyop\.mPose = Settings::terrain\(\)\.mObjectPagingPose;/, 'one for the chunk: each model is posed once');
});

test('the copy finds its skeleton: a root without a state of its own is not copied, but is on the path', opts, () => {
  const paging = read('apps', 'openmw', 'mwrender', 'objectpaging.cpp');
  srcMatch(paging, /const Below below\(mNodePath, toCopy\);\s*for \(unsigned int i = 0; i < groupToCopy->getNumChildren\(\); \+\+i\)/);
  assert.equal(paging.split('const Below below(mNodePath, node);').length - 1, 3, 'switch, level of detail, sequence');
});

test('the copy shares its state with the stored mesh (no new pipeline) and never writes into it', opts, () => {
  const s = read('components', 'sceneutil', 'riggeometry.cpp'), fn = s.slice(s.indexOf('RigGeometry::createPosedCopy('), s.indexOf('void RigGeometry::updateBounds('));
  srcMatch(fn, /new osg::Geometry\(\*mSourceGeometry, osg::CopyOp::SHALLOW_COPY\);/);
  for (const set of ['setVertexArray', 'setNormalArray', 'setTexCoordArray']) assert.equal(fn.split(`posed->${set}(`).length - 1, 1, set);
  assert.ok(fn.indexOf('skin(boneMatrices') > fn.lastIndexOf('posed->set'), 'its own arrays first');
});
