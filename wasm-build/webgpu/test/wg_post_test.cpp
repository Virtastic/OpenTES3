// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-252 (WG10): ping-pong target selection (the pingpongcanvas.cpp rules) and the MSAA-under-post
// plan (WebGL2 keeps its rule, WebGPU resolves colour in the pass and depth with a shader).

#include "../wg_post.hpp"
#include "check.hpp"

using namespace omw::wg::post;

static std::vector<PassDesc> tech(int passes, int rtMask = 0)
{
    std::vector<PassDesc> v(passes);
    for (int i = 0; i < passes; ++i)
        v[i].hasRenderTarget = (rtMask >> i) & 1;
    return v;
}

static void singleTechnique()
{
    // One technique, one pass: reads the scene, writes the canvas.
    auto p = planPingPong({ tech(1) });
    CHECK(p.size() == 1);
    CHECK(p[0].lastShader == Scene && p[0].lastPass == Scene && p[0].dst == Canvas);

    // One technique, three passes: two intermediates ping-pong, the last goes to the canvas.
    p = planPingPong({ tech(3) });
    CHECK(p[0].dst == PingPong1 && p[0].lastPass == Scene);
    CHECK(p[1].dst == PingPong2 && p[1].lastPass == PingPong1);
    CHECK(p[2].dst == Canvas && p[2].lastPass == PingPong2 && p[2].lastShader == Scene);
}

static void chain()
{
    // adjustments (1 pass) -> bloomlinear (render-target passes, then a composite) -> a 2-pass tail.
    auto p = planPingPong({ tech(1), tech(4, 0b0111), tech(2) });
    CHECK(p.size() == 7);
    // adjustments: not the last technique, its last pass ends in buffer[0] = 1.
    CHECK(p[0].dst == PingPong1 && p[0].lastShader == Scene);
    // bloom: RT passes write their own targets and see adjustments' output as last shader.
    for (int i = 1; i <= 3; ++i)
    {
        CHECK(p[i].dst == OwnRenderTarget);
        CHECK(p[i].lastShader == PingPong1);
    }
    // bloom's composite is its last pass: buffers[1] = {0, 2} -> writes 0.
    CHECK(p[4].dst == PingPong0 && p[4].lastShader == PingPong1 && p[4].lastPass == PingPong1);
    // the tail: buffers[0] = {1, 2}; first pass writes 1, last (resolve of the last technique) the canvas.
    CHECK(p[5].dst == PingPong1 && p[5].lastShader == PingPong0);
    CHECK(p[6].dst == Canvas && p[6].lastPass == PingPong1 && p[6].lastShader == PingPong0);
}

static void resolveRules()
{
    // The resolve is the LAST pass without a render target (Fx::Technique::compile).
    CHECK(resolvePassIndex(tech(3, 0b100)) == 1);
    CHECK(resolvePassIndex(tech(3, 0b111)) == 3);
    // A trailing render-target pass after the resolve still writes its own target.
    auto p = planPingPong({ tech(3, 0b100) });
    CHECK(p[1].dst == Canvas && p[2].dst == OwnRenderTarget);
    // Exactly one pass reaches the canvas when the last technique has a resolve.
    p = planPingPong({ tech(2), tech(1), tech(3, 0b001) });
    int canvas = 0;
    for (const PassIO& io : p)
        canvas += io.dst == Canvas;
    CHECK(canvas == 1);
}

// WebGPU rule: a pass may not sample the texture it renders into. Every chain shape up to
// 4 techniques of up to 4 passes with any render-target mask.
static void noFeedbackAnyChain()
{
    int chains = 0;
    for (int nt = 1; nt <= 4; ++nt)
        for (int shape = 0; shape < 4096; shape += 7)
        {
            std::vector<std::vector<PassDesc>> t;
            int s = shape;
            for (int k = 0; k < nt; ++k)
            {
                const int passes = 1 + (s & 3);
                s >>= 2;
                t.push_back(tech(passes, (s * 5 + k) & ((1 << passes) - 1)));
            }
            auto p = planPingPong(t);
            for (const PassIO& io : p)
            {
                if (io.dst >= 0)
                {
                    CHECK(io.dst != io.lastPass);
                    CHECK(io.dst != io.lastShader);
                }
                CHECK(io.dst != Scene); // the scene colour is never overwritten by post
            }
            // OT3-3672: nor with the last pass in the free target, and what goes on the canvas stays as it was drawn.
            int smoothed = Scene;
            const auto q = planPingPong(t, &smoothed);
            bool drawn = false;
            CHECK(q.size() == p.size());
            for (std::size_t i = 0; i < q.size(); ++i)
            {
                CHECK(q[i].lastShader == p[i].lastShader && q[i].lastPass == p[i].lastPass && q[i].dst != Canvas);
                CHECK(q[i].dst < 0 || (q[i].dst != q[i].lastPass && q[i].dst != q[i].lastShader));
                CHECK(p[i].dst == Canvas ? q[i].dst == smoothed : q[i].dst == p[i].dst);
                CHECK(!drawn || q[i].dst != smoothed);
                drawn = drawn || p[i].dst == Canvas;
            }
            CHECK(drawn == (smoothed >= PingPong0));
            ++chains;
        }
    CHECK(chains > 1000);
}

static void msaa()
{
    // WebGL2: the existing rule, byte for byte: single-sample under post, no normals target.
    MsaaPlan gl = planMsaa(Renderer::WebGL2, 4, true, true, false);
    CHECK(gl.sceneSamples == 1 && !gl.colourResolve && gl.depth == DepthResolve::None && !gl.normalsTarget);
    MsaaPlan glNoPost = planMsaa(Renderer::WebGL2, 4, false, false, false);
    CHECK(glNoPost.sceneSamples == 4 && glNoPost.colourResolve && glNoPost.depth == DepthResolve::None);

    // WebGPU: MSAA and post together; depth resolved by shader; nearest under reversed Z = max.
    MsaaPlan gpu = planMsaa(Renderer::WebGPU, 4, true, true, true);
    CHECK(gpu.sceneSamples == 4 && gpu.colourResolve && gpu.depth == DepthResolve::NearestMax && gpu.normalsTarget);
    CHECK(planMsaa(Renderer::WebGPU, 4, true, false, false).depth == DepthResolve::NearestMin);
    // No MSAA requested: no resolve of anything, depth straight to the sampled texture.
    MsaaPlan one = planMsaa(Renderer::WebGPU, 0, true, false, true);
    CHECK(one.sceneSamples == 1 && !one.colourResolve && one.depth == DepthResolve::None);
    // No post: colour resolve only, depth is never sampled.
    CHECK(planMsaa(Renderer::WebGPU, 8, false, false, true).depth == DepthResolve::None);
    // Sample counts WebGPU accepts: 1 and 4 only.
    const int settings[] = { 0, 1, 2, 4, 8, 16 };
    for (int s : settings)
    {
        const int n = webgpuSamples(s);
        CHECK(n == 1 || n == 4);
        CHECK((s > 1) == (n == 4));
    }
}

// OT3-252: the WebGPU frame around the chain (the bridge's recordPostCanvas).
static void frameAroundChain()
{
    // WebGPU rejects alpha-to-coverage at one sample; GL ignored it there.
    CHECK(!alphaToCoverageAllowed(true, 1));
    CHECK(alphaToCoverageAllowed(true, 4));
    CHECK(!alphaToCoverageAllowed(false, 4));

    // PingPongCanvas's filter: techniques whose flags the mask excludes are skipped.
    const unsigned interiorsOff = 1u << 0, underwaterOff = 1u << 2;
    auto f = filterTechniques({ 0u, interiorsOff, underwaterOff, interiorsOff | underwaterOff }, interiorsOff);
    CHECK(f.size() == 2 && f[0] == 0 && f[1] == 2);
    CHECK(copyOnly(false, 3));
    CHECK(copyOnly(true, 0));
    CHECK(!copyOnly(true, 1));

    // omw_wgFlipY: 1 into any texture, 0 into the canvas.
    CHECK(clipFlipFor(Canvas) == 0.f);
    CHECK(clipFlipFor(PingPong0) == 1.f && clipFlipFor(PingPong2) == 1.f && clipFlipFor(OwnRenderTarget) == 1.f);

    // Units: last shader / last pass follow the plan; depth is the scene depth; normals and
    // distortion read the neutral target when there is none; eye adaptation the white default;
    // technique units (>= 6) whatever the pass's state applied.
    auto p = planPingPong({ tech(1), tech(2) });
    CHECK(sourceForUnit(kUnitLastShader, p[0], false) == UnitSource::SceneColour);
    CHECK(sourceForUnit(kUnitLastShader, p[1], false) == UnitSource::PingPong1);
    CHECK(sourceForUnit(kUnitLastPass, p[1], false) == UnitSource::PingPong1);
    CHECK(sourceForUnit(kUnitLastPass, p[2], false) == UnitSource::PingPong0);
    CHECK(sourceForUnit(kUnitDepth, p[0], false) == UnitSource::Depth);
    CHECK(sourceForUnit(kUnitEyeAdaptation, p[0], false) == UnitSource::White);
    CHECK(sourceForUnit(kUnitNormals, p[0], false) == UnitSource::Neutral);
    CHECK(sourceForUnit(kUnitNormals, p[0], true) == UnitSource::Normals);
    CHECK(sourceForUnit(kUnitDistortion, p[0], false) == UnitSource::Neutral);
    // OT3-963: the recorded distortion target when the bin drew into it this frame; no other unit
    // reads it.
    CHECK(sourceForUnit(kUnitDistortion, p[0], false, true) == UnitSource::Distortion);
    for (unsigned u = 0; u < 8; ++u)
        if (u != kUnitDistortion)
            CHECK(sourceForUnit(u, p[0], true, true) == sourceForUnit(u, p[0], true, false));
    CHECK(sourceForUnit(6, p[0], false) == UnitSource::State);
    CHECK(sourceForTarget(PingPong2) == UnitSource::PingPong2 && sourceForTarget(Scene) == UnitSource::SceneColour);
    // No pass ever reads the target it writes, through any unit (WebGPU usage rule).
    for (const PassIO& io : planPingPong({ tech(2), tech(3, 0b011), tech(1) }))
        for (unsigned u = 0; u < 6; ++u)
            if (io.dst >= 0)
            {
                CHECK(sourceForUnit(u, io, true) != sourceForTarget(io.dst));
                CHECK(sourceForUnit(u, io, true, true) != sourceForTarget(io.dst));
            }

    // Scene pass ops: MSAA stores the multisampled colour (a reopened segment continues it),
    // resolves colour every segment and depth once; without MSAA nothing is resolved.
    const ScenePassOps ms = scenePassOps(planMsaa(Renderer::WebGPU, 4, true, false, false), true, true);
    CHECK(ms.multisampled && ms.resolveColour && ms.storeMsColour && ms.resolveDepth && ms.colourClear && ms.depthClear);
    const ScenePassOps reopen = scenePassOps(planMsaa(Renderer::WebGPU, 4, true, false, false), false, false);
    CHECK(!reopen.colourClear && !reopen.depthClear && reopen.storeMsColour);
    const ScenePassOps one = scenePassOps(planMsaa(Renderer::WebGPU, 0, true, false, false), true, false);
    CHECK(!one.multisampled && !one.resolveColour && !one.resolveDepth && one.colourClear && !one.depthClear);
    // A standard-Z engine (no EXT_clip_control): the depth resolve keeps the minimum.
    CHECK(planPostScene(4, false, false).depth == DepthResolve::NearestMin);
}

// OT3-252 after OT3-922: the post scene pass carries the engine's depth, which is reverse-Z in the
// browser (the scene camera clears to 0, AutoDepth tests GEQUAL). An edge pixel of a wall against
// the sky holds the sky's cleared 0 in some samples and the wall in the others; omwfx must get the
// wall (the nearest), as a single-sample scene would have drawn it at the pixel centre.
static void postDepthFollowsEngine()
{
    const float clearReversed = 0.f, wall = 0.37f; // reversed: larger = nearer
    const float edge[4] = { clearReversed, wall, wall, clearReversed };
    const MsaaPlan reversed = planPostScene(4, false, /*engineReversedZ*/ true);
    CHECK(reversed.depth == DepthResolve::NearestMax);
    CHECK(resolveNearest(edge, 4, reversed.depth) == wall);
    // The plan the scene used before (reversedZ hard-wired false) kept the sky along every edge.
    CHECK(resolveNearest(edge, 4, planMsaa(Renderer::WebGPU, 4, true, false, false).depth) == clearReversed);
    // Standard Z (clear 1, LEQUAL): the wall is the minimum.
    const float clearStandard = 1.f, wallStd = 0.63f;
    const float edgeStd[4] = { clearStandard, wallStd, clearStandard, clearStandard };
    CHECK(resolveNearest(edgeStd, 4, planPostScene(4, false, false).depth) == wallStd);
    // A fully covered or fully empty pixel resolves to itself under either plan.
    const float sky[4] = { clearReversed, clearReversed, clearReversed, clearReversed };
    CHECK(resolveNearest(sky, 4, reversed.depth) == clearReversed);
    // No MSAA: nothing to resolve, whatever the convention; the scene pass ops agree.
    CHECK(planPostScene(0, false, true).depth == DepthResolve::None);
    CHECK(!scenePassOps(planPostScene(1, false, true), true, true).resolveDepth);
    CHECK(scenePassOps(planPostScene(4, false, true), true, true).resolveDepth);
}

// OT3-984: the opaque depth (Tex_OpaqueDepth: soft particles, the distortion mask) on WebGPU is the
// scene depth at the transparent bin: copied whole when the scene is single-sample, resolved with
// the post resolve's nearest sample under MSAA (a copy needs equal sample counts).
static void opaqueDepth()
{
    const MsaaPlan one = planPostScene(1, false, /*engineReversedZ*/ true);
    CHECK(opaqueDepthWrite(one, true, false) == OpaqueDepthWrite::Copy);
    CHECK(opaqueDepthWrite(one, false, false) == OpaqueDepthWrite::None);
    CHECK(opaqueDepthWrite(planPostScene(0, false, true), true, false) == OpaqueDepthWrite::Copy);
    const MsaaPlan four = planPostScene(4, false, true);
    CHECK(opaqueDepthWrite(four, true, true) == OpaqueDepthWrite::Resolve);
    CHECK(opaqueDepthWrite(four, true, false) == OpaqueDepthWrite::None); // never a copy across sample counts
    // The resolve keeps the nearest sample under the engine's convention, as the post resolve:
    // an edge of wall and sky gives the wall under the browser's reverse-Z.
    CHECK(opaqueDepthNearestIsMax(four));
    CHECK(!opaqueDepthNearestIsMax(planPostScene(4, false, false)));
    const float edge[4] = { 0.f, 0.37f, 0.37f, 0.f };
    const DepthResolve how = opaqueDepthNearestIsMax(four) ? DepthResolve::NearestMax : DepthResolve::NearestMin;
    CHECK(resolveNearest(edge, 4, how) == 0.37f);
    // The scene pass reopened after the copy continues: loads, the multisampled colour kept.
    const ScenePassOps reopen = scenePassOps(four, false, false);
    CHECK(!reopen.colourClear && !reopen.depthClear && reopen.storeMsColour);
}

int main()
{
    singleTechnique();
    chain();
    resolveRules();
    noFeedbackAnyChain();
    msaa();
    frameAroundChain();
    postDepthFollowsEngine();
    opaqueDepth();
    return CHECK_DONE();
}
