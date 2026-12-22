// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1352 (OT3-2614): every scene shader samples `sky`, which the engine binds at its root group. The local map, the
// inventory figure and the race preview hang from the post-processor, above that group, so their draws had nothing on that
// unit. The shaders give the sky no weight there, so nothing looked wrong, but WebGPU counted each draw as one that misses
// a texture (live: 36 sessions, up to 1,214 draws in a frame), in the counter that is to say whether textures are missing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const app = join(import.meta.dirname, '..', '..', 'openmw', 'apps', 'openmw');
const skip = existsSync(app) ? {} : { skip: 'openmw/ is not part of the server image' };
const src = (...p: string[]): string => readFileSync(join(app, ...p), 'utf8').replace(/\/\/.*$/gm, '');

test('finding 1352: what is drawn outside the engine root binds a sky of its own', skip, () => {
  // Why it is needed: the post-processor is the top node, the map and the figures are put on it, the sky on the root below.
  assert.match(src('mwrender', 'postprocessor.cpp'), /addChild\(mRootNode\);[\s\S]{0,200}mViewer->setSceneData\(this\);/);
  assert.match(src('mwgui', 'windowmanagerimp.cpp'), /make_unique<MWRender::LocalMap>\(mViewer->getSceneData\(\)/);
  assert.match(src('mwrender', 'renderingmanager.cpp'), /rootNode->addCullCallback\(mPerViewUniformStateUpdater\)/);

  const body = /void bindNoSky\(osg::StateSet& stateset, Shader::ShaderManager& shaderManager\)\s*\{([\s\S]*?)\n    \}/.exec(src('mwrender', 'util.cpp'))?.[1];
  assert.ok(body, 'util.cpp has bindNoSky');
  assert.match(body, /getGlobalDefines\(\)/, 'only when the shaders have the sampler');
  assert.match(body, /reserveGlobalTextureUnits\(Shader::ShaderManager::Slot::SkyTexture\)/, 'the unit the root uses');
  assert.match(body, /allocateImage\(1, 1, 1, GL_RGBA, GL_UNSIGNED_BYTE\)/, 'a texture with a picture: one without is a miss too');
  assert.match(body, /addUniform\(new osg::Uniform\("sky", unit\)\)/);
  for (const f of ['localmap.cpp', 'characterpreview.cpp']) assert.match(src('mwrender', f), /\bbindNoSky\(\*stateset, /, f);
});
