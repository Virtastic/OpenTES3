// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3489: the shaders find their place on the screen by gl_FragCoord / screenRes. With a scene drawn smaller than the
// canvas (a resolution picked in Options, OT3-1822's step down, OT3-1127) every new projection (view distance, a dive,
// field of view) put the canvas's size there, and water read its mirror at the wrong place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { srcMatch } from './srcassert';

const RM = new URL('../../openmw/apps/openmw/mwrender/renderingmanager.cpp', import.meta.url);

test('screenRes is the size the scene is drawn at, whoever sets the projection', { skip: existsSync(RM) ? false : 'openmw/ is not part of the server image' }, () => {
  const src = readFileSync(RM, 'utf8');
  const at = src.indexOf('void RenderingManager::updateProjectionMatrix()');
  assert.ok(at > 0);
  const fn = src.slice(at, src.indexOf('\n    }\n', at));
  srcMatch(fn, /#ifdef __EMSCRIPTEN__[^#]*else if \(mPostProcessor\)\s*\{\s*setScreenRes\(mPostProcessor->renderWidth\(\), mPostProcessor->renderHeight\(\)\);\s*\}\s*#endif/);
  // the canvas's size only where nothing scales the scene, after the branch above
  assert.ok(fn.indexOf('setScreenRes(width, height)') > fn.indexOf('mPostProcessor->renderWidth()'));
  assert.equal(fn.split('setScreenRes(').length - 1, 3);
});
