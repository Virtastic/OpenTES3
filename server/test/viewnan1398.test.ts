// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1398 (OT3-2601): a view that was not a number froze the page for good (s1481 on 2026-12-04, s131 on
// 2026-12-22). The terrain walk, the cap on OSG's lines and the shadow fit run in a host test; the engine's
// other guards (camera, bodies, shadow view) are pinned in the source.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const OMW = join(ROOT, 'openmw');
const HOST = join(ROOT, 'wasm-build', 'nanview-hosttest');
const CXX = process.env.CXX || 'g++';
const absent = !existsSync(OMW) || !existsSync(HOST);
const engine = absent ? { skip: 'openmw/ is not part of the server image' } : {};
const host = absent ? engine : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };
const read = (...p: string[]) => readFileSync(join(OMW, ...p), 'utf8');

test('1398: an eye that is not a number builds no terrain, and a flood of lines stays cheap (host c++)', host, () => {
  const exe = join(tmpDir('omw-nanview-'), 'nanview');
  const cc = spawnSync(CXX, ['-std=c++20', '-O1', '-w', '-I', join(HOST, 'stub'), '-I', OMW, '-o', exe, join(HOST, 'test.cpp'),
    join(OMW, 'components', 'terrain', 'viewdata.cpp'), join(OMW, 'components', 'terrain', 'quadtreenode.cpp')], { encoding: 'utf8' });
  assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 3000)}`);
  const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 120_000 });
  assert.equal(run.status, 0, (run.stdout || '').split('\n').filter((l) => l.startsWith('FAIL')).join('\n') || `status ${run.status}`);
  srcMatch(run.stdout, /0 failure\(s\)/);
});

test('1398: OSG lines go through the budget before anything is written', engine, () => {
  const main = read('apps', 'openmw', 'main.cpp');
  const fn = main.slice(main.indexOf('class OSGLogHandler'), main.indexOf('osg::setNotifyHandler'));
  assert.ok(fn.indexOf('mBudget.ask(') > 0 && fn.indexOf('mBudget.ask(') < fn.indexOf('Log(level)'), 'asked first');
  srcMatch(fn, /severity > osg::FATAL/, 'a fatal line always passes');
});

test('1398: the camera refuses such a view, keeps the last good one and forgets what was wrong', engine, () => {
  const cam = read('apps', 'openmw', 'mwrender', 'camera.cpp');
  srcMatch(cam, /!Misc::usable3\(pos\) \|\| !Misc::usable3\(forward\) \|\| !Misc::usable3\(up\)\)\s*\{\s*sayUnusable\("the view", pos\);\s*return;[^\n]*\n\s*\}\s*cam->setViewMatrixAsLookAt/);
  srcMatch(cam, /updatePosition\(\);\s*keepUsable\(\);/);
  srcMatch(cam, /mPosition = mGoodPosition;/);
});

test('1398: a body is never put or turned to such a place, by physics or by anybody', engine, () => {
  const world = read('apps', 'openmw', 'mwworld', 'worldimp.cpp');
  assert.equal((world.match(/if \(!usableFor\(ptr, position, "place"\)\)/g) ?? []).length, 2, 'both moveObject');
  srcMatch(world, /World::rotateObject\([^{]*\{\s*if \(!usableFor\(ptr, rot, "turn"\)\)/);
  const actor = read('apps', 'openmw', 'mwphysics', 'actor.cpp');
  const step = actor.slice(actor.indexOf('bool Actor::setPosition('), actor.indexOf('void Actor::adjustPosition('));
  assert.ok(step.indexOf('usable3(position)') > 0 && step.indexOf('usable3(position)') < step.indexOf('mPosition = position'), 'before it is kept');
  srcMatch(actor, /void Actor::adjustPosition\([^{]*\{\s*if \(!Misc::usable3\(offset\)\)/);
});

test('1398: every other camera is checked before its walk, and OSG\'s own message says whose view it was', engine, () => {
  const rtt = read('components', 'sceneutil', 'rtt.cpp');
  srcMatch(rtt, /CullingFor scope\(camera\.getName\(\)\)[\s\S]*?if \(view && projection && \([^\n]*usableMatrix\(\*parent\)\)\)\s*vdd->mCamera->accept\(\*cv\);/);
  assert.equal((rtt.match(/mCamera->accept\(/g) ?? []).length, 1);
  const shadow = read('components', 'sceneutil', 'mwshadowtechnique.cpp');
  srcMatch(shadow, /CullingFor scope\("the shadow camera"\);\s*if \([^\n]*getViewMatrix[^\n]*getProjectionMatrix[^\n]*\)\s*camera->accept\(\*cv\);/);
  srcMatch(read('apps', 'openmw', 'main.cpp'), /find\("detected NaN"\)[\s\S]*?CullingFor::camera\(\)[\s\S]*?mBudget\.ask\(/);
  srcMatch(read('apps', 'openmw', 'mwrender', 'precipitationocclusion.cpp'), /if \(!Misc::usable3\(pos\)\)[^\n]*\n\s*return;/);
});

test('1398: a head angle that is not a number is not blended into the next', engine, () => {
  const c = read('apps', 'openmw', 'mwmechanics', 'character.cpp');
  const fn = c.slice(c.indexOf('void CharacterController::updateHeadTracking('));
  const guard = fn.indexOf('!Misc::usable(xAngleRadians) || !Misc::usable(zAngleRadians)');
  assert.ok(guard > 0 && guard < fn.indexOf('mAnimation->setHeadPitch(') && fn.indexOf('usableOr(zAngleRadians') > guard);
});

test('1398: the shadow view never starts from a scene without a size', engine, () => {
  const s = read('components', 'sceneutil', 'mwshadowtechnique.cpp');
  const fn = s.slice(s.indexOf('bool MWShadowTechnique::computeShadowCameraSettings('));
  const bound = fn.indexOf('_shadowedScene->getBound()');
  const guard = fn.indexOf('!Misc::usable(bs.radius())');
  assert.ok(bound > 0 && guard > bound && guard < fn.indexOf('modelCenterRelativeFrustumCenter'), 'checked before use');
  srcMatch(fn, /!Misc::usable3\(frustum\.center\) \|\| !Misc::usable3\(positionedLight\.lightDir\)/);
});
