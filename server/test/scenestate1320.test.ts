// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2413 (finding 1320): what lies above the whole scene is one object from frame to frame on the web, so the
// cull's state graph is found again instead of rebuilt. OSG keys it by StateSet address: a single pair that still
// takes turns anywhere on the way down has everything below it rebuilt (tools/stategraph/churn.cpp counts it on the
// real cull), so all three have to follow the one setting. ?stablestate=0 and the setting are the way back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';

const ROOT = join(import.meta.dirname, '..', '..');
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
const opts = { skip: existsSync(join(ROOT, 'openmw', 'components')) ? false : 'needs the engine sources' };

test('finding 1320: the four StateSets above the scene follow one setting, on the web only', opts, () => {
  const r = read('openmw', 'apps', 'openmw', 'mwrender', 'renderingmanager.cpp');
  srcMatch(r, /#ifdef __EMSCRIPTEN__\s*const bool stableSceneState = Settings::shaders\(\)\.mWebStableSceneState;\s*#else\s*const bool stableSceneState = false;/);
  srcMatch(r, /mStateUpdater->setSingleBuffered\(stableSceneState\);/);
  srcMatch(r, /mSharedUniformStateUpdater->setSingleBuffered\(stableSceneState\);/);
  srcMatch(r, /mShadowManager->setSingleBuffered\(stableSceneState\);/);
  srcMatch(r, /\.mSingleBuffered = stableSceneState/);
  // the premise: no draw thread reads last frame's while this one's are written
  srcMatch(read('openmw', 'apps', 'openmw', 'engine.cpp'), /setThreadingModel\(osgViewer::ViewerBase::SingleThreaded\)/);
});

test('finding 1320: no pair above the scene takes turns by itself', opts, () => {
  const su = (f: string) => read('openmw', 'components', 'sceneutil', f);
  assert.doesNotMatch(su('statesetupdater.cpp'), /mStateSetsUpdate\[nv->getTraversalNumber\(\) % 2\]/);
  assert.doesNotMatch(su('mwshadowtechnique.hpp'), /_stateset\[traversalNumber % 2\]/);
  assert.doesNotMatch(su('mwshadowtechnique.cpp'), /_uniforms\[[^\]]*%\s*2\]/);
  assert.doesNotMatch(su('lightmanager.cpp'), /cache\.mStateSet\[frameId\]/);
  srcMatch(su('lightmanager.cpp'), /stateId = node->isSingleBuffered\(\) && !node->getClusteredLighting\(\) \? 0 : frameId/);
});

test('finding 1320: the setting is on, and the page can turn it off for one boot', opts, () => {
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /^web stable scene state = true$/m);
  const line = /\(\/\[\?&\]stablestate=.*?: ''\) \+/.exec(read('play', 'index.html'));
  assert.ok(line, 'the page reads ?stablestate');
  const cfg = (search: string) => new Function('location', `return ${line![0].slice(0, -2)}`)({ search });
  assert.equal(cfg('?stablestate=0'), 'web stable scene state = false\n');
  assert.equal(cfg('?a=b&stablestate=1'), 'web stable scene state = true\n');
  assert.equal(cfg(''), '');
});
