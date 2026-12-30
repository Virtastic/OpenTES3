// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1772 (OT3-2946): PostProcessor::makeTargets makes WebGL2's scene targets through osg::State before the
// scene's framebuffer is bound. It hangs on the main camera's pre-draw callback, which runs on a WebGPU page too:
// there it must do nothing. Engine C++ that only builds in a bake, so this reads the source; s1010 is the proof in the game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..');
const ENGINE = join(ROOT, 'openmw', 'apps', 'openmw');
const BRIDGE = join(ROOT, 'wasm-build', 'webgpu', 'osg', 'osg_wgpu_bridge.cpp');
const opts = existsSync(ENGINE) && existsSync(BRIDGE) ? {} : { skip: 'openmw/ and wasm-build/ are not part of the server image' };

/** The body of a C++ function from its signature to the brace closing it. */
function body(src: string, signature: string): string {
  const at = src.indexOf(signature);
  assert.ok(at >= 0, `missing: ${signature}`);
  const open = src.indexOf('{', at);
  for (let i = open, depth = 0; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(open, i + 1);
  }
  throw new Error(`unbalanced: ${signature}`);
}

test('finding 1772: on a WebGPU page makeTargets returns before it touches a texture', opts, () => {
  const make = body(readFileSync(join(ENGINE, 'mwrender', 'postprocessor.cpp'), 'utf8'), 'void PostProcessor::makeTargets(');
  srcMatch(make, /^\{\s*#ifdef OMW_WEBGPU\s*if \(WebGpu::ownsPicture\(\)\)\s*return;\s*#endif/, 'the guard is the first thing it does');
  srcMatch(make, /!texture->getTextureObject\(state\.getContextID\(\)\)\)\s*\{[^}]*state\.applyTextureAttribute\(0, texture\);\s*\}/, 'only what is missing, through State');
  const owns = body(readFileSync(BRIDGE, 'utf8'), 'bool ownsPicture()');
  srcMatch(owns, /ran = ran \|\| Scene::instance\(\)\.ready\(\);\s*return ran \|\| omw::wg::deviceStarting\(\);/, 'coming up, running, and lost after it ran');
});

test("finding 1772: nothing else in the engine takes the main camera's pre-draw callback (set replaces, it does not add)", opts, () => {
  const users: string[] = [];
  for (const dir of [ENGINE, join(ROOT, 'openmw', 'components')])
    for (const f of readdirSync(dir, { recursive: true, encoding: 'utf8' }))
      if (/\.[ch]pp$/.test(f) && /PreDrawCallback\(/.test(readFileSync(join(dir, f), 'utf8'))) users.push(f);
  assert.deepEqual(users, [join('mwrender', 'postprocessor.cpp')]);
});
