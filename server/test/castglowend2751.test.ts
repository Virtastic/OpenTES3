// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2751: a body rebuilt during a cast (first/third person, race, werewolf) loses the glow with its old root. The glow's
// texture went over to the new root without the callback that ends it, and no later cast glowed on that body.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const root = join(import.meta.dirname, '..', '..');
const read = (...p: string[]) => readFileSync(join(root, 'openmw', ...p), 'utf8');
const opts = existsSync(join(root, 'openmw', 'components')) ? {} : { skip: 'openmw/ is not part of the server image' };

test('replacing the root ends the glows on it before its state is taken over', opts, () => {
  const s = read('apps', 'openmw', 'mwrender', 'animation.cpp');
  const fn = s.slice(s.indexOf('void Animation::setObjectRoot('), s.indexOf('osg::Group* Animation::getObjectRoot()'));
  const finish = fn.indexOf('glow->finish(stateset);'), reset = fn.indexOf('mGlowUpdater = nullptr;'), keep = fn.indexOf('previousStateset = mObjectRoot->getStateSet();');
  assert.ok(finish > 0 && reset > finish && keep > reset, `${finish} ${reset} ${keep}`);
  srcMatch(fn, /new osg::StateSet\(\*mObjectRoot->getStateSet\(\), osg::CopyOp::SHALLOW_COPY\)/, 'a copy: the renderer may still read the old one');
  srcMatch(fn, /if \(glow == nullptr \|\| glow->isDone\(\)/);
});

test('that end is the same as the glow\'s own', opts, () => {
  const s = read('components', 'sceneutil', 'util.cpp');
  const fin = s.slice(s.indexOf('void GlowUpdater::finish('), s.indexOf('bool GlowUpdater::isDone()'));
  srcMatch(fin, /removeTexture\(stateset\);\s*this->reset\(\);\s*mDone = true;[\s\S]*mNode->setStateSet\(stateset\);\s*mResourceSystem->getSceneManager\(\)->recreateShaders\(mNode\);/);
  srcMatch(s.slice(s.indexOf('void GlowUpdater::apply('), s.indexOf('bool GlowUpdater::isPermanentGlowUpdater()')), /if \(mOriginalDuration >= 0\)[^{]*\{\s*finish\(stateset\);\s*\}/);
});
