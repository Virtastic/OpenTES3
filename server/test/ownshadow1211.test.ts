// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1211: in first person only the player's arms are drawn, and arms cast no shadow: by day everybody but the player had
// one. With ?ownshadow=1 the player's whole body stands there for the shadow maps alone (mwrender/ownshadow.*). Here: what it
// plays (a host test of the rules), that no other camera and no ray meets it, that it does nothing to the player, that the
// arms keep clear of its shade, and that nothing is there while the switch is off. The switch: outdoorlooks.test.ts.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..');
const MW = ['openmw', 'apps', 'openmw', 'mwrender'];
const read = (...p: string[]) => readFileSync(join(ROOT, ...p), 'utf8');
const engine = existsSync(join(ROOT, ...MW)) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = 'skip' in engine || spawnSync('g++', ['--version'], { stdio: 'ignore' }).status === 0 ? engine : { skip: 'no host g++' };

/** A C++ function from its name to the brace that closes it (four spaces in). */
const body = (src: string, name: string): string => {
  const at = src.indexOf(name);
  assert.ok(at >= 0, `${name} is there`);
  return src.slice(at, src.indexOf('\n    }\n', at));
};

test('OT3-1211: the body plays what the arms play, and the movements they lack', host, () => {
  const exe = join(tmpDir('ownshadow-'), 'ownshadow');
  execFileSync('g++', ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', '-I', join(ROOT, 'openmw'), join(ROOT, 'wasm-build', 'ownshadow-hosttest', 'test.cpp'), '-o', exe],
    { stdio: ['ignore', 'pipe', 'pipe'] });
  const out = String(spawnSync(exe, [], { encoding: 'utf8' }).stdout ?? '');
  assert.deepEqual(out.split('\n').filter((l) => l.startsWith('FAIL')), []);
  srcMatch(out, /^0 failure\(s\)$/m);
});

test('OT3-1211: only the shadow maps\' camera goes into the body, and no ray does', engine, () => {
  const src = read(...MW, 'ownshadow.cpp');
  const walk = src.slice(src.indexOf('void traverse(osg::NodeVisitor& nv) override'), src.indexOf('osg::MatrixTransform::traverse(nv);'));
  srcMatch(walk, /getCurrentCamera\(\)->getName\(\) != "ShadowCamera"\)\s*return;/);
  srcMatch(walk, /dynamic_cast<osgUtil::IntersectionVisitor\*>\(&nv\) != nullptr\)\s*return;/);
  srcMatch(read('openmw', 'components', 'sceneutil', 'mwshadowtechnique.cpp'), /_camera->setName\("ShadowCamera"\);/, 'the camera is called that');
  // No other camera is.
  for (const f of ['water.cpp', 'localmap.cpp', 'characterpreview.cpp', 'precipitationocclusion.cpp', 'renderingmanager.cpp']) srcNoMatch(read(...MW, f), /"ShadowCamera"/, f);
});

test('OT3-1211: it stands at the player\'s feet, as wide as the race, not at the eye', engine, () => {
  const make = body(read(...MW, 'ownshadow.cpp'), 'OwnShadow::make(');
  srcMatch(make, /osg::Matrix::scale\(weight \/ height, weight \/ height, 1\.f\)/);
  srcMatch(make, /playerNode\.addChild\(body\);/);
  srcMatch(read(...MW, 'renderingmanager.cpp'), /OwnShadow::make\(\*mPlayerAnimation, \*mPlayerNode, mResourceSystem\)/);
});

test('OT3-1211: the second body does nothing to the player: no second light, no reset, no blow broken off, no word to the scripts', engine, () => {
  const npc = read(...MW, 'npcanimation.cpp'), own = read(...MW, 'ownshadow.cpp');
  srcMatch(body(npc, 'void NpcAnimation::rebuild()'), /if \(mViewMode != VM_ShadowOnly\)[^\n]*\n\s*MWBase::Environment::get\(\)\.getMechanicsManager\(\)->forceStateUpdate\(mPtr\);/);
  srcMatch(body(npc, 'void NpcAnimation::showWeapons('), /mPtr == MWMechanics::getPlayer\(\) && mViewMode != VM_ShadowOnly\)\s*mPtr\.getClass\(\)\.getCreatureStats\(mPtr\)\.setAttackingOrSpell\(false\);/);
  const lights = npc.split('addExtraLight(').slice(0, -1);
  assert.equal(lights.length, 2);
  for (const before of lights) srcMatch(before.slice(-220), /mViewMode != VM_ShadowOnly\)/, 'a torch in hand shines once');
  srcMatch(own, /NpcAnimation\(player, body, resourceSystem, true, VM_ShadowOnly\)/, 'no sounds of its own');
  // WeaponAnimation::attachArrow plays the sound of a thrown weapon and does not ask whether sounds are off.
  srcMatch(read(...MW, 'ownshadow.hpp'), /public:[\s\S]*void attachArrow\(\) override;[\s\S]*private:/);
  srcMatch(body(own, 'void OwnShadow::attachArrow('), /== ESM::WeaponType::Thrown\)\s*return;\s*NpcAnimation::attachArrow\(\);/, 'darts taken in hand are heard once');
  srcMatch(body(own, 'OwnShadow::OwnShadow('), /dynamic_cast<SceneUtil::LightSource\*>/, 'what shines in the pack shines once');
  // disable(), and play() over a movement of the same rank, tell the scripts that the player's movement ended.
  srcNoMatch(own, /\bdisable\(|animationEnded|releaseArrow|setTextKeyListener|setInvListener|setContListener/);
  srcMatch(body(own, 'void OwnShadow::startStep('), /play\(step\.mGroup, priority, mask, false,/, 'it never ends a movement by itself');
  srcMatch(own, /it = it->second\.mPriority == wanted\.mPriority \? mStates\.erase\(it\) : std::next\(it\);\s*startStep\(/);
});

test('OT3-1211: it does what the player does: gear, weapon out, arrow, fading, spine and head', engine, () => {
  const own = read(...MW, 'ownshadow.cpp');
  for (const what of [/showWeapons\(arms\.mShowWeapons\)/, /showCarriedLeft\(arms\.mShowCarriedLeft\)/, /attachArrow\(\)/, /detachArrow\(\)/, /mGearSeen = arms\.mGearWorn;/,
    /setAlpha\(arms\.mAlpha, arms\.mGhost, arms\.mGhostFade\)/, /setPitchFactor\(arms\.mPitchFactor\)/, /setHeadPitch\(/, /setBodyPitchRadians\(/, /setPlayScriptedOnly\(/]) srcMatch(own, what);
  srcMatch(body(read(...MW, 'npcanimation.cpp'), 'void NpcAnimation::updateParts()'), /rebuild\(\);\s*return;[\s\S]*\+\+mGearWorn;/);
  srcMatch(body(read(...MW, 'npcanimation.cpp'), 'void NpcAnimation::addControllers()'), /mViewMode == VM_Normal \|\| mViewMode == VM_ShadowOnly/, 'the spine bends as the player aims');
});

test('OT3-1211: there in first person only, resting while no shadow is drawn, gone with the player\'s old body', engine, () => {
  const rm = read(...MW, 'renderingmanager.cpp'), step = body(rm, 'void RenderingManager::updateOwnShadow(float dt)');
  srcMatch(step, /!Settings::shadows\(\)\.mWebOwnShadow \|\| !Settings::shadows\(\)\.mPlayerShadows \|\| !firstPerson\)\s*\{\s*mOwnShadow = nullptr;\s*return;/);
  srcMatch(step, /setCasting\(casting\);\s*if \(casting\)\s*mOwnShadow->follow\(/);
  srcMatch(rm, /updateOwnShadow\(paused \? 0\.f : dt\);/);
  srcMatch(body(rm, 'void RenderingManager::renderPlayer('), /mOwnShadow = nullptr;/);
  srcMatch(body(rm, 'void RenderingManager::rebuildPtr('), /mOwnShadow = nullptr;/);
  srcMatch(body(rm, 'void RenderingManager::updatePlayerPtr('), /mOwnShadow->updatePtr\(ptr\);/);
  srcMatch(read('openmw', 'components', 'sceneutil', 'shadow.hpp'), /isCasting\(\) const \{ return mEnableShadows && \(mOutdoors \? !mSunGate\.mSuppressed : mIndoorShadows\); \}/);
  srcMatch(read('openmw', 'files', 'settings-default.cfg'), /^web own shadow = false$/m);
});

test('OT3-1211: the arms look their shade up past the body with the switch on, and as ever with it off', engine, () => {
  const npc = read(...MW, 'npcanimation.cpp');
  srcMatch(body(npc, 'float viewmodelShadeOf()'), /pastTheBody = 80\.f;\s*return Settings::shadows\(\)\.mWebOwnShadow \? pastTheBody : 0\.f;/);
  assert.equal(npc.split('addUniform(new osg::Uniform("viewmodelShade", viewmodelShadeOf()));').length, 3, 'on entering first person and on a rebuilt root');
  srcMatch(npc, /setRenderBinToInherit\(\);[^}]*removeUniform\("viewmodelShade"\);/, 'leaving first person drops it');
  for (const f of ['renderingmanager.cpp', 'characterpreview.cpp']) srcMatch(read(...MW, f), /new osg::Uniform\("viewmodelShade", 0\.f\)/, `${f}: 0 for everything else`);
  const at = '#if (@shadows_enabled)\n    vec4 shadePos = viewPos;';
  for (const tree of [['openmw', 'files'], ['fsroot', 'resources']]) {
    const src = read(...tree, 'shaders', 'compatibility', 'objects.vert');
    assert.ok(src.includes(at), tree[0]);
    srcMatch(src, /^uniform float viewmodelShade;$/m, 'the name and the type the WebGPU rebuild has a place for');
    const part = src.slice(src.indexOf(at), src.indexOf('setupShadowCoords(shadePos, viewNormal);'));
    srcMatch(part, /if \(viewmodelShade > 0\.0\)\s*\{/, 'zero changes nothing');
    // The line of the shader, worked out for a sun map: the same place in the map, 80 units nearer to the light.
    const line = /shadePos\.xyz -= away \* \(viewmodelShade \* inversesqrt\(max\(dot\(away, away\), 1e-20\)\)\);/;
    srcMatch(part, line);
    const s = Math.SQRT1_2, perUnit = 1 / 4096; // light falling at 45 degrees along x and down z; the map's depth over 4096 units
    const right = [0, 1, 0], up = [s, 0, s], away = [s * perUnit, 0, -s * perUnit];
    const dot = (a: number[], b: number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
    const hand = [30, -8, 110], k = 80 / Math.sqrt(Math.max(dot(away, away), 1e-20));
    const moved = hand.map((v, i) => v - away[i]! * k);
    for (const axis of [right, up]) assert.ok(Math.abs(dot(moved, axis) - dot(hand, axis)) < 1e-9);
    assert.ok(Math.abs((dot(hand, away) - dot(moved, away)) * 4096 - 80) < 1e-6);
  }
});
