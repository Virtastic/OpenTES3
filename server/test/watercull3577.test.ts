// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3577, ?watercull=0: outdoors the water's mirror and its refraction were drawn in every frame, also with no water in
// view: the test for it was added behind the node's own cull callback, which never calls the next one. Checks: the exact
// test of a level rectangle against the picture and the answer that holds for its own frame only (terrain/watercull.hpp),
// both compiled and run on the host; that both pictures ask, and nothing else that is drawn to a texture; the page's
// waterPics=. That the page writes the setting is in outdoorlooks.test.ts. That nothing flashes is for the eye: s2009,
// look watercull; the draws saved are on [telemetry].
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { pageFn } from './pagecut';
import { srcMatch, srcNoMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const ROOT = join(import.meta.dirname, '..', '..'), OMW = join(ROOT, 'openmw'), PAGE = join(ROOT, 'play', 'index.html');
const read = (...p: string[]) => readFileSync(join(OMW, ...p), 'utf8');
const opts = existsSync(join(OMW, 'components')) ? {} : { skip: 'openmw/ is not part of the server image' };
const page = existsSync(PAGE) ? {} : { skip: 'play/ is not part of the server image' };

test('the exact test never misses water that shows, and says no where asking plane by plane says yes; an answer holds for its frame', opts, (t) => {
  const cxx = process.env['CXX'] || 'c++';
  if (spawnSync(cxx, ['--version']).status !== 0) return t.skip('no host C++ compiler');
  const dir = tmpDir('watercull-'), file = join(dir, 't.cpp'), exe = join(dir, 't');
  writeFileSync(file, `#include "${join(OMW, 'components', 'terrain', 'watercull.hpp')}"
#include <cmath>
#include <cstdio>
#include <limits>
#include <random>
#include <vector>
using namespace Terrain::WaterCull;
using P = std::array<double, 4>;
struct V { double x, y, z; };
static double dot(V a, V b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
// the six planes of a picture 90 degrees wide and 60 high; yaw 0 = north, pitch > 0 looks down
static std::vector<P> picture(V eye, double yaw, double pitch, double farAway) {
  const double d = std::acos(-1.0) / 180, h = 45 * d, v = 30 * d;
  yaw *= d; pitch *= d;
  const V f{ std::sin(yaw) * std::cos(pitch), std::cos(yaw) * std::cos(pitch), -std::sin(pitch) }, r{ std::cos(yaw), -std::sin(yaw), 0 };
  const V u{ r.y * f.z - r.z * f.y, r.z * f.x - r.x * f.z, r.x * f.y - r.y * f.x };
  auto plane = [&](V a, double ka, V b, double kb, double at) {
    const V n{ a.x * ka + b.x * kb, a.y * ka + b.y * kb, a.z * ka + b.z * kb };
    return P{ n.x, n.y, n.z, at - dot(n, eye) };
  };
  return { plane(f, std::sin(h), r, std::cos(h), 0), plane(f, std::sin(h), r, -std::cos(h), 0), plane(f, std::sin(v), u, std::cos(v), 0),
    plane(f, std::sin(v), u, -std::cos(v), 0), plane(f, 1, r, 0, -1), plane(f, -1, r, 0, farAway) };
}
static double inside(const std::vector<P>& planes, double x, double y, double z) {
  double least = 1e30;
  for (auto& p : planes) least = std::min(least, p[0] * x + p[1] * y + p[2] * z + p[3]);
  return least;
}
static bool loose(const std::vector<P>& planes, double x0, double y0, double x1, double y1, double z) {
  for (auto& p : planes) {
    double best = -1e30;
    for (double x : { x0, x1 }) for (double y : { y0, y1 }) best = std::max(best, p[0] * x + p[1] * y + p[2] * z + p[3]);
    if (best < 0) return false;
  }
  return true;
}
int main() {
  const V eye{ 0, 0, 300 };
  const auto level = picture(eye, 0, 0, 16384);
  auto say = [](const char* n, bool b) { std::printf("%s %d\\n", n, b); };
  say("ahead", rectangleInView(level, -500, 3000, 500, 4000, -1));
  say("behind", rectangleInView(level, -500, -4000, 500, -3000, -1));
  say("all-round", rectangleInView(level, -50000, -50000, 50000, 50000, -1));
  say("under-the-feet", rectangleInView(level, -200, -200, 200, 200, -1)); // below the lower edge of the picture
  say("looking-down", rectangleInView(picture(eye, 0, 60, 16384), -200, -200, 200, 200, -1));
  say("from-high-up", rectangleInView(picture({ 0, 0, 3000 }, 0, 6, 16384), -500, 9000, 500, 9500, -1));
  say("too-far", rectangleInView(level, -500, 17000, 500, 18000, -1));
  say("ten-beside", rectangleInView(level, -500, 16394, 500, 18000, -1)); // in doubt: drawn
  say("up-in-the-sky", rectangleInView(picture(eye, 0, -45, 16384), -50000, -50000, 50000, 50000, -1));
  say("no-number", rectangleInView(level, std::numeric_limits<double>::quiet_NaN(), 0, 1, 1, -1));
  say("many-planes", rectangleInView(std::vector<P>(13, P{ 0, 0, 1, -1e9 }), 0, 0, 1, 1, -1));

  std::mt19937 rng(3577);
  auto any = [&](double a, double b) { return std::uniform_real_distribution<double>(a, b)(rng); };
  int missed = 0, shows = 0, looseOnly = 0, wrong = 0;
  for (int i = 0; i < 4000; ++i) {
    const V e{ any(-9000, 9000), any(-9000, 9000), any(0, 3000) };
    const auto planes = picture(e, any(0, 360), any(-40, 60), any(4000, 30000));
    const double x0 = any(-20000, 20000), y0 = any(-20000, 20000), x1 = x0 + any(100, 8192), y1 = y0 + any(100, 8192);
    double best = -1e30;
    for (int a = 0; a <= 60; ++a) for (int b = 0; b <= 60; ++b)
      best = std::max(best, inside(planes, x0 + (x1 - x0) * a / 60, y0 + (y1 - y0) * b / 60, -1));
    const bool got = rectangleInView(planes, x0, y0, x1, y1, -1);
    shows += best >= 0;
    missed += best >= 0 && !got;
    looseOnly += !got && loose(planes, x0, y0, x1, y1, -1);
    wrong += got && best < -sSlack - 200; // the samples lie at most 137 apart in each direction
  }
  std::printf("random %d %d %d %d\\n", missed, shows > 500, looseOnly > 20, wrong);

  Sight s;
  std::printf("sight %d", s.mayBeSeen(7)); // nobody asked yet
  s.say(7, false); std::printf(" %d %d", s.mayBeSeen(7), s.mayBeSeen(8)); // the next frame, before the land was asked
  s.say(8, true); std::printf(" %d", s.mayBeSeen(8));
  s.say(8, false); std::printf(" %d", s.mayBeSeen(8)); // a second view in one frame
  s.say(9, false); std::printf(" %d\\n", s.mayBeSeen(9));
}
`);
  const cc = spawnSync(cxx, ['-std=c++17', '-Wall', '-Werror', '-o', exe, file], { encoding: 'utf8' });
  assert.equal(cc.status, 0, cc.stderr);
  assert.deepEqual(spawnSync(exe, [], { encoding: 'utf8' }).stdout.trim().split('\n'), ['ahead 1', 'behind 0', 'all-round 1', 'under-the-feet 0', 'looking-down 1',
    'from-high-up 1', 'too-far 0', 'ten-beside 1', 'up-in-the-sky 0', 'no-number 1', 'many-planes 1', 'random 0 1 1 0', 'sight 1 0 1 1 1 0']);
});

test('the mirror and the refraction ask before they are drawn, and no other picture does', opts, () => {
  const rtt = read('components', 'sceneutil', 'rtt.cpp'), water = read('apps', 'openmw', 'mwrender', 'water.cpp');
  srcMatch(rtt, /if \(frameNumber > vdd->mFrameNumber && !isNeeded\(frameNumber\)\)\s*return;/);
  srcMatch(read('components', 'sceneutil', 'rtt.hpp'), /virtual bool isNeeded\(unsigned int frameNumber\) \{ return true; \}/);
  srcMatch(water, /const bool needed = mFresh > 0 \|\| !Settings::water\(\)\.mWebSkipUnseen \|\| !mSight\s*\|\| mSight->getSight\(\)\.mayBeSeen\(frameNumber\);/);
  for (const name of ['Refraction', 'Reflection']) {
    srcMatch(water, new RegExp(`class ${name} : public WaterPicture\\n`));
    srcMatch(water, new RegExp(`m${name}->setSight\\(mCullCallback\\);`), `${name}: made anew, it knows whom to ask`);
    srcMatch(water, new RegExp(`m${name}->setSight\\(callback\\);`));
    srcNoMatch(water, new RegExp(`m${name}->addCullCallback`), 'behind the node\'s own callback it is never called');
  }
  for (const f of ['characterpreview.cpp', 'localmap.cpp', 'sky.cpp', 'globalmap.cpp']) srcNoMatch(read('apps', 'openmw', 'mwrender', f), /isNeeded|WaterPicture/, f);
  srcMatch(read('files', 'settings-default.cfg'), /\nweb skip unseen pictures = true\n/);
});

test('the land answers in every frame it is culled in for the eye: under water, over an unknown place and past the edge of the world the pictures are drawn', opts, () => {
  const land = read('components', 'terrain', 'quadtreeworld.cpp');
  srcMatch(land, /if \(cv->getEyePoint\(\)\.z\(\) <= highZ \|\| outofworld\)\s*\{\s*callback->setLowZ\(-std::numeric_limits<float>::max\(\)\);\s*callback->getSight\(\)\.say\(frame, true\);\s*return;/);
  srcMatch(land, /bool seen = highZ > -1\.f;/);
  srcMatch(land, /seen = seen \|\| WaterCull::rectangleInView\([^;]*highZ\);\s*if \(cv->isCulled\(bb\)\)\s*continue;/, 'the slack counts for the land too');
  srcMatch(read('components', 'terrain', 'chunkmanager.cpp'), /setupWaterBoundingBox\(-1, /, 'the level the boxes are made for');
  srcMatch(land, /callback->getSight\(\)\.say\(frame, seen \|\| waterWithoutLand\(planes, highZ\)\);/);
  srcMatch(land, /if \(!\(reach <= 16\.f\)[^\n]*\)\s*return true;/);
  // the water hangs behind the land, or the answer would always be the last frame's and nothing be saved
  const rm = read('apps', 'openmw', 'mwrender', 'renderingmanager.cpp');
  assert.ok(rm.indexOf('mTerrain = chunkMgr.mTerrain.get();') > 0 && rm.indexOf('mTerrain = chunkMgr.mTerrain.get();') < rm.indexOf('mWater = std::make_unique<Water>('));
});

test('waterPics= on [telemetry]: drawn and left out in this window', page, () => {
  const html = readFileSync(PAGE, 'utf8');
  const f = new Function(`${pageFn(html, 'omwWaterPicsTelemetry')}\nreturn omwWaterPicsTelemetry;`)() as (a: unknown, b: unknown) => string;
  assert.equal(f({ drawn: 10, skipped: 100 }, { drawn: 22, skipped: 688 }), ' waterPics=12/588');
  for (const [a, b] of [[null, { drawn: 1, skipped: 1 }], [{ drawn: 1, skipped: 1 }, null], [{ drawn: 5, skipped: 5 }, { drawn: 5, skipped: 5 }], [{ drawn: 50, skipped: 5 }, { drawn: 5, skipped: 5 }]]) assert.equal(f(a, b), '');
});
