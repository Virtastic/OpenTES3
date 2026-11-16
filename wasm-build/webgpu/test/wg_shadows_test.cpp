// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-251 (WG9): cascade split math, the web stabilisation (pow2 + per-key grow-only latch +
// texel snap + world-up basis), the shadow depth format and its memory, and the reversed-Z
// decision's precision evidence.

#include "../wg_shadows.hpp"
#include "check.hpp"

#include <set>

using namespace omw::wg::shadows;

static void splits()
{
    // One cascade covers the whole range.
    CascadeRange one = cascadeRange(1.0, 1000.0, 0, 1, 0.5, 0.0);
    CHECK_NEAR(one.nearDist, 1.0, 0.0);
    CHECK_NEAR(one.farDist, 1000.0, 0.0);
    // ratio 1: logarithmic (PSSM paper); ratio 0: uniform.
    CHECK_NEAR(splitDistance(1.0, 1000.0, 1, 3, 1.0, 0.0), 10.0, 1e-9);
    CHECK_NEAR(splitDistance(1.0, 1000.0, 2, 3, 1.0, 0.0), 100.0, 1e-9);
    CHECK_NEAR(splitDistance(1.0, 1000.0, 1, 3, 0.0, 0.0), 334.0, 1e-9);
    // Bias shifts every split; the blend is linear in ratio.
    CHECK_NEAR(splitDistance(1.0, 1000.0, 1, 3, 0.5, 2.0), 0.5 * 10.0 + 0.5 * 334.0 + 2.0, 1e-9);
    // Cascades tile [n, f] in order with no gaps (OpenMW defaults: 3 maps, ratio 0.5, bias 0).
    const double n = 1.0, f = 7168.0;
    double prev = n;
    for (int i = 0; i < 3; ++i)
    {
        CascadeRange r = cascadeRange(n, f, i, 3, 0.5, 0.0);
        CHECK_NEAR(r.nearDist, prev, 1e-9);
        CHECK(r.farDist > r.nearDist);
        prev = r.farDist;
    }
    CHECK_NEAR(prev, f, 0.0);
}

static void basis()
{
    // Perpendicular to the light and to world up, unit length, and it has no camera input.
    Vec3 l = normalize(Vec3{ 0.3, -0.4, -0.866 });
    Vec3 s = stableLightSide(l);
    CHECK_NEAR(dot(s, l), 0.0, 1e-12);
    CHECK_NEAR(s.z, 0.0, 1e-12);
    CHECK_NEAR(dot(s, s), 1.0, 1e-12);
    // Noon sun (light along -Z): falls back to +Y up instead of a zero vector.
    Vec3 noon = stableLightSide(Vec3{ 0.0, 0.0, -1.0 });
    CHECK_NEAR(dot(noon, noon), 1.0, 1e-12);
    CHECK_NEAR(noon.y, 0.0, 1e-12);
}

// The property that matters: a player standing still and turning the camera all the way round.
// The light-space frustum box changes size and wobbles in position every frame; the stabilised
// square must keep ONE texel size after the first frame and always sit on that texel grid, so the
// shadow raster never slides under the scene (no swim).
static void stabilisationUnderYaw()
{
    HalfLatch latch;
    int mainCam = 0, reflCam = 0;
    const double mapRes = 2048.0;
    std::set<double> texels, unlatchedTexels;
    double firstTexel = 0.0;
    for (int step = 0; step < 720; ++step)
    {
        const double yaw = step * 3.14159265358979323846 / 360.0;
        // Box extent swings between ~700 and ~1300 units (crosses the 1024 pow2 boundary) and its
        // centre drifts by fractions of a texel.
        const double w = 1000.0 + 300.0 * std::sin(yaw);
        const double h = 900.0 + 250.0 * std::cos(yaw * 1.3);
        const double cx = 1234.567 + 0.37 * std::sin(yaw * 3.0);
        const double cy = -987.654 + 0.21 * std::cos(yaw * 2.0);
        Square sq = stabilise(cx - w / 2, cx + w / 2, cy - h / 2, cy + h / 2, mapRes, latch, &mainCam);
        unlatchedTexels.insert(texelSize(pow2Half(0.5 * (w > h ? w : h)), mapRes));
        if (step == 0)
            firstTexel = sq.texel;
        if (step >= 180) // after the latch has seen the largest box of the sweep
            texels.insert(sq.texel);
        // Always on the grid: the left/bottom edge is a whole number of texels from the origin.
        const double gx = sq.xMin / sq.texel, gy = sq.yMin / sq.texel;
        CHECK_NEAR(gx, std::round(gx), 1e-6);
        CHECK_NEAR(gy, std::round(gy), 1e-6);
        // Square and covers the original box (widening only adds casters, never clips).
        CHECK_NEAR(sq.xMax - sq.xMin, sq.yMax - sq.yMin, 1e-9);
        CHECK(sq.xMin <= cx - w / 2 + sq.texel && sq.xMax >= cx + w / 2 - sq.texel);
    }
    CHECK(unlatchedTexels.size() > 1); // the sweep really crosses a pow2 boundary
    CHECK(texels.size() == 1);         // ... and the latch holds one texel size through it
    CHECK(*texels.begin() >= firstTexel);

    // Per-key: a reflection pass with a huge box must not inflate the main view's texel.
    const double mainTexel = *texels.begin();
    stabilise(-50000, 50000, -50000, 50000, mapRes, latch, &reflCam);
    Square again = stabilise(0, 1000, 0, 900, mapRes, latch, &mainCam);
    CHECK_NEAR(again.texel, mainTexel, 0.0);
    // pow2Half keeps the source's <= 0 guard.
    CHECK_NEAR(pow2Half(0.0), 1.0, 0.0);
    CHECK_NEAR(pow2Half(513.0), 1024.0, 0.0);
    CHECK_NEAR(texelSize(512.0, 0.0), 1.0, 0.0); // mapRes < 1 -> 1024
}

static void formats()
{
    CHECK(depthFormatFor(GL_DEPTH_COMPONENT24, false) == DepthFormat::Depth32Float); // the :557 web fix
    CHECK(depthFormatFor(GL_DEPTH_COMPONENT, false) == DepthFormat::Depth32Float);   // desktop unsized
    CHECK(depthFormatFor(GL_DEPTH_COMPONENT32F, false) == DepthFormat::Depth32Float);
    CHECK(depthFormatFor(GL_DEPTH_COMPONENT16, false) == DepthFormat::Depth16Unorm);
    CHECK(depthFormatFor(GL_DEPTH24_STENCIL8, true) == DepthFormat::Depth24PlusStencil8);
    CHECK(depthFormatFor(GL_DEPTH32F_STENCIL8, true) == DepthFormat::Depth32FloatStencil8);
    CHECK(depthFormatFor(GL_DEPTH32F_STENCIL8, false) == DepthFormat::Depth24PlusStencil8); // optional feature
    CHECK(depthFormatFor(0x8058 /* GL_RGBA8 */, true) == DepthFormat::None);

    // Memory: the WebGPU layout is never larger than WebGL2 at the same setting.
    const int resolutions[] = { 512, 1024, 2048, 4096 };
    for (int res : resolutions)
        for (int cascades = 1; cascades <= 4; ++cascades)
            for (int views = 1; views <= 3; ++views)
                CHECK(shadowMapBytes(res, cascades, views, DepthFormat::Depth32Float)
                    <= shadowMapBytesWebGL2(res, cascades, views));
    // The default web setting (2048, 3 cascades, main + reflection + local map): 144 MiB.
    CHECK(shadowMapBytes(2048, 3, 3, DepthFormat::Depth32Float) == 3ull * 3ull * 2048ull * 2048ull * 4ull);
}

static void reversedZ()
{
    const double n = 1.0, f = 131072.0; // near clip 1, a long distant-terrain view distance
    double std_[16], rev[16];
    glPerspective(std_, 60.0, 16.0 / 9.0, n, f);
    glPerspective(rev, 60.0, 16.0 / 9.0, n, f);
    remapGlProjection(std_, false);
    remapGlProjection(rev, true);
    // WebGPU [0,1] range: standard near 0 far 1; reversed near 1 far 0.
    CHECK_NEAR(storedDepth(std_, n), 0.0, 1e-6);
    CHECK_NEAR(storedDepth(std_, f), 1.0, 1e-6);
    CHECK_NEAR(storedDepth(rev, n), 1.0, 1e-6);
    CHECK_NEAR(storedDepth(rev, f), 0.0, 1e-6);
    // Precision at max view distance: the smallest separable distance step.
    const double d = 0.9 * f;
    const double stdStep = resolvableStep(std_, d);
    const double revStep = resolvableStep(rev, d);
    std::printf("depth step at %.0f units: standard %.3f, reversed %.6f\n", d, stdStep, revStep);
    CHECK(stdStep > 100.0); // standard Z cannot tell apart surfaces hundreds of units apart
    CHECK(revStep < 1.0);   // reversed Z separates them below one unit
    // And at a mid distance (a town across the bay) reversed is still far better.
    CHECK(resolvableStep(rev, 8192.0) * 100.0 < resolvableStep(std_, 8192.0));
    // The decision as the code states it.
    CHECK(sceneDepthConvention().reversed && sceneDepthConvention().clearDepth == 0.0
        && sceneDepthConvention().greaterPasses);
    CHECK(!shadowDepthConvention().reversed && shadowDepthConvention().clearDepth == 1.0
        && !shadowDepthConvention().greaterPasses);
}

int main()
{
    splits();
    basis();
    stabilisationUnderYaw();
    formats();
    reversedZ();
    return CHECK_DONE();
}
