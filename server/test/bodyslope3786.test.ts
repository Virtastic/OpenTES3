// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3786: the dead, and beasts on four legs or more, lie and stand along the ground ([Game] web body slope, ?bodyslope=1, off), in
// the picture alone: what counts as a slope, how it is eased, who it is for, and that nothing but the drawn body is turned.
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

test('the ground under a body, and who lies along it (host c++)', opts, (t) => {
  const dir = tmpDir('omw-bodyslope-'), src = join(dir, 's.cpp'), exe = join(dir, 's');
  writeFileSync(src, `#include "${join(APP, 'mwmp', 'bodyslope.hpp')}"
#include <cstdio>
using namespace MWMP;
static Ground at(float h) { return { true, h }; }
static void say(Slope s) { std::printf("%.2f/%.2f ", s.mEast + 0.f, s.mNorth + 0.f); }
int main() {
  const Ground none;
  say(slopeUnder(at(0), at(18), at(-18), at(0), at(0), 48));      // up to the east
  say(slopeUnder(at(10), at(10), at(10), at(-8), at(28), 48));    // up to the south, whatever the height
  say(slopeUnder(at(0), at(16), at(0), at(0), at(0), 48));        // a stair beside it: a little
  say(slopeUnder(at(0), at(40), at(0), at(0), at(0), 48));        // a crate beside it: no slope
  say(slopeUnder(at(0), none, at(-10), at(5), at(-5), 48));       // the edge of a bridge to the east, a slope along it
  say(slopeUnder(none, at(18), at(-18), at(0), at(0), 48));       // nothing under the feet
  say(slopeUnder(at(0), at(48), at(-48), at(0), at(0), 48));      // 45 degrees: 30 at most
  Slope s; const Slope to{ 0.3f, -0.2f }; int n = 0; bool soon = false;
  while((s.mEast != to.mEast || s.mNorth != to.mNorth) && n < 99) { s = easeSlope(s, to, 1.f / 60); if(++n == 12) soon = s.mEast > 0.28f; }
  std::printf("%d %d %d ", soon, n < 30, Slope{}.level() && !to.level());
  std::printf("%.0f %.0f %.0f ", slopeReach(29, 28, 66), slopeReach(5, 5, 5), slopeReach(200, 90, 90));
  const char* on[] = { "r\\\\Rust rat.NIF", "meshes/r/wolf_black.nif", "R\\\\NixHound.nif", "r/cavemudcrab.nif", "r\\\\Kwama Worker.NIF" };
  const char* off[] = { "r\\\\Guar.nif", "r/cliffracer.nif", "r/slaughterfish.nif", "r/wolf_blackish.nif", "r\\\\Fabricant.NIF", "r/skeleton.nif", "", "nif" };
  for(auto m : on) std::printf("%d", walksOnAllFours(m));
  for(auto m : off) std::printf("%d", walksOnAllFours(m));
}\n`);
  const cc = spawnSync(process.env['CXX'] || 'c++', ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-o', exe, src], { encoding: 'utf8' });
  if (cc.error) return t.skip('no host C++ compiler');
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
  const got = spawnSync(exe, [], { encoding: 'utf8' }).stdout.replaceAll('-0.00', '0.00').trim().split(' ');
  assert.deepEqual(got, ['0.38/0.00', '0.00/-0.38', '0.17/0.00', '0.00/0.00', '0.00/0.10', '0.00/0.00', '0.58/0.00', '1', '1', '1', '46', '32', '96', '1111100000000']);
});

test('the engine: only the drawn body is turned, about its feet; the simulator and the living two-legged are left alone', opts, () => {
  const anim = read('mwrender', 'animation.cpp'), ch = read('mwmechanics', 'character.cpp');
  const at = ch.indexOf('bool CharacterController::lookForGround()'), fn = ch.slice(at, ch.indexOf('void CharacterController::updateHeadTracking('));
  assert.ok(at > 0 && fn.length > 1000 && fn.length < 6000, 'both functions are where they were');
  assert.ok(!/queueMovement|rotateObject|moveObject|setPosition|setAttitude|setRotation/.test(fn), 'nothing of the body itself is written');
  srcMatch(fn, /CollisionType_World \| MWPhysics::CollisionType_HeightMap\)/); // no other body is ground
  srcMatch(ch, /if \(Settings::game\(\)\.mWebBodySlope && cls\.isActor\(\)\)\s*lieAlongGround\(duration\);/);
  srcMatch(anim, /if \(mObjectRoot == nullptr \|\| \(mGroundTilt == nullptr && tilt\.zeroRotation\(\)\)\)\s*return;/); // no new node for who never needs one
  srcMatch(anim, /if \(mGroundTilt != nullptr\)\s*mInsert->removeChild\(mGroundTilt\);/);
  // What one points at is found in the drawn scene, so a click follows the body.
  srcMatch(read('mwworld', 'worldimp.cpp'), /MWWorld::Ptr World::getFocusObject\([\s\S]{0,1500}?mRendering->castCameraToViewportRay\(/);
});

test('the page: on (the maintainer, 2026-12-27), off by request; the simulator reads the default', opts, () => {
  assert.match(readFileSync(join(REPO, 'openmw', 'files', 'settings-default.cfg'), 'utf8'), /^web body slope = false$/m);
  assert.equal(bootPage('?stream&bodyslope=0').cfg.get('Game/web body slope'), undefined);
  assert.equal(bootPage('?stream').cfg.get('Game/web body slope'), 'true');
});
