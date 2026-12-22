// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 665: a model whose read was cut off is drawn as the error marker and loaded again the next
// time: SceneManager keeps such a failure out of its cache. Animation::getModelInstance kept every
// actor's skeleton in a static map of its own without asking, so one lost read of xbase_anim.nif left
// every person on that skeleton without a body until the page was reloaded.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ANIM = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwrender', 'animation.cpp');

test('finding 665: a skeleton built while a read failed is not kept', { skip: existsSync(ANIM) ? false : 'openmw/ is not part of the server image' }, () => {
  const src = readFileSync(ANIM, 'utf8');
  assert.ok(src.includes('#include <components/resource/imagemanager.hpp>'), 'animation.cpp declares the count');
  const at = src.indexOf('osg::ref_ptr<osg::Node> getModelInstance(');
  const fn = src.slice(at, src.indexOf('void Animation::setObjectRoot(', at));
  // The count is taken before the model and the bones injected into it are read, and asked before the map keeps it.
  srcMatch(fn, /const unsigned failures = Resource::transientLoadFailures\(\);\s*osg::ref_ptr<osg::Node> created[\s\S]*?injectCustomBones[\s\S]*?if \(Resource::transientLoadFailures\(\) == failures\)[^\n]*\n\s*cache\.insert\(/);
});
