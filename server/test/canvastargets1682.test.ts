// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1682 (OT3-3276): the post-processing canvas makes its targets on texture unit 0 and tells osg::State so, or the
// effects that read the sun's shadow map are given a colour texture and WebGL2 refuses the draw. Engine C++ that only builds in
// a bake, so this reads the source; the finding says how it was run on OSG's own code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const DIR = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw', 'mwrender');
const opts = existsSync(DIR) ? {} : { skip: 'openmw/ is not part of the server image' };
const read = (f: string): string => readFileSync(join(DIR, f), 'utf8').replace(/\/\/.*$/gm, '');

test('finding 1682: unit 0 is made active, and State is told that it does not know what is bound there', opts, () => {
  srcMatch(read('pingpongcanvas.cpp'), /::makeTexturesOnUnitZero\(osg::State& state\)\s*\{\s*state\.setActiveTextureUnit\(0\);\s*state\.haveAppliedTextureAttribute\(0, osg::StateAttribute::TEXTURE\);\s*\}/, 'both, in that order');
});

test('finding 1682: every place of the canvas that makes a target does it first', opts, () => {
  const canvas = read('pingpongcanvas.cpp');
  srcMatch(canvas, /if \(\(needed & ~mMadeFbos\) != 0\)\s*\{\s*makeTexturesOnUnitZero\(state\);/, 'the ping-pong targets, when they are made (OT3-3639)');
  srcMatch(canvas, /if \(remake\)\s*\{\s*makeTexturesOnUnitZero\(state\);/, 'and the multiview one');
  srcMatch(canvas, /makeTexturesOnUnitZero\(state\);\s*fbo->apply\(state, osg::FrameBufferObject::DRAW_FRAMEBUFFER\);/, "the effects' own targets, each");
  srcMatch(canvas, /if \(target && !target->getTextureObject\(cid\)\)\s*makeTexturesOnUnitZero\(state\);\s*pass\.mRenderTarget->apply\(/, "OT3-3289: a pass whose target was dropped without a word");
  assert.equal(canvas.match(/= new osg::FrameBufferObject\b/g)?.length, 3, 'a new place that makes a framebuffer needs the call too');
  srcMatch(read('luminancecalculator.cpp'), /if \(!buffer\.mipmappedSceneLuminanceTex->getTextureObject\(state\.getContextID\(\)\)\)\s*PingPongCanvas::makeTexturesOnUnitZero\(state\);\s*buffer\.sceneLumFbo->apply\(/, "eye adaptation's");
});
