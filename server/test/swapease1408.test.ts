// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1408 (?swapease=1): a banner or a silt strider jumped in the frame its cell came into the active grid or went out: far away
// it stands in the pose of its file, near by it is in the middle of its movement. mwrender/gridease.hpp says how much of the
// movement is shown. It runs on the host along walks, with the grid following as Scene::getNewGridCenter has it. How it looks is
// for the eye: s2009, look swapease, a film. Skips without openmw/ or a host compiler.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { srcMatch } from './srcassert';
import { tmpDir } from './tmpdirs';

const OMW = join(import.meta.dirname, '..', '..', 'openmw');
const CXX = process.env.CXX || 'g++';
const engine = existsSync(OMW) ? {} : { skip: 'openmw/ is not part of the server image' };
const host = !existsSync(OMW) ? engine : spawnSync(CXX, ['--version']).status === 0 ? {} : { skip: `no host C++ compiler (${CXX})` };
const read = (...p: string[]): string => readFileSync(join(OMW, ...p), 'utf8');

const DRIVER = `
#include "gridease.hpp"
#include <cstdio>
using namespace MWRender::GridEase;
static int failed = 0;
#define CHECK(c) do { if (!(c)) { ++failed; std::printf("line %d: %s\\n", __LINE__, #c); } } while (0)

// One axis. The grid follows as Scene::getNewGridCenter does.
struct Walk
{
    int mMiddle;
    float mPlayer;
    double mTime = 0;
    void to(float x)
    {
        mPlayer = x;
        if (std::abs(x - (mMiddle + 0.5f) * sCell) > sCell / 2 + sThreshold)
            mMiddle = static_cast<int>(std::floor(x / sCell));
    }
};
struct Banner
{
    float mX;
    bool mLive = false, mCame = false;
    double mStart = 0;
    float mShown = 0; // a paged copy shows none of its movement
};

int main()
{
    const float fps = 30.f, speeds[] = { 150.f, 400.f, 1500.f };
    float worstIn = 0, worstOut = 0, worstStep = 0;
    int in = 0, out = 0;
    for (const float speed : speeds)
    {
        Walk walk{ 0, 4096.f };
        Banner banners[] = { { 8192 * 2 + 10 }, { 8192 * 2 + 5000 }, { 8192 * 3 - 10 }, { 8192 * 4 + 1 }, { -10 }, { -8000 }, { 4000 }, { 9000 } };
        // Out four cells, back past the start, and to and fro over a border in between.
        const float stops[] = { 8192 * 4.f, 8192 * 1.5f, 8192 * 2.7f, -8192 * 2.f, 4096.f };
        for (Banner& b : banners) // the start: everything near is live and has long moved
        {
            const int cells = static_cast<int>(std::floor(b.mX / sCell)) - walk.mMiddle;
            b.mLive = std::abs(cells) <= sRadius;
            b.mShown = staying(cells, walk.mPlayer - (walk.mMiddle + 0.5f) * sCell);
            CHECK(b.mShown == (b.mLive ? 1.f : 0.f));
        }
        for (const float stop : stops)
            while (std::abs(stop - walk.mPlayer) > speed / fps)
            {
                walk.mTime += 1 / fps;
                walk.to(walk.mPlayer + (stop > walk.mPlayer ? speed : -speed) / fps);
                for (Banner& b : banners)
                {
                    const int cells = static_cast<int>(std::floor(b.mX / sCell)) - walk.mMiddle;
                    const bool live = std::abs(cells) <= sRadius;
                    float shown = 0;
                    if (live)
                    {
                        if (!b.mLive)
                        {
                            b.mCame = cameWithItsCell(b.mX - walk.mPlayer, 0);
                            CHECK(b.mCame); // on foot nothing comes in any nearer
                            b.mStart = walk.mTime;
                        }
                        const float staysFor = staying(cells, walk.mPlayer - (walk.mMiddle + 0.5f) * sCell);
                        shown = std::min(b.mCame ? coming(walk.mTime - b.mStart) : 1.f, staysFor);
                        if (std::abs(b.mX - walk.mPlayer) < 4096)
                            CHECK(shown == 1.f || walk.mTime - b.mStart < sSeconds);
                    }
                    if (live && !b.mLive) { ++in; worstIn = std::max(worstIn, shown); }
                    if (!live && b.mLive) { ++out; worstOut = std::max(worstOut, b.mShown); }
                    worstStep = std::max(worstStep, std::abs(shown - b.mShown));
                    b.mShown = shown;
                    b.mLive = live;
                }
            }
    }
    std::printf("in %d out %d worstIn %.4f worstOut %.4f worstStep %.4f\\n", in, out, worstIn, worstOut, worstStep);
    CHECK(in > 10 && out > 10);
    CHECK(worstIn == 0.f);
    CHECK(worstOut < 0.01f); // one frame of 1500 units a second before the border
    CHECK(worstStep < 0.08f); // nowhere a jump: the fastest is 1500 units a second through the strip of 1024

    CHECK(coming(0) == 0.f && coming(1) == 0.5f && coming(2) == 1.f && coming(500) == 1.f);
    CHECK(staying(0, 5000) == 1.f && staying(2, 0) == 0.f && staying(-2, 0) == 0.f);
    CHECK(staying(1, -5120) == 0.f && staying(1, -4096) == 1.f && staying(1, 5120) == 1.f);
    CHECK(staying(-1, 5120) == 0.f && staying(-1, 4096) == 1.f && staying(-1, 6000) == 0.f);
    CHECK(!cameWithItsCell(3000, -5000) && cameWithItsCell(100, -7168));

    for (const char* cloth : { "meshes/x/ex_v_ban_hlaalu_01.nif", "meshes/x/ex_v_banner_01.nif", "meshes/f/furn_banner_temple_01.nif", "meshes/f/xfurn_bannerd_goods_01.nif", "meshes/f/act_banner_tel_mora.nif", "meshes/f/xfurn_imp_flag_01.nif", "meshes/f/furn_redoran_flag_01.nif", "meshes/r/siltstrider.nif", "meshes/r/xsiltstrider.nif" })
        CHECK(isCloth(cloth));
    for (const char* other : { "meshes/x/ex_siltstrider_01.nif", "meshes/x/ex_de_shack_windmill.nif", "meshes/banner/crate.nif", "meshes/m/misc_com_redware_flagon.nif", "" })
        CHECK(!isCloth(other));
    return failed;
}`;

test('no movement in the frame a cell comes in or goes out, all of it two seconds later, and never a step in between', host, () => {
  const dir = tmpDir('omw-swapease-'), src = join(dir, 'a.cpp'), exe = join(dir, 'a');
  writeFileSync(src, DRIVER);
  const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-Wno-missing-field-initializers', '-I', join(OMW, 'apps', 'openmw', 'mwrender'), '-o', exe, src], { encoding: 'utf8' });
  assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
  const run = spawnSync(exe, [], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout.slice(0, 2000));
});

test('the engine: off by default, only cloth and striders outdoors where there are paged copies, and with the grid the scene has', engine, () => {
  const anim = read('apps', 'openmw', 'mwrender', 'animation.cpp');
  srcMatch(anim, /mObjectPagingEaseMotion && Settings::terrain\(\)\.mObjectPaging\s*&& Settings::terrain\(\)\.mDistantTerrain && GridEase::isCloth\(model\) && ptr\.getCell\(\)->isExterior\(\)\)\s*mObjectRoot->addUpdateCallback\(\s*new EaseToFilePose\(/);
  srcMatch(anim, /void operator\(\)\(osg::Node\* node, osg::NodeVisitor\* nv\)\s*\{\s*traverse\(node, nv\);\s*const float share = shown\(/, 'after the parts have moved');
  srcMatch(anim, /return std::min\(\{ GridEase::coming\(now - mStart\), staying\(0\), staying\(1\) \}\);/);
  srcMatch(read('files', 'settings-default.cfg'), /^object paging ease motion = false$/m);
  // The numbers the rule has from elsewhere.
  const scene = read('apps', 'openmw', 'mwworld', 'scene.cpp'), sizes = read('components', 'misc', 'constants.hpp');
  srcMatch(scene, /mCellLoadingThreshold\(1024\.f\)/);
  srcMatch(scene, /const float maxDistance = cellSize \/ 2 \+ mCellLoadingThreshold;/);
  srcMatch(sizes, /constexpr int CellSizeInUnits = 8192;/);
  srcMatch(sizes, /constexpr int CellGridRadius = 1;/);
});

test('the film is taken while the player still runs', async (t) => {
  const file = join(OMW, '..', 'wasm-build', 'outdoor-looks.mjs');
  if (!existsSync(file)) return t.skip('wasm-build/ is not part of the server image');
  const { LOOKS } = await import(file);
  for (const s of LOOKS.swapease.scenes) assert.ok(s.run >= 1500 + 2000 + 1000 * s.clip, `${s.name}: runs for ${s.run} ms, but the film ends later`); // 1.5 s of start, some 2 for the picture
  for (const s of LOOKS.swapease.scenes) assert.ok(s.swapAt < s.least, `${s.name}: a run that ends before the swap would pass`);
});
