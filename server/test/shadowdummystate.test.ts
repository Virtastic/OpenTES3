// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1670: while shadows are off (OT3-1187's sunless skip, or indoor shadows off) MWShadowTechnique::cull
// pushes a placeholder StateSet binding the fallback shadow texture. It must be one reused member, not a
// new osg::StateSet per cull: WebGPU's kept-draw records (OT3-1029) key by StateSet identity along the
// state chain, so a fresh object every frame can turn kept draws into misses. openmw/ is not in the peer
// image's server/ copy: the test skips there.

import test from 'node:test';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const CPP = join(ROOT, 'openmw', 'components', 'sceneutil', 'mwshadowtechnique.cpp');
const HPP = join(ROOT, 'openmw', 'components', 'sceneutil', 'mwshadowtechnique.hpp');
const opts = existsSync(CPP) && existsSync(HPP) ? {} : { skip: 'openmw/ is not part of the server image' };

function disabledBranch(src: string): string {
  const start = src.indexOf('void MWShadowTechnique::cull(osgUtil::CullVisitor& cv)');
  const end = src.indexOf('MWShadowTechnique::cull(osg::CullVisitor&', start);
  return start >= 0 && end > start ? src.slice(start, end) : '';
}

test('OT3-1670: the disabled-shadows placeholder StateSet is a member, built once and reused', opts, () => {
  const hpp = readFileSync(HPP, 'utf8');
  srcMatch(hpp, /osg::ref_ptr<osg::StateSet>\s+_disabledDummyStateSet;/, 'header declares the reused placeholder');
  const body = disabledBranch(readFileSync(CPP, 'utf8'));
  srcMatch(body, /if \(!_enableShadows\)/, 'found the disabled branch of cull()');
  srcNoMatch(body, /osg::ref_ptr<osg::StateSet>\s+\w+\s*=\s*new osg::StateSet/, 'no local StateSet is constructed per cull');
  srcMatch(body, /if \(!_disabledDummyStateSet[^{]*\{\s*_disabledDummyStateSet = new osg::StateSet;/, 'the member is built only when missing or stale');
  const built = body.slice(body.indexOf('_disabledDummyStateSet = new osg::StateSet'));
  srcMatch(built.slice(0, built.indexOf('cv.pushStateSet')), /new osg::Uniform/, 'the uniforms are made only inside the rebuild');
  srcMatch(body, /cv\.pushStateSet\(_disabledDummyStateSet(\.get\(\))?\)/, 'the member is what is pushed');
});
