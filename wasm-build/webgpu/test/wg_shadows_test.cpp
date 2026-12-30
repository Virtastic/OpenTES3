// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-251 (WG9): cascade split math, the web stabilisation (pow2 + per-key grow-only latch +
// texel snap + world-up basis), the shadow depth format and its memory, the cascade arrays and
// shadow bindings of the WG6 path, and the reversed-Z precision evidence (the scene follows the
// engine's reverse-Z per draw since OT3-922; shadow maps stay standard Z: docs/WEBGPU.md WG9).

#include "../wg_shadows.hpp"
#include "check.hpp"

#include <algorithm>
#include <set>
#include <vector>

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

// OT3-1048: the web split is a fixed distance (a quarter of the maximum with ratio 0.5 and two maps),
// whatever near/far the cull computed from what is on screen; upstream's moved with them.
static void webSplits()
{
    const double scenes[][2] = { { 1.0, 4096.0 }, { 5.0, 4096.0 }, { 40.0, 3500.0 }, { 300.0, 4096.0 } };
    double upLo = 1e30, upHi = -1e30;
    for (const auto& sc : scenes)
    {
        CHECK_NEAR(webSplitDistance(4096.0, 1, 2, 0.5, 0.0, sc[0], sc[1]), 1024.0, 1e-9);
        CHECK_NEAR(webSplitDistance(3072.0, 1, 2, 0.5, 0.0, sc[0], sc[1]), 768.0, 1e-9);
        const double up = splitDistance(sc[0], sc[1], 1, 2, 0.5, 0.0);
        upLo = std::min(upLo, up);
        upHi = std::max(upHi, up);
    }
    CHECK(upHi - upLo > 100.0); // upstream's split wandered by hundreds of units over the same scenes
    // The last boundary is the maximum distance; a short view (an interior) clamps, never inverts.
    CHECK_NEAR(webSplitDistance(4096.0, 2, 2, 0.5, 0.0, 1.0, 4096.0), 2048.0, 1e-9);
    CHECK_NEAR(webSplitDistance(4096.0, 1, 2, 0.5, 0.0, 1.0, 600.0), 600.0, 1e-9);
    CHECK_NEAR(webSplitDistance(4096.0, 1, 2, 0.5, 0.0, 1500.0, 4096.0), 1500.0, 1e-9);
}

// The shader's pick before OT3-1048: the min over the cascades whose outer 5% holds the fragment,
// up to the first whose inner 90% does.
static double oldPick(const std::vector<CascadeTap>& taps)
{
    double s = 1.0;
    for (const CascadeTap& t : taps)
    {
        if (!(t.x < 1.0 && t.y < 1.0 && t.x > 0.0 && t.y > 0.0))
            continue;
        s = std::min(s, t.sample);
        if (t.x < 0.95 && t.y < 0.95 && t.z < 1.0 && t.x > 0.05 && t.y > 0.05 && t.z > 0.0)
            break;
    }
    return s;
}

// A ground spot walked from cascade 0's centre out past its edge, cascade 0 and cascade 1 giving it
// different shadowing (two resolutions of one penumbra): the blend moves at most one band's slope
// per step, the old pick jumped by the whole difference in one step.
static void cascadeBlend()
{
    double worstNew = 0.0, worstOld = 0.0, prevNew = -1.0, prevOld = -1.0;
    for (int k = 0; k <= 600; ++k)
    {
        const double x0 = 0.5 + k * 0.001; // in cascade 0's map: 0.5 .. 1.1
        const double x1 = 0.5 + (x0 - 0.5) * 0.25; // cascade 1 covers 4x the width
        std::vector<CascadeTap> taps{ { x0, 0.5, 0.5, 0.2 }, { x1, 0.5, 0.5, 0.6 } };
        const double n = blendCascades(taps), o = oldPick(taps);
        if (prevNew >= 0.0)
        {
            worstNew = std::max(worstNew, std::abs(n - prevNew));
            worstOld = std::max(worstOld, std::abs(o - prevOld));
        }
        prevNew = n;
        prevOld = o;
        if (k == 0)
            CHECK_NEAR(n, 0.2, 1e-12); // deep in cascade 0: cascade 0 alone (one sample)
    }
    CHECK_NEAR(prevNew, 0.6, 1e-12); // past cascade 0: cascade 1 alone
    CHECK(worstOld >= 0.4 - 1e-9);
    CHECK(worstNew <= 0.4 * 0.001 / kCascadeBlend + 1e-9);
    // One cascade shades exactly as the old pick did, everywhere in and around its map.
    for (int k = 0; k <= 120; ++k)
    {
        const double x = -0.05 + k * 0.01;
        std::vector<CascadeTap> one{ { x, 0.97, 0.5, 0.3 } };
        CHECK_NEAR(blendCascades(one), oldPick(one), 1e-12);
        std::vector<CascadeTap> mid{ { x, 0.5, 0.5, 0.3 } };
        CHECK_NEAR(blendCascades(mid), oldPick(mid), 1e-12);
    }
    // Beyond a cascade's depth range it takes no share (the next one does).
    std::vector<CascadeTap> deep{ { 0.5, 0.5, 1.2, 1.0 }, { 0.5, 0.5, 0.5, 0.25 } };
    CHECK_NEAR(blendCascades(deep), 0.25, 1e-12);
}

static void basis()
{
    // Perpendicular to the light and to north, unit length, and it has no camera input.
    Vec3 l = normalize(Vec3{ 0.3, -0.4, -0.866 });
    Vec3 s = stableLightSide(l);
    CHECK_NEAR(dot(s, l), 0.0, 1e-12);
    CHECK_NEAR(s.y, 0.0, 1e-12);
    CHECK_NEAR(dot(s, s), 1.0, 1e-12);
    // A light along north (none in the game): falls back to up instead of a zero vector.
    Vec3 level = stableLightSide(Vec3{ 0.0, -1.0, 0.0 });
    CHECK_NEAR(dot(level, level), 1.0, 1e-12);
    CHECK_NEAR(level.z, 0.0, 1e-12);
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
    // The web settings (play/index.html: ONE cascade, 2048 / 4096 / 8192 by quality tier): 16, 64
    // and 256 MiB per shadowed view, on both renderers.
    CHECK(shadowMapBytes(2048, 1, 1, DepthFormat::Depth32Float) == 16ull << 20);
    CHECK(shadowMapBytes(4096, 1, 1, DepthFormat::Depth32Float) == 64ull << 20);
    CHECK(shadowMapBytes(8192, 1, 1, DepthFormat::Depth32Float) == 256ull << 20);
    CHECK(shadowMapBytesWebGL2(8192, 1, 1) == 256ull << 20);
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
    // The decision as the code states it: NOT adopted (the baked shaders read gl_Position.z as
    // linear depth, getLinearDepth with @reverseZ 0). The canvas is standard Z like everything.
    CHECK(!sceneDepthConvention().reversed && sceneDepthConvention().clearDepth == 1.0
        && !sceneDepthConvention().greaterPasses);
    // Why: what getLinearDepth(gl_Position.z) gives the fog / shadow fade at view distance d.
    // Standard remap: f(d - n)/(f - n), within one near distance of GL; reversed: ~n everywhere.
    double glp[16];
    glPerspective(glp, 60.0, 16.0 / 9.0, n, f);
    for (double dist : { 100.0, 1024.0, 8192.0 })
    {
        const double glZ = -dist * glp[10] + glp[14];   // GL clip z (what WebGL2 shaders see)
        const double stdZ = -dist * std_[10] + std_[14]; // remapped standard
        const double revZ = -dist * rev[10] + rev[14];   // remapped reversed
        CHECK(std::abs(stdZ - glZ) <= n + 1e-6);
        CHECK(revZ < 2.0 * n); // fog and the shadow fade would see the near plane
    }
    CHECK(!shadowDepthConvention().reversed && shadowDepthConvention().clearDepth == 1.0
        && !shadowDepthConvention().greaterPasses);
}

// Cascades of one view share a 2D array, a layer each, stable across frames.
static void cascadeArrays()
{
    int c0 = 0, c1 = 0, c2 = 0, refl0 = 0;
    CascadeArrays a;
    // Frame 1: the main view's 3 cascades (consecutive passes), its own pass, then a second
    // view's cascade.
    a.beginFrame();
    CascadeSlot s0 = a.assign(&c0, 2048), s1 = a.assign(&c1, 2048), s2 = a.assign(&c2, 2048);
    CHECK(s0.group == s1.group && s1.group == s2.group);
    CHECK(s0.layer == 0 && s1.layer == 1 && s2.layer == 2);
    CHECK(a.layersNeeded(s0.group) == 3);
    a.otherPass(); // the view's own pass ends the run
    CascadeSlot r0 = a.assign(&refl0, 2048);
    CHECK(r0.group != s0.group && r0.layer == 0);
    // Frame 2: the same order assigns nothing new.
    a.beginFrame();
    CHECK(a.assign(&c0, 2048).layer == 0 && a.assign(&c1, 2048).layer == 1 && a.assign(&c2, 2048).layer == 2);
    a.otherPass();
    CHECK(a.assign(&refl0, 2048).group == r0.group);
    // Order does not matter for correctness: a known texture keeps its slot even mid-run of
    // another group, and every (group, layer) is unique.
    a.beginFrame();
    CHECK(a.assign(&refl0, 2048).group == r0.group);
    CHECK(a.assign(&c1, 2048).group == s0.group);
    std::set<std::pair<int, int>> seen;
    for (const void* k : { (const void*)&c0, (const void*)&c1, (const void*)&c2, (const void*)&refl0 })
    {
        CascadeSlot s;
        CHECK(a.find(k, s));
        CHECK(seen.insert({ s.group, s.layer }).second);
    }
    // Memory: 4 cascades of 2048 in 2 arrays, the same bytes as 4 WebGL2 Texture2Ds.
    ShadowMemory m = shadowMemory(a);
    CHECK(m.arrays == 2 && m.cascades == 4);
    CHECK(m.webgpuBytes == 4ull * 2048 * 2048 * 4 && m.webgpuBytes == m.webgl2Bytes);
    // A resolution change (shadow map resolution setting) moves the cascade to a new array.
    a.beginFrame();
    CascadeSlot big = a.assign(&c0, 4096);
    CHECK(big.group != s0.group && a.resolution(big.group) == 4096);
    CHECK(a.layersNeeded(s0.group) == 3); // a hole at layer 0 keeps the array size
    CHECK(shadowMemory(a).webgpuBytes > shadowMemory(a).webgl2Bytes);
    // Forgetting: the group empties only with its last cascade, then its id is reused.
    CHECK(a.forget(&c1) == -1);
    CHECK(a.forget(&c2) == s0.group);
    CHECK(!a.live(s0.group));
    CHECK(a.forget(&c2) == -1); // twice is harmless
    a.otherPass();
    int fresh = 0;
    CHECK(a.assign(&fresh, 1024).group == s0.group);
    // A full array (8 layers) starts the next one.
    CascadeArrays b;
    int keys[9] = {};
    b.beginFrame();
    for (int i = 0; i < 9; ++i)
        b.assign(&keys[i], 512);
    CascadeSlot last;
    CHECK(b.find(&keys[8], last) && last.layer == 0 && b.groupCount() == 2);
    CHECK(b.layersNeeded(0) == kMaxCascadeLayers);
}

static void passesAndBindings()
{
    // MWShadowTechnique's cascade camera: depth-only FBO, GL_DEPTH_COMPONENT24, comparison on.
    CHECK(isCascadePass(true, GL_DEPTH_COMPONENT24, kGlLequal, 0, 2048, 2048));
    CHECK(isCascadePass(true, GL_DEPTH_COMPONENT, kGlLequal, 0, 8192, 8192));
    CHECK(!isCascadePass(true, GL_DEPTH_COMPONENT24, 0, 0, 2048, 2048));          // a plain depth target
    CHECK(!isCascadePass(true, GL_DEPTH_COMPONENT24, kGlLequal, 1, 2048, 2048));  // has a colour target
    CHECK(!isCascadePass(true, GL_DEPTH_COMPONENT24, kGlLequal, 0, 2048, 1024));  // not square
    CHECK(!isCascadePass(false, GL_DEPTH_COMPONENT32F, kGlAlways, 0, 1, 1));      // the fake map: an image
    CHECK(!isCascadePass(true, GL_DEPTH24_STENCIL8, kGlLequal, 0, 2048, 2048));
    CHECK(!isCascadePass(true, GL_DEPTH_COMPONENT24, kGlLequal, 0, 16384, 16384)); // past the device limit

    // The WG5 sidecar's straight translation: texture_depth_2d per shadowTextureN -> the layer.
    ShadowBinding b = planShadowBinding(ShadowSource::Cascade, ShadowDecl::Depth2D, kGlLequal);
    CHECK(b.view == ShadowView::Layer && b.compare == kGlLequal);
    b = planShadowBinding(ShadowSource::Cascade, ShadowDecl::Depth2DArray, kGlLequal);
    CHECK(b.view == ShadowView::Array && b.compare == kGlLequal);
    // ShadowManager's fake map (reflection, local map, sky...) keeps its ALWAYS: lit, never black.
    b = planShadowBinding(ShadowSource::Image, ShadowDecl::Depth2D, kGlAlways);
    CHECK(b.view == ShadowView::DefaultDepth && b.compare == kGlAlways);
    // Nothing drawn yet / nothing bound: lit.
    CHECK(planShadowBinding(ShadowSource::Unrendered, ShadowDecl::Depth2D, kGlLequal).compare == kGlAlways);
    CHECK(planShadowBinding(ShadowSource::Missing, ShadowDecl::Depth2D, 0).view == ShadowView::DefaultDepth);
    CHECK(planShadowBinding(ShadowSource::Missing, ShadowDecl::Depth2D, 0).compare == kGlAlways);
    // A cascade read as float (depth through sampler2D): a layer view, no comparison.
    b = planShadowBinding(ShadowSource::Cascade, ShadowDecl::Unfilterable2D, kGlLequal);
    CHECK(b.view == ShadowView::Layer && b.compare == 0);
    // depth32float is not filterable-float: refused, never a validation error.
    CHECK(planShadowBinding(ShadowSource::Cascade, ShadowDecl::Other, kGlLequal).view == ShadowView::Reject);
}

// OT3-922: the engine's reversed projection under ClipControl ZERO_TO_ONE is used as is.
static void clipControl()
{
    const double n = 4.0, f = 7168.0, a = 1.0 / std::tan(55.0 * 3.14159265358979323846 / 360.0), aspect = 16.0 / 9.0;
    // depth.cpp getReversedZProjectionMatrixAsPerspective (osg::Matrix row-major, row-vector)
    const double rev[16] = { a / aspect, 0, 0, 0, 0, a, 0, 0, 0, 0, n / (f - n), -1, 0, 0, (f * n) / (f - n), 0 };
    double m[16];
    for (int i = 0; i < 16; ++i)
        m[i] = rev[i];
    remapGlProjectionForClip(m, true);
    for (int i = 0; i < 16; ++i)
        CHECK(m[i] == rev[i]);
    CHECK_NEAR(storedDepth(m, n), 1.0, 1e-6);
    CHECK_NEAR(storedDepth(m, f), 0.0, 1e-6);
    // the previous behaviour (always the standard remap) squeezed it into [0.5, 1]: far read 0.5
    remapGlProjection(m, false);
    CHECK_NEAR(storedDepth(m, f), 0.5, 1e-6);
    // NEGATIVE_ONE_TO_ONE: the standard GL -> WebGPU remap
    double g[16], h[16];
    glPerspective(g, 55.0, aspect, n, f);
    glPerspective(h, 55.0, aspect, n, f);
    remapGlProjectionForClip(g, false);
    remapGlProjection(h, false);
    for (int i = 0; i < 16; ++i)
        CHECK(g[i] == h[i]);
    CHECK_NEAR(storedDepth(g, n), 0.0, 1e-6);
}

int main()
{
    splits();
    webSplits();
    cascadeBlend();
    basis();
    stabilisationUnderYaw();
    formats();
    reversedZ();
    clipControl();
    cascadeArrays();
    passesAndBindings();
    return CHECK_DONE();
}
