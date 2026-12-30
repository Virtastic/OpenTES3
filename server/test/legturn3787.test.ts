// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3787: legs go where the body goes when somebody runs at an angle ([Game] web leg turn, ?legturn=1, off), in the picture
// alone: how far they turn, how they get there, and that the way the body goes does not hear of it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { bootPage } from './outdoorpage';
import { tmpDir } from './tmpdirs';

const REPO = join(import.meta.dirname, '..', '..'), APP = join(REPO, 'openmw', 'apps', 'openmw');
const opts = existsSync(APP) && existsSync(join(REPO, 'play', 'index.html')) ? {} : { skip: 'the engine and the page are not part of the server image' };
const read = (...p: string[]): string => readFileSync(join(APP, ...p), 'utf8');

test('how far and how fast the legs turn (host c++)', opts, (t) => {
  const dir = tmpDir('omw-legturn-'), src = join(dir, 'l.cpp'), exe = join(dir, 'l');
  writeFileSync(src, `#include "${join(APP, 'mwmp', 'legturn.hpp')}"
#include <cstdio>
int main(){ using namespace MWMP; const float deg = 57.29578f;
  // side, ahead, strafing: straight, right, left, at the limit, past it, backwards both ways, steering by a little, the step to the side, standing
  const float w[][3] = {{0,1,0},{1,1,0},{-1,1,0},{2,1,0},{2.1f,1,0},{0,-1,0},{1,-1,0},{-1,-1,0},{0.1f,1,0},{1,1,1},{0,0,0}};
  for(auto& v : w) std::printf("%.0f ", legTurn(v[0], v[1], v[2] != 0) * deg + 0.f);
  float a = 0; int n = 0; while(a != 1.f && n < 99) { a = easeTurn(a, 1.f, 1.f / 60); ++n; }
  std::printf("%d %d %d\\n", n, easeTurn(1.f, -1.f, 0.f) == 1.f, easeTurn(1.f, 0.f, 1.f) == 0.f); }\n`);
  const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-o', exe, src], { encoding: 'utf8' });
  if (cc.error) return t.skip('no host C++ compiler');
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
  const got = spawnSync(exe, [], { encoding: 'utf8' }).stdout.trim().split(' ').map(Number);
  // To the left is up, as the engine counts. Backwards to the right the hips turn left: the feet go back along that line.
  assert.deepEqual(got.map((x) => x + 0), [0, -45, 45, -63, 0, 0, 45, -45, 0, 0, 0, 10, 1, 1]);
});

test('the engine: the picture turns, the way does not, and nobody turns who aims, swims, jumps or is hit', opts, () => {
  const anim = read('mwrender', 'animation.cpp'), ch = read('mwmechanics', 'character.cpp');
  srcMatch(anim, /const float legs = mLegsYawRadians \+ mPictureLegsYaw;/);
  srcMatch(anim, /movement = osg::Quat\(mLegsYawRadians, osg::Vec3f\(0, 0, 1\)\) \* movement;/);
  srcMatch(anim, /const float chest = mUpperBodyYawRadians \+ mPictureChestYaw;\s*float yaw = chest - yawOffset;/);
  const dir = ch.slice(ch.indexOf('float CharacterController::getAnimationMovementDirection()'), ch.indexOf('void CharacterController::turnLegs('));
  assert.ok(dir.length > 500 && !/mLegTurn|mPicture/.test(dir), 'the direction of the way does not read the picture');
  srcMatch(ch, /if \(Settings::game\(\)\.mWebLegTurn && cls\.isNpc\(\)\)\s*\{/);
  for (const not of ['!turnToMovementDirection', '!isFirstPersonPlayer', '!inwater', '!flying', '!aims', 'mHitState == CharState_None', 'mJumpState == JumpState_None', '!cls.getNpcStats(mPtr).isWerewolf()'])
    assert.ok(/const bool turns = ([^;]*);/.exec(ch)?.[1]?.includes(not), not);
});

test('the page: on (the maintainer, 2026-12-27), off by request', opts, () => {
  assert.match(readFileSync(join(REPO, 'openmw', 'files', 'settings-default.cfg'), 'utf8'), /^web leg turn = false$/m);
  assert.equal(bootPage('?stream&legturn=0').cfg.get('Game/web leg turn'), undefined);
  const on = bootPage('?stream').cfg;
  assert.equal(on.get('Game/web leg turn'), 'true');
  assert.equal(on.get('Game/turn to movement direction'), undefined, 'the setting that slows and turns the player stays off');
});
