// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2590: the walk of the main scene in MWShadowTechnique::cull for the WebGPU engine rebuild. The class is cut out of the
// C++ file and run on the host against stand-ins for OSG and for wgen.hpp's hooks (the syntax gate compiles it with the real
// ones). Its four places are read in the source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const DIR = join(import.meta.dirname, '..', '..', 'openmw', 'components', 'sceneutil');
const CPP = join(DIR, 'mwshadowtechnique.cpp');
const CXX = process.env.CXX || 'c++';
const have = existsSync(CPP);
const src = have ? readFileSync(CPP, 'utf8') : '';
const noSource = { skip: have ? false : 'openmw/ is not part of the server image' };
const noCompiler = { skip: !have ? 'openmw/ is not part of the server image'
  : spawnSync(CXX, ['--version']).status !== 0 ? `no host C++ compiler (${CXX})` : false };

test('OT3-2590: every walk of the main scene is a MainSceneWalk, ended once', noSource, () => {
  const cull = src.slice(src.indexOf('void MWShadowTechnique::cull(osgUtil::CullVisitor& cv)'));
  const body = cull.slice(0, cull.indexOf('\n}\n'));
  const count = (s: string) => body.split(s).length - 1;
  assert.equal(count('osg::Group::traverse(cv);'), 3);
  assert.equal(body.match(/MainSceneWalk walk\(cv\);[^\n]*\n\s*_shadowedScene->osg::Group::traverse\(cv\);\s*walk\.end\(false\);/g)?.length, 3);
  assert.equal(count('MainSceneWalk walk(cv);'), 4);
  assert.equal(count('walk.end('), 4);
  // the range is widened before anything reads it: OSG's near plane, the bench's held range, the frustum of the maps
  srcMatch(body, /MainSceneWalk walk\(cv\);[^\n]*\n\s*cullShadowReceivingScene\(&cv\);\s*cv\.popStateSet\(\);[\s\S]{0,200}?walk\.end\(cv\.getComputeNearFarMode\(\) != osg::CullSettings::DO_NOT_COMPUTE_NEAR_FAR\);[\s\S]*?cv\.computeNearPlane\(\);[\s\S]*?sWebHeldNear = cv\.getCalculatedNearPlane\(\);[\s\S]*?Frustum frustum\(&cv/);
});

const HOST = String.raw`
#include <cfloat>
#include <cstdio>
#include <string>
namespace osg {
    class Node { public: typedef unsigned int NodeMask; };
    struct Camera { std::string name; const std::string& getName() const { return name; } };
    template <typename T> T minimum(T a, T b) { return a < b ? a : b; }
    template <typename T> T maximum(T a, T b) { return a > b ? a : b; }
}
namespace osgUtil {
    class CullVisitor {
    public:
        unsigned int mask = 0xffffffffu; double zn = FLT_MAX, zf = -FLT_MAX; osg::Camera* camera = nullptr;
        unsigned int getTraversalMask() const { return mask; }
        void setTraversalMask(unsigned int m) { mask = m; }
        osg::Camera* getCurrentCamera() { return camera; }
        double getCalculatedNearPlane() const { return zn; }
        double getCalculatedFarPlane() const { return zf; }
        void setCalculatedNearPlane(double v) { zn = v; }
        void setCalculatedFarPlane(double v) { zf = v; }
    };
}
namespace Constants { const std::string SceneCamera = "SceneCam"; }
namespace WGen {
    struct DepthRange { double mNear = 1, mFar = 0; bool empty() const { return mFar < mNear; } };
    struct Hooks {
        unsigned int claimed = 1u << 21, maskInTest = 0; int tests = 0; bool follow = false; DepthRange range;
        unsigned int claimedMask() const { return claimed; }
        DepthRange viewTest(osgUtil::CullVisitor& cv, bool f) { ++tests; follow = f; maskInTest = cv.mask; return range; }
    };
    Hooks* sHooks = nullptr;
    Hooks* hooks() { return sHooks; }
}
CLASS
int bad = 0;
void is(bool ok, const char* what) { if (!ok) { ++bad; std::printf("FAIL %s\n", what); } }
int main() {
    osg::Camera scene{ "SceneCam" }, map{ "LocalMap" };
    WGen::Hooks path;
    auto run = [&](osg::Camera* camera, bool follow, double zn, double zf, unsigned int& walked) {
        osgUtil::CullVisitor cv; cv.camera = camera; cv.mask = 0x00ffffffu; cv.zn = zn; cv.zf = zf;
        MainSceneWalk walk(cv); walked = cv.mask; walk.end(follow); is(cv.mask == 0x00ffffffu, "mask back"); return cv; };
    unsigned int walked = 0;
    auto cv = run(&scene, true, 10, 500, walked);
    is(walked == 0x00ffffffu && cv.zn == 10 && cv.zf == 500 && path.tests == 0, "switch off: as today");
    WGen::sHooks = &path;
    path.range = { 4, 900 };
    cv = run(&scene, true, 10, 500, walked);
    is(walked == (0x00ffffffu & ~(1u << 21)), "the bit is off in the walk");
    is(path.tests == 1 && path.follow && path.maskInTest == 0x00ffffffu, "one test, with the camera's own mask");
    is(cv.zn == 4 && cv.zf == 900, "widened both ways");
    path.range = { 20, 300 };
    cv = run(&scene, true, 10, 500, walked);
    is(cv.zn == 10 && cv.zf == 500, "never narrowed");
    path.range = { -30, 40 };
    cv = run(&scene, true, FLT_MAX, -FLT_MAX, walked);
    is(cv.zn == -30 && cv.zf == 40, "OSG saw nothing: the new path's boxes alone");
    path.range = WGen::DepthRange();
    cv = run(&scene, true, FLT_MAX, -FLT_MAX, walked);
    is(cv.zn == FLT_MAX && cv.zf == -FLT_MAX, "nobody saw anything: as OSG leaves it");
    path.range = { 4, 900 }; path.tests = 0;
    cv = run(&scene, false, 10, 500, walked);
    is(path.tests == 1 && !path.follow && cv.zn == 10 && cv.zf == 500, "no maps: tested, range left alone");
    path.tests = 0;
    cv = run(&map, true, 10, 500, walked);
    is(walked == 0x00ffffffu && path.tests == 0 && cv.zf == 500, "another camera");
    cv = run(nullptr, true, 10, 500, walked);
    is(walked == 0x00ffffffu && path.tests == 0, "no camera");
    path.claimed = 0;
    cv = run(&scene, true, 10, 500, walked);
    is(walked == 0x00ffffffu && path.tests == 1, "nothing claimed: still asked");
    std::printf("%d failed\n", bad);
    return bad != 0;
}
`;

test('OT3-2590: the walk leaves out the claimed bit and widens the range, for the scene camera alone', noCompiler, () => {
  const cls = /^class MainSceneWalk[\s\S]*?^};/m.exec(src)?.[0];
  assert.ok(cls, 'class MainSceneWalk not found');
  const dir = tmpDir('omw-wgenwalk-');
  try {
    const exe = join(dir, 'walk');
    writeFileSync(join(dir, 'walk.cpp'), HOST.replace('CLASS', () => cls));
    const cc = spawnSync(CXX, ['-std=c++20', '-O1', '-Wall', '-Wextra', '-Werror', '-o', exe, join(dir, 'walk.cpp')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, `compile failed:\n${(cc.stderr || '').slice(0, 3000)}`);
    const run = spawnSync(exe, [], { encoding: 'utf8', timeout: 20_000 });
    assert.equal(run.status, 0, (run.stdout || '').slice(0, 2000));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
